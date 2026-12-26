/* ============================================================================
   Assistant FarmOS (V2) — compétences locales, sans LLM ni abonnement.
   Sécurité : l'assistant ne lit les données QUE via `api.js` (session de
   l'utilisateur) → mêmes droits, même filtre d'organisation, même whitelist.
   Écritures : UNIQUEMENT sur demande, après un récapitulatif et un clic
   « Confirmer » ; mêmes endpoints/payloads que les écrans FarmOS (saisie
   rapide, Alimentation, POS). Aucune suppression, annulation ni approbation.
   Les montants ne sont jamais arrondis ni additionnés entre devises. N'utilise
   ni le calendrier vaccinal (maquette) ni l'appel IA payant du backend.
============================================================================ */

export function norm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* ---------- Tolérance aux fautes (Levenshtein) ---------- */

export function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
// ≥5 lettres : 1 faute ; ≥8 lettres : 2 fautes.
const tol = (n) => (n >= 8 ? 2 : n >= 5 ? 1 : 0);

/** Mot-clé présent (début de mot) ou, pour un mot seul ≥5 lettres, à 1-2 fautes près. `t` = norm() entouré d'espaces. */
export function hasKw(t, kw) {
  if (t.includes(` ${kw}`)) return true;
  if (kw.includes(" ") || kw.length < 5) return false;
  return t.trim().split(" ").some((w) => w.length >= 5 && Math.abs(w.length - kw.length) <= 2 && lev(w, kw) <= tol(w.length));
}
const hasAny = (t, kws) => kws.some((k) => hasKw(t, k));

/** `key` (norm) présent dans `t` (norm) ; `fuzzy` tolère les fautes sur les mots alphabétiques ≥5 lettres (les chiffres et mots courts restent exacts). */
function windowAt(t, key, fuzzy) {
  const kw = key.split(" ");
  const tk = t.trim().split(" ");
  for (let i = 0; i + kw.length <= tk.length; i++) {
    let ok = true;
    for (let j = 0; j < kw.length; j++) {
      const a = tk[i + j];
      const b = kw[j];
      if (a === b) continue;
      if (fuzzy && b.length >= 5 && /^[a-z]+$/.test(b) && Math.abs(a.length - b.length) <= 2 && lev(a, b) <= tol(b.length)) continue;
      ok = false;
      break;
    }
    if (ok) return i;
  }
  return -1;
}
/** Retire de `t` la première occurrence (tolérante) de chaque clé. */
function removeKeys(t, keys) {
  let tk = ` ${t} `;
  for (const k of keys) {
    if (!k) continue;
    const i = windowAt(tk, k, true);
    if (i >= 0) {
      const arr = tk.trim().split(" ");
      arr.splice(i, k.split(" ").length);
      tk = ` ${arr.join(" ")} `;
    }
  }
  return tk.trim();
}
/** Éléments de `list` dont un des noms est cité dans `q` : exact d'abord, puis tolérant aux fautes. */
function matchByNames(list, namesOf, q, minLen = 2) {
  const t = ` ${norm(q)} `;
  const keysOf = (x) => namesOf(x).map(norm).filter((k) => k.length >= minLen);
  const run = (fuzzy) => (list || []).filter((x) => keysOf(x).some((k) => windowAt(t, k, fuzzy) >= 0));
  const exact = run(false);
  return exact.length ? exact : run(true);
}

const SPECIES_FR = { cow: "Bovins", pig: "Porcs", goat: "Chèvres", sheep: "Moutons", rabbit: "Lapins", chicken: "Poules", duck: "Canards", turkey: "Dindons", fish: "Poissons" };
export const speciesLabel = (s) => SPECIES_FR[s] || s || "Autre";
const SPECIES_KW = {
  pig: ["porc", "truie", "porcelet", "verrat", "cochon"], cow: ["vache", "bovin", "boeuf", "veau", "taureau", "genisse"],
  goat: ["chevre", "caprin", "bouc", "chevreau"], sheep: ["mouton", "ovin", "brebis", "agneau", "belier"], rabbit: ["lapin", "lapine", "lapereau"],
  chicken: ["poule", "poulet", "volaille", "coq", "poussin"], duck: ["canard", "cane"], turkey: ["dinde", "dindon"], fish: ["poisson", "tilapia", "silure"],
};
export function parseSpecies(q) {
  const t = ` ${norm(q)} `;
  const hit = Object.entries(SPECIES_KW).find(([, kws]) => kws.some((k) => t.includes(` ${k}`)));
  return hit ? hit[0] : null;
}

const STATUS_FR = { sick: "malade", quarantine: "quarantaine", quarantaine: "quarantaine", treatment: "en traitement", alert: "alerte", withdrawal: "délai de retrait" };
const LOCKED = new Set(["available_sale", "for_sale", "a_vendre", "sold", "vendu", "deceased", "dead", "decede", "décédé", "mort"]);
const FOR_SALE = new Set(["available_sale", "for_sale", "a_vendre"]);
const DECEASED_OR_SOLD = new Set(["sold", "vendu", "deceased", "dead", "decede", "décédé", "mort"]);

const status = (a) => String(a?.status || "healthy").trim().toLowerCase();
export const isLocked = (a) => LOCKED.has(status(a));
export const isForSale = (a) => FOR_SALE.has(status(a));
export const isLive = (a) => !DECEASED_OR_SOLD.has(status(a)) && a?.isActive !== 0 && a?.isActive !== false;
export const qty = (a) => { const n = Number(a?.count); return Number.isFinite(n) && n > 0 ? n : 1; };

export function animalLabel(a) {
  return a?.name || a?.externalId || a?.external_id || a?.lot || (a?.id != null ? `#${a.id}` : "Animal");
}
const animalKeys = (a) => [a?.name, a?.externalId, a?.external_id, a?.lot].map(norm).filter((k) => k.length >= 2);

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const day = (v) => String(v || "").slice(0, 10);
export function fmtDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}
function todayIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return todayIso(new Date(y, m - 1, d + n));
}

/** Montant exact (jamais arrondi), devise venant des données. */
export function moneyExact(n, sym) {
  const v = Number(n) || 0;
  const [i, d = ""] = String(Math.abs(v).toFixed(10)).replace(/0+$/, "").split(".");
  const dec = (d + "00").slice(0, Math.max(2, d.length));
  return `${v < 0 ? "-" : ""}${i.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${dec} ${sym}`.trim();
}

export function currencySymbolOf(currencies, id) {
  if (id == null) return null;
  const list = Array.isArray(currencies?.getAllCurrency) ? currencies.getAllCurrency : Array.isArray(currencies) ? currencies : [];
  const c = list.find((x) => Number(x?.currencyId ?? x?.currency_id ?? x?.id) === Number(id));
  if (!c) return null;
  return String(c.currencyCode || c.currency_code || "").trim().toUpperCase() || String(c.currencySymbol || c.currency_symbol || "").trim() || null;
}
function currencyList(currencies) {
  return Array.isArray(currencies?.getAllCurrency) ? currencies.getAllCurrency : Array.isArray(currencies) ? currencies : [];
}
/** Devise citée dans la question (« en USD », « en dollars », « en francs »), sinon null. */
export function parseCurrency(q, currencies) {
  const t = ` ${norm(q)} `;
  const codes = currencyList(currencies).map((c) => String(c.currencyCode || c.currency_code || "").trim().toUpperCase()).filter(Boolean);
  const direct = codes.find((c) => t.includes(` ${c.toLowerCase()} `));
  if (direct) return direct;
  const alias = [["dollar", "USD"], ["usd", "USD"], ["franc", "CDF"], ["cdf", "CDF"], ["euro", "EUR"]];
  const hit = alias.find(([k, c]) => t.includes(` ${k}`) && codes.includes(c));
  return hit ? hit[1] : null;
}

/* ---------- Périodes ---------- */

const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
function monthRange(y, m0) { return { from: todayIso(new Date(y, m0, 1)), to: todayIso(new Date(y, m0 + 1, 0)) }; }
function validDmy(d, m, y) { const dt = new Date(y, m - 1, d); return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d; }

