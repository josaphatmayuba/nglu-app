import { PropertyManagementService } from "./property-management.service";

// Un bail cree par createLease demarre directement dans le registre d'imputations.

describe("createLease : registre d'imputations des la creation", () => {
  it("pose allocationLedgerAt a l'insertion", async () => {
    const svc = Object.create(PropertyManagementService.prototype) as any;
    let inserted: any = null;
    svc.db = { insert: () => ({ values: (v: any) => { inserted = v; return Promise.resolve([{ insertId: 77 }]); } }) };
    svc.ensureLeaseReferences = jest.fn().mockResolvedValue(undefined);
    svc.resolveDefaultCurrency = jest.fn().mockResolvedValue(1);
    svc.publishLeaseUpdate = jest.fn().mockResolvedValue(undefined);
    svc.findLease = jest.fn().mockResolvedValue({ id: 77, status: "draft" });
    svc.ownerNotifications = { notifyLeaseCreated: jest.fn().mockResolvedValue(undefined) };

    await svc.createLease(
      { propertyId: 1, unitId: 2, tenantId: 3, startDate: "2027-01-01", rentAmount: 3000 } as any,
      1,
    );

    expect(inserted).not.toBeNull();
    expect(inserted.allocationLedgerAt).toBeDefined();
    expect(inserted.allocationLedgerAt).not.toBeNull();
  });
});
