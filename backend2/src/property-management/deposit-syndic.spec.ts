import { BadRequestException } from "@nestjs/common";
import { PropertyManagementService } from "./property-management.service";
import { LeaseSyndicService } from "./lease-syndic.service";
import type { SyndicDue } from "./lease-syndic";

// Caution et reprise : part syndic (migration 0348). Cas reel bail 11 : retenue 6425 creditee en
// Maintenance, reclassee 6400 en loyer (paiement 479) alors qu elle contenait 400 de syndic.

function fakeDb(selectQueue: any[][] = []) {
  const rec = { inserts: [] as any[], sets: [] as any[], selectQueue };
  const chain = (resolve: () => unknown): any => {
    const p: any = new Proxy(function () {}, {
      get: (_t, prop) => (prop === "then" ? (ok: any, ko: any) => Promise.resolve().then(resolve).then(ok, ko) : () => p),
    });
    return p;
  };
  let nextId = 100;
  const api: any = {
    select: () => chain(() => rec.selectQueue.shift() ?? []),
    insert: () => ({ values: (v: any) => { rec.inserts.push(v); return Promise.resolve([{ insertId: nextId++ }]); } }),
    update: () => ({ set: (v: any) => { rec.sets.push(v); return chain(() => [{ affectedRows: 1 }]); } }),
  };
  api.transaction = jest.fn(async (cb: any) => cb(api));
  return { db: api, rec };
}

const MAINT = 800;
const REVENUE = 700;
const TD = 55;
const CASH = 10;
const LEASE = { id: 11, organizationId: 1, propertyId: 4, unitId: 7, status: "ended", terminationDate: "2026-10-31", startDate: "2025-11-01", rentAmount: "3200", currencyId: 1, reference: "B-11", nextInvoiceDate: null, rentProrationEnabled: 0, allocationLedgerAt: null };
const DEP = { id: 3, amount: "9000.00", returnedAmount: "2575.00", deductionAmount: "6425.00", rentAppliedAmount: "0.00", currencyId: 1, status: "returned", isActive: 1 };
const LINES = [
  { periodStart: "2026-09-01", periodEnd: null, dueDate: "2026-09-01", amount: 3200, remaining: 3200, prorated: false },
  { periodStart: "2026-10-01", periodEnd: null, dueDate: "2026-10-01", amount: 3200, remaining: 3200, prorated: false },
];
const DUES: SyndicDue[] = [
  { feeId: 1, fundId: 5, month: "2026-09", dueDate: "2026-09-01", dueCents: 20000, paidCents: 0, remainingCents: 20000 },
  { feeId: 1, fundId: 5, month: "2026-10", dueDate: "2026-10-01", dueCents: 20000, paidCents: 0, remainingCents: 20000 },
];

function makeSvc(queue: any[][]) {
  const { db, rec } = fakeDb(queue);
  const svc = Object.create(PropertyManagementService.prototype) as any;
  svc.db = db;
  svc.logger = { warn: jest.fn(), error: jest.fn() };
  svc.ledger = { post: jest.fn().mockResolvedValue({ id: 950 }), reverse: jest.fn().mockResolvedValue({}) };
  svc.leaseAllocations = { getLeaseDueState: jest.fn(), rebuildForLease: jest.fn() };
  svc.getLeaseOrThrow = jest.fn().mockResolvedValue(LEASE);
  svc.currencyDecimals = jest.fn().mockResolvedValue(2);
  svc.noticeDueLines = jest.fn().mockResolvedValue({ lines: LINES });
  svc.getRentPaymentType = jest.fn().mockResolvedValue({ debitAccountId: 1, creditAccountId: REVENUE });
  svc.getOrCreateLiabilitySubAccount = jest.fn(async (name: string) => (name === "Factures a payer" ? 66 : TD));
  svc.getOrCreateExpenseSubAccount = jest.fn().mockResolvedValue(MAINT);
  svc.getRealEstateTaxTypeOptional = jest.fn().mockResolvedValue(null);
  svc.resolveRoutedTreasuryAccount = jest.fn().mockResolvedValue(CASH);
  svc.allocateAfterPayment = jest.fn().mockResolvedValue(null);
  svc.advanceLeaseInvoiceDateIfCovered = jest.fn().mockResolvedValue(undefined);
  svc.publishPaymentUpdate = jest.fn().mockResolvedValue(undefined);
  svc.releaseDepositReservation = jest.fn().mockResolvedValue(undefined);
  svc.findPayment = jest.fn(async (id: number) => ({ id }));
  const real = new LeaseSyndicService(db, {} as any);
  svc.leaseSyndic = {
    syndicContext: jest.fn().mockResolvedValue({ fees: [{ id: 1 }], dues: DUES, currencyId: 1 }),
    planAllocation: (d: SyndicDue[], c: number, f?: number | null) => real.planAllocation(d, c, f),
    recordSyndicPart: jest.fn().mockResolvedValue({ feePaymentIds: [7], fundId: 5, movementId: 77, amount: "400.00", sourceType: "deposit_syndic", sourceId: 7 }),
  };
  return { svc, rec, db };
}

