import { describe, expect, it } from "vitest";
import { buildOccupancyByUnit, countByOccupancy, unitMatchesOccupancy } from "./occupancyFilter.js";

const now = new Date(2026, 11, 3);
describe("occupancyFilter", () => {
  it("classe libre / occupe / preavis", () => {
    const m = buildOccupancyByUnit([
      { unitId: 1, status: "active", startDate: "2026-01-01" },
      { unitId: 2, status: "active", startDate: "2026-01-01", endDate: "2026-12-20" },
      { unitId: 3, status: "terminated", startDate: "2026-01-01" },
      { unitId: 4, status: "active", startDate: "2026-01-01", endDate: "2026-11-01" },
      { unitId: 5, status: "active", startDate: "2027-01-01" },
    ], now);
    expect(m.get("1")).toBe("occupied");
    expect(m.get("2")).toBe("ending");
    expect(m.has("3") || m.has("4") || m.has("5")).toBe(false);
    const c = countByOccupancy(["free", "occupied", "ending"]);
    expect(c).toEqual({ all: 3, free: 1, occupied: 2, ending: 1 });
    expect(unitMatchesOccupancy("ending", "occupied")).toBe(true);
    expect(unitMatchesOccupancy("occupied", "ending")).toBe(false);
  });
});
