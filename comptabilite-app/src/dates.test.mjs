// Lancer : node --test src/dates.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { fmtDate } from "./dates.js";

test("ISO complet : jour conservé, sans heure ni décalage", () => {
  assert.equal(fmtDate("2026-11-22T00:00:00.000Z"), "22/11/2026");
  assert.equal(fmtDate("2026-11-28T20:46:23.000Z"), "28/11/2026");
  assert.equal(fmtDate("2026-11-28 20:46:23"), "28/11/2026");
  assert.equal(fmtDate("2026-11-22"), "22/11/2026");
});
test("valeurs vides ou invalides", () => {
  assert.equal(fmtDate(null), "—");
  assert.equal(fmtDate(""), "—");
  assert.equal(fmtDate("n/a"), "—");
  assert.equal(fmtDate(new Date("2026-11-22T00:00:00Z")), "22/11/2026");
});
