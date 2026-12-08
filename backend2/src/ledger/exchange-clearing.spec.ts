import { ExchangeService } from "./exchange.service";

/** db factice : chaque select() consomme le resultat suivant de la file ; la chaine est "thenable". */
function fakeDb(results: any[]) {
  const queue = [...results];
  const db: any = {
    select: () => {
      const res = queue.shift();
      const chain: any = { then: (ok: any, ko: any) => Promise.resolve(res).then(ok, ko) };
      for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit", "groupBy"]) chain[m] = () => chain;
      return chain;
    },
  };
  return { db, queue };
}

const CURS = [
  { id: 1, code: "USD", symbol: "$" },
  { id: 2, code: "CDF", symbol: "FC" },
];
const ex = (over: any = {}) => ({
  id: 5, date: new Date("2026-10-06"), reference: "CHG-1", note: "Change", fromCurrencyId: 2, fromAmount: "1820000.00",
  toCurrencyId: 1, toAmount: "808.89", rate: "0.000444", status: "posted", fromEntryId: 101, toEntryId: 102, ...over,
});

function svc(results: any[], clearingIds = [20]) {
  const { db, queue } = fakeDb(results);
  const ledger: any = { exchangeClearingAccountIds: jest.fn().mockResolvedValue(new Set(clearingIds)) };
  return { s: new ExchangeService(db, ledger), queue };
}

describe("ExchangeService.clearingSummary (compte de passage des changes)", () => {
  it("change complet : solde valorise 0.00 dans la devise recue, montants reels (pas de taux recalcule)", async () => {
    const { s, queue } = svc([
      [{ id: 20, name: "Currency Exchange Clearing" }],
      CURS,
      [ex()],
      [{ id: 101, status: "posted" }, { id: 102, status: "posted" }],
      [
        { currencyId: 2, sourceModule: "currency_exchange", debit: "1820000.00", credit: "0" },
        { currencyId: 1, sourceModule: "currency_exchange", debit: "0", credit: "808.89" },
      ],
    ]);
    const out = await s.clearingSummary(1);
    expect(queue).toHaveLength(0);
    expect(out.label).toBe("Compte de passage des changes");
    expect(out.exchanges[0]).toMatchObject({
      fromAmount: "1820000.00", fromCurrencyCode: "CDF", toAmount: "808.89", toCurrencyCode: "USD", complete: true, valuedBalance: "0.00",
    });
    expect(out.valuedBalances).toEqual([{ currencyId: 1, currencyCode: "USD", currencySymbol: "$", balance: "0.00" }]);
    // Position brute par devise exposee a titre informatif seulement.
    expect(out.rawByCurrency.map((r: any) => r.balance).sort()).toEqual(["-808.89", "1820000.00"]);
    expect(out.unlinkedByCurrency).toEqual([]);
    expect(out.balanced).toBe(true);
  });

  it("jambe cible manquante : valorise = contre-valeur reelle en attente (to_amount exact)", async () => {
    const { s } = svc([[], CURS, [ex({ toEntryId: null })], [{ id: 101, status: "posted" }], []]);
    const out = await s.clearingSummary(1);
    expect(out.exchanges[0].complete).toBe(false);
    expect(out.valuedBalances[0].balance).toBe("808.89");
    expect(out.balanced).toBe(false);
  });

  it("change annule : contribution nulle ; ecriture hors change signalee", async () => {
    const { s } = svc([
      [],
      CURS,
      [ex({ status: "reversed" })],
      [{ id: 101, status: "reversed" }, { id: 102, status: "reversed" }],
      [{ currencyId: 2, sourceModule: null, debit: "1000.00", credit: "0" }],
    ]);
    const out = await s.clearingSummary(1);
    expect(out.exchanges[0]).toMatchObject({ complete: true, valuedBalance: "0.00" });
    expect(out.unlinkedByCurrency).toEqual([{ currencyId: 2, currencyCode: "CDF", currencySymbol: "FC", balance: "1000.00" }]);
    expect(out.balanced).toBe(false);
  });
});
