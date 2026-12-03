import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  realEstateFundMovements,
  realEstatePropertyFunds,
  subAccounts,
} from "../database/schema";
import { fromCents, toCents } from "./fund-money";
import { FundsService } from "./funds.service";

// Mock Drizzle a file de reponses : chaque select() consomme la reponse suivante, dans l ordre
// des appels du service (comme treasury-account.spec.ts, sans base reelle).

const dialect = new MySqlDialect();

function makeService(queue: any[][], opts: { roleRow?: any } = {}) {
  const inserts: { table: any; vals: any }[] = [];
  const updates: { table: any; set: any }[] = [];
  const whereSql: string[] = [];
  const select = jest.fn(() => {
    const result = queue.shift() ?? [];
    const b: any = {
      from: () => b,
      innerJoin: () => b,
      where: (c: any) => {
        if (c) whereSql.push(dialect.sqlToQuery(c).sql);
        return b;
      },
      orderBy: () => b,
      groupBy: () => b,
      limit: () => b,
      offset: () => b,
      for: () => b,
      then: (ok: any, ko: any) => Promise.resolve(result).then(ok, ko),
    };
    return b;
  });
  const db: any = {
    select,
    transaction: async (fn: any) => fn(db),
    insert: (table: any) => ({
      values: (vals: any) => {
        inserts.push({ table, vals });
        return Promise.resolve([{ insertId: table === subAccounts ? 500 + inserts.length : 70 }]);
      },
    }),
    update: (table: any) => ({
      set: (set: any) => ({
        where: () => {
          updates.push({ table, set });
          return Promise.resolve([{ affectedRows: 1 }]);
        },
      }),
    }),
  };
  const ledger = {
    post: jest.fn().mockResolvedValue({ id: 900, idempotent: false }),
    reverse: jest.fn().mockResolvedValue({ reversedEntryId: 900, reversalEntryId: 901 }),
  };
  const svc = new FundsService(db, ledger as any);
  return { svc, db, ledger, inserts, updates, whereSql, queue };
}

const fund = (over: any = {}) => ({
  id: 5,
  organizationId: 1,
  propertyId: null,
  name: "Syndic Tour",
  type: "syndic",
  scope: "shared",
  treasurySubAccountId: 11,
  counterpartSubAccountId: 12,
  allowNegative: 0,
  isActive: 1,
  ...over,
});

const credit = { id: 1, organizationId: 1, fundId: 5, direction: "credit", amount: "100.00", currencyId: 1 };

describe("fund-money", () => {
  it("centimes exacts, jamais d arrondi", () => {
    expect(toCents("0.10") + toCents("0.20")).toBe(toCents("0.30"));
    expect(toCents(1.1)).toBe(BigInt(110));
    expect(fromCents(toCents("-12.5"))).toBe("-12.50");
    expect(() => toCents("1.005")).toThrow();
  });
});

describe("FundsService.balance", () => {
  it("solde par devise puis par bien, commun = propertyId null, sans arrondi", async () => {
    const { svc } = makeService([
      [fund()], // getFund
      [
        { currencyId: 1, propertyId: null, balance: "100.10" },
        { currencyId: 1, propertyId: 7, balance: "50.20" },
        { currencyId: 2, propertyId: null, balance: "-3000.00" },
      ],
      [
        { id: 1, code: "USD", symbol: "$" },
        { id: 2, code: "CDF", symbol: "FC" },
      ],
      [{ id: 7, name: "Tour A" }],
    ]);
    const res = await svc.balance(5, 1);
    const usd = res.currencies.find((c) => c.currencyId === 1)!;
    expect(usd.balance).toBe("150.30");
    expect(usd.byProperty).toEqual([
      { propertyId: null, propertyName: "Commun", balance: "100.10" },
      { propertyId: 7, propertyName: "Tour A", balance: "50.20" },
    ]);
    expect(res.currencies.find((c) => c.currencyId === 2)!.balance).toBe("-3000.00");
  });

  it("autre organisation : 404", async () => {
    const { svc, whereSql } = makeService([[]]);
    await expect(svc.balance(5, 99)).rejects.toBeInstanceOf(NotFoundException);
    expect(whereSql[0]).toMatch(/organization_id/);
  });
});

