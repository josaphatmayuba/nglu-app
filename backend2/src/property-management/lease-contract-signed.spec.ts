import { loadSignedLeaseIds, loadUnsignedLeaseIds } from "./lease-contract-signed";
import { loadLeaseTotalDue, loadOverdueByLease, loadPortalOverdueByLease } from "./lease-overdue";

// Regle : contrat non signe (aucun contrat, ou dernier contrat non supprime != signed) => rien n est du, aucun retard.

function thenable(result: any) {
  const b: any = {
    from: () => b, innerJoin: () => b, leftJoin: () => b, where: () => b, orderBy: () => b, limit: () => b,
    then: (ok: any, ko: any) => Promise.resolve(result).then(ok, ko),
  };
  return b;
}
// db.select() renvoie les resultats de la file dans l ordre des appels.
const dbWith = (...results: any[]) => {
  const queue = [...results];
  const calls: number[] = [];
  return { db: { select: () => { calls.push(1); return thenable(queue.shift() ?? []); } } as any, calls };
};

const lease = (over: any = {}) => ({
  id: 7, startDate: "2025-01-01", endDate: null, billingCycle: "monthly", rentAmount: "3000", currencyId: 1,
  currencyDecimals: 2, rentProrationEnabled: 0, nextInvoiceDate: "2025-02-01", allocationLedgerAt: null, status: "active", ...over,
});
const today = new Date("2026-12-03T00:00:00.000Z");

describe("loadSignedLeaseIds", () => {
  it("le dernier contrat non supprime fait foi", async () => {
    // id desc : le contrat 9 (draft) est plus recent que le 5 (signed) => non signe ; bail 8 : signe.
    const { db } = dbWith([
      { id: 9, leaseId: 7, status: "draft" },
      { id: 8, leaseId: 8, status: "signed" },
      { id: 5, leaseId: 7, status: "signed" },
    ]);
    const s = await loadSignedLeaseIds(db, [7, 8, 9]);
    expect([...s].sort()).toEqual([8]);
  });
  it("aucun contrat = non signe ; bail termine non concerne", async () => {
    const { db } = dbWith([]);
    const u = await loadUnsignedLeaseIds(db, [{ id: 7, status: "active" }, { id: 3, status: "ended" }]);
    expect([...u]).toEqual([7]);
  });
});

describe("contrat non signe : aucune echeance due ni retard", () => {
  it("loadOverdueByLease : etat neutre, sans lecture des paiements", async () => {
    const { db, calls } = dbWith([]); // aucun contrat
    const m = await loadOverdueByLease(db, 1, 5, [lease() as any], today);
    const e = m.get(7)!;
    expect(e.contractUnsigned).toBe(true);
    expect(e.stats.isOverdue).toBe(false);
    expect(e.stats.overdueAmount).toBe(0);
    expect(e.stats.unpaidCount).toBe(0);
    expect(e.next).toBeNull();
    expect(calls).toHaveLength(1); // uniquement la requete des contrats
  });

  it("bail flagge non signe : ledger vide", async () => {
    const { db } = dbWith([]);
    const m = await loadOverdueByLease(db, 1, 5, [lease({ allocationLedgerAt: "2026-01-01" }) as any], today);
    expect(m.get(7)!.ledger).toEqual({ flagged: true, dues: [], credit: 0, totalDue: 0, overdueCount: 0, openDueCount: 0 });
  });

  it("signe : calcul inchange (le bail ancien et impaye est en retard)", async () => {
    const { db } = dbWith([{ id: 1, leaseId: 7, status: "signed" }], []); // contrats puis paiements
    const m = await loadOverdueByLease(db, 1, 5, [lease() as any], today);
    const e = m.get(7)!;
    expect(e.contractUnsigned).toBeUndefined();
    expect(e.stats.isOverdue).toBe(true);
    expect(e.stats.overdueAmount).toBeGreaterThan(0);
  });

  it("portail : aucune prochaine echeance exigee, loyer prevu intact", async () => {
    const { db } = dbWith([{ value: "5" }], [], []); // reglage grace, contrats
    const p = await loadPortalOverdueByLease(db, 1, [lease() as any]);
    expect(p.unsigned.has(7)).toBe(true);
    expect(p.nextDue.get(7)).toMatchObject({ nextDueDate: null, nextDueAmount: 0 });
    expect(p.byLease.get(7)).toMatchObject({ isOverdue: false, unpaidCount: 0 });
  });

  it("loadLeaseTotalDue : 0 quand non signe", async () => {
    const { db } = dbWith([]);
    const r = await loadLeaseTotalDue(db, 1, lease() as any, "$", today);
    expect(r.value).toBe(0);
  });
});
