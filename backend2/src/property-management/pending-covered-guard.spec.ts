import { ConflictException } from "@nestjs/common";

jest.mock("./lease-overdue", () => {
  const actual = jest.requireActual("./lease-overdue");
  return {
    ...actual,
    readOverdueGraceDays: jest.fn().mockResolvedValue(5),
    resolveCurrencySymbol: jest.fn().mockResolvedValue("$"),
    loadFlaggedDueStates: jest.fn(),
  };
});

import { PropertyManagementService } from "./property-management.service";
import { loadFlaggedDueStates } from "./lease-overdue";

// Garde « mois deja couvert » a la confirmation d'une echeance (cas reel : bail 30, avance avant signature).

function dbReturning(rows: any[]) {
  const chain: any = new Proxy(function () {}, {
    get: (_t, prop) => (prop === "then" ? (ok: any, ko: any) => Promise.resolve(rows).then(ok, ko) : () => chain),
  });
  return { select: () => chain };
}

function makeSvc(rows: any[]) {
  const svc = Object.create(PropertyManagementService.prototype) as any;
  svc.db = dbReturning(rows);
  svc.currencyDecimals = jest.fn().mockResolvedValue(2);
  return svc;
}

const LEASE = { id: 30, startDate: "2026-12-01", rentAmount: "3000.00", currencyId: 1, rentProrationEnabled: 0, allocationLedgerAt: null };
const paid = (amount: string) => ({ amount, status: "paid", rowKind: null });
const due = (id: number, date: string) => ({ id, leaseId: 30, status: "pending", method: "pending", rowKind: null, paymentDate: date, periodStart: null });
const PAID_18000 = [paid("9000.00"), paid("8000.00"), paid("1000.00")];

describe("garde mois deja couvert : bail sans registre", () => {
  it("avance de 18000 : dec. 2026 -> mai 2027 couverts (reste 0), juin 2027 reste 3000", async () => {
    const svc = makeSvc(PAID_18000);
    await expect(svc.pendingDueRemaining(due(495, "2026-12-01"), LEASE, 1)).resolves.toBe(0);
    await expect(svc.pendingDueRemaining(due(500, "2027-05-01"), LEASE, 1)).resolves.toBe(0);
    await expect(svc.pendingDueRemaining(due(501, "2027-06-01"), LEASE, 1)).resolves.toBe(3000);
  });

  it("17000 seulement : mai 2027 paye en partie, reste exact 1000 (sans arrondi)", async () => {
    const svc = makeSvc([paid("9000.00"), paid("8000.00")]);
    await expect(svc.pendingDueRemaining(due(500, "2027-05-01"), LEASE, 1)).resolves.toBe(1000);
  });

  it("declaration (delegue / locataire, method reel) : garde non appliquee", async () => {
    const svc = makeSvc(PAID_18000);
    await expect(svc.pendingDueRemaining({ ...due(600, "2026-12-01"), method: "Cash" }, LEASE, 1)).resolves.toBeNull();
  });

  it("confirmer un mois couvert : 409 DUE_ALREADY_COVERED", async () => {
    const svc = makeSvc(PAID_18000);
    const err = await svc.assertPendingNotCovered(due(495, "2026-12-01"), LEASE, 3000, 1).catch((e: any) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({ code: "DUE_ALREADY_COVERED" });
  });

  it("mois partiel : montant plein refuse (reste exact), reste exact accepte", async () => {
    const svc = makeSvc([paid("9000.00"), paid("8000.00")]);
    const err = await svc.assertPendingNotCovered(due(500, "2027-05-01"), LEASE, 3000, 1).catch((e: any) => e);
    expect(err.getResponse()).toMatchObject({ code: "DUE_PARTIALLY_COVERED", remaining: 1000 });
    await expect(svc.assertPendingNotCovered(due(500, "2027-05-01"), LEASE, 1000, 1)).resolves.toBeUndefined();
  });

  it("mois non couvert : confirmation autorisee", async () => {
    const svc = makeSvc(PAID_18000);
    await expect(svc.assertPendingNotCovered(due(501, "2027-06-01"), LEASE, 3000, 1)).resolves.toBeUndefined();
  });
});

describe("garde mois deja couvert : bail avec registre", () => {
  const FLAGGED = { ...LEASE, allocationLedgerAt: new Date("2027-01-01") };
  beforeEach(() => {
    (loadFlaggedDueStates as jest.Mock).mockResolvedValue(new Map([[30, { dues: [
      { id: 495, remaining: 0 }, { id: 500, remaining: 1000 }, { id: 501, remaining: 3000 },
    ] }]]));
  });

  it("echeance soldee par le registre : 409 ; partielle : reste exact ; ouverte : OK", async () => {
    const svc = makeSvc([]);
    const dueRow = (id: number) => ({ id, rowKind: "due", method: "pending", status: "pending" });
    const e1 = await svc.assertPendingNotCovered(dueRow(495), FLAGGED, 3000, 1).catch((e: any) => e);
    expect(e1.getResponse()).toMatchObject({ code: "DUE_ALREADY_COVERED" });
    const e2 = await svc.assertPendingNotCovered(dueRow(500), FLAGGED, 3000, 1).catch((e: any) => e);
    expect(e2.getResponse()).toMatchObject({ code: "DUE_PARTIALLY_COVERED", remaining: 1000 });
    await expect(svc.assertPendingNotCovered(dueRow(501), FLAGGED, 3000, 1)).resolves.toBeUndefined();
  });

  it("declaration sans rowKind sur bail flagge : garde non appliquee", async () => {
    const svc = makeSvc([]);
    await expect(svc.pendingDueRemaining({ id: 700, rowKind: null, method: "Cash" }, FLAGGED, 1)).resolves.toBeNull();
  });
});
