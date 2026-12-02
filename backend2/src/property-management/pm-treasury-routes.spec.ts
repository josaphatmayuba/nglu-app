import { readFileSync } from "fs";
import { join } from "path";
import { BadRequestException } from "@nestjs/common";
import { PropertyManagementService } from "./property-management.service";

const src = readFileSync(join(__dirname, "property-management.service.ts"), "utf8");

function pm(overrides: Record<string, any>) {
  const svc: any = Object.create(PropertyManagementService.prototype);
  Object.assign(svc, overrides);
  return svc;
}

describe("Domus : ids en dur supprimes (PR1)", () => {
  it("plus de ?? 12 pour la Maintenance", () => {
    expect(src).not.toMatch(/maintenanceSubAccount\[0\]\?\.id \?\? 12/);
  });

  it("sous-compte manquant : cree sous la racine de l'org (jamais un id d'une autre org)", async () => {
    const values = jest.fn().mockResolvedValue([{ insertId: 88 }]);
    const sel = jest.fn()
      .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: () => ({ limit: () => Promise.resolve([{ id: 301 }]) }) }) }) });
    const svc = pm({ db: { select: sel, insert: () => ({ values }) } });
    expect(await svc.getOrCreateExpenseSubAccount("Maintenance", 7)).toBe(88);
    expect(values.mock.calls[0][0]).toMatchObject({ organizationId: 7, name: "Maintenance", accountId: 301 });
  });

  it("org != 1 sans racine -> 400 (pas de repli sur l'id 6)", async () => {
    const sel = jest.fn()
      .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: () => ({ limit: () => Promise.resolve([]) }) }) }) });
    const svc = pm({ db: { select: sel, insert: jest.fn() } });
    await expect(svc.getOrCreateExpenseSubAccount("Maintenance", 7)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("Domus : routes de sous-caisse (PR2)", () => {
  it("sans regle = comportement actuel (resolveTreasuryAccount par nom)", async () => {
    const svc = pm({ treasuryResolver: { findRoute: jest.fn().mockResolvedValue(null) } });
    svc.resolveTreasuryAccount = jest.fn().mockResolvedValue(1);
    expect(await svc.resolveRoutedTreasuryAccount(1, "cash")).toBe(1);
    expect(svc.resolveTreasuryAccount).toHaveBeenCalledWith(1, "cash");
  });

  it("avec regle = sous-caisse", async () => {
    const svc = pm({ treasuryResolver: { findRoute: jest.fn().mockResolvedValue(7) } });
    svc.resolveTreasuryAccount = jest.fn();
    expect(await svc.resolveRoutedTreasuryAccount(1, "cash")).toBe(7);
    expect(svc.resolveTreasuryAccount).not.toHaveBeenCalled();
  });

  it("loyer : moyen reconnu -> route ; moyen inconnu -> compte du type (inchange)", async () => {
    const svc = pm({ treasuryResolver: { findRoute: jest.fn().mockResolvedValue(7) } });
    expect(await svc.resolvePaymentDebitAccount("Especes", 1, 1)).toBe(7);
    expect(await svc.resolvePaymentDebitAccount("???", 55, 1)).toBe(55);
  });

  it("sejour courte duree en especes : route domus:cash si configuree, sinon Cash historique", async () => {
    const mk = (route: number | null) => {
      const inserted: any[] = [];
      const svc = pm({
        treasuryResolver: { findRoute: jest.fn().mockResolvedValue(route) },
        db: { insert: () => ({ values: (v: any) => { inserted.push(v); return Promise.reject(new Error("stop")); } }) },
      });
      svc.resolveDefaultCurrency = jest.fn().mockResolvedValue(1);
      svc.resolveTreasuryAccount = jest.fn().mockResolvedValue(1);
      svc.getOrCreateSubAccount = jest.fn().mockResolvedValue(5);
      svc.formatDateOnly = jest.fn().mockReturnValue("2026-01-01");
      return { svc, inserted };
    };
    const res = { id: 1, reference: "R", guestName: "G", totalAmount: "100", currencyId: 1, transactionId: null };
    const withRoute = mk(30);
    await withRoute.svc.recordReservationPayment(res, { method: "cash" }, 1, "k").catch(() => undefined);
    expect(withRoute.inserted[0].debitId).toBe(30);
    const none = mk(null);
    await none.svc.recordReservationPayment(res, { method: "cash" }, 1, "k").catch(() => undefined);
    expect(none.inserted[0].debitId).toBe(1);
  });

  it("la caution reste sur la tresorerie historique (jamais routee)", () => {
    expect(src).toMatch(/const debitId = await this\.resolveTreasuryAccount\(orgId, this\.treasuryMethodOrCash\(input\.method\)\);\s*\n\s*const creditId = await this\.getOrCreateLiabilitySubAccount\("Tenant Deposits"/);
    expect(src).toMatch(/const refundCredit = await this\.resolveTreasuryAccount\(/);
  });
});
