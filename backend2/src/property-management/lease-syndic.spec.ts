import { BadRequestException, ConflictException } from "@nestjs/common";
import { realEstateLeaseFeePayments, realEstateRentPayments, transactions } from "../database/schema";
import { allocateSyndic, buildSyndicDues, cents, planSyndicSplit, type SyndicDue } from "./lease-syndic";
import { LeaseSyndicService } from "./lease-syndic.service";
import { PropertyManagementService } from "./property-management.service";

// Syndic mensuel par bail (migration 0348) : calculs en centimes, part syndic hors loyer.

const fee = (over: any = {}) => ({ id: 1, amount: "400.00", frequency: "monthly", startDate: "2026-09-05", endDate: null, fundId: 5, currencyId: 1, ...over });

describe("lease-syndic : calculs purs", () => {
  it("echeances mensuelles jusqu a asOf, jour du frais, paye deduit", () => {
    const dues = buildSyndicDues([fee()], [{ leaseFeeId: 1, dueDate: "2026-09-05", amountPaid: "400.00" }], { asOf: "2026-11-20" });
    expect(dues.map((d) => [d.month, d.dueDate, d.remainingCents])).toEqual([
      ["2026-09", "2026-09-05", 0],
      ["2026-10", "2026-10-05", 40000],
      ["2026-11", "2026-11-05", 40000],
    ]);
  });

  it("jour plafonne au dernier jour du mois ; fin du frais / du bail respectee", () => {
    const dues = buildSyndicDues([fee({ startDate: "2026-01-31", endDate: "2026-03-15" })], [], { asOf: "2026-12-01" });
    expect(dues.map((d) => d.dueDate)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    const ended = buildSyndicDues([fee()], [], { asOf: "2026-12-01", leaseEnd: "2026-10-10" });
    expect(ended.map((d) => d.month)).toEqual(["2026-09", "2026-10"]);
  });

  it("imputation syndic : plus ancien d abord ; refus au-dela du syndic du", () => {
    const dues = buildSyndicDues([fee()], [{ leaseFeeId: 1, dueDate: "2026-09-05", amountPaid: "150.00" }], { asOf: "2026-10-31" });
    expect(allocateSyndic(dues, 30000).map((a) => [a.month, a.cents])).toEqual([["2026-09", 25000], ["2026-10", 5000]]);
    expect(() => allocateSyndic(dues, 65001)).toThrow(BadRequestException);
  });

  it("proposition : mois le plus ancien d abord, dans un mois loyer puis syndic (cas 6400 = 6000 + 400)", () => {
    const syndicDues = buildSyndicDues([fee({ startDate: "2026-10-01" })], [], { asOf: "2026-11-30" });
    const rentDues = [{ periodStart: "2026-10-01", remainingCents: 600000 }, { periodStart: "2026-11-01", remainingCents: 600000 }];
    expect(planSyndicSplit({ totalCents: 640000, rentDues, syndicDues })).toMatchObject({ rentCents: 600000, syndicCents: 40000 });
    expect(planSyndicSplit({ totalCents: 620000, rentDues, syndicDues })).toMatchObject({ rentCents: 600000, syndicCents: 20000 });
    expect(planSyndicSplit({ totalCents: 1280000, rentDues, syndicDues })).toMatchObject({ rentCents: 1200000, syndicCents: 80000 });
    // Surplus au-dela des echeances = loyer (avance), jamais du syndic non du.
    expect(planSyndicSplit({ totalCents: 1300000, rentDues, syndicDues }).syndicCents).toBe(80000);
    // Syndic d un mois ancien deja paye cote loyer : il passe avant le loyer du mois suivant.
    const old = planSyndicSplit({ totalCents: 640000, rentDues: [{ periodStart: "2026-10-01", remainingCents: 0 }, { periodStart: "2026-11-01", remainingCents: 600000 }], syndicDues });
    expect(old.allocations.map((a) => [a.month, a.cents])).toEqual([["2026-10", 40000]]);
    expect(old.rentCents).toBe(600000);
  });

  it("montants : 2 decimales max, jamais d arrondi", () => {
    expect(cents("0.10") + cents("0.20")).toBe(cents("0.30"));
    expect(() => cents("1.005")).toThrow(BadRequestException);
  });
});

// ---------------------------------------------------------------- service

function chainDb(selectQueue: any[][]) {
  const rec = { inserts: [] as { table: any; vals: any }[], sets: [] as { table: any; set: any }[] };
  let id = 30;
  const chain = (resolve: () => unknown): any => {
    const p: any = new Proxy(function () {}, {
      get: (_t, prop) => (prop === "then" ? (ok: any, ko: any) => Promise.resolve().then(resolve).then(ok, ko) : () => p),
    });
    return p;
  };
  const db: any = {
    select: () => chain(() => selectQueue.shift() ?? []),
    insert: (table: any) => ({ values: (vals: any) => { rec.inserts.push({ table, vals }); return Promise.resolve([{ insertId: id++ }]); } }),
    update: (table: any) => ({ set: (set: any) => { rec.sets.push({ table, set }); return chain(() => [{ affectedRows: 1 }]); } }),
  };
  db.transaction = async (cb: any) => cb(db);
  return { db, rec };
}

const dueRow = (month: string, remainingCents: number, over: Partial<SyndicDue> = {}): SyndicDue => ({
  feeId: 1, fundId: 5, month, dueDate: `${month}-05`, dueCents: 40000, paidCents: 40000 - remainingCents, remainingCents, ...over,
});

describe("LeaseSyndicService", () => {
  const funds = () => ({
    recordMovement: jest.fn().mockResolvedValue({ movement: { id: 77, journalEntryId: 900 }, idempotent: false }),
    voidBySource: jest.fn().mockResolvedValue({ id: 77 }),
    fundForProperty: jest.fn().mockResolvedValue({ id: 5 }),
  });

  it("part syndic d un paiement : lignes de frais + credit du fonds tenant_syndic:<paiement>", async () => {
    const { db, rec } = chainDb([]);
    const f = funds();
    const svc = new LeaseSyndicService(db, f as any);
    const res = await svc.recordSyndicPart(db, {
      lease: { id: 11, propertyId: 3 },
      orgId: 1,
      allocations: [
        { feeId: 1, fundId: 5, month: "2026-10", dueDate: "2026-10-05", dueCents: 40000, cents: 40000 },
        { feeId: 1, fundId: 5, month: "2026-11", dueDate: "2026-11-05", dueCents: 40000, cents: 10050 },
      ],
      currencyId: 1,
      date: "2026-11-20",
      method: "cash",
      rentPaymentId: 479,
    });
    const rows = rec.inserts.filter((i) => i.table === realEstateLeaseFeePayments).map((i) => i.vals);
    expect(rows).toEqual([
      expect.objectContaining({ organizationId: 1, leaseFeeId: 1, amountPaid: "400.00", status: "paid", rentPaymentId: 479 }),
      expect.objectContaining({ amountPaid: "100.50", status: "partially_paid", rentPaymentId: 479 }),
    ]);
    expect(f.recordMovement).toHaveBeenCalledWith(db, expect.objectContaining({
      fundId: 5, orgId: 1, direction: "credit", amount: "500.50", currencyId: 1, sourceType: "tenant_syndic", sourceId: 479, propertyId: 3,
    }));
    expect(rec.sets[0].set).toEqual({ fundMovementId: 77, journalEntryId: 900 });
    expect(res).toMatchObject({ amount: "500.50", movementId: 77, sourceType: "tenant_syndic" });
  });

  it("sans paiement de loyer (caution) : deposit_syndic:<1re ligne>, lignes d origine transmises", async () => {
    const { db } = chainDb([]);
    const f = funds();
    const svc = new LeaseSyndicService(db, f as any);
    const fundingLines = { debitAccountId: 40, creditAccountId: 41 };
    await svc.recordSyndicPart(db, {
      lease: { id: 11, propertyId: 3 }, orgId: 1, currencyId: 1, date: "2026-11-20", rentPaymentId: null, fundingLines,
      allocations: [{ feeId: 1, fundId: 5, month: "2026-10", dueDate: "2026-10-05", dueCents: 40000, cents: 40000 }],
    });
    expect(f.recordMovement.mock.calls[0][1]).toMatchObject({ sourceType: "deposit_syndic", sourceId: 30, fundingLines });
  });

  it("rejeu (mouvement deja present) : 409, la transaction est annulee", async () => {
    const { db } = chainDb([]);
    const f = funds();
    f.recordMovement.mockResolvedValue({ movement: { id: 77 }, idempotent: true });
    const svc = new LeaseSyndicService(db, f as any);
    await expect(svc.recordSyndicPart(db, {
      lease: { id: 11, propertyId: 3 }, orgId: 1, currencyId: 1, date: "2026-11-20", rentPaymentId: 479,
      allocations: [{ feeId: 1, fundId: 5, month: "2026-10", dueDate: "2026-10-05", dueCents: 40000, cents: 40000 }],
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("annulation liee au paiement : mouvement du fonds annule puis lignes voided", async () => {
    const { db, rec } = chainDb([
      [{ id: 30, amountPaid: "400.00", fundMovementId: 77 }, { id: 31, amountPaid: "0.50", fundMovementId: 77 }],
      [{ sourceType: "tenant_syndic", sourceId: 479 }],
    ]);
    const f = funds();
    const svc = new LeaseSyndicService(db, f as any);
    const res = await svc.voidForRentPayment(479, "erreur", 1, 3);
    expect(f.voidBySource).toHaveBeenCalledWith("tenant_syndic", 479, "erreur", 1, 3);
    expect(rec.sets[0].set).toEqual({ status: "voided" });
    expect(res).toEqual({ voided: 2, cents: 40050 });
  });

  it("frais syndic : fonds du batiment du bail (meme org + meme bien), mensuel, devise du bail, un seul actif", async () => {
    const lease = { id: 11, organizationId: 1, propertyId: 3, currencyId: 1, startDate: "2026-01-01" };
    let ctx = chainDb([[lease], [], [{ id: 9 }]]);
    const f = funds();
    let svc = new LeaseSyndicService(ctx.db, f as any);
    await svc.createFee(11, { kind: "syndic", amount: 400 }, 1, 2);
    expect(f.fundForProperty).toHaveBeenCalledWith(3, 1, null);
    expect(ctx.rec.inserts[0].vals).toMatchObject({ organizationId: 1, leaseId: 11, kind: "syndic", amount: "400.00", currencyId: 1, frequency: "monthly", startDate: "2026-01-01", fundId: 5, name: "Syndic" });

    ctx = chainDb([[lease], [{ id: 8 }]]);
    svc = new LeaseSyndicService(ctx.db, f as any);
    await expect(svc.createFee(11, { kind: "syndic", amount: 400 }, 1)).rejects.toBeInstanceOf(ConflictException);

    ctx = chainDb([[lease]]);
    svc = new LeaseSyndicService(ctx.db, f as any);
    await expect(svc.createFee(11, { kind: "syndic", amount: 400, frequency: "annual" }, 1)).rejects.toThrow(/mensuel/);
    ctx = chainDb([[lease]]);
    svc = new LeaseSyndicService(ctx.db, f as any);
    await expect(svc.createFee(11, { kind: "syndic", amount: 400, currencyId: 2 }, 1)).rejects.toThrow(/devise du bail/);
  });

  it("modification : montant fige des qu un paiement existe ; desactivation = is_active 0", async () => {
    let ctx = chainDb([[{ id: 1, startDate: "2026-01-01", endDate: null }], [{ id: 30 }]]);
    let svc = new LeaseSyndicService(ctx.db, funds() as any);
    await expect(svc.updateFee(11, 1, { amount: 500 }, 1)).rejects.toThrow(/paiements existent/);
    ctx = chainDb([[{ id: 1, startDate: "2026-01-01", endDate: null }], [{ id: 1 }]]);
    svc = new LeaseSyndicService(ctx.db, funds() as any);
    await svc.updateFee(11, 1, { isActive: false }, 1);
    expect(ctx.rec.sets[0].set).toEqual({ isActive: 0 });
  });
});

// ------------------------------------------------------ encaissement de loyer

const LEASE = { id: 11, organizationId: 1, propertyId: 3, unitId: 7, status: "active", startDate: "2026-01-01", endDate: null, rentAmount: "6000", currencyId: 1, reference: "B-11", nextInvoiceDate: null, rentProrationEnabled: 0 };

function makePm(selectQueue: any[][] = [], syndicDues: SyndicDue[] = [dueRow("2026-10", 40000), dueRow("2026-11", 40000)]) {
  const { db, rec } = chainDb(selectQueue);
  db.transaction = jest.fn(async (cb: any) => cb(db));
  const svc = Object.create(PropertyManagementService.prototype) as any;
  svc.db = db;
  svc.logger = { warn: jest.fn(), error: jest.fn() };
  svc.leaseAllocations = { validateExplicit: jest.fn(), onPaymentCreated: jest.fn(), rebuildForLease: jest.fn() };
  svc.getLeaseOrThrow = jest.fn().mockResolvedValue(LEASE);
  svc.saveProofFile = jest.fn().mockResolvedValue(null);
  svc.ensureLeaseContractSigned = jest.fn().mockResolvedValue(undefined);
  svc.getRentPaymentType = jest.fn().mockResolvedValue({ debitAccountId: 1, creditAccountId: 2 });
  svc.resolvePaymentDebitAccount = jest.fn().mockResolvedValue(1);
  svc.ensureExists = jest.fn().mockResolvedValue(undefined);
  svc.resolveDefaultCurrency = jest.fn().mockResolvedValue(1);
  svc.currencyDecimals = jest.fn().mockResolvedValue(2);
  svc.getRealEstateTaxTypeOptional = jest.fn().mockResolvedValue(null);
  svc.advanceLeaseInvoiceDateIfCovered = jest.fn().mockResolvedValue(undefined);
  svc.syncProratedNextInvoiceDate = jest.fn().mockResolvedValue(undefined);
  svc.publishPaymentUpdate = jest.fn().mockResolvedValue(undefined);
  svc.releaseDepositReservation = jest.fn().mockResolvedValue(undefined);
  svc.findPayment = jest.fn().mockImplementation(async (id: number) => ({ id }));
  svc.ledger = { post: jest.fn().mockResolvedValue({ id: 500 }), reverse: jest.fn().mockResolvedValue({}) };
  svc.ownerNotifications = { notifyPaymentReceivedTenant: jest.fn(), notifyPaymentReceived: jest.fn() };
  const syndicSvc = new LeaseSyndicService(db, {} as any);
  svc.leaseSyndic = {
    syndicContext: jest.fn().mockResolvedValue({ fees: [{ id: 1 }], dues: syndicDues, currencyId: 1 }),
    planAllocation: (d: SyndicDue[], c: number, feeId?: number | null) => syndicSvc.planAllocation(d, c, feeId),
    recordSyndicPart: jest.fn().mockResolvedValue({ feePaymentIds: [40], fundId: 5, movementId: 77, amount: "400.00", sourceType: "tenant_syndic", sourceId: 30 }),
    voidForRentPayment: jest.fn().mockResolvedValue({ voided: 0, cents: 0 }),
  };
  return { svc, db, rec };
}

const PAY = { leaseId: 11, paymentDate: "2026-11-20", amount: 6400, method: "cash" } as any;

describe("createPayment avec part syndic", () => {
  it("6400 dont 400 syndic : le loyer (paiement, transaction, revenu) ne porte que 6000 ; syndic au fonds, meme transaction", async () => {
    const { svc, db, rec } = makePm();
    const res = await svc.createPayment({ ...PAY, syndicAmount: 400 }, 1, undefined, undefined, 9);
    const pay = rec.inserts.find((i) => i.table === realEstateRentPayments)!.vals;
    expect(pay.amount).toBe("6000");
    expect(rec.inserts.find((i) => i.table === transactions)!.vals.amount).toBe(6000);
    // Revenu loyer (credit) et caisse principale (debit) = part loyer seule.
    const lines = svc.ledger.post.mock.calls[0][0].lines;
    expect(lines).toEqual([
      expect.objectContaining({ accountId: 1, side: "DEBIT", amount: 6000 }),
      expect.objectContaining({ accountId: 2, side: "CREDIT", amount: 6000 }),
    ]);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(svc.leaseSyndic.recordSyndicPart).toHaveBeenCalledWith(db, expect.objectContaining({
      orgId: 1, currencyId: 1, rentPaymentId: 31, allocations: [expect.objectContaining({ month: "2026-10", cents: 40000 })],
    }));
    // Quittance / avis proprietaire (rentCollected) : montant loyer seul.
    expect(svc.ownerNotifications.notifyPaymentReceived).toHaveBeenCalledWith(31, 11, 6000, 1);
    expect(res.syndic).toMatchObject({ amount: "400.00" });
  });

  it("syndic > syndic restant du : 400, aucune ecriture", async () => {
    const { svc, rec } = makePm([], [dueRow("2026-11", 40000)]);
    await expect(svc.createPayment({ ...PAY, syndicAmount: 400.01 }, 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(rec.inserts).toHaveLength(0);
    expect(svc.ledger.post).not.toHaveBeenCalled();
  });

  it("syndic seul (part loyer nulle) ou devise differente : 400", async () => {
    let ctx = makePm();
    await expect(ctx.svc.createPayment({ ...PAY, amount: 400, syndicAmount: 400 }, 1)).rejects.toThrow(BadRequestException);
    ctx = makePm();
    await expect(ctx.svc.createPayment({ ...PAY, currencyId: 2, syndicAmount: 400 }, 1)).rejects.toThrow(/devise/);
    expect(ctx.rec.inserts).toHaveLength(0);
  });

  it("sans syndicAmount : comportement inchange (pas de transaction, syndic jamais lu)", async () => {
    const { svc, db, rec } = makePm();
    await svc.createPayment(PAY, 1);
    expect(rec.inserts.find((i) => i.table === realEstateRentPayments)!.vals.amount).toBe("6400");
    expect(db.transaction).not.toHaveBeenCalled();
    expect(svc.leaseSyndic.syndicContext).not.toHaveBeenCalled();
  });

  it("echec de la part syndic : erreur remontee, aucune ecriture ledger du loyer", async () => {
    const { svc } = makePm();
    svc.leaseSyndic.recordSyndicPart.mockRejectedValue(new BadRequestException("Fonds desactive"));
    await expect(svc.createPayment({ ...PAY, syndicAmount: 400 }, 1)).rejects.toThrow(/Fonds desactive/);
    expect(svc.ledger.post).not.toHaveBeenCalled();
  });
});

describe("allocation-preview : proposition loyer / syndic", () => {
  it("propose 6000 loyer + 400 syndic (mois ancien d abord, loyer puis syndic), avec la devise", async () => {
    const { svc } = makePm([[{ id: 1, code: "USD", symbol: "$" }]], [dueRow("2026-11", 40000)]);
    svc.rentDuesForSyndicSplit = jest.fn().mockResolvedValue([{ periodStart: "2026-11-01", remainingCents: 600000 }]);
    svc.leaseAllocations.previewAllocation = jest.fn().mockResolvedValue({ flagged: false, allocations: [] });
    const res = await svc.leaseAllocationPreview(11, 1, { amount: 6400, paymentDate: "2026-11-20" });
    expect(res.syndic).toMatchObject({ proposedSyndicAmount: "400.00", syndicAmount: "400.00", rentAmount: "6000.00", syndicDue: "400.00", currency: { code: "USD" } });
    expect(svc.leaseAllocations.previewAllocation).toHaveBeenCalledWith(11, 1, expect.objectContaining({ amount: 6000 }));
  });
});

describe("voidPayment avec part syndic", () => {
  const paid = { id: 30, leaseId: 11, status: "paid", transactionId: 5, amount: "6000.00", paymentDate: "2026-11-20", notes: "n", taxAmount: null };

  it("annule la part syndic AVANT la contre-passation du loyer", async () => {
    const { svc } = makePm([[paid], [{ id: 1, status: "posted" }]]);
    const order: string[] = [];
    svc.leaseSyndic.voidForRentPayment.mockImplementation(async () => { order.push("syndic"); return { voided: 1, cents: 40000 }; });
    svc.ledger.reverse.mockImplementation(async () => { order.push("reverse"); });
    const res = await svc.voidPayment(30, "erreur", 1, 3);
    expect(order).toEqual(["syndic", "reverse"]);
    expect(res.syndicVoided).toBe("400.00");
  });

  it("fonds qui deviendrait negatif : rien n est contre-passe", async () => {
    const { svc } = makePm([[paid]]);
    svc.leaseSyndic.voidForRentPayment.mockRejectedValue(new BadRequestException("solde du fonds deviendrait negatif"));
    await expect(svc.voidPayment(30, "erreur", 1, 3)).rejects.toThrow(/negatif/);
    expect(svc.ledger.reverse).not.toHaveBeenCalled();
  });

  it("paiement par caution : la part syndic redevient disponible sur la caution", async () => {
    const { svc } = makePm([[{ ...paid, method: "deposit", securityDepositId: 8 }], [{ status: "held" }], [{ id: 1, status: "posted" }]]);
    svc.leaseSyndic.voidForRentPayment.mockResolvedValue({ voided: 1, cents: 40000 });
    await svc.voidPayment(30, "erreur", 1, 3);
    expect(svc.releaseDepositReservation).toHaveBeenCalledWith(8, 1, 6400);
  });
});

// ------------------------------------------------- encaissement « syndic seul » (guichet)

describe("encaissement syndic seul", () => {
  const alloc = { feeId: 1, fundId: 5, month: "2026-10", dueDate: "2026-10-05", dueCents: 40000, cents: 25050 };
  const base = { lease: { id: 11, propertyId: 3 }, orgId: 1, allocations: [alloc], currencyId: 1, date: "2026-11-20", method: "cash", userId: 9 };
  const mkFunds = () => ({
    recordMovement: jest.fn().mockResolvedValue({ movement: { id: 77, journalEntryId: 900 }, idempotent: false }),
    voidBySource: jest.fn().mockResolvedValue({ id: 77 }),
  });

  it("part syndic seule : lignes de frais sans loyer + credit du fonds counter_syndic, aucune ligne de loyer", async () => {
    const { db, rec } = chainDb([[]]);
    const f = mkFunds();
    const res = await new LeaseSyndicService(db, f as any).recordCounterPayment(base);
    const rows = rec.inserts.filter((i) => i.table === realEstateLeaseFeePayments).map((i) => i.vals);
    expect(rows).toEqual([expect.objectContaining({ amountPaid: "250.50", status: "partially_paid", rentPaymentId: null })]);
    expect(rec.inserts.some((i) => i.table === realEstateRentPayments || i.table === transactions)).toBe(false);
    expect(f.recordMovement.mock.calls[0][1]).toMatchObject({ direction: "credit", amount: "250.50", currencyId: 1, sourceType: "counter_syndic", sourceId: 30, fundId: 5 });
    expect(res).toMatchObject({ amount: "250.50", movementId: 77, idempotent: false });
  });

  it("rejeu identique < 2 min : renvoie l existant, aucune ecriture", async () => {
    const { db, rec } = chainDb([[{ id: 30, amountPaid: "250.50", fundMovementId: 77 }]]);
    const f = mkFunds();
    const res = await new LeaseSyndicService(db, f as any).recordCounterPayment(base);
    expect(res).toMatchObject({ idempotent: true, movementId: 77, amount: "250.50" });
    expect(rec.inserts).toHaveLength(0);
    expect(f.recordMovement).not.toHaveBeenCalled();
  });

  it("annulation : mouvement counter_syndic contre-passe puis lignes voided ; refus si lie a un loyer", async () => {
    let ctx = chainDb([
      [{ id: 30, status: "partially_paid", rentPaymentId: null, fundMovementId: 77 }],
      [{ sourceType: "counter_syndic", sourceId: 30 }],
      [{ id: 30, amountPaid: "250.50" }],
    ]);
    const f = mkFunds();
    const res = await new LeaseSyndicService(ctx.db, f as any).voidCounterPayment(30, "erreur", 1, 9);
    expect(f.voidBySource).toHaveBeenCalledWith("counter_syndic", 30, expect.stringContaining("erreur"), 1, 9);
    expect(ctx.rec.sets[0].set).toEqual({ status: "voided" });
    expect(res).toEqual({ voided: 1, amount: "250.50" });

    ctx = chainDb([[{ id: 31, status: "paid", rentPaymentId: 479, fundMovementId: 78 }]]);
    await expect(new LeaseSyndicService(ctx.db, mkFunds() as any).voidCounterPayment(31, "x", 1)).rejects.toBeInstanceOf(BadRequestException);
    ctx = chainDb([[{ id: 32, status: "voided", rentPaymentId: null, fundMovementId: 79 }]]);
    await expect(new LeaseSyndicService(ctx.db, mkFunds() as any).voidCounterPayment(32, "x", 1)).rejects.toBeInstanceOf(ConflictException);
  });

  it("createSyndicPayment : contrat non signe = refus ; plafonne au syndic du ; devise differente refusee ; aucune ligne de loyer", async () => {
    let ctx = makePm();
    ctx.svc.leaseSyndic.recordCounterPayment = jest.fn().mockResolvedValue({ feePaymentIds: [40], fundId: 5, movementId: 77, amount: "400.00", sourceType: "counter_syndic", sourceId: 40, idempotent: false });
    const res = await ctx.svc.createSyndicPayment(11, { amount: 400, paymentDate: "2026-11-20" }, 1, 9);
    expect(ctx.svc.ensureLeaseContractSigned).toHaveBeenCalledWith(11);
    expect(ctx.svc.leaseSyndic.recordCounterPayment).toHaveBeenCalledWith(expect.objectContaining({
      orgId: 1, currencyId: 1, userId: 9, allocations: [expect.objectContaining({ month: "2026-10", cents: 40000 })],
    }));
    expect(ctx.rec.inserts).toHaveLength(0);
    expect(ctx.svc.ledger.post).not.toHaveBeenCalled();
    expect(res).toMatchObject({ amount: "400.00", currencyId: 1, leaseId: 11 });

    ctx = makePm();
    ctx.svc.ensureLeaseContractSigned.mockRejectedValue(new BadRequestException("Le contrat doit etre signe"));
    ctx.svc.leaseSyndic.recordCounterPayment = jest.fn();
    await expect(ctx.svc.createSyndicPayment(11, { amount: 400, paymentDate: "2026-11-20" }, 1, 9)).rejects.toThrow(/contrat/);
    expect(ctx.svc.leaseSyndic.recordCounterPayment).not.toHaveBeenCalled();

    ctx = makePm([], [dueRow("2026-11", 40000)]);
    ctx.svc.leaseSyndic.recordCounterPayment = jest.fn();
    await expect(ctx.svc.createSyndicPayment(11, { amount: 400.01, paymentDate: "2026-11-20" }, 1, 9)).rejects.toBeInstanceOf(BadRequestException);

    ctx = makePm();
    ctx.svc.leaseSyndic.recordCounterPayment = jest.fn();
    await expect(ctx.svc.createSyndicPayment(11, { amount: 100, currencyId: 2, paymentDate: "2026-11-20" }, 1, 9)).rejects.toThrow(/devise/);
  });
});
