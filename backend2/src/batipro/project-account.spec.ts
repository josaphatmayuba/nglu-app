import { BadRequestException } from "@nestjs/common";
import { BatiproService } from "./batipro.service";
import {
  centsToDecimal,
  computeAdvancedByCaisse,
  defaultSourceKey,
  parsePaymentSource,
  projectAccountName,
  type AdvanceLine,
} from "./project-account";

const ORG = 1;
const USD = 1;
const CDF = 2;

describe("project-account : cle de source et defaut", () => {
  it("parsePaymentSource : cles valides, absent = null, invalide = 400", () => {
    expect(parsePaymentSource(undefined)).toBeNull();
    expect(parsePaymentSource("")).toBeNull();
    expect(parsePaymentSource("project_fund")).toEqual({ kind: "project_fund" });
    expect(parsePaymentSource("treasury:bank")).toEqual({ kind: "treasury", method: "bank" });
    expect(parsePaymentSource("treasury:cash")).toEqual({ kind: "treasury", method: "cash" });
    expect(parsePaymentSource("treasury:12")).toEqual({ kind: "account", accountId: 12 });
    expect(() => parsePaymentSource("treasury:0")).toThrow(BadRequestException);
    expect(() => parsePaymentSource("fund:3")).toThrow(BadRequestException);
  });

  it("defaultSourceKey : compte chantier si son solde dans la devise couvre le montant, sinon Caisse", () => {
    const bal = [{ currencyId: USD, balanceCents: BigInt(100000) }, { currencyId: CDF, balanceCents: BigInt(0) }];
    expect(defaultSourceKey(true, bal, USD, BigInt(100000))).toBe("project_fund");
    expect(defaultSourceKey(true, bal, USD, BigInt(100001))).toBe("treasury:cash");
    expect(defaultSourceKey(true, bal, CDF)).toBe("treasury:cash");
    expect(defaultSourceKey(false, bal, USD, BigInt(1))).toBe("treasury:cash");
    expect(defaultSourceKey(true, bal, USD)).toBe("project_fund");
  });

  it("projectAccountName : Caisse chantier <code> - <nom>", () => {
    expect(projectAccountName({ id: 4, code: "BAT-2026-004", name: "CHANTIER GLM" })).toBe("Caisse chantier BAT-2026-004 - CHANTIER GLM");
    expect(projectAccountName({ id: 4, code: "", name: "" })).toBe("Caisse chantier #4");
  });

  it("centsToDecimal : 2 decimales exactes, negatif", () => {
    expect(centsToDecimal(BigInt(-108234))).toBe("-1082.34");
    expect(centsToDecimal(BigInt(5))).toBe("0.05");
  });
});

describe("computeAdvancedByCaisse : avance par la Caisse", () => {
  const line = (o: Partial<AdvanceLine>): AdvanceLine => ({
    entryId: 1, date: "2026-11-01", label: "x", currencyId: USD, accountId: 1, accountName: "Cash", rootName: "Asset", side: "CREDIT", amount: "100.00", ...o,
  });

  it("somme les sorties de caisse generale par devise, sans melanger", () => {
    const r = computeAdvancedByCaisse([
      line({ amount: "100.10" }),
      line({ entryId: 2, amount: "50.05" }),
      line({ entryId: 3, currencyId: CDF, amount: "879995.00" }),
    ], 900);
    const usd = r.totals.find((t) => t.currencyId === USD)!;
    const cdf = r.totals.find((t) => t.currencyId === CDF)!;
    expect(centsToDecimal(usd.cents)).toBe("150.15");
    expect(centsToDecimal(cdf.cents)).toBe("879995.00");
  });

  it("une extourne (debit de caisse) compense la sortie ; une couverture de reprise reduit l'avance", () => {
    const r = computeAdvancedByCaisse([
      line({ amount: "630.00" }),
      line({ entryId: 2, side: "DEBIT", amount: "630.00" }),
      line({ entryId: 3, amount: "400.00" }),
      line({ entryId: 4, side: "DEBIT", amount: "250.00" }), // couverture : Debit Cash / Credit compte chantier
    ], 900);
    expect(centsToDecimal(r.totals[0].cents)).toBe("150.00");
  });

  it("ignore le compte chantier lui-meme et les comptes hors tresorerie", () => {
    const r = computeAdvancedByCaisse([
      line({ accountId: 900, accountName: "Caisse chantier BAT-1 - X", amount: "999.00" }),
      line({ accountId: 5, accountName: "Fournisseurs", rootName: "Liability", amount: "10.00" }),
      line({ accountId: 6, accountName: "Caisse BatiPro", amount: "20.00" }),
      line({ accountId: 7, accountName: "Bank", amount: "30.00" }),
    ], 900);
    expect(centsToDecimal(r.totals[0].cents)).toBe("50.00");
    expect(r.detail).toHaveLength(2);
  });
});

function svcWith(opts: { route?: number | null; isTreasury?: boolean; projectFundAccount?: number | null; accountName?: string } = {}) {
  const db: any = {
    select: () => {
      const c: any = { from: () => c, where: () => c, limit: () => Promise.resolve([{ name: opts.accountName ?? "Caisse BatiPro", fundAccountId: opts.projectFundAccount ?? null }]) };
      return c;
    },
  };
  const treasuryResolver: any = {
    findRoute: jest.fn().mockResolvedValue(opts.route ?? null),
    resolveByName: jest.fn().mockImplementation(async (_o: number, m: string) => (m === "bank" ? 20 : 30)),
  };
  const treasuryService: any = { isTreasuryAccount: jest.fn().mockResolvedValue(opts.isTreasury ?? true), listTreasuryAccounts: jest.fn() };
  const svc: any = new BatiproService(db, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, treasuryResolver, treasuryService);
  svc.ensureProjectAccount = jest.fn().mockResolvedValue(900);
  return { svc, treasuryResolver, treasuryService };
}

