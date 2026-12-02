import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { TreasuryResolver } from "./treasury-resolver";
import { TreasuryService, centsToString, decimalToCents, parseAmountToCents } from "./treasury.service";

/** db factice : chaque select() consomme le resultat suivant de la file ; la chaine est "thenable". */
function fakeDb(results: any[]) {
  const queue = [...results];
  const db: any = {
    select: () => {
      const res = queue.shift();
      const chain: any = {
        then: (ok: any, ko: any) => Promise.resolve(res).then(ok, ko),
      };
      for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit", "groupBy"]) chain[m] = () => chain;
      return chain;
    },
    insert: () => ({ values: jest.fn().mockResolvedValue([{ insertId: 99 }]) }),
  };
  return { db, queue };
}

describe("TreasuryResolver", () => {
  it("sans regle : findRoute = null puis resolveByName = compte par nom (comportement actuel)", async () => {
    const { db } = fakeDb([[], [{ id: 1 }]]);
    const r = new TreasuryResolver(db);
    expect(await r.findRoute(1, "domus", "cash")).toBeNull();
    expect(await r.resolveByName(1, "cash")).toBe(1);
  });

  it("avec regle : resolve renvoie la sous-caisse", async () => {
    const { db } = fakeDb([[{ accountId: 42 }], [{ id: 42 }]]);
    expect(await new TreasuryResolver(db).resolve(1, "domus", "cash")).toBe(42);
  });

  it("route ignoree pour bank / mobile_money (aucune requete de route)", async () => {
    const { db, queue } = fakeDb([[{ id: 2 }]]);
    const r = new TreasuryResolver(db);
    expect(await r.findRoute(1, "domus", "bank")).toBeNull();
    expect(queue).toHaveLength(1);
    expect(await r.resolve(1, "domus", "bank")).toBe(2);
  });
});

describe("montants", () => {
  it("3 decimales / zero / negatif refuses, centimes exacts", () => {
    expect(() => parseAmountToCents(10.123)).toThrow(BadRequestException);
    expect(() => parseAmountToCents(0)).toThrow(BadRequestException);
    expect(() => parseAmountToCents(-1)).toThrow(BadRequestException);
    expect(parseAmountToCents(10.5)).toBe(1050n);
    expect(centsToString(decimalToCents("1234.5"))).toBe("1234.50");
    expect(centsToString(-5n)).toBe("-0.05");
  });
});

