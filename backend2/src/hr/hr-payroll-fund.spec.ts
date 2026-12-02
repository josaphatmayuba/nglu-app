import { BadRequestException, NotFoundException } from "@nestjs/common";
import { HrService } from "./hr.service";

// Paie payee par un fonds syndic (migration 0347) : mocks sans base reelle.
function build(opts: { payroll: any; affected?: number; recordMovement?: jest.Mock; assertFundUsable?: jest.Mock }) {
  const updateWhere = jest.fn().mockResolvedValue([{ affectedRows: opts.affected ?? 1 }]);
  const tx = { update: jest.fn(() => ({ set: jest.fn(() => ({ where: updateWhere })) })) };
  const db: any = {
    transaction: jest.fn(async (fn: any) => fn(tx)),
    update: jest.fn(() => ({ set: jest.fn(() => ({ where: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) })) })),
  };
  const ledger: any = { post: jest.fn().mockResolvedValue({ id: 99 }), reverse: jest.fn() };
  const funds: any = {
    assertFundUsable: opts.assertFundUsable ?? jest.fn().mockResolvedValue({ id: 5 }),
    counterpartAccountId: jest.fn().mockResolvedValue(700),
    recordMovement: opts.recordMovement ?? jest.fn().mockResolvedValue({ idempotent: false }),
    voidBySource: jest.fn(),
  };
  const svc = new HrService(db, {} as any, ledger, {} as any, {} as any, funds);
  jest.spyOn(svc, "findPayroll").mockResolvedValue(opts.payroll);
  jest.spyOn(svc as any, "resolveSalaryExpenseAccount").mockResolvedValue(600);
  return { svc, db, tx, ledger, funds, updateWhere };
}

const validated = { id: 7, status: "validated", fundId: 5, currencyId: 2, netSalary: 100.5, period: "2026-11" };

describe("HR paie payee par un fonds syndic", () => {
  it("avec fonds : mouvement debit sourceType payroll + ecriture charge/Fonds syndic", async () => {
    const { svc, funds, ledger, db } = build({ payroll: validated });
    await svc.markPayrollPaid(7, 3, 1, "bank");
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(funds.recordMovement).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ fundId: 5, orgId: 1, direction: "debit", amount: 100.5, currencyId: 2, sourceType: "payroll", sourceId: 7, propertyId: null, paymentMethod: "bank" }),
    );
    const entry = ledger.post.mock.calls[0][0];
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 600, side: "DEBIT", amount: 100.5 }),
      expect.objectContaining({ accountId: 700, side: "CREDIT", amount: 100.5 }),
    ]);
    expect(entry.idempotencyKey).toBe("payroll-fund:7");
  });

  it("sans fonds : aucun mouvement de fonds ; la sortie de caisse passe par payroll_paid (cf. hr-payroll-paid.spec)", async () => {
    const { svc, funds } = build({ payroll: { ...validated, fundId: null } });
    const viaTreasury = jest.spyOn(svc as any, "payPayrollFromTreasury").mockResolvedValue({});
    await svc.markPayrollPaid(7, 3, 1);
    expect(viaTreasury).toHaveBeenCalledWith(7, expect.objectContaining({ fundId: null }), 3, 1, undefined);
    expect(funds.recordMovement).not.toHaveBeenCalled();
  });

  it("solde insuffisant : 400 et aucune ecriture comptable", async () => {
    const recordMovement = jest.fn().mockRejectedValue(new BadRequestException("Solde insuffisant dans le fonds"));
    const { svc, ledger } = build({ payroll: validated, recordMovement });
    await expect(svc.markPayrollPaid(7, 3, 1)).rejects.toThrow(/Solde insuffisant/);
    expect(ledger.post).not.toHaveBeenCalled(); // la transaction (passage a paye) est annulee
  });

  it("fonds d une autre organisation : refuse avant tout paiement", async () => {
    const assertFundUsable = jest.fn().mockRejectedValue(new NotFoundException("Fonds introuvable"));
    const { svc, db, funds } = build({ payroll: validated, assertFundUsable });
    await expect(svc.markPayrollPaid(7, 3, 2)).rejects.toThrow(NotFoundException);
    expect(db.transaction).not.toHaveBeenCalled();
    expect(funds.recordMovement).not.toHaveBeenCalled();
  });

  it("validation du fonds a la creation/modification du contrat (garde multi-org)", async () => {
    const assertFundUsable = jest.fn().mockRejectedValue(new NotFoundException("Fonds introuvable"));
    const { svc } = build({ payroll: validated, assertFundUsable });
    jest.spyOn(svc as any, "validatePayrollRefs").mockResolvedValue(undefined);
    jest.spyOn(svc as any, "validateContractRefs").mockResolvedValue(undefined);
    await expect(svc.createPayroll({ userId: 1, period: "2026-11", fundId: 9 } as any, 2)).rejects.toThrow();
    await expect(svc.createContract({ userId: 1, contractType: "CDI", startDate: "2026-01-01", fundId: 9 } as any, 2)).rejects.toThrow();
    expect(assertFundUsable).toHaveBeenCalledTimes(2);
    expect(assertFundUsable).toHaveBeenCalledWith(9, 2);
  });

  it("idempotence : un 2e paiement ne debite pas (statut deja paye, ou conditionnel a 0 ligne)", async () => {
    const paid = build({ payroll: { ...validated, status: "paid" } });
    await expect(paid.svc.markPayrollPaid(7, 3, 1)).rejects.toThrow(BadRequestException);
    expect(paid.funds.recordMovement).not.toHaveBeenCalled();
    const race = build({ payroll: validated, affected: 0 });
    await expect(race.svc.markPayrollPaid(7, 3, 1)).rejects.toThrow(/deja paye/);
    expect(race.funds.recordMovement).not.toHaveBeenCalled();
  });

  it("suppression d un bulletin paye par fonds : voidBySource", async () => {
    const { svc, funds } = build({ payroll: { ...validated, status: "paid" } });
    jest.spyOn(svc, "deleteRow").mockResolvedValue({ message: "ok" } as any);
    (svc as any).db.select = jest.fn(() => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) }));
    await svc.deletePayroll(7, 1, 3);
    expect(funds.voidBySource).toHaveBeenCalledWith("payroll", 7, expect.any(String), 1, 3);
  });
});
