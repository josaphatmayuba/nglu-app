import { ConflictException, ForbiddenException } from "@nestjs/common";
import { SyndicDeclarationsService } from "./syndic-declarations.service";
import { SyndicFundGuard, assertApprover, assertFundAccess, resolveSyndicAccess } from "./syndic-fund.guard";

// Gestionnaire syndic : acces par fonds (refus par defaut), declarations sans effet tant que non approuvees,
// approbation idempotente, rejet sans effet, aucune donnee de loyer exposee.

function thenable(result: any) {
  const b: any = {
    from: () => b,
    innerJoin: () => b,
    leftJoin: () => b,
    where: () => b,
    orderBy: () => b,
    limit: () => b,
    then: (ok: any, ko: any) => Promise.resolve(result).then(ok, ko),
  };
  return b;
}

function ctxFor(user: any, params: any = {}) {
  const req: any = { user, params };
  return { req, ctx: { switchToHttp: () => ({ getRequest: () => req }) } as any };
}

describe("resolveSyndicAccess", () => {
  it("gestionnaire : seulement ses fonds", () => {
    const a = resolveSyndicAccess({ isSystem: false, perms: ["readAll-syndicFund", "create-syndicFund"], managedFundIds: [3, 3, 4] });
    expect(a).toEqual({ all: false, fundIds: [3, 4] });
    expect(() => assertFundAccess(a, 5)).toThrow(ForbiddenException);
    expect(() => assertFundAccess(a, 3)).not.toThrow();
    expect(() => assertApprover(a)).toThrow(ForbiddenException);
  });
  it("approve-syndicFund ou role systeme : tous les fonds", () => {
    expect(resolveSyndicAccess({ isSystem: false, perms: ["approve-syndicFund"], managedFundIds: [] }).all).toBe(true);
    expect(resolveSyndicAccess({ isSystem: true, perms: [], managedFundIds: [] }).all).toBe(true);
  });
  it("refus par defaut sans acces", () => {
    expect(() => assertFundAccess(undefined, 1)).toThrow(ForbiddenException);
    expect(() => assertFundAccess({ all: false, fundIds: [] }, 1)).toThrow(ForbiddenException);
  });
});

describe("SyndicFundGuard", () => {
  const dbFor = (isSystem: number, perms: string[], funds: number[]) => {
    const queue = [[{ isSystem }], perms.map((name) => ({ name })), funds.map((id) => ({ id }))];
    return { select: () => thenable(queue.shift() ?? []) } as any;
  };
  const manager = { sub: 9, roleId: 7, organizationId: 1 };

  it("gestionnaire : fonds geres seulement, autre fonds = 403", async () => {
    const guard = new SyndicFundGuard(dbFor(0, ["readAll-syndicFund", "create-syndicFund"], [3]));
    const ok = ctxFor(manager, { fundId: "3" });
    await expect(guard.canActivate(ok.ctx)).resolves.toBe(true);
    expect(ok.req.syndicFundAccess).toEqual({ all: false, fundIds: [3] });

    const guard2 = new SyndicFundGuard(dbFor(0, ["readAll-syndicFund", "create-syndicFund"], [3]));
    await expect(guard2.canActivate(ctxFor(manager, { fundId: "4" }).ctx)).rejects.toThrow(ForbiddenException);
  });

  it("approbateur : tous les fonds", async () => {
    const guard = new SyndicFundGuard(dbFor(0, ["approve-syndicFund", "readAll-syndicFund"], []));
    const c = ctxFor({ sub: 1, roleId: 2, organizationId: 1 }, { fundId: "99" });
    await expect(guard.canActivate(c.ctx)).resolves.toBe(true);
    expect(c.req.syndicFundAccess.all).toBe(true);
  });

  it("sans utilisateur / organisation : refuse", async () => {
    const guard = new SyndicFundGuard(dbFor(0, [], []));
    await expect(guard.canActivate(ctxFor(undefined).ctx)).rejects.toThrow(ForbiddenException);
    await expect(guard.canActivate(ctxFor({ sub: 1, roleId: 1 }).ctx)).rejects.toThrow(ForbiddenException);
  });
});