describe("reclassifyDepositRetention avec syndicAmount", () => {
  const body = { amount: 6000, payableAmount: 25, syndicAmount: 400, applicationDate: "2026-12-02" };

  it("6000 loyer + 25 a payer + 400 syndic = retenue 6425 ; syndic : debit Maintenance / credit Caisse vers la caisse du fonds", async () => {
    const { svc, rec } = makeSvc([[DEP], [], [{ id: 50 }]]);
    const order: string[] = [];
    svc.leaseSyndic.recordSyndicPart.mockImplementation(async () => { order.push("syndic"); return { amount: "400.00" }; });
    svc.ledger.post.mockImplementation(async () => { order.push("ledger"); return {}; });
    const res = await svc.reclassifyDepositRetention(11, body, 1, "all", 3);
    expect(order[0]).toBe("syndic");
    expect(svc.leaseSyndic.recordSyndicPart).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      rentPaymentId: null,
      currencyId: 1,
      fundingLines: expect.objectContaining({ debitAccountId: MAINT, creditAccountId: CASH }),
      allocations: [expect.objectContaining({ month: "2026-09", cents: 20000 }), expect.objectContaining({ month: "2026-10", cents: 20000 })],
    }));
    const rent = svc.ledger.post.mock.calls[0][0];
    expect(rent.lines).toEqual([
      expect.objectContaining({ accountId: MAINT, side: "DEBIT", amount: 6000 }),
      expect.objectContaining({ accountId: REVENUE, side: "CREDIT", amount: 6000 }),
    ]);
    expect(res.retention).toEqual({ deductionAmount: 6425, reclassified: 6425, remainingRetention: 0 });
    expect(res.syndic).toBeDefined();
    expect(rec.inserts.find((v: any) => v.method === "deposit").amount).toBe("6000");
  });

  it("echec de la part syndic : tout le cumul reserve est rendu, aucun paiement de loyer", async () => {
    const { svc, rec } = makeSvc([[DEP], [], [{ id: 50 }]]);
    svc.leaseSyndic.recordSyndicPart.mockRejectedValue(new BadRequestException("Fonds desactive"));
    await expect(svc.reclassifyDepositRetention(11, body, 1, "all", 3)).rejects.toThrow(/Fonds desactive/);
    expect(svc.releaseDepositReservation).toHaveBeenCalledWith(3, 1, 6425);
    expect(rec.inserts).toHaveLength(0);
  });

  it("syndic au-dela du syndic du (401 > 400) : 400 SYNDIC_EXCEEDS_DUE, rien d ecrit", async () => {
    const { svc, rec } = makeSvc([[DEP], [], [{ id: 50 }]]);
    const err: any = await svc.reclassifyDepositRetention(11, { ...body, syndicAmount: 401 }, 1, "all", 3).catch((e: any) => e);
    expect(err.response?.code).toBe("SYNDIC_EXCEEDS_DUE");
    expect(rec.sets).toHaveLength(0);
  });
});

describe("restitution de caution avec syndicAmount", () => {
  it("la part syndic reduit les degats et n entre pas dans deduction_amount", async () => {
    const held = { id: 3, amount: "9000.00", rentAppliedAmount: "0.00", currencyId: 1, status: "held", isActive: 1 };
    const { svc } = makeSvc([]);
    svc.depositDuesContext = jest.fn().mockResolvedValue({ dues: [], terminationDate: "2026-10-31", flagged: false, decimals: 2 });
    const plan = await svc.planDepositReturn(LEASE, held, { returnDate: "2026-11-05", deductionAmount: 1000, payableAmount: 100, syndicAmount: 400, rentAmount: 0 }, 1);
    expect(plan).toMatchObject({ deduction: 1000, payable: 100, syndic: 400, rent: 0, damages: 500, returned: 8000 });
    const none = await svc.planDepositReturn(LEASE, held, { returnDate: "2026-11-05", deductionAmount: 1000, payableAmount: 100, rentAmount: 0 }, 1);
    expect(none).toMatchObject({ syndic: 0, damages: 900 });
    await expect(svc.planDepositReturn(LEASE, held, { returnDate: "2026-11-05", deductionAmount: 1000, payableAmount: 700, syndicAmount: 400 }, 1)).rejects.toThrow(BadRequestException);
  });
});

