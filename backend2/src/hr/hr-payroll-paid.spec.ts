import { BadRequestException } from "@nestjs/common";
import { HrService } from "./hr.service";

// Paie manuelle (sans fonds) : la mise en paye sort l'argent d'une caisse au grand livre.
function selectQueue(results: any[][]) {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "limit"]) chain[m] = jest.fn(() => chain);
  chain.then = (res: any, rej: any) => Promise.resolve(results.shift() ?? []).then(res, rej);
  return chain;
}

function build(opts: { payroll: any; affected?: number; prior?: any; key?: string; ledgerPost?: jest.Mock; defaultCurrency?: number | null; selects?: any[][] }) {
  const updateWhere = jest.fn().mockResolvedValue([{ affectedRows: opts.affected ?? 1 }]);
  const tx = { update: jest.fn(() => ({ set: jest.fn(() => ({ where: updateWhere })) })) };
  const chain = selectQueue(opts.selects ?? []);
  const db: any = {
    transaction: jest.fn(async (fn: any) => fn(tx)),
    select: jest.fn(() => chain),
  };
  const ledger: any = { post: opts.ledgerPost ?? jest.fn().mockResolvedValue({ id: 99 }), reverse: jest.fn().mockResolvedValue({}) };
  const treasury: any = {
    resolve: jest.fn(async (_o: number, _m: string, method: string) => ({ cash: 801, bank: 802, mobile_money: 803 } as any)[method]),
    resolveByName: jest.fn().mockResolvedValue(801),
  };
  const funds: any = { voidBySource: jest.fn() };
  const svc = new HrService(db, {} as any, ledger, {} as any, {} as any, funds, treasury);
  jest.spyOn(svc, "findPayroll").mockResolvedValue(opts.payroll);
  jest.spyOn(svc as any, "resolveSalaryExpenseAccount").mockResolvedValue(600);
  jest.spyOn(svc as any, "resolveDefaultCurrency").mockResolvedValue(opts.defaultCurrency ?? null);
  const prior = jest.spyOn(svc as any, "activePayrollPaymentEntry").mockResolvedValue(opts.prior ?? null);
  jest.spyOn(svc as any, "nextPayrollPaidKey").mockResolvedValue(opts.key ?? "payroll_paid:7");
  return { svc, db, tx, ledger, treasury, updateWhere, prior };
}

const validated = { id: 7, organizationId: 2, status: "validated", fundId: null, currencyId: 2, netSalary: 1234.56, period: "2026-11" };

