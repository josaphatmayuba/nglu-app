import {
  currencies,
  ledgerPendingEntries,
  realEstateMaintenanceCostPayments,
  realEstateMaintenanceCosts,
  realEstateMaintenanceRequests,
  realEstateProperties,
  subAccounts,
  workflowApprovals,
  workflowInstances,
} from "../database/schema";
import { PendingApprovalsService } from "./pending-approvals.service";

/** Faux db Drizzle : select().from(table)...await -> rows de la table ; trace les where. */
function fakeDb(data: Map<unknown, any[]>, wheres: unknown[]) {
  return {
    select: () => ({
      from: (table: unknown) => {
        const chain: any = {
          where: (w: unknown) => { wheres.push(w); return chain; },
          leftJoin: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          then: (res: any, rej: any) => Promise.resolve(data.get(table) ?? []).then(res, rej),
        };
        return chain;
      },
    }),
  } as any;
}

describe("PendingApprovalsService", () => {
  it("renvoie [] sans instance (et interroge avec un where org)", async () => {
    const wheres: unknown[] = [];
    const svc = new PendingApprovalsService(fakeDb(new Map(), wheres));
    expect(await svc.list(7)).toEqual([]);
    expect(wheres.length).toBe(1);
  });

  it("enrichit un versement de maintenance : montant exact, devise DB, bien, justificatif", async () => {
    const data = new Map<unknown, any[]>([
      [workflowInstances, [{ id: 5, entityType: "maintenance", entityId: "mp:128", currentStep: 0, status: "pending", submittedBy: null, createdAt: "2026-12-01" }]],
      [ledgerPendingEntries, [{ sourceModule: "maintenance", relatedId: "mp:128", status: "pending", payload: {
        particulars: "Labour:Peinture", reference: "MAINT-9-P128", currencyId: 2, date: "2026-11-30",
        lines: [
          { accountId: 10, side: "DEBIT", amount: 1234.5 },
          { accountId: 11, side: "CREDIT", amount: 1234.5 },
        ] } }]],
      [realEstateMaintenanceCostPayments, [{ id: 128, costId: 9, ticketId: 3, amount: "1234.50", currencyId: 2, paidDate: "2026-11-30", paymentMethod: "cash", receiptUrl: "/r.pdf", createdBy: null }]],
      [realEstateMaintenanceCosts, [{ id: 9, ticketId: 3, type: "labour", description: "Peinture", supplierId: null, vendorName: "Ets Kala", paymentMethod: "cash", paidBy: "owner_kept" }]],
      [realEstateMaintenanceRequests, [{ id: 3, title: "Fuite", propertyId: 4, unitId: null }]],
      [realEstateProperties, [{ id: 4, name: "Immeuble A" }]],
      [currencies, [{ id: 2, currencyCode: "USD", currencySymbol: "$", decimalPlaces: 2 }]],
      [subAccounts, [{ id: 10, name: "Maintenance" }, { id: 11, name: "Caisse" }]],
      [workflowApprovals, []],
    ]);
    const svc = new PendingApprovalsService(fakeDb(data, []));
    const [r] = await svc.list(1);
    expect(r.amount).toBe("1234.50");
    expect(r.currency).toEqual({ id: 2, code: "USD", symbol: "$", decimals: 2 });
    expect(r.description).toBe("Labour:Peinture");
    expect(r.maintenance).toMatchObject({ costId: 9, paymentId: 128, ticketId: 3, propertyName: "Immeuble A" });
    expect(r.vendor).toBe("Ets Kala");
    expect(r.receiptUrl).toBe("/r.pdf");
    expect(r.lines.map((l) => l.accountName)).toEqual(["Maintenance", "Caisse"]);
  });

  it("source inconnue : affiche ce que le payload fournit, devise nulle si absente", async () => {
    const data = new Map<unknown, any[]>([
      [workflowInstances, [{ id: 6, entityType: "xyz", entityId: "1", currentStep: 1, status: "pending", submittedBy: null, createdAt: "2026-12-01" }]],
      [ledgerPendingEntries, []],
    ]);
    const [r] = await new PendingApprovalsService(fakeDb(data, [])).list(1);
    expect(r).toMatchObject({ instanceId: 6, amount: null, currency: null, hasEntry: false, lines: [] });
  });
});
