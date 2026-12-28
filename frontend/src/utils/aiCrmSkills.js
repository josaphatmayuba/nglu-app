/* ============================================================================
   Assistant CRM NGOLU — compétences locales, sans LLM ni abonnement.
   Sécurité : l'assistant ne lit les données QUE via les appels HTTP que les
   écrans du CRM font déjà (client axios de l'app, token en mémoire, même
   whitelist middleware, mêmes contrôles serveur) — voir aiAssistant.jsx qui
   construit l'objet `api` injecté ici. Ce fichier est pur (aucun import).
   Écritures (envoi de facture par e-mail, création de client) : UNIQUEMENT sur
   demande, après un récapitulatif et un clic « Confirmer ». Aucune suppression,
   aucun paiement, aucune écriture comptable. Les montants ne sont jamais
   arrondis ni convertis ni additionnés entre devises.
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

function plural(n, one, many) {
  return `${n} ${n > 1 ? many : one}`;
}

/** Symbole de devise venant des données (entités HTML décodées), jamais en dur. */
export function decodeSym(v) {
  return String(v == null ? "" : v)
    .replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c)))
    .replace(/&amp;/g, "&")
    .replace(/&euro;/gi, "EUR")
    .replace(/Â/g, "")
    .trim();
}

/** Montant à 2 décimales exactes + devise ; sans devise connue, le dit au lieu de deviner. */
export function money(n, sym) {
  const v = Number(n || 0);
  const s = decodeSym(sym) || "(devise ?)";
  return `${s} ${v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, " ")}`;
}