describe("SyndicDeclarationsService : revue", () => {
  function make(statusSeq: string[]) {
    const updates: any[] = [];
    const db: any = {
      update: () => ({
        set: (v: any) => ({
          where: () => {
            updates.push(v);
            return Promise.resolve([{ affectedRows: 1 }]);
          },
        }),
      }),
    };
    const svc: any = new SyndicDeclarationsService(db, {} as any, {} as any, {} as any, {} as any);
    let i = 0;
    svc.load = jest.fn().mockImplementation(async () => ({ id: 5, status: statusSeq[Math.min(i++, statusSeq.length - 1)], fundId: 3 }));
    svc.get = jest.fn().mockResolvedValue({ id: 5, status: "approved" });
    svc.claim = jest.fn().mockResolvedValue(true);
    svc.applyEffect = jest.fn().mockResolvedValue({ sourceType: "declaration_syndic", sourceId: 5, movementId: 11 });
    return { svc, updates };
  }

  it("approbation : un seul effet, mouvement marque approuve, rejeu idempotent", async () => {
    const { svc, updates } = make(["pending", "approved"]);
    const r1 = await svc.approve(5, 1, 42);
    expect(r1.idempotent).toBe(false);
    expect(svc.applyEffect).toHaveBeenCalledTimes(1);
    expect(updates.some((u) => u.status === "approved" && u.reviewedBy === 42 && u.resultSourceId === 5)).toBe(true);
    expect(updates.some((u) => u.approvedBy === 42 && u.approvedAt)).toBe(true);

    const r2 = await svc.approve(5, 1, 42);
    expect(r2.idempotent).toBe(true);
    expect(svc.applyEffect).toHaveBeenCalledTimes(1);
  });

  it("verrou deja pris par un autre appel : 409, aucun effet", async () => {
    const { svc } = make(["pending", "processing"]);
    svc.claim.mockResolvedValue(false);
    await expect(svc.approve(5, 1, 42)).rejects.toThrow(ConflictException);
    expect(svc.applyEffect).not.toHaveBeenCalled();
  });

  it("echec de l effet : la declaration revient en pending", async () => {
    const { svc, updates } = make(["pending"]);
    svc.applyEffect.mockRejectedValue(new Error("Solde insuffisant"));
    await expect(svc.approve(5, 1, 42)).rejects.toThrow("Solde insuffisant");
    expect(updates).toEqual([{ status: "pending" }]);
  });

  it("rejet : motif obligatoire, aucun effet compta/fonds", async () => {
    const { svc } = make(["pending"]);
    await expect(svc.reject(5, "  ", 1, 42)).rejects.toThrow();
    const r = await svc.reject(5, "Justificatif illisible", 1, 42);
    expect(r.idempotent).toBe(false);
    expect(svc.claim).toHaveBeenCalledWith(5, 1, "rejected", expect.objectContaining({ reviewedBy: 42, reviewReason: "Justificatif illisible" }));
    expect(svc.applyEffect).not.toHaveBeenCalled();
  });

  it("une declaration approuvee ne peut plus etre rejetee", async () => {
    const { svc } = make(["approved"]);
    await expect(svc.reject(5, "Erreur de saisie", 1, 42)).rejects.toThrow(ConflictException);
  });
});

describe("SyndicDeclarationsService : aucun loyer expose", () => {
  it("la liste des locataires ne selectionne jamais de montant de loyer", async () => {
    const selected: any[] = [];
    const db: any = {
      select: (fields: any) => {
        selected.push(fields);
        return thenable([
          { id: 1, propertyId: 2, unitId: 3, tenantId: 4, status: "active", currencyId: 1, unitName: "A1", tenantFirstName: "Jo", tenantLastName: "K", startDate: "2026-01-01" },
        ]);
      },
    };
    const funds: any = { list: jest.fn().mockResolvedValue([{ id: 3, propertyIds: [2] }]) };
    const leaseSyndic: any = {
      syndicContext: jest.fn().mockResolvedValue({
        currencyId: 1,
        fees: [],
        dues: [{ feeId: 1, fundId: 3, month: "2026-11", dueDate: "2026-11-01", dueCents: 5000, paidCents: 1000, remainingCents: 4000 }],
      }),
    };
    const svc: any = new SyndicDeclarationsService(db, funds, leaseSyndic, {} as any, {} as any);
    svc.currency = jest.fn().mockResolvedValue({ id: 1, code: "USD", symbol: "$" });
    const out = await svc.tenants(3, 1);
    expect(out).toHaveLength(1);
    expect(out[0].syndic).toEqual({
      totalDue: "50.00",
      totalPaid: "10.00",
      totalRemaining: "40.00",
      months: [{ month: "2026-11", amountDue: "50.00", amountPaid: "10.00", remaining: "40.00" }],
    });
    expect(JSON.stringify(out)).not.toMatch(/rent/i);
    for (const f of selected) expect(Object.keys(f ?? {})).not.toContain("rentAmount");
  });
});
