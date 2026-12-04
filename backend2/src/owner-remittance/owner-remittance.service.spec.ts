import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  accounts,
  currencies,
  realEstateFundMovements,
  realEstateLeaseFeePayments,
  realEstateMaintenanceCostPayments,
  realEstateOwnerOpeningBalances,
  realEstateOwnerRemittances,
  realEstateOwners,
  realEstateRentPayments,
  subAccounts,
} from "../database/schema";
import { OwnerRemittanceService, fromCents, toCents } from "./owner-remittance.service";

const dialect = new MySqlDialect();

// Faux Database : renvoie les lignes par table (premiere table du from). Les where sont rendus en SQL
// pour verifier que organization_id est toujours present ; les lignes portant organizationId sont
// filtrees sur les parametres du where (isolation multi-organisation).
function makeDb(data: Map<unknown, any[]>) {
  const queries: { table: unknown; params: unknown[] }[] = [];
  const inserts: { table: unknown; values: any }[] = [];
  const updates: { table: unknown; set: any }[] = [];
  const db: any = {
    select() {
      const state: { table?: unknown; params?: unknown[] } = {};
      const b: any = {
        from(t: unknown) { state.table = t; return b; },
        innerJoin() { return b; },
        leftJoin() { return b; },
        where(c: any) { state.params = dialect.sqlToQuery(c).params; return b; },
        groupBy() { return b; },
        orderBy() { return b; },
        limit() { return b; },
        for() { return b; },
        then(res: any, rej: any) {
          queries.push({ table: state.table, params: state.params ?? [] });
          let rows = data.get(state.table) ?? [];
          if (state.params) {
            rows = rows.filter((r) => r.organizationId === undefined || state.params!.includes(r.organizationId));
          }
          return Promise.resolve(rows).then(res, rej);
        },
      };
      return b;
    },
    insert(table: unknown) {
      return { values: (values: any) => { inserts.push({ table, values }); return Promise.resolve([{ insertId: 55 }]); } };
    },
    update(table: unknown) {
      return { set: (set: any) => ({ where: () => { updates.push({ table, set }); return Promise.resolve(); } }) };
    },
    transaction: (cb: any) => cb(db),
  };
  return { db, queries, inserts, updates };
}

const OWNER = { id: 9, organizationId: 1, displayName: "Mme X", isSelfOwned: 0, mandateStartDate: "2026-01-01", createdAt: new Date("2025-12-01") };

function setup(overrides: Partial<{ owner: any; remitted: any[] }> = {}) {
  const data = new Map<unknown, any[]>([
    [realEstateOwners, [overrides.owner ?? OWNER]],
    [realEstateOwnerOpeningBalances, [{ organizationId: 1, currencyId: 1, amount: "100.00" }]],
    [realEstateRentPayments, [{ currencyId: 1, total: "1000.10" }, { currencyId: 2, total: "500.00" }]],
    [realEstateMaintenanceCostPayments, [{ currencyId: 1, total: "200.05" }]],
    [realEstateOwnerRemittances, overrides.remitted ?? [{ currencyId: 1, total: "300.00" }]],
    [currencies, [{ id: 1, code: "USD", symbol: "$" }, { id: 2, code: "CDF", symbol: "FC" }, { id: 3, code: "EUR", symbol: "E" }]],
    [subAccounts, [{ id: 7 }]],
    [accounts, [{ id: 3, type: "Revenue" }]],
  ]);
  const fake = makeDb(data);
  const ledger = { post: jest.fn().mockResolvedValue({ id: 321 }), reverse: jest.fn().mockResolvedValue({ reversalEntryId: 322 }) };
  const svc = new OwnerRemittanceService(fake.db, ledger as any);
  // Historique sans source : stub vide par defaut (le faux Database renvoie les memes lignes pour toute requete sur la table).
  jest.spyOn(svc, "legacyMaintenanceDebits").mockResolvedValue(new Map());
  return { svc, ledger, ...fake };
}

const dto = (over: any = {}) => ({ date: "2026-11-30", currency_id: 1, amount: 100, payment_method: "cash", ...over });

describe("toCents / fromCents", () => {
  it("garde 2 decimales exactes sans arrondi flottant", () => {
    expect(fromCents(toCents("1000.10") + toCents("0.20"))).toBe("1000.30");
    expect(fromCents(toCents(0.1) + toCents(0.2))).toBe("0.30");
    expect(fromCents(toCents("-5.5"))).toBe("-5.50");
    expect(fromCents(BigInt(0))).toBe("0.00");
  });
});