describe("TreasuryService", () => {
  const acct = (id: number, name: string, root = "Asset") => ({ id, name, root });
  const treasuryRows = [acct(1, "Cash"), acct(2, "Bank"), acct(7, "Caisse Domus"), acct(20, "Ecart de caisse", "Revenue")];
  const routes = [{ accountId: 7, role: "domus:cash" }];

  function setup(extra: any[]) {
    const { db } = fakeDb(extra);
    const ledger: any = {
      post: jest.fn().mockResolvedValue({ id: 500, idempotent: false }),
      reverse: jest.fn().mockResolvedValue({ reversedEntryId: 500, reversalEntryId: 501 }),
    };
    return { svc: new TreasuryService(db, ledger), ledger };
  }
  const base = { fromAccountId: 1, toAccountId: 7, amount: 100, currencyId: 3, date: "2026-01-01" };
  const cur = [{ id: 3, status: "true" }];
  const bal = (d: string, c: string) => [{ debit: d, credit: c }];

  it("transfert : debit to / credit from, sourceModule treasury_transfer, avertissement si source negative", async () => {
    const { svc, ledger } = setup([cur, treasuryRows, routes, bal("50.00", "0.00")]);
    const res: any = await svc.transfer(base, 1, 9);
    const arg = ledger.post.mock.calls[0][0];
    expect(arg.sourceModule).toBe("treasury_transfer");
    expect(arg.currencyId).toBe(3);
    expect(arg.lines).toEqual([
      expect.objectContaining({ accountId: 7, side: "DEBIT", amount: 100 }),
      expect.objectContaining({ accountId: 1, side: "CREDIT", amount: 100 }),
    ]);
    expect(arg.idempotencyKey).toMatch(/^treasury_transfer:/);
    expect(res.warning).toContain("negative");
  });

  it("pas d'avertissement si solde suffisant", async () => {
    const { svc } = setup([cur, treasuryRows, routes, bal("500.00", "0.00")]);
    expect(Object.prototype.hasOwnProperty.call(await svc.transfer(base, 1), "warning")).toBe(false);
  });

  it("devise inconnue/inactive -> 400", async () => {
    const { svc } = setup([[]]);
    await expect(svc.transfer(base, 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("compte hors tresorerie de l'org (autre org / Ecart de caisse) -> 404", async () => {
    const { svc } = setup([cur, treasuryRows, routes]);
    await expect(svc.transfer({ ...base, toAccountId: 999 }, 1)).rejects.toBeInstanceOf(NotFoundException);
    const s2 = setup([cur, treasuryRows, routes]);
    await expect(s2.svc.transfer({ ...base, toAccountId: 20 }, 1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("montant a 3 decimales -> 400 ; meme compte -> 400", async () => {
    const { svc } = setup([]);
    await expect(svc.transfer({ ...base, amount: 1.005 }, 1)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.transfer({ ...base, toAccountId: 1 }, 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("annulation = ledger.reverse avec motif obligatoire ; ecriture non tresorerie -> 404", async () => {
    const { svc, ledger } = setup([[{ id: 500, sourceModule: "treasury_transfer" }]]);
    await svc.cancel(500, "erreur de saisie", 1, 9);
    expect(ledger.reverse).toHaveBeenCalledWith(500, "erreur de saisie", 1, 9);
    await expect(setup([]).svc.cancel(500, "  ", 1)).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup([[{ id: 5, sourceModule: "rent" }]]).svc.cancel(5, "x", 1)).rejects.toBeInstanceOf(NotFoundException);
    await expect(setup([[]]).svc.cancel(5, "x", 1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("annulation refusee : contre-passation (400) et ecriture deja annulee (409)", async () => {
    const m = "treasury_transfer";
    const a = setup([[{ id: 501, sourceModule: m, status: "posted", reversalOfId: 500, reversedById: null }]]);
    await expect(a.svc.cancel(501, "x", 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(a.ledger.reverse).not.toHaveBeenCalled();
    const b = setup([[{ id: 500, sourceModule: m, status: "reversed", reversalOfId: null, reversedById: 501 }]]);
    await expect(b.svc.cancel(500, "x", 1)).rejects.toBeInstanceOf(ConflictException);
    expect(b.ledger.reverse).not.toHaveBeenCalled();
  });

  it("apport : debit tresorerie / credit Compte courant associe", async () => {
    const { svc, ledger } = setup([cur, treasuryRows, routes, [{ id: 77 }]]);
    await svc.contribute({ toAccountId: 7, amount: 25.5, currencyId: 3 }, 1, 9);
    const arg = ledger.post.mock.calls[0][0];
    expect(arg.sourceModule).toBe("treasury_contribution");
    expect(arg.lines).toEqual([
      expect.objectContaining({ accountId: 7, side: "DEBIT", amount: 25.5 }),
      expect.objectContaining({ accountId: 77, side: "CREDIT", amount: 25.5 }),
    ]);
  });

  it("multi-devises : soldes USD et CDF separes ; Ecart de caisse exclu", async () => {
    const lines = [
      { accountId: 1, currencyId: 1, currencyCode: "USD", currencySymbol: "$", debit: "100.00", credit: "30.00" },
      { accountId: 1, currencyId: 2, currencyCode: "CDF", currencySymbol: "FC", debit: "500000.00", credit: "0.00" },
    ];
    const { svc } = setup([treasuryRows, routes, lines]);
    const out: any[] = await svc.listTreasuryAccounts(1);
    expect(out.map((a) => a.name)).toEqual(["Cash", "Bank", "Caisse Domus"]);
    const cash = out[0];
    expect(cash.balances).toHaveLength(2);
    expect(cash.balances.find((b: any) => b.code === "USD").balance).toBe("70.00");
    expect(cash.balances.find((b: any) => b.code === "CDF").balance).toBe("500000.00");
    expect(out[2].routes).toEqual(["domus"]);
  });

  it("transfert CDF : avertissement calcule sur la devise du transfert seulement", async () => {
    // Le solde lu est celui de la devise CDF (0) ; les 70 USD ne sont jamais additionnes ni convertis.
    const { svc, ledger } = setup([[{ id: 2, status: "true" }], treasuryRows, routes, bal("0.00", "0.00")]);
    const res: any = await svc.transfer({ ...base, currencyId: 2 }, 1);
    expect(ledger.post.mock.calls[0][0].currencyId).toBe(2);
    expect(res.warning).toContain("-100.00");
  });
});

describe("TreasuryService routes (PUT/DELETE/GET treasury-routes)", () => {
  const { MySqlDialect } = require("drizzle-orm/mysql-core");
  const dialect = new MySqlDialect();
  const acct = (id: number, name: string, root = "Asset") => ({ id, name, root });
  const rows = [acct(1, "Cash"), acct(2, "Bank"), acct(3, "Mobile Money"), acct(7, "Caisse Domus"), acct(8, "Caisse BatiPro"), acct(20, "Ecart de caisse", "Revenue")];

  // select() : 2 requetes par validation (comptes, routes existantes) ; insert/update simulent la contrainte unique (org,type,role).
  function setup() {
    const store = new Map<string, { accountId: number; isActive: number }>();
    const queue: any[] = [];
    const db: any = {
      select: () => {
        const res = queue.shift();
        const chain: any = { then: (ok: any, ko: any) => Promise.resolve(res).then(ok, ko) };
        for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit", "groupBy"]) chain[m] = () => chain;
        return chain;
      },
      insert: () => ({
        values: (v: any) => ({
          onDuplicateKeyUpdate: ({ set }: any) => {
            const cur = store.get(v.role);
            if (cur) Object.assign(cur, set);
            else store.set(v.role, { accountId: v.accountId, isActive: v.isActive });
            return Promise.resolve();
          },
        }),
      }),
      update: () => ({
        set: (patch: any) => ({
          where: (cond: any) => {
            const q = dialect.sqlToQuery(cond);
            for (const p of q.params) if (store.has(p)) Object.assign(store.get(p)!, patch);
            return Promise.resolve();
          },
        }),
      }),
    };
    const svc = new TreasuryService(db, {} as any);
    const prime = () => queue.push(rows, []);
    return { svc, store, prime };
  }

  it("upsert neuf, puis reactivation apres delete (pas de doublon), 2 modules independants", async () => {
    const { svc, store, prime } = setup();
    prime();
    await svc.setRoute("domus", 7, 1);
    prime();
    await svc.setRoute("batipro", 8, 1);
    expect(store.get("domus:cash")).toEqual({ accountId: 7, isActive: 1 });
    expect(store.get("batipro:cash")).toEqual({ accountId: 8, isActive: 1 });
    await svc.clearRoute("domus", 1);
    expect(store.get("domus:cash")!.isActive).toBe(0);
    expect(store.get("batipro:cash")!.isActive).toBe(1); // autre module intact
    prime();
    await svc.setRoute("domus", 7, 1); // reactivation
    expect(store.size).toBe(2);
    expect(store.get("domus:cash")).toMatchObject({ accountId: 7, isActive: 1 });
  });

  it("module inconnu -> 400 ; Bank / Mobile Money / Ecart de caisse -> 400/404 ; compte autre org -> 404", async () => {
    const { svc, prime } = setup();
    await expect(svc.setRoute("compta", 7, 1)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.clearRoute("compta", 1)).rejects.toBeInstanceOf(BadRequestException);
    prime();
    await expect(svc.setRoute("domus", 2, 1)).rejects.toBeInstanceOf(BadRequestException);
    prime();
    await expect(svc.setRoute("domus", 3, 1)).rejects.toBeInstanceOf(BadRequestException);
    prime();
    await expect(svc.setRoute("domus", 20, 1)).rejects.toBeInstanceOf(NotFoundException);
    prime();
    await expect(svc.setRoute("domus", 999, 1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("liste : modules, compte, actif/inactif", async () => {
    const { svc } = setup();
    (svc as any).db.select = () => {
      const chain: any = { then: (ok: any) => Promise.resolve([
        { role: "batipro:cash", accountId: 8, isActive: 1, accountName: "Caisse BatiPro" },
        { role: "domus:cash", accountId: 7, isActive: 0, accountName: "Caisse Domus" },
      ]).then(ok) };
      for (const m of ["from", "leftJoin", "where", "orderBy"]) chain[m] = () => chain;
      return chain;
    };
    expect(await svc.listRoutes(1)).toEqual([
      { module: "batipro", role: "batipro:cash", accountId: 8, accountName: "Caisse BatiPro", isActive: true },
      { module: "domus", role: "domus:cash", accountId: 7, accountName: "Caisse Domus", isActive: false },
    ]);
  });
});
