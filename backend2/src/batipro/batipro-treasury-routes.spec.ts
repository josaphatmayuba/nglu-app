import { BadRequestException } from "@nestjs/common";
import { BatiproService } from "./batipro.service";

const ORG = 1;
const CDF = 2;

function setup(route: number | null, isTreasury = true, projectAccount = 900) {
  const inserts: any[] = [];
  const db: any = {
    insert: () => ({ values: (v: any) => { inserts.push(v); return { $returningId: jest.fn().mockResolvedValue([{ id: 42 }]) }; } }),
    update: () => ({ set: () => ({ where: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) }) }),
    // regle de destination pour le role payment_method (Cash central = 1)
    select: () => { const c: any = { from: () => c, where: () => c, limit: () => Promise.resolve([{ accountId: 1 }]) }; return c; },
  };
  const ledger: any = { postByRules: jest.fn().mockResolvedValue({ id: 900, idempotent: false }) };
  const treasuryResolver: any = { findRoute: jest.fn().mockResolvedValue(route) };
  const treasuryService: any = { isTreasuryAccount: jest.fn().mockResolvedValue(isTreasury) };
  const svc: any = new BatiproService(db, {} as any, {} as any, ledger, {} as any, {} as any, {} as any, treasuryResolver, treasuryService);
  svc.assertProjectInScope = jest.fn();
  svc.getProject = jest.fn().mockResolvedValue({ id: 5, code: "CH-5", name: "Villa", currencyId: CDF });
  svc.findActiveCurrency = jest.fn().mockResolvedValue({ id: CDF });
  svc.resolveAnalyticProjectId = jest.fn().mockResolvedValue(77);
  svc.ensureProjectAccount = jest.fn().mockResolvedValue(projectAccount);
  svc.getProjectFund = jest.fn().mockResolvedValue({ id: 42 });
  svc.publish = jest.fn().mockResolvedValue(undefined);
  return { svc, ledger, treasuryResolver };
}

const dto = {
  received_at: "2026-10-20", amount: 100, currency_id: CDF, contributor_kind: "owner",
  funding_nature: "partner_account", payment_method: "cash",
} as any;

describe("BatiPro : fonds et reglements via sous-caisse", () => {
  it("sans route : l'apport va dans le compte reserve du chantier", async () => {
    const { svc, ledger } = setup(null);
    await svc.createProjectFund(5, dto, ORG, 9, "all");
    expect(ledger.postByRules.mock.calls[0][0].accountOverrides).toEqual({ cash: 900 });
  });

  it("avec route batipro:cash : l'apport va quand meme dans le compte chantier (pas la caisse BatiPro)", async () => {
    const { svc, ledger } = setup(55);
    await svc.createProjectFund(5, dto, ORG, 9, "all");
    expect(ledger.postByRules.mock.calls[0][0].accountOverrides).toEqual({ cash: 900 });
  });

  it("transfert depuis une caisse : la contrepartie devient le compte de tresorerie source", async () => {
    const { svc, ledger } = setup(55);
    await svc.createProjectFund(5, { ...dto, source_treasury_account_id: 1 }, ORG, 9, "all");
    expect(ledger.postByRules.mock.calls[0][0].accountOverrides).toEqual({ cash: 900, partner_account: 1 });
  });

  it("source inconnue / hors tresorerie -> 400 ; source = destination -> 400", async () => {
    const a = setup(55, false);
    await expect(a.svc.createProjectFund(5, { ...dto, source_treasury_account_id: 9 }, ORG, 9, "all")).rejects.toBeInstanceOf(BadRequestException);
    const b = setup(55, true, 55);
    await expect(b.svc.createProjectFund(5, { ...dto, source_treasury_account_id: 55 }, ORG, 9, "all")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("reglement fournisseur : route -> role cash substitue ; sans route inchange", async () => {
    const withRoute = setup(55);
    expect(await withRoute.svc.cashRouteOverrides(ORG)).toEqual({ accountOverrides: { cash: 55 } });
    const none = setup(null);
    expect(await none.svc.cashRouteOverrides(ORG)).toEqual({});
  });
});
