import { BadRequestException, ConflictException } from "@nestjs/common";
import { PropertyManagementService } from "./property-management.service";

// Correction d'une retenue sur caution restituee creditee a tort en Maintenance (bail 11 prod :
// caution 9000, rendu 2575, retenue 6425 = 6400 echeances impayees + 25 facture a payer).

function fakeDb(selectQueue: any[][] = [], opts: { updateAffected?: number } = {}) {
  const rec = { inserts: [] as any[], sets: [] as any[], selectQueue };
  const chain = (resolve: () => unknown): any => {
    const p: any = new Proxy(function () {}, {
      get: (_t, prop) => {
        if (prop === "then") return (ok: any, ko: any) => Promise.resolve().then(resolve).then(ok, ko);
        return () => p;
      },
    });
    return p;
  };
  let nextId = 100;
  const api: any = {
    select: () => chain(() => rec.selectQueue.shift() ?? []),
    insert: () => ({ values: (v: any) => { rec.inserts.push(v); return Promise.resolve([{ insertId: nextId++ }]); } }),
    update: () => ({ set: (v: any) => { rec.sets.push(v); return chain(() => [{ affectedRows: opts.updateAffected ?? 1 }]); } }),
  };
  return { db: api, rec };
}

const TD = 55;
const PAYABLE = 66;
const MAINT = 800;
const REVENUE = 700;
const LEASE = { id: 11, organizationId: 1, propertyId: 4, unitId: 7, status: "ended", terminationDate: "2026-10-31", startDate: "2025-11-01", rentAmount: "3200", currencyId: 1, reference: "LEASE-1791055321988", nextInvoiceDate: null, rentProrationEnabled: 0, allocationLedgerAt: null };
const DEP = { id: 3, amount: "9000.00", returnedAmount: "2575.00", deductionAmount: "6425.00", rentAppliedAmount: "0.00", currencyId: 1, status: "returned", isActive: 1 };
const LINES = [
  { periodStart: "2026-09-01", periodEnd: null, dueDate: "2026-09-01", amount: 3200, remaining: 3200, prorated: false },
  { periodStart: "2026-10-01", periodEnd: null, dueDate: "2026-10-01", amount: 3200, remaining: 3200, prorated: false },
];
// Ordre des select : caution restituee, anti-rejeu, retenue legacy creditee en Maintenance.
const OK_QUEUE = () => [[DEP], [], [{ id: 50 }]];

function makeSvc(opts: { queue?: any[][]; updateAffected?: number } = {}) {
  const { db, rec } = fakeDb(opts.queue ?? OK_QUEUE(), { updateAffected: opts.updateAffected });
  const svc = Object.create(PropertyManagementService.prototype) as any;
  svc.db = db;
  svc.logger = { warn: jest.fn(), error: jest.fn() };
  svc.ledger = { post: jest.fn().mockResolvedValue({}), reverse: jest.fn().mockResolvedValue({}) };
  svc.leaseAllocations = { getLeaseDueState: jest.fn() };
  svc.getLeaseOrThrow = jest.fn().mockResolvedValue(LEASE);
  svc.currencyDecimals = jest.fn().mockResolvedValue(2);
  svc.noticeDueLines = jest.fn().mockResolvedValue({ lines: LINES });
  svc.getRentPaymentType = jest.fn().mockResolvedValue({ debitAccountId: 1, creditAccountId: REVENUE });
  svc.getOrCreateLiabilitySubAccount = jest.fn(async (name: string) => (name === "Factures a payer" ? PAYABLE : TD));
  svc.getOrCreateExpenseSubAccount = jest.fn().mockResolvedValue(MAINT);
  svc.getRealEstateTaxTypeOptional = jest.fn().mockResolvedValue(null);
  svc.allocateAfterPayment = jest.fn().mockResolvedValue(null);
  svc.advanceLeaseInvoiceDateIfCovered = jest.fn().mockResolvedValue(undefined);
  svc.publishPaymentUpdate = jest.fn().mockResolvedValue(undefined);
  svc.findPayment = jest.fn(async (id: number) => ({ id }));
  return { svc, rec };
}

const BODY = { amount: 6400, payableAmount: 25, payableLabel: "Facture electricite VILLA MONTFLEURY a payer", applicationDate: "2026-12-02" };
const call = (svc: any, body: any = {}) => svc.reclassifyDepositRetention(11, { ...BODY, ...body }, 1, "all", 3);
const codeOf = async (p: Promise<any>) => { try { await p; } catch (e: any) { return e?.response?.code ?? e?.message; } return null; };

