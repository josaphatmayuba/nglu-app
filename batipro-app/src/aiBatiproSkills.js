/* ============================================================================
   Assistant BâtiPro — compétences locales, sans LLM ni abonnement.
   Sécurité : l'assistant ne lit/écrit QUE via les fonctions de `api.js`
   (session de l'utilisateur) → mêmes droits, même filtre d'organisation,
   même whitelist middleware. Toute écriture : récapitulatif exact + bouton
   « Confirmer » ; rien n'est écrit avant le clic. Même endpoint et même
   payload que l'écran correspondant. Aucune suppression/annulation/approbation.
   Argent : jamais arrondi ni converti, devise = celle des données, jamais
   d'addition entre devises. Ce fichier n'importe rien (api injectée) → testable
   sous Node.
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

/** Distance de Levenshtein (tolérance aux fautes de frappe / dictée). */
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

const tolFor = (len) => (len >= 8 ? 2 : len >= 5 ? 1 : 0);

/** Un mot de la question correspond-il à un mot-clé / mot d'un nom ? (exact, préfixe, ≤1 faute si ≥5 lettres, ≤2 si ≥8) */
export function wordMatches(w, k) {
  if (!w || !k) return false;
  if (w === k) return true;
  if (k.length >= 4 && w.length >= 4 && (w.startsWith(k) || k.startsWith(w))) return true;
  const tol = Math.min(tolFor(k.length), tolFor(w.length));
  if (tol > 0 && lev(w, k) <= tol) return true;
  if (k.length >= 8 && w.length > k.length) {
    const t2 = tolFor(k.length);
    if (lev(w.slice(0, k.length), k) <= t2) return true;
  }
  return false;
}

/** Vrai si un des mots-clés (déjà normalisés ; expression = sous-chaîne, mot seul = tolérant aux fautes) est dans t. */
export function kw(t, keys) {
  const words = t.split(" ").filter(Boolean);
  return keys.some((k) => (k.includes(" ") ? ` ${t} `.includes(` ${k}`) : words.some((w) => wordMatches(w, k))));
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const cents = (v) => Math.round(num(v) * 100);

function fmt2(v) {
  return num(v).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, " ");
}
/** Montant exact (2 décimales), devise venant des données ; jamais de devise inventée. */
export function money(v, code) {
  const c = String(code || "").trim();
  return c ? `${c} ${fmt2(v)}` : `${fmt2(v)} (devise non renseignée)`;
}
/** Totaux par devise sans jamais mélanger deux devises (entiers en centimes). */
export function sumByCurrency(items, amountOf, codeOf) {
  const m = new Map();
  for (const it of items) {
    const code = codeOf(it) || "";
    m.set(code, (m.get(code) || 0) + cents(amountOf(it)));
  }
  return [...m.entries()].map(([code, c]) => ({ code, cents: c, text: money(c / 100, code) }));
}
const joinTotals = (rows) => rows.map((r) => r.text).join(" + ");

/* ---------- Dates / périodes ---------- */
const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function parseDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
export function fmtDay(v) {
  const d = v instanceof Date ? v : parseDay(v);
  if (!d) return "—";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Date jj/mm(/aaaa) trouvée dans le texte → ISO, sinon null. */
export function parseExplicitDate(q, now = new Date()) {
  const m = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/.exec(String(q || ""));
  if (!m) return null;
  const d = Number(m[1]); const mo = Number(m[2]);
  let y = m[3] ? Number(m[3]) : now.getFullYear();
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return iso(new Date(y, mo - 1, d));
}

/** Période citée : { from, to, label } (ISO inclusifs) ou null. */
export function parsePeriod(q, now = new Date()) {
  const t = ` ${norm(q)} `;
  const today = startOfDay(now);
  if (/ aujourd hui | ce jour /.test(t)) return { from: iso(today), to: iso(today), label: "aujourd’hui" };
  if (/ hier /.test(t)) { const y = addDays(today, -1); return { from: iso(y), to: iso(y), label: "hier" }; }
  const dow = (today.getDay() + 6) % 7; // lundi = 0
  if (/ semaine (derniere|passee|precedente) /.test(t)) { const s = addDays(today, -dow - 7); return { from: iso(s), to: iso(addDays(s, 6)), label: "la semaine dernière" }; }
  if (/ (cette|la) semaine | de la semaine | semaine en cours /.test(t)) { const s = addDays(today, -dow); return { from: iso(s), to: iso(addDays(s, 6)), label: "cette semaine" }; }
  if (/ mois (dernier|passe|precedent) | dernier mois /.test(t)) {
    const s = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    return { from: iso(s), to: iso(new Date(today.getFullYear(), today.getMonth(), 0)), label: "le mois dernier" };
  }
  if (/ (ce|du|le) mois | mois en cours | mensuel /.test(t)) {
    return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(new Date(today.getFullYear(), today.getMonth() + 1, 0)), label: "ce mois" };
  }
  const since = /\bdepuis (?:le )?(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)/.exec(String(q || "").toLowerCase());
  if (since) { const f = parseExplicitDate(since[1], now); if (f) return { from: f, to: iso(today), label: `depuis le ${fmtDay(f)}` }; }
  const yr = /\b(?:cette annee|annee en cours)\b/.test(norm(q));
  if (yr) return { from: `${today.getFullYear()}-01-01`, to: `${today.getFullYear()}-12-31`, label: "cette année" };
  for (let i = 0; i < 12; i++) {
    if (new RegExp(`\\b${MONTHS[i]}\\b`).test(norm(q))) {
      const ym = /\b(20\d{2})\b/.exec(String(q));
      let y = ym ? Number(ym[1]) : today.getFullYear();
      if (!ym && i > today.getMonth()) y -= 1;
      return { from: iso(new Date(y, i, 1)), to: iso(new Date(y, i + 1, 0)), label: `${MONTHS[i]} ${y}` };
    }
  }
  return null;
}
export const inPeriod = (dateStr, p) => { if (!p) return true; const d = String(dateStr || "").slice(0, 10); return d >= p.from && d <= p.to; };

/* ---------- Libellés ---------- */
const PO_STATUS_FR = { draft: "brouillon", sent: "envoyé", confirmed: "confirmé", partially_received: "reçu partiellement", received: "réceptionné", cancelled: "annulé" };
const QUOTE_STATUS_FR = { draft: "brouillon", sent: "envoyé", viewed: "consulté", accepted: "accepté", refused: "refusé", expired: "expiré" };
const PO_OPEN = ["sent", "confirmed", "partially_received"];
const QUOTE_OPEN = ["draft", "sent", "viewed"];
const CATEGORIES = [
  ["labor", "Main-d'œuvre", ["main d oeuvre", "ouvrier", "ouvriers", "journalier", "salaire", "macon", "manoeuvre", "paie"]],
  ["handling", "Manutention", ["manutention", "dechargement", "chargement", "porteur"]],
  ["fees", "Honoraires et avances", ["honoraires", "honoraire", "ingenieur", "architecte", "avance", "etude", "bureau"]],
  ["transport", "Transport et frais", ["transport", "essence", "carburant", "gasoil", "taxi", "camion", "livraison", "deplacement"]],
  ["hardware_invoice", "Quincaillerie / facture", ["quincaillerie", "clou", "clous", "vis", "outil", "outils", "facture"]],
];
const catLabel = (c) => (CATEGORIES.find((x) => x[0] === c) || [c, "Autre dépense"])[1];
export function inferCategory(q) {
  const t = norm(q);
  const hit = CATEGORIES.find((c) => kw(t, c[2]));
  return hit ? hit[0] : "other";
}
const isActiveProject = (p) => !["livre", "termine", "annule", "archive"].includes(norm(p?.status));
const docDate = (d) => String(d?.issueDate || d?.createdAt || "").slice(0, 10);