describe("BatiPro : resolution du compte source d'un paiement", () => {
  it("absent = comportement historique (route batipro:cash sinon rien)", async () => {
    expect(await svcWith({ route: null }).svc.resolvePaymentSourceOverrides(5, ORG, undefined)).toEqual({});
    expect(await svcWith({ route: 55 }).svc.resolvePaymentSourceOverrides(5, ORG, undefined)).toEqual({ accountOverrides: { cash: 55 } });
  });

  it("treasury:cash = caisse routee BatiPro si elle existe", async () => {
    expect(await svcWith({ route: 55 }).svc.resolvePaymentSourceOverrides(5, ORG, "treasury:cash")).toEqual({ accountOverrides: { cash: 55 } });
  });

  it("project_fund = compte reserve du chantier (cree a la demande)", async () => {
    const { svc } = svcWith({ route: 55 });
    expect(await svc.resolvePaymentSourceOverrides(5, ORG, "project_fund")).toEqual({ accountOverrides: { cash: 900 } });
    expect(svc.ensureProjectAccount).toHaveBeenCalledWith(5, ORG);
  });

  it("treasury:bank / treasury:<id> ; sous-caisse inconnue -> 400 ; compte d'un autre chantier -> 400", async () => {
    expect(await svcWith().svc.resolvePaymentSourceOverrides(5, ORG, "treasury:bank")).toEqual({ accountOverrides: { cash: 20 } });
    expect(await svcWith().svc.resolvePaymentSourceOverrides(5, ORG, "treasury:77")).toEqual({ accountOverrides: { cash: 77 } });
    await expect(svcWith({ isTreasury: false }).svc.resolvePaymentSourceOverrides(5, ORG, "treasury:77")).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svcWith({ accountName: "Caisse chantier BAT-9 - Autre", projectFundAccount: 900 }).svc.resolvePaymentSourceOverrides(5, ORG, "treasury:77"),
    ).rejects.toBeInstanceOf(BadRequestException);
    // son propre compte via l'id est accepte
    expect(
      await svcWith({ accountName: "Caisse chantier BAT-5 - Moi", projectFundAccount: 77 }).svc.resolvePaymentSourceOverrides(5, ORG, "treasury:77"),
    ).toEqual({ accountOverrides: { cash: 77 } });
  });
});

describe("BatiPro : options de compte source (GET payment-sources)", () => {
  const accounts = [
    { id: 1, name: "Cash", kind: "cash_central", balances: [{ currencyId: USD, currencyCode: "USD", balance: "10.50" }] },
    { id: 2, name: "Bank", kind: "bank", balances: [] },
    { id: 3, name: "Mobile Money", kind: "mobile_money", balances: [] },
    { id: 55, name: "Caisse BatiPro", kind: "cash_sub", balances: [{ currencyId: USD, currencyCode: "USD", balance: "7.00" }] },
    { id: 60, name: "Caisse Domus", kind: "cash_sub", balances: [] },
    { id: 900, name: "Caisse chantier BAT-5 - Villa", kind: "cash_sub", balances: [] },
    { id: 901, name: "Caisse chantier BAT-6 - Autre", kind: "cash_sub", balances: [] },
  ];
  function setup(route: number | null, fundBalanceCents: bigint, fundAccountId: number | null = 900) {
    const { svc, treasuryResolver, treasuryService } = svcWith({ route });
    treasuryService.listTreasuryAccounts.mockResolvedValue(accounts);
    svc.assertProjectInScope = jest.fn();
    svc.getProject = jest.fn().mockResolvedValue({ id: 5, name: "Villa", currencyId: USD, fundAccountId });
    svc.accountBalancesByCurrency = jest.fn().mockResolvedValue(fundAccountId != null ? [{ currencyId: USD, currencyCode: "USD", balanceCents: fundBalanceCents }] : []);
    return { svc, treasuryResolver };
  }

  it("sans route : Caisse = Cash, sous-caisses listees, comptes des autres chantiers exclus, defaut = compte chantier si solde > 0", async () => {
    const { svc } = setup(null, BigInt(150025));
    const r = await svc.projectPaymentSources(5, ORG, "all");
    expect(r.defaultKey).toBe("project_fund");
    const keys = r.options.map((o: any) => o.key);
    expect(keys).toEqual(["project_fund", "treasury:cash", "treasury:bank", "treasury:mobile_money", "treasury:55", "treasury:60"]);
    expect(r.options[0].balances).toEqual([{ currencyId: USD, currencyCode: "USD", balance: 1500.25 }]);
    expect(r.options[1].label).toBe("Caisse (espèces)");
  });

  it("avec route BatiPro : la Caisse est la sous-caisse routee (pas Cash) et n'est pas listee deux fois", async () => {
    const { svc } = setup(55, BigInt(0));
    const r = await svc.projectPaymentSources(5, ORG, "all");
    expect(r.defaultKey).toBe("treasury:cash");
    const cash = r.options.find((o: any) => o.key === "treasury:cash");
    expect(cash.label).toBe("Caisse BatiPro");
    expect(cash.accountId).toBe(55);
    expect(r.options.filter((o: any) => o.accountId === 55)).toHaveLength(1);
  });

  it("chantier sans compte : defaut Caisse, option compte chantier a solde vide", async () => {
    const { svc } = setup(null, BigInt(0), null);
    const r = await svc.projectPaymentSources(5, ORG, "all");
    expect(r.defaultKey).toBe("treasury:cash");
    expect(r.options[0]).toMatchObject({ key: "project_fund", accountId: null, balances: [] });
  });
});
