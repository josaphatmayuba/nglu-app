import { latePeriodLabel, type NoticeDueLine } from "./lease-overdue";

const due = (periodStart: string, periodEnd: string | null = null): NoticeDueLine => ({
  periodStart, periodEnd, dueDate: periodStart, amount: 1500, remaining: 1500, prorated: false,
});

describe("latePeriodLabel ({latePeriod})", () => {
  it("vide si rien en retard", () => {
    expect(latePeriodLabel([], "monthly")).toBe("");
  });

  it("une echeance au 15 : du 15 au 15", () => {
    expect(latePeriodLabel([due("2026-06-15")], "monthly")).toBe("du 15 juin au 15 juillet 2026");
  });

  it("echeances qui se suivent : fusionnees", () => {
    expect(latePeriodLabel([due("2026-06-15"), due("2026-05-15")], "monthly")).toBe("du 15 mai au 15 juillet 2026");
  });

  it("echeances non consecutives : deux periodes", () => {
    expect(latePeriodLabel([due("2026-04-15"), due("2026-06-15")], "monthly"))
      .toBe("du 15 avril au 15 mai 2026 et du 15 juin au 15 juillet 2026");
  });

  it("a cheval sur deux annees", () => {
    expect(latePeriodLabel([due("2025-12-15")], "monthly")).toBe("du 15 décembre 2025 au 15 janvier 2026");
  });

  it("bail au 1er : en mois", () => {
    expect(latePeriodLabel([due("2026-06-01")], "monthly")).toBe("de juin 2026");
    expect(latePeriodLabel([due("2026-06-01"), due("2026-07-01")], "monthly")).toBe("de juin et juillet 2026");
    expect(latePeriodLabel([due("2026-05-01"), due("2026-06-01"), due("2026-07-01")], "monthly")).toBe("de mai à juillet 2026");
  });

  it("periode avec fin connue (imputation) : fin = lendemain du dernier jour couvert", () => {
    expect(latePeriodLabel([due("2026-06-15", "2026-07-14")], "monthly")).toBe("du 15 juin au 15 juillet 2026");
  });

  it("plus de 2 periodes separees : resume", () => {
    expect(latePeriodLabel([due("2026-01-15"), due("2026-03-15"), due("2026-05-15")], "monthly"))
      .toBe("sur 3 échéances entre le 15 janvier 2026 et le 15 juin 2026");
  });
});
