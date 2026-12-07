import { aggregateSpendByCategory, decimalToCents, normalizeWorkCategory, type SpendRow } from "./maintenance-work-category";

const row = (o: Partial<SpendRow>): SpendRow => ({
  paymentId: 1, propertyId: 1, propertyName: "Villa A", currencyId: 1, currencyCode: "USD", workCategory: "plomberie",
  date: "2026-11-01", ticketId: 5, ticketTitle: "Fuite", description: "Robinet", type: "materiel", amount: "10.10", sourceLabel: "Compte maintenance", ...o,
});

describe("maintenance-work-category", () => {
  it("decimalToCents exact", () => {
    expect(decimalToCents("0.10")).toBe(10);
    expect(decimalToCents("1.1")).toBe(110);
    expect(decimalToCents("43.48")).toBe(4348);
    expect(decimalToCents("-2.05")).toBe(-205);
    expect(decimalToCents("7")).toBe(700);
  });
  it("normalizeWorkCategory", () => {
    expect(normalizeWorkCategory(undefined)).toBeUndefined();
    expect(normalizeWorkCategory("")).toBeNull();
    expect(normalizeWorkCategory("plomberie")).toBe("plomberie");
    expect(normalizeWorkCategory("zzz")).toBeUndefined();
  });
  it("agrege par devise, bien, poste avec totaux exacts et Non classe en dernier", () => {
    const res = aggregateSpendByCategory([
      row({ paymentId: 1, amount: "0.10" }),
      row({ paymentId: 2, amount: "0.20" }),
      row({ paymentId: 3, workCategory: null, amount: "5.05" }),
      row({ paymentId: 4, workCategory: "climatisation", amount: "100.00" }),
      row({ paymentId: 5, propertyId: 2, propertyName: "Villa B", workCategory: "inconnu", amount: "1.01" }),
      row({ paymentId: 6, currencyId: 2, currencyCode: "CDF", amount: "1000.00" }),
    ]);
    expect(res.map((c) => c.currencyCode)).toEqual(["CDF", "USD"]);
    const usd = res[1];
    expect(usd.total).toBe("106.36");
    const a = usd.properties[0];
    expect(a.total).toBe("105.35");
    expect(a.categories.map((c) => c.key)).toEqual(["climatisation", "plomberie", "unclassified"]);
    expect(a.categories[1].total).toBe("0.30");
    expect(a.categories[2].label).toBe("Non classé");
    expect(usd.properties[1].categories[0].key).toBe("unclassified");
  });
});

import { classifyWorkCategory } from "./maintenance-category-reprise";
describe("classifyWorkCategory", () => {
  it.each([
    ["Fréon climatiseur", "climatisation"],
    ["Robinet lavabo", "plomberie"],
    ["Câble 2.5", "electricite"],
    ["Peinture mur", "peinture_mastic"],
    ["Filasse", "gyproc_plafond"],
    ["Rail gyproc", "gyproc_plafond"],
    ["Ciment-colle", "carrelage"],
    ["Ciment 50kg", "maconnerie"],
    ["Transport", "divers"],
  ])("%s -> %s", (d, k) => expect(classifyWorkCategory(d)).toBe(k));
});