/** { from, to, label } d'après la question (« ce mois », « en novembre », « depuis le 01/12 »…), sinon null. */
export function parsePeriod(q, today) {
  const raw = String(q || "").toLowerCase();
  const t = ` ${norm(q)} `;
  const [y, m, d] = today.split("-").map(Number);
  const R = (from, to, label) => ({ from, to, label });
  let mm = /(?:depuis|a partir)\s+(?:le\s+)?(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?/.exec(raw);
  if (mm) {
    let yy = mm[3] ? Number(mm[3]) : y; if (yy < 100) yy += 2000;
    if (validDmy(Number(mm[1]), Number(mm[2]), yy)) { const from = todayIso(new Date(yy, Number(mm[2]) - 1, Number(mm[1]))); return R(from, today, `depuis le ${fmtDay(from)}`); }
  }
  mm = /\bdu\s+(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\s+au\s+(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?/.exec(raw);
  if (mm) {
    let y1 = mm[3] ? Number(mm[3]) : y; if (y1 < 100) y1 += 2000;
    let y2 = mm[6] ? Number(mm[6]) : y; if (y2 < 100) y2 += 2000;
    if (validDmy(Number(mm[1]), Number(mm[2]), y1) && validDmy(Number(mm[4]), Number(mm[5]), y2)) {
      const from = todayIso(new Date(y1, Number(mm[2]) - 1, Number(mm[1])));
      const to = todayIso(new Date(y2, Number(mm[5]) - 1, Number(mm[4])));
      if (from <= to) return R(from, to, `du ${fmtDay(from)} au ${fmtDay(to)}`);
    }
  }
  if (/ avant hier /.test(t)) { const x = addDays(today, -2); return R(x, x, "avant-hier"); }
  if (/ hier /.test(t)) { const x = addDays(today, -1); return R(x, x, "hier"); }
  if (/ aujourd ?hui | ce jour /.test(t)) return R(today, today, "aujourd'hui");
  const nd = /(\d{1,3}) (?:derniers? |prochains? )?jours?/.exec(t);
  if (nd && / (derniers?|dernieres?|depuis|sur|dans les) /.test(t) && Number(nd[1]) > 0) return R(addDays(today, -Number(nd[1])), today, `${nd[1]} derniers jours`);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7; // lundi = 0
  if (/ (semaine derniere|semaine passee|semaine precedente) /.test(t)) { const to = addDays(today, -dow - 1); return R(addDays(to, -6), to, "la semaine dernière"); }
  if (/ (cette semaine|semaine en cours) /.test(t)) return R(addDays(today, -dow), today, "cette semaine");
  if (/ (mois dernier|mois precedent|mois passe|dernier mois) /.test(t)) { const r = monthRange(m === 1 ? y - 1 : y, (m + 10) % 12); return R(r.from, r.to, "le mois dernier"); }
  if (/ (ce mois|ce mois ci|mois en cours|du mois) /.test(t)) { const r = monthRange(y, m - 1); return R(r.from, today, "ce mois"); }
  if (/ (annee derniere|annee passee) /.test(t)) return R(`${y - 1}-01-01`, `${y - 1}-12-31`, `l'année ${y - 1}`);
  if (/ (cette annee|annee en cours) /.test(t)) return R(`${y}-01-01`, today, "cette année");
  const mi = MONTHS.findIndex((nm) => new RegExp(` (?:en |de |pour |mois de |du mois de )?${nm}(?: |$)`).test(t));
  if (mi >= 0) {
    const ym = /(20\d{2})/.exec(t);
    const yy = ym ? Number(ym[1]) : mi + 1 > m ? y - 1 : y;
    const r = monthRange(yy, mi);
    return R(r.from, r.to, `${MONTHS_FR[mi]} ${yy}`);
  }
  return null;
}
const inPeriod = (date, p) => { const x = day(date); return x >= p.from && x <= p.to; };

/* ---------- Lectures (fonctions pures, testées) ---------- */

export function answerHerd(animals, buildings, opts = {}) {
  let live = (animals || []).filter(isLive);
  const bName = new Map((buildings || []).map((b) => [Number(b.id), b.name]));
  if (opts.species) live = live.filter((a) => a.species === opts.species);
  if (opts.building) live = live.filter((a) => Number(a.buildingId) === Number(opts.building.id));
  const scope = [opts.species ? speciesLabel(opts.species) : null, opts.building ? opts.building.name : null].filter(Boolean).join(" · ");
  if (!live.length) return scope ? `Aucun animal enregistré pour : ${scope}.` : "Aucun animal enregistré dans le cheptel.";
  const bySpecies = new Map();
  for (const a of live) bySpecies.set(a.species || "", (bySpecies.get(a.species || "") || 0) + qty(a));
  const total = [...bySpecies.values()].reduce((s, n) => s + n, 0);
  const byBuilding = new Map();
  for (const a of live) {
    const k = (a.buildingId != null && bName.get(Number(a.buildingId))) || a.barn || "Sans bâtiment";
    byBuilding.set(k, (byBuilding.get(k) || 0) + qty(a));
  }
  const sp = [...bySpecies.entries()].sort((a, b) => b[1] - a[1]).map(([s, n]) => `• ${speciesLabel(s)} : ${n}`);
  const bd = [...byBuilding.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `• ${k} : ${n}`);
  return `Cheptel${scope ? ` (${scope})` : " actuel"} : ${plural(total, "tête", "têtes")}\n\nPar espèce :\n${sp.join("\n")}\n\nPar bâtiment :\n${bd.join("\n")}`;
}

export function sickAnimals(animals) {
  return (animals || []).filter((a) => isLive(a) && !["healthy", "sain"].includes(status(a)) && !isLocked(a));
}
export function withdrawalAnimals(animals, today) {
  return (animals || []).filter((a) => isLive(a) && a.withdrawalUntil && day(a.withdrawalUntil) >= today);
}
export function runningTreatments(treatments) {
  return (treatments || []).filter((t) => String(t?.status || "running") === "running" && t.isActive !== 0 && t.isActive !== false);
}

export function answerSick(animals, treatments, today) {
  const sick = sickAnimals(animals);
  const wd = withdrawalAnimals(animals, today);
  const run = runningTreatments(treatments);
  if (!sick.length && !wd.length && !run.length) return "Aucun animal malade, en traitement ou en délai de retrait pour le moment.";
  const out = [];
  if (sick.length) {
    out.push(`Animaux à surveiller (${sick.length}) :`, ...sick.slice(0, 15).map((a, i) => `${i + 1}. ${animalLabel(a)} (${speciesLabel(a.species)}${qty(a) > 1 ? `, ${qty(a)} têtes` : ""}) — ${STATUS_FR[status(a)] || status(a)}`));
    if (sick.length > 15) out.push(`… et ${sick.length - 15} autre(s).`);
  }
  if (run.length) {
    out.push("", `Traitements en cours (${run.length}) :`, ...run.slice(0, 12).map((t) => `• ${t.animalName || t.animalExternalId || "Animal"} — ${t.medicineName || "traitement"}${t.endDate ? `, fin le ${fmtDay(t.endDate)}` : ""}`));
  }
  if (wd.length) {
    out.push("", `Délai de retrait actif (${wd.length}) — ne pas vendre viande/lait/œufs avant la date :`, ...wd.slice(0, 12).map((a) => `• ${animalLabel(a)} — jusqu'au ${fmtDay(a.withdrawalUntil)}${a.withdrawalKind ? ` (${a.withdrawalKind})` : ""}`));
  }
  return out.join("\n");
}

const DONE_OUTCOMES = new Set(["success", "failed", "failure", "aborted", "cancelled"]);
export function upcomingBirths(events, animals, today, days = 30) {
  const byId = new Map((animals || []).map((a) => [Number(a.id), a]));
  const limit = addDays(today, days);
  const from = addDays(today, -7);
  return (events || [])
    .filter((e) => e.isActive !== 0 && e.isActive !== false && e.expectedDueDate && String(e.eventType || "") !== "birthing" && !DONE_OUTCOMES.has(String(e.outcome || "").toLowerCase()))
    .filter((e) => { const d = day(e.expectedDueDate); return d >= from && d <= limit; })
    .filter((e) => { const a = byId.get(Number(e.animalId)); return !a || isLive(a); })
    .map((e) => ({ e, a: byId.get(Number(e.animalId)) }))
    .sort((x, y) => day(x.e.expectedDueDate).localeCompare(day(y.e.expectedDueDate)));
}

export function answerBirths(events, animals, today, days = 30) {
  const list = upcomingBirths(events, animals, today, days);
  if (!list.length) return `Aucune mise bas prévue dans les ${days} prochains jours (dates attendues saisies dans la reproduction).`;
  const lines = list.slice(0, 15).map(({ e, a }, i) => {
    const d = day(e.expectedDueDate);
    const tag = d < today ? "date dépassée" : d === today ? "aujourd'hui" : `dans ${plural(Math.round((new Date(d) - new Date(today)) / 86_400_000), "jour", "jours")}`;
    return `${i + 1}. ${a ? animalLabel(a) : "Animal"} — prévue le ${fmtDay(d)} (${tag})`;
  });
  return `${plural(list.length, "mise bas prévue", "mises bas prévues")} (${days} jours) :\n\n${lines.join("\n")}`;
}

export function lowStock(medicines) {
  return (medicines || []).filter((m) => m.isActive !== 0 && m.isActive !== false && m.minQuantity != null && Number(m.quantity || 0) < Number(m.minQuantity));
}
export function expiringStock(medicines, today, days = 60) {
  const limit = addDays(today, days);
  return (medicines || []).filter((m) => m.isActive !== 0 && m.isActive !== false && m.expiryDate && day(m.expiryDate) <= limit && Number(m.quantity || 0) > 0);
}

export function answerStock(medicines, today) {
  const low = lowStock(medicines);
  const exp = expiringStock(medicines, today);
  if (!low.length && !exp.length) return "Aucun stock sous le seuil minimum ni produit proche de la péremption.";
  const out = [];
  if (low.length) out.push(`Stock sous le minimum (${low.length}) :`, ...low.slice(0, 15).map((m) => `• ${m.name} : ${Number(m.quantity || 0)} ${m.unit || ""} (minimum ${Number(m.minQuantity)})`.replace(/\s+\(/, " (")));
  if (exp.length) out.push("", `Péremption sous 60 jours ou dépassée (${exp.length}) :`, ...exp.slice(0, 15).map((m) => `• ${m.name} — ${day(m.expiryDate) < today ? "périmé depuis le" : "expire le"} ${fmtDay(m.expiryDate)}`));
  return out.join("\n");
}

/** Stock d'aliments (api.feedStock : name, quantity, unit, status, coverageDays, daysToExpiry). */
export function answerFeedStock(rows, q = "") {
  const list = (rows || []).filter((r) => r.isActive !== 0 && r.isActive !== false);
  if (!list.length) return "Aucun aliment en stock enregistré.";
  const named = matchByNames(list, (r) => [r.name], q, 3);
  const pool = named.length ? named : list;
  const fmtRow = (r) => `• ${r.name} : ${Number(r.quantity || 0)} ${r.unit || "kg"}${r.coverageDays != null ? ` — environ ${plural(r.coverageDays, "jour", "jours")} de réserve` : ""}${r.status && r.status !== "ok" ? ` [${r.status === "expired" ? "périmé" : r.status === "critical" ? "critique" : "bas"}]` : ""}`;
  const alerts = pool.filter((r) => r.status && r.status !== "ok");
  const out = [named.length ? `Stock d'aliment demandé :` : `Stock d'aliments (${list.length} référence${list.length > 1 ? "s" : ""}) :`, ...pool.slice(0, 15).map(fmtRow)];
  if (!named.length) out.push("", alerts.length ? `À surveiller : ${alerts.length} aliment(s) bas, critique(s) ou périmé(s).` : "Aucun aliment bas ou périmé.");
  return out.join("\n");
}

/** Ventes sur une période (par défaut les N derniers jours), regroupées par devise (jamais additionnées entre devises). */
export function answerSales(sales, currencies, today, days = 30, opts = {}) {
  const period = opts.period || { from: addDays(today, -days), to: today, label: `${days} derniers jours` };
  let list = (sales || []).filter((s) => s.isActive !== 0 && s.isActive !== false && inPeriod(s.saleDate, period))
    .sort((a, b) => day(b.saleDate).localeCompare(day(a.saleDate)));
  if (opts.currency) list = list.filter((s) => currencySymbolOf(currencies, s.currencyId) === opts.currency);
  const where = opts.period ? opts.period.label : `${days} jours`;
  if (!list.length) return opts.period ? `Aucune vente enregistrée ${opts.currency ? `en ${opts.currency} ` : ""}(${where}).` : `Aucune vente enregistrée sur les ${days} derniers jours.`;
  const totals = new Map();
  for (const s of list) {
    const sym = currencySymbolOf(currencies, s.currencyId) || "devise non précisée";
    totals.set(sym, (totals.get(sym) || 0) + (Number(s.totalAmount) || 0));
  }
  const tot = [...totals.entries()].map(([sym, n]) => `• ${sym === "devise non précisée" ? `${moneyExact(n, "").trim()} (devise non précisée)` : moneyExact(n, sym)}`);
  const lines = list.slice(0, 10).map((s) => {
    const sym = currencySymbolOf(currencies, s.currencyId);
    return `• ${fmtDay(s.saleDate)} — ${s.buyer || "Client"} : ${sym ? moneyExact(Number(s.totalAmount) || 0, sym) : `${Number(s.totalAmount) || 0} (devise non précisée)`}`;
  });
  return `${plural(list.length, "vente", "ventes")} (${where}) :\n\nTotaux par devise :\n${tot.join("\n")}\n\nDernières ventes :\n${lines.join("\n")}${list.length > 10 ? `\n… et ${list.length - 10} autre(s).` : ""}`;
}

function totalsByCurrency(rows, currencies, amountOf, currencyOf) {
  const m = new Map();
  for (const r of rows) {
    const sym = currencySymbolOf(currencies, currencyOf(r)) || "devise non précisée";
    m.set(sym, (m.get(sym) || 0) + (Number(amountOf(r)) || 0));
  }
  return m;
}
const fmtTotal = (sym, n) => (sym === "devise non précisée" ? `${moneyExact(n, "").trim()} (devise non précisée)` : moneyExact(n, sym));
const activeRows = (l) => (l || []).filter((s) => s.isActive !== 0 && s.isActive !== false);

/** Ventes : mois en cours vs mois précédent, devise par devise. */
export function answerSalesCompare(sales, currencies, today) {
  const [y, m] = today.split("-").map(Number);
  const cur = { ...monthRange(y, m - 1), to: today };
  const prev = monthRange(m === 1 ? y - 1 : y, (m + 10) % 12);
  const a = activeRows(sales).filter((s) => inPeriod(s.saleDate, cur));
  const b = activeRows(sales).filter((s) => inPeriod(s.saleDate, prev));
  if (!a.length && !b.length) return "Aucune vente ce mois-ci ni le mois dernier.";
  const ta = totalsByCurrency(a, currencies, (s) => s.totalAmount, (s) => s.currencyId);
  const tb = totalsByCurrency(b, currencies, (s) => s.totalAmount, (s) => s.currencyId);
  const syms = [...new Set([...ta.keys(), ...tb.keys()])];
  const lines = syms.map((sym) => {
    const x = ta.get(sym) || 0;
    const z = tb.get(sym) || 0;
    const diff = x - z;
    const trend = diff > 0 ? "en hausse" : diff < 0 ? "en baisse" : "stable";
    return `• ${sym} — ce mois : ${fmtTotal(sym, x)} | mois dernier : ${fmtTotal(sym, z)} | écart : ${fmtTotal(sym, diff)} (${trend})`;
  });
  return `Ventes, ce mois (${plural(a.length, "vente", "ventes")}) comparé au mois dernier (${plural(b.length, "vente", "ventes")}), devise par devise :\n\n${lines.join("\n")}`;
}

/** Meilleurs clients, par devise. */
export function answerTopBuyers(sales, currencies, today, period) {
  const p = period || { from: addDays(today, -365), to: today, label: "12 derniers mois" };
  const list = activeRows(sales).filter((s) => inPeriod(s.saleDate, p) && s.buyer);
  if (!list.length) return `Aucune vente avec un client renseigné (${p.label}).`;
  const bySym = new Map();
  for (const s of list) {
    const sym = currencySymbolOf(currencies, s.currencyId) || "devise non précisée";
    const m = bySym.get(sym) || new Map();
    m.set(s.buyer, (m.get(s.buyer) || 0) + (Number(s.totalAmount) || 0));
    bySym.set(sym, m);
  }
  const out = [`Meilleurs clients (${p.label}), par devise :`];
  for (const [sym, m] of bySym) {
    out.push("", `En ${sym} :`, ...[...m.entries()].sort((x, z) => z[1] - x[1]).slice(0, 5).map(([b, n], i) => `${i + 1}. ${b} — ${fmtTotal(sym, n)}`));
  }
  return out.join("\n");
}

export function answerExpenses(expenses, currencies, today, days = 30, opts = {}) {
  const period = opts.period || { from: addDays(today, -days), to: today, label: `${days} derniers jours` };
  let list = activeRows(expenses).filter((e) => inPeriod(e.expenseDate || e.expense_date, period));
  if (opts.currency) list = list.filter((e) => currencySymbolOf(currencies, e.currencyId ?? e.currency_id) === opts.currency);
  if (!list.length) return `Aucune dépense enregistrée (${period.label}).`;
  const tot = totalsByCurrency(list, currencies, (e) => e.amount, (e) => e.currencyId ?? e.currency_id);
  const out = [`${plural(list.length, "dépense", "dépenses")} (${period.label}) :`, "", "Totaux par devise :", ...[...tot.entries()].map(([s, n]) => `• ${fmtTotal(s, n)}`)];
  const cat = new Map();
  for (const e of list) {
    const sym = currencySymbolOf(currencies, e.currencyId ?? e.currency_id) || "devise non précisée";
    const k = `${e.category || "autre"}|${sym}`;
    cat.set(k, (cat.get(k) || 0) + (Number(e.amount) || 0));
  }
  out.push("", "Plus grosses catégories :", ...[...cat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => { const [c, s] = k.split("|"); return `• ${c} : ${fmtTotal(s, n)}`; }));
  return out.join("\n");
}

export function answerProduction(logs, today, days = 30, opts = {}) {
  const period = opts.period || { from: addDays(today, -days), to: today, label: `${days} derniers jours` };
  let list = activeRows(logs).filter((l) => inPeriod(l.logDate || l.log_date, period));
  if (opts.species) list = list.filter((l) => l.species === opts.species);
  if (!list.length) return `Aucune production enregistrée (${period.label}).`;
  const m = new Map();
  for (const l of list) {
    const k = `${l.productType || l.product_type || "produit"}|${l.unit || ""}`;
    m.set(k, (m.get(k) || 0) + (Number(l.quantity) || 0));
  }
  const LBL = { milk: "Lait", eggs: "Œufs", wool: "Laine", honey: "Miel", meat: "Viande" };
  return `Production (${period.label}) :\n\n${[...m.entries()].map(([k, n]) => { const [p, u] = k.split("|"); return `• ${LBL[p] || p} : ${n} ${u}`.trim(); }).join("\n")}`;
}

export function answerMortality(events, today, days = 30, opts = {}) {
  const period = opts.period || { from: addDays(today, -days), to: today, label: `${days} derniers jours` };
  let list = activeRows(events).filter((e) => inPeriod(e.eventDate, period)).sort((a, b) => day(b.eventDate).localeCompare(day(a.eventDate)));
  if (opts.species) list = list.filter((e) => e.species === opts.species);
  if (!list.length) return opts.period || opts.species ? `Aucune mortalité enregistrée (${period.label}${opts.species ? `, ${speciesLabel(opts.species)}` : ""}).` : `Aucune mortalité enregistrée sur les ${days} derniers jours.`;
  const n = list.reduce((s, e) => s + (Number(e.count) || 1), 0);
  const lines = list.slice(0, 10).map((e) => `• ${fmtDay(e.eventDate)} — ${speciesLabel(e.species)} ×${Number(e.count) || 1}${e.cause ? ` : ${e.cause}` : ""}`);
  return `${plural(n, "mort", "morts")} (${period.label}) :\n\n${lines.join("\n")}`;
}

export function answerSummary(animals, treatments, events, medicines, today) {
  const live = (animals || []).filter(isLive);
  return [
    "Résumé de l'élevage :",
    "",
    `• Cheptel : ${live.reduce((s, a) => s + qty(a), 0)} têtes (${new Set(live.map((a) => a.species)).size} espèce(s))`,
    `• Animaux à surveiller : ${sickAnimals(animals).length}`,
    `• Traitements en cours : ${runningTreatments(treatments).length}`,
    `• Délais de retrait actifs : ${withdrawalAnimals(animals, today).length}`,
    `• Mises bas prévues (30 j) : ${upcomingBirths(events, animals, today).length}`,
    `• Produits sous le stock minimum : ${lowStock(medicines).length}`,
  ].join("\n");
}

/** Alertes du jour : ce qui demande une action. */
export function answerAlerts(animals, treatments, events, medicines, feed, today) {
  const out = [];
  const overdue = upcomingBirths(events, animals, today).filter(({ e }) => day(e.expectedDueDate) < today);
  if (overdue.length) out.push(`Mises bas dépassées (${overdue.length}) :`, ...overdue.slice(0, 8).map(({ e, a }) => `• ${a ? animalLabel(a) : "Animal"} — prévue le ${fmtDay(e.expectedDueDate)}`));
  const wdEnd = withdrawalAnimals(animals, today).filter((a) => day(a.withdrawalUntil) <= addDays(today, 7));
  if (wdEnd.length) out.push("", `Délais de retrait qui se terminent sous 7 jours (${wdEnd.length}) :`, ...wdEnd.slice(0, 8).map((a) => `• ${animalLabel(a)} — le ${fmtDay(a.withdrawalUntil)}`));
  const exp = expiringStock(medicines, today, 0);
  if (exp.length) out.push("", `Produits périmés avec du stock (${exp.length}) :`, ...exp.slice(0, 8).map((m) => `• ${m.name} — depuis le ${fmtDay(m.expiryDate)}`));
  const low = lowStock(medicines);
  if (low.length) out.push("", `Produits sous le minimum (${low.length}) :`, ...low.slice(0, 8).map((m) => `• ${m.name} : ${Number(m.quantity || 0)} ${m.unit || ""}`.trim()));
  const fl = (feed || []).filter((r) => r.status && r.status !== "ok");
  if (fl.length) out.push("", `Aliments bas, critiques ou périmés (${fl.length}) :`, ...fl.slice(0, 8).map((r) => `• ${r.name} — ${r.status === "expired" ? "périmé" : r.status === "critical" ? "critique" : "bas"}`));
  const sick = sickAnimals(animals).length;
  if (sick) out.push("", `Animaux à surveiller : ${sick}.`);
  return out.length ? `Alertes du moment :\n\n${out.join("\n").trim()}` : "Aucune alerte pour le moment : rien d'urgent côté santé, reproduction ou stocks.";
}

/** Ce qui est prévu dans les 7 prochains jours. */
export function answerWeek(animals, treatments, events, medicines, vaccinations, today) {
  const end = addDays(today, 7);
  const inWeek = (d) => day(d) >= today && day(d) <= end;
  const out = [];
  const births = upcomingBirths(events, animals, today, 7).filter(({ e }) => day(e.expectedDueDate) >= today);
  if (births.length) out.push("Mises bas :", ...births.map(({ e, a }) => `• ${a ? animalLabel(a) : "Animal"} — ${fmtDay(e.expectedDueDate)}`));
  const tEnd = runningTreatments(treatments).filter((t) => t.endDate && inWeek(t.endDate));
  if (tEnd.length) out.push("", "Fins de traitement :", ...tEnd.slice(0, 10).map((t) => `• ${t.animalName || t.animalExternalId || "Animal"} — ${t.medicineName || "traitement"} le ${fmtDay(t.endDate)}`));
  const wd = withdrawalAnimals(animals, today).filter((a) => inWeek(a.withdrawalUntil));
  if (wd.length) out.push("", "Fins de délai de retrait (vente possible après) :", ...wd.slice(0, 10).map((a) => `• ${animalLabel(a)} — ${fmtDay(a.withdrawalUntil)}`));
  const exp = (medicines || []).filter((m) => m.isActive !== 0 && m.expiryDate && inWeek(m.expiryDate) && Number(m.quantity || 0) > 0);
  if (exp.length) out.push("", "Péremptions :", ...exp.slice(0, 10).map((m) => `• ${m.name} — ${fmtDay(m.expiryDate)}`));
  const DONE = new Set(["done", "completed", "administered", "fait", "realise", "réalisé"]);
  const vac = (vaccinations || []).filter((v) => v.isActive !== 0 && v.isActive !== false && v.dueDate && inWeek(v.dueDate) && !DONE.has(String(v.status || "").toLowerCase()));
  if (vac.length) out.push("", "Vaccinations à faire :", ...vac.slice(0, 10).map((v) => `• ${v.vaccine || "Vaccin"}${v.target ? ` (${v.target})` : ""} — ${fmtDay(v.dueDate)}`));
  return out.length ? `Prévu du ${fmtDay(today)} au ${fmtDay(end)} :\n\n${out.join("\n").trim()}` : `Rien de prévu du ${fmtDay(today)} au ${fmtDay(end)} (mises bas, fins de traitement ou de retrait, péremptions, vaccinations).`;
}

/** Historique d'un animal. */
export function answerHistory(a, { weighings = [], treatments = [], events = [] } = {}) {
  const id = Number(a.id);
  const w = (weighings || []).filter((x) => x.isActive !== 0 && x.isActive !== false && Number(x.animalId ?? x.animal_id) === id)
    .sort((x, y) => day(y.weighDate || y.weigh_date).localeCompare(day(x.weighDate || x.weigh_date)));
  const t = (treatments || []).filter((x) => Number(x.animalId ?? x.animal_id) === id).sort((x, y) => day(y.startDate).localeCompare(day(x.startDate)));
  const ev = (events || []).filter((x) => x.isActive !== 0 && Number(x.animalId ?? x.animal_id) === id).sort((x, y) => day(y.eventDate).localeCompare(day(x.eventDate)));
  const out = [`${animalLabel(a)} (${speciesLabel(a.species)}${qty(a) > 1 ? `, ${qty(a)} têtes` : ""}) — statut : ${STATUS_FR[status(a)] || status(a)}${a.withdrawalUntil ? `, retrait jusqu'au ${fmtDay(a.withdrawalUntil)}` : ""}`];
  if (w.length) {
    out.push("", "Dernières pesées :", ...w.slice(0, 5).map((x) => `• ${fmtDay(x.weighDate || x.weigh_date)} — ${x.weight} ${x.weightUnit || x.weight_unit || "kg"}`));
    if (w.length >= 2) {
      const d = Number(w[0].weight) - Number(w[1].weight);
      out.push(`Écart avec la pesée précédente : ${d > 0 ? "+" : ""}${d} ${w[0].weightUnit || w[0].weight_unit || "kg"}`);
    }
  }
  if (t.length) out.push("", "Traitements :", ...t.slice(0, 5).map((x) => `• ${fmtDay(x.startDate)} — ${x.medicineName || "traitement"}${x.diseaseName ? ` (${x.diseaseName})` : ""}${x.endDate ? ` → ${fmtDay(x.endDate)}` : ""} [${x.status || "—"}]`));
  if (ev.length) out.push("", "Reproduction :", ...ev.slice(0, 5).map((x) => `• ${fmtDay(x.eventDate)} — ${x.eventType}${x.expectedDueDate ? `, mise bas prévue le ${fmtDay(x.expectedDueDate)}` : ""}${x.offspringCount != null ? `, ${x.offspringCount} petit(s)` : ""}`));
  if (!w.length && !t.length && !ev.length) out.push("", "Aucune pesée, traitement ou événement de reproduction enregistré.");
  return out.join("\n");
}

/* ---------- Saisie : nombre, animal, cause, maladie, médicament ---------- */

/** Nombre décimal écrit dans la question, sans arrondi (« 85,5 », « 120 »). */
export function parseNumber(q) {
  const m = /(?:^|[^\d])(\d+(?:[.,]\d+)?)/.exec(String(q || ""));
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Animaux/lots cités par nom, identifiant, lot ou n° de boucle (animaux vivants) ; tolère les fautes de frappe. */
export function matchAnimals(animals, q) {
  const t = ` ${norm(q)} `;
  const live = (animals || []).filter((a) => !(a?.isActive === 0 || a?.isActive === false));
  const keysFor = (a) => {
    const keys = animalKeys(a);
    if (a.tagNumber != null) keys.push(`boucle ${a.tagNumber}`, `tag ${a.tagNumber}`, `n ${a.tagNumber}`);
    return keys;
  };
  const run = (fuzzy) => live.filter((a) => keysFor(a).some((k) => windowAt(t, k, fuzzy) >= 0));
  let hits = run(false);
  if (!hits.length) hits = run(true);
  const uniq = [...new Map(hits.map((a) => [a.id, a])).values()];
  if (uniq.length <= 1) return uniq;
  // l'identifiant le plus long (plus précis) l'emporte s'il est seul à ce niveau
  const score = (a) => Math.max(...keysFor(a).filter((k) => windowAt(t, k, true) >= 0).map((k) => k.length), 0);
  const best = Math.max(...uniq.map(score));
  const top = uniq.filter((a) => score(a) === best);
  return top.length ? top : uniq;
}

/** Cause de mortalité : après « cause : », « de », « à cause de », sinon null. */
export function parseCause(q) {
  const s = String(q || "");
  const m = /cause\s*[:=]\s*(.+)$/i.exec(s) || /(?:à cause d[eu']s?|a cause d[eu']s?|cause\s+d[eu']s?|suite à|suite a|mort[es]? d[eu']s?|morte? de|décédé[es]? d[eu']s?|decede[es]? d[eu']s?)\s*(.+)$/i.exec(s) || /[:]\s*(.+)$/.exec(s);
  const c = m ? m[1].trim().replace(/[.!?\s]+$/, "") : "";
  return c.length >= 2 ? c.charAt(0).toUpperCase() + c.slice(1, 200) : null;
}

/** Nombre d'animaux morts : « 3 porcs morts », sinon 1. */
export function parseDeathCount(q) {
  const m = /(?:^|\s)(\d{1,4})\s+(?:[a-zéèêàç'-]+\s+){0,2}(?:morts?|mortes?|decedes?|décédés?|deces)\b/i.exec(String(q || ""));
  if (m) return Number(m[1]);
  const m2 = /\b(?:mort|morts|deces|décès)\s+(?:de|des|d')\s*(\d{1,4})\b/i.exec(String(q || ""));
  return m2 ? Number(m2[1]) : 1;
}

export function matchDisease(diseases, q) {
  return matchByNames(diseases, (d) => [d.nameFr || d.name_fr || d.name], q, 3);
}
export function matchMedicine(medicines, q) {
  return matchByNames((medicines || []).filter((m) => m.isActive !== 0), (m) => [m.name], q, 3);
}
export function parseDuration(q) {
  const m = /(?:pendant|durant|sur)\s+(\d{1,3})\s*(?:j\b|jours?)/i.exec(String(q || ""));
  return m ? Number(m[1]) : 0;
}

/** Mise bas : « 10 vivants », « 1 mort-né », « 4 mâles », « 6 femelles ». */
export function parseBirth(q) {
  let s = ` ${norm(q)} `;
  const out = { live: null, dead: null, male: null, female: null };
  s = s.replace(/(\d+)\s*morts? ?nes?\b/, (_, n) => { out.dead = Number(n); return " "; });
  s = s.replace(/(\d+)\s*(?:males?|verrats?|taurillons?)\b/, (_, n) => { out.male = Number(n); return " "; });
  s = s.replace(/(\d+)\s*(?:femelles?|laies?|genisses?)\b/, (_, n) => { out.female = Number(n); return " "; });
  const m = /(\d+)\s*(?:vivants?|petits?|porcelets?|veaux?|agneaux?|chevreaux?|chevrettes?|lapereaux?|poussins?|nes?|bebes?)\b/.exec(s);
  if (m) out.live = Number(m[1]);
  return out;
}

/** « 50 kg » → 50 ; sinon premier nombre du texte restant. */
export function parseKg(restNorm, rawQ) {
  const m = /(\d+(?:[.,]\d+)?)\s*(?:kg|kilos?|kilogrammes?)\b/.exec(String(rawQ || "").toLowerCase());
  if (m) return Number(m[1].replace(",", "."));
  return parseNumber(restNorm);
}

/** Acheteur après « à », « client », « acheteur » dans la question brute (casse conservée). */
export function parseBuyer(q) {
  const s = String(q || "").trim();
  const m = /(?:acheteur|client|vendu(?:e|s)? [àa]|vends? .+? [àa]|[àa] l[ae']\s*|[àa] )\s*:?\s*([A-ZÀ-Ý][\p{L}'’.-]*(?:\s+[A-ZÀ-Ý0-9][\p{L}'’.-]*){0,3})\s*[.!?]*$/u.exec(s);
  return m ? m[1].trim() : null;
}

export const HELP = [
  "Je lis tes données FarmOS en direct et je peux enregistrer certaines saisies, toujours après ta confirmation (tu peux répondre « oui » ou « non »). Je comprends aussi les petites fautes de frappe et la dictée vocale.",
  "",
  "Lectures :",
  "• le cheptel : « combien de porcs dans Porcherie 1 ? »,",
  "• santé : « quels animaux sont malades ? », « délais de retrait »,",
  "• reproduction : « mises bas prévues », « qu'est-ce qui est prévu cette semaine ? »,",
  "• stocks : « stock bas », « stock d'aliment », « alertes »,",
  "• ventes : « ventes ce mois », « ventes en USD en novembre », « compare les ventes avec le mois dernier », « meilleurs clients »,",
  "• dépenses : « dépenses du mois dernier », production : « production de lait cette semaine »,",
  "• mortalité : « mortalité depuis le 01/12 », historique : « historique de Truie 12 », puis « et lui ? », « le premier », « le 2e ».",
  "",
  "Saisies (récapitulatif + Confirmer/Annuler) :",
  "• pesée : « enregistre une pesée de 85,5 kg pour Truie 12 »,",
  "• mortalité : « enregistre la mort de Truie 12 cause : diarrhée »,",
  "• soin : « enregistre un traitement pour Lot A maladie Diarrhée avec Oxytétracycline pendant 5 jours » (« traite tous … » = une confirmation par animal de la dernière liste),",
  "• mise bas : « Truie 12 a mis bas 10 vivants 1 mort-né »,",
  "• chaleurs : « enregistre des chaleurs pour Truie 12 »,",
  "• alimentation : « distribue 50 kg de Maïs dans Porcherie 1 »,",
  "• production : « enregistre 20 litres de lait pour Vache 3 le soir », « enregistre 120 œufs »,",
  "• vente d'un animal listé à la vente : « vends Truie 12 à Jean Mukendi » (prix et devise lus dans la liste de prix ; je refuse si un délai de retrait est actif ou si le prix est complexe).",
  "",
  "Facture de vente par e-mail : pas disponible dans FarmOS, je t'ouvre l'écran des ventes.",
].join("\n");

/* ---------- Routage ---------- */

export const INTENTS = [
  { id: "history", k: ["historique", "dossier", "fiche de", "suivi de", "son poids", "ses pesees", "sa sante", "son suivi"] },
  { id: "alerts", k: ["alerte", "urgent", "urgence", "probleme", "anomalie", "attention", "en retard", "a traiter", "qu est ce qui ne va pas"] },
  { id: "compare", k: ["compar", "par rapport", "evolution", "versus", "mois precedent avec", "progress", "hausse", "baisse"] },
  { id: "top", k: ["meilleur client", "meilleurs clients", "top client", "plus gros client", "qui achete", "acheteur", "mes clients", "gros client"] },
  { id: "expenses", k: ["depense", "charge", "frais", "cout", "coute", "sorties d argent"] },
  { id: "production", k: ["production", "produit combien", "lait", "oeuf", "litre", "ponte", "laitier"] },
  { id: "sick", k: ["malade", "traitement", "soin", "retrait", "surveill", "sante", "quarantaine", "infirme", "blesse", "fievre", "veterinaire", "qui va mal", "qui est mal"] },
  { id: "births", k: ["mise bas", "mises bas", "gestation", "naissance", "farrow", "vel", "agnel", "reproduction", "gestant", "pleine", "enceinte", "insemin", "chaleur", "bientot mettre bas", "va mettre bas"] },
  { id: "feed", k: ["aliment", "nourriture", "provende", "ration", "fourrage", "tourteau", "granule"] },
  { id: "stock", k: ["stock", "medicament", "perem", "expir", "rupture", "pharmacie", "vaccin", "a racheter", "a commander", "manque"] },
  { id: "sales", k: ["vente", "ventes", "vendu", "chiffre d affaires", "recette", "encaisse", "revenu", "gagne", "rentre", "combien j ai vendu"] },
  { id: "mortality", k: ["mortalite", "morts", "mort", "deces", "decede", "perte", "perdu", "mourir", "meurt"] },
  { id: "herd", k: ["cheptel", "combien", "effectif", "par espece", "batiment", "troupeau", "animaux", "tetes", "betes", "bete", "nombre de"] },
  { id: "summary", k: ["resume", "bilan", "tableau de bord", "apercu", "vue d ensemble", "situation", "point sur", "etat des lieux", "comment va"] },
  { id: "week", k: ["prevu", "au programme", "a faire", "agenda", "planning", "semaine", "demain", "que dois je faire", "taches"] },
  { id: "help", k: ["aide", "que peux", "que sais", "tu fais quoi", "help", "comment ca marche", "exemple", "tu sais faire", "a quoi tu sers", "possibilites"] },
];

const WRITE_VERBS = ["enregistre", "saisis", "saisir", "ajoute", "note", "declare", "signale", "cree", "inscris", "demarre", "lance"];
const hasWord = (t, w) => t.includes(` ${w} `);
const isWrite = (t) => hasAny(t, WRITE_VERBS);

const ACTION_RULES = [
  { id: "invoice", test: (t) => hasKw(t, "facture") || (hasKw(t, "recu") && hasAny(t, ["envoie", "envoyer", "mail"])) },
  { id: "sell", test: (t) => (["vends", "vendre", "vendez", "vendons"].some((w) => hasWord(t, w)) && !hasAny(t, ["combien", "qu est ce", "quels", "quelles", "liste"])) || (isWrite(t) && / vente /.test(t) && !hasKw(t, "recente")) },
  { id: "death", test: (t) => (isWrite(t) && hasAny(t, ["mort", "morte", "mortalite", "deces", "decede"])) || /\b(est|sont|a|ont) (mort|morte|morts|mortes|decede|decedes)\b/.test(t) },
  { id: "birth", test: (t) => (isWrite(t) && hasAny(t, ["mise bas", "mises bas", "naissance", "farrowing", "velage", "agnelage"])) || /\b(a|ont) (mis bas|vele|agnele|cochonne|chevrote|farrow)/.test(t) },
  { id: "heat", test: (t) => (isWrite(t) && hasAny(t, ["chaleur", "chaleurs", "oestrus"])) || /\b(est|sont) en chaleurs?\b/.test(t) },
  { id: "weigh", test: (t) => isWrite(t) && hasAny(t, ["pesee", "poids", "pese"]) },
  { id: "treat", test: (t) => (isWrite(t) || hasWord(t, "traite") || hasWord(t, "soigne")) && hasAny(t, ["traitement", "soin", "traite", "soigne"]) && !/ (mort|morte) /.test(t) && !hasAny(t, ["lait", "litre", "litres"]) },
  { id: "feedLog", test: (t) => (hasAny(t, ["distribue", "distribuer", "distribution"]) || (isWrite(t) && hasAny(t, ["alimentation", "ration", "nourri", "aliment"]))) },
  { id: "prodLog", test: (t) => isWrite(t) && (hasAny(t, ["lait", "litre", "oeuf", "ponte"]) || hasWord(t, "traite")) },
];

export function detectIntent(q) {
  const t = ` ${norm(q)} `;
  const action = ACTION_RULES.find((r) => r.test(t));
  if (action) return action.id;
  const hit = INTENTS.find((i) => hasAny(t, i.k));
  return hit ? hit.id : null;
}

const ORDINALS = [[/ (premier|premiere|1er|1ere|1 er) /, 0], [/ (deuxieme|second|seconde|2e|2eme|2 e) /, 1], [/ (troisieme|3e|3eme) /, 2], [/ (quatrieme|4e|4eme) /, 3], [/ (cinquieme|5e|5eme) /, 4]];
export function parseOrdinal(q, len) {
  const t = ` ${norm(q)} `;
  if (/ (?:le|la) (?:dernier|derniere) (?!mois|semaine|annee)/.test(t) && len) return len - 1;
  for (const [re, i] of ORDINALS) if (re.test(t)) return i;
  return null;
}
const PRONOUN = / (lui|elle|celui ci|celle ci|ce lot|cet animal|cette bete|ce porc|cette truie|cette vache|ce mouton|cette chevre|le meme|la meme|son|sa|ses|leur) /;
const ALL = / (tous|toutes|tout le monde) /;

const nav = (label, go) => ({ label, go, goText: "J'ouvre l'écran." });
const withNav = (text, ...navs) => ({ text, actions: navs });
const NAV = {
  animals: nav("Ouvrir l'écran Animaux", "animals"),
  health: nav("Ouvrir l'écran Santé", "health"),
  repro: nav("Ouvrir l'écran Reproduction", "repro"),
  medicines: nav("Ouvrir l'écran Médicaments", "medicines"),
  feed: nav("Ouvrir l'écran Aliments", "feed"),
  finances: nav("Ouvrir l'écran Finances", "finances"),
  pos: nav("Ouvrir l'écran Ventes (POS)", "pos"),
  salesMgmt: nav("Ouvrir la Gestion de vente (prix)", "sales-management"),
  production: nav("Ouvrir l'écran Production", "production"),
  alerts: nav("Ouvrir l'écran Alertes", "alerts"),
  dashboard: nav("Ouvrir le tableau de bord", "dashboard"),
  buildings: nav("Ouvrir l'écran Bâtiments", "buildings"),
};

const PERIOD_INTENTS = new Set(["sales", "mortality", "expenses", "production", "top"]);
const normUnit = (u) => String(u || "").trim().toLowerCase().replaceAll("œ", "oe");

/** `api` = l'objet api.js (injecté pour les tests). */
export function createFarmosResponder(api, { now = () => new Date(), ttlMs = 60_000 } = {}) {
  const cache = new Map();
  const load = async (key, fn) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    const data = await fn();
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  const arr = (v) => (Array.isArray(v) ? v : []);
  const animals = () => load("animals", () => api.listAnimalsFresh ? api.listAnimalsFresh() : api.listAnimals()).then(arr);
  const treatments = () => load("treatments", () => api.listTreatments()).then(arr);
  const events = () => load("repro", () => api.listReproductionEvents()).then(arr);
  const medicines = () => load("medicines", () => api.listMedicines()).then(arr);
  const buildings = () => load("buildings", () => api.listBuildings()).then(arr).catch(() => []);
  const currencies = () => load("currencies", () => api.listCurrencies()).catch(() => []);
  const feedStock = () => load("feedStock", () => api.feedStock()).then(arr);
  const today = () => todayIso(now());

  // Mémoire de conversation : dernier animal cité, dernière liste affichée, dernière intention.
  const mem = { animal: null, animals: [], intent: null, period: null };

  const cancel = { label: "Annuler", ghost: true, run: () => "Annulé : rien n'a été enregistré." };
  const afterWrite = () => { cache.clear(); };
  const emit = (...names) => { try { if (typeof window !== "undefined") names.forEach((n) => window.dispatchEvent(new CustomEvent(n))); } catch { /* ignore */ } };

  /** Date de saisie : aujourd'hui, ou « hier » / « avant-hier » si dit. */
  function actionDate(q) {
    const t = ` ${norm(q)} `;
    if (/ avant hier /.test(t)) return addDays(today(), -2);
    if (/ hier /.test(t)) return addDays(today(), -1);
    return today();
  }

  /** Animal unique visé par la question (ou mémoire), ou { text }. */
  async function resolveAnimal(q, example, { forSale = false } = {}) {
    const all = await animals();
    let hits = matchAnimals(all, q);
    if (!hits.length) {
      const t = ` ${norm(q)} `;
      const ord = parseOrdinal(q, mem.animals.length);
      if (ord != null && mem.animals[ord]) hits = [mem.animals[ord]];
      else if (PRONOUN.test(t) && mem.animal) hits = [mem.animal];
    }
    if (!hits.length) return { text: `Pour quel animal ou lot ? Cite son nom, son identifiant ou son lot. ${example}` };
    if (hits.length > 1) { mem.animals = hits.slice(0, 6); return { text: `Plusieurs animaux correspondent. Précise (ou dis « le premier », « le 2e »…) :\n\n${hits.slice(0, 6).map((a, i) => `${i + 1}. ${animalLabel(a)} (${speciesLabel(a.species)}${a.lot ? `, lot ${a.lot}` : ""})`).join("\n")}` }; }
    const a = hits[0];
    mem.animal = a;
    if (!forSale && isLocked(a)) return { text: `${animalLabel(a)} est vendu, décédé ou listé à la vente : la saisie est bloquée comme dans l'écran. Fais-le depuis l'écran si nécessaire.` };
    if (!Number.isFinite(Number(a.id))) return { text: `${animalLabel(a)} n'a pas d'identifiant utilisable.` };
    return { animal: a };
  }

  async function weighFlow(q, pre) {
    const example = "Exemple : « enregistre une pesée de 85,5 kg pour Truie 12 ».";
    const r = pre ? { animal: pre } : await resolveAnimal(q, example);
    if (!r.animal) return r.text;
    const a = r.animal;
    const rest = removeKeys(norm(q), animalKeys(a));
    const wMatch = /(\d+(?:[.,]\d+)?)\s*kg|(?:pese|poids)\s+(?:de\s+)?(\d+(?:[.,]\d+)?)/.exec(String(q).replace(/\s+/g, " ").toLowerCase()) || null;
    const weight = wMatch ? Number((wMatch[1] || wMatch[2]).replace(",", ".")) : parseNumber(rest);
    if (!weight) return `Quel poids en kg ? ${example}`;
    const date = actionDate(q);
    const text = ["Je vais enregistrer cette pesée :", `• Animal : ${animalLabel(a)} (${speciesLabel(a.species)})`, `• Poids : ${weight} kg`, `• Date : ${fmtDay(date)}`, "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer la pesée",
        run: async () => {
          await api.createWeighing({ animal_id: Number(a.id), weigh_date: date, weight, weight_unit: "kg", notes: null });
          afterWrite();
          emit("farmos:animal-created");
          return `Pesée de ${weight} kg enregistrée pour ${animalLabel(a)}. ✅`;
        },
      }, cancel],
    };
  }

  async function deathFlow(q) {
    const example = "Exemple : « enregistre la mort de Truie 12 cause : diarrhée ».";
    const r = await resolveAnimal(q, example);
    if (!r.animal) return r.text;
    const a = r.animal;
    const cause = parseCause(q);
    if (!cause) return `Quelle est la cause ? ${example}`;
    const count = parseDeathCount(q);
    const available = qty(a);
    if (!Number.isInteger(count) || count < 1 || count > available) return `Nombre de morts invalide : ${animalLabel(a)} compte ${plural(available, "tête", "têtes")}.`;
    const date = actionDate(q);
    const text = ["Je vais enregistrer cette mortalité :", `• Animal/lot : ${animalLabel(a)} (${speciesLabel(a.species)})`, `• Nombre : ${count}`, `• Cause : ${cause}`, `• Date : ${fmtDay(date)}`, "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer la mortalité",
        run: async () => {
          await api.createMortalityEvent({ species: a.species || null, event_date: date, animal_id: Number(a.id), count, cause, notes: null });
          afterWrite();
          emit("farmos:animal-created");
          return `Mortalité enregistrée : ${plural(count, "animal", "animaux")} (${animalLabel(a)}). ✅`;
        },
      }, cancel],
    };
  }

  /** Traitement ; `queue` = animaux restants (suite de confirmations unitaires). */
  async function treatFlow(q, pre, queue = []) {
    const example = "Exemple : « enregistre un traitement pour Lot A maladie Diarrhée avec Oxytétracycline pendant 5 jours ».";
    const r = pre ? { animal: pre } : await resolveAnimal(q, example);
    if (!r.animal) return r.text;
    const a = r.animal;
    const diseases = arr(await load(`diseases:${a.species}`, () => api.listDiseases(a.species)));
    const dHits = matchDisease(diseases, q);
    if (!dHits.length) return `Quelle maladie ? Cite son nom exact. ${diseases.length ? `Exemples : ${diseases.slice(0, 6).map((d) => d.nameFr || d.name_fr).join(", ")}.` : ""} ${example}`.trim();
    if (dHits.length > 1) return `Plusieurs maladies correspondent : ${dHits.slice(0, 5).map((d) => d.nameFr || d.name_fr).join(", ")}. Précise.`;
    const mHits = matchMedicine(await medicines(), q);
    if (mHits.length > 1) return `Plusieurs produits correspondent : ${mHits.slice(0, 5).map((m) => m.name).join(", ")}. Précise.`;
    const disease = dHits[0];
    const med = mHits[0] || null;
    const date = actionDate(q);
    const duration = parseDuration(q);
    const end = duration > 0 ? addDays(date, duration) : null;
    const text = [
      queue.length ? `Traitement 1 sur ${queue.length + 1}.` : null,
      "Je vais enregistrer ce traitement :",
      `• Animal/lot : ${animalLabel(a)} (${speciesLabel(a.species)})`,
      `• Maladie : ${disease.nameFr || disease.name_fr}`,
      `• Produit : ${med ? med.name : "non précisé"}`,
      `• Début : ${fmtDay(date)}${end ? ` — fin prévue le ${fmtDay(end)}` : ""}`,
      "",
      "Le délai de retrait éventuel est calculé par FarmOS. Je confirme ?",
    ].filter((x) => x != null).join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer le traitement",
        run: async () => {
          await api.createTreatment({
            animal_id: Number(a.id),
            disease_id: Number(disease.id),
            medicine_id: med ? Number(med.id) : null,
            medicine_name: med?.name || null,
            medicine_quantity: null,
            dosage: null,
            route: null,
            start_date: date,
            end_date: end,
            status: "running",
          });
          afterWrite();
          const done = `Traitement enregistré pour ${animalLabel(a)}. ✅`;
          if (!queue.length) return done;
          // suite de confirmations unitaires : on propose le suivant, jamais d'écriture groupée
          const [next, ...rest] = queue;
          const nx = await treatFlow(q, next, rest);
          return typeof nx === "string" ? `${done}\n\n${nx}` : { text: `${done}\n\n${nx.text}`, actions: nx.actions };
        },
      }, { label: queue.length ? "Arrêter ici" : "Annuler", ghost: true, run: () => (queue.length ? "Arrêté : les animaux restants ne sont pas traités." : "Annulé : rien n'a été enregistré.") }],
    };
  }

  /** Femelle (ou sexe inconnu) pour mise bas / chaleurs. */
  const femaleOk = (a) => !["m", "male"].includes(norm(a.sex));

  async function birthFlow(q) {
    const example = "Exemple : « Truie 12 a mis bas 10 vivants 1 mort-né ».";
    const r = await resolveAnimal(q, example);
    if (!r.animal) return r.text;
    const a = r.animal;
    if (!femaleOk(a)) return `${animalLabel(a)} est un mâle : une mise bas se saisit sur une femelle.`;
    const rest = removeKeys(norm(q), animalKeys(a));
    const b = parseBirth(rest);
    if (b.live == null || b.live < 0) return `Combien de petits vivants ? ${example}`;
    const date = actionDate(q);
    const payload = {
      animal_id: Number(a.id),
      event_type: "birthing",
      event_date: date,
      expected_due_date: null,
      offspring_count: b.live,
      stillborn_count: b.dead,
      mummified_count: null,
      avg_birth_weight: null,
      birth_difficulty: null,
      born_male_count: b.male,
      born_female_count: b.female,
      outcome: "success",
      partner_external_id: null,
      notes: null,
      breeding_type: null,
      sire_straw_id: null,
      sire_animal_id: null,
    };
    const text = ["Je vais enregistrer cette mise bas :", `• Mère : ${animalLabel(a)} (${speciesLabel(a.species)})`, `• Petits vivants : ${b.live}`, b.dead != null ? `• Mort-nés : ${b.dead}` : null, b.male != null ? `• Mâles : ${b.male}` : null, b.female != null ? `• Femelles : ${b.female}` : null, `• Date : ${fmtDay(date)}`, "", "FarmOS ajoute les petits au cheptel comme dans l'écran. Je confirme ?"].filter((x) => x != null).join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer la mise bas",
        run: async () => {
          const res = await api.createReproductionEvent(payload);
          afterWrite();
          emit("farmos:repro-created");
          const added = (res?.created_animal_ids?.length || 0) > 0;
          return `Mise bas enregistrée pour ${animalLabel(a)}${added ? ` · ${b.live} ajouté(s) au cheptel` : ""}. ✅`;
        },
      }, cancel],
    };
  }

  async function heatFlow(q) {
    const example = "Exemple : « enregistre des chaleurs pour Truie 12 ».";
    const r = await resolveAnimal(q, example);
    if (!r.animal) return r.text;
    const a = r.animal;
    if (!femaleOk(a)) return `${animalLabel(a)} est un mâle : les chaleurs se saisissent sur une femelle.`;
    const date = actionDate(q);
    const payload = {
      animal_id: Number(a.id), event_type: "heat", event_date: date, expected_due_date: null, offspring_count: null,
      stillborn_count: null, mummified_count: null, avg_birth_weight: null, birth_difficulty: null, born_male_count: null, born_female_count: null,
      outcome: "pending", partner_external_id: null, notes: null, breeding_type: null, sire_straw_id: null, sire_animal_id: null,
    };
    return {
      text: ["Je vais enregistrer ces chaleurs :", `• Animal : ${animalLabel(a)} (${speciesLabel(a.species)})`, `• Date : ${fmtDay(date)}`, "", "Je confirme ?"].join("\n"),
      actions: [{
        label: "Enregistrer les chaleurs",
        run: async () => { await api.createReproductionEvent(payload); afterWrite(); emit("farmos:repro-created"); return `Chaleurs enregistrées pour ${animalLabel(a)}. ✅`; },
      }, cancel],
    };
  }

  async function feedFlow(q) {
    const example = "Exemple : « distribue 50 kg de Maïs dans Porcherie 1 ».";
    const stock = await feedStock();
    const hits = matchByNames(stock, (s) => [s.name], q, 3);
    if (!hits.length) return `Quel aliment ? ${stock.length ? `Disponibles : ${stock.slice(0, 6).map((s) => s.name).join(", ")}.` : ""} ${example}`.trim();
    if (hits.length > 1) return `Plusieurs aliments correspondent : ${hits.slice(0, 5).map((s) => s.name).join(", ")}. Précise.`;
    const item = hits[0];
    const blds = await buildings();
    const bHits = matchByNames(blds, (b) => [b.name], q, 3);
    if (bHits.length > 1) return `Plusieurs bâtiments correspondent : ${bHits.slice(0, 5).map((b) => b.name).join(", ")}. Précise.`;
    const bld = bHits[0] || null;
    if (/\b(sacs?|sachets?|tonnes?|t)\b/.test(norm(q).replace(/\bt\b/, "t")) && !/kg|kilo/.test(String(q).toLowerCase())) return `Donne la quantité en kg (unité du stock). ${example}`;
    const rest = removeKeys(removeKeys(norm(q), [norm(item.name)]), bld ? [norm(bld.name)] : []);
    const quantity = parseKg(rest, q);
    if (!quantity) return `Quelle quantité en kg ? ${example}`;
    const available = Number(item.quantity || 0);
    if (Number.isFinite(available) && quantity > available) return `Stock insuffisant : ${item.name} = ${available} ${item.unit || "kg"} disponible. Rien n'est enregistré.`;
    const date = actionDate(q);
    const payload = { medicine_id: Number(item.id), movement_type: "out", movement_date: date, quantity, building_id: bld ? Number(bld.id) : null, species: null, animal_count: null, ration_per_animal: null, notes: null };
    return {
      text: ["Je vais enregistrer cette distribution d'aliment (sortie de stock) :", `• Aliment : ${item.name}`, `• Quantité : ${quantity} ${item.unit || "kg"} (stock actuel ${available})`, `• Bâtiment : ${bld ? bld.name : "non précisé"}`, `• Date : ${fmtDay(date)}`, "", "Je confirme ?"].join("\n"),
      actions: [{
        label: "Enregistrer la distribution",
        run: async () => { await api.createFeedMovement(payload); afterWrite(); emit("farmos:animal-created"); return `Distribution de ${quantity} ${item.unit || "kg"} de ${item.name} enregistrée. ✅`; },
      }, cancel],
    };
  }

  async function prodFlow(q) {
    const t = ` ${norm(q)} `;
    const kind = hasAny(t, ["lait", "litre"]) || hasWord(t, "traite") ? "milk" : "eggs";
    const example = kind === "milk" ? "Exemple : « enregistre 20 litres de lait pour Vache 3 le soir »." : "Exemple : « enregistre 120 œufs » (ajoute « 5 cassés » si besoin).";
    let a = null;
    const all = await animals();
    const hits = matchAnimals(all, q);
    if (hits.length > 1) { mem.animals = hits.slice(0, 6); return `Plusieurs animaux correspondent : ${hits.slice(0, 6).map((x) => animalLabel(x)).join(", ")}. Précise.`; }
    if (hits.length === 1) a = hits[0];
    else if (PRONOUN.test(t) && mem.animal) a = mem.animal;
    if (a) { if (isLocked(a)) return `${animalLabel(a)} est vendu, décédé ou listé à la vente : la saisie est bloquée comme dans l'écran.`; mem.animal = a; }
    const species = a?.species || (kind === "eggs" ? "chicken" : null);
    if (!species) return `Pour quel animal ? Le lait se saisit sur une vache, chèvre ou brebis. ${example}`;
    let rest = a ? removeKeys(norm(q), animalKeys(a)) : norm(q);
    let broken = null;
    if (kind === "eggs") rest = rest.replace(/(\d+)\s*(?:casses?|cassees?)/, (_, n) => { broken = Number(n); return " "; });
    const value = parseNumber(rest);
    if (!value) return `Quelle quantité ? ${example}`;
    const eggs = value;
    const flock = a ? Number(a.count ?? a.animalCount ?? 0) : 0;
    const layRate = kind === "eggs" && flock > 0 ? Math.min(100, ((Math.max(0, eggs - (broken || 0))) / flock) * 100) : null;
    const quality = kind === "milk"
      ? { fat: null, protein: null, conductivity: null }
      : { broken, size: null, lay_rate: layRate != null ? Number(layRate.toFixed(2)) : null };
    const period = / (soir|pm|apres midi) /.test(t) ? "PM" : "AM";
    const unit = kind === "milk" ? "L" : "œufs";
    const date = actionDate(q);
    const payload = { animal_id: a ? Number(a.id) : null, species, product_type: kind, log_date: date, period, quantity: value, unit, quality, notes: null };
    return {
      text: [`Je vais enregistrer cette production de ${kind === "milk" ? "lait" : "œufs"} :`, `• ${a ? `Animal/lot : ${animalLabel(a)}` : `Espèce : ${speciesLabel(species)}`}`, `• Quantité : ${value} ${unit}${broken != null ? ` dont ${broken} cassés` : ""}`, `• Période : ${period === "AM" ? "matin" : "soir"}`, `• Date : ${fmtDay(date)}`, "", "Je confirme ?"].join("\n"),
      actions: [{
        label: "Enregistrer la production",
        run: async () => { await api.createProductionLog(payload); afterWrite(); emit("farmos:production-created"); return `Production enregistrée : ${value} ${unit}. ✅`; },
      }, cancel],
    };
  }

  /** Mots d'une unité de vente « à la tête / au lot » : seuls cas gérés ; pesée, plateaux, etc. = écran. */
  const SIMPLE_UNITS = new Set(["", "tete", "tetes", "tête", "têtes", "lot", "head"]);

  function priceFor(prices, a) {
    const src = (p) => p.saleSource || p.sale_source || "production";
    const typ = (p) => p.productType || p.product_type;
    const linked = (prices || []).filter((p) => src(p) === "animal" && typ(p) === "animal" && String(p.notes || "").includes(`animal:${a.id}`)).sort((x, z) => Number(z.id || 0) - Number(x.id || 0));
    if (linked.length) return { row: linked[0] };
    const generic = (prices || []).filter((p) => src(p) === "animal" && typ(p) === "animal" && p.species === a.species && !String(p.notes || "").includes("animal:"));
    if (generic.length > 1) return { ambiguous: true };
    return { row: generic[0] || null };
  }

  async function sellFlow(q) {
    const example = "Exemple : « vends Truie 12 à Jean Mukendi » (l'animal doit être listé à la vente).";
    const r = await resolveAnimal(q, example, { forSale: true });
    if (!r.animal) return r.text;
    const a = r.animal;
    const toScreen = (why) => withNav(`${why} Je ne devine jamais un prix : fais la vente depuis l'écran Ventes (POS).`, NAV.pos, NAV.salesMgmt);
    const st = status(a);
    if (DECEASED_OR_SOLD.has(st)) return `${animalLabel(a)} est déjà vendu ou décédé : vente impossible.`;
    if (!isForSale(a)) return withNav(`${animalLabel(a)} n'est pas listé à la vente (statut : ${STATUS_FR[st] || st}). Liste-le à la vente depuis l'écran, puis redemande-moi.`, NAV.animals, NAV.pos);
    const t0 = today();
    const wdUntil = a.withdrawalUntil || a.withdrawal_until || a.withdrawal?.until;
    if (wdUntil && day(wdUntil) >= t0) return withNav(`Vente refusée : ${animalLabel(a)} est en délai de retrait jusqu'au ${fmtDay(wdUntil)}. Vente de viande/lait/œufs impossible avant cette date.`, NAV.health);
    const trs = runningTreatments(await treatments().catch(() => [])).filter((x) => Number(x.animalId) === Number(a.id) && (x.withdrawalMilkHours || x.withdrawalMeatDays || x.withdrawalEggsDays) && (!x.endDate || day(x.endDate) >= t0));
    if (trs.length) return withNav(`Vente refusée : ${animalLabel(a)} a un traitement en cours avec délai de retrait.`, NAV.health);
    const prices = arr(await load("prices", () => api.listPrices()));
    const pr = priceFor(prices, a);
    if (pr.ambiguous) return toScreen(`Plusieurs prix correspondent à ${animalLabel(a)} (liste de prix complexe).`);
    if (!pr.row) return toScreen(`Aucun prix configuré pour ${animalLabel(a)}.`);
    const unitPrice = Number(pr.row.unitPrice ?? pr.row.unit_price);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return toScreen("Le prix configuré est vide ou nul.");
    const unit = normUnit(pr.row.unit);
    if (!SIMPLE_UNITS.has(unit)) return toScreen(`Le prix est défini à l'unité « ${pr.row.unit} » (liste de prix complexe).`);
    const currencyId = pr.row.currencyId ?? pr.row.currency_id ?? null;
    if (currencyId == null) return toScreen("La devise du prix n'est pas renseignée.");
    const sym = currencySymbolOf(await currencies(), currencyId);
    if (!sym) return toScreen("La devise du prix est introuvable.");
    const isLot = unit === "lot";
    const available = isLot ? 1 : qty(a);
    let quantity = 1;
    if (!isLot) {
      const m = /(\d+)\s*(?:tetes?|têtes?|animaux|porcs?|sujets?|betes?)/i.exec(String(q));
      if (m) quantity = Number(m[1]);
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > available) return `Quantité invalide : ${animalLabel(a)} compte ${plural(available, "tête", "têtes")}.`;
    const total = quantity * unitPrice;
    const buyer = parseBuyer(q);
    const date = actionDate(q);
    const payload = {
      sale_source: "animal",
      animal_id: a.id || null,
      species: a.species || null,
      product_type: "animal",
      quantity,
      unit: pr.row.unit || "tete",
      unit_price: unitPrice,
      total_amount: total,
      currency_id: Number(currencyId),
      buyer: buyer || null,
      sale_date: date,
      notes: null,
    };
    const text = ["Je vais enregistrer cette vente :", `• Animal : ${animalLabel(a)} (${speciesLabel(a.species)})`, `• Quantité : ${quantity} ${pr.row.unit || "tête"}`, `• Prix unitaire (liste de prix) : ${moneyExact(unitPrice, sym)}`, `• Total : ${moneyExact(total, sym)}`, `• Client : ${buyer || "non précisé"}`, `• Date : ${fmtDay(date)}`, "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer la vente",
        run: async () => {
          await api.createSale(payload);
          afterWrite();
          emit("farmos:sale-created", "farmos:animal-created");
          return { text: `Vente enregistrée : ${animalLabel(a)} — ${moneyExact(total, sym)}. ✅\nL'envoi de facture par e-mail n'existe pas dans FarmOS : tu peux consulter la vente dans l'écran Ventes.`, actions: [NAV.pos] };
        },
      }, cancel],
    };
  }

  /* ---------- Lectures avec filtres ---------- */

  async function periodFor(q) {
    const p = parsePeriod(q, today());
    if (p) mem.period = p;
    return p;
  }

  async function readIntent(intent, q, t) {
    const period = await periodFor(q);
    switch (intent) {
      case "herd": {
        const [an, bd] = await Promise.all([animals(), buildings()]);
        const bHit = matchByNames(bd, (b) => [b.name], q, 3);
        const species = parseSpecies(q);
        mem.animals = an.filter(isLive).filter((a) => (!species || a.species === species) && (!bHit.length || Number(a.buildingId) === Number(bHit[0].id))).slice(0, 15);
        return withNav(answerHerd(an, bd, { species, building: bHit.length === 1 ? bHit[0] : null }), NAV.animals, NAV.buildings);
      }
      case "sick": {
        const [an, tr] = await Promise.all([animals(), treatments().catch(() => [])]);
        mem.animals = sickAnimals(an).slice(0, 15);
        return withNav(answerSick(an, tr, today()), NAV.health);
      }
      case "births": {
        const [ev, an] = await Promise.all([events(), animals()]);
        const list = upcomingBirths(ev, an, today());
        mem.animals = list.map(({ a }) => a).filter(Boolean);
        return withNav(answerBirths(ev, an, today()), NAV.repro);
      }
      case "stock": return withNav(answerStock(await medicines(), today()), NAV.medicines);
      case "feed": return withNav(answerFeedStock(await feedStock(), q), NAV.feed);
      case "sales": {
        const [sales, cur] = await Promise.all([load("sales", () => api.listSales()).then(arr), currencies()]);
        return withNav(answerSales(sales, cur, today(), 30, { period, currency: parseCurrency(q, cur) }), NAV.finances, NAV.pos);
      }
      case "compare": {
        const [sales, cur] = await Promise.all([load("sales", () => api.listSales()).then(arr), currencies()]);
        return withNav(answerSalesCompare(sales, cur, today()), NAV.finances);
      }
      case "top": {
        const [sales, cur] = await Promise.all([load("sales", () => api.listSales()).then(arr), currencies()]);
        return withNav(answerTopBuyers(sales, cur, today(), period), NAV.finances);
      }
      case "expenses": {
        const [ex, cur] = await Promise.all([load("expenses", () => api.listExpenses()).then(arr), currencies()]);
        return withNav(answerExpenses(ex, cur, today(), 30, { period, currency: parseCurrency(q, cur) }), NAV.finances);
      }
      case "production": return withNav(answerProduction(arr(await load("production", () => api.listProductionLogs())), today(), 30, { period, species: parseSpecies(q) }), NAV.production);
      case "mortality": return withNav(answerMortality(arr(await load("mortality", () => api.listMortalityEvents())), today(), 30, { period, species: parseSpecies(q) }), NAV.animals);
      case "summary": {
        const [an, tr, ev, med] = await Promise.all([animals(), treatments().catch(() => []), events().catch(() => []), medicines().catch(() => [])]);
        return withNav(answerSummary(an, tr, ev, med, today()), NAV.dashboard);
      }
      case "alerts": {
        const [an, tr, ev, med, fd] = await Promise.all([animals(), treatments().catch(() => []), events().catch(() => []), medicines().catch(() => []), feedStock().catch(() => [])]);
        return withNav(answerAlerts(an, tr, ev, med, fd, today()), NAV.alerts);
      }
      case "week": {
        const [an, tr, ev, med, vac] = await Promise.all([animals(), treatments().catch(() => []), events().catch(() => []), medicines().catch(() => []), load("vaccinations", () => api.listVaccinations()).then(arr).catch(() => [])]);
        void t;
        return withNav(answerWeek(an, tr, ev, med, vac, today()), NAV.dashboard, NAV.repro);
      }
      case "history": return historyFlow(q);
      default: return null;
    }
  }

  async function historyFlow(q) {
    const r = await resolveAnimal(q, "Exemple : « historique de Truie 12 ».", { forSale: true });
    if (!r.animal) return r.text;
    const a = r.animal;
    const [w, tr, ev] = await Promise.all([
      api.listWeighings ? api.listWeighings(a.id).catch(() => []) : [],
      treatments().catch(() => []),
      events().catch(() => []),
    ]);
    return withNav(answerHistory(a, { weighings: arr(w), treatments: tr, events: ev }), NAV.animals);
  }

  async function respond(q) {
    const t = ` ${norm(q)} `;
    let intent = detectIntent(q);

    // Suite de conversation sans intention claire.
    if (!intent) {
      const matched = matchAnimals(await animals(), q);
      const ord = parseOrdinal(q, mem.animals.length);
      if (!matched.length && parsePeriod(q, today()) && mem.intent && PERIOD_INTENTS.has(mem.intent)) intent = mem.intent;
      else if (matched.length || (ord != null && mem.animals[ord]) || (PRONOUN.test(t) && mem.animal)) intent = "history";
      else if (/ (et|pareil|idem) /.test(t) && mem.intent) intent = mem.intent;
    }
    // « le premier », « et lui » juste après une liste → historique plutôt qu'une lecture de masse.
    if (intent === "herd" && !hasAny(t, ["cheptel", "combien", "effectif", "troupeau", "par espece", "batiment"]) && (parseOrdinal(q, mem.animals.length) != null || PRONOUN.test(t)) && mem.animals.length) intent = "history";

    if (intent && intent !== "help") mem.intent = intent;
    switch (intent) {
      case "weigh": return weighFlow(q);
      case "death": return deathFlow(q);
      case "birth": return birthFlow(q);
      case "heat": return heatFlow(q);
      case "feedLog": return feedFlow(q);
      case "prodLog": return prodFlow(q);
      case "treat": {
        // « traite tous … » : suite de confirmations unitaires sur la dernière liste affichée
        if (ALL.test(t) && mem.animals.length > 1 && !matchAnimals(await animals(), q).length) {
          const list = mem.animals.filter((a) => !isLocked(a) && isLive(a)).slice(0, 15);
          if (list.length > 1) { const [first, ...rest] = list; return treatFlow(q, first, rest); }
        }
        return treatFlow(q);
      }
      case "sell": return sellFlow(q);
      case "invoice":
        return withNav("L'envoi d'une facture de vente par e-mail n'est pas disponible dans FarmOS (il n'existe pas de facture de vente générée côté serveur) : je ne peux pas en envoyer. Tu peux consulter les ventes depuis l'écran Ventes.", NAV.pos, NAV.finances);
      case "help": return HELP;
      case null:
      case undefined: return `Je n'ai pas compris la question. ${HELP}`;
      default: {
        const res = await readIntent(intent, q, t);
        return res == null ? `Je n'ai pas compris la question. ${HELP}` : res;
      }
    }
  }

  async function recommendations() {
    const t = today();
    const [an, tr, ev, med] = await Promise.all([animals(), treatments().catch(() => []), events().catch(() => []), medicines().catch(() => [])]);
    const out = [];
    const sick = sickAnimals(an).length;
    if (sick) out.push({ icon: "🩺", tag: "Santé", title: "Quels animaux sont malades ?", text: `${plural(sick, "animal est", "animaux sont")} à surveiller ou en traitement.` });
    const wd = withdrawalAnimals(an, t).length;
    if (wd) out.push({ icon: "⏳", tag: "Retrait", title: "Quels animaux sont en délai de retrait ?", text: `${plural(wd, "animal est", "animaux sont")} en délai de retrait : pas de vente de produits.` });
    const births = upcomingBirths(ev, an, t).length;
    if (births) out.push({ icon: "🐖", tag: "Reproduction", title: "Quelles mises bas sont prévues ?", text: `${plural(births, "mise bas prévue", "mises bas prévues")} dans les 30 jours.` });
    const low = lowStock(med).length;
    if (low) out.push({ icon: "📦", tag: "Stock", title: "Quel stock est bas ?", text: `${plural(low, "produit est", "produits sont")} sous le stock minimum.` });
    void tr;
    return out;
  }

  return { respond, recommendations, clearCache: () => cache.clear() };
}