/* ---------- Saisie : montant, quantité, devise, pourcentage ---------- */
/** Retire références (BC-0005, DEV-2026-0001) et dates pour ne pas les confondre avec un montant. */
function stripRefs(q) {
  return String(q || "")
    .replace(/\b(?:bc|dev|devis|fac|facture|bon de commande)\s*(?:n°|no|numero|n)?\s*\d{1,5}\b/gi, " ")
    .replace(/\b[A-Za-z]{2,4}-(?:\d{4}-)?\d{3,5}\b/g, " ")
    .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ")
    .replace(/\b\d{1,2}\.\d{1,2}\.\d{4}\b/g, " ");
}
/** Montant sans arrondi (« 1 500,50 », « 450.50 », « 1.500 »). */
export function parseAmount(q) {
  const m = /(?:^|[^\d])(\d{1,3}(?:[ \u00a0\u202f.]\d{3})+|\d+)(?:[,.](\d{1,2}))?(?!\d)/.exec(String(q || ""));
  if (!m) return null;
  const whole = m[1].replace(/[ \u00a0\u202f.]/g, "");
  const n = Number(`${whole}.${m[2] || "0"}`);
  return Number.isFinite(n) && n > 0 ? n : null;
}
const CUR_RE = "(\\$|usd|dollars?|fc|cdf|francs?|€|eur|euros?)";
export function mentionedCurrency(q) {
  const raw = String(q || "");
  const t = norm(raw);
  if (/\$/.test(raw) || /\b(usd|dollar|dollars)\b/.test(t)) return "USD";
  if (/\b(fc|cdf|franc|francs)\b/.test(t)) return "CDF";
  if (/€/.test(raw) || /\b(eur|euro|euros)\b/.test(t)) return "EUR";
  return null;
}
/** Montant d'une dépense : de préférence celui collé à une devise (« 50 $ »), sinon le premier nombre. */
export function parseMoneyAmount(q) {
  const s = stripRefs(q);
  const m = new RegExp(`(\\d{1,3}(?:[ \\u00a0\\u202f.]\\d{3})+|\\d+)(?:[,.](\\d{1,2}))?\\s*${CUR_RE}`, "i").exec(s);
  if (m) {
    const n = Number(`${m[1].replace(/[ \u00a0\u202f.]/g, "")}.${m[2] || "0"}`);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return parseAmount(s);
}
/** Quantité (décimale possible) : premier nombre hors références/dates. */
export function parseQuantity(q) {
  const m = /(?:^|[^\d])(\d+(?:[.,]\d{1,3})?)(?!\d)/.exec(stripRefs(q));
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}
export function parsePercent(q) {
  const m = /(\d{1,3})\s*(?:%|pour ?cent|pourcent)/i.exec(String(q || "")) || /(?:^|\s)(?:a|à|vers)\s+(\d{1,3})(?!\d)/i.exec(String(q || ""));
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 100 ? n : null;
}

/* ---------- Résolution d'entités (noms avec fautes, numéros, ordinaux) ---------- */
const STOP = new Set(["les", "des", "pour", "une", "est", "que", "qui", "quel", "quels", "quelle", "quelles", "chantier", "chantiers", "projet", "projets", "bon", "bons", "commande", "commandes", "devis", "facture", "factures", "fonds", "budget", "depense", "depenses", "frais", "montre", "moi", "donne", "liste", "voir", "avec", "sur", "dans", "mon", "mes", "son", "ses", "pas", "combien", "enregistre", "enregistrer", "ajoute", "saisis", "declare", "cree", "envoie", "envoyer", "receptionne", "receptionner", "confirme", "confirmer", "avancement", "phase", "phases", "stock", "materiau", "materiaux", "recu", "livre", "fournisseur", "client", "tout", "tous", "toutes", "cette", "semaine", "mois", "dernier", "ce", "aujourd", "hui", "hier", "usd", "cdf", "dollar", "dollars", "franc", "francs", "total", "reste", "restant", "encore", "etat", "situation", "resume", "bilan", "quoi", "ont", "sont", "etre", "avoir", "fait", "faire", "veux", "peux", "voudrais", "svp", "stp", "merci", "bonjour", "salut", "suivant", "premier", "deuxieme", "dernier", "numero", "sortie", "unite", "unites", "sac", "sacs", "piece", "pieces", "kg", "tonne", "tonnes", "metre", "metres", "sous", "par", "aux", "les", "mettre", "mets", "met", "passe", "regle", "valeur", "pourcent", "pourcentage", "lien", "partage", "genere", "lui", "elle", "leur", "celui", "celle", "chez", "vers", "depuis", "entre", "plus", "moins", "trop", "tres", "bien", "fait", "dis", "dit", "dire", "peut", "veut", "mois", "annee", "jour", "jours", "bc", "dev", "fac"]);

const qWords = (t) => t.split(" ").filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));

/** Éléments dont un nom correspond aux mots de la question (meilleur score seulement). */
export function matchByName(items, q, namesOf) {
  const words = qWords(norm(q));
  if (!words.length) return [];
  const scored = (items || []).map((it) => {
    const raw = namesOf(it).flatMap((n) => norm(n).split(" ")).filter((w) => w.length >= 3);
    const nameWords = raw.filter((w) => !STOP.has(w)).length ? raw.filter((w) => !STOP.has(w)) : raw;
    let score = 0;
    for (const w of words) if (nameWords.some((n) => wordMatches(w, n))) score += 1;
    return { it, score };
  }).filter((x) => x.score > 0);
  if (!scored.length) return [];
  const best = Math.max(...scored.map((x) => x.score));
  return scored.filter((x) => x.score === best).map((x) => x.it);
}
const projectNames = (p) => [p.name, p.code];
export function findProjects(projects, q) {
  const hits = matchByName(projects, q, projectNames);
  if (hits.length <= 1) return hits;
  const t = ` ${norm(q)} `;
  const exact = hits.filter((p) => { const n = norm(p.name); return n.length >= 3 && t.includes(` ${n} `); });
  return exact.length ? exact : hits;
}
/** Documents (BC/devis) cités par numéro (« BC-0005 », « bc 5 »). */
export function findDocsByNumber(docs, q) {
  const t = norm(q);
  const compact = t.replace(/ /g, "");
  const full = (docs || []).filter((d) => { const nn = norm(d.number || "").replace(/ /g, ""); return nn.length >= 4 && compact.includes(nn); });
  if (full.length) return full;
  const m = /\b(?:bc|dev|devis|bon de commande|bon)\s*(?:n|no|numero)?\s*0*(\d{1,5})\b/.exec(t);
  if (!m) return [];
  return (docs || []).filter((d) => { const g = /(\d+)\s*$/.exec(String(d.number || "")); return g && Number(g[1]) === Number(m[1]); });
}
export function ordinalIndex(t) {
  if (/\b(le |la )?(premier|premiere|1er|1ere)\b/.test(t)) return 0;
  if (/\b(deuxieme|2e|2eme|second|seconde)\b/.test(t)) return 1;
  if (/\b(troisieme|3e|3eme)\b/.test(t)) return 2;
  if (/\b(quatrieme|4e|4eme)\b/.test(t)) return 3;
  if (/\b(cinquieme|5e|5eme)\b/.test(t)) return 4;
  if (/\b(dernier|derniere)\b/.test(t)) return -1;
  const m = /\b(?:numero|n|no)\s*(\d{1,2})\b/.exec(t);
  return m ? Number(m[1]) - 1 : null;
}
const wantsAll = (t) => /\b(tous|toutes|chacun|chacune|l ensemble)\b/.test(t);
const isFollowNext = (t) => /\b(suivant|suivante|next|continue|continuer|le prochain|la prochaine)\b/.test(t);

/* ---------- Lectures (fonctions pures, testées) ---------- */
export const projectLabel = (p) => p?.name || p?.code || "Chantier";

export function answerProjects(projects, { onlyActive = true } = {}) {
  const list = (projects || []).filter((p) => !onlyActive || isActiveProject(p));
  if (!list.length) return "Aucun chantier actif pour le moment.";
  const lines = list.slice(0, 15).map((p) => {
    const ref = num(p.reference_budget);
    const parts = [`avancement ${num(p.progress)} %`];
    if (p.status) parts.push(String(p.status).replace(/_/g, " "));
    if (ref > 0) parts.push(`budget ${money(ref, p.currencyCode)}`);
    if (p.cost_actual != null) parts.push(`décaissé ${money(p.cost_actual, p.currencyCode)}`);
    return `• ${projectLabel(p)} — ${parts.join(", ")}`;
  });
  const more = list.length > 15 ? `\n… et ${list.length - 15} autre(s).` : "";
  return `${plural(list.length, "chantier actif", "chantiers actifs")} :\n\n${lines.join("\n")}${more}`;
}

export function answerBudget(project, b, { brief = false } = {}) {
  if (!b) return `Je n’ai pas pu lire le budget de ${projectLabel(project)}.`;
  const code = b.currency_code || project?.currencyCode;
  const ref = num(b.contract_amount) || num(b.budget);
  const lines = [`Budget de ${projectLabel(project)} (devise du chantier : ${code || "non renseignée"}) :`, ""];
  lines.push(`• Budget de référence : ${money(ref, code)}`);
  lines.push(`• Engagé (bons de commande + dépenses) : ${money(b.cost_committed, code)}`);
  lines.push(`• Décaissé réel : ${money(b.cost_actual, code)}`);
  if (b.remaining_vs_budget != null) lines.push(`• Reste vs budget : ${money(b.remaining_vs_budget, code)}${num(b.remaining_vs_budget) < 0 ? " (dépassement)" : ""}`);
  if (b.engagement_rate != null) lines.push(`• Taux d’engagement : ${b.engagement_rate} %`);
  const rows = Array.isArray(b.spent_by_nature) ? b.spent_by_nature : [];
  if (!brief && rows.length) {
    lines.push("", "Dépensé par nature :");
    for (const r of rows) lines.push(`• ${r.label || r.nature} : ${money(r.amount, code)}`);
    lines.push(`• Total : ${money(rows.reduce((s, r) => s + cents(r.amount), 0) / 100, code)}`);
  }
  const others = (b.other_currency_amounts || []).filter((o) => num(o.amount) > 0);
  if (others.length) lines.push("", `Autres devises (jamais converties) : ${others.map((o) => money(o.amount, o.currency_code)).join(" + ")}`);
  if (num(b.po_without_fx_rate_count) > 0) lines.push("", `Attention : ${plural(num(b.po_without_fx_rate_count), "bon de commande en autre devise est", "bons de commande en autre devise sont")} sans taux fixé (exclu de l’engagé). À fixer depuis l’écran Bons de commande.`);
  return lines.join("\n");
}

