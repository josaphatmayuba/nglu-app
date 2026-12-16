import { describe, expect, it } from "vitest";
import { defaultTemplateFor, templatesForProperty } from "./contractTemplates.js";

const T = [
  { id: 1, type: "residential", isActive: true, propertyId: null },
  { id: 2, type: "residential", isActive: true, propertyId: 7 },
  { id: 3, type: "residential", isActive: false, propertyId: 8 },
  { id: 4, type: "commercial", isActive: true },
];

describe("templatesForProperty", () => {
  it("garde les généraux et ceux du bien (nombre/chaîne)", () => {
    expect(templatesForProperty(T, "7").map((x) => x.id)).toEqual([1, 2, 4]);
    expect(templatesForProperty(T, 8).map((x) => x.id)).toEqual([1, 3, 4]);
  });
  it("bien inconnu : seulement les généraux", () => {
    expect(templatesForProperty(T, "").map((x) => x.id)).toEqual([1, 4]);
    expect(templatesForProperty(null, 7)).toEqual([]);
  });
});

describe("defaultTemplateFor", () => {
  it("préfère l'actif réservé, sinon le général", () => {
    expect(defaultTemplateFor(T, "7", "residential").id).toBe(2);
    expect(defaultTemplateFor(T, 8, "residential").id).toBe(1);
    expect(defaultTemplateFor(T, 7, "commercial").id).toBe(4);
    expect(defaultTemplateFor(T, 7, "other")).toBeNull();
  });
});