describe("split-syndic (reprise paiement 479 = 6000 loyer + 400 syndic)", () => {
  const P479 = { id: 479, leaseId: 11, status: "paid", transactionId: 5, amount: "6400.00", method: "deposit", securityDepositId: 3, paymentDate: "2026-12-02", currencyId: 1, notes: "Payé par la retenue sur caution", taxAmount: null, reference: null };
  const FEE = { id: 1, leaseId: 11, kind: "syndic", isActive: 1 };
  const ORIG_TX = { debitId: MAINT, creditId: REVENUE };
  const input = { syndicAmount: 400, feeId: 1, reason: "Syndic inclus dans le paiement", dryRun: false };

  it("dryRun (defaut) : apercu sans aucune ecriture", async () => {
    const { svc, rec } = makeSvc([[P479], [], [FEE], [ORIG_TX]]);
    const res = await svc.splitPaymentSyndic(11, 479, { ...input, dryRun: undefined }, 1, 3);
    expect(res).toMatchObject({ dryRun: true, originalAmount: "6400.00", rentAmount: "6000.00", syndicAmount: "400.00", rentDebitAccountId: MAINT, securityDepositId: 3 });
    expect(rec.inserts).toHaveLength(0);
    expect(rec.sets).toHaveLength(0);
    expect(svc.ledger.post).not.toHaveBeenCalled();
  });

  it("execution : ancien paiement voided, loyer 6000 recree (meme compte debite, meme caution), syndic 400, origine contre-passee", async () => {
    const NEW = { id: 101, amount: "6000.00", transactionId: 100, paymentDate: "2026-12-02", currencyId: 1, notes: "n", taxAmount: null };
    const { svc, rec } = makeSvc([[P479], [], [FEE], [ORIG_TX], [NEW], [ORIG_TX], [{ id: 900, status: "posted", reversedById: null }]]);
    const res = await svc.splitPaymentSyndic(11, 479, input, 1, 3);
    expect(rec.sets[0]).toMatchObject({ status: "voided" });
    expect(rec.sets.some((s: any) => "rentAppliedAmount" in s)).toBe(false); // caution intacte
    const pay = rec.inserts.find((v: any) => v.leaseId === 11 && v.paymentDate);
    expect(pay).toMatchObject({ amount: "6000", method: "deposit", securityDepositId: 3, status: "paid" });
    expect(pay.notes).toContain("[split-syndic:479]");
    expect(svc.leaseSyndic.recordSyndicPart).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      rentPaymentId: 101,
      fundingLines: expect.objectContaining({ debitAccountId: MAINT, creditAccountId: CASH }),
    }));
    expect(svc.ledger.post.mock.calls[0][0].lines).toEqual([
      expect.objectContaining({ accountId: MAINT, side: "DEBIT", amount: 6000 }),
      expect.objectContaining({ accountId: REVENUE, side: "CREDIT", amount: 6000 }),
    ]);
    expect(svc.ledger.post.mock.calls[0][0].idempotencyKey).toBe("rent-payment:101");
    expect(svc.ledger.reverse).toHaveBeenCalledWith(900, expect.stringContaining("#479"), 1, 3);
    expect(res).toMatchObject({ dryRun: false, replacementPaymentId: 101, reversedOriginal: true });
  });

  it("idempotent : 2e appel = remplacement retrouve, aucune recreation, ledger complete si besoin", async () => {
    const NEW = { id: 101, amount: "6000.00", transactionId: 100, paymentDate: "2026-12-02", currencyId: 1, notes: "n", taxAmount: null };
    const { svc, rec } = makeSvc([[{ ...P479, status: "voided" }], [{ id: 101 }], [NEW], [ORIG_TX], [{ id: 900, status: "reversed", reversedById: 901 }]]);
    const res = await svc.splitPaymentSyndic(11, 479, input, 1, 3);
    expect(res).toMatchObject({ alreadySplit: true, replacementPaymentId: 101, reversedOriginal: false });
    expect(rec.inserts).toHaveLength(0);
    expect(svc.leaseSyndic.recordSyndicPart).not.toHaveBeenCalled();
    expect(svc.ledger.reverse).not.toHaveBeenCalled();
  });

  it("refus : syndic >= paiement, frais syndic absent, motif vide", async () => {
    let ctx = makeSvc([[P479], []]);
    await expect(ctx.svc.splitPaymentSyndic(11, 479, { ...input, syndicAmount: 6400 }, 1, 3)).rejects.toThrow(BadRequestException);
    ctx = makeSvc([[P479], [], []]);
    await expect(ctx.svc.splitPaymentSyndic(11, 479, input, 1, 3)).rejects.toThrow(/Frais syndic/);
    ctx = makeSvc([]);
    await expect(ctx.svc.splitPaymentSyndic(11, 479, { ...input, reason: " " }, 1, 3)).rejects.toThrow(/motif/);
  });
});