describe("FundsService.recordMovement", () => {
  const base = {
    fundId: 5,
    orgId: 1,
    direction: "debit" as const,
    amount: 40,
    currencyId: 1,
    movementDate: "2026-11-30",
    sourceType: "payroll",
    sourceId: 9,
  };

  it("bloque le solde negatif par devise avec le disponible dans le message", async () => {
    const { svc, inserts, ledger } = makeService([
      [fund()], // lock
      [], // idempotence : aucun
      [{ id: 1 }], // devise
      [{ currencyId: 1, propertyId: null, balance: "30.00" }], // solde devise
    ]);
    const err: any = await svc.recordMovement((svc as any).db, base).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toMatch(/disponible 30\.00/);
    expect(inserts).toHaveLength(0);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("autorise le negatif si allow_negative = 1", async () => {
    const { svc, ledger } = makeService([[fund({ allowNegative: 1 })], [], [{ id: 1 }]]);
    const res = await svc.recordMovement((svc as any).db, base);
    expect(res.idempotent).toBe(false);
    expect(ledger.post).toHaveBeenCalledTimes(1);
  });

  it("idempotence : un mouvement actif existant pour (sourceType, sourceId) est retourne, rien d insere", async () => {
    const existing = { id: 3, sourceType: "payroll", sourceId: 9, status: "true" };
    const { svc, inserts, ledger } = makeService([[fund()], [existing]]);
    const res = await svc.recordMovement((svc as any).db, base);
    expect(res.idempotent).toBe(true);
    expect(res.movement).toBe(existing);
    expect(inserts).toHaveLength(0);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("credit : debit compte syndic / credit contrepartie, cle d idempotence, journal_entry_id stocke", async () => {
    const { svc, inserts, updates, ledger } = makeService([[fund()], [{ id: 1 }]]);
    const res = await svc.recordMovement((svc as any).db, {
      ...base,
      direction: "credit",
      amount: 12.5,
      sourceType: "owner_deposit",
      sourceId: null,
    });
    expect(inserts[0].table).toBe(realEstateFundMovements);
    expect(inserts[0].vals.amount).toBe("12.50");
    const post = ledger.post.mock.calls[0][0];
    expect(post.idempotencyKey).toBe("fund-movement:70");
    expect(post.lines).toEqual([
      expect.objectContaining({ accountId: 11, side: "DEBIT", amount: 12.5 }),
      expect.objectContaining({ accountId: 12, side: "CREDIT", amount: 12.5 }),
    ]);
    expect(updates.find((u) => u.table === realEstateFundMovements)?.set).toEqual({ journalEntryId: 900 });
    expect(res.movement.journalEntryId).toBe(900);
  });

  it("debit : sens inverse", async () => {
    const { svc, ledger } = makeService([
      [fund()],
      [],
      [{ id: 1 }],
      [{ currencyId: 1, propertyId: null, balance: "100.00" }],
    ]);
    await svc.recordMovement((svc as any).db, base);
    const post = ledger.post.mock.calls[0][0];
    expect(post.lines[0]).toEqual(expect.objectContaining({ accountId: 12, side: "DEBIT" }));
    expect(post.lines[1]).toEqual(expect.objectContaining({ accountId: 11, side: "CREDIT" }));
  });

  it("multi-org : fonds d une autre organisation = 404, rien d ecrit", async () => {
    const { svc, inserts, whereSql } = makeService([[]]);
    await expect(svc.recordMovement((svc as any).db, { ...base, orgId: 2 })).rejects.toBeInstanceOf(NotFoundException);
    expect(whereSql[0]).toMatch(/organization_id/);
    expect(inserts).toHaveLength(0);
  });

  it("bien non couvert par un fonds partage : 400", async () => {
    const { svc } = makeService([[fund()], [{ id: 1 }], [{ id: 8 }], []]);
    await expect(
      svc.recordMovement((svc as any).db, { ...base, direction: "credit", sourceId: null, propertyId: 8 }),
    ).rejects.toThrow(/pas couvert/);
  });

  it("montant a plus de 2 decimales refuse (pas d arrondi)", async () => {
    const { svc } = makeService([]);
    await expect(svc.recordMovement((svc as any).db, { ...base, amount: "1.005" })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("FundsService.ensureFundAccounts", () => {
  it("cree les 2 sous-comptes une fois, sans doublon si deja presents", async () => {
    const { svc, inserts, updates } = makeService([
      [], // Compte syndic introuvable
      [{ id: 1 }], // racine Asset
      [], // Fonds syndic introuvable
      [{ id: 2 }], // racine Liability
    ]);
    const f = fund({ treasurySubAccountId: null, counterpartSubAccountId: null });
    const ids = await svc.ensureFundAccounts((svc as any).db, f);
    const created = inserts.filter((i) => i.table === subAccounts).map((i) => i.vals);
    expect(created.map((c: any) => c.name)).toEqual(["Compte syndic - Syndic Tour", "Fonds syndic - Syndic Tour"]);
    expect(created.map((c: any) => c.accountId)).toEqual([1, 2]);
    expect(updates[0].table).toBe(realEstatePropertyFunds);
    expect(updates[0].set).toEqual({ treasurySubAccountId: ids.treasuryId, counterpartSubAccountId: ids.counterpartId });
  });

  it("reutilise les sous-comptes existants par nom (aucune insertion)", async () => {
    const { svc, inserts } = makeService([[{ id: 31 }], [{ id: 32 }]]);
    const ids = await svc.ensureFundAccounts((svc as any).db, fund({ treasurySubAccountId: null, counterpartSubAccountId: null }));
    expect(ids).toEqual({ treasuryId: 31, counterpartId: 32 });
    expect(inserts).toHaveLength(0);
  });

  it("ids deja stockes : aucune requete", async () => {
    const { svc, db } = makeService([]);
    expect(await svc.ensureFundAccounts(db, fund())).toEqual({ treasuryId: 11, counterpartId: 12 });
    expect(db.select).not.toHaveBeenCalled();
  });
});

describe("FundsService.voidMovement", () => {
  const admin = { name: "admin", isSystem: 0, organizationId: 1 };

  it("reserve aux administrateurs", async () => {
    const { svc } = makeService([[{ name: "gestionnaire", isSystem: 0, organizationId: 1 }]]);
    await expect(svc.voidMovement(5, 1, "erreur", 1, 3, 4)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("role admin d une autre organisation refuse", async () => {
    const { svc } = makeService([[{ name: "admin", isSystem: 0, organizationId: 2 }]]);
    await expect(svc.voidMovement(5, 1, "erreur", 1, 3, 4)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("motif obligatoire", async () => {
    const { svc } = makeService([]);
    await expect(svc.voidMovement(5, 1, "  ", 1, 3, 4)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("annule : status false + voided_*, contre-passation ledger, jamais de DELETE", async () => {
    const mv = { ...credit, sourceType: "opening", status: "true", journalEntryId: 900 };
    const { svc, updates, ledger, db } = makeService([
      [admin],
      [fund()],
      [mv],
      [{ currencyId: 1, propertyId: null, balance: "250.00" }],
    ]);
    expect((db as any).delete).toBeUndefined();
    const res = await svc.voidMovement(5, 1, "saisie en double", 1, 3, 4);
    const set = updates.find((u) => u.table === realEstateFundMovements)!.set;
    expect(set).toMatchObject({ status: "false", voidedBy: 3, voidReason: "saisie en double" });
    expect(ledger.reverse).toHaveBeenCalledWith(900, expect.stringContaining("saisie en double"), 1, 3);
    expect(res.reversalEntryId).toBe(901);
  });

  it("bloque l annulation d un credit qui rendrait le solde negatif", async () => {
    const mv = { ...credit, sourceType: "opening", status: "true", journalEntryId: 900 };
    const { svc, updates, ledger } = makeService([
      [admin],
      [fund()],
      [mv],
      [{ currencyId: 1, propertyId: null, balance: "60.00" }],
    ]);
    await expect(svc.voidMovement(5, 1, "erreur", 1, 3, 4)).rejects.toThrow(/negatif/);
    expect(updates).toHaveLength(0);
    expect(ledger.reverse).not.toHaveBeenCalled();
  });

  it("mouvement d une autre organisation / inconnu : 404", async () => {
    const { svc } = makeService([[admin], [fund()], []]);
    await expect(svc.voidMovement(5, 99, "erreur", 1, 3, 4)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("mouvement issu d une autre operation : refus via l API", async () => {
    const mv = { ...credit, sourceType: "payroll", status: "true", journalEntryId: 900 };
    const { svc } = makeService([[admin], [fund()], [mv]]);
    await expect(svc.voidMovement(5, 1, "erreur", 1, 3, 4)).rejects.toThrow(/autre operation/);
  });
});

describe("FundsService.update", () => {
  it("desactivation refusee si solde non nul sur une devise", async () => {
    const { svc, updates } = makeService([
      [fund()],
      [
        { currencyId: 1, propertyId: null, balance: "10.00" },
        { currencyId: 1, propertyId: 7, balance: "-10.00" },
        { currencyId: 2, propertyId: null, balance: "5.00" },
      ],
    ]);
    await expect(svc.update(5, { isActive: false }, 1)).rejects.toThrow(/solde non nul/);
    expect(updates).toHaveLength(0);
  });
});

describe("FundsService : syndic des locataires (migration 0348)", () => {
  const syndicIn = {
    fundId: 5,
    orgId: 1,
    direction: "credit" as const,
    amount: "400.00",
    currencyId: 1,
    movementDate: "2026-11-05",
    sourceType: "deposit_syndic",
    sourceId: 31,
  };

  it("credit avec origine (caution) : 4 lignes equilibrees dans la MEME ecriture", async () => {
    const { svc, ledger } = makeService([[fund()], [], [{ id: 1 }]]);
    await svc.recordMovement((svc as any).db, {
      ...syndicIn,
      fundingLines: { debitAccountId: 40, creditAccountId: 41, debitLabel: "Caution affectee au syndic" },
    });
    const lines = ledger.post.mock.calls[0][0].lines;
    expect(lines).toEqual([
      expect.objectContaining({ accountId: 11, side: "DEBIT", amount: 400 }),
      expect.objectContaining({ accountId: 12, side: "CREDIT", amount: 400 }),
      expect.objectContaining({ accountId: 40, side: "DEBIT", amount: 400, description: "Caution affectee au syndic" }),
      expect.objectContaining({ accountId: 41, side: "CREDIT", amount: 400 }),
    ]);
  });

  it("lignes d origine sur un debit : refus 400, rien d ecrit", async () => {
    const { svc, inserts, ledger } = makeService([[fund()], [], [{ id: 1 }]]);
    await expect(
      svc.recordMovement((svc as any).db, { ...syndicIn, direction: "debit", fundingLines: { debitAccountId: 40, creditAccountId: 41 } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(inserts).toHaveLength(0);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("fundForProperty : fonds du bien (propre ou partage actif), sinon 400", async () => {
    const own = fund({ id: 7, scope: "property", propertyId: 3 });
    const shared = fund({ id: 8, scope: "shared" });
    let ctx = makeService([[own, shared], [{ fundId: 8 }]]);
    await expect(ctx.svc.fundForProperty(3, 1)).rejects.toThrow(/Plusieurs fonds/);
    ctx = makeService([[own, shared], [{ fundId: 8 }]]);
    await expect(ctx.svc.fundForProperty(3, 1, 8)).resolves.toMatchObject({ id: 8 });
    ctx = makeService([[own, shared], []]);
    await expect(ctx.svc.fundForProperty(4, 1, 7)).rejects.toThrow(/ne couvre pas/);
    ctx = makeService([[own], []]);
    await expect(ctx.svc.fundForProperty(3, 1)).resolves.toMatchObject({ id: 7 });
    expect(ctx.whereSql[0]).toMatch(/organization_id/);
  });

  it("caisse du fonds : sous-compte Asset nomme Caisse..., refuse si mouvements actifs", async () => {
    // lock fonds, sous-compte, mouvements actifs
    let ctx = makeService([[fund()], [{ name: "Caisse syndic Montfleury", rootName: "Asset" }], []]);
    await ctx.svc.update(5, { treasurySubAccountId: 60 } as any, 1).catch(() => undefined);
    expect(ctx.updates.find((u) => u.table === realEstatePropertyFunds)?.set).toEqual({ treasurySubAccountId: 60 });
    ctx = makeService([[fund()], [{ name: "Banque syndic", rootName: "Asset" }]]);
    await expect(ctx.svc.update(5, { treasurySubAccountId: 60 } as any, 1)).rejects.toThrow(/Caisse/);
    ctx = makeService([[fund()], [{ name: "Caisse syndic", rootName: "Liability" }]]);
    await expect(ctx.svc.update(5, { treasurySubAccountId: 60 } as any, 1)).rejects.toThrow(/actif/);
    ctx = makeService([[fund()], [{ name: "Caisse syndic", rootName: "Asset" }], [{ id: 1 }]]);
    await expect(ctx.svc.update(5, { treasurySubAccountId: 60 } as any, 1)).rejects.toThrow(/deja des mouvements/);
  });
});
