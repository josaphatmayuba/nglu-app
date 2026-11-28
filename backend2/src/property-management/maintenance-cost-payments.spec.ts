import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PropertyManagementService } from "./property-management.service";
import {
  journalEntries,
  ledgerPendingEntries,
  realEstateMaintenanceCostPayments,
  realEstateMaintenanceCosts,
  subAccounts,
  transactions,
} from "../database/schema";

// Bug 98 : un cout de maintenance a un montant prevu (planned_amount) et des versements.
// Seul le VERSEMENT sort de la caisse (ledger.post / transactions legacy), jamais le prevu.

const ORG = 1;

type Rows = {
  costs?: any[];
  payments?: any[];
  journal?: any[];
};

function makeService(rows: Rows = {}) {
  const inserts: { table: any; vals: any }[] = [];
  const updates: { table: any; vals: any }[] = [];

  const rowsFor = (table: any) => {
    if (table === realEstateMaintenanceCosts) return rows.costs ?? [];
    if (table === realEstateMaintenanceCostPayments) return rows.payments ?? [];
    if (table === journalEntries) return rows.journal ?? [];
    if (table === subAccounts) return [{ id: 12 }];
    return [];
  };

  const chain = (table: any) => {
    const b: any = {
      leftJoin: () => b,
      innerJoin: () => b,
      where: () => b,
      orderBy: () => b,
      limit: () => b,
      for: () => b,
      then: (ok: any, ko: any) => Promise.resolve(rowsFor(table)).then(ok, ko),
    };
    return b;
  };

  const db: any = {
    transaction: async (fn: any) => fn(db),
    select: () => ({ from: (table: any) => chain(table) }),
    insert: (table: any) => ({
      values: (vals: any) => {
        inserts.push({ table, vals });
        return Promise.resolve([{ insertId: 900 }]);
      },
    }),
    update: (table: any) => ({
      set: (vals: any) => ({
        where: () => {
          updates.push({ table, vals });
          return Promise.resolve([{ affectedRows: 1 }]);
        },
      }),
    }),
  };

  const ledger = {
    post: jest.fn().mockResolvedValue({ id: 999 }),
    reverse: jest.fn().mockResolvedValue({}),
    approveAndPost: jest.fn().mockResolvedValue({}),
  };
  const workflow = {
    submit: jest.fn().mockResolvedValue({ id: 1, status: "pending" }),
    listInstances: jest.fn().mockResolvedValue([]),
    approve: jest.fn().mockResolvedValue({ status: "approved" }),
  };
  const service = new PropertyManagementService(
    db,
    { publishDataUpdated: jest.fn().mockResolvedValue(undefined) } as any,
    {} as any,
    {} as any,
    ledger as any,
    workflow as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  const svc = service as any;
  svc.findMaintenance = jest.fn().mockResolvedValue({ id: 5 });
  svc.saveReceiptFile = jest.fn().mockResolvedValue(null);
  svc.resolveTreasuryAccount = jest.fn().mockResolvedValue(1);
  svc.ownerNotifications = { notifyMaintenanceCostRecorded: jest.fn().mockResolvedValue(undefined) };
  return { svc, inserts, updates, ledger, workflow };
}

const input = (amount: number, plannedAmount?: number) => ({
  type: "service" as const,
  description: "Plomberie",
  amount,
  plannedAmount,
  currencyId: 3,
  paymentMethod: "cash" as const,
});

const cost = (over: any = {}) => ({
  id: 12,
  organizationId: ORG,
  ticketId: 5,
  type: "service",
  description: "Plomberie",
  amount: "20.00",
  plannedAmount: "75.00",
  currencyId: 3,
  vendorName: null,
  projectId: null,
  isActive: 1,
  ...over,
});

const cancelledPending = (updates: { table: any; vals: any }[]) =>
  updates.filter((u) => u.table === ledgerPendingEntries && u.vals.status === "cancelled");

describe("Maintenance cost payments (bug 98)", () => {
  it("prevu 75 / paye 20 : un seul post de 20, ligne partielle, organization_id renseigne", async () => {
    const { svc, inserts, ledger } = makeService();
    await svc.createMaintenanceCost(5, input(20, 75), ORG);
    expect(ledger.post).toHaveBeenCalledTimes(1);
    const posted = ledger.post.mock.calls[0][0];
    expect(posted.lines.map((l: any) => l.amount)).toEqual([20, 20]);
    expect(posted.relatedId).toBe("mp:900");
    expect(posted.idempotencyKey).toBe("maintenance-cost-payment:900");
    const costInsert = inserts.find((i) => i.table === realEstateMaintenanceCosts)!.vals;
    expect(costInsert).toMatchObject({ organizationId: ORG, plannedAmount: "75.00", amount: "0" });
    const payInsert = inserts.find((i) => i.table === realEstateMaintenanceCostPayments)!.vals;
    expect(payInsert).toMatchObject({ organizationId: ORG, amount: "20.00" });
    expect(inserts.find((i) => i.table === transactions)!.vals.relatedId).toBe("mp:900");
    expect(svc.maintenanceCostSummary({ amount: "20.00", plannedAmount: "75.00" })).toMatchObject({
      paymentStatus: "partial",
      remainingAmount: "55.00",
    });
  });

  it("paye 0 : aucune ecriture ni versement", async () => {
    const { svc, inserts, ledger, workflow } = makeService();
    await svc.createMaintenanceCost(5, input(0, 55), ORG);
    expect(ledger.post).not.toHaveBeenCalled();
    expect(workflow.submit).not.toHaveBeenCalled();
    expect(inserts.some((i) => i.table === realEstateMaintenanceCostPayments)).toBe(false);
    expect(svc.maintenanceCostSummary({ amount: "0.00", plannedAmount: "55.00" }).paymentStatus).toBe("unpaid");
  });

  it("plannedAmount absent : prevu = paye (compat anciens clients) ; paye > prevu refuse", async () => {
    const { svc, inserts } = makeService();
    await svc.createMaintenanceCost(5, input(30), ORG);
    expect(inserts.find((i) => i.table === realEstateMaintenanceCosts)!.vals.plannedAmount).toBe("30.00");
    await expect(svc.createMaintenanceCost(5, input(80, 75), ORG)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("statut derive et reste exact au centime", () => {
    const { svc } = makeService();
    expect(svc.maintenanceCostSummary({ amount: "75.00", plannedAmount: "75.00" })).toMatchObject({ paymentStatus: "paid", remainingAmount: "0.00" });
    expect(svc.maintenanceCostSummary({ amount: "0.10", plannedAmount: "0.30" }).remainingAmount).toBe("0.20");
    expect(svc.maintenanceCostSummary({ amount: "12.00", plannedAmount: null }).paymentStatus).toBe("paid");
  });

  it("versement > reste : 400, aucune ecriture ; versement = reste accepte", async () => {
    const a = makeService({ costs: [cost()] });
    await expect(a.svc.addMaintenanceCostPayment(12, { amount: 55.01 }, ORG)).rejects.toBeInstanceOf(BadRequestException);
    expect(a.ledger.post).not.toHaveBeenCalled();

    const b = makeService({ costs: [cost()] });
    await b.svc.addMaintenanceCostPayment(12, { amount: 55 }, ORG);
    expect(b.ledger.post).toHaveBeenCalledTimes(1);
    expect(b.ledger.post.mock.calls[0][0].lines[0].amount).toBe(55);
  });

  it("isolation org : cout d une autre org introuvable, rien n est poste", async () => {
    const { svc, ledger } = makeService({ costs: [] });
    await expect(svc.addMaintenanceCostPayment(12, { amount: 10 }, 2)).rejects.toBeInstanceOf(NotFoundException);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("suppression d un versement en attente : pending cancelled + legacy desactivee + recalcul", async () => {
    const { svc, updates, ledger } = makeService({
      payments: [{ id: 7, costId: 12, organizationId: ORG, isActive: 1, ledgerRelatedId: "mp:7", idempotencyKey: "maintenance-cost-payment:7" }],
      journal: [],
    });
    await svc.deleteMaintenanceCostPayment(7, ORG);
    expect(cancelledPending(updates)).toHaveLength(1);
    expect(ledger.reverse).not.toHaveBeenCalled();
    expect(updates.some((u) => u.table === transactions && u.vals.status === "false")).toBe(true);
    expect(updates.some((u) => u.table === realEstateMaintenanceCostPayments && u.vals.isActive === 0)).toBe(true);
    expect(updates.some((u) => u.table === realEstateMaintenanceCosts && u.vals.amount)).toBe(true);
  });

  it("suppression d un versement deja poste : ecriture contre-passee", async () => {
    const { svc, ledger, updates } = makeService({
      payments: [{ id: 7, costId: 12, organizationId: ORG, isActive: 1, ledgerRelatedId: "mp:7", idempotencyKey: "maintenance-cost-payment:7" }],
      journal: [{ id: 41, status: "posted", reversedById: null }],
    });
    await svc.deleteMaintenanceCostPayment(7, ORG);
    expect(ledger.reverse).toHaveBeenCalledWith(41, expect.any(String), ORG);
    expect(cancelledPending(updates)).toHaveLength(0);
  });

  it("suppression d une ligne a 2 versements : 2 annulations", async () => {
    const { svc, updates } = makeService({
      costs: [cost()],
      payments: [
        { id: 7, costId: 12, organizationId: ORG, isActive: 1, ledgerRelatedId: "mp:7", idempotencyKey: "maintenance-cost-payment:7" },
        { id: 8, costId: 12, organizationId: ORG, isActive: 1, ledgerRelatedId: "mp:8", idempotencyKey: "maintenance-cost-payment:8" },
      ],
      journal: [],
    });
    await svc.deleteMaintenanceCost(12, ORG);
    expect(cancelledPending(updates)).toHaveLength(2);
    expect(updates.filter((u) => u.table === realEstateMaintenanceCostPayments && u.vals.isActive === 0)).toHaveLength(2);
  });

  it("approbation d un versement : approveAndPost(maintenance, mp:<id>)", async () => {
    const { svc, workflow, ledger } = makeService({
      payments: [{ id: 7, costId: 12, organizationId: ORG, isActive: 1, ledgerRelatedId: "mp:7" }],
    });
    workflow.listInstances.mockResolvedValue([{ id: 55, entityType: "maintenance", entityId: "mp:7" }]);
    await svc.approveMaintenanceCostPayment(7, undefined, ORG);
    expect(ledger.approveAndPost).toHaveBeenCalledWith("maintenance", "mp:7", ORG, undefined);
  });

  it("ligne reprise (versement relatedId = costId) : approuvee par costId", async () => {
    const { svc, workflow, ledger } = makeService({
      payments: [{ id: 3, costId: 12, organizationId: ORG, isActive: 1, ledgerRelatedId: "12" }],
    });
    workflow.listInstances.mockResolvedValue([{ id: 56, entityType: "maintenance", entityId: "12" }]);
    await svc.approveMaintenanceCost(12, undefined, ORG);
    expect(ledger.approveAndPost).toHaveBeenCalledWith("maintenance", "12", ORG, undefined);
  });

  it("controle du reste sous verrou (transaction) : refuse sans INSERT", async () => {
    const { svc, inserts, ledger } = makeService({ costs: [cost({ amount: "70.00", plannedAmount: "75.00" })] });
    await expect(
      svc.recordMaintenanceCostPayment(
        { id: 12, ticketId: 5, type: "service", description: "x", vendorName: null, currencyId: 3, projectId: null },
        { amountCents: 2000, paymentMethod: "cash", paidDate: null, notes: null, receiptUrl: null },
        ORG,
        undefined,
        true,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(inserts.some((i) => i.table === realEstateMaintenanceCostPayments)).toBe(false);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("echec ledger.post : versement annule (soft) et erreur propagee", async () => {
    const { svc, updates, ledger } = makeService({ costs: [cost()] });
    ledger.post.mockRejectedValue(new Error("ledger KO"));
    await expect(svc.addMaintenanceCostPayment(12, { amount: 10 }, ORG)).rejects.toThrow("ledger KO");
    expect(updates.some((u) => u.table === realEstateMaintenanceCostPayments && u.vals.isActive === 0)).toBe(true);
    expect(updates.some((u) => u.table === transactions && u.vals.status === "false")).toBe(true);
  });

  it("modification du prevu : refuse sous le deja paye", async () => {
    const { svc } = makeService({ costs: [cost()] });
    await expect(svc.updateMaintenanceCost(12, { plannedAmount: 19.99 }, ORG)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("maintenance cost fx + doublon (helpers)", () => {
  it("normalizeCostFx: rien -> null", () => {
    expect(PropertyManagementService.normalizeCostFx({})).toBeNull();
  });
  it("normalizeCostFx: les deux requis et > 0", () => {
    expect(() => PropertyManagementService.normalizeCostFx({ originalAmount: 10 })).toThrow(BadRequestException);
    expect(() => PropertyManagementService.normalizeCostFx({ exchangeRate: 2800 })).toThrow(BadRequestException);
    expect(() => PropertyManagementService.normalizeCostFx({ originalAmount: 0, exchangeRate: 2800 })).toThrow(BadRequestException);
  });
  it("normalizeCostFx: valeurs conservees sans arrondi du taux", () => {
    expect(
      PropertyManagementService.normalizeCostFx({ originalAmount: 100.5, originalCurrencyId: 2, exchangeRate: 2850.123456, exchangeRateDate: "2026-11-20" }),
    ).toEqual({ originalAmount: "100.50", originalCurrencyId: 2, exchangeRate: "2850.123456", exchangeRateDate: "2026-11-20" });
  });
  it("normalizeCostFx: taux a 10 decimales conserve", () => {
    expect(PropertyManagementService.normalizeCostFx({ originalAmount: 1, exchangeRate: 0.0003508772 })?.exchangeRate).toBe("0.0003508772");
  });
  it("update FX: une seule moitie -> 400", async () => {
    const { svc } = makeService({ costs: [cost()] });
    await expect(svc.updateMaintenanceCost(12, { originalAmount: 10 }, ORG)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateMaintenanceCost(12, { exchangeRate: 2800 }, ORG)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateMaintenanceCost(12, { originalCurrencyId: 2 }, ORG)).rejects.toBeInstanceOf(BadRequestException);
  });
  it("update FX: 4 champs a null -> efface", async () => {
    const { svc, updates } = makeService({ costs: [cost()] });
    await svc.updateMaintenanceCost(12, { originalAmount: null, originalCurrencyId: null, exchangeRate: null, exchangeRateDate: null } as any, ORG);
    const u = updates.find((x) => x.table === realEstateMaintenanceCosts);
    expect(u?.vals).toMatchObject({ originalAmount: null, originalCurrencyId: null, exchangeRate: null, exchangeRateDate: null });
  });
  it("update FX: devise d origine = devise du cout -> 400", async () => {
    const { svc } = makeService({ costs: [cost({ currencyId: 2 })] });
    (svc as any).ensureExists = jest.fn().mockResolvedValue(undefined);
    await expect(svc.updateMaintenanceCost(12, { originalAmount: 10, originalCurrencyId: 2, exchangeRate: 2800 }, ORG)).rejects.toBeInstanceOf(BadRequestException);
  });
});
