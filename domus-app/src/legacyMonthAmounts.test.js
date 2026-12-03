import { describe, expect, it } from "vitest";
import { legacyMonthAmounts } from "./duesUtils.js";

const cumDue = (i) => (i + 1) * 3000;

describe("legacyMonthAmounts", () => {
  it("mois impaye : echeance = loyer, reste = loyer", () => {
    expect(legacyMonthAmounts({ index: 2, rent: 3000, totalPaid: 6000, cumDue })).toEqual({ amount: 3000, paid: 0, rest: 3000, prorata: false });
  });
  it("paiement partiel imputé au mois", () => {
    expect(legacyMonthAmounts({ index: 1, rent: 3000, totalPaid: 4500.5, cumDue })).toMatchObject({ paid: 1500.5, rest: 1499.5 });
  });
  it("prorata", () => {
    const r = legacyMonthAmounts({ index: 0, rent: 3000, periodAmounts: [1000.25], totalPaid: 0, cumDue: () => 1000.25 });
    expect(r).toMatchObject({ amount: 1000.25, rest: 1000.25, prorata: true });
  });
});