export function answerFunds(entries) {
  const ok = (entries || []).filter((e) => e?.summary?.length);
  if (!ok.length) return "Aucun versement de fonds enregistré pour le moment.";
  const out = [];
  for (const { project, summary } of ok) {
    const rows = summary.filter((r) => num(r.received) || num(r.disbursed) || num(r.available) || num(r.committed_unpaid));
    if (!rows.length) { out.push(`• ${projectLabel(project)} : aucun fonds reçu.`); continue; }
    out.push(`• ${projectLabel(project)}`);
    for (const r of rows) {
      const bits = [`reçu ${money(r.received, r.currency_code)}`, `décaissé ${money(r.disbursed, r.currency_code)}`, `disponible ${money(r.available, r.currency_code)}`];
      if (num(r.committed_unpaid)) bits.push(`engagé non payé ${money(r.committed_unpaid, r.currency_code)}`);
      if (num(r.shortfall) > 0) bits.push(`manque ${money(r.shortfall, r.currency_code)}`);
      out.push(`   - ${bits.join(", ")}`);
    }
  }
  return `Fonds par chantier (chaque devise séparée) :\n\n${out.join("\n")}`;
}

const todayOf = (now) => startOfDay(now);
function lateDays(d, now) {
  const e = parseDay(d?.expectedDeliveryDate);
  if (!e) return 0;
  const diff = Math.round((todayOf(now) - e) / 86_400_000);
  return diff > 0 ? diff : 0;
}
export function pendingPOs(docs, { statuses = PO_OPEN, period = null, currency = null, project = null } = {}) {
  return (docs || [])
    .filter((d) => statuses.includes(d.status))
    .filter((d) => !project || Number(d.projectId) === Number(project.id))
    .filter((d) => !currency || String(d.currencyCode || "").toUpperCase() === currency)
    .filter((d) => !period || inPeriod(d.expectedDeliveryDate || docDate(d), period))
    .sort((a, b) => String(a.expectedDeliveryDate || "9999").localeCompare(String(b.expectedDeliveryDate || "9999")));
}
export function answerPendingPO(list, now = new Date(), { label = "" } = {}) {
  if (!list.length) return `Aucun bon de commande en attente de réception${label}. 👍`;
  const lines = list.slice(0, 15).map((d, i) => {
    const late = lateDays(d, now);
    const parts = [PO_STATUS_FR[d.status] || d.status];
    if (d.expectedDeliveryDate) parts.push(`livraison prévue le ${fmtDay(d.expectedDeliveryDate)}${late ? ` (en retard de ${plural(late, "jour", "jours")})` : ""}`);
    parts.push(money(d.totalTtc, d.currencyCode));
    return `${i + 1}. ${d.number || `BC #${d.id}`} — ${d.supplierName || "fournisseur ?"} · ${d.projectName || "chantier ?"} : ${parts.join(", ")}`;
  });
  const more = list.length > 15 ? `\n… et ${list.length - 15} autre(s).` : "";
  return `${plural(list.length, "bon de commande attend", "bons de commande attendent")} une réception${label} :\n\n${lines.join("\n")}${more}\n\nTotal : ${joinTotals(sumByCurrency(list, (d) => d.totalTtc, (d) => d.currencyCode))}\n\nPour réceptionner : « réceptionne le premier » ou « réceptionne BC-… ».`;
}

