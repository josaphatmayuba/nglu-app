import { describe, expect, it } from "vitest";
import { checkStats, convertNotes, detectNotesMode, findDuplicateCost, parseNotes, serializeNotes, toggleNoteLine } from "./costNotes.js";

describe("costNotes", () => {
  const text = "Intro\n- [ ] acheter\n- [x] payer\n- puce";
  it("parse et serialise sans perte", () => {
    expect(serializeNotes(parseNotes(text))).toBe(text);
  });
  it("detecte le mode", () => {
    expect(detectNotesMode(text)).toBe("check");
    expect(detectNotesMode("- a\n- b")).toBe("list");
    expect(detectNotesMode("ancienne note")).toBe("text");
  });
  it("coche et compte", () => {
    const next = toggleNoteLine(text, 1);
    expect(checkStats(next)).toEqual({ done: 2, total: 2 });
    expect(toggleNoteLine(text, 0)).toBe(text);
  });
  it("convertit", () => {
    expect(convertNotes("a\nb", "check")).toBe("- [ ] a\n- [ ] b");
    expect(convertNotes("- [x] a", "list")).toBe("- a");
    expect(convertNotes("- [x] a", "check")).toBe("- [x] a");
    expect(convertNotes("- a", "text")).toBe("a");
  });
  it("detecte un doublon", () => {
    const costs = [{ plannedAmount: "50.00", description: "Réparation Fuite d'eau" }];
    expect(findDuplicateCost(costs, { plannedAmount: 50, description: "reparation fuite d eau" })).toBe(costs[0]);
    expect(findDuplicateCost(costs, { plannedAmount: 51, description: "reparation fuite d eau" })).toBeNull();
    expect(findDuplicateCost(costs, { plannedAmount: 50, description: "peinture" })).toBeNull();
  });
});
