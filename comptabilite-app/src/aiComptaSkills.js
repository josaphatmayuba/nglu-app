/* ============================================================================
   Assistant Comptabilité — compétences locales, sans LLM ni abonnement.
   Sécurité : l'assistant ne lit/écrit QUE via les fonctions existantes de
   `api.js` (session de l'utilisateur) → mêmes droits, même whitelist
   middleware, mêmes contrôles serveur.
   Écritures (créer un fournisseur, créer un projet, soumettre une dépense ou
   une recette AU CIRCUIT D'APPROBATION) : UNIQUEMENT sur demande, après
   récapitulatif + clic « Confirmer » (une confirmation par pièce) ; mêmes
   payloads que les écrans Fournisseurs, Projets et Analytique > Dépense.
   Il ne comptabilise jamais directement, n'approuve, n'annule, ne
   contre-passe, ne supprime, ne paie et ne transfère JAMAIS. Les montants ne
   sont jamais arrondis ni convertis ; chaque devise reste séparée.
============================================================================ */

export function norm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9+ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function plural(n, one, many) {
  return `${n} ${n > 1 ? many : one}`;
}

/* ---------- Montants exacts (BigInt en centimes, jamais de flottant) ---------- */

export function toCents(s) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s ?? "0").trim());
  if (!m) return 0n;
  const c = BigInt(m[2]) * 100n + BigInt(((m[3] || "") + "00").slice(0, 2));
  return m[1] ? -c : c;
}