export function parseDay(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : new Date(v.getFullYear(), v.getMonth(), v.getDate());
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

export function fmtDay(v) {
  const d = parseDay(v);
  if (!d) return "—";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/* ---------- Normalisation des réponses API (mêmes formes que les slices) ---------- */

export function listFrom(payload, ...keys) {
  if (Array.isArray(payload)) return payload;
  const d = payload?.data ?? payload;
  if (Array.isArray(d)) return d;
  for (const k of keys) if (Array.isArray(d?.[k])) return d[k];
  return [];
}

export function customerName(c) {
  return c?.username || [c?.firstName, c?.lastName].filter(Boolean).join(" ") || "Client";
}

export function invoiceCustomerName(inv, byId) {
  const c = inv?.customer || byId?.get?.(Number(inv?.customerId));
  if (c) return customerName(c);
  return [inv?.customerFirstName, inv?.customerLastName].filter(Boolean).join(" ") || "Client";
}

export function customersById(customers) {
  return new Map((customers || []).map((c) => [Number(c.id), c]));
}

/** Même dérivation que l'écran Factures (getAllSale.jsx). */
export function invoiceStatus(inv, now = new Date()) {
  if (inv?.orderStatus === "returned") return "cancelled";
  if (!(Number(inv?.dueAmount || 0) > 0)) return "paid";
  const due = parseDay(inv?.dueDate);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return due && due < today ? "late" : "pending";
}

function symOf(inv, fallback) {
  return decodeSym(inv?.currencySymbol || inv?.currency?.currencySymbol || inv?.currencyCode || "") || decodeSym(fallback) || "";
}

/** Totaux par devise (jamais additionnés entre devises). */
export function sumByCurrency(rows, field, fallback) {
  const map = new Map();
  for (const r of rows || []) {
    const n = Number(r?.[field] || 0);
    if (!Number.isFinite(n)) continue;
    const s = symOf(r, fallback);
    map.set(s, (map.get(s) || 0) + n);
  }
  return [...map.entries()].map(([s, t]) => money(t, s));
}

/* ---------- Lectures métier (fonctions pures, testées) ---------- */

export function unpaidInvoices(invoices, now = new Date()) {
  return (invoices || [])
    .filter((i) => ["late", "pending"].includes(invoiceStatus(i, now)))
    .sort((a, b) => {
      const la = invoiceStatus(a, now) === "late" ? 1 : 0;
      const lb = invoiceStatus(b, now) === "late" ? 1 : 0;
      return lb - la || (parseDay(a.dueDate)?.getTime() || Infinity) - (parseDay(b.dueDate)?.getTime() || Infinity);
    });
}

export function answerUnpaid(invoices, customers, now = new Date(), fallback = "") {
  const list = unpaidInvoices(invoices, now);
  if (!list.length) return "Aucune facture impayée dans les factures chargées. 👍";
  const byId = customersById(customers);
  const late = list.filter((i) => invoiceStatus(i, now) === "late");
  const lines = list.slice(0, 15).map((i) => {
    const st = invoiceStatus(i, now) === "late" ? "en retard" : "en attente";
    return `• ${i.id} — ${invoiceCustomerName(i, byId)} : reste ${money(i.dueAmount, symOf(i, fallback))} (${st}${i.dueDate ? `, échéance ${fmtDay(i.dueDate)}` : ""})`;
  });
  const more = list.length > 15 ? `\n… et ${list.length - 15} autre(s). Ouvre l’écran Factures pour la liste complète.` : "";
  return [
    `${plural(list.length, "facture impayée", "factures impayées")} dont ${late.length} en retard.`,
    `Reste dû : ${sumByCurrency(list, "dueAmount", fallback).join(" + ")}`,
    "",
    lines.join("\n") + more,
    "",
    "Pour agir : « relance tous », « relance le premier » ou « envoie la facture » suivi du numéro ou du nom du client.",
  ].join("\n");
}

export function recentInvoices(invoices, n = 8) {
  return (invoices || [])
    .filter((i) => i?.isHold !== "true")
    .sort((a, b) => String(b.createdAt || b.date || "").localeCompare(String(a.createdAt || a.date || "")))
    .slice(0, n);
}

const STATUS_FR = { paid: "payée", pending: "en attente", late: "en retard", cancelled: "annulée" };

export function answerRecent(invoices, customers, now = new Date(), fallback = "") {
  const list = recentInvoices(invoices);
  if (!list.length) return "Aucune vente récente.";
  const byId = customersById(customers);
  const lines = list.map((i) => `• ${fmtDay(i.date)} — ${i.id} — ${invoiceCustomerName(i, byId)} : ${money(i.totalAmount, symOf(i, fallback))} (${STATUS_FR[invoiceStatus(i, now)]})`);
  return `Dernières ventes :\n\n${lines.join("\n")}`;
}

export function lowStock(products) {
  return (products || [])
    .filter((p) => String(p?.status ?? "true") !== "false")
    .filter((p) => {
      const q = Number(p.productQuantity ?? 0);
      const r = Number(p.reorderQuantity ?? 0);
      return Number.isFinite(q) && q <= r;
    })
    .sort((a, b) => Number(a.productQuantity || 0) - Number(b.productQuantity || 0));
}

export function answerLowStock(products) {
  const list = lowStock(products);
  if (!list.length) return "Aucun produit sous son seuil de réapprovisionnement. 👍";
  const lines = list.slice(0, 20).map((p) => `• ${p.name} : ${Number(p.productQuantity || 0)} en stock (seuil ${Number(p.reorderQuantity || 0)})${Number(p.productQuantity || 0) <= 0 ? " — rupture" : ""}`);
  const more = list.length > 20 ? `\n… et ${list.length - 20} autre(s).` : "";
  return `${plural(list.length, "produit est", "produits sont")} à réapprovisionner :\n\n${lines.join("\n")}${more}`;
}

/** Classement des clients par montant facturé, une liste par devise (jamais mélangées). */
export function topCustomers(invoices, customers, fallback = "", n = 5) {
  const byId = customersById(customers);
  const groups = new Map();
  for (const i of invoices || []) {
    if (i?.orderStatus === "returned" || i?.isHold === "true") continue;
    const s = symOf(i, fallback);
    const name = invoiceCustomerName(i, byId);
    const g = groups.get(s) || new Map();
    g.set(name, (g.get(name) || 0) + Number(i.totalAmount || 0));
    groups.set(s, g);
  }
  return [...groups.entries()].map(([sym, g]) => ({
    sym,
    rows: [...g.entries()].sort((a, b) => b[1] - a[1]).slice(0, n),
  }));
}

export function answerTop(invoices, customers, fallback = "") {
  const groups = topCustomers(invoices, customers, fallback);
  if (!groups.length) return "Pas encore de ventes à classer.";
  const blocks = groups.map((g) => `En ${g.sym || "devise ?"} :\n${g.rows.map(([name, t], idx) => `${idx + 1}. ${name} — ${money(t, g.sym)}`).join("\n")}`);
  return `Meilleurs clients (sur les factures chargées, par devise) :\n\n${blocks.join("\n\n")}`;
}

export function answerSummary(invoices, customers, products, now = new Date(), fallback = "") {
  const month = (invoices || []).filter((i) => {
    const d = parseDay(i.date);
    return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && i.orderStatus !== "returned" && i.isHold !== "true";
  });
  const unpaid = unpaidInvoices(invoices, now);
  const late = unpaid.filter((i) => invoiceStatus(i, now) === "late");
  return [
    "Résumé de ton activité :",
    "",
    `• Clients : ${(customers || []).length}`,
    `• Ventes du mois : ${month.length}${month.length ? ` — facturé ${sumByCurrency(month, "totalAmount", fallback).join(" + ")}, encaissé ${sumByCurrency(month, "paidAmount", fallback).join(" + ")}` : ""}`,
    `• Factures impayées : ${unpaid.length} (${late.length} en retard)${unpaid.length ? ` — reste dû ${sumByCurrency(unpaid, "dueAmount", fallback).join(" + ")}` : ""}`,
    `• Produits à réapprovisionner : ${lowStock(products).length}`,
  ].join("\n");
}

const STOP = new Set(["les", "des", "pour", "une", "est", "que", "qui", "quel", "quels", "quelle", "quelles", "client", "clients", "facture", "factures", "envoie", "envoyer", "envoi", "renvoie", "mail", "email", "courriel", "mon", "mes", "son", "ses", "pas", "paye", "payer", "doit", "combien", "monsieur", "madame", "mme", "mr", "cree", "creer", "ajoute", "ajouter", "nouveau", "nouvelle", "situation", "infos", "info", "dossier", "fiche", "avec", "sur", "dans", "vente", "ventes", "commande", "commandes", "impaye", "impayee", "impayees", "retard", "relance", "relancer", "montre", "donne", "liste", "dernier", "derniere", "dernieres", "derniers", "aide", "stock", "produit", "produits", "resume", "bilan", "top", "meilleur", "meilleurs", "compte", "paiement", "paiements", "reglement", "encaisse", "encaisser", "enregistre", "enregistrer", "vends", "vendre", "facturer", "premier", "premiere", "deuxieme", "second", "tous", "toutes", "lui", "elle", "mois", "semaine", "annee", "hier", "aujourd", "depuis", "cette", "total", "totaux", "historique", "detail", "details", "quantite", "unites", "alerte", "alertes", "echeance", "echeances", "usd", "cdf", "eur", "dollar", "dollars", "franc", "francs", "euro", "euros", "janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre", "rappelle", "compare", "comparer", "evolution", "ont", "chez", "plus", "urgent", "recent", "recents", "regle", "reglee", "payee", "payees", "relances", "marque", "note"]);

/** Clients dont le nom correspond à un mot de la question. */
export function findCustomers(customers, q) {
  const words = norm(String(q || "").replace(/[^\s,;]+@[^\s,;]+/g, " ")).split(" ").filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
  if (!words.length) return [];
  return (customers || []).filter((c) => {
    const name = norm(`${c.username || ""} ${c.firstName || ""} ${c.lastName || ""}`).split(" ").filter(Boolean);
    return words.some((w) => name.some((n) => n === w || (w.length >= 4 && n.startsWith(w))));
  });
}

/** Factures citées par numéro (id ou n° de mémo) dans la question. */
export function findInvoicesByRef(invoices, q) {
  const tokens = String(q || "").split(/[\s,;:()]+/).map((t) => t.replace(/^#/, "").toLowerCase()).filter((t) => t.length >= 3);
  const compact = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return (invoices || []).filter((i) => tokens.some((t) => {
    const ct = compact(t);
    return ct.length >= 3 && (compact(i.id) === ct || (i.invoiceMemoNo && compact(i.invoiceMemoNo) === ct));
  }));
}

export function answerCustomer(matches, invoices, now = new Date(), fallback = "") {
  if (!matches.length) return null;
  return matches.slice(0, 5).map((c) => {
    const mine = (invoices || []).filter((i) => Number(i.customerId) === Number(c.id) && i.orderStatus !== "returned" && i.isHold !== "true");
    const unpaid = mine.filter((i) => ["late", "pending"].includes(invoiceStatus(i, now)));
    const parts = [`• ${customerName(c)}${c.email ? ` — ${c.email}` : ""}`];
    parts.push(`  ${plural(mine.length, "facture", "factures")} chargée(s)${mine.length ? `, facturé ${sumByCurrency(mine, "totalAmount", fallback).join(" + ")}` : ""}`);
    parts.push(unpaid.length ? `  ${plural(unpaid.length, "impayée", "impayées")} — reste dû ${sumByCurrency(unpaid, "dueAmount", fallback).join(" + ")}` : "  aucune facture impayée");
    return parts.join("\n");
  }).join("\n\n");
}

/* ---------- Saisie : e-mail, téléphone, nouveau client ---------- */

export function extractEmail(q) {
  const m = /[^\s,;<>()]+@[^\s,;<>()]+\.[^\s,;<>()]+/.exec(String(q || ""));
  return m ? m[0].replace(/[.]+$/, "") : null;
}

/** Téléphone international ; défaut RDC +243 ; null si non reconnaissable. */
export function normalizePhone(raw) {
  let s = String(raw || "").trim().replace(/[\s().-]/g, "");
  if (!s) return null;
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (s.startsWith("+")) return /^\+\d{8,15}$/.test(s) ? s : null;
  if (/^0\d{9}$/.test(s)) return `+243${s.slice(1)}`;
  if (/^\d{9}$/.test(s)) return `+243${s}`;
  return null;
}

/** { name, email, phoneRaw, phone, address } lus dans « crée le client Jean, email …, tél … ». */
export function parseNewCustomer(q) {
  let raw = String(q || "");
  const email = extractEmail(raw);
  if (email) raw = raw.replace(email, " ");
  let address = null;
  const am = /\badresse\s*:?\s*(.+)$/i.exec(raw);
  if (am) { address = am[1].trim().replace(/[.\s]+$/, "") || null; raw = raw.slice(0, am.index); }
  const pm = /(?:\+|00)?\d[\d\s().-]{6,}\d/.exec(raw);
  const phoneRaw = pm ? pm[0].trim() : null;
  if (pm) raw = raw.replace(pm[0], " ");
  const after = raw.replace(/^.*?\b(?:client|customer)\b\s*(?:nomm[ée]e?|appel[ée]e?|:)?\s*/i, "");
  const cut = after.split(/[,;]|\s(?:e-?mail|mail|courriel|t[ée]l[ée]?phone|t[ée]l|phone|num[ée]ro)\b/i)[0];
  const name = cut.replace(/^[\s:]+|[\s:.]+$/g, "").replace(/\s+/g, " ");
  return { name: name || null, email, phoneRaw, phone: phoneRaw ? normalizePhone(phoneRaw) : null, address };
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/* ---------- V2 : tolérance aux fautes, périodes, devise, ordinaux ---------- */

/** Distance de Levenshtein. */
export function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Mot ≥5 lettres à distance ≤1 d'un mot-clé (≤2 si le mot-clé fait ≥8 lettres). */
export function fuzzyEq(w, k) {
  if (w === k) return true;
  if (Math.min(w.length, k.length) < 5) return false;
  const max = k.length >= 8 ? 2 : 1;
  return Math.abs(w.length - k.length) <= max && lev(w, k) <= max;
}

/** `t` = texte normalisé (norm). Mot entier exact, ou approchant si ≥5 lettres. */
export function hasWord(t, kw) {
  const words = String(t).trim().split(" ");
  return words.includes(kw) || (kw.length >= 5 && words.some((w) => w.length >= 5 && fuzzyEq(w, kw)));
}

/** Mot-clé ou expression (sous-chaîne), avec tolérance aux fautes pour un mot seul de ≥5 lettres. */
export function hasKeyword(tPadded, k) {
  if (tPadded.includes(k)) return true;
  const kw = k.trim();
  if (kw.includes(" ") || kw.length < 5) return false;
  return hasWord(tPadded, kw);
}

const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const pad2 = (n) => String(n).padStart(2, "0");
export const isoDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const monthRange = (y, m) => ({ from: new Date(y, m, 1), to: new Date(y, m + 1, 0) });

/** Période citée dans la question → { from, to (inclus), label } ou null. */
export function parsePeriod(q, now = new Date()) {
  const raw = String(q || "").toLowerCase();
  const t = ` ${norm(q)} `;
  const today = dayStart(now);
  const dates = [];
  const dre = /(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/g;
  let m;
  while ((m = dre.exec(raw))) {
    const dd = Number(m[1]), mm = Number(m[2]);
    if (dd < 1 || dd > 31 || mm < 1 || mm > 12) continue;
    let yy = m[3] ? Number(m[3]) : today.getFullYear();
    if (yy < 100) yy += 2000;
    dates.push(new Date(yy, mm - 1, dd));
  }
  if (dates.length >= 2) return { from: dates[0], to: dates[1], label: `du ${fmtDay(dates[0])} au ${fmtDay(dates[1])}` };
  if (dates.length === 1) {
    if (/ (depuis|a partir|apres|du) /.test(t)) return { from: dates[0], to: today, label: `depuis le ${fmtDay(dates[0])}` };
    return { from: dates[0], to: dates[0], label: `le ${fmtDay(dates[0])}` };
  }
  if (t.includes(" aujourd hui ") || t.includes(" ce jour ")) return { from: today, to: today, label: "aujourd’hui" };
  if (/ hier /.test(t)) { const y = addDays(today, -1); return { from: y, to: y, label: "hier" }; }
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  if (/ semaine (derniere|passee|precedente) /.test(t)) return { from: addDays(monday, -7), to: addDays(monday, -1), label: "la semaine dernière" };
  if (/ (cette semaine|semaine en cours|semaine ci) /.test(t)) return { from: monday, to: addDays(monday, 6), label: "cette semaine" };
  if (/ (mois (dernier|passe|precedent)|dernier mois) /.test(t)) { const r = monthRange(today.getFullYear(), today.getMonth() - 1); return { ...r, label: "le mois dernier" }; }
  if (/ (annee (derniere|passee|precedente)) /.test(t)) return { from: new Date(today.getFullYear() - 1, 0, 1), to: new Date(today.getFullYear() - 1, 11, 31), label: String(today.getFullYear() - 1) };
  if (/ (cette annee|annee en cours|annee ci) /.test(t)) return { from: new Date(today.getFullYear(), 0, 1), to: new Date(today.getFullYear(), 11, 31), label: `l’année ${today.getFullYear()}` };
  if (/ (ce mois|mois en cours|mois ci) /.test(t)) { const r = monthRange(today.getFullYear(), today.getMonth()); return { ...r, label: "ce mois" }; }
  const mi = MONTHS.findIndex((mn) => new RegExp(` (en|de|du|d|pour|fin|debut|depuis|mois) ${mn} `).test(t) || (mn.length >= 7 && hasWord(t, mn)));
  if (mi >= 0) {
    const ym = /\b(20\d{2})\b/.exec(t);
    let y = ym ? Number(ym[1]) : today.getFullYear();
    if (!ym && mi > today.getMonth()) y -= 1;
    return { ...monthRange(y, mi), label: `${MONTHS[mi]} ${y}` };
  }
  return null;
}

export function inPeriod(v, p) {
  const d = parseDay(v);
  return !!d && d >= p.from && d <= p.to;
}

/** Devise citée dans la question : USD / CDF / EUR / null. */
export function currencyFilter(q) {
  const t = ` ${norm(q)} `;
  const raw = String(q || "");
  if (/ (usd|dollar|dollars) /.test(t) || raw.includes("$")) return "USD";
  if (/ (cdf|franc|francs|fc) /.test(t)) return "CDF";
  if (/ (eur|euro|euros) /.test(t) || raw.includes("€")) return "EUR";
  return null;
}

export function curKey(inv, fallback) {
  const code = String(inv?.currencyCode || inv?.currency?.currencyName || "").toUpperCase().trim();
  if (["USD", "CDF", "EUR"].includes(code)) return code;
  const s = symOf(inv, fallback).toUpperCase().replace(/\s/g, "");
  if (["$", "US$", "USD"].includes(s)) return "USD";
  if (["FC", "CDF", "FRANCCONGOLAIS"].includes(s)) return "CDF";
  if (["€", "EUR", "EURO"].includes(s)) return "EUR";
  return s || code;
}

/** Rang cité (« le premier », « le 2e »…) → index 0-based ou null. */
export function ordinalIndex(q) {
  const t = ` ${norm(q)} `;
  const map = [
    [0, / (premier|premiere|1er|1ere|1e|1eme) /],
    [1, / (deuxieme|second|seconde|2e|2eme|2nd) /],
    [2, / (troisieme|3e|3eme) /],
    [3, / (quatrieme|4e|4eme) /],
    [4, / (cinquieme|5e|5eme) /],
  ];
  const hit = map.find(([, re]) => re.test(t));
  return hit ? hit[0] : null;
}

const PRONOUN_RE = / (lui|elle|celui ci|celle ci|ce client|cette facture|sa facture|son|sa|ses|leur) /;
const PRONOUN_END = / (relance|relancez|relancer|envoie|envoyer|renvoie|rappelle|enregistre|marque|note|paiement|payee) (le|la|les) $/;
const hasPronoun = (t) => PRONOUN_RE.test(t) || PRONOUN_END.test(t);
const CUST_PRONOUN = / (lui|elle|ses|son|sa|ce client) /;
const ALL_RE = / (tous|toutes|l ensemble|chacun|chacune) /;
const isQuestion = (t) => / (quel|quels|quelle|quelles|qui|combien|est ce|que|ou|comment|pourquoi|a t|ont ils|y a t) /.test(t.slice(0, 16));

const live = (i) => i?.orderStatus !== "returned" && i?.isHold !== "true";

/* ---------- V2 : lectures supplémentaires (fonctions pures) ---------- */

/** Totaux par devise : facturé / encaissé / reste dû (jamais mélangés). */
export function answerTotals(invoices, label = "", fallback = "") {
  const rows = (invoices || []).filter(live);
  if (!rows.length) return `Aucune vente${label}.`;
  const groups = new Map();
  for (const i of rows) {
    const s = symOf(i, fallback);
    const g = groups.get(s) || [];
    g.push(i);
    groups.set(s, g);
  }
  const lines = [...groups.entries()].map(([s, g]) => `• ${s || "devise ?"} : ${plural(g.length, "facture", "factures")} — facturé ${sumByCurrency(g, "totalAmount", fallback)[0]}, encaissé ${sumByCurrency(g, "paidAmount", fallback)[0]}, reste dû ${sumByCurrency(g, "dueAmount", fallback)[0]}`);
  return `Totaux${label} (par devise, sans conversion) :\n\n${lines.join("\n")}`;
}

/** Ce mois vs mois précédent, par devise (écart en montant, jamais converti). */
export function answerCompare(invoices, now = new Date(), fallback = "") {
  const cur = monthRange(now.getFullYear(), now.getMonth());
  const prev = monthRange(now.getFullYear(), now.getMonth() - 1);
  const rows = (invoices || []).filter(live);
  const syms = [...new Set(rows.map((i) => symOf(i, fallback)))];
  if (!rows.length) return "Pas encore de ventes à comparer.";
  const lines = syms.map((s) => {
    const a = rows.filter((i) => symOf(i, fallback) === s && inPeriod(i.date, cur));
    const b = rows.filter((i) => symOf(i, fallback) === s && inPeriod(i.date, prev));
    const ta = a.reduce((x, i) => x + Number(i.totalAmount || 0), 0);
    const tb = b.reduce((x, i) => x + Number(i.totalAmount || 0), 0);
    const diff = ta - tb;
    const trend = diff === 0 ? "identique" : diff > 0 ? `en hausse de ${money(diff, s)}` : `en baisse de ${money(-diff, s)}`;
    return `• ${s || "devise ?"} : ce mois ${money(ta, s)} (${plural(a.length, "facture", "factures")}) · mois dernier ${money(tb, s)} (${plural(b.length, "facture", "factures")}) → ${trend}`;
  });
  return `Ce mois par rapport au mois dernier (facturé) :\n\n${lines.join("\n")}`;
}

/** Plus gros restes dus par client, une liste par devise. */
export function debtors(invoices, customers, now = new Date(), fallback = "", n = 6) {
  const byId = customersById(customers);
  const groups = new Map();
  for (const i of unpaidInvoices(invoices, now)) {
    const s = symOf(i, fallback);
    const name = invoiceCustomerName(i, byId);
    const g = groups.get(s) || new Map();
    const cur = g.get(name) || { due: 0, count: 0 };
    cur.due += Number(i.dueAmount || 0);
    cur.count += 1;
    g.set(name, cur);
    groups.set(s, g);
  }
  return [...groups.entries()].map(([sym, g]) => ({ sym, rows: [...g.entries()].sort((a, b) => b[1].due - a[1].due).slice(0, n) }));
}

export function answerDebtors(invoices, customers, now = new Date(), fallback = "") {
  const groups = debtors(invoices, customers, now, fallback);
  if (!groups.length) return "Personne ne te doit rien dans les factures chargées. 👍";
  const blocks = groups.map((g) => `En ${g.sym || "devise ?"} :\n${g.rows.map(([name, v], idx) => `${idx + 1}. ${name} — reste dû ${money(v.due, g.sym)} (${plural(v.count, "facture", "factures")})`).join("\n")}`);
  return `Qui te doit le plus (par devise) :\n\n${blocks.join("\n\n")}`;
}

/** Factures impayées dont l'échéance tombe dans la période (défaut : 7 prochains jours). */
export function dueSoon(invoices, now = new Date(), period = null) {
  const today = dayStart(now);
  const p = period || { from: today, to: addDays(today, 7) };
  return unpaidInvoices(invoices, now).filter((i) => inPeriod(i.dueDate, p)).sort((a, b) => (parseDay(a.dueDate)?.getTime() || 0) - (parseDay(b.dueDate)?.getTime() || 0));
}

export function answerDueSoon(list, customers, label, fallback = "") {
  if (!list.length) return `Aucune facture impayée n’arrive à échéance ${label}.`;
  const byId = customersById(customers);
  const lines = list.slice(0, 15).map((i) => `• ${fmtDay(i.dueDate)} — ${i.id} — ${invoiceCustomerName(i, byId)} : reste ${money(i.dueAmount, symOf(i, fallback))}`);
  return `${plural(list.length, "facture arrive", "factures arrivent")} à échéance ${label} — reste dû ${sumByCurrency(list, "dueAmount", fallback).join(" + ")} :\n\n${lines.join("\n")}`;
}

export function answerHistory(label, customerNames, rows, customers, now = new Date(), fallback = "") {
  const list = (rows || []).filter(live).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (!list.length) return `Aucune facture${label}${customerNames ? ` pour ${customerNames}` : ""}.`;
  const byId = customersById(customers);
  const lines = list.slice(0, 12).map((i) => `• ${fmtDay(i.date)} — ${i.id}${customerNames ? "" : ` — ${invoiceCustomerName(i, byId)}`} : ${money(i.totalAmount, symOf(i, fallback))} (${STATUS_FR[invoiceStatus(i, now)]}${Number(i.dueAmount) > 0 ? `, reste ${money(i.dueAmount, symOf(i, fallback))}` : ""})`);
  const more = list.length > 12 ? `\n… et ${list.length - 12} autre(s).` : "";
  return `${customerNames ? `Historique de ${customerNames}` : "Factures"}${label} — ${plural(list.length, "facture", "factures")}, facturé ${sumByCurrency(list, "totalAmount", fallback).join(" + ")} :\n\n${lines.join("\n")}${more}`;
}

export function answerInvoice(inv, customers, now = new Date(), fallback = "") {
  const byId = customersById(customers);
  const sym = symOf(inv, fallback);
  return [
    `Facture ${inv.id} du ${fmtDay(inv.date)} — ${invoiceCustomerName(inv, byId)}`,
    `• Montant : ${money(inv.totalAmount, sym)}`,
    `• Encaissé : ${money(inv.paidAmount, sym)}`,
    `• Reste dû : ${money(inv.dueAmount, sym)}`,
    `• Statut : ${STATUS_FR[invoiceStatus(inv, now)]}${inv.dueDate ? ` (échéance ${fmtDay(inv.dueDate)})` : ""}`,
  ].join("\n");
}

export function answerAlerts(invoices, customers, products, now = new Date(), fallback = "") {
  const unpaid = unpaidInvoices(invoices, now);
  const late = unpaid.filter((i) => invoiceStatus(i, now) === "late");
  const soon = dueSoon(invoices, now);
  const low = lowStock(products);
  const out = (products || []).filter((p) => String(p?.status ?? "true") !== "false" && Number(p.productQuantity ?? 0) <= 0);
  const lines = [];
  if (late.length) lines.push(`• ${plural(late.length, "facture en retard", "factures en retard")} — reste dû ${sumByCurrency(late, "dueAmount", fallback).join(" + ")}`);
  if (soon.length) lines.push(`• ${plural(soon.length, "facture arrive", "factures arrivent")} à échéance dans les 7 jours — ${sumByCurrency(soon, "dueAmount", fallback).join(" + ")}`);
  if (out.length) lines.push(`• ${plural(out.length, "produit en rupture", "produits en rupture")} : ${out.slice(0, 5).map((p) => p.name).join(", ")}`);
  if (low.length > out.length) lines.push(`• ${plural(low.length - out.length, "produit sous son seuil", "produits sous leur seuil")} de réapprovisionnement`);
  const d = debtors(invoices, customers, now, fallback, 1);
  if (d.length) lines.push(`• Plus gros débiteur : ${d.map((g) => `${g.rows[0][0]} (${money(g.rows[0][1].due, g.sym)})`).join(" ; ")}`);
  return lines.length ? `À surveiller :\n\n${lines.join("\n")}` : "Rien d’urgent à signaler : aucune facture en retard ni stock critique. 👍";
}

/* ---------- V2 : vente simple (produits existants) ---------- */

const norm2 = (s) => String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9,. ]+/g, " ").replace(/(?<!\d)[.,]|[.,](?!\d)/g, " ").replace(/\s+/g, " ").trim();
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Produits cités (nom exact ou approchant) + quantité : [{ product, qty|null }]. */
export function parseSaleLines(products, q) {
  const text = ` ${norm2(q)} `;
  const words = text.trim().split(" ");
  const found = [];
  for (const p of products || []) {
    if (String(p?.status ?? "true") === "false") continue;
    const name = norm2(p.name);
    if (!name || name.length < 3) continue;
    let token = null;
    if (text.includes(` ${name} `) || text.includes(` ${name}s `)) token = name;
    else if (!name.includes(" ") && name.length >= 5) token = words.find((w) => w.length >= 5 && fuzzyEq(w, name)) || null;
    if (token) found.push({ product: p, token, name });
  }
  // « Riz » et « Riz basmati » : on garde le plus long quand l'un contient l'autre.
  const kept = found.filter((a) => !found.some((b) => b !== a && b.name.length > a.name.length && b.name.includes(a.name)));
  return kept.map(({ product, token }) => {
    const tk = reEsc(token);
    const num = "(\\d+(?:[.,]\\d+)?)";
    const before = new RegExp(`${num}\\s*(?:x|fois|kg|sacs?|unites?|pieces?|cartons?|bouteilles?|boites?)?\\s*(?:de |d |du |des |de la |de l )?${tk}`).exec(text);
    const after = new RegExp(`${tk}s?\\s*(?:x|:|=)\\s*${num}`).exec(text);
    const raw = before?.[1] ?? after?.[1] ?? null;
    const qty = raw == null ? null : Number(raw.replace(",", "."));
    return { product, qty: Number.isFinite(qty) && qty > 0 ? qty : null };
  });
}

/** Payload identique à AddSale.jsx (onFormSubmit) : lignes, tva du produit, 14 jours d'échéance, aucun paiement. */
export function buildSalePayload(customerId, lines, now = new Date()) {
  const today = dayStart(now);
  return {
    date: isoDay(today),
    customerId,
    saleInvoiceProduct: lines.map(({ product, qty }) => ({
      productId: product.id,
      productQuantity: qty,
      productUnitSalePrice: parseFloat(product.productSalePrice) || 0,
      tax: parseFloat(product.productVat?.percentage) || 0,
      productDiscount: 0,
    })),
    paidAmount: [],
    dueDate: isoDay(addDays(today, 14)),
  };
}

export const HELP = [
  "Je lis tes données NGOLU en direct (lecture seule). Je comprends les fautes de frappe, la dictée vocale et « oui » / « non » pour confirmer.",
  "",
  "Lectures :",
  "• impayés : « factures impayées en novembre », « impayés en dollars », « qui me doit le plus ? »,",
  "• ventes : « dernières ventes », « chiffre d’affaires ce mois », « compare avec le mois dernier »,",
  "• échéances : « factures à échéance cette semaine », alertes : « qu’est-ce qui est urgent ? »,",
  "• stock bas, meilleurs clients, résumé du mois,",
  "• un client : « Mukendi », « historique de Mukendi depuis le 01/12 », puis « et lui ? », « le premier », « le 2e ».",
  "",
  "Actions (toujours après ton « Confirmer ») :",
  "• envoyer une facture : « envoie la facture SI-123 » ou « envoie la facture à Mukendi »,",
  "• relancer par e-mail : « relance Mukendi », « relance-le », « relance tous » (une confirmation par facture),",
  "• créer une vente : « vends 3 Riz et 2 Huile à Mukendi » (produits existants),",
  "• créer un client : « crée le client Jean Mukendi, email jean@exemple.com, tél 0812345678 »,",
  "• paiement : « enregistre le paiement de la facture SI-123 » → je t’ouvre la facture (l’écran gère l’écriture comptable).",
  "",
  "Pour une correction ou une suppression, utilise l’écran correspondant.",
].join("\n");

/* ---------- Routage des questions ---------- */

export const INTENTS = [
  { id: "help", k: ["aide", "que peux", "que sais", "tu fais quoi", "help", "comment ca marche", "tu sais faire", "quoi faire", "fonctionnalite", "exemples"] },
  { id: "alerts", k: ["alerte", "urgent", "urgence", "a surveiller", "quoi de neuf", "anomalie", "attention a", "qu est ce qui ne va pas", "points d attention"] },
  { id: "compare", k: ["compar", "par rapport", "evolution", "progression", "mieux que", "baisse", "hausse", "mois precedent vs"] },
  { id: "debtors", k: ["qui me doit", "qui nous doit", "plus gros impaye", "plus gros debiteur", "plus grosse dette", "mauvais payeur", "mauvais payeurs", "me doit le plus", "doit le plus", "debiteur", "plus en retard"] },
  { id: "dueSoon", k: ["echeance", "echoit", "echoient", "a venir", "bientot", "prochaines factures", "a encaisser", "arrivent a terme"] },
  { id: "lowStock", k: ["stock", "rupture", "reappro", "inventaire", "manque de produit", "plus de stock", "epuise", "a commander", "a racheter", "presque fini", "quantite restante", "reste en stock"] },
  { id: "totals", k: ["chiffre d affaires", "ca du", "total factur", "total des ventes", "combien j ai vendu", "combien on a vendu", "combien j ai encaisse", "encaisse", "encaissement", "recette", "revenus", "totaux", "total de"] },
  { id: "unpaid", k: ["impaye", "retard", "arriere", "doivent", "pas paye", "non paye", "relancer", "relance", "a payer", "reste du", "pas encore paye", "n ont pas paye", "n a pas paye", "non regle", "non solde", "recouvrement", "creance", "en souffrance", "factures ouvertes", "reste a payer", "dettes clients"] },
  { id: "top", k: ["top ", "meilleur", "plus gros", "classement", "meilleurs clients", "gros client", "qui achete le plus", "qui m achete le plus", "plus fideles", "clients principaux"] },
  { id: "summary", k: ["resume", "bilan", "activite", "tableau de bord", "dashboard", "apercu", "statistique", "combien de client", "vue d ensemble", "en resume", "point sur", "comment va", "chiffres", "stats"] },
  { id: "history", k: ["historique", "ses factures", "ses ventes", "ses commandes", "factures de", "ventes de", "commandes de", "achats de", "a achete", "qu a achete"] },
  { id: "recent", k: ["vente", "commande", "recent", "derniere facture", "dernieres factures", "liste des factures", "liste des ventes", "mes factures", "derniers achats", "factures"] },
];

const V = (t, ...kws) => kws.some((k) => hasWord(t, k));

const ACTION_RULES = [
  { id: "createCustomer", test: (t) => /\b(cree|creer|creez|ajoute|ajouter|enregistre|enregistrer|nouveau|nouvelle)\s+(le |un |une |ce |cette |mon |notre )?(nouveau |nouvelle )?client\b/.test(t) },
  {
    id: "pay",
    test: (t) => !isQuestion(t) && ((V(t, "enregistre", "enregistrer", "encaisse", "encaisser", "saisis", "saisir", "note", "noter", "marque", "marquer", "comptabilise", "ajoute", "ajouter", "fais", "faire") && V(t, "paiement", "reglement", "paye", "payee", "regle", "reglee", "versement", "acompte", "encaissement")) || / (a|ont|vient de|viennent de) (paye|regle|verse|solde) /.test(t)),
  },
  {
    id: "remind",
    test: (t) => !isQuestion(t) && (V(t, "relance", "relances", "relancez", "rappelle", "rappelez") || (V(t, "relancer") && / (tous|toutes|le|la|lui|elle|facture|factures) /.test(t))),
  },
  { id: "sendInvoice", test: (t) => V(t, "envoi", "envoie", "envoies", "envoyer", "envoyez", "renvoie", "renvoyer", "transmets", "transmettre", "mail", "email", "courriel") && V(t, "facture", "factures", "invoice") },
  {
    id: "createSale",
    test: (t) => !isQuestion(t) && ((V(t, "cree", "creer", "creez", "ajoute", "ajouter", "enregistre", "enregistrer", "nouvelle", "nouveau", "saisis", "saisir", "emets", "emettre", "genere", "generer") && V(t, "vente", "facture", "commande")) || / (fais|faire) (moi )?(une|un) (vente|facture|commande) /.test(t) || / (vends|vendre|facturer) /.test(t)),
  },
  { id: "createCustomer", test: (t) => V(t, "cree", "creer", "creez", "ajoute", "ajouter", "enregistre", "enregistrer", "nouveau", "nouvelle") && V(t, "client") },
];

export function detectIntent(q) {
  const t = ` ${norm(q)} `;
  const action = ACTION_RULES.find((r) => r.test(t));
  if (action) return action.id;
  const hit = INTENTS.find((i) => i.k.some((k) => hasKeyword(t, k)));
  return hit ? hit.id : null;
}

const READ_INTENTS = new Set(["unpaid", "recent", "top", "summary", "totals", "compare", "debtors", "dueSoon", "history", "lowStock", "alerts"]);

const nav = (label, go) => ({ label, go, ghost: true });
const withNav = (text, ...navs) => ({ text, actions: navs });
const prefixed = (prefix, res) => (typeof res === "string" ? `${prefix}\n\n${res}` : { ...res, text: `${prefix}\n\n${res.text}` });

/**
 * Fabrique la fonction de réponse. `api` (injecté, construit dans aiAssistant.jsx) :
 *   invoices(), invoice(id), customers(), products(), setting(),
 *   createCustomer(payload), sendInvoice(sale, { receiverEmail, subject, body }), createSale(payload).
 */
export function createCrmResponder(api, { now = () => new Date(), ttlMs = 60_000 } = {}) {
  const cache = new Map();
  const load = async (key, fn) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    const data = await fn();
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  const invoices = () => load("invoices", async () => listFrom(await api.invoices(), "getAllSaleInvoice"));
  const customers = () => load("customers", async () => listFrom(await api.customers(), "getAllCustomer", "customers", "allCustomer"));
  const products = () => load("products", async () => listFrom(await api.products(), "getAllProduct", "products"));
  const fallbackSym = async () => {
    const s = await load("setting", () => api.setting().catch(() => null));
    return decodeSym(s?.currency?.currencySymbol || s?.data?.currency?.currencySymbol || "");
  };
  const loadAll = () => Promise.all([invoices(), customers(), fallbackSym()]);

  // Mémoire de conversation : dernière entité citée et dernière liste affichée.
  const mem = { customer: null, invoice: null, list: [], lastIntent: null };

  const cancel = { label: "Annuler", ghost: true, run: () => "Annulé : rien n’a été fait." };
  const stop = { label: "Arrêter", ghost: true, run: () => "D’accord, j’arrête là. Rien d’autre n’est envoyé." };

  /** Filtres lus dans la question : période, devise, client(s). */
  function scope(q, invs, custs, fb, { byCustomer = true, usePeriod = true } = {}) {
    const period = parsePeriod(q, now());
    const cur = currencyFilter(q);
    let rows = invs;
    if (period && usePeriod) rows = rows.filter((i) => inPeriod(i.date, period));
    if (cur) rows = rows.filter((i) => curKey(i, fb) === cur);
    let cm = [];
    if (byCustomer) {
      cm = findCustomers(custs, q);
      if (!cm.length && CUST_PRONOUN.test(` ${norm(q)} `) && mem.customer) cm = [mem.customer];
      if (cm.length) {
        const ids = new Set(cm.map((c) => Number(c.id)));
        rows = rows.filter((i) => ids.has(Number(i.customerId)));
        if (cm.length === 1) mem.customer = cm[0];
      }
    }
    const parts = [period?.label, cur, cm.length ? cm.slice(0, 3).map(customerName).join(", ") : null].filter(Boolean);
    return { rows, period, cur, customers: cm, label: parts.length ? ` (${parts.join(" · ")})` : "" };
  }

  /** Cible(s) d'une action : numéro de facture, rang, nom de client, pronom, « tous ». */
  function pickTargets(q, invs, custs, { unpaidOnly = false } = {}) {
    const t = ` ${norm(q)} `;
    const ok = (i) => live(i) && (!unpaidOnly || ["late", "pending"].includes(invoiceStatus(i, now())));
    const refs = findInvoicesByRef(invs, q);
    if (refs.length) return { hits: refs.filter(ok), explicit: true, refMissing: refs.filter((i) => !ok(i)) };
    const oi = ordinalIndex(q);
    if (oi != null && mem.list.length) {
      const inv = mem.list[oi];
      return inv ? { hits: ok(inv) ? [inv] : [], explicit: true, refMissing: ok(inv) ? [] : [inv] } : { error: `Ma dernière liste n’a que ${plural(mem.list.length, "élément", "éléments")}.` };
    }
    const cm = findCustomers(custs, q);
    if (cm.length > 1) return { error: `Plusieurs clients correspondent. Précise le nom complet :\n\n${cm.slice(0, 6).map((c) => `• ${customerName(c)}`).join("\n")}` };
    if (cm.length === 1) {
      mem.customer = cm[0];
      return { hits: invs.filter((i) => Number(i.customerId) === Number(cm[0].id) && ok(i)), customer: cm[0], explicit: true };
    }
    if (ALL_RE.test(t)) {
      const base = mem.list.length ? mem.list : unpaidInvoices(invs, now());
      return { hits: base.filter(ok), all: true, explicit: true };
    }
    if (hasPronoun(t)) {
      if (mem.invoice && !CUST_PRONOUN.test(t)) return { hits: ok(mem.invoice) ? [mem.invoice] : [], explicit: true, refMissing: ok(mem.invoice) ? [] : [mem.invoice] };
      if (mem.customer) return { hits: invs.filter((i) => Number(i.customerId) === Number(mem.customer.id) && ok(i)), customer: mem.customer, explicit: true };
      if (mem.invoice) return { hits: ok(mem.invoice) ? [mem.invoice] : [], explicit: true };
    }
    return { hits: [], explicit: false };
  }

  /** Prépare l'e-mail d'une facture (même lecture que l'écran avant envoi). */
  async function composeEmail(inv, kind, typed, byId, fb) {
    if (kind === "remind" && !(Number(inv.dueAmount || 0) > 0)) return { error: "déjà payée, rien à relancer" };
    const sale = await api.invoice(inv.id);
    const single = sale?.singleSaleInvoice || {};
    const cust = single.customer || byId.get(Number(inv.customerId)) || {};
    const to = typed || cust.email || null;
    const sym = decodeSym(single.currency?.currencySymbol) || symOf(inv, fb);
    const name = cust.username || invoiceCustomerName(inv, byId);
    if (!to) return { error: `le client ${invoiceCustomerName(inv, byId)} n’a pas d’adresse e-mail`, noEmail: true };
    const subject = kind === "remind" ? `Relance — facture #${single.id || inv.id}` : `Votre facture #${single.id || inv.id}`;
    const body = kind === "remind"
      ? `<div>Bonjour <strong>${esc(name)}</strong>,</div><div>Sauf erreur de notre part, la facture #${esc(single.id || inv.id)} du ${esc(fmtDay(inv.date))} reste impayée : reste dû <strong>${esc(money(inv.dueAmount, sym))}</strong>${inv.dueDate ? ` (échéance ${esc(fmtDay(inv.dueDate))})` : ""}.</div><div>Merci de procéder au règlement. Vous trouverez la facture ci-jointe.</div>`
      : `<div>Bonjour <strong>${esc(name)}</strong>,</div><div>Veuillez trouver votre facture ci-jointe.</div>`;
    return { sale, to, sym, subject, body };
  }

  /**
   * Propose l'envoi de la facture queue[pos] ; en lot, chaque envoi = une confirmation unitaire,
   * la suivante n'est proposée qu'après la décision sur la précédente.
   */
  async function proposeEmail(kind, queue, pos, { typed = null, notes = [], sent = 0 } = {}) {
    const [, custs, fb] = await loadAll();
    const byId = customersById(custs);
    const batch = queue.length > 1;
    let p = pos;
    const skipped = [...notes];
    while (p < queue.length) {
      const inv = queue[p];
      const c = await composeEmail(inv, kind, p === 0 ? typed : null, byId, fb);
      if (c.error) {
        if (!batch) {
          return c.noEmail
            ? `Le client ${invoiceCustomerName(inv, byId)} n’a pas d’adresse e-mail. Ajoute-la dans ta phrase (« ${kind === "remind" ? "relance" : "envoie"} la facture ${inv.id} à nom@exemple.com ») ou envoie depuis l’écran Factures.`
            : `Facture ${inv.id} : ${c.error}.`;
        }
        skipped.push(`• ${inv.id} ignorée : ${c.error}.`);
        p += 1;
        continue;
      }
      mem.invoice = inv;
      const head = kind === "remind" ? "Je vais envoyer cette relance par e-mail (facture en PDF jointe) :" : "Je vais envoyer cette facture par e-mail (PDF en pièce jointe) :";
      const text = [
        skipped.length ? `${skipped.join("\n")}\n` : null,
        batch ? `Relance ${p + 1}/${queue.length}` : null,
        head,
        `• Facture : ${inv.id} du ${fmtDay(inv.date)}`,
        `• Client : ${invoiceCustomerName(inv, byId)}`,
        `• Montant : ${money(inv.totalAmount, c.sym)}${Number(inv.dueAmount) > 0 ? ` (reste dû ${money(inv.dueAmount, c.sym)})` : " (payée)"}`,
        `• À : ${c.to}`,
        `• Objet : ${c.subject}`,
        "",
        "Je confirme l’envoi ?",
      ].filter((x) => x !== null).join("\n");
      const actions = [{
        label: "Confirmer l’envoi",
        run: async () => {
          await api.sendInvoice(c.sale, { receiverEmail: c.to, subject: c.subject, body: c.body });
          cache.clear();
          const okTxt = `${kind === "remind" ? "Relance" : "Facture"} ${inv.id} envoyée à ${c.to}. ✅`;
          if (!batch) return okTxt;
          const next = await proposeEmail(kind, queue, p + 1, { sent: sent + 1 });
          return prefixed(okTxt, next);
        },
      }];
      if (batch) {
        actions.push({
          label: "Passer",
          run: async () => {
            const next = await proposeEmail(kind, queue, p + 1, { sent, notes: [`• ${inv.id} passée.`] });
            return next;
          },
        });
        actions.push(stop);
      } else actions.push(cancel);
      return { text, actions };
    }
    const tail = `${plural(sent, "e-mail envoyé", "e-mails envoyés")} au total.`;
    return skipped.length ? `${skipped.join("\n")}\n\n${tail}` : tail;
  }

  async function emailFlow(q, kind) {
    const [invs, custs] = await Promise.all([invoices(), customers()]);
    const byId = customersById(custs);
    const r = pickTargets(q, invs, custs, { unpaidOnly: kind === "remind" });
    if (r.error) return r.error;
    if (!r.hits.length && r.refMissing?.length) return `La facture ${r.refMissing[0].id} est déjà payée (ou annulée) : rien à relancer.`;
    if (!r.hits.length && r.customer) return `Je ne trouve aucune facture ${kind === "remind" ? "impayée " : ""}pour ${customerName(r.customer)}.`;
    if (!r.hits.length) {
      if (kind === "remind") {
        const fb = await fallbackSym();
        const list = unpaidInvoices(invs, now()).slice(0, 10);
        if (!list.length) return "Aucune facture impayée à relancer. 👍";
        mem.list = list;
        return withNav(`Quelle facture relancer ? Cite le numéro, le nom du client, « le premier » ou « tous » :\n\n${list.map((i) => `• ${i.id} — ${invoiceCustomerName(i, byId)} : reste ${money(i.dueAmount, symOf(i, fb))}`).join("\n")}`, nav("Ouvrir l’écran Factures", "/admin/sale"));
      }
      return "Quelle facture ? Cite son numéro ou le nom du client. Exemple : « envoie la facture SI-123 » ou « envoie la facture à Mukendi ».";
    }
    let hits = r.hits;
    if (r.all || (kind === "remind" && r.customer && hits.length > 1 && ALL_RE.test(` ${norm(q)} `))) {
      if (/ retard /.test(` ${norm(q)} `)) hits = hits.filter((i) => invoiceStatus(i, now()) === "late");
      hits = hits.slice(0, 20);
      if (!hits.length) return "Aucune facture correspondante à relancer.";
      if (kind !== "remind") return "Pour envoyer plusieurs factures, cite-les une par une (je te demande une confirmation par facture).";
      return proposeEmail(kind, hits, 0, {});
    }
    if (hits.length > 1) {
      const fb = await fallbackSym();
      const list = recentInvoices(hits, 8);
      mem.list = list;
      return `Plusieurs factures correspondent. Cite le numéro (ou « le premier », « le 2e ») — ou écris « tous » pour une confirmation par facture :\n\n${list.map((i) => `• ${i.id} — ${fmtDay(i.date)} — ${invoiceCustomerName(i, byId)} : ${money(i.totalAmount, symOf(i, fb))}${Number(i.dueAmount) > 0 ? ` (reste ${money(i.dueAmount, symOf(i, fb))})` : ""}`).join("\n")}`;
    }
    return proposeEmail(kind, hits, 0, { typed: extractEmail(q) });
  }

  /** Paiement : l'écran passe par un endpoint générique sans écriture comptable ni reste dû → navigation. */
  async function payFlow(q) {
    const [invs, custs] = await Promise.all([invoices(), customers()]);
    const byId = customersById(custs);
    const r = pickTargets(q, invs, custs, { unpaidOnly: true });
    if (r.error) return r.error;
    if (!r.hits.length && r.refMissing?.length) return `La facture ${r.refMissing[0].id} est déjà payée : rien à enregistrer.`;
    if (!r.hits.length) return "Quelle facture a été payée ? Cite son numéro ou le nom du client. Exemple : « enregistre le paiement de la facture SI-123 ».";
    if (r.hits.length > 1) {
      const fb = await fallbackSym();
      const list = unpaidInvoices(r.hits, now()).slice(0, 8);
      mem.list = list;
      return `Plusieurs factures impayées. Cite le numéro (ou « le premier ») :\n\n${list.map((i) => `• ${i.id} — ${invoiceCustomerName(i, byId)} : reste ${money(i.dueAmount, symOf(i, fb))}`).join("\n")}`;
    }
    const inv = r.hits[0];
    mem.invoice = inv;
    const fb = await fallbackSym();
    return {
      text: [
        `Facture ${inv.id} — ${invoiceCustomerName(inv, byId)} : reste dû ${money(inv.dueAmount, symOf(inv, fb))}.`,
        "L’enregistrement d’un paiement (écriture comptable et reste dû) se fait sur la facture elle-même, via le menu « Make a payment » : je ne le fais pas à ta place.",
        "",
        "Je t’ouvre la facture ?",
      ].join("\n"),
      actions: [{ label: "Ouvrir la facture", go: `/admin/sale/${encodeURIComponent(inv.id)}`, goText: "J’ouvre la facture : menu « Make a payment »." }, cancel],
    };
  }

  async function createSaleFlow(q) {
    const example = "Exemple : « vends 3 Riz et 2 Huile à Mukendi ».";
    const [custs, prods] = await Promise.all([customers(), products()]);
    const nav2 = nav("Ouvrir « Nouvelle facture »", "/admin/sale/add");
    const cm = findCustomers(custs, q);
    const lines = parseSaleLines(prods, q);
    if (!lines.length) return withNav(`Quels produits ? Cite des produits existants avec leur quantité. ${example}`, nav2);
    const noQty = lines.filter((l) => l.qty == null);
    if (noQty.length) return `Quelle quantité pour ${noQty.map((l) => l.product.name).join(", ")} ? ${example}`;
    let customer = cm.length === 1 ? cm[0] : null;
    if (!customer && !cm.length && CUST_PRONOUN.test(` ${norm(q)} `) && mem.customer) customer = mem.customer;
    if (cm.length > 1) return `Plusieurs clients correspondent. Précise le nom complet :\n\n${cm.slice(0, 6).map((c) => `• ${customerName(c)}`).join("\n")}`;
    if (!customer) return `Pour quel client ? ${example}`;
    if (lines.length > 6) return withNav("Pour une vente de plus de 6 produits, utilise l’écran « Nouvelle facture ».", nav2);
    const bad = lines.find((l) => !(Number(l.product.productSalePrice) >= 0) || l.product.productSalePrice == null);
    if (bad) return withNav(`Le produit ${bad.product.name} n’a pas de prix de vente : utilise l’écran « Nouvelle facture ».`, nav2);
    const fb = await fallbackSym();
    const payload = buildSalePayload(customer.id, lines, now());
    const recap = lines.map((l) => {
      const pr = parseFloat(l.product.productSalePrice) || 0;
      const vat = parseFloat(l.product.productVat?.percentage) || 0;
      const stock = Number(l.product.productQuantity);
      const warn = Number.isFinite(stock) && l.qty > stock ? ` ⚠ stock ${stock}` : "";
      return `• ${l.qty} × ${l.product.name} à ${money(pr, fb)}${vat ? ` (TVA ${vat} %)` : ""}${warn}`;
    });
    const text = [
      "Je vais créer cette vente (facture à échéance 14 jours, aucun paiement enregistré) :",
      `• Client : ${customerName(customer)}`,
      ...recap,
      `• Date : ${fmtDay(payload.date)} · échéance ${fmtDay(payload.dueDate)}`,
      "• Devise : celle de l’application ; totaux et taxes calculés par le serveur.",
      "",
      "Je confirme ?",
    ].join("\n");
    return {
      text,
      actions: [{
        label: "Créer la vente",
        run: async () => {
          const res = await api.createSale(payload);
          cache.clear();
          const id = res?.createdInvoice?.id || res?.data?.createdInvoice?.id || res?.id;
          mem.customer = customer;
          return id
            ? { text: `Vente ${id} créée pour ${customerName(customer)}. ✅`, actions: [nav("Ouvrir la facture", `/admin/sale/${encodeURIComponent(id)}`)] }
            : `Vente créée pour ${customerName(customer)}. ✅`;
        },
      }, cancel],
    };
  }

  async function sendInvoiceFlow(q) { return emailFlow(q, "send"); }

  async function createCustomerFlow(q) {
    const example = "Exemple : « crée le client Jean Mukendi, email jean@exemple.com, tél 0812345678 ».";
    const p = parseNewCustomer(q);
    if (!p.name) return `Quel est le nom du client ? ${example}`;
    if (!p.email) return `Quelle adresse e-mail pour ${p.name} ? (obligatoire comme dans l’écran Clients). ${example}`;
    if (!p.phoneRaw) return `Quel numéro de téléphone pour ${p.name} ? (obligatoire). Sans indicatif, j’utilise +243. ${example}`;
    if (!p.phone) return `Le numéro « ${p.phoneRaw} » n’est pas valide. Écris-le avec l’indicatif (ex. +243812345678) ou sur 9-10 chiffres pour la RDC.`;
    const existing = await customers();
    const dup = existing.find((c) => c.email && String(c.email).toLowerCase() === p.email.toLowerCase());
    if (dup) return `Un client existe déjà avec l’e-mail ${p.email} : ${customerName(dup)}. Rien n’a été créé.`;
    const text = [
      "Je vais créer ce client :",
      `• Nom : ${p.name}`,
      `• E-mail : ${p.email}`,
      `• Téléphone : ${p.phone}`,
      p.address ? `• Adresse : ${p.address}` : null,
      "",
      "Je confirme ?",
    ].filter((x) => x !== null).join("\n");
    return {
      text,
      actions: [{
        label: "Créer le client",
        run: async () => {
          await api.createCustomer({ username: p.name, email: p.email, phone: p.phone, ...(p.address ? { address: p.address } : {}) });
          cache.clear();
          return `Client « ${p.name} » créé. ✅`;
        },
      }, cancel],
    };
  }

  const NAV_SALES = nav("Ouvrir l’écran Factures", "/admin/sale");
  const NAV_CUST = nav("Ouvrir l’écran Clients", "/admin/customer");
  const NAV_PROD = nav("Ouvrir l’écran Produits", "/admin/product");

  async function readIntent(intent, q) {
    const [i, c, fb] = await loadAll();
    switch (intent) {
      case "unpaid": {
        const sc = scope(q, i, c, fb);
        const list = unpaidInvoices(sc.rows, now());
        mem.list = list.slice(0, 15);
        const txt = answerUnpaid(sc.rows, c, now(), fb);
        return withNav(sc.label ? `Impayés${sc.label} :\n${txt}` : txt, NAV_SALES);
      }
      case "recent": {
        const sc = scope(q, i, c, fb);
        const list = recentInvoices(sc.rows, 8);
        mem.list = list;
        if (sc.customers.length || sc.period || sc.cur) return withNav(answerHistory(sc.label, sc.customers.map(customerName).join(", "), sc.rows, c, now(), fb), NAV_SALES);
        return withNav(answerRecent(i, c, now(), fb), NAV_SALES);
      }
      case "history": {
        const sc = scope(q, i, c, fb);
        const names = sc.customers.map(customerName).join(", ");
        const rows = sc.rows.filter(live).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
        mem.list = rows.slice(0, 12);
        return withNav(answerHistory(sc.label, names, sc.rows, c, now(), fb), NAV_SALES);
      }
      case "top": {
        const sc = scope(q, i, c, fb, { byCustomer: false });
        return withNav(`${sc.label ? `Période/devise${sc.label} — ` : ""}${answerTop(sc.rows, c, fb)}`, NAV_CUST);
      }
      case "totals": {
        const sc = scope(q, i, c, fb);
        const p = sc.period ? sc : scope(`${q} ce mois`, i, c, fb);
        return withNav(answerTotals(p.rows, p.label, fb), NAV_SALES);
      }
      case "compare": {
        const sc = scope(q, i, c, fb, { usePeriod: false });
        return withNav(answerCompare(sc.rows, now(), fb), NAV_SALES);
      }
      case "debtors": {
        const sc = scope(q, i, c, fb, { byCustomer: false });
        mem.list = unpaidInvoices(sc.rows, now()).slice(0, 15);
        return withNav(`${sc.label ? `Filtre${sc.label} — ` : ""}${answerDebtors(sc.rows, c, now(), fb)}`, NAV_CUST);
      }
      case "dueSoon": {
        const sc = scope(q, i, c, fb, { usePeriod: false });
        const list = dueSoon(sc.rows, now(), sc.period);
        mem.list = list.slice(0, 15);
        return withNav(answerDueSoon(list, c, sc.period ? sc.period.label : "dans les 7 prochains jours", fb), NAV_SALES);
      }
      case "summary": {
        const p = parsePeriod(q, now());
        if (p) { const sc = scope(q, i, c, fb); return withNav(answerTotals(sc.rows, sc.label, fb), NAV_SALES); }
        const prods = await products().catch(() => []);
        return answerSummary(i, c, prods, now(), fb);
      }
      case "lowStock": return withNav(answerLowStock(await products()), NAV_PROD);
      case "alerts": {
        const prods = await products().catch(() => []);
        return withNav(answerAlerts(i, c, prods, now(), fb), NAV_SALES);
      }
      default: return null;
    }
  }

  async function respond(q) {
    let intent = detectIntent(q);
    // Suite de conversation : « et en novembre ? » rejoue la dernière lecture avec le nouveau filtre.
    if (!intent && mem.lastIntent && norm(q).split(" ").length <= 6 && (parsePeriod(q, now()) || currencyFilter(q))) intent = mem.lastIntent;
    switch (intent) {
      case "sendInvoice": return sendInvoiceFlow(q);
      case "remind": return emailFlow(q, "remind");
      case "pay": return payFlow(q);
      case "createSale": return createSaleFlow(q);
      case "createCustomer": return createCustomerFlow(q);
      case "help": return HELP;
      default: break;
    }
    if (intent) {
      const out = await readIntent(intent, q);
      if (READ_INTENTS.has(intent)) mem.lastIntent = intent;
      if (out != null) return out;
    }
    const [c, i, fb] = await Promise.all([customers(), invoices(), fallbackSym()]);
    const t = ` ${norm(q)} `;
    const refs = findInvoicesByRef(i, q);
    if (refs.length === 1) { mem.invoice = refs[0]; return answerInvoice(refs[0], c, now(), fb); }
    if (refs.length > 1) { mem.list = refs.slice(0, 8); return answerHistory("", "", refs, c, now(), fb); }
    const oi = ordinalIndex(q);
    if (oi != null && mem.list[oi]) { mem.invoice = mem.list[oi]; return answerInvoice(mem.list[oi], c, now(), fb); }
    const cm = findCustomers(c, q);
    if (cm.length === 1) mem.customer = cm[0];
    const target = cm.length ? cm : (CUST_PRONOUN.test(t) && mem.customer ? [mem.customer] : []);
    const hit = answerCustomer(target, i, now(), fb);
    if (hit) {
      const yn = /^ (est ce|a t|ont|doit|paye|a )/.test(t) && /(paye|regle|doit|retard|impaye)/.test(t) && target.length === 1;
      let prefix = "";
      if (yn) {
        const mine = i.filter((x) => Number(x.customerId) === Number(target[0].id) && live(x) && ["late", "pending"].includes(invoiceStatus(x, now())));
        prefix = mine.length ? `Non, il reste ${plural(mine.length, "facture impayée", "factures impayées")}.\n\n` : "Oui, tout est à jour.\n\n";
      }
      if (target.length === 1) mem.list = i.filter((x) => Number(x.customerId) === Number(target[0].id) && live(x)).slice(0, 12);
      return withNav(`${prefix}${hit}`, nav("Ouvrir l’écran Clients", target.length === 1 && target[0].id != null ? `/admin/customer/${target[0].id}` : "/admin/customer"));
    }
    return `Je n’ai pas compris la question. ${HELP}`;
  }

  /** Recommandations calculées sur les vraies données (onglet « Recommandations »). */
  async function recommendations() {
    const [invs, prods] = await Promise.all([invoices().catch(() => []), products().catch(() => [])]);
    const out = [];
    const unpaid = unpaidInvoices(invs, now());
    const late = unpaid.filter((i) => invoiceStatus(i, now()) === "late").length;
    if (unpaid.length) out.push({ icon: "🧾", tag: "Facturation", title: "Quelles factures sont impayées ?", text: `${plural(unpaid.length, "facture est impayée", "factures sont impayées")}${late ? ` dont ${late} en retard` : ""}. Je peux t’en donner la liste, relancer par e-mail et envoyer une facture.` });
    const low = lowStock(prods).length;
    if (low) out.push({ icon: "📦", tag: "Stock", title: "Quels produits sont à réapprovisionner ?", text: `${plural(low, "produit est", "produits sont")} sous le seuil de réapprovisionnement.` });
    if (invs.length) out.push({ icon: "📈", tag: "Ventes", title: "Résume l’activité du mois", text: "Ventes du mois, encaissements et reste dû, par devise." });
    return out;
  }

  return { respond, recommendations, clearCache: () => cache.clear() };
}
