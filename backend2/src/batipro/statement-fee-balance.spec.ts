import { buildStatement, type StatementDoc } from "./statement.util";

const doc = (id: number, paidDate: string, paidAmount: string, feePayment: boolean): StatementDoc => ({
  id, kind: "expense_doc", number: `DEP-${id}`, type: "expense", status: "paid", currencyId: 1,
  paidAmount, fxRate: null, paidAmountProjectCcy: null, paidDate, nature: "labor", description: "x",
  pendingCents: 0, feePayment,
});

describe("solde honoraires du releve", () => {
  const input = {
    projectCurrencyId: 1, currencyCodeById: new Map([[1, "USD"]]), funds: [], feesDue: 1100,
    docs: [doc(1, "2026-11-01", "200.50", true), doc(2, "2026-11-02", "999", false), doc(3, "2026-11-03", "1000", true)],
  };

  it("diminue a chaque paiement au prestataire, quelle que soit la categorie", () => {
    expect(buildStatement(input, {}).lines.map((l) => l.fee_balance)).toEqual([899.5, 899.5, -100.5]);
  });

  it("ne change pas avec un filtre de date", () => {
    expect(buildStatement(input, { from: "2026-11-03" }).lines.map((l) => l.fee_balance)).toEqual([-100.5]);
  });
});
