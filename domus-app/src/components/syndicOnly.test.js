import { describe, expect, it } from "vitest";
import { isSyndicOnly, syndicOnlyAsPayment, syndicOnlyBody } from "./syndicOnly.js";

describe("syndic seul", () => {
  it("detecte une part syndic egale au montant (centimes exacts)", () => {
    expect(isSyndicOnly({ syndicAmount: 50 }, 50)).toBe(true);
    expect(isSyndicOnly({ syndicAmount: 0.1 + 0.2 }, 0.3)).toBe(true);
    expect(isSyndicOnly({ syndicAmount: 49.99 }, 50)).toBe(false);
    expect(isSyndicOnly({ syndicAmount: 0 }, 0)).toBe(false);
    expect(isSyndicOnly(null, 50)).toBe(false);
  });
  it("corps API : devise du bail, pas de devise en dur", () => {
    expect(syndicOnlyBody({ amount: "50", paymentDate: "2026-12-03", method: "Espèces", currencyId: "2" }))
      .toEqual({ amount: 50, paymentDate: "2026-12-03", method: "Espèces", currencyId: 2 });
    expect(syndicOnlyBody({ amount: 50, paymentDate: "2026-12-03" })).toEqual({ amount: 50, paymentDate: "2026-12-03" });
  });
  it("confirmation : loyer 0, syndic = montant serveur", () => {
    expect(syndicOnlyAsPayment({ amount: "50.00" }, "Espèces")).toMatchObject({ amount: "0.00", syndic: { amount: "50.00" } });
  });
});
