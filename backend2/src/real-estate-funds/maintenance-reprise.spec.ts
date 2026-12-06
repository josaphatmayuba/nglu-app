import {
  applyReprisePlan,
  buildReprisePlan,
  coverKey,
  type FundDebitMovement,
  type LegacyPayment,
  type RepriseData,
} from "./maintenance-reprise";
import { ledgerPendingEntries, realEstateMaintenanceCostPayments } from "../database/schema";

const legacy = (over: Partial<LegacyPayment> = {}): LegacyPayment => ({
  paymentId: 21,
  costId: 7,
  ticketId: 3,
  propertyId: 4,
  amount: "43.48",
  currencyId: 1,
  paymentMethod: "cash",
  date: "2026-11-14",
  dateSource: "paid_date",
  costType: "materiel",
  description: "Peinture",
  vendorName: null,
  relatedId: "mp:21",
  idempotencyKey: "maintenance-cost-payment:21",
  pendingIds: [501],
  pendingAmount: "100000.00",
  pendingCurrencyId: 285,
  pendingCreditAccountId: 1,
  postedEntryId: null,
  workflowInstanceIds: [801],
  ...over,
});

const mv = (over: Partial<FundDebitMovement> = {}): FundDebitMovement => ({
  movementId: 2,
  paymentId: 129,
  sourceType: "maintenance_payment",
  amount: "20000.00",
  currencyId: 285,
  movementDate: "2026-12-05",
  paymentMethod: "cash",
  active: true,
  journalEntryId: 1240,
  coverEntryId: null,
  coverReversed: false,
  ...over,
});

const data = (over: Partial<RepriseData> = {}): RepriseData => ({
  orgId: 1,
  ownerId: 1,
  ownerName: "OWNER",
  fund: { id: 2, name: "Compte maintenance - OWNER", treasuryId: 129, counterpartId: 130 },
  cashByMethod: { cash: 1, bank: 2 },
  maintenanceExpenseIds: [18],
  legacy: [legacy(), legacy({ paymentId: 30, amount: "1500.00", currencyId: 285, pendingAmount: "1500.00", pendingCurrencyId: 285, relatedId: "mp:30", pendingIds: [502], workflowInstanceIds: [802] })],
  movements: [mv()],
  cleanups: [],
  creditMovementCount: 0,
  balances: [
    { accountId: 1, currencyId: 285, debit: "10000.00", credit: "0.00" },
    { accountId: 129, currencyId: 285, debit: "0.00", credit: "20000.00" },
    { accountId: 130, currencyId: 285, debit: "20000.00", credit: "0.00" },
  ],
  currencyCodes: { 1: "USD", 285: "CDF" },
  ...over,
});

describe("maintenance-reprise plan", () => {
  it("reclasse au montant reel du versement, couvre les mouvements deja payes et projette les soldes", () => {
    const plan = buildReprisePlan(data());
    expect(plan.actions.map((a) => a.kind)).toEqual(["reclass", "reclass", "cover"]);
    expect(plan.warnings.some((w) => w.includes("#21") && w.includes("43.48 USD"))).toBe(true);
    const cdf = plan.totals.find((t) => t.code === "CDF")!;
    expect(cdf).toMatchObject({ reclass: "1500.00", cover: "20000.00", reclassCount: 1, coverCount: 1 });
    const bal = (acc: number, code: string) => plan.balances.find((b) => b.accountId === acc && b.code === code)!;
    // 129 revient a zero, 130 porte toute la maintenance, la caisse reelle sort tout.
    expect(bal(129, "CDF")).toMatchObject({ before: "-20000.00", after: "0.00" });
    expect(bal(130, "CDF")).toMatchObject({ before: "20000.00", after: "21500.00" });
    expect(bal(1, "CDF")).toMatchObject({ before: "10000.00", after: "-11500.00" });
    expect(bal(1, "USD")).toMatchObject({ before: "0.00", after: "-43.48" });
    expect(bal(130, "USD").after).toBe("43.48");
  });

  it("idempotent : mouvement deja couvert = aucune action ; mouvement annule couvert = contre-passation", () => {
    const plan = buildReprisePlan(data({
      legacy: [],
      movements: [mv({ coverEntryId: 9 }), mv({ movementId: 9, active: false, coverEntryId: 10 }), mv({ movementId: 11, active: false, coverEntryId: null })],
    }));
    expect(plan.actions).toEqual([expect.objectContaining({ kind: "uncover" })]);
  });

  it("ignore un versement sans devise ou sans date (avertissement)", () => {
    const plan = buildReprisePlan(data({ legacy: [legacy({ currencyId: null }), legacy({ paymentId: 5, date: null })], movements: [] }));
    expect(plan.actions).toHaveLength(0);
    expect(plan.warnings).toHaveLength(2);
  });
});