describe("reclassifyDepositRetention", () => {
  it("ecritures equilibrees : Maintenance -> revenu loyer (6400) et Maintenance -> Factures a payer (25)", async () => {
    const { svc, rec } = makeSvc();
    const res = await call(svc);

    const [rent, payable] = svc.ledger.post.mock.calls.map((c: any[]) => c[0]);
    expect(rent.lines).toEqual([
      expect.objectContaining({ accountId: MAINT, side: "DEBIT", amount: 6400 }),
      expect.objectContaining({ accountId: REVENUE, side: "CREDIT", amount: 6400 }),
    ]);
    expect(rent.lines.some((l: any) => l.accountId === TD || l.accountId === 1 || l.accountId === 2)).toBe(false);
    expect(rent.idempotencyKey).toBe("rent-payment:101");
    expect(rent.reference).toBe("RENT-101");
    expect(payable.lines).toEqual([
      expect.objectContaining({ accountId: MAINT, side: "DEBIT", amount: 25 }),
      expect.objectContaining({ accountId: PAYABLE, side: "CREDIT", amount: 25, description: "Facture electricite VILLA MONTFLEURY a payer" }),
    ]);
    expect(payable.idempotencyKey).toBe("deposit-retention-payable:102");
    for (const e of [rent, payable]) {
      const d = e.lines.filter((l: any) => l.side === "DEBIT").reduce((s: number, l: any) => s + l.amount, 0);
      const c = e.lines.filter((l: any) => l.side === "CREDIT").reduce((s: number, l: any) => s + l.amount, 0);
      expect(d).toBe(c);
    }

    expect(rec.inserts[0]).toMatchObject({ type: "OD - Deposit Retention Reclassified to Rent", debitId: MAINT, creditId: REVENUE, amount: 6400, relatedId: "11" });
    expect(rec.inserts[1]).toMatchObject({ method: "deposit", status: "paid", securityDepositId: 3, transactionId: 100, amount: "6400" });
    expect(rec.inserts[2]).toMatchObject({ type: "OD - Deposit Retention Payable", debitId: MAINT, creditId: PAYABLE, amount: 25 });
    expect(rec.sets[0].rentAppliedAmount).toBeDefined();
    expect(svc.getOrCreateLiabilitySubAccount).toHaveBeenCalledWith("Factures a payer", 1);
    expect(svc.advanceLeaseInvoiceDateIfCovered).toHaveBeenCalled();
    expect(res.retention).toEqual({ deductionAmount: 6425, reclassified: 6425, remainingRetention: 0 });
    expect(res.allocations.map((a: any) => a.amount)).toEqual([3200, 3200]);
  });

  it("refuse si la caution n'est pas restituee", async () => {
    const { svc, rec } = makeSvc({ queue: [[]] });
    expect(await codeOf(call(svc))).toBe("DEPOSIT_NOT_RETURNED");
    expect(rec.inserts).toHaveLength(0);
  });

  it("refuse un depassement de la retenue restante (y compris deja reclassee)", async () => {
    const a = makeSvc();
    expect(await codeOf(call(a.svc, { payableAmount: 26 }))).toBe("RETENTION_EXCEEDED");
    expect(a.rec.inserts).toHaveLength(0);
    expect(a.rec.sets).toHaveLength(0);

    const b = makeSvc({ queue: [[{ ...DEP, rentAppliedAmount: "6425.00" }], []] });
    expect(await codeOf(call(b.svc, { amount: 0, payableAmount: 25 }))).toBe("RETENTION_EXCEEDED");
    expect(b.svc.ledger.post).not.toHaveBeenCalled();
  });

  it("refuse une part loyers superieure aux echeances impayees", async () => {
    const { svc, rec } = makeSvc();
    await expect(call(svc, { amount: 6425, payableAmount: undefined })).rejects.toThrow(/loyers impayes/);
    expect(rec.inserts).toHaveLength(0);
  });

  it("refuse si la retenue n'a pas ete creditee en Maintenance", async () => {
    const { svc, rec } = makeSvc({ queue: [[DEP], [], []] });
    expect(await codeOf(call(svc))).toBe("RETENTION_NOT_IN_MAINTENANCE");
    expect(rec.inserts).toHaveLength(0);
  });

  it("anti-rejeu : renvoie le paiement existant sans rien ecrire", async () => {
    const { svc, rec } = makeSvc({ queue: [[DEP], [{ id: 77 }]] });
    const res = await call(svc);
    expect(res.replayed).toBe(true);
    expect(svc.findPayment).toHaveBeenCalledWith(77, 1);
    expect(rec.inserts).toHaveLength(0);
    expect(rec.sets).toHaveLength(0);
    expect(svc.ledger.post).not.toHaveBeenCalled();
  });

  it("reservation perdue (rejeu concurrent) -> 409 sans ecriture", async () => {
    const { svc, rec } = makeSvc({ updateAffected: 0 });
    await expect(call(svc)).rejects.toBeInstanceOf(ConflictException);
    expect(rec.inserts).toHaveLength(0);
    expect(svc.ledger.post).not.toHaveBeenCalled();
  });

  it("montant nul ou decimales en trop -> 400", async () => {
    const a = makeSvc();
    await expect(call(a.svc, { amount: 0, payableAmount: undefined })).rejects.toBeInstanceOf(BadRequestException);
    const b = makeSvc();
    await expect(call(b.svc, { amount: 6399.999 })).rejects.toThrow(/decimales/);
  });
});
