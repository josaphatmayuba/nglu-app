import { applyRepricePlan, buildRepricePlan, type RepriseFund, type ReprisePayment } from "./project-account-reprise";

const USD = 1;
const CDF = 2;
const c = (n: number) => BigInt(Math.round(n * 100));
const fund = (id: number, date: string, amount: number, cur = USD, extra: Partial<RepriseFund> = {}): RepriseFund => ({ fundId: id, date, currencyId: cur, cents: c(amount), fromAccountId: 1, onProjectAccount: false, ...extra });
const pay = (id: number, date: string, amount: number, cur = USD, extra: Partial<ReprisePayment> = {}): ReprisePayment => ({ entryId: id, date, currencyId: cur, cents: c(amount), accountId: 1, reference: `BC-${id}`, fromProjectAccount: false, ...extra });

describe("reprise compte chantier : plan", () => {
  it("deplace les apports, couvre les paiements jusqu'au solde, le reste = avance Caisse (par devise)", () => {
    const plan = buildRepricePlan(
      [fund(1, "2026-11-03", 1500), fund(2, "2026-11-07", 1300)],
      [pay(10, "2026-11-04", 1000), pay(11, "2026-11-08", 2000), pay(12, "2026-11-09", 500), pay(20, "2026-11-05", 879995, CDF)],
    );
    expect(plan.actions.filter((a) => a.kind === "transfer_fund")).toHaveLength(2);
    const covers = plan.actions.filter((a) => a.kind === "cover_payment") as any[];
    // paiement 10 : solde 1500 -> 1000 couvert ; paiement 11 : solde 500+1300=1800 -> 1800 couverts sur 2000 ; paiement 12 : 0 couvert
    expect(covers.map((x) => [x.entryId, x.cents])).toEqual([[10, c(1000)], [11, c(1800)]]);
    const usd = plan.totals.find((t) => t.currencyId === USD)!;
    expect(usd.received).toBe(c(2800));
    expect(usd.coveredByAccount).toBe(c(2800));
    expect(usd.advancedByCaisse).toBe(c(700));
    expect(usd.accountBalance).toBe(BigInt(0));
    const cdf = plan.totals.find((t) => t.currencyId === CDF)!;
    expect(cdf.advancedByCaisse).toBe(c(879995));
    expect(cdf.coveredByAccount).toBe(BigInt(0));
  });

  it("apport et paiements deja passes par le compte chantier : comptes, sans nouvelle ecriture", () => {
    const plan = buildRepricePlan(
      [fund(1, "2026-12-01", 100, USD, { onProjectAccount: true, fromAccountId: null })],
      [pay(10, "2026-12-02", 40, USD, { fromProjectAccount: true }), pay(11, "2026-12-03", 100)],
    );
    expect(plan.actions).toHaveLength(1);
    expect((plan.actions[0] as any).cents).toBe(c(60));
    expect(plan.totals[0].advancedByCaisse).toBe(c(40));
  });

  it("apport sans compte d'origine : ignore avec avertissement ; a date egale les apports passent avant les paiements", () => {
    const w = buildRepricePlan([fund(1, "2026-11-01", 50, USD, { fromAccountId: null })], [pay(10, "2026-11-01", 20)]);
    expect(w.warnings).toHaveLength(1);
    expect(w.actions).toHaveLength(0);
    const same = buildRepricePlan([fund(1, "2026-11-01", 50)], [pay(10, "2026-11-01", 20)]);
    expect((same.actions[1] as any).cents).toBe(c(20));
  });

  it("apply : ecritures a cles idempotentes, dimension chantier, 2 decimales exactes", async () => {
    const post = jest.fn().mockResolvedValueOnce({ id: 1 }).mockResolvedValueOnce({ id: 0, idempotent: true });
    const plan = buildRepricePlan([fund(1, "2026-11-03", 10.05)], [pay(10, "2026-11-04", 4.01)]);
    const done = await applyRepricePlan({ db: {} as any, ledger: { post } }, 1, 4, 900, 9, plan.actions, 7);
    expect(done).toEqual({ posted: 1, idempotent: 1 });
    const first = post.mock.calls[0][0];
    expect(first.idempotencyKey).toBe("batipro-account:fund:1");
    expect(first.lines).toEqual([
      expect.objectContaining({ accountId: 900, side: "DEBIT", amount: 10.05, projectId: 9 }),
      expect.objectContaining({ accountId: 1, side: "CREDIT", amount: 10.05, projectId: 9 }),
    ]);
    expect(post.mock.calls[1][0].idempotencyKey).toBe("batipro-account:cover:10");
    expect(post.mock.calls[1][0].lines[0]).toMatchObject({ accountId: 1, side: "DEBIT", amount: 4.01 });
  });
});