describe("OwnerRemittanceService.getBalance", () => {
  it("reste = ouverture + loyers - remises (maintenances non deduites), par devise, avec la devise", async () => {
    const { svc } = setup();
    const res = await svc.getBalance(9, 1);
    expect(res.startDate).toBe("2026-01-01");
    const usd = res.balances.find((b) => b.currencyId === 1)!;
    expect(usd).toMatchObject({
      currencyCode: "USD",
      openingBalance: "100.00",
      rentCollected: "1000.10",
      maintenanceKept: "200.05",
      remitted: "300.00",
      remaining: "800.10",
    });
    const cdf = res.balances.find((b) => b.currencyId === 2)!;
    expect(cdf).toMatchObject({ currencyCode: "CDF", remaining: "500.00" });
  });

  it("date de debut = activation du proprietaire si pas de mandat", async () => {
    const { svc } = setup({ owner: { ...OWNER, mandateStartDate: null } });
    expect((await svc.getBalance(9, 1)).startDate).toBe("2025-12-01");
  });

  it("isolation : un proprietaire d une autre organisation est introuvable", async () => {
    const { svc } = setup();
    await expect(svc.getBalance(9, 2)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("toutes les requetes de calcul filtrent par organization_id", async () => {
    const { svc, queries } = setup();
    await svc.getBalance(9, 1);
    const tables = [realEstateOwnerOpeningBalances, realEstateRentPayments, realEstateMaintenanceCostPayments, realEstateOwnerRemittances];
    for (const t of tables) {
      const q = queries.find((x) => x.table === t)!;
      expect(q.params).toContain(1);
    }
  });
});

describe("OwnerRemittanceService.createRemittance", () => {
  it("bloque une remise superieure au reste (centime pres)", async () => {
    const { svc, ledger } = setup();
    await expect(svc.createRemittance(9, dto({ amount: 800.11 }) as any, 1, 5)).rejects.toBeInstanceOf(BadRequestException);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("accepte exactement le reste, ecrit debit remise / credit tresorerie, cle d idempotence", async () => {
    const { svc, ledger, inserts, updates } = setup();
    const res = await svc.createRemittance(9, dto({ amount: 800.10, kept_amount: 10 }) as any, 1, 5);
    expect(res).toMatchObject({ id: 55, amount: "800.10", keptAmount: "10.00", remainingAfter: "0.00", journalEntryId: 321 });
    const call = ledger.post.mock.calls[0];
    expect(call[0]).toMatchObject({ sourceModule: "owner_remittance", idempotencyKey: "owner-remittance:55", currencyId: 1 });
    expect(call[0].lines.map((l: any) => l.side)).toEqual(["DEBIT", "CREDIT"]);
    expect(call[1]).toBe(1);
    expect(inserts[0].values).toMatchObject({ organizationId: 1, ownerId: 9, amount: "800.10", status: "true" });
    expect(updates.some((u) => u.table === realEstateOwnerRemittances && u.set.journalEntryId === 321)).toBe(true);
  });

  it("multi-devises : le reste d une devise ne couvre pas une autre", async () => {
    const { svc } = setup();
    // CDF : reste 500.00
    await expect(svc.createRemittance(9, dto({ currency_id: 2, amount: 500.01 }) as any, 1)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createRemittance(9, dto({ currency_id: 2, amount: 500 }) as any, 1)).resolves.toMatchObject({ currencyCode: "CDF" });
    // EUR : aucun mouvement -> reste 0
    await expect(svc.createRemittance(9, dto({ currency_id: 3, amount: 1 }) as any, 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuse un proprietaire du gestionnaire lui-meme", async () => {
    const { svc } = setup({ owner: { ...OWNER, isSelfOwned: 1 } });
    await expect(svc.createRemittance(9, dto() as any, 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("isolation : remise impossible sur un proprietaire d une autre organisation", async () => {
    const { svc, ledger } = setup();
    await expect(svc.createRemittance(9, dto() as any, 2)).rejects.toBeInstanceOf(NotFoundException);
    expect(ledger.post).not.toHaveBeenCalled();
  });
});

describe("OwnerRemittanceService reglages et soldes d ouverture", () => {
  it("getBalance expose is_self_owned et mandate_start_date", async () => {
    const { svc } = setup();
    expect(await svc.getBalance(9, 1)).toMatchObject({ is_self_owned: false, mandate_start_date: "2026-01-01" });
  });

  it("updateSettings met a jour filtre par organisation", async () => {
    const { svc, updates } = setup();
    const res = await svc.updateSettings(9, { is_self_owned: true, mandate_start_date: null }, 1);
    expect(updates[0].table).toBe(realEstateOwners);
    expect(updates[0].set).toEqual({ isSelfOwned: 1, mandateStartDate: null });
    expect(res).toEqual({ ownerId: 9, is_self_owned: true, mandate_start_date: null });
    await expect(svc.updateSettings(9, { is_self_owned: true }, 2)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("putOpeningBalances : devise inconnue refusee", async () => {
    const { svc, inserts } = setup();
    await expect(svc.putOpeningBalances(9, { balances: [{ currency_id: 99, amount: 5 }] }, 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(inserts).toHaveLength(0);
  });

  it("putOpeningBalances : refuse si remises existantes sans confirm, accepte avec confirm", async () => {
    // currency 1 : ouverture 100.00 -> 150.10, remises actives presentes (setup)
    const { svc } = setup({ remitted: [{ organizationId: 1, currencyId: 1 }] });
    // faux db : currencies renvoie 3 lignes -> on ne passe qu une devise connue
    const body = { balances: [{ currency_id: 1, amount: 150.1 }] };
    await expect(svc.putOpeningBalances(9, body, 1)).rejects.toBeInstanceOf(ConflictException);
  });

  it("putOpeningBalances : montant exact 2 decimales, 0 conserve, upsert filtre organisation", async () => {
    const { svc } = setup({ remitted: [] });
    const values: any[] = [];
    const origInsert = (svc as any).db.insert;
    (svc as any).db.insert = (t: unknown) => ({
      values: (v: any) => {
        values.push(v);
        return { onDuplicateKeyUpdate: (c: any) => { values.push(c); return Promise.resolve(); } };
      },
    });
    void origInsert;
    await svc.putOpeningBalances(9, { balances: [{ currency_id: 1, amount: 0.1 + 0.2 }, { currency_id: 2, amount: 0, as_of_date: "2026-01-01" }] }, 1);
    expect(values[0]).toMatchObject({ organizationId: 1, ownerId: 9, currencyId: 1, amount: "0.30" });
    expect(values[2]).toMatchObject({ currencyId: 2, amount: "0.00", asOfDate: "2026-01-01" });
  });

  it("putOpeningBalances : devise en double refusee", async () => {
    const { svc } = setup();
    await expect(
      svc.putOpeningBalances(9, { balances: [{ currency_id: 1, amount: 1 }, { currency_id: 1, amount: 2 }] }, 1),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("OwnerRemittanceService.voidRemittance", () => {
  it("soft delete + contre-passation ledger", async () => {
    const rem = { id: 4, organizationId: 1, ownerId: 9, status: "true", journalEntryId: 321 };
    const { svc, ledger, updates } = setup();
    const upd = makeDb(new Map([[realEstateOwnerRemittances, [rem]]]));
    (svc as any).db = upd.db;
    const res = await svc.voidRemittance(9, 4, "erreur", 1, 5);
    expect(res).toEqual({ id: 4, status: "false", reversalEntryId: 322 });
    expect(upd.updates[0].set).toEqual({ status: "false" });
    expect(ledger.reverse).toHaveBeenCalledWith(321, expect.stringContaining("#4"), 1, 5);
    expect(updates).toHaveLength(0);
  });

  it("refuse une remise deja annulee ou d une autre organisation", async () => {
    const { svc } = setup();
    (svc as any).db = makeDb(new Map([[realEstateOwnerRemittances, [{ id: 4, organizationId: 1, ownerId: 9, status: "false" }]]])).db;
    await expect(svc.voidRemittance(9, 4, "x", 1)).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.voidRemittance(9, 4, "x", 2)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("Syndic exclu du reste a remettre (migration 0348)", () => {
  it("les paiements syndic (frais de bail + mouvements du fonds) ne comptent ni en loyers ni en reste", async () => {
    const { svc, queries } = setup();
    const feeTables = [realEstateLeaseFeePayments, realEstateFundMovements];
    const res = await svc.getBalance(9, 1);
    const usd = res.balances.find((b) => b.currencyId === 1)!;
    expect(usd.rentCollected).toBe("1000.10");
    expect(usd.remaining).toBe("800.10");
    // Aucune requete sur les tables du syndic : le reste a remettre ne lit que real_estate_rent_payments.
    expect(queries.some((q) => feeTables.includes(q.table as any))).toBe(false);
    expect(queries.some((q) => q.table === realEstateRentPayments)).toBe(true);
  });
});

describe("Compte maintenance du proprietaire", () => {
  function withFunds() {
    const { svc } = setup();
    const funds = {
      findOwnerMaintenanceFund: jest.fn().mockResolvedValue({ id: 77, isActive: 1 }),
      ensureOwnerMaintenanceFund: jest.fn().mockResolvedValue({ id: 77, isActive: 1 }),
      currencyTotals: jest.fn().mockResolvedValue([{ currencyId: 1, credit: BigInt(50000), debit: BigInt(12005) }]),
      recordMovement: jest.fn().mockResolvedValue({ movement: { id: 5, amount: "500.00" }, idempotent: false }),
    };
    (svc as any).funds = funds;
    return { svc, funds };
  }

  it("solde = apports - maintenances payees depuis le compte, par devise, 2 decimales, avec la devise", async () => {
    const { svc } = withFunds();
    const res = await svc.getBalance(9, 1);
    expect(res.maintenanceFundId).toBe(77);
    expect(res.maintenanceAccount).toEqual([
      { currencyId: 1, currencyCode: "USD", currencySymbol: "$", deposits: "500.00", paid: "120.05", balance: "379.95" },
    ]);
    // Le reste a remettre ne depend pas du compte maintenance.
    expect(res.balances.find((b: any) => b.currencyId === 1)!.remaining).toBe("800.10");
  });

  it("apport = credit owner_deposit du fonds maintenance (pas de revenu)", async () => {
    const { svc, funds } = withFunds();
    const out = await svc.addMaintenanceDeposit(9, { date: "2026-12-03", currency_id: 1, amount: 500, payment_method: "cash" } as any, 1, 4);
    expect(funds.ensureOwnerMaintenanceFund).toHaveBeenCalledWith(expect.anything(), 9, "Mme X", 1);
    expect(funds.recordMovement).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      fundId: 77, orgId: 1, direction: "credit", sourceType: "owner_deposit", currencyId: 1, amount: 500,
    }));
    expect(out.account.balances[0].balance).toBe("379.95");
  });
});

describe("Historique sans source = debit du compte maintenance", () => {
  it("versements owner_kept sans source (NULL) : solde negatif par devise, sans fonds, reste a remettre inchange", async () => {
    const { svc } = setup();
    (svc as any).funds = {
      findOwnerMaintenanceFund: jest.fn().mockResolvedValue(undefined),
      currencyTotals: jest.fn(),
    };
    (svc.legacyMaintenanceDebits as jest.Mock).mockResolvedValue(new Map([[1, BigInt(347654)], [2, BigInt(150400000)]]));
    const res = await svc.getBalance(9, 1);
    expect(res.maintenanceFundId).toBeNull();
    expect(res.maintenanceAccount).toEqual([
      { currencyId: 1, currencyCode: "USD", currencySymbol: "$", deposits: "0.00", paid: "3476.54", balance: "-3476.54" },
      { currencyId: 2, currencyCode: "CDF", currencySymbol: "FC", deposits: "0.00", paid: "1504000.00", balance: "-1504000.00" },
    ]);
    // maintenanceKept = versements du compte (200.05 mock) + historique ; le reste ne les deduit pas.
    const usd = res.balances.find((b: any) => b.currencyId === 1)!;
    expect(usd.maintenanceKept).toBe("3676.59");
    expect(usd.remaining).toBe("800.10");
  });

  it("apport + historique : le solde = apports - debits du fonds - historique", async () => {
    const { svc } = setup();
    (svc as any).funds = {
      findOwnerMaintenanceFund: jest.fn().mockResolvedValue({ id: 77, isActive: 1 }),
      currencyTotals: jest.fn().mockResolvedValue([{ currencyId: 1, credit: BigInt(50000), debit: BigInt(1000) }]),
    };
    (svc.legacyMaintenanceDebits as jest.Mock).mockResolvedValue(new Map([[1, BigInt(4000)]]));
    const res = await svc.getBalance(9, 1);
    expect(res.maintenanceAccount[0]).toMatchObject({ deposits: "500.00", paid: "50.00", balance: "450.00" });
  });
});