describe("maintenance-reprise apply", () => {
  function deps() {
    const updates: { table: any; set: any }[] = [];
    const db: any = {
      transaction: async (fn: any) => fn(db),
      update: (table: any) => ({ set: (set: any) => ({ where: () => { updates.push({ table, set }); return Promise.resolve([{}]); } }) }),
      select: () => { throw new Error("select inattendu"); },
    };
    let mvId = 100;
    const funds = {
      recordMovement: jest.fn(async (_tx: any, input: any) => ({
        movement: { id: ++mvId, movementDate: input.movementDate, currencyId: input.currencyId, amount: input.amount, journalEntryId: 5000 + mvId },
        idempotent: false,
      })),
      ensureOwnerMaintenanceFund: jest.fn(),
      ensureFundAccounts: jest.fn(),
    };
    const ledger = { post: jest.fn(async () => ({ id: 7000 })), reverse: jest.fn(async () => ({})) };
    const workflow = { reject: jest.fn(async () => ({})) };
    return { db, funds, ledger, workflow, updates };
  }

  it("mouvement + source + couverture hors approbation + attente annulee + approbation rejetee avec motif", async () => {
    const d = data({ legacy: [legacy()], movements: [mv()] });
    const k = deps();
    const done = await applyReprisePlan(k as any, d, buildReprisePlan(d));
    expect(done).toEqual({ reclass: 1, cover: 1, uncover: 0, cleanup: 0 });
    expect(k.funds.recordMovement).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      fundId: 2, direction: "debit", amount: "43.48", currencyId: 1, movementDate: "2026-11-14", sourceType: "maintenance_payment", sourceId: 21,
    }));
    const src = k.updates.find((u) => u.table === realEstateMaintenanceCostPayments)!;
    expect(src.set).toMatchObject({ sourceFundId: 2, sourceKind: "fund" });
    const covers = k.ledger.post.mock.calls.map((c: any[]) => c[0]);
    expect(covers.map((c: any) => c.idempotencyKey)).toEqual([coverKey(101), coverKey(2)]);
    expect(covers[0]).toMatchObject({ skipApprovalGate: true, currencyId: 1, date: "2026-11-14" });
    expect(covers[0].lines).toEqual([
      expect.objectContaining({ accountId: 129, side: "DEBIT", amount: 43.48 }),
      expect.objectContaining({ accountId: 1, side: "CREDIT", amount: 43.48 }),
    ]);
    expect(k.workflow.reject).toHaveBeenCalledWith(801, expect.stringContaining("Reprise historique maintenance"), 1, undefined);
    expect(k.updates.find((u) => u.table === ledgerPendingEntries)!.set).toEqual({ status: "cancelled" });
    // Aucune charge Maintenance (18) ecrite.
    expect(JSON.stringify(covers)).not.toContain('"accountId":18');
  });

  it("arrete si la couverture est differee (jamais de sortie de caisse a moitie)", async () => {
    const d = data({ legacy: [], movements: [mv()] });
    const k = deps();
    k.ledger.post.mockResolvedValueOnce({ id: 0, deferred: true } as any);
    await expect(applyReprisePlan(k as any, d, buildReprisePlan(d))).rejects.toThrow(/non comptabilisee/);
  });
});
