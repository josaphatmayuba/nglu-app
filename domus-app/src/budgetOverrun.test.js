import { describe, expect, it } from "vitest";
import { budgetStatus, convertCents, costOverrunWarning, formatPercent, fromCents, groupByCurrency, parseScaled, sumBudgetRows, ticketBudgetRows, toCents } from "./budgetOverrun.js";
import { parseNotes, serializeNotes } from "./costNotes.js";

describe("centimes", () => {
  it("toCents / fromCents", () => {
    expect(toCents("2165.67")).toBe(216567);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(fromCents(66567)).toBe("665.67");
    expect(fromCents(-5)).toBe("-0.05");
  });
  it("conversion entiere origine / taux", () => {
    expect(convertCents("8000", "2300")).toBe(348);
    expect(convertCents("1", "3")).toBe(33);
    expect(convertCents("2", "3")).toBe(67);
    expect(convertCents("8000", "2300.1234567891")).toBe(348);
    expect(convertCents("8000", "0")).toBeNull();
    expect(convertCents("abc", "2300")).toBeNull();
    expect(parseScaled("0,5", 2)).toBe(50n);
  });
});

describe("budget par devise", () => {
  it("rapproche par currencyId : USD et $ sont la meme devise", () => {
    const rows = ticketBudgetRows({
      estimatedCost: 1500, ticketCurrencyId: 2, ticketSymbol: "USD",
      spent: [{ currencyId: 2, symbol: "$", amount: 2165.67 }],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ estimatedCents: 150000, spentCents: 216567, diffCents: 66567, status: "over", overPercent: 44.4 });
  });
  it("devises differentes jamais sommees", () => {
    const rows = ticketBudgetRows({
      estimatedCost: 1500, ticketCurrencyId: 1, ticketSymbol: "FC",
      spent: [{ currencyId: 2, symbol: "$", amount: 100 }],
    });
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.currencyId === 1).status).toBe("ok");
    expect(rows.find((r) => r.currencyId === 2).status).toBe("none");
  });
  it("sans estime : aucun depassement", () => {
    const rows = ticketBudgetRows({ estimatedCost: 0, ticketCurrencyId: 1, ticketSymbol: "$", spent: [{ currencyId: 1, amount: 50 }] });
    expect(rows[0].status).toBe("none");
    expect(rows[0].percent).toBeNull();
  });
  it("seuils", () => {
    expect(budgetStatus(10000, 7999)).toBe("ok");
    expect(budgetStatus(10000, 8000)).toBe("warn");
    expect(budgetStatus(10000, 10000)).toBe("warn");
    expect(budgetStatus(10000, 10001)).toBe("over");
    expect(budgetStatus(0, 100)).toBe("none");
    expect(formatPercent(44.4)).toBe("44,4");
  });
  it("regroupe par currencyId et cumule", () => {
    const g = groupByCurrency([{ currencyId: 2, symbol: "USD", a: 1.1 }, { currencyId: 2, symbol: "$", a: 2.2 }, { currencyId: 3, symbol: "$", a: 1 }], ["a"]);
    expect(g).toHaveLength(2);
    expect(g.find((x) => x.currencyId === 2).a).toBe(330);
    const a = ticketBudgetRows({ estimatedCost: 100, ticketCurrencyId: 2, ticketSymbol: "USD", spent: [{ currencyId: 2, symbol: "$", amount: 30 }] });
    const b = ticketBudgetRows({ estimatedCost: 50, ticketCurrencyId: 2, ticketSymbol: "$", spent: [{ currencyId: 2, symbol: "$", amount: 40 }] });
    const sum = sumBudgetRows([a, b]);
    expect(sum).toHaveLength(1);
    expect(sum[0]).toMatchObject({ estimatedCents: 15000, spentCents: 7000, status: "ok" });
  });
  it("avertissement a la saisie", () => {
    expect(costOverrunWarning({ estimatedCents: 100000, spentCents: 90000, plannedCents: 20000 })).toEqual({ overCents: 10000, estimatedCents: 100000 });
    expect(costOverrunWarning({ estimatedCents: 100000, spentCents: 90000, plannedCents: 10000 })).toBeNull();
    expect(costOverrunWarning({ estimatedCents: 0, spentCents: 0, plannedCents: 500 })).toBeNull();
  });
});

describe("notes (non regression)", () => {
  it("parse / serialise", () => {
    const text = "a\n- [x] b\n- c";
    expect(serializeNotes(parseNotes(text))).toBe(text);
  });
});
