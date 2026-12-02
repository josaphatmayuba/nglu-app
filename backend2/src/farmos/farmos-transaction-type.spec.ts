import { FarmosService } from "./farmos.service";

// findTransactionType : filtre par organisation, repli par NOM de compte (jamais les ids d'une autre org).
function selectQueue(results: any[][]) {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "limit"]) chain[m] = jest.fn(() => chain);
  chain.then = (res: any, rej: any) => Promise.resolve(results.shift() ?? []).then(res, rej);
  return chain;
}
function svcWith(selects: any[][]) {
  const chain = selectQueue(selects);
  const db: any = { select: jest.fn(() => chain) };
  const service = new FarmosService(db, {} as any, {} as any, {} as any, {} as any, {} as any) as any;
  return { service, db, chain };
}

const orgOneType = { id: 30, organizationId: 1, name: "FarmOS Expense", debitAccountId: 40, creditAccountId: 1, isActive: true };

describe("FarmOS findTransactionType (isolation org)", () => {
  it("org 1 : son propre type, une seule requete (comportement inchange)", async () => {
    const { service, db } = svcWith([[orgOneType]]);
    await expect(service.findTransactionType("FarmOS Expense", 1)).resolves.toEqual(orgOneType);
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it("autre org avec son type : le sien, pas celui de l'org 1", async () => {
    const own = { ...orgOneType, id: 31, organizationId: 2, debitAccountId: 240, creditAccountId: 201 };
    const { service } = svcWith([[own]]);
    await expect(service.findTransactionType("FarmOS Expense", 2)).resolves.toEqual(own);
  });

  it("repli : type seulement global -> comptes re-resolus par nom DANS l'org", async () => {
    const { service } = svcWith([[], [orgOneType], [{ name: "Feed" }], [{ id: 240 }], [{ name: "Cash" }], [{ id: 201 }]]);
    const t = await service.findTransactionType("FarmOS Expense", 2);
    expect(t).toEqual(expect.objectContaining({ organizationId: 2, debitAccountId: 240, creditAccountId: 201 }));
  });

  it("repli impossible (compte absent de l'org) : null, jamais les ids de l'org 1", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const { service } = svcWith([[], [orgOneType], [{ name: "Feed" }], [], [{ name: "Cash" }], [{ id: 201 }]]);
    await expect(service.findTransactionType("FarmOS Expense", 2)).resolves.toBeNull();
    warn.mockRestore();
  });

  it("type inexistant partout : null", async () => {
    const { service } = svcWith([[], []]);
    await expect(service.findTransactionType("FarmOS Expense", 2)).resolves.toBeNull();
  });
});