describe("HR markPayrollPaid sans fonds -> grand livre", () => {
  it("moyen inconnu/absent : Cash via route hr:cash, net exact, devise du bulletin, signale", async () => {
    const { svc, ledger, treasury, db } = build({ payroll: validated });
    const res: any = await svc.markPayrollPaid(7, 3, 2);
    expect(treasury.resolve).toHaveBeenCalledWith(2, "hr", "cash");
    expect(db.transaction).toHaveBeenCalledTimes(1);
    const [entry, org] = ledger.post.mock.calls[0];
    expect(org).toBe(2);
    expect(entry).toEqual(expect.objectContaining({ sourceModule: "payroll_paid", relatedId: "7", currencyId: 2, idempotencyKey: "payroll_paid:7" }));
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 600, side: "DEBIT", amount: 1234.56 }),
      expect.objectContaining({ accountId: 801, side: "CREDIT", amount: 1234.56 }),
    ]);
    expect(res.payment).toEqual(expect.objectContaining({ defaultedToCash: true, method: "cash", treasuryAccountId: 801, entryId: 99 }));
  });

  it("banque / mobile money : comptes Bank / Mobile Money de l'org", async () => {
    const a = build({ payroll: validated });
    await a.svc.markPayrollPaid(7, 3, 2, "Virement bancaire");
    expect(a.treasury.resolve).toHaveBeenCalledWith(2, "hr", "bank");
    expect(a.ledger.post.mock.calls[0][0].lines[1].accountId).toBe(802);
    const b = build({ payroll: validated });
    const res: any = await b.svc.markPayrollPaid(7, 3, 2, "mobile_money");
    expect(b.ledger.post.mock.calls[0][0].lines[1].accountId).toBe(803);
    expect(res.payment.defaultedToCash).toBe(false);
  });

  it("pas de double comptage : ecriture de paiement deja active -> statut paye, aucun repost", async () => {
    const { svc, ledger, updateWhere } = build({ payroll: validated, prior: { id: 55, sourceModule: "payroll_paid" } });
    const res: any = await svc.markPayrollPaid(7, 3, 2);
    expect(updateWhere).toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
    expect(res.payment).toEqual(expect.objectContaining({ alreadyPosted: true, entryId: 55 }));
  });

  it("idempotence : 2e appel (deja paye ou course a 0 ligne) -> 400, aucune ecriture", async () => {
    const paid = build({ payroll: { ...validated, status: "paid" } });
    await expect(paid.svc.markPayrollPaid(7, 3, 2)).rejects.toThrow(BadRequestException);
    expect(paid.ledger.post).not.toHaveBeenCalled();
    const race = build({ payroll: validated, affected: 0 });
    await expect(race.svc.markPayrollPaid(7, 3, 2)).rejects.toThrow(/deja paye/);
    expect(race.ledger.post).not.toHaveBeenCalled();
  });

  it("grand livre refuse : erreur propagee depuis la transaction (le bulletin reste validated)", async () => {
    const ledgerPost = jest.fn().mockRejectedValue(new BadRequestException("Periode cloturee"));
    const { svc } = build({ payroll: validated, ledgerPost });
    await expect(svc.markPayrollPaid(7, 3, 2)).rejects.toThrow(/cloturee/);
  });

  it("multi-devises : CDF reste en CDF ; sans devise -> devise par defaut de l'org ; aucune -> 400", async () => {
    const cdf = build({ payroll: { ...validated, currencyId: 3, netSalary: 450000.05 } });
    await cdf.svc.markPayrollPaid(7, 3, 2);
    expect(cdf.ledger.post.mock.calls[0][0]).toEqual(expect.objectContaining({ currencyId: 3 }));
    expect(cdf.ledger.post.mock.calls[0][0].lines[0].amount).toBe(450000.05);
    const dflt = build({ payroll: { ...validated, currencyId: null }, defaultCurrency: 16 });
    await dflt.svc.markPayrollPaid(7, 3, 2);
    expect(dflt.ledger.post.mock.calls[0][0].currencyId).toBe(16);
    const none = build({ payroll: { ...validated, currencyId: null }, defaultCurrency: null });
    await expect(none.svc.markPayrollPaid(7, 3, 2)).rejects.toThrow(/Devise introuvable pour le bulletin #7/);
    expect(none.ledger.post).not.toHaveBeenCalled();
  });

  it("isolation org : resolutions et recherche d'ecriture dans l'org du bulletin", async () => {
    const { svc, treasury, prior } = build({ payroll: { ...validated, organizationId: 5 } });
    await svc.markPayrollPaid(7, 3, 5);
    expect(treasury.resolve).toHaveBeenCalledWith(5, "hr", "cash");
    expect(prior).toHaveBeenCalledWith(5, 7);
    expect((svc as any).resolveSalaryExpenseAccount).toHaveBeenCalledWith(5);
  });

  it("net nul : paye SANS ecriture, signale ; net negatif : 400", async () => {
    const { svc, ledger, updateWhere, treasury } = build({ payroll: { ...validated, netSalary: 0, currencyId: null } });
    const res: any = await svc.markPayrollPaid(7, 3, 2);
    expect(updateWhere).toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
    expect(treasury.resolve).not.toHaveBeenCalled();
    expect(res.payment).toEqual(expect.objectContaining({ noEntry: true, entryId: null }));
    const neg = build({ payroll: { ...validated, netSalary: -1 } });
    await expect(neg.svc.markPayrollPaid(7, 3, 2)).rejects.toThrow(/invalide/);
  });

  it("suppression d'un bulletin paye sans fonds : contre-passation (ledger.reverse), jamais de DELETE", async () => {
    const { svc, ledger } = build({ payroll: { ...validated, status: "paid" }, prior: { id: 55, sourceModule: "payroll_paid" } });
    jest.spyOn(svc, "deleteRow").mockResolvedValue({ message: "ok" } as any);
    await svc.deletePayroll(7, 2, 3);
    expect(ledger.reverse).toHaveBeenCalledWith(55, expect.stringContaining("#7"), 2, 3);
  });

  it("suppression d'un bulletin non paye : aucune contre-passation", async () => {
    const { svc, ledger } = build({ payroll: validated, prior: { id: 55, sourceModule: "payroll_paid" } });
    jest.spyOn(svc, "deleteRow").mockResolvedValue({ message: "ok" } as any);
    await svc.deletePayroll(7, 2, 3);
    expect(ledger.reverse).not.toHaveBeenCalled();
  });
});

describe("Cle d'idempotence payroll_paid", () => {
  function raw(selects: any[][]) {
    const chain = selectQueue(selects);
    const db: any = { select: jest.fn(() => chain) };
    return new HrService(db, {} as any, {} as any, {} as any, {} as any) as any;
  }
  it("premiere ecriture : payroll_paid:<id> ; apres une contre-passation : suffixe :2", async () => {
    await expect(raw([[]]).nextPayrollPaidKey(2, 7)).resolves.toBe("payroll_paid:7");
    await expect(raw([[{ key: "payroll_paid:7" }]]).nextPayrollPaidKey(2, 7)).resolves.toBe("payroll_paid:7:2");
  });
  it("activePayrollPaymentEntry : renvoie l'ecriture active ou null", async () => {
    await expect(raw([[{ id: 55, sourceModule: "hr_payroll_fund" }]]).activePayrollPaymentEntry(2, 7)).resolves.toEqual({ id: 55, sourceModule: "hr_payroll_fund" });
    await expect(raw([[]]).activePayrollPaymentEntry(2, 7)).resolves.toBeNull();
  });
});