export function unpaidPOs(docs, { currency = null, project = null } = {}) {
  return (docs || [])
    .filter((d) => !["draft", "cancelled"].includes(d.status))
    .filter((d) => !project || Number(d.projectId) === Number(project.id))
    .filter((d) => !currency || String(d.currencyCode || "").toUpperCase() === currency)
    .map((d) => ({ d, bal: cents(d.totalTtc) - cents(d.paidAmount) }))
    .filter((x) => x.bal > 0);
}
export function answerUnpaid(rows) {
  if (!rows.length) return "Aucun bon de commande à régler. 👍";
  const lines = rows.slice(0, 15).map(({ d, bal }, i) => `${i + 1}. ${d.number || `BC #${d.id}`} — ${d.supplierName || "fournisseur ?"} · ${d.projectName || "chantier ?"} : reste ${money(bal / 100, d.currencyCode)} sur ${money(d.totalTtc, d.currencyCode)}`);
  const tot = sumByCurrency(rows, (x) => x.bal / 100, (x) => x.d.currencyCode);
  return `${plural(rows.length, "bon de commande reste", "bons de commande restent")} à régler :\n\n${lines.join("\n")}\n\nTotal à payer : ${joinTotals(tot)}\n\nLe règlement se fait depuis l’écran Bons de commande (source de paiement, taux).`;
}

export function openQuotes(docs, { period = null, currency = null, project = null, statuses = QUOTE_OPEN } = {}) {
  return (docs || [])
    .filter((d) => statuses.includes(d.status))
    .filter((d) => !project || Number(d.projectId) === Number(project.id))
    .filter((d) => !currency || String(d.currencyCode || "").toUpperCase() === currency)
    .filter((d) => !period || inPeriod(docDate(d), period));
}
export function answerQuotes(list) {
  if (!list.length) return "Aucun devis en cours (brouillon, envoyé ou consulté).";
  const lines = list.slice(0, 15).map((d, i) => `${i + 1}. ${d.number || `Devis #${d.id}`} — ${d.projectName || "chantier ?"} : ${QUOTE_STATUS_FR[d.status] || d.status}, ${money(d.totalTtc, d.currencyCode)}${docDate(d) ? `, du ${fmtDay(docDate(d))}` : ""}`);
  return `${plural(list.length, "devis en cours", "devis en cours")} :\n\n${lines.join("\n")}\n\nTotal : ${joinTotals(sumByCurrency(list, (d) => d.totalTtc, (d) => d.currencyCode))}\n\nPour obtenir le lien client : « envoie le premier au client ».`;
}

export function answerToBuy(entries) {
  const lines = [];
  const all = [];
  for (const { project, phase, items } of entries) {
    for (const m of items) {
      if (num(m.remaining_qty) <= 0) continue;
      all.push(m);
      lines.push(`• ${m.designation} — reste ${num(m.remaining_qty)} (prévu ${num(m.planned_qty)}, commandé ${num(m.ordered_qty)}) · ${money(m.remaining_total, m.currency_code)} — ${projectLabel(project)}${phase?.label ? `, phase ${phase.label}` : ""}`);
    }
  }
  if (!lines.length) return "Rien à acheter : les quantités des devis acceptés sont déjà commandées. 👍";
  return `Matériaux à acheter (devis accepté moins déjà commandé) :\n\n${lines.slice(0, 20).join("\n")}${lines.length > 20 ? `\n… et ${lines.length - 20} autre(s).` : ""}\n\nTotal estimé : ${joinTotals(sumByCurrency(all, (m) => m.remaining_total, (m) => m.currency_code))}`;
}

export function answerStock(project, mats) {
  const list = (mats || []).filter((m) => num(m.received) || num(m.consumed) || num(m.remaining));
  if (!list.length) return `Aucun mouvement de stock sur ${projectLabel(project)}. Le stock s’alimente à la réception d’un bon de commande.`;
  const lines = list.slice(0, 20).map((m) => `• ${m.name} — reçu ${num(m.received)}, consommé ${num(m.consumed)}, restant ${num(m.remaining)}${m.unit ? ` ${m.unit}` : ""}`);
  return `Stock de ${projectLabel(project)} :\n\n${lines.join("\n")}\n\nPour déclarer une sortie : « sors 10 sacs de ciment pour ${projectLabel(project)} ».`;
}

const PHASE_STATUS_FR = { A_venir: "à venir", En_cours: "en cours", Termine: "terminée" };
export function answerPhases(project, phases) {
  if (!phases?.length) return `Aucune phase définie pour ${projectLabel(project)}.`;
  const lines = [...phases].sort((a, b) => num(a.position) - num(b.position)).map((p) => `• ${p.label} — ${PHASE_STATUS_FR[p.status] || p.status}, ${num(p.progress)} %${p.endDate ? `, fin prévue le ${fmtDay(p.endDate)}` : ""}`);
  return `Phases de ${projectLabel(project)} :\n\n${lines.join("\n")}\n\nPour mettre à jour : « avancement de la phase ${phases[0].label} à 60 % ».`;
}

export function expenseDocs(docs, { period = null, currency = null, project = null } = {}) {
  return (docs || [])
    .filter((d) => d.status !== "cancelled")
    .filter((d) => !project || Number(d.projectId) === Number(project.id))
    .filter((d) => !currency || String(d.currencyCode || "").toUpperCase() === currency)
    .filter((d) => inPeriod(docDate(d), period));
}
export function answerExpenses(list, { label = "" } = {}) {
  if (!list.length) return `Aucune dépense directe enregistrée${label}.`;
  const lines = list.slice(0, 15).map((d, i) => `${i + 1}. ${d.number || `Dépense #${d.id}`} — ${d.projectName || "chantier ?"} : ${money(d.totalTtc, d.currencyCode)}${docDate(d) ? `, le ${fmtDay(docDate(d))}` : ""}`);
  return `${plural(list.length, "dépense directe", "dépenses directes")}${label} :\n\n${lines.join("\n")}${list.length > 15 ? `\n… et ${list.length - 15} autre(s).` : ""}\n\nTotal : ${joinTotals(sumByCurrency(list, (d) => d.totalTtc, (d) => d.currencyCode))}`;
}

export function answerCompare(expenses, now = new Date()) {
  const today = startOfDay(now);
  const cur = { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(new Date(today.getFullYear(), today.getMonth() + 1, 0)) };
  const prev = { from: iso(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: iso(new Date(today.getFullYear(), today.getMonth(), 0)) };
  const a = expenseDocs(expenses, { period: cur });
  const b = expenseDocs(expenses, { period: prev });
  const ta = sumByCurrency(a, (d) => d.totalTtc, (d) => d.currencyCode);
  const tb = sumByCurrency(b, (d) => d.totalTtc, (d) => d.currencyCode);
  if (!ta.length && !tb.length) return "Aucune dépense directe ce mois ni le mois dernier.";
  const codes = [...new Set([...ta.map((r) => r.code), ...tb.map((r) => r.code)])];
  const lines = codes.map((code) => {
    const x = ta.find((r) => r.code === code)?.cents || 0;
    const y = tb.find((r) => r.code === code)?.cents || 0;
    const diff = x - y;
    return `• ${code || "devise non renseignée"} : ce mois ${money(x / 100, code)} · mois dernier ${money(y / 100, code)} · écart ${diff >= 0 ? "+" : "−"}${money(Math.abs(diff) / 100, code)}`;
  });
  return `Dépenses directes, ce mois vs le mois dernier (hors bons de commande, devises séparées) :\n\n${lines.join("\n")}`;
}

/** Chantiers triés par part du budget décaissé (jamais entre devises : le ratio est par chantier). */
export function rankProjects(projects) {
  const rows = (projects || []).filter(isActiveProject).map((p) => {
    const ref = num(p.reference_budget);
    return { p, ref, rate: ref > 0 ? cents(p.cost_actual) / cents(ref) : null };
  }).filter((x) => x.rate != null);
  return rows.sort((a, b) => b.rate - a.rate);
}
export function answerTop(projects) {
  const ranked = rankProjects(projects);
  const byProgress = (projects || []).filter(isActiveProject).sort((a, b) => num(a.progress) - num(b.progress));
  if (!ranked.length && !byProgress.length) return "Aucun chantier actif à comparer.";
  const out = [];
  if (ranked.length) {
    out.push("Les plus gros décaissements par rapport au budget :");
    for (const { p, ref } of ranked.slice(0, 3)) out.push(`• ${projectLabel(p)} — décaissé ${money(p.cost_actual, p.currencyCode)} sur ${money(ref, p.currencyCode)}`);
    const low = ranked.slice(-3).reverse().filter((x) => !ranked.slice(0, 3).includes(x));
    if (low.length) { out.push("", "Les moins consommés :"); for (const { p, ref } of low) out.push(`• ${projectLabel(p)} — décaissé ${money(p.cost_actual, p.currencyCode)} sur ${money(ref, p.currencyCode)}`); }
  }
  if (byProgress.length) {
    out.push("", "Les moins avancés :");
    for (const p of byProgress.slice(0, 3)) out.push(`• ${projectLabel(p)} — ${num(p.progress)} %`);
  }
  return out.join("\n");
}

export function buildAlerts({ projects, pos, budgets = [], now = new Date() }) {
  const alerts = [];
  for (const p of (projects || []).filter(isActiveProject)) {
    const ref = num(p.reference_budget);
    if (ref > 0) {
      const used = cents(p.cost_actual);
      if (used > cents(ref)) alerts.push(`Dépassement de budget : ${projectLabel(p)} — décaissé ${money(p.cost_actual, p.currencyCode)} pour ${money(ref, p.currencyCode)}.`);
      else if (used * 10 >= cents(ref) * 9) alerts.push(`Budget presque épuisé (≥ 90 %) : ${projectLabel(p)} — ${money(p.cost_actual, p.currencyCode)} sur ${money(ref, p.currencyCode)}.`);
    }
  }
  for (const { project, summary } of budgets) {
    for (const r of summary || []) if (num(r.shortfall) > 0) alerts.push(`Fonds insuffisants : ${projectLabel(project)} — il manque ${money(r.shortfall, r.currency_code)}.`);
    for (const r of summary || []) if (num(r.available) < 0) alerts.push(`Fonds négatifs : ${projectLabel(project)} — disponible ${money(r.available, r.currency_code)}.`);
  }
  for (const d of pendingPOs(pos)) {
    const late = lateDays(d, now);
    if (late) alerts.push(`Livraison en retard : ${d.number || `BC #${d.id}`} (${d.supplierName || "fournisseur ?"}, ${d.projectName || "chantier ?"}) — ${plural(late, "jour", "jours")}.`);
  }
  return alerts;
}
export function answerAlerts(alerts) {
  if (!alerts.length) return "Aucune alerte : budgets, fonds et livraisons sont dans les clous. 👍";
  return `${plural(alerts.length, "alerte", "alertes")} :\n\n${alerts.slice(0, 20).map((a) => `• ${a}`).join("\n")}`;
}

export function answerHistory(project, expenses, pos) {
  const mine = (arr) => (arr || []).filter((d) => Number(d.projectId) === Number(project.id) && d.status !== "cancelled");
  const e = mine(expenses).slice(0, 5);
  const p = mine(pos).slice(0, 5);
  if (!e.length && !p.length) return `Aucune activité récente enregistrée sur ${projectLabel(project)}.`;
  const out = [`Activité récente de ${projectLabel(project)} :`];
  if (e.length) { out.push("", "Dernières dépenses :"); for (const d of e) out.push(`• ${d.number || `#${d.id}`} — ${money(d.totalTtc, d.currencyCode)}${docDate(d) ? `, le ${fmtDay(docDate(d))}` : ""}`); }
  if (p.length) { out.push("", "Derniers bons de commande :"); for (const d of p) out.push(`• ${d.number || `#${d.id}`} — ${d.supplierName || "fournisseur ?"}, ${PO_STATUS_FR[d.status] || d.status}, ${money(d.totalTtc, d.currencyCode)}`); }
  return out.join("\n");
}

export function answerWeek({ pos, phasesByProject, now = new Date() }) {
  const today = startOfDay(now);
  const end = iso(addDays(today, 7));
  const from = iso(today);
  const out = [];
  const dels = pendingPOs(pos).filter((d) => d.expectedDeliveryDate && d.expectedDeliveryDate <= end);
  if (dels.length) {
    out.push("Livraisons attendues (7 jours, retards compris) :");
    for (const d of dels) { const late = lateDays(d, now); out.push(`• ${d.number || `BC #${d.id}`} — ${d.supplierName || "fournisseur ?"} · ${d.projectName || ""} : ${fmtDay(d.expectedDeliveryDate)}${late ? ` (en retard de ${plural(late, "jour", "jours")})` : ""}`); }
  }
  const ph = [];
  for (const { project, phases } of phasesByProject || []) {
    for (const p of phases || []) {
      if (p.status === "Termine") continue;
      const ends = p.endDate && p.endDate >= from && p.endDate <= end;
      const starts = p.startDate && p.startDate >= from && p.startDate <= end;
      if (ends || starts || p.status === "En_cours") ph.push(`• ${projectLabel(project)} — ${p.label} (${PHASE_STATUS_FR[p.status] || p.status}, ${num(p.progress)} %${ends ? `, fin le ${fmtDay(p.endDate)}` : starts ? `, début le ${fmtDay(p.startDate)}` : ""})`);
    }
  }
  if (ph.length) { out.push(...(out.length ? [""] : []), "Phases en cours ou qui démarrent/finissent :", ...ph.slice(0, 12)); }
  return out.length ? out.join("\n") : "Rien de particulier au programme des 7 prochains jours.";
}

export function answerSummary({ projects, pos, quotes, expenses, now = new Date() }) {
  const act = (projects || []).filter(isActiveProject);
  const pend = pendingPOs(pos);
  const late = pend.filter((d) => lateDays(d, now) > 0).length;
  const unpaid = unpaidPOs(pos);
  const oq = openQuotes(quotes);
  const today = startOfDay(now);
  const month = { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(new Date(today.getFullYear(), today.getMonth() + 1, 0)) };
  const exp = sumByCurrency(expenseDocs(expenses, { period: month }), (d) => d.totalTtc, (d) => d.currencyCode);
  return [
    "Résumé BâtiPro :", "",
    `• Chantiers actifs : ${act.length}`,
    `• Bons de commande à réceptionner : ${pend.length}${late ? ` (dont ${late} en retard)` : ""}`,
    unpaid.length ? `• Reste à payer fournisseurs : ${joinTotals(sumByCurrency(unpaid, (x) => x.bal / 100, (x) => x.d.currencyCode))}` : "• Aucun bon de commande à régler",
    `• Devis en cours : ${oq.length}`,
    exp.length ? `• Dépenses directes ce mois : ${joinTotals(exp)}` : "• Aucune dépense directe ce mois",
  ].join("\n");
}

export const HELP = [
  "Je lis tes données BâtiPro en direct et je comprends même avec des fautes de frappe ou à la dictée.",
  "",
  "Lectures :",
  "• chantiers actifs et avancement : « quels chantiers sont en cours ? »",
  "• budget et dépensé par nature : « budget de Villa Kasa »",
  "• fonds disponibles : « fonds du chantier Villa » (chaque devise séparée)",
  "• bons de commande à réceptionner / à régler : « quelles livraisons sont en attente ? », « que dois-je aux fournisseurs ? »",
  "• devis en cours, matériaux à acheter, stock du chantier, phases",
  "• dépenses avec filtre : « dépenses du mois dernier en USD », « depuis le 01/12 »",
  "• comparaison mois/mois, top et flop, alertes, historique, programme de la semaine, résumé",
  "",
  "Conversation : après une liste, « le premier », « le 2e », « tous », « et pour Villa ? », « et lui ? », « suivant ».",
  "",
  "Actions (toujours récapitulatif puis confirmation, une écriture par pièce) :",
  "• dépense : « enregistre une dépense de 50 $ transport pour Villa : essence camion »",
  "• sortie de stock : « sors 10 sacs de ciment pour Villa »",
  "• réception : « réceptionne BC-0003 » (tout le reste) ou « réceptionne 20 sacs de ciment du BC-0003 »",
  "• confirmation fournisseur : « confirme BC-0004 » (livraison le 05/01 en option)",
  "• lien client d’un devis : « envoie le devis DEV-… au client » (je génère le lien, rien n’est envoyé tout seul)",
  "• avancement d’une phase : « avancement de la phase Fondations à 60 % »",
  "",
  "Je ne supprime, n’annule, n’approuve et ne convertis jamais rien. Création d’un bon de commande, règlement, facture : depuis l’écran.",
].join("\n");

/* ---------- Routage des questions ---------- */
const hasDigit = (t) => /\d/.test(t);
const QUESTION_WORDS = ["quel", "quels", "quelle", "quelles", "combien", "liste", "montre", "donne", "affiche", "voir", "est ce que", "y a t il", "qui"];
const CREATE_VERBS = ["enregistre", "enregistrer", "ajoute", "ajouter", "saisis", "saisir", "note", "noter", "declare", "declarer", "cree", "creer", "inscris", "nouvelle", "j ai depense", "j ai paye", "jai depense", "jai paye"];

export const ACTION_RULES = [
  { id: "expense", test: (t) => kw(t, ["depense", "depenses", "frais", "debours"]) && kw(t, CREATE_VERBS) && !kw(t, ["quelles", "combien", "liste", "montre"]) },
  { id: "consume", test: (t) => !kw(t, ["depense", "frais"]) && kw(t, ["sortie", "sors", "sortir", "consomme", "consommer", "utilise", "utiliser", "retire", "preleve"]) && (hasDigit(t) || kw(t, ["declare", "enregistre", "ajoute"])) && !kw(t, ["quelles", "combien", "liste", "montre", "quels"]) },
  { id: "receive", test: (t) => !kw(t, QUESTION_WORDS) && (kw(t, ["receptionne", "receptionner", "receptionnez"]) || (kw(t, ["marque", "marquer", "enregistre", "note", "noter", "mets", "mettre"]) && kw(t, ["recu", "recue", "reception", "livre", "livree", "livraison", "arrive"]))) },
  { id: "confirmPo", test: (t) => !kw(t, QUESTION_WORDS) && kw(t, ["confirme", "confirmer", "confirmez"]) && !/^(oui|non|ok)\b/.test(t) },
  { id: "share", test: (t) => !kw(t, ["quels", "quelles", "combien", "liste"]) && kw(t, ["envoie", "envoyer", "envoi", "partage", "partager", "genere", "generer", "transmets", "transmettre", "lien"]) && kw(t, ["devis", "facture", "document", "client"]) },
  { id: "phaseProgress", test: (t, raw = "") => kw(t, ["phase", "etape"]) && (/\d\s*(%|pour ?cent|pourcent)/.test(`${raw} ${t}`) || /\b(a|vers)\s+\d{1,3}\b/.test(t)) && kw(t, ["avancement", "avance", "progression", "mets", "met", "passe", "regle", "modifie", "change", "maj"]) },
];

export const INTENTS = [
  { id: "help", k: ["aide", "help", "que peux", "que sais", "tu fais quoi", "tu sais faire", "comment ca marche", "exemples", "capacites", "fonctionnalites", "quoi faire"] },
  { id: "alerts", k: ["alerte", "alertes", "probleme", "problemes", "risque", "risques", "danger", "depassement", "depasse", "anomalie", "anomalies", "attention", "urgent", "en retard", "retard"] },
  { id: "compare", k: ["compare", "comparer", "comparaison", "evolution", "par rapport", "versus", "mois precedent vs"] },
  { id: "top", k: ["top", "flop", "classement", "plus gros", "plus grosse", "plus depense", "plus avance", "moins avance", "meilleur", "pire", "plus cher", "ranking"] },
  { id: "history", k: ["historique", "recent", "recentes", "activite", "dernieres depenses", "derniers bons de commande", "derniers bc", "dernieres operations", "derniers mouvements", "mouvements"] },
  { id: "week", k: ["agenda", "prevu", "programme", "a venir", "au programme", "planifie"] },
  { id: "unpaid", k: ["a regler", "a payer", "impaye", "impayes", "dette", "dettes", "reste a payer", "non regle", "je dois", "dois je", "doit on", "dois", "creanciers"] },
  { id: "tobuy", k: ["a acheter", "a commander", "reste a commander", "acheter", "achats", "manque", "approvisionnement", "approvisionner"] },
  { id: "pending", k: ["reception", "livraison", "livraisons", "attente", "attendu", "attendus", "attend", "pas livre", "pas encore recu", "bons de commande", "bon de commande", "bc", "commandes", "commande", "fournisseur", "fournisseurs", "arrivage", "arrivages"] },
  { id: "quotes", k: ["devis", "devi", "proposition", "propositions", "offre", "offres"] },
  { id: "budget", k: ["budget", "par nature", "nature", "reste a depenser", "enveloppe", "engage", "decaisse", "decaissement", "marche", "contrat"] },
  { id: "expenses", k: ["depense", "depenses", "depense", "frais", "debours", "sorties d argent", "j ai depense", "combien depense", "depensons", "depensees"] },
  { id: "funds", k: ["fonds", "fond", "versement", "versements", "tresorerie", "solde", "argent disponible", "argent dispo", "disponible", "apport", "apports", "caisse", "liquidite", "cash"] },
  { id: "stock", k: ["stock", "stocks", "materiau", "materiaux", "restant", "restants", "consommation", "consommations", "consomme", "consommes", "magasin"] },
  { id: "phases", k: ["phase", "phases", "planning", "etape", "etapes", "calendrier", "gantt"] },
  { id: "summary", k: ["resume", "bilan", "apercu", "tableau de bord", "dashboard", "vue d ensemble", "situation generale", "statistique", "statistiques", "point", "ou en est", "ou on en est", "global", "synthese"] },
  { id: "projects", k: ["chantier", "chantiers", "avancement", "projet", "projets", "en cours", "actifs", "actif", "progression", "avance"] },
];

for (const i of INTENTS) for (const k of i.k) for (const w of k.split(" ")) if (w.length >= 3) STOP.add(w);

export function detectIntent(q) {
  const t = norm(q);
  const action = ACTION_RULES.find((r) => r.test(t, String(q || "")));
  if (action) return action.id;
  // « livraisons cette semaine » → programme de la semaine
  if (kw(t, ["livraison", "livraisons", "phases", "phase"]) && /\bsemaine\b/.test(t) && !kw(t, ["depense", "depenses"])) return "week";
  const hit = INTENTS.find((i) => kw(t, i.k));
  return hit ? hit.id : null;
}

/** Fabrique la fonction de réponse ; `api` = objet api.js injecté ; `clientUrl(token)` = clientDocumentUrl. */
export function createBatiproResponder(api, { now = () => new Date(), ttlMs = 60_000, clientUrl = (tok) => `/batipro/public/document/${tok}` } = {}) {
  const cache = new Map();
  const load = async (key, fn) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    const data = await fn();
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  const arr = (r) => (Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : []);
  const projects = () => load("projects", async () => arr(await api.projects()));
  const docs = (type) => load(`docs:${type}`, async () => arr(await api.documents(null, type)));
  const budget = (id) => load(`budget:${id}`, () => api.budgetSummary(id));
  const funds = (id) => load(`funds:${id}`, () => api.projectFunds(id));
  const phases = (id) => load(`phases:${id}`, async () => arr(await api.phases(id)));
  const phaseDetail = (id) => load(`phase-detail:${id}`, () => api.phaseDetail(id));
  const materials = (id) => load(`mats:${id}`, async () => arr(await api.materials({ projectId: id })));

  // Mémoire de conversation
  const mem = { project: null, doc: null, list: [], listKind: null, lastIntent: null, queue: null };
  const remember = (kind, items) => { mem.list = items; mem.listKind = kind; if (items.length === 1) { if (kind === "project") mem.project = items[0]; else mem.doc = items[0]; } };

  const cancel = { label: "Annuler", ghost: true, run: () => { mem.queue = null; return "Annulé : rien n’a été fait."; } };
  const needsList = (t) => /\b(le|la|les)\s+(premier|premiere|deuxieme|dernier|derniere)\b/.test(t);

  /** Chantier visé : cité, sinon mémoire (si pronom) ou unique chantier actif. { project } ou { text }. */
  async function pickProject(q, { fallbackMemory = true } = {}) {
    const ps = await projects();
    const hits = findProjects(ps.filter((p) => p.isActive !== 0), q);
    if (hits.length === 1) return { project: hits[0] };
    if (hits.length > 1) return { text: `Plusieurs chantiers correspondent. Précise :\n\n${hits.slice(0, 6).map((p) => `• ${projectLabel(p)}`).join("\n")}` };
    if (fallbackMemory && mem.project) return { project: mem.project };
    const act = ps.filter(isActiveProject);
    if (act.length === 1) return { project: act[0] };
    return { text: act.length ? `Pour quel chantier ? Cite son nom. Chantiers actifs :\n\n${act.slice(0, 8).map((p) => `• ${projectLabel(p)}`).join("\n")}` : "Aucun chantier actif." };
  }

  /** Document visé parmi `pool` : numéro, ordinal, mémoire, fournisseur/chantier. { doc } | { docs } | { text }. */
  function pickDoc(pool, q, kind) {
    const t = norm(q);
    const byNumber = findDocsByNumber(pool, q);
    if (byNumber.length === 1) return { doc: byNumber[0] };
    if (byNumber.length > 1) return { text: `Plusieurs documents correspondent :\n\n${byNumber.slice(0, 6).map((d) => `• ${d.number} — ${d.projectName || ""}`).join("\n")}\n\nPrécise le numéro complet.` };
    if (/\b(bc|dev|devis|fac)\s*\d/.test(t)) return { text: "Je ne trouve pas ce document parmi ceux concernés par cette action." };
    const memList = mem.listKind === kind ? mem.list.filter((d) => pool.some((p) => p.id === d.id)) : [];
    const ord = ordinalIndex(t);
    if (ord != null && memList.length) {
      const d = ord === -1 ? memList[memList.length - 1] : memList[ord];
      return d ? { doc: d } : { text: `Il n’y a pas d’élément n°${ord + 1} dans la dernière liste (${memList.length}).` };
    }
    if (wantsAll(t) && memList.length) return { docs: memList };
    const bySupplier = matchByName(pool, q, (d) => [d.supplierName, d.subcontractorName, d.projectName]);
    if (bySupplier.length === 1) return { doc: bySupplier[0] };
    if (bySupplier.length > 1) return { text: `Plusieurs documents correspondent :\n\n${bySupplier.slice(0, 6).map((d) => `• ${d.number || `#${d.id}`} — ${d.supplierName || ""} · ${d.projectName || ""}`).join("\n")}\n\nPrécise le numéro.` };
    if (mem.doc && mem.listKind === kind && pool.some((d) => d.id === mem.doc.id) && (/\b(le|la|lui|celui|celle|ci)\b/.test(t) || t.split(" ").length <= 3)) return { doc: mem.doc };
    if (memList.length === 1) return { doc: memList[0] };
    if (pool.length === 1) return { doc: pool[0] };
    return { text: null };
  }

  /* ----- Actions d'écriture (récap + Confirmer/Annuler) ----- */
  async function expenseFlow(q) {
    const example = "Exemple : « enregistre une dépense de 50 $ transport pour Villa : essence camion ».";
    const amount = parseMoneyAmount(q);
    if (!amount) return `Quel montant ? ${example}`;
    const r = await pickProject(q);
    if (!r.project) return r.text;
    const p = r.project;
    const said = mentionedCurrency(q);
    if (said && p.currencyCode && said !== String(p.currencyCode).toUpperCase()) {
      return `Le chantier ${projectLabel(p)} est en ${p.currencyCode}. Une dépense dans une autre devise demande un taux de change : je ne convertis jamais, saisis-la depuis l’écran Dépenses.`;
    }
    if (!p.currencyId) return `Le chantier ${projectLabel(p)} n’a pas de devise définie : saisis cette dépense depuis l’écran Dépenses.`;
    const category = inferCategory(q);
    const colon = String(q).includes(":") ? String(q).slice(String(q).indexOf(":") + 1).trim() : "";
    const designation = (colon || catLabel(category)).slice(0, 200);
    const day = /\bhier\b/.test(norm(q)) ? iso(addDays(startOfDay(now()), -1)) : (parseExplicitDate(q, now()) || iso(now()));
    const b = await budget(p.id).catch(() => null);
    const warn = b && num(b.funds_available) < amount ? `Attention : fonds disponibles ${money(b.funds_available, p.currencyCode)}, inférieurs à cette dépense.` : "";
    const text = ["Je vais enregistrer cette dépense :", `• Chantier : ${projectLabel(p)}`, `• Montant TTC : ${money(amount, p.currencyCode)} (devise du chantier)`, `• Catégorie : ${catLabel(category)}`, `• Désignation : ${designation}`, `• Date : ${fmtDay(day)}`, warn, "", "Je confirme ?"].filter((x) => x !== "").join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer la dépense",
        run: async () => {
          await api.createExpense({
            project_id: Number(p.id), category, designation, expense_date: day, currency_id: Number(p.currencyId), amount_ttc: amount,
            beneficiary_kind: "text", beneficiary_name: "",
          });
          cache.clear();
          return `Dépense de ${money(amount, p.currencyCode)} enregistrée sur ${projectLabel(p)}. ✅`;
        },
      }, cancel],
    };
  }

  async function consumeFlow(q) {
    const example = "Exemple : « sors 10 sacs de ciment pour Villa ».";
    const quantity = parseQuantity(q);
    if (!quantity) return `Quelle quantité ? ${example}`;
    const r = await pickProject(q);
    if (!r.project) return r.text;
    const p = r.project;
    const mats = (await materials(p.id)).filter((m) => num(m.remaining) > 0 || num(m.received) > 0);
    if (!mats.length) return `Aucun matériau en stock sur ${projectLabel(p)} : réceptionne d’abord un bon de commande.`;
    const hits = matchByName(mats, q.replace(new RegExp(escapeRe(projectLabel(p)), "i"), " "), (m) => [m.name]);
    if (!hits.length) return `Quel matériau ? Stock de ${projectLabel(p)} :\n\n${mats.slice(0, 8).map((m) => `• ${m.name} (restant ${num(m.remaining)} ${m.unit || ""})`).join("\n")}\n\n${example}`;
    if (hits.length > 1) return `Plusieurs matériaux correspondent :\n\n${hits.slice(0, 6).map((m) => `• ${m.name} (restant ${num(m.remaining)} ${m.unit || ""})`).join("\n")}\n\nPrécise le nom.`;
    const m = hits[0];
    if (quantity > num(m.remaining)) return `Stock insuffisant : ${num(m.remaining)} ${m.unit || ""} restant(s) de ${m.name} sur ${projectLabel(p)}.`;
    const phs = await phases(p.id).catch(() => []);
    const ph = matchByName(phs, q, (x) => [x.label]);
    const phase = ph.length === 1 ? ph[0] : null;
    const text = ["Je vais déclarer cette sortie de stock :", `• Chantier : ${projectLabel(p)}`, `• Matériau : ${m.name}`, `• Quantité : ${quantity} ${m.unit || ""}`.trim(), phase ? `• Phase : ${phase.label}` : "• Phase : aucune", `• Restant après sortie : ${(Math.round((num(m.remaining) - quantity) * 1000) / 1000)} ${m.unit || ""}`.trim(), "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Déclarer la sortie",
        run: async () => {
          await api.createStockMovement({ project_id: Number(p.id), material_id: Number(m.id), phase_id: phase ? Number(phase.id) : undefined, quantity, note: undefined });
          cache.clear();
          return `Sortie de ${quantity} ${m.unit || ""} de ${m.name} enregistrée sur ${projectLabel(p)}. ✅`.replace("  ", " ");
        },
      }, cancel],
    };
  }

  async function nextDocFor(kind, q, eligible, { allowAll = true } = {}) {
    const t = norm(q);
    if (isFollowNext(t) && mem.queue?.kind === kind) {
      const nxt = mem.queue.docs.shift();
      if (!nxt) { mem.queue = null; return { text: "Il n’y a plus rien dans la file." }; }
      return { doc: nxt, fromQueue: true };
    }
    const pool = eligible;
    if (!pool.length) return { text: null };
    mem.queue = null;
    const r = pickDoc(pool, q, kind === "share" ? "quote" : "po");
    if (r.docs && allowAll) {
      const list = r.docs.filter((d) => pool.some((x) => x.id === d.id));
      if (!list.length) return { text: "Aucun élément de la dernière liste n’est concerné." };
      const [first, ...rest] = list;
      mem.queue = { kind, docs: rest };
      return { doc: first, batch: list.length };
    }
    return r;
  }
  const queueHint = (kind) => (mem.queue?.kind === kind && mem.queue.docs.length ? `\n\nIl en reste ${mem.queue.docs.length} : écris « suivant » pour passer au suivant.` : "");

  async function receiveFlow(q) {
    const pos = (await docs("purchase_order")).filter((d) => ["sent", "confirmed", "partially_received"].includes(d.status));
    if (!pos.length) return "Aucun bon de commande en attente de réception.";
    const r = await nextDocFor("receive", q, pos);
    if (!r.doc) return r.text || `Quel bon de commande ? Écris « réceptionne BC-… ». En attente :\n\n${pos.slice(0, 8).map((d) => `• ${d.number || `#${d.id}`} — ${d.supplierName || ""} · ${d.projectName || ""}`).join("\n")}`;
    const d = r.doc;
    mem.doc = d;
    const full = await api.getDocument(d.id);
    const tracked = (full.lines || []).filter((l) => l.materialId != null).map((l) => ({ l, remaining: Math.max(0, num(l.quantity) - num(l.receivedQuantity)) })).filter((x) => x.remaining > 0);
    if (!tracked.length) return `${d.number || `BC #${d.id}`} n’a aucune quantité suivie en stock à réceptionner. Si besoin, fais-le depuis l’écran Bons de commande.`;
    let chosen = tracked.map((x) => ({ line_id: x.l.id, quantity: x.remaining, label: x.l.designation, partial: false }));
    const qty = parseQuantity(q);
    const said = norm(q);
    if (qty && !kw(said, ["tout", "tous", "complet", "entier", "integralite"])) {
      const hits = matchByName(tracked.map((x) => x.l), q, (l) => [l.designation]);
      if (hits.length !== 1) {
        if (tracked.length === 1) hits.splice(0, hits.length, tracked[0].l);
        else return `Quelle ligne de ${d.number || `BC #${d.id}`} ? Lignes à réceptionner :\n\n${tracked.slice(0, 8).map((x) => `• ${x.l.designation} (reste ${x.remaining})`).join("\n")}\n\nExemple : « réceptionne 20 sacs de ciment du ${d.number || "BC"} ».`;
      }
      const tr = tracked.find((x) => x.l.id === hits[0].id);
      if (qty > tr.remaining) return `Trop : il ne reste que ${tr.remaining} à réceptionner pour « ${tr.l.designation} ».`;
      chosen = [{ line_id: tr.l.id, quantity: qty, label: tr.l.designation, partial: true }];
    }
    const day = parseExplicitDate(q, now()) || iso(now());
    const text = [`Je vais enregistrer cette réception sur ${d.number || `BC #${d.id}`} (${d.supplierName || "fournisseur"}, ${d.projectName || "chantier"}) :`, ...chosen.map((c) => `• ${c.label} : ${c.quantity}`), `• Date : ${fmtDay(day)}`, chosen[0].partial ? "• Réception partielle" : "• Toutes les quantités restantes", "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer la réception",
        run: async () => {
          await api.receiveDocument(d.id, { lines: chosen.map((c) => ({ line_id: c.line_id, quantity: c.quantity })), note: undefined, received_date: day });
          cache.clear();
          return `Réception enregistrée sur ${d.number || `BC #${d.id}`}. ✅${queueHint("receive")}`;
        },
      }, cancel],
    };
  }

  async function confirmPoFlow(q) {
    const all = await docs("purchase_order");
    const pos = all.filter((d) => d.status === "sent");
    if (!pos.length) return "Aucun bon de commande « envoyé » à confirmer côté fournisseur.";
    const r = await nextDocFor("confirm", q, pos);
    if (!r.doc) return r.text || `Quel bon de commande ? Écris « confirme BC-… ». À confirmer :\n\n${pos.slice(0, 8).map((d) => `• ${d.number || `#${d.id}`} — ${d.supplierName || ""} · ${d.projectName || ""}`).join("\n")}`;
    const d = r.doc;
    mem.doc = d;
    const ps = await projects();
    const p = ps.find((x) => Number(x.id) === Number(d.projectId));
    if (d.currencyId && p?.currencyId && Number(d.currencyId) !== Number(p.currencyId)) {
      return `${d.number || `BC #${d.id}`} est en ${d.currencyCode}, le chantier en ${p.currencyCode} : la confirmation demande un taux de change, je ne convertis jamais. Fais-la depuis l’écran Bons de commande.`;
    }
    const expected = parseExplicitDate(q.replace(/.*\blivraison\b/i, "livraison "), now());
    const dateGiven = /\blivr/i.test(q) && expected;
    const text = [`Je vais confirmer ${d.number || `BC #${d.id}`} comme confirmé par le fournisseur :`, `• Fournisseur : ${d.supplierName || "—"}`, `• Chantier : ${d.projectName || "—"}`, `• Montant : ${money(d.totalTtc, d.currencyCode)}`, dateGiven ? `• Livraison prévue : ${fmtDay(expected)}` : "• Pas de date de livraison renseignée", "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Confirmer le bon de commande",
        run: async () => {
          await api.confirmDocument(d.id, { supplier_reference: undefined, expected_delivery_date: dateGiven ? expected : undefined });
          cache.clear();
          return `${d.number || `BC #${d.id}`} confirmé par le fournisseur. ✅${queueHint("confirm")}`;
        },
      }, cancel],
    };
  }

  async function shareFlow(q) {
    const t = norm(q);
    if (kw(t, ["facture", "factures"]) && !kw(t, ["devis"])) return "L’envoi d’une facture se fait depuis l’écran Factures : je n’ai pas d’envoi de facture au client dans l’assistant. Pour un devis, écris « envoie le devis … au client ».";
    const quotes = (await docs("quote")).filter((d) => ["draft", "sent", "viewed"].includes(d.status));
    if (!quotes.length) return "Aucun devis à partager (brouillon, envoyé ou consulté).";
    const r = await nextDocFor("share", q, quotes);
    if (!r.doc) return r.text || `Quel devis ? Écris « envoie le devis DEV-… au client ». En cours :\n\n${quotes.slice(0, 8).map((d) => `• ${d.number || `#${d.id}`} — ${d.projectName || ""} (${QUOTE_STATUS_FR[d.status]})`).join("\n")}`;
    const d = r.doc;
    mem.doc = d;
    const text = [`Je vais générer le lien client du devis ${d.number || `#${d.id}`} :`, `• Chantier : ${d.projectName || "—"}`, `• Montant : ${money(d.totalTtc, d.currencyCode)}`, `• Statut actuel : ${QUOTE_STATUS_FR[d.status] || d.status}${d.status === "draft" ? " (passera à « envoyé »)" : ""}`, "", "Aucun message n’est envoyé automatiquement : je te donne le lien à transmettre au client. Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Générer le lien client",
        run: async () => {
          const res = await api.shareDocument(d.id);
          cache.clear();
          return `Lien du devis ${d.number || `#${d.id}`} (valable 30 jours) :\n${clientUrl(res.token)}\n\nCopie-le et envoie-le au client.${queueHint("share")}`;
        },
      }, cancel],
    };
  }

  async function phaseProgressFlow(q) {
    const percent = parsePercent(q);
    if (percent == null) return "Quel pourcentage ? Exemple : « avancement de la phase Fondations à 60 % ».";
    const r = await pickProject(q);
    if (!r.project) return r.text;
    const p = r.project;
    const phs = await phases(p.id);
    if (!phs.length) return `Aucune phase sur ${projectLabel(p)}.`;
    const hits = matchByName(phs, q.replace(new RegExp(escapeRe(projectLabel(p)), "i"), " "), (x) => [x.label]);
    if (!hits.length) return `Quelle phase de ${projectLabel(p)} ?\n\n${phs.slice(0, 10).map((x) => `• ${x.label} (${num(x.progress)} %)`).join("\n")}`;
    if (hits.length > 1) return `Plusieurs phases correspondent :\n\n${hits.slice(0, 6).map((x) => `• ${x.label}`).join("\n")}\n\nPrécise le nom.`;
    const ph = hits[0];
    const text = ["Je vais mettre à jour l’avancement :", `• Chantier : ${projectLabel(p)}`, `• Phase : ${ph.label}`, `• Avancement : ${num(ph.progress)} % → ${percent} %`, `• Statut inchangé : ${PHASE_STATUS_FR[ph.status] || ph.status}`, "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [{
        label: "Mettre à jour la phase",
        run: async () => {
          // Même payload que l'écran Planning (PhaseModal) : la phase telle qu'elle est, seul l'avancement change.
          await api.updatePhase(ph.id, {
            project_id: p.id, label: ph.label, position: Number(ph.position || 0),
            status: ph.status || "A_venir", progress: percent,
            start_date: ph.startDate || null, end_date: ph.endDate || null,
            planned_budget: ph.plannedBudget === "" || ph.plannedBudget == null ? undefined : Number(ph.plannedBudget),
            planned_duration_days: ph.plannedDurationDays === "" || ph.plannedDurationDays == null ? undefined : Number(ph.plannedDurationDays),
            cap_mode: ph.capMode || "planning",
            currency_id: ph.currencyId || p.currencyId ? Number(ph.currencyId || p.currencyId) : undefined,
          });
          cache.clear();
          return `Avancement de « ${ph.label} » mis à ${percent} %. ✅`;
        },
      }, cancel],
    };
  }

  /* ----- Lectures ----- */
  async function activeProjects() { return (await projects()).filter(isActiveProject); }
  async function fundsFor(ps) {
    return (await Promise.all(ps.slice(0, 10).map(async (project) => { try { const r = await funds(project.id); return { project, summary: r?.summary_by_currency || [] }; } catch { return { project, summary: [] }; } })));
  }

  async function read(intent, q) {
    const t = norm(q);
    const period = parsePeriod(q, now());
    const currency = mentionedCurrency(q);
    const label = period ? ` (${period.label})` : "";
    const ps = await projects();
    const named = findProjects(ps, q);
    let project = named.length === 1 ? named[0] : null;
    if (!project && named.length === 0 && mem.project && (/\b(lui|celui|ce chantier|son|sa|ses|celui ci|ci)\b/.test(t) || /^et /.test(t))) project = mem.project;
    if (named.length > 1) return `Plusieurs chantiers correspondent :\n\n${named.slice(0, 6).map((p) => `• ${projectLabel(p)}`).join("\n")}\n\nPrécise le nom.`;
    if (project) mem.project = project;
    mem.lastIntent = intent;
    const act = ps.filter(isActiveProject);
    const scope = project ? [project] : act;

    switch (intent) {
      case "help": return HELP;
      case "projects": { remember("project", act); return answerProjects(project ? [project] : ps, { onlyActive: !project }); }
      case "budget": {
        if (project) return answerBudget(project, await budget(project.id).catch(() => null));
        const bs = await Promise.all(act.slice(0, 8).map(async (p) => [p, await budget(p.id).catch(() => null)]));
        return bs.length ? bs.map(([p, b]) => answerBudget(p, b, { brief: true })).join("\n\n———\n\n") : "Aucun chantier actif.";
      }
      case "funds": return answerFunds(await fundsFor(scope));
      case "pending": {
        const st = /\bbrouillon/.test(t) ? ["draft"] : /\bpartiel/.test(t) ? ["partially_received"] : /\bconfirm/.test(t) ? ["confirmed"] : PO_OPEN;
        const list = pendingPOs(await docs("purchase_order"), { statuses: st, period, currency, project });
        remember("po", list.slice(0, 15));
        return answerPendingPO(list, now(), { label: `${project ? ` pour ${projectLabel(project)}` : ""}${label}` });
      }
      case "unpaid": { const rows = unpaidPOs(await docs("purchase_order"), { currency, project }); remember("po", rows.slice(0, 15).map((x) => x.d)); return answerUnpaid(rows); }
      case "quotes": {
        const st = /\baccepte/.test(t) ? ["accepted"] : /\brefuse/.test(t) ? ["refused"] : /\bbrouillon/.test(t) ? ["draft"] : QUOTE_OPEN;
        const list = openQuotes(await docs("quote"), { period, currency, project, statuses: st });
        remember("quote", list.slice(0, 15));
        return answerQuotes(list);
      }
      case "tobuy": {
        const entries = [];
        for (const p of scope.slice(0, 6)) {
          const phs = await phases(p.id).catch(() => []);
          for (const ph of phs.slice(0, 12)) {
            const d = await phaseDetail(ph.id).catch(() => null);
            if (d?.materials_to_buy?.length) entries.push({ project: p, phase: ph, items: d.materials_to_buy });
          }
        }
        return answerToBuy(entries);
      }
      case "stock": {
        const r = project ? { project } : await pickProject(q);
        if (!r.project) return r.text;
        mem.project = r.project;
        return answerStock(r.project, await materials(r.project.id));
      }
      case "phases": {
        const r = project ? { project } : await pickProject(q);
        if (!r.project) return r.text;
        mem.project = r.project;
        return answerPhases(r.project, await phases(r.project.id));
      }
      case "expenses": return answerExpenses(expenseDocs(await docs("expense"), { period, currency, project }), { label: `${project ? ` sur ${projectLabel(project)}` : ""}${label}${currency ? ` en ${currency}` : ""}` });
      case "compare": return answerCompare(await docs("expense"), now());
      case "top": return answerTop(act);
      case "alerts": {
        const budgets = await fundsFor(act);
        return answerAlerts(buildAlerts({ projects: act, pos: await docs("purchase_order"), budgets, now: now() }));
      }
      case "history": {
        const r = project ? { project } : await pickProject(q);
        if (!r.project) return r.text;
        mem.project = r.project;
        return answerHistory(r.project, await docs("expense"), await docs("purchase_order"));
      }
      case "week": {
        const phasesByProject = await Promise.all(scope.slice(0, 8).map(async (p) => ({ project: p, phases: await phases(p.id).catch(() => []) })));
        return answerWeek({ pos: await docs("purchase_order"), phasesByProject, now: now() });
      }
      case "summary": return answerSummary({ projects: ps, pos: await docs("purchase_order"), quotes: await docs("quote"), expenses: await docs("expense"), now: now() });
      default: return null;
    }
  }

  async function projectOverview(project) {
    mem.project = project;
    const [b, f] = await Promise.all([budget(project.id).catch(() => null), fundsFor([project])]);
    return [`${projectLabel(project)} — avancement ${num(project.progress)} %, statut ${project.status || "—"}`, "", answerBudget(project, b, { brief: true }), "", answerFunds(f)].join("\n");
  }

  async function respond(q) {
    const t = norm(q);
    if (!t) return HELP;
    // Suite d'un lot (« suivant »)
    if (mem.queue && isFollowNext(t)) {
      if (mem.queue.kind === "receive") return receiveFlow(q);
      if (mem.queue.kind === "confirm") return confirmPoFlow(q);
      if (mem.queue.kind === "share") return shareFlow(q);
    }
    const intent = detectIntent(q);
    switch (intent) {
      case "expense": return expenseFlow(q);
      case "consume": return consumeFlow(q);
      case "receive": return receiveFlow(q);
      case "confirmPo": return confirmPoFlow(q);
      case "share": return shareFlow(q);
      case "phaseProgress": return phaseProgressFlow(q);
      default: break;
    }
    if (intent) { const a = await read(intent, q); if (a != null) return a; }

    // Sans intention claire : numéro de document, nom de chantier, ou suite de conversation.
    const allDocs = [...(await docs("purchase_order")), ...(await docs("quote"))];
    const byNum = findDocsByNumber(allDocs, q);
    if (byNum.length === 1) { mem.doc = byNum[0]; mem.listKind = byNum[0].type === "quote" ? "quote" : "po"; mem.list = [byNum[0]]; return docDetail(byNum[0]); }
    const ps = await projects();
    const named = findProjects(ps, q);
    if (named.length === 1) {
      if (mem.lastIntent && /^et\b|^pour\b|^et pour\b/.test(t) && !["help", "summary"].includes(mem.lastIntent)) { const a = await read(mem.lastIntent, q); if (a != null) return a; }
      return projectOverview(named[0]);
    }
    if (named.length > 1) return `Plusieurs chantiers correspondent :\n\n${named.slice(0, 6).map((p) => `• ${projectLabel(p)}`).join("\n")}\n\nPrécise le nom.`;
    // « et lui ? », « et le mois dernier ? », « et en USD ? » : on rejoue la dernière lecture.
    if (mem.lastIntent && (/^et\b/.test(t) || parsePeriod(q, now()) || mentionedCurrency(q) || /\b(lui|celui ci|celle ci)\b/.test(t))) {
      const a = await read(mem.lastIntent, q);
      if (a != null) return a;
    }
    if (mem.project && /\b(son|sa|ses|lui|celui ci)\b/.test(t) && !needsList(t)) return projectOverview(mem.project);
    return `Je n’ai pas compris la question. ${HELP}`;
  }

  function docDetail(d) {
    const isQuote = d.type === "quote";
    const bal = cents(d.totalTtc) - cents(d.paidAmount);
    return [
      `${isQuote ? "Devis" : "Bon de commande"} ${d.number || `#${d.id}`} — ${d.projectName || "chantier ?"}`,
      `• Statut : ${(isQuote ? QUOTE_STATUS_FR : PO_STATUS_FR)[d.status] || d.status}`,
      d.supplierName ? `• Fournisseur : ${d.supplierName}` : null,
      `• Montant TTC : ${money(d.totalTtc, d.currencyCode)}`,
      !isQuote ? `• Payé : ${money(d.paidAmount, d.currencyCode)}, reste ${money(bal / 100, d.currencyCode)}` : null,
      d.expectedDeliveryDate ? `• Livraison prévue : ${fmtDay(d.expectedDeliveryDate)}` : null,
    ].filter(Boolean).join("\n");
  }

  /** Recommandations calculées sur les vraies données. */
  async function recommendations() {
    const [ps, pos, quotes] = await Promise.all([projects(), docs("purchase_order").catch(() => []), docs("quote").catch(() => [])]);
    const out = [];
    const act = ps.filter(isActiveProject);
    const al = buildAlerts({ projects: act, pos, budgets: [], now: now() });
    if (al.length) out.push({ icon: "⚠️", tag: "Alertes", title: "Quelles sont les alertes ?", text: `${plural(al.length, "alerte détectée", "alertes détectées")} (budget, livraisons).` });
    const pend = pendingPOs(pos);
    if (pend.length) out.push({ icon: "📦", tag: "Livraisons", title: "Quels bons de commande sont en attente de réception ?", text: `${plural(pend.length, "bon de commande attend", "bons de commande attendent")} une réception.` });
    const unpaid = unpaidPOs(pos);
    if (unpaid.length) out.push({ icon: "💳", tag: "Fournisseurs", title: "Que dois-je aux fournisseurs ?", text: `${plural(unpaid.length, "bon de commande reste", "bons de commande restent")} à régler : ${joinTotals(sumByCurrency(unpaid, (x) => x.bal / 100, (x) => x.d.currencyCode))}.` });
    const oq = openQuotes(quotes);
    if (oq.length) out.push({ icon: "📝", tag: "Devis", title: "Quels devis sont en cours ?", text: `${plural(oq.length, "devis est en cours", "devis sont en cours")}.` });
    if (act.length) out.push({ icon: "🏗️", tag: "Chantiers", title: "Quels chantiers sont en cours ?", text: `${plural(act.length, "chantier actif", "chantiers actifs")}.` });
    return out;
  }

  return { respond, recommendations, clearCache: () => cache.clear(), _mem: mem };
}