export function fromCents(c) {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`;
}

/** « 1 250,50 » : séparateur de milliers + 2 décimales exactes de la chaîne source. */
export function fmtExact(s) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s ?? "0").trim());
  if (!m) return String(s ?? "0");
  return `${m[1]}${m[2].replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f")},${((m[3] || "") + "00").slice(0, 2)}`;
}

export function fmtCents(c, code) {
  return `${fmtExact(fromCents(c))}${code ? ` ${code}` : ""}`;
}

/** Code de devise lisible depuis une ligne API (jamais en dur). */
export function curCode(row) {
  const c = row?.code || row?.currencyCode || row?.symbol || row?.currencySymbol;
  return c ? String(c).trim() : "(devise non précisée)";
}

/** Totaux par devise : Map code → centimes. Jamais de somme entre devises. */
export function sumByCurrency(items, amountOf, codeOf = curCode) {
  const map = new Map();
  for (const it of items || []) {
    const code = codeOf(it);
    map.set(code, (map.get(code) || 0n) + toCents(amountOf(it)));
  }
  return map;
}

function totalsLine(map) {
  const parts = [...map.entries()].map(([code, c]) => fmtCents(c, code));
  return parts.length ? parts.join(" · ") : "—";
}

export function fmtDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

export function todayIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function monthStartIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

const asList = (v, key) => (Array.isArray(v) ? v : Array.isArray(v?.[key]) ? v[key] : Array.isArray(v?.data) ? v.data : Array.isArray(v?.rows) ? v.rows : []);

/* ---------- Lectures métier (fonctions pures, testées) ---------- */

const KIND_FR = { cash_central: "Caisse centrale", cash_sub: "Sous-caisses", bank: "Banques", mobile_money: "Mobile Money" };
const KIND_ORDER = ["cash_central", "cash_sub", "bank", "mobile_money"];

/** Comptes de trésorerie visibles (même filtre que l'écran Trésorerie : sans « écart de caisse »). */
export function visibleTreasury(accts) {
  return (accts || []).filter((a) => !/[eé]cart de caisse/i.test(a?.name || ""));
}

export function answerCash(accts) {
  const list = visibleTreasury(accts);
  if (!list.length) return "Aucun compte de trésorerie (caisse, banque, mobile money) n’est configuré.";
  const out = ["Soldes de trésorerie (par devise, jamais additionnés entre devises) :"];
  for (const kind of KIND_ORDER) {
    const group = list.filter((a) => a.kind === kind);
    if (!group.length) continue;
    const total = new Map();
    const lines = [];
    for (const a of group) {
      const bals = (a.balances || []).filter((b) => toCents(b.balance) !== 0n);
      for (const b of bals) total.set(curCode(b), (total.get(curCode(b)) || 0n) + toCents(b.balance));
      lines.push(`  - ${a.name} : ${bals.length ? bals.map((b) => fmtCents(toCents(b.balance), curCode(b))).join(" · ") : "solde nul"}`);
    }
    out.push("", `${KIND_FR[kind]} — total ${totalsLine(total)}`, ...lines.slice(0, 12));
    if (lines.length > 12) out.push(`  … et ${lines.length - 12} autre(s). Écran Trésorerie pour la liste complète.`);
  }
  return out.join("\n");
}

/** Factures d'achat avec un reste dû strictement positif, les plus grosses d'abord. */
export function unpaidPurchaseInvoices(rows) {
  return (rows || [])
    .filter((r) => toCents(r?.dueAmount) > 0n)
    .sort((a, b) => Number(toCents(b.dueAmount) - toCents(a.dueAmount)));
}

export function answerPayables(rows) {
  const list = unpaidPurchaseInvoices(rows);
  if (!list.length) return "Aucune facture fournisseur à payer : tout est réglé.";
  const totals = sumByCurrency(list, (r) => r.dueAmount, (r) => curCode(r));
  const lines = list.slice(0, 12).map((r) =>
    `• ${r.supplierName || `Fournisseur #${r.supplierId}`} — ${r.invoiceMemoNo || `#${r.id}`} (${fmtDay(r.date)}) : reste ${fmtCents(toCents(r.dueAmount), curCode(r))} sur ${fmtCents(toCents(r.totalAmount), curCode(r))}`);
  const more = list.length > 12 ? `\n… et ${list.length - 12} autre(s). Écran Factures fournisseurs pour la liste complète.` : "";
  return `${plural(list.length, "facture fournisseur reste à payer", "factures fournisseurs restent à payer")} — total dû : ${totalsLine(totals)}\n\n${lines.join("\n")}${more}`;
}

const MODULE_FR = {
  farmos_expense: "Dépense FarmOS",
  payroll: "Paie (HR)",
  purchase: "Facture d’achat",
  maintenance: "Maintenance (immobilier)",
  comptabilite: "Saisie Comptabilité",
};

export function answerPending(items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return "Aucune écriture en attente d’approbation.";
  const withAmount = list.filter((i) => i.amount != null);
  const totals = sumByCurrency(withAmount, (i) => i.amount, (i) => curCode(i.currency));
  const lines = list.slice(0, 12).map((i) => {
    const amt = i.amount != null ? ` — ${fmtExact(i.amount)} ${curCode(i.currency)}` : "";
    const what = i.description || i.vendor || i.reference || `#${i.entityId}`;
    return `• ${MODULE_FR[i.entityType] || i.entityType} : ${what}${amt}`;
  });
  const more = list.length > 12 ? `\n… et ${list.length - 12} autre(s).` : "";
  return `${plural(list.length, "écriture attend", "écritures attendent")} une approbation${withAmount.length ? ` — montants par devise : ${totalsLine(totals)}` : ""}\n\n${lines.join("\n")}${more}\n\nL’approbation se fait depuis l’écran Approbations : je ne valide jamais à ta place.`;
}

/** Charges ou produits (income-statement) par nature et par devise. */
export function answerStatement(statement, kind, label) {
  const rows = kind === "revenue" ? statement?.revenue : statement?.expenses;
  const list = (rows || []).filter((r) => toCents(r.amount) !== 0n);
  const word = kind === "revenue" ? "Recettes" : "Dépenses";
  if (!list.length) return `${word} ${label} : aucune écriture comptabilisée.`;
  const byCur = new Map();
  for (const r of list) {
    const code = curCode(r);
    if (!byCur.has(code)) byCur.set(code, []);
    byCur.get(code).push(r);
  }
  const out = [`${word} ${label}, par nature et par devise :`];
  for (const [code, items] of byCur) {
    const total = items.reduce((t, r) => t + toCents(r.amount), 0n);
    out.push("", `${code} — total ${fmtCents(total, code)}`);
    items.sort((a, b) => Number(toCents(b.amount) - toCents(a.amount)));
    items.slice(0, 10).forEach((r) => out.push(`  - ${r.subAccount || r.account || "Compte"} : ${fmtCents(toCents(r.amount), code)}`));
    if (items.length > 10) out.push(`  … et ${items.length - 10} autre(s) nature(s).`);
  }
  out.push("", "Seules les écritures déjà comptabilisées sont comptées (pas celles en attente d’approbation).");
  return out.join("\n");
}

export function answerSuppliers(list, q) {
  const all = (list || []).filter((s) => s?.status !== false && s?.status !== "false" && s?.status !== 0);
  const words = norm(q).split(" ").filter((w) => w.length >= 3 && !SUPPLIER_STOP.has(w));
  if (words.length) {
    const hits = all.filter((s) => { const n = norm(s.name); return words.every((w) => n.includes(w)); });
    if (hits.length) {
      return `${plural(hits.length, "fournisseur correspond", "fournisseurs correspondent")} :\n\n${hits.slice(0, 8).map((s) => `• ${s.name}${s.supplierType ? ` (${s.supplierType})` : ""}${s.paymentTerms ? ` — paiement : ${s.paymentTerms}` : ""}`).join("\n")}`;
    }
  }
  if (!all.length) return "Aucun fournisseur enregistré. Dis « crée un fournisseur » pour en ajouter un.";
  return `${plural(all.length, "fournisseur actif", "fournisseurs actifs")}${all.length ? " :\n\n" + all.slice(0, 15).map((s) => `• ${s.name}`).join("\n") : ""}${all.length > 15 ? `\n… et ${all.length - 15} autre(s).` : ""}`;
}

const SUPPLIER_STOP = new Set(["les", "des", "liste", "fournisseur", "fournisseurs", "combien", "quels", "quel", "mes", "tous", "actifs", "montre", "affiche", "donne", "est", "sont", "que", "qui", "pour"]);

export function answerProjects(list) {
  const arr = Array.isArray(list) ? list : [];
  if (!arr.length) return "Aucun projet (axe analytique) enregistré. Dis « crée un projet » pour en ajouter un.";
  const lines = arr.slice(0, 15).map((p) => `• ${p.name}${p.donor ? ` — financeur : ${p.donor}` : ""}`);
  return `${plural(arr.length, "projet", "projets")} :\n\n${lines.join("\n")}${arr.length > 15 ? `\n… et ${arr.length - 15} autre(s).` : ""}`;
}

/* ---------- Saisie : téléphone, fournisseur, projet ---------- */

/** Numéro international normalisé (défaut RDC +243) ou null si ambigu. */
export function normalizePhone(raw) {
  const s = String(raw || "").trim();
  const digits = s.replace(/\D/g, "");
  if (!digits) return null;
  if (s.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.startsWith("00")) return digits.length >= 10 && digits.length <= 17 ? `+${digits.slice(2)}` : null;
  if (digits.startsWith("243") && digits.length === 12) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 10) return `+243${digits.slice(1)}`;
  if (digits.length === 9) return `+243${digits}`;
  return null;
}

const PHONE_RE = /(\+?\d[\d ().-]{6,}\d)/;

/** { name, phone, phoneRaw } extraits de « crée un fournisseur X tel +243… ». */
export function parseSupplier(q) {
  let s = String(q || "");
  const pm = PHONE_RE.exec(s);
  const phoneRaw = pm ? pm[1].trim() : "";
  if (pm) s = s.replace(pm[0], " ");
  const after = /fournisseur\s*(.*)$/i.exec(s);
  let name = (after ? after[1] : s)
    .replace(/\b(t[eé]l[eé]phone|t[eé]l|num[eé]ro|numero|phone|gsm|au|avec|le|de)\b\s*[:=]?\s*$/gi, " ")
    .replace(/\b(t[eé]l[eé]phone|t[eé]l|num[eé]ro|numero|phone|gsm)\b\s*[:=]?/gi, " ")
    .replace(/^[\s:,-]+|[\s:,-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  name = name.replace(/^(nomm[eé]|appel[eé]|nom)\s*:?\s*/i, "").trim();
  return { name, phoneRaw, phone: phoneRaw ? normalizePhone(phoneRaw) : null };
}

/** { name, donor, hasBudget } extraits de « crée un projet X financeur Y ». */
export function parseProject(q) {
  const s = String(q || "");
  const after = /projet\s*(.*)$/i.exec(s);
  const rest = (after ? after[1] : "").replace(/^(nomm[eé]|appel[eé]|nom)\s*:?\s*/i, "");
  const cut = /\b(financeur|bailleur|donateur|donor|budget)\b/i.exec(rest);
  const name = (cut ? rest.slice(0, cut.index) : rest).replace(/^[\s:,-]+|[\s:,-]+$/g, "").replace(/\s+/g, " ").trim();
  const dm = /\b(?:financeur|bailleur|donateur|donor)\b\s*[:=]?\s*(.+?)(?=\s+budget\b|$)/i.exec(rest);
  const donor = dm ? dm[1].replace(/^[\s:,-]+|[\s:,-]+$/g, "").trim() : "";
  return { name, donor, hasBudget: /\bbudget\b/i.test(rest) };
}

/* ---------- Tolérance aux fautes (Levenshtein) ---------- */

export function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Mot ≥5 lettres à distance ≤1 (≤2 si ≥8 lettres) = même mot. */
export function closeWord(w, k) {
  if (w === k) return true;
  if (w.length < 5 || k.length < 5) return false;
  return lev(w, k) <= (Math.max(w.length, k.length) >= 8 ? 2 : 1);
}

const KEYWORDS = ("depense depenses recette recettes revenus revenu produits charges charge change changes caisse caisses tresorerie solde soldes "
  + "banque banques fournisseur fournisseurs facture factures payer impayees approbation approbations attente enregistre enregistrer saisis saisir "
  + "projet projets compare comparer comparaison precedent precedente dernier derniere semaine resume synthese situation grand livre compte comptes "
  + "mouvements historique classement meilleurs principaux anciennes retard echeance creer ajoute ajouter nouveau nouvelle transfert transferer "
  + "approuve approuver valide valider annule annuler supprime supprimer encaissement encaissements paiement ecriture ecritures annee aujourd "
  + "janvier fevrier avril juillet septembre octobre novembre decembre combien quelles montre donne liste depuis cette total totaux achats achat "
  + "ventes vente mobile money comptabilise comptabiliser releve evolution versus").split(" ");
const KW = new Set(KEYWORDS);
const SENSITIVE = new Set("transfert transferer approuve approuver valide valider annule annuler supprime supprimer comptabilise comptabiliser".split(" "));

/** Corrige les mots-clés mal tapés / mal dictés (les mots inconnus restent tels quels). */
export function fixTypos(t) {
  return String(t || "").split(" ").map((w) => {
    if (w.length < 5 || KW.has(w) || /\d/.test(w)) return w;
    let best = null, bd = 9;
    for (const k of KEYWORDS) {
      if (k.length < 5) continue;
      const d = lev(w, k);
      if (d < bd) { bd = d; best = k; }
    }
    // Mots d'actions interdites : distance 1 seulement (« transport » ne devient jamais « transfert »).
    const max = best && SENSITIVE.has(best) ? 1 : w.length >= 8 ? 2 : 1;
    return best && bd <= max ? best : w;
  }).join(" ");
}

/** Minuscules sans accents, ponctuation conservée (dates 01/12). */
function plain(s) {
  return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/* ---------- Périodes, dates, devises, montants ---------- */

const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function mkDate(d, m, y, now) {
  let yy = y ? Number(y) : now.getFullYear();
  if (yy < 100) yy += 2000;
  const dt = new Date(yy, Number(m) - 1, Number(d));
  if (dt.getMonth() !== Number(m) - 1 || dt.getDate() !== Number(d)) return null;
  return dt;
}

function range(start, end, name) {
  return { startDate: todayIso(start), endDate: todayIso(end), label: `${name} (${fmtDay(todayIso(start))} au ${fmtDay(todayIso(end))})` };
}

/** Période citée dans la question, ou null. { startDate, endDate, label, named? } */
export function parsePeriod(q, now) {
  const p = plain(q);
  const t = norm(q);
  const y = now.getFullYear(), mo = now.getMonth();
  const D = "(\\d{1,2})[\\/.-](\\d{1,2})(?:[\\/.-](\\d{2,4}))?";
  let m = new RegExp(`\\bdu\\s+${D}\\s+au\\s+${D}`).exec(p);
  if (m) {
    const a = mkDate(m[1], m[2], m[3], now), b = mkDate(m[4], m[5], m[6] || m[3], now);
    if (a && b && a <= b) return range(a, b, "de la période");
  }
  m = new RegExp(`\\b(?:depuis|a partir du|apres)\\s+(?:le\\s+)?${D}`).exec(p);
  if (m) {
    let a = mkDate(m[1], m[2], m[3], now);
    if (a && !m[3] && a > now) a = mkDate(m[1], m[2], y - 1, now);
    if (a && a <= now) return range(a, now, `depuis le ${fmtDay(todayIso(a))}`);
  }
  if (/\baujourd ?hui\b/.test(t)) return range(now, now, "d’aujourd’hui");
  if (/\bhier\b/.test(t)) { const h = new Date(y, mo, now.getDate() - 1); return range(h, h, "d’hier"); }
  const monday = new Date(y, mo, now.getDate() - ((now.getDay() + 6) % 7));
  if (/\bsemaine (derniere|passee|precedente)\b/.test(t)) {
    const a = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
    return range(a, new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6), "de la semaine dernière");
  }
  if (/\bcette semaine\b|\bsemaine en cours\b/.test(t)) return range(monday, now, "de la semaine");
  if (/\bmois (dernier|passe|precedent)\b/.test(t)) return range(new Date(y, mo - 1, 1), new Date(y, mo, 0), "du mois dernier");
  if (/\b(annee (derniere|passee|precedente)|an dernier|an passe)\b/.test(t)) return range(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31), `de ${y - 1}`);
  if (/\b(cette annee|annee en cours|depuis janvier)\b/.test(t)) return range(new Date(y, 0, 1), now, `de ${y}`);
  for (let i = 0; i < 12; i++) {
    const mm = new RegExp(`\\b${MONTHS[i]}\\b(?:\\s+(\\d{4}))?`).exec(t);
    if (mm) {
      const yy = mm[1] ? Number(mm[1]) : (i > mo ? y - 1 : y);
      const end = new Date(yy, i + 1, 0);
      const r = range(new Date(yy, i, 1), end > now ? now : end, `de ${MONTHS_FR[i]} ${yy}`);
      return { ...r, named: true, year: yy, month: i };
    }
  }
  if (/\b(ce mois|mois en cours|du mois|ce mois ci)\b/.test(t)) return range(new Date(y, mo, 1), now, "du mois en cours");
  return null;
}

/** Date d'une pièce : « hier », « le 20/12[/2026] » ; défaut = aujourd'hui. { iso } ou { error }. */
export function parseEntryDate(q, now) {
  const p = plain(q);
  const t = norm(q);
  if (/\bhier\b/.test(t)) return { iso: todayIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)) };
  const m = /\b(?:le|du|date)\s+(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?/.exec(p);
  if (m) {
    const d = mkDate(m[1], m[2], m[3], now);
    if (!d) return { error: "La date n’est pas valide." };
    if (todayIso(d) > todayIso(now)) return { error: "La date est dans le futur : donne une date passée ou aujourd’hui." };
    return { iso: todayIso(d) };
  }
  return { iso: todayIso(now) };
}

/** Codes devise cités (uniquement parmi ceux de la base). */
export function parseCurrencies(q, codes) {
  const known = new Map((codes || []).filter(Boolean).map((c) => [String(c).toLowerCase(), String(c)]));
  const found = new Set();
  for (const w of norm(q).split(" ")) if (known.has(w)) found.add(known.get(w));
  const raw = plain(q);
  const alias = [[/\$|\bdollars?\b/, "usd"], [/\bfrancs?\b|\bfc\b/, "cdf"], [/€|\beuros?\b/, "eur"]];
  for (const [re, code] of alias) if (re.test(raw) && known.has(code)) found.add(known.get(code));
  return [...found];
}

/** « 1 250,50 » / « 1250.5 » / « 5 000 » → "1250.50" exact ; > 2 décimales = erreur (jamais arrondi). */
export function parseAmountToken(tok) {
  const t = String(tok).replace(/[\u202f\u00a0]/g, " ").trim();
  let int = t, dec = "";
  const c = t.lastIndexOf(",");
  if (c >= 0) { int = t.slice(0, c); dec = t.slice(c + 1); }
  else {
    const dots = (t.match(/\./g) || []).length;
    const after = t.slice(t.lastIndexOf(".") + 1);
    if (dots === 1 && after.length !== 3) { int = t.slice(0, t.lastIndexOf(".")); dec = after; }
  }
  int = int.replace(/[ .]/g, "");
  if (!/^\d+$/.test(int) || !/^\d*$/.test(dec)) return { error: `Montant « ${tok} » illisible.` };
  if (dec.length > 2) return { error: `Le montant « ${tok} » a plus de 2 décimales : je n’arrondis jamais, précise-le.` };
  const value = `${BigInt(int)}.${(dec + "00").slice(0, 2)}`;
  if (toCents(value) <= 0n) return { error: "Le montant doit être positif." };
  return { value };
}

/** Montants présents dans la phrase (dates, ordinaux et numéros de téléphone retirés). */
export function parseAmounts(q) {
  const s = plain(q)
    .replace(/\b\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?\b/g, " ")
    .replace(/\b\d{1,2}\.\d{1,2}\.\d{4}\b/g, " ")
    .replace(/\b\d{1,2}\s*(?:e|eme|er|re|ieme)\b/g, " ");
  const out = [];
  for (const m of s.matchAll(/\d[\d \u202f\u00a0.,]*\d|\d/g)) out.push(parseAmountToken(m[0].replace(/[ .,]+$/, "")));
  return out;
}

/* ---------- Correspondance par nom (tolérante aux fautes) ---------- */

const NAME_STOP = new Set(("les des une pour par avec sur dans compte comptes paye payee payes payer du de la le au aux et en ou un "
  + "depense depenses recette recettes enregistre enregistrer saisis saisir note ajoute ajouter cree creer passe comptabilise usd cdf eur "
  + "dollar dollars franc francs projet libelle motif objet hier aujourd hui date montre donne liste quel quelle quels quelles "
  + "grand livre historique mouvements releve fournisseur fournisseurs factures facture ses son sa lui elle encaissement encaisse encaissee vente achat "
  + "qui que quoi est sont combien tous toutes depuis mois semaine annee dernier derniere precedent").split(" "));

function nameTokens(s) {
  return norm(s).split(" ").filter((w) => w.length >= 3 && !NAME_STOP.has(w) && !/^\d+$/.test(w));
}

/** Meilleures correspondances (ex aequo = ambiguïté à lever par l'utilisateur). */
export function matchByName(list, q, nameOf = (x) => x?.name) {
  const qw = norm(q).split(" ").filter((w) => w.length >= 3);
  const scored = [];
  for (const it of list || []) {
    const nw = nameTokens(nameOf(it));
    if (!nw.length) continue;
    let hit = 0, strong = false;
    for (const w of nw) {
      if (qw.some((x) => x === w || closeWord(x, w) || (w.length >= 5 && x.length >= 5 && (x.startsWith(w) || w.startsWith(x))))) {
        hit++;
        if (w.length >= 5) strong = true;
      }
    }
    if (hit && (hit === nw.length || strong)) scored.push({ it, hit, full: hit === nw.length });
  }
  if (!scored.length) return [];
  const best = Math.max(...scored.map((s) => s.hit));
  let top = scored.filter((s) => s.hit === best);
  if (top.length > 1 && top.filter((s) => s.full).length === 1) top = top.filter((s) => s.full);
  return top.map((s) => s.it);
}

/** Ordinal dans une réponse courte : « le 2e », « le premier », « le dernier » (-1). */
export function parseOrdinal(t) {
  const s = norm(t);
  if (/\b(dernier|derniere)\b/.test(s)) return -1;
  const m = /\b(\d{1,2})\s*(?:e|eme|er|re|ieme)\b/.exec(s) || /\b(?:numero|no)\s*(\d{1,2})\b/.exec(s) || /^(?:le |la )?(\d{1,2})$/.exec(s);
  if (m) return Number(m[1]);
  const words = { premier: 1, premiere: 1, deuxieme: 2, second: 2, seconde: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, sixieme: 6, septieme: 7, huitieme: 8, neuvieme: 9, dixieme: 10 };
  for (const [w, n] of Object.entries(words)) if (new RegExp(`\\b${w}\\b`).test(s)) return n;
  return null;
}

function pickFrom(items, n) {
  if (!items?.length || n == null) return null;
  return n === -1 ? items[items.length - 1] : items[n - 1] || null;
}

/* ---------- Nouvelles lectures (fonctions pures) ---------- */

const dayOf = (v) => String(v || "").slice(0, 10);
const inPeriod = (v, p) => !p || (dayOf(v) >= p.startDate && dayOf(v) <= p.endDate);
const accType = (a) => a?.account?.type || a?.accountType || a?.type || "";

/** Comparaison période / période précédente, par devise (jamais de somme entre devises). */
export function answerCompare(cur, prev, curLabel, prevLabel, kinds = ["expense", "revenue"]) {
  const out = [`Comparaison ${curLabel} / ${prevLabel} (par devise, montants exacts) :`];
  for (const kind of kinds) {
    const rowsOf = (st) => ((kind === "revenue" ? st?.revenue : st?.expenses) || []).filter((r) => toCents(r.amount) !== 0n);
    const a = rowsOf(cur), b = rowsOf(prev);
    const ta = sumByCurrency(a, (r) => r.amount), tb = sumByCurrency(b, (r) => r.amount);
    const codes = [...new Set([...ta.keys(), ...tb.keys()])];
    out.push("", kind === "revenue" ? "Recettes" : "Dépenses");
    if (!codes.length) { out.push("  - aucune écriture sur les deux périodes"); continue; }
    for (const code of codes) {
      const x = ta.get(code) || 0n, y = tb.get(code) || 0n, d = x - y;
      out.push(`  - ${code} : ${fmtCents(x, code)} contre ${fmtCents(y, code)} → ${d > 0n ? "+" : ""}${fmtCents(d, code)}`);
      const nat = new Map();
      for (const r of a.filter((r) => curCode(r) === code)) nat.set(r.subAccount || "Compte", (nat.get(r.subAccount || "Compte") || 0n) + toCents(r.amount));
      for (const r of b.filter((r) => curCode(r) === code)) nat.set(r.subAccount || "Compte", (nat.get(r.subAccount || "Compte") || 0n) - toCents(r.amount));
      const ups = [...nat.entries()].filter(([, v]) => v > 0n).sort((p, q) => Number(q[1] - p[1])).slice(0, 3);
      if (ups.length) out.push(`    plus forte hausse : ${ups.map(([n, v]) => `${n} +${fmtCents(v, code)}`).join(" · ")}`);
    }
  }
  out.push("", "Seules les écritures comptabilisées sont comptées.");
  return out.join("\n");
}

/** Grand livre d'un compte : totaux débit/crédit/solde PAR DEVISE + dernières lignes. */
export function answerAccountLedger(account, data, label) {
  const lines = asList(data, "lines");
  const name = account?.name || account?.subAccount || "Compte";
  if (!lines.length) return `Grand livre « ${name} »${label ? ` ${label}` : ""} : aucun mouvement.`;
  const by = new Map();
  for (const l of lines) {
    const code = curCode(l);
    const g = by.get(code) || { d: 0n, c: 0n };
    if (l.side === "DEBIT") g.d += toCents(l.amount); else g.c += toCents(l.amount);
    by.set(code, g);
  }
  const out = [`Grand livre « ${name} »${label ? ` ${label}` : ""} — ${plural(lines.length, "mouvement", "mouvements")} :`];
  for (const [code, g] of by) out.push(`• ${code} : débit ${fmtCents(g.d, code)} · crédit ${fmtCents(g.c, code)} · solde (débit − crédit) ${fmtCents(g.d - g.c, code)}`);
  out.push("", "Derniers mouvements :");
  for (const l of lines.slice(-8).reverse()) out.push(`  - ${fmtDay(l.date)} — ${l.particulars || l.reference || "Écriture"} : ${l.side === "DEBIT" ? "débit" : "crédit"} ${fmtCents(toCents(l.amount), curCode(l))}`);
  return out.join("\n");
}

/** Fournisseurs classés par montant facturé, par devise. */
export function topSuppliers(invoices, period) {
  const groups = new Map();
  for (const r of invoices || []) {
    if (!inPeriod(r.date, period)) continue;
    const name = r.supplierName || `Fournisseur #${r.supplierId}`;
    const code = curCode(r);
    const k = `${r.supplierId ?? norm(name)}|${code}`;
    const g = groups.get(k) || { name, supplierId: r.supplierId ?? null, code, total: 0n, due: 0n, count: 0 };
    g.total += toCents(r.totalAmount); g.due += toCents(r.dueAmount); g.count++;
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => (a.code === b.code ? Number(b.total - a.total) : a.code.localeCompare(b.code)));
}

export function answerTopSuppliers(groups, label) {
  if (!groups.length) return `Aucune facture fournisseur ${label}.`;
  const out = [`Principaux fournisseurs ${label} (montant facturé, par devise) :`];
  let i = 0;
  for (const code of [...new Set(groups.map((g) => g.code))]) {
    out.push("", code);
    for (const g of groups.filter((x) => x.code === code).slice(0, 5)) {
      i++;
      out.push(`  ${i}. ${g.name} : ${fmtCents(g.total, code)} (${plural(g.count, "facture", "factures")}${g.due > 0n ? `, reste dû ${fmtCents(g.due, code)}` : ""})`);
    }
  }
  return out.join("\n");
}

/** Historique des factures d'un fournisseur. */
export function answerSupplierHistory(supplier, invoices, period, label) {
  const name = supplier?.name || "Fournisseur";
  const rows = (invoices || []).filter((r) =>
    (supplier?.id != null && r.supplierId != null ? Number(r.supplierId) === Number(supplier.id) : norm(r.supplierName) === norm(name)) && inPeriod(r.date, period));
  if (!rows.length) return `Aucune facture pour « ${name} »${label ? ` ${label}` : ""}.`;
  const total = sumByCurrency(rows, (r) => r.totalAmount);
  const due = sumByCurrency(rows.filter((r) => toCents(r.dueAmount) > 0n), (r) => r.dueAmount);
  const sorted = [...rows].sort((a, b) => dayOf(b.date).localeCompare(dayOf(a.date)));
  return [
    `« ${name} » — ${plural(rows.length, "facture", "factures")}${label ? ` ${label}` : ""}`,
    `• Facturé : ${totalsLine(total)}`,
    `• Reste dû : ${due.size ? totalsLine(due) : "rien"}`,
    "",
    ...sorted.slice(0, 8).map((r) => `  - ${fmtDay(r.date)} ${r.invoiceMemoNo || `#${r.id}`} : ${fmtCents(toCents(r.totalAmount), curCode(r))}${toCents(r.dueAmount) > 0n ? ` (reste ${fmtCents(toCents(r.dueAmount), curCode(r))})` : " (soldée)"}`),
  ].join("\n");
}

/** Factures impayées plus anciennes que N jours (date de facture). */
export function oldUnpaid(rows, now, days = 30) {
  const limit = todayIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
  return unpaidPurchaseInvoices(rows).filter((r) => dayOf(r.date) && dayOf(r.date) <= limit);
}

/* ---------- Intentions ---------- */

const VERB_WRITE = /\b(enregistre|enregistrer|saisis|saisir|ajoute|ajouter|cree|creer|note|noter|passe|passer|comptabilise|comptabiliser|declare|declarer|nouvelle|nouveau)\b/;

export function detectIntent(q) {
  const t = fixTypos(norm(q));
  if (!t) return null;
  if (/\b(aide|help|exemples?|que sais tu|que peux tu|que sais faire|tu sais faire|commandes)\b/.test(t)) return "help";
  if (/\b(approuve|approuver|approuves|valide|valider|rejette|rejeter|annule|annuler|contre passe|contrepasse|contre passer|contre passation|supprime|supprimer|efface|effacer|transfere|transferer|transfert|vire|virer)\b/.test(t) && !/\b(attente|attend|attendent|a approuver|a valider)\b/.test(t)) return "forbidden";
  if (/^(paye|payer|regle|regler|rembourse|rembourser)\b/.test(t) || /\b(je veux|peux tu|tu peux) (payer|regler)\b/.test(t)) return "payInvoice";
  if (VERB_WRITE.test(t) && /\bfactures?\b/.test(t) && !/\bclients?\b/.test(t)) return "recordPurchaseInvoice";
  if (VERB_WRITE.test(t) && /\bfournisseurs?\b/.test(t)) return "createSupplier";
  if (VERB_WRITE.test(t) && /\bprojet\b/.test(t) && !/\b(depenses?|recettes?)\b/.test(t)) return "createProject";
  if (VERB_WRITE.test(t) && /\b(depenses?|recettes?|encaissements?|paiement|ecriture|ventes?|achats?)\b/.test(t)) return "recordEntry";
  if (/\b(envoie|envoyer|envoi|relance|relancer|rappel)\b/.test(t) && /\bfacture/.test(t)) return "sendInvoice";
  if (/\bfactures?\b/.test(t) && /\bclients?\b/.test(t)) return "customerInvoices";
  if (/\b(attente|attend|attendent|approbation|approbations|a approuver|a valider)\b/.test(t)) return "pending";
  if (/\b(compare|comparer|comparaison|par rapport|versus|vs|evolution|progression)\b/.test(t)) return "compare";
  if (/\b(top|plus gros|principaux|meilleurs|classement)\b/.test(t) && /\bfournisseurs?\b/.test(t)) return "topSuppliers";
  if (/\ba qui (on )?(achete|paye|depense) le plus\b/.test(t)) return "topSuppliers";
  if (/\b(anciennes?|vieilles?|retard|plus de \d+ jours|depuis longtemps)\b/.test(t) && /\b(factures?|fournisseurs?|impayees?)\b/.test(t)) return "oldPayables";
  if (/\b(grand livre|mouvements?|releve)\b/.test(t) || (/\bcompte\b/.test(t) && /\b(historique|detail|solde du)\b/.test(t))) return "ledger";
  if (/\bhistorique\b/.test(t) || /\b(factures?|achats?) (de|du|d|chez|aupres)\b/.test(t)) return "history";
  if (/\bfournisseurs?\b/.test(t) && /\b(payer|paye|payees?|doit|dois|dus?|impayees?|reste|restent|factures?|echeance)\b/.test(t)) return "payables";
  if (/\bfactures?\b/.test(t) && /\b(payer|impayees?|dues?|a regler|reste)\b/.test(t)) return "payables";
  if (/\b(recettes?|revenus?|produits?|encaissements?|encaisse|ventes?)\b/.test(t)) return "revenues";
  if (/\b(depenses?|charges?)\b/.test(t)) return "expenses";
  if (/\b(caisses?|sous caisses?|solde|soldes|tresorerie|banques?|mobile money|combien (ai je|avons nous) en)\b/.test(t)) return "cash";
  if (/\bprojets?\b/.test(t)) return "projects";
  if (/\bfournisseurs?\b/.test(t)) return "suppliers";
  if (/\b(resume|synthese|situation|point|tableau de bord|bilan rapide)\b/.test(t)) return "summary";
  if (t.split(" ").length <= 5 && parseOrdinal(t) != null && !/\b(mois|semaine|annee|an)\b/.test(t)) return "pick";
  if (/\b(et lui|et elle|lui|celui ci|celle ci|ses|son|sa|details?|tous)\b/.test(t) && t.split(" ").length <= 6) return "followUp";
  return null;
}

/** Écrans de l'app (id de route → libellé exact du menu). */
export const SCREENS = {
  achats: "Factures fournisseurs",
  tresorerie: "Trésorerie",
  approbations: "Approbations",
  grandlivre: "Grand livre",
  fournisseurs: "Fournisseurs",
  analytique: "Analytique (projets)",
  etats: "États financiers",
  ecritures: "Écritures",
};

export const HELP = [
  "Voici ce que je sais faire avec tes données de comptabilité (je comprends les fautes de frappe et la dictée) :",
  "",
  "Lectures",
  "• « Soldes des caisses » ou « soldes en USD »",
  "• « Factures fournisseurs à payer » ; « factures en retard » / « plus de 60 jours »",
  "• « Écritures en attente d’approbation »",
  "• « Dépenses du mois », « recettes de novembre », « dépenses du 01/11 au 15/11 », « depuis le 01/12 »",
  "• « Compare les dépenses avec le mois dernier »",
  "• « Grand livre du compte Transport » (le mois dernier, en CDF…)",
  "• « Top fournisseurs cette année » ; « historique Kasongo » ; « liste des fournisseurs » ; « mes projets »",
  "• « Résumé de la compta »",
  "",
  "Suite de conversation",
  "• Après une liste : « le premier », « le 2e », « le dernier » ; puis « ses factures », « son grand livre »",
  "• « et le mois dernier ? », « et en CDF ? » rejoue la dernière question avec ce filtre",
  "",
  "Actions (toujours après ta confirmation — tu peux répondre « oui » ou « non »)",
  "• « Enregistre une dépense de 50,05 USD compte Carburant payée par Caisse principale projet Forage »",
  "• « Enregistre une recette de 200 USD compte Ventes encaissée Caisse principale le 20/12 libellé vente porcs »",
  "  → la pièce est SOUMISE AU CIRCUIT D’APPROBATION (rien n’est comptabilisé avant l’approbation)",
  "• Plusieurs pièces séparées par « ; » : je les propose une par une, une confirmation chacune",
  "• « Crée un fournisseur Kasongo Matériaux tél 0812345678 » ; « Crée un projet Forage Kikwit financeur UNICEF »",
  "",
  "Je n’approuve, n’annule, ne contre-passe, ne supprime, ne paie et ne transfère jamais rien. Je n’arrondis ni ne convertis aucun montant.",
].join("\n");

/* ---------- Répondeur ---------- */

/**
 * api : objet `api` de comptabilite-app (injecté ; aucun fetch direct ici).
 * Renvoie { respond, recommendations, clearCache }.
 */
export function createComptaResponder(api, { now = () => new Date(), ttlMs = 60_000 } = {}) {
  const cache = new Map();
  const state = { lastIntent: null, lastEntity: null, lastList: null, draft: null };

  async function load(key, fn) {
    const hit = cache.get(key);
    if (hit && now().getTime() - hit.at < ttlMs) return hit.value;
    const value = await fn();
    cache.set(key, { at: now().getTime(), value });
    return value;
  }

  const treasury = () => load("treasury", async () => asList(await api.treasuryAccounts()));
  const invoices = () => load("invoices", async () => asList(await api.purchaseInvoices()));
  const pending = () => load("pending", async () => asList(await api.pendingApprovalDetails()));
  const suppliers = () => load("suppliers", async () => asList(await api.suppliers(), "suppliers"));
  const projects = () => load("projects", async () => asList(await api.projects(), "projects"));
  const accounts = () => load("accounts", async () => asList(await api.accounts(), "balances"));
  const currencies = () => load("currencies", async () => asList(await api.currencies(), "getAllCurrency"));
  const statement = (p) => {
    const d = now();
    const params = p ? { startDate: p.startDate, endDate: p.endDate } : { startDate: monthStartIso(d), endDate: todayIso(d) };
    return load(`is:${params.startDate}:${params.endDate}`, () => api.ledgerIncomeStatement(params));
  };
  const accountLedger = (id, p) => load(`gl:${id}:${p?.startDate || ""}:${p?.endDate || ""}`, () =>
    api.ledgerAccount(id, p ? { startDate: p.startDate, endDate: p.endDate } : {}));

  const cancel = { label: "Annuler", ghost: true, run: async () => "D’accord, rien n’a été enregistré." };
  const nav = (text, screen) => ({ text, actions: [{ label: `Ouvrir l’écran ${SCREENS[screen]}`, go: screen, goText: `J’ouvre l’écran ${SCREENS[screen]}.` }] });
  const activeSup = (s) => s?.status !== false && s?.status !== "false" && s?.status !== 0;

  const monthLabel = () => {
    const d = now();
    return `du mois en cours (${fmtDay(monthStartIso(d))} au ${fmtDay(todayIso(d))})`;
  };

  async function codesKnown() {
    return [...new Set((await currencies().catch(() => [])).map((c) => c?.currencyCode).filter(Boolean))];
  }

  /** Une suite de pièces = une confirmation par pièce, jamais une écriture groupée. */
  async function sequence(segs, build, i = 0, prefix = "") {
    const n = segs.length;
    const tag = n > 1 ? `Pièce ${i + 1}/${n} — ` : "";
    const p = await build(segs[i], n === 1);
    if (typeof p === "string") {
      return `${prefix}${tag}${p}${n > 1 && i < n - 1 ? "\n\nLes pièces suivantes ne sont pas proposées : redis-les une par une." : ""}`;
    }
    return {
      text: `${prefix}${tag}${p.text}`,
      actions: [{
        label: p.label,
        run: async () => {
          const done = await p.run();
          cache.clear();
          return i + 1 < n ? sequence(segs, build, i + 1, `${done}\n\n`) : done;
        },
      }, i > 0
        ? { label: "Annuler", ghost: true, run: async () => "Arrêté : les pièces déjà confirmées restent soumises, les suivantes ne sont pas enregistrées." }
        : cancel],
    };
  }

  const splitSegments = (q) => String(q || "").split(/\s*(?:;|\n)\s*/).map((s) => s.trim()).filter((s) => /[0-9a-z]/i.test(s));

  /* ---- Fournisseur / projet ---- */

  async function supplierOne(q, single) {
    const example = "Exemple : « crée un fournisseur Kasongo Matériaux tél 0812345678 ».";
    const p = parseSupplier(/fournisseur/i.test(q) ? q : `fournisseur ${q}`);
    const ask = (msg) => { if (single) state.draft = { base: q, resume: (x) => sequence([x], supplierOne) }; return msg; };
    if (!p.name) return ask(`Quel est le nom du fournisseur ? ${example}`);
    if (!p.phoneRaw) return ask(`Quel est son téléphone (obligatoire) ? ${example}`);
    if (!p.phone) return `Le numéro « ${p.phoneRaw} » n’est pas clair. Donne-le au format international (ex. +243 81 234 5678) ou local à 10 chiffres.`;
    const existing = (await suppliers()).filter((s) => norm(s.name) === norm(p.name));
    if (existing.length) return `Un fournisseur « ${existing[0].name} » existe déjà. Je n’en crée pas un second : ouvre l’écran Fournisseurs pour le modifier.`;
    return {
      text: ["Je vais créer ce fournisseur :", `• Nom : ${p.name}`, `• Téléphone : ${p.phone}`, "• Type : entreprise, général", "", "Je confirme ?"].join("\n"),
      label: "Confirmer la création",
      run: async () => {
        // Même payload que SupplierModal (écran Fournisseurs).
        await api.createSupplier({ name: p.name, partyType: "company", supplierType: "general", phone: p.phone, domains: ["general"], natures: [] });
        return `Fournisseur « ${p.name} » créé.`;
      },
    };
  }

  async function projectFlow(q) {
    const example = "Exemple : « crée un projet Forage Kikwit financeur UNICEF ».";
    const p = parseProject(q);
    if (!p.name) return `Quel est le nom du projet ? ${example}`;
    if (p.hasBudget) return "Le budget d’un projet (montant + devise) se saisit depuis l’écran Projets. Je peux créer le projet sans budget : redis la phrase sans « budget ».";
    const existing = (await projects()).filter((x) => norm(x.name) === norm(p.name));
    if (existing.length) return `Un projet « ${existing[0].name} » existe déjà. Je n’en crée pas un second.`;
    const text = [
      "Je vais créer ce projet (axe analytique) :",
      `• Nom : ${p.name}`,
      p.donor ? `• Financeur : ${p.donor}` : "• Financeur : aucun",
      "• Budget : aucun (à saisir depuis l’écran Projets)",
      "",
      "Je confirme ?",
    ].join("\n");
    return {
      text,
      actions: [{
        label: "Confirmer la création",
        run: async () => {
          // Même payload que submitProject (écran Projets).
          await api.createProject({ name: p.name, donor: p.donor || undefined, budgetAmount: undefined, currencyId: undefined });
          cache.clear();
          return `Projet « ${p.name} » créé.`;
        },
      }, cancel],
    };
  }

  /* ---- Dépense / recette SOUMISE À APPROBATION ---- */

  function entryKind(q) {
    return /\b(recettes?|encaissements?|encaisse|encaissee|ventes?|revenus?)\b/.test(fixTypos(norm(q))) ? "revenue" : "expense";
  }

  async function entryOne(seg, single, kind) {
    const word = kind === "revenue" ? "recette" : "dépense";
    const ask = (msg, options, optionName) => {
      if (single) state.draft = { base: seg, options, optionName, resume: (x) => sequence([x], (s, one) => entryOne(s, one, kind)) };
      return msg;
    };
    // Libellé explicite (texte d'origine) : exclu de la lecture du montant et des comptes.
    const lm = /(?:libell[eé]|motif|objet)\s*:?\s*(.+)$/i.exec(seg);
    const particularsRaw = lm ? lm[1].trim() : "";
    const body = lm ? seg.slice(0, lm.index) : seg;
    // Montant exact (jamais arrondi)
    const amounts = parseAmounts(body);
    const bad = amounts.find((a) => a.error);
    if (bad) return bad.error;
    if (!amounts.length) return ask(`Quel est le montant de la ${word}, avec sa devise ? Ex. « 50,05 USD ».`);
    if (amounts.length > 1) return ask(`J’ai lu plusieurs montants (${amounts.map((a) => fmtExact(a.value)).join(", ")}). Une pièce = un montant : redis la phrase avec un seul montant, ou sépare les pièces par « ; ».`);
    const amount = amounts[0].value;
    // Devise (depuis la base, jamais en dur)
    const curList = (await currencies()).filter((c) => c?.currencyCode);
    const codes = parseCurrencies(body, curList.map((c) => c.currencyCode));
    if (codes.length > 1) return "Une pièce n’a qu’une devise et je ne convertis jamais : fais une pièce par devise (sépare-les par « ; »), ou utilise l’écran Change.";
    if (!codes.length) return ask(`Dans quelle devise ? (${[...new Set(curList.map((c) => c.currencyCode))].join(", ") || "aucune devise configurée"})`);
    const cur = curList.find((c) => c.currencyCode === codes[0]);
    const currencyId = Number(cur.currencyId ?? cur.id);
    // Date
    const dt = parseEntryDate(body, now());
    if (dt.error) return dt.error;
    let rest = plain(body);
    // Projet (dépense seulement, comme l'écran Analytique > Dépense)
    const pm = /\bprojet\s+(.+?)(?=\s+(?:paye|payee|payes|par|via|depuis|compte|caisse|banque|le\s+\d|encaisse|encaissee)\b|$)/.exec(rest);
    let project = null;
    if (pm) {
      if (kind === "revenue") return "L’imputation d’une recette à un projet n’est pas gérée ici : redis la phrase sans « projet », ou saisis-la depuis l’écran Écritures.";
      const hits = matchByName(await projects(), pm[1]);
      if (!hits.length) return ask(`Je ne trouve pas le projet « ${pm[1]} ». Quel projet ?`);
      if (hits.length > 1) return ask(`Plusieurs projets correspondent :\n${hits.slice(0, 6).map((p, i) => `${i + 1}. ${p.name}`).join("\n")}\nLequel ? (« le 2e »…)`, hits.slice(0, 6), (p) => `projet ${p.name}`);
      project = hits[0];
      rest = rest.replace(pm[0], " ");
    }
    // Comptes de l'org (chargés par l'API)
    const natureType = kind === "revenue" ? "Revenue" : "Expense";
    const tres = visibleTreasury(await treasury());
    const tresIds = new Set(tres.map((a) => Number(a.id)));
    const natures = (await accounts()).filter((a) => accType(a) === natureType && !tresIds.has(Number(a.id)));
    const natHits = matchByName(natures, rest);
    const natLabel = kind === "revenue" ? "compte de produit (recette)" : "compte de charge";
    if (!natHits.length) return ask(`Quel ${natLabel} ? Exemples : ${natures.slice(0, 6).map((a) => a.name).join(", ") || "aucun compte de ce type"}.`);
    if (natHits.length > 1) return ask(`Plusieurs ${kind === "revenue" ? "comptes de produit" : "comptes de charge"} correspondent :\n${natHits.slice(0, 6).map((a, i) => `${i + 1}. ${a.name}`).join("\n")}\nLequel ? (« le 2e »…)`, natHits.slice(0, 6), (a) => a.name);
    const nature = natHits[0];
    const natWords = new Set(nameTokens(nature.name));
    const tHits = matchByName(tres, norm(rest).split(" ").filter((w) => !natWords.has(w)).join(" "));
    const tLabel = kind === "revenue" ? "Encaissée dans quelle caisse / banque" : "Payée par quelle caisse / banque";
    if (!tHits.length) return ask(`${tLabel} ?\n${tres.slice(0, 8).map((a, i) => `${i + 1}. ${a.name}`).join("\n")}`, tres.slice(0, 8), (a) => a.name);
    if (tHits.length > 1) return ask(`${tLabel} ? Plusieurs correspondent :\n${tHits.slice(0, 6).map((a, i) => `${i + 1}. ${a.name}`).join("\n")}`, tHits.slice(0, 6), (a) => a.name);
    const tAcc = tHits[0];
    const particulars = particularsRaw || (kind === "revenue" ? `Recette : ${nature.name}` : project ? `Dépense projet : ${project.name}` : `Dépense : ${nature.name}`);
    const num = Number(amount); // valeur vérifiée à 2 décimales max : aucune perte, aucun arrondi
    // Même construction que l'écran Analytique > Dépense (submitExpense), mais envoyée au circuit d'approbation.
    const lines = kind === "revenue"
      ? [{ accountId: Number(tAcc.id), side: "DEBIT", amount: num }, { accountId: Number(nature.id), side: "CREDIT", amount: num }]
      : [{ accountId: Number(nature.id), side: "DEBIT", amount: num, ...(project ? { projectId: project.id } : {}) }, { accountId: Number(tAcc.id), side: "CREDIT", amount: num }];
    const payload = { date: new Date(dt.iso).toISOString(), particulars, currencyId, sourceModule: "comptabilite", lines };
    return {
      text: [
        `Je vais SOUMETTRE À APPROBATION cette ${word} (rien n’est comptabilisé avant l’approbation) :`,
        `• Date : ${fmtDay(dt.iso)}`,
        `• Montant : ${fmtExact(amount)} ${cur.currencyCode}`,
        kind === "revenue" ? `• Débit (encaissé dans) : ${tAcc.name}` : `• Débit (charge) : ${nature.name}`,
        kind === "revenue" ? `• Crédit (produit) : ${nature.name}` : `• Crédit (payé par) : ${tAcc.name}`,
        ...(project ? [`• Projet : ${project.name}`] : []),
        `• Libellé : ${particulars}`,
        "",
        "Elle ira dans l’écran Approbations ; je ne l’approuve jamais. Je confirme ?",
      ].join("\n"),
      label: "Confirmer la soumission",
      run: async () => {
        const r = await api.submitLedgerForApproval(payload);
        return `${kind === "revenue" ? "Recette" : "Dépense"} de ${fmtExact(amount)} ${cur.currencyCode} soumise à approbation${r?.instanceId ? ` (demande #${r.instanceId})` : ""}.`;
      },
    };
  }

  /* ---- Entités / suite de conversation ---- */

  const remember = (kind, items) => { state.lastList = { kind, items: items || [] }; };

  async function describe(e, q) {
    if (!e) return "De qui ou de quoi parles-tu ? Pose d’abord une question qui affiche une liste (fournisseurs, factures, comptes…).";
    state.lastEntity = e;
    const p = q ? parsePeriod(q, now()) : null;
    if (e.kind === "supplier" || e.kind === "invoice") {
      const sup = e.kind === "invoice" ? { id: e.item.supplierId ?? null, name: e.item.supplierName || `Fournisseur #${e.item.supplierId}` } : e.item;
      state.lastEntity = { kind: "supplier", item: sup };
      const head = e.kind === "invoice" ? `Facture ${e.item.invoiceMemoNo || `#${e.item.id}`} du ${fmtDay(e.item.date)} : ${fmtCents(toCents(e.item.totalAmount), curCode(e.item))}, reste ${fmtCents(toCents(e.item.dueAmount), curCode(e.item))}.\n\n` : "";
      return nav(head + answerSupplierHistory(sup, await invoices(), p, p?.label), "achats");
    }
    if (e.kind === "account") return nav(answerAccountLedger(e.item, await accountLedger(e.item.id, p), p?.label), "grandlivre");
    if (e.kind === "pending") {
      const i = e.item;
      return nav(`${MODULE_FR[i.entityType] || i.entityType} : ${i.description || i.vendor || i.reference || `#${i.entityId}`}${i.amount != null ? ` — ${fmtExact(i.amount)} ${curCode(i.currency)}` : ""}\n\nL’approbation se fait depuis l’écran Approbations : je ne valide jamais à ta place.`, "approbations");
    }
    if (e.kind === "project") return nav(`Projet « ${e.item.name} »${e.item.donor ? ` — financeur : ${e.item.donor}` : ""}. Le rapport (budget, dépenses) est dans l’écran Analytique.`, "analytique");
    return "Je n’ai pas d’information de plus.";
  }

  /* ---- Répondeur principal ---- */

  async function respond(q) {
    const t = norm(q);
    let intent = detectIntent(q);

    // Réponse à une question de précision (brouillon en cours).
    if (state.draft && (intent === null || intent === "pick" || (["cash", "projects", "suppliers", "followUp"].includes(intent) && t.split(" ").length <= 5))) {
      const d = state.draft;
      state.draft = null;
      let add = q;
      if (intent === "pick" && d.options?.length) {
        const it = pickFrom(d.options, parseOrdinal(t));
        if (!it) return `Je n’ai que ${d.options.length} choix : donne le numéro (« le 1er », « le 2e »…).`;
        add = d.optionName(it);
      }
      return d.resume(`${d.base} ${add}`);
    }
    state.draft = null;

    if (intent === "pick") {
      const L = state.lastList;
      if (!L?.items?.length) return "Je n’ai pas de liste en mémoire : pose d’abord une question qui affiche une liste.";
      const it = pickFrom(L.items, parseOrdinal(t));
      if (!it) return `La dernière liste a ${L.items.length} élément(s) : choisis un numéro entre 1 et ${L.items.length}.`;
      return describe({ kind: L.kind, item: it }, q);
    }
    if (intent === "followUp") {
      if (/\btous\b/.test(t) && state.lastList?.items?.length) return "Je n’agis jamais en lot sur une liste : dis-moi l’élément voulu (« le 1er », « le 2e »…).";
      return describe(state.lastEntity, q);
    }
    // « et le mois dernier ? », « et en CDF ? » → rejoue la dernière lecture avec le nouveau filtre.
    if (!intent && state.lastIntent && (/^et\b/.test(t) || parsePeriod(q, now()) || parseCurrencies(q, await codesKnown()).length)) intent = state.lastIntent;

    const p = parsePeriod(q, now());
    const curF = ["cash", "payables", "expenses", "revenues", "compare", "ledger", "topSuppliers", "oldPayables"].includes(intent) ? parseCurrencies(q, await codesKnown()) : [];
    const byCur = (code) => !curF.length || curF.includes(code);
    if (intent && !["help", "forbidden", "recordEntry", "recordPurchaseInvoice", "createSupplier", "createProject", "payInvoice", "sendInvoice", "customerInvoices", "summary"].includes(intent)) state.lastIntent = intent;

    switch (intent) {
      case "help": return HELP;
      case "forbidden":
        return "Je ne fais jamais d’approbation, d’annulation, de contre-passation, de suppression ni de transfert entre caisses : ces actions sensibles se font uniquement depuis les écrans de l’app, avec tes droits et ta confirmation.";
      case "payInvoice":
        return nav("Je ne paie jamais de facture (sortie de caisse) : le règlement se fait depuis l’écran de l’app concernée, avec tes droits. Je peux te lister les factures fournisseurs à payer.", "achats");
      case "recordPurchaseInvoice":
        return nav("Aucun écran de l’app Comptabilité ne crée de facture fournisseur (l’écran Factures fournisseurs liste et approuve seulement ; une facture d’achat exige des lignes produits/stock). Je ne l’invente pas.\n\nSi c’est une charge directe, je peux la soumettre à approbation : « enregistre une dépense de 100 USD compte Achats payée par Caisse principale ».", "achats");
      case "recordEntry": {
        const kind = entryKind(q);
        return sequence(splitSegments(q), (s, one) => entryOne(s, one, kind));
      }
      case "sendInvoice":
      case "customerInvoices":
        return "Les factures clients et leur envoi (email/SMS) ne sont pas gérés dans l’app Comptabilité. Utilise l’écran Facturation de l’app concernée (Domus, BâtiPro…). Ici, je peux te lister les factures fournisseurs à payer.";
      case "createSupplier": return sequence(splitSegments(q), supplierOne);
      case "createProject": return projectFlow(q);
      case "cash": {
        const list = (await treasury()).map((a) => ({ ...a, balances: (a.balances || []).filter((b) => byCur(curCode(b))) }));
        return nav(answerCash(list), "tresorerie");
      }
      case "payables": {
        const rows = (await invoices()).filter((r) => byCur(curCode(r)));
        remember("invoice", unpaidPurchaseInvoices(rows).slice(0, 12));
        return nav(answerPayables(rows), "achats");
      }
      case "oldPayables": {
        const dm = /plus de (\d+) jours/.exec(t);
        const days = dm ? Number(dm[1]) : 30;
        const list = oldUnpaid((await invoices()).filter((r) => byCur(curCode(r))), now(), days);
        remember("invoice", list.slice(0, 12));
        if (!list.length) return `Aucune facture fournisseur impayée de plus de ${days} jours.`;
        return nav(`Impayées depuis plus de ${days} jours (date de facture) :\n\n${answerPayables(list)}`, "achats");
      }
      case "pending": {
        const list = await pending();
        remember("pending", list.slice(0, 12));
        return nav(answerPending(list), "approbations");
      }
      case "expenses":
      case "revenues": {
        const st = await statement(p);
        const filtered = { expenses: (st?.expenses || []).filter((r) => byCur(curCode(r))), revenue: (st?.revenue || []).filter((r) => byCur(curCode(r))) };
        const kind = intent === "revenues" ? "revenue" : "expense";
        remember("account", (kind === "revenue" ? filtered.revenue : filtered.expenses)
          .filter((r) => toCents(r.amount) !== 0n).sort((a, b) => Number(toCents(b.amount) - toCents(a.amount))).map((r) => ({ id: r.id, name: r.subAccount })));
        return nav(answerStatement(filtered, kind, p ? p.label : monthLabel()), "etats");
      }
      case "compare": {
        const d = now();
        let curP, prevP;
        if (p?.named) {
          curP = p;
          prevP = range(new Date(p.year, p.month - 1, 1), new Date(p.year, p.month, 0), "du mois précédent");
        } else {
          curP = range(new Date(d.getFullYear(), d.getMonth(), 1), d, "du mois en cours");
          prevP = range(new Date(d.getFullYear(), d.getMonth() - 1, 1), new Date(d.getFullYear(), d.getMonth(), 0), "du mois dernier");
        }
        const [a, b] = await Promise.all([statement(curP), statement(prevP)]);
        const f = (st) => ({ expenses: (st?.expenses || []).filter((r) => byCur(curCode(r))), revenue: (st?.revenue || []).filter((r) => byCur(curCode(r))) });
        const tt = fixTypos(t);
        const exp = /\b(depenses?|charges?)\b/.test(tt), rev = /\b(recettes?|revenus?|ventes?)\b/.test(tt);
        const kinds = exp && !rev ? ["expense"] : rev && !exp ? ["revenue"] : ["expense", "revenue"];
        return nav(answerCompare(f(a), f(b), curP.label, prevP.label, kinds), "etats");
      }
      case "ledger": {
        const list = (await accounts()).filter((a) => !a.isExchangeClearing);
        const hits = matchByName(list, q);
        let acc = hits.length === 1 ? hits[0] : null;
        if (!hits.length && state.lastEntity?.kind === "account") acc = state.lastEntity.item;
        if (hits.length > 1) {
          remember("account", hits.slice(0, 8));
          return `Plusieurs comptes correspondent :\n${hits.slice(0, 8).map((a, i) => `${i + 1}. ${a.name}`).join("\n")}\nLequel ? (« le 2e »…)`;
        }
        if (!acc) return "De quel compte ? Ex. « grand livre du compte Transport ».";
        state.lastEntity = { kind: "account", item: acc };
        const lines = asList(await accountLedger(acc.id, p), "lines").filter((l) => byCur(curCode(l)));
        return nav(answerAccountLedger(acc, { lines }, p?.label), "grandlivre");
      }
      case "topSuppliers": {
        const d = now();
        const per = p || range(new Date(d.getFullYear(), 0, 1), d, `de ${d.getFullYear()}`);
        const groups = topSuppliers((await invoices()).filter((r) => byCur(curCode(r))), per);
        const shown = [];
        for (const code of [...new Set(groups.map((g) => g.code))]) shown.push(...groups.filter((g) => g.code === code).slice(0, 5));
        remember("supplier", shown.map((g) => ({ id: g.supplierId, name: g.name })));
        return nav(answerTopSuppliers(groups, per.label), "achats");
      }
      case "history": {
        const sups = (await suppliers()).filter(activeSup);
        const inv = await invoices();
        const invNames = [...new Map(inv.map((r) => [r.supplierId ?? norm(r.supplierName), { id: r.supplierId ?? null, name: r.supplierName }])).values()].filter((s) => s.name);
        let hits = matchByName(sups, q);
        if (!hits.length) hits = matchByName(invNames, q);
        if (hits.length > 1) {
          remember("supplier", hits.slice(0, 8));
          return `Plusieurs fournisseurs correspondent :\n${hits.slice(0, 8).map((s, i) => `${i + 1}. ${s.name}`).join("\n")}\nLequel ? (« le 2e »…)`;
        }
        if (hits.length === 1) return describe({ kind: "supplier", item: hits[0] }, q);
        if (state.lastEntity?.kind === "supplier") return describe(state.lastEntity, q);
        remember("invoice", unpaidPurchaseInvoices(inv).slice(0, 12));
        return nav(answerPayables(inv), "achats");
      }
      case "suppliers": {
        const list = await suppliers();
        const hits = nameTokens(q).length ? matchByName(list.filter(activeSup), q) : [];
        if (hits.length === 1) state.lastEntity = { kind: "supplier", item: hits[0] };
        remember("supplier", (hits.length ? hits : list.filter(activeSup)).slice(0, 15));
        return nav(answerSuppliers(list, q), "fournisseurs");
      }
      case "projects": {
        const list = await projects();
        remember("project", list.slice(0, 15));
        return nav(answerProjects(list), "analytique");
      }
      case "summary": {
        const [tr, inv, pend] = await Promise.all([treasury(), invoices(), pending()]);
        const due = sumByCurrency(unpaidPurchaseInvoices(inv), (r) => r.dueAmount, (r) => curCode(r));
        const central = visibleTreasury(tr).filter((a) => a.kind === "cash_central");
        const cash = new Map();
        for (const a of central) for (const b of a.balances || []) cash.set(curCode(b), (cash.get(curCode(b)) || 0n) + toCents(b.balance));
        return [
          "Résumé de la comptabilité :",
          "",
          `• Caisse centrale : ${totalsLine(cash)}`,
          `• Factures fournisseurs à payer : ${unpaidPurchaseInvoices(inv).length} — ${totalsLine(due)}`,
          `• Dont impayées depuis plus de 30 jours : ${oldUnpaid(inv, now(), 30).length}`,
          `• Écritures en attente d’approbation : ${pend.length}`,
        ].join("\n");
      }
      default:
        return `Je n’ai pas compris la question. ${HELP}`;
    }
  }

  /** Recommandations calculées sur les vraies données. */
  async function recommendations() {
    const [inv, pend] = await Promise.all([invoices().catch(() => []), pending().catch(() => [])]);
    const out = [];
    if (pend.length) out.push({ icon: "✅", tag: "Approbations", title: "Quelles écritures sont en attente d’approbation ?", text: `${plural(pend.length, "écriture attend", "écritures attendent")} une approbation avant d’être comptabilisées.` });
    const unpaid = unpaidPurchaseInvoices(inv);
    if (unpaid.length) out.push({ icon: "🧾", tag: "Fournisseurs", title: "Quelles factures fournisseurs sont à payer ?", text: `${plural(unpaid.length, "facture fournisseur a", "factures fournisseurs ont")} un reste dû : ${totalsLine(sumByCurrency(unpaid, (r) => r.dueAmount, (r) => curCode(r)))}.` });
    const old = oldUnpaid(inv, now(), 30);
    if (old.length) out.push({ icon: "⏰", tag: "Retards", title: "Factures fournisseurs en retard de plus de 30 jours", text: `${plural(old.length, "facture impayée date", "factures impayées datent")} de plus de 30 jours : ${totalsLine(sumByCurrency(old, (r) => r.dueAmount))}.` });
    return out;
  }

  return { respond, recommendations, clearCache: () => cache.clear() };
}
