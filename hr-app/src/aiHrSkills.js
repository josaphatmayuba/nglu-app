/* ============================================================================
   Assistant RH — compétences locales, sans LLM ni abonnement.
   Sécurité : l'assistant ne lit les données QUE via les API RH existantes
   (`api.js`, session de l'utilisateur) → mêmes droits, même filtre
   d'organisation, même whitelist middleware, mêmes contrôles serveur.
   Écritures (document, congé, absence, soumission de paie) : UNIQUEMENT sur
   demande, après un récapitulatif et un clic « Confirmer » ; elles appellent
   les mêmes endpoints, avec le même payload, que les écrans RH.
   Aucune suppression, aucune approbation, aucun paiement. Pas de conversion
   de devise, pas d'addition de devises différentes.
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

const arr = (v, key) => (Array.isArray(v) ? v : key && Array.isArray(v?.[key]) ? v[key] : []);

export function staffName(u) {
  return [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim() || u?.username || u?.email || `Employé #${u?.id}`;
}

export function isActiveStaff(u) {
  return !(u?.status === "false" || u?.status === false || u?.status === 0 || u?.isActive === 0 || u?.isActive === false);
}

function plural(n, one, many) {
  return `${n} ${n > 1 ? many : one}`;
}

export function parseDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

export function fmtDay(v) {
  const d = v instanceof Date ? v : parseDay(v);
  if (!d) return "—";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export function isoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const dayOnly = (v) => (v ? String(v).slice(0, 10) : "");

/** Montant exact (jamais arrondi à moins de 2 décimales), devise toujours fournie par les données. */
export function moneyExactDefault(v, sym) {
  const n = Number(v || 0);
  const s = n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${s}${sym ? ` ${sym}` : ""}`;
}

/* ---------- Lectures métier (fonctions pures, testées) ---------- */

export function activeStaff(staff) {
  return (staff || []).filter(isActiveStaff);
}

export function answerHeadcount(staff) {
  const act = activeStaff(staff);
  const inactive = (staff || []).length - act.length;
  if (!act.length) return "Aucun employé actif enregistré.";
  const byDept = new Map();
  for (const u of act) {
    const d = u.department?.name || u.departmentName || "Sans département";
    byDept.set(d, (byDept.get(d) || 0) + 1);
  }
  const lines = [...byDept.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([d, n]) => `• ${d} : ${n}`);
  return `${plural(act.length, "employé actif", "employés actifs")}${inactive ? ` (${inactive} inactif(s))` : ""}.\n\nPar département :\n${lines.join("\n")}`;
}

const LEAVE_STATUS_FR = { pending: "en attente", manager_approved: "approuvé par le chef", approved: "approuvé", rejected: "refusé", cancelled: "annulé" };

export function pendingLeaves(leaves) {
  return (leaves || []).filter((l) => ["pending", "manager_approved"].includes(String(l?.status || "").toLowerCase()));
}

export function answerPendingLeaves(leaves, staff) {
  const list = pendingLeaves(leaves);
  if (!list.length) return "Aucune demande de congé en attente. 👍";
  const lines = list.slice(0, 15).map((l, i) => `${i + 1}. ${nameOf(staff, l.userId)} — ${l.type || "Congé"} du ${fmtDay(l.startDate)} au ${fmtDay(l.endDate)} (${LEAVE_STATUS_FR[String(l.status).toLowerCase()] || l.status})`);
  return `${plural(list.length, "demande de congé est en attente", "demandes de congé sont en attente")} :\n\n${lines.join("\n")}${list.length > 15 ? `\n… et ${list.length - 15} autre(s).` : ""}\n\nLa validation se fait dans l’écran Congés (je ne valide pas à ta place).`;
}

function nameOf(staff, userId) {
  const u = (staff || []).find((x) => String(x.id) === String(userId));
  return u ? staffName(u) : `Employé #${userId}`;
}

/** Congés approuvés couvrant le jour donné + pointages « absent » du jour. */
export function absentToday(leaves, attendances, now = new Date()) {
  const day = isoDay(now);
  const onLeave = (leaves || []).filter((l) => String(l?.status || "").toLowerCase() === "approved" && dayOnly(l.startDate) <= day && dayOnly(l.endDate) >= day);
  const absent = (attendances || []).filter((a) => String(a?.status || "").toLowerCase() === "absent" && dayOnly(a.workDate) === day);
  return { onLeave, absent };
}

export function answerAbsent(leaves, attendances, staff, now = new Date()) {
  const { onLeave, absent } = absentToday(leaves, attendances, now);
  if (!onLeave.length && !absent.length) return `Personne n’est en congé approuvé ni marqué absent aujourd’hui (${fmtDay(now)}).`;
  const out = [`Situation du ${fmtDay(now)} :`];
  if (onLeave.length) out.push("", `En congé (${onLeave.length}) :`, ...onLeave.slice(0, 15).map((l) => `• ${nameOf(staff, l.userId)} — ${l.type || "Congé"}, jusqu’au ${fmtDay(l.endDate)}`));
  if (absent.length) out.push("", `Marqués absents (${absent.length}) :`, ...absent.slice(0, 15).map((a) => `• ${nameOf(staff, a.userId)}`));
  return out.join("\n");
}

export function expiringContracts(contracts, now = new Date(), days = 60) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const limit = new Date(today.getTime() + days * 86_400_000);
  return (contracts || [])
    .filter((c) => !["terminated", "expired", "draft"].includes(String(c?.status || "").toLowerCase()))
    .map((c) => ({ c, end: parseDay(c.endDate) }))
    .filter((x) => x.end && x.end <= limit)
    .sort((a, b) => a.end - b.end);
}

export function answerExpiringContracts(contracts, staff, now = new Date(), days = 60) {
  const list = expiringContracts(contracts, now, days);
  if (!list.length) return `Aucun contrat ne se termine dans les ${days} prochains jours.`;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lines = list.slice(0, 15).map(({ c, end }, i) => {
    const left = Math.round((end - today) / 86_400_000);
    const when = left < 0 ? `échu depuis ${plural(-left, "jour", "jours")}` : left === 0 ? "se termine aujourd’hui" : `dans ${plural(left, "jour", "jours")}`;
    return `${i + 1}. ${nameOf(staff, c.userId)} — ${c.contractType || "Contrat"} : fin le ${fmtDay(end)} (${when})`;
  });
  return `${plural(list.length, "contrat se termine", "contrats se terminent")} bientôt :\n\n${lines.join("\n")}\n\nPour un renouvellement, génère un avenant (« génère un avenant pour <nom> »).`;
}

export const PAY_STATUS_FR = { draft: "brouillon", pending_approval: "en approbation", validated: "validé", rejected: "rejeté", paid: "payé" };

export function currentPeriod(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function monthPayrolls(payrolls, period) {
  return (payrolls || []).filter((p) => String(p?.period || "").slice(0, 7) === period);
}

/** Totaux nets par devise (jamais additionnés entre devises). */
export function netByCurrency(rows, symbolOf, money = moneyExactDefault) {
  const map = new Map();
  for (const p of rows) {
    const sym = symbolOf(p.currencyId) || "";
    map.set(sym, (map.get(sym) || 0) + Number(p.netSalary || 0));
  }
  return [...map.entries()].map(([sym, total]) => money(total, sym));
}

export function answerPayroll(payrolls, period, symbolOf = () => "", money = moneyExactDefault) {
  const rows = monthPayrolls(payrolls, period);
  if (!rows.length) return `Aucun bulletin de paie pour ${period}. Génère la paie du mois depuis l’écran Paie.`;
  const counts = {};
  for (const p of rows) { const s = String(p.status || "draft"); counts[s] = (counts[s] || 0) + 1; }
  const lines = Object.entries(counts).map(([s, n]) => `• ${PAY_STATUS_FR[s] || s} : ${n}`);
  const nets = netByCurrency(rows, symbolOf, money);
  return `Paie ${period} — ${plural(rows.length, "bulletin", "bulletins")} :\n\n${lines.join("\n")}${nets.length ? `\n\nNet total : ${nets.join(" + ")}` : ""}\n\nJe peux soumettre un brouillon pour approbation : « soumets la paie de <nom> ».`;
}

export function employeeDocuments(documents, userId) {
  return (documents || []).filter((d) => String(d.userId) === String(userId));
}

export function answerDocuments(documents, user) {
  const list = employeeDocuments(documents, user.id);
  if (!list.length) return `Aucun document RH au dossier de ${staffName(user)}.`;
  const lines = list.slice(0, 15).map((d) => `• ${d.documentType || "Document"}${d.reference ? ` (${d.reference})` : ""} — ${d.status || "—"}${d.signedAt ? `, signé le ${fmtDay(d.signedAt)}` : ""}`);
  return `${plural(list.length, "document", "documents")} au dossier de ${staffName(user)} :\n\n${lines.join("\n")}`;
}

export function answerSummary({ staff, leaves, attendances, contracts, payrolls }, now = new Date(), symbolOf = () => "") {
  const act = activeStaff(staff).length;
  const { onLeave, absent } = absentToday(leaves, attendances, now);
  const rows = monthPayrolls(payrolls, currentPeriod(now));
  const drafts = rows.filter((p) => ["draft", "rejected"].includes(String(p.status || "draft"))).length;
  return [
    `Résumé RH au ${fmtDay(now)} :`,
    "",
    `• Employés actifs : ${act}`,
    `• Demandes de congé en attente : ${pendingLeaves(leaves).length}`,
    `• En congé aujourd’hui : ${onLeave.length} · absents : ${absent.length}`,
    `• Contrats qui se terminent sous 60 jours : ${expiringContracts(contracts, now).length}`,
    `• Paie ${currentPeriod(now)} : ${rows.length} bulletin(s), ${drafts} à soumettre`,
  ].join("\n");
}


/* ---------- Tolérance aux fautes de frappe / dictée vocale ---------- */

/** Distance de Levenshtein (bornée : au-delà de 3 on renvoie 4). */
export function lev(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 4;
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

const tolOf = (w) => (w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0);

/** Mot de ≥5 lettres à distance ≤1 (≤2 si ≥8 lettres) du mot-clé. */
export function fuzzyEq(w, k) {
  return w === k || (w.length >= 5 && lev(w, k) <= tolOf(w));
}

const VOCAB = [
  "attestation", "certificat", "avenant", "contrat", "contrats", "lettre", "disciplinaire", "autorisation", "document", "documents",
  "genere", "generer", "generez", "soumets", "soumettre", "bulletin", "bulletins", "salaire", "salaires", "absence", "absent", "absente",
  "absents", "conge", "conges", "maladie", "maternite", "paternite", "mission", "effectif", "employe", "employes", "salarie", "salaries",
  "presence", "presences", "resume", "situation", "expirent", "expire", "expiration", "echeance", "renouvellement", "historique", "semaine",
  "prochaine", "prochain", "derniere", "dernier", "precedent", "precedente", "compare", "comparaison", "classement", "alerte", "alertes",
  "surveiller", "enregistre", "enregistrer", "marque", "marquer", "declare", "envoie", "envoyer", "envoyez", "email", "courriel",
  "approbation", "statistique", "departement", "combien", "brouillon", "brouillons", "valide", "valides", "payes", "tableau", "premier",
  "premiere", "deuxieme", "troisieme", "quatrieme", "cinquieme", "demain", "montre", "donne", "liste", "paiement", "personnel", "disponible",
  "janvier", "fevrier", "avril", "juillet", "septembre", "octobre", "novembre", "decembre", "attente", "demande", "demandes", "bientot",
  "aujourd", "mensuel", "evolution", "difference", "toutes", "tous", "transmets", "expedie", "profil", "fiche", "aide",
];
const VOCAB_SET = new Set(VOCAB);

/** Texte normalisé dont les mots mal orthographiés sont ramenés au vocabulaire connu. */
export function canon(q) {
  return norm(q)
    .split(" ")
    .map((w) => {
      if (w.length < 5 || VOCAB_SET.has(w) || /\d/.test(w)) return w;
      const hit = VOCAB.find((k) => fuzzyEq(w, k));
      return hit || w;
    })
    .join(" ")
    .replace(/\b(la|sa|ma|ta|de la|de sa) paye\b/g, "$1 paie");
}

/* ---------- Résolution d'un employé ---------- */

const STOP = new Set(("les des pour une est que qui quel quels quelle quelles avec sur dans mon mes son ses pas combien monsieur madame mme mr genere generer generez cree creer envoie envoyer envoyez envoi enregistre enregistrer soumets soumettre marque marquer declare declarer saisis saisir ajoute ajouter note noter document documents dossier fiche attestation certificat contrat contrats avenant lettre disciplinaire travail conge conges absence absent absente absents maladie mission maternite paternite annuel paie bulletin bulletins salaire salaires employe employes personnel demande demandes demain aujourd hui debut fin jour jours autorisation du de la le un en et janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre mois ce cette motif " +
  "semaine prochaine prochain derniere dernier precedent precedente premier premiere deuxieme troisieme quatrieme cinquieme second seconde tous toutes tout lui elle leur mail email courriel historique parcours alerte alertes liste montre donne dis moi depuis entre selon dont avez vous nous sont etait sera seront compare comparaison evolution classement effectif equipe resume bilan situation valide valides brouillon brouillons payes paye statut attente approbation signe signes expirent expire expiration echeance renouvellement departement service cdd cdi plus moins haut bas petit gros meilleur top flop personne personnes gens agent agents salarie salaries staff prevu planning agenda venir oui non bientot encore deja quand comment pourquoi tres cet ces toute lister montrer affiche afficher donner dire veux voudrais peux pouvez peut fait faire fais ont aux par mais ici hier ans annee mensuel mensuelle montant total totaux devise dollars francs usd cdf eur transmets expedie relance relancer ouvre ouvrir profil sans aucun aucune combien disponible concernant autres autre cela ceci voir savoir connaitre chercher cherche trouve trouver donne aide help bonjour merci svp stp").split(" "));

/** Employés (actifs d'abord) dont le nom correspond à un mot de la question (fautes tolérées). */
export function findEmployees(staff, q) {
  const words = canon(q).split(" ").filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
  if (!words.length) return [];
  const hits = (staff || []).filter((u) => {
    const name = norm(staffName(u)).split(" ").filter(Boolean);
    return words.some((w) => name.some((n) => n === w || (w.length >= 4 && n.startsWith(w)) || fuzzyEq(w, n)));
  });
  return hits.sort((a, b) => Number(isActiveStaff(b)) - Number(isActiveStaff(a)));
}

/** Employé actif visé : { user } ou { text } (précision demandée) ou { text: null } (aucun nom). */
export function resolveEmployee(staff, q) {
  const matches = findEmployees(staff, q).filter(isActiveStaff);
  if (matches.length === 1) return { user: matches[0] };
  if (matches.length > 1) {
    return { text: `Plusieurs employés correspondent. Précise le nom complet :\n\n${matches.slice(0, 5).map((u) => `• ${staffName(u)}`).join("\n")}` };
  }
  return { text: null };
}

/* ---------- Références de conversation : « lui », « le 2e », « tous » ---------- */

const ORD = { premier: 1, premiere: 1, "1er": 1, "1ere": 1, deuxieme: 2, "2e": 2, "2eme": 2, second: 2, seconde: 2, troisieme: 3, "3e": 3, "3eme": 3, quatrieme: 4, "4e": 4, "4eme": 4, cinquieme: 5, "5e": 5, "5eme": 5 };

/** 1-based, "last", "all" ou null. */
export function parseOrdinal(q) {
  const t = canon(q).replace(/\b(mois|semaine|annee|an)\s+(dernier|derniere)\b/g, " ");
  if (/\b(tous|toutes|tout le monde|chacun|chacune)\b/.test(t)) return "all";
  const m = /\b(premier|premiere|1er|1ere|deuxieme|2e|2eme|second|seconde|troisieme|3e|3eme|quatrieme|4e|4eme|cinquieme|5e|5eme)\b/.exec(t);
  if (m) return ORD[m[1]];
  const n = /\b(?:numero|n) (\d{1,2})\b/.exec(t);
  if (n) return Number(n[1]);
  if (/\b(dernier|derniere)\b/.test(t)) return "last";
  return null;
}

const PRONOUN_RES = [
  /\b(lui|elle|son|sa|ses|leur|celui ci|celle ci)\b/,
  /(?<!\by )\b(?:a t|est|doit|peut|sera|va|fait|a)\s+(?:il|elle)\b/,
  /\b(soumets|soumettre|envoie|envoyer|genere|generer|montre|marque|marquer|enregistre|redige|prepare|emets|transmets|ouvre|affiche|cree|creer|relance|relancer|fais|donne|dis)\s+(le|la)\s*$/,
];
export const hasPronoun = (q) => { const t = canon(q); return PRONOUN_RES.some((re) => re.test(t)); };

/* ---------- Saisie : dates, périodes, type de congé, modèle de document ---------- */

const MONTHS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
const MONTH_RE = "janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre";

function validIso(y, m, d) {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return isoDay(dt);
}

/** Dates citées (ISO, jj/mm/aaaa, jj/mm, « 5 janvier 2027 », hier, demain, aujourd'hui), dans l'ordre. */
export function parseDates(q, now = new Date()) {
  const raw = String(q || "");
  const t = norm(raw);
  const found = [];
  const push = (idx, iso) => { if (iso) found.push({ idx, iso }); };
  for (const m of raw.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)) push(m.index, validIso(+m[1], +m[2], +m[3]));
  for (const m of raw.matchAll(/(\d{1,2})[/.](\d{1,2})[/.](\d{4})/g)) push(m.index, validIso(+m[3], +m[2], +m[1]));
  for (const m of raw.matchAll(/(?<![\d/.])(\d{1,2})\/(\d{1,2})(?![\d/.])/g)) push(m.index, validIso(now.getFullYear(), +m[2], +m[1]));
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?: er)? (${MONTH_RE})(?: (\\d{4}))?\\b`, "g"))) {
    push(1000 + m.index, validIso(m[3] ? +m[3] : now.getFullYear(), MONTHS[m[2]], +m[1]));
  }
  if (/\bhier\b/.test(t)) push(1999, isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)));
  if (/\bdemain\b/.test(t)) push(2000, isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)));
  if (/\baujourd\b/.test(t)) push(2001, isoDay(now));
  return found.sort((a, b) => a.idx - b.idx).map((x) => x.iso);
}

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monthRange = (y, m) => ({ from: isoDay(new Date(y, m, 1)), to: isoDay(new Date(y, m + 1, 0)), ym: `${y}-${String(m + 1).padStart(2, "0")}`, label: `${Object.keys(MONTHS)[m]} ${y}` });
function weekRange(base) {
  const mon = addDays(base, -((base.getDay() + 6) % 7));
  return { from: isoDay(mon), to: isoDay(addDays(mon, 6)) };
}

/**
 * Période citée dans la question : « ce mois », « le mois dernier », « cette semaine », « en novembre »,
 * « depuis le 01/12 », « du 05/01 au 10/01 », « demain »… → { from, to, label, ym? } ou null.
 */
export function parsePeriod(q, now = new Date()) {
  const t = canon(q);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dates = parseDates(q, now);
  if (dates.length >= 2) return { from: dates[0], to: dates[1], label: `du ${fmtDay(dates[0])} au ${fmtDay(dates[1])}` };
  if (dates.length === 1) {
    if (/\bdepuis\b/.test(t)) return { from: dates[0], to: isoDay(today) < dates[0] ? dates[0] : isoDay(today), label: `depuis le ${fmtDay(dates[0])}` };
    return { from: dates[0], to: dates[0], label: `le ${fmtDay(dates[0])}` };
  }
  if (/\bsemaine prochaine\b|\bsemaine suivante\b/.test(t)) return { ...weekRange(addDays(today, 7)), label: "la semaine prochaine" };
  if (/\bsemaine (derniere|precedente|passee)\b/.test(t)) return { ...weekRange(addDays(today, -7)), label: "la semaine dernière" };
  if (/\bcette semaine\b|\bsemaine en cours\b|\bde la semaine\b/.test(t)) return { ...weekRange(today), label: "cette semaine" };
  if (/\bmois (dernier|precedent|passe)\b|\bdernier mois\b/.test(t)) { const d = new Date(today.getFullYear(), today.getMonth() - 1, 1); return { ...monthRange(d.getFullYear(), d.getMonth()), label: "le mois dernier" }; }
  if (/\bmois prochain\b|\bprochain mois\b/.test(t)) { const d = new Date(today.getFullYear(), today.getMonth() + 1, 1); return { ...monthRange(d.getFullYear(), d.getMonth()), label: "le mois prochain" }; }
  if (/\bce mois\b|\bmois en cours\b|\bdu mois\b/.test(t)) return { ...monthRange(today.getFullYear(), today.getMonth()), label: "ce mois" };
  const mm = new RegExp(`\\b(${MONTH_RE})(?: (\\d{4}))?\\b`).exec(t);
  if (mm) return monthRange(mm[2] ? +mm[2] : today.getFullYear(), MONTHS[mm[1]] - 1);
  return null;
}

const overlaps = (aFrom, aTo, from, to) => aFrom <= to && aTo >= from;

export function leaveType(q) {
  const t = norm(q);
  if (/\bmaladie\b/.test(t)) return "Maladie";
  if (/\bmaternite\b/.test(t)) return "Maternite";
  if (/\bpaternite\b/.test(t)) return "Paternite";
  if (/\bmission\b/.test(t)) return "Mission";
  if (/\b(conge|conges)\b/.test(t)) return "Conge annuel";
  return null;
}

// Mêmes valeurs que DOCUMENT_TEMPLATES de l'écran Dossiers & documents.
export const DOC_TEMPLATES = [
  { value: "attestation", label: "Attestation de travail", k: ["attestation"] },
  { value: "certificat", label: "Certificat de travail", k: ["certificat"] },
  { value: "avenant", label: "Avenant au contrat", k: ["avenant"] },
  { value: "contrat", label: "Contrat de travail", k: ["contrat"] },
  { value: "disciplinaire", label: "Lettre disciplinaire", k: ["disciplinaire"] },
  { value: "conge", label: "Autorisation de congé", k: ["autorisation"] },
];

export function matchTemplate(q) {
  const t = canon(q);
  return DOC_TEMPLATES.find((d) => d.k.some((k) => t.includes(k))) || null;
}

export const HELP = [
  "Je lis les données RH en direct et je comprends les fautes de frappe et la dictée vocale. Tu peux me demander :",
  "",
  "• effectif : « combien d’employés actifs ? », « effectif du département Finance »,",
  "• congés : « demandes de congé en attente », « congés de Kabamba », « qui est en congé en novembre ? »,",
  "• présences : « qui est absent aujourd’hui / demain / cette semaine ? », « est-ce que Kabamba est absent ? »,",
  "• paie : « état de la paie », « paie du mois dernier », « bulletins brouillon en USD », « compare la paie avec le mois dernier », « top des salaires »,",
  "• contrats : « contrats qui expirent bientôt », « contrats qui finissent en janvier », « qui n’a pas de contrat ? »,",
  "• dossier d’un employé : « documents de Kabamba », « historique de Kabamba »,",
  "• « alertes » (points à surveiller), « qu’est-ce qui est prévu cette semaine ? », « résumé RH ».",
  "",
  "Je retiens la conversation : après une liste, « et lui ? », « son contrat », « le 2e », « tous » fonctionnent.",
  "",
  "Je peux aussi agir, toujours après ta confirmation (une confirmation par pièce) :",
  "• générer un document RH : « génère une attestation de travail pour Kabamba »,",
  "• soumettre un document brouillon pour approbation : « soumets l’attestation de Kabamba »,",
  "• envoyer un document approuvé ou signé par e-mail : « envoie l’attestation de Kabamba par mail »,",
  "• envoyer un bulletin validé ou payé par e-mail : « envoie le bulletin de Kabamba par mail »,",
  "• enregistrer un congé : « enregistre un congé de Kabamba du 05/01/2027 au 10/01/2027 »,",
  "• enregistrer une absence (plusieurs jours = une confirmation par jour, week-ends exclus) : « marque Kabamba absent du 05/01 au 07/01 »,",
  "• soumettre un bulletin brouillon : « soumets la paie de Kabamba », ou « soumets toutes les paies » (une par une).",
  "",
  "Je n’approuve, ne signe, ne paie et ne supprime rien : ces actions restent dans les écrans.",
].join("\n");

/* ---------- Routage des questions ---------- */

export const INTENTS = [
  { id: "noContract", k: ["sans contrat", "pas de contrat", "aucun contrat", "n a pas de contrat", "n ont pas de contrat"] },
  { id: "alerts", k: ["alerte", "a surveiller", "urgent", "a traiter", "priorite", "points d attention", "quoi de neuf", "a faire aujourd", "rien d important", "probleme"] },
  { id: "compare", k: ["compare", "comparaison", "par rapport", "evolution", "difference avec", "versus"] },
  { id: "topPay", k: ["plus gros salaire", "plus haut salaire", "plus bas salaire", "plus petit salaire", "top salaire", "classement", "mieux paye", "moins paye", "plus eleve", "plus cher", "meilleur salaire", "salaires les plus", "salaire le plus", "plus gros", "top des salaires"] },
  { id: "contracts", k: ["contrat", "cdd", "expir", "echeance", "renouvel", "fin de contrat", "finissent", "se terminent", "arrivent a terme"] },
  { id: "pendingLeaves", k: ["en attente", "a valider", "demandes de conge", "demande de conge", "conges en attente", "conge en attente", "a approuver"] },
  { id: "history", k: ["historique", "parcours", "tout sur", "dis moi tout", "tout savoir"] },
  { id: "agenda", k: ["cette semaine", "semaine prochaine", "prevu", "planning", "agenda", "a venir", "prochains jours", "qui part", "qui sera", "qui partira", "semaine derniere"] },
  { id: "absent", k: ["absent", "en conge", "qui est parti", "presence", "manque", "pas venu", "n est pas venu"] },
  { id: "leavesList", k: ["conge", "vacances", "permission", "repos"] },
  { id: "payroll", k: ["paie", "bulletin", "salaire", "payroll", "remuneration", "fiche de paie", "paiement des salaires"] },
  { id: "headcount", k: ["effectif", "combien d employe", "employes actifs", "nombre d employe", "personnel actif", "combien de personnes", "nombre de salarie", "combien de salarie", "combien on est", "taille de l equipe"],
    re: /\bcombien\b.*\b(employe|employes|salarie|salaries|personnes|agents|gens|staff|monde)\b/ },
  { id: "documents", k: ["document", "dossier"] },
  { id: "summary", k: ["resume", "bilan", "situation", "tableau de bord", "dashboard", "apercu", "vue d ensemble", "statistique", "point rh", "etat des lieux"] },
  { id: "help", k: ["aide", "que peux", "que sais", "tu fais quoi", "help", "comment ca marche", "qu est ce que tu sais", "exemples"] },
];

const WRITE_VERB = "(enregistre|enregistrer|cree|creer|ajoute|ajouter|saisis|saisir|declare|declarer|pose|poser|marque|marquer|note|noter|fais|faire|demande|met|mets|mettre)";
const DOC_NOUN = "(attestation|certificat|avenant|contrat|lettre|autorisation|document)";
const MAIL_WORD = /\b(mail|email|e mail|courriel|messagerie|par internet)\b/;
const SEND_VERB = /\b(envoie|envoyer|envoyez|transmets|transmettre|expedie|expedier|adresse)\b/;
const ACTION_RULES = [
  { id: "submitPay", test: (t) => /\b(soumets|soumettre|soumettez|soumission)\b/.test(t) && /\b(paie|paies|bulletin|bulletins|salaire|salaires)\b/.test(t) },
  { id: "sendPay", test: (t) => SEND_VERB.test(t) && /\b(bulletin|bulletins|paie|fiche de paie|fiche de salaire|salaire)\b/.test(t) },
  { id: "sendDoc", test: (t) => SEND_VERB.test(t) && MAIL_WORD.test(t) && new RegExp(`\\b${DOC_NOUN}\\b`).test(t) },
  { id: "submitDoc", test: (t) => /\b(soumets|soumettre|soumettez|soumission)\b/.test(t) && new RegExp(`\\b${DOC_NOUN}\\b`).test(t) },
  { id: "genDoc", test: (t) => /\b(genere|generer|generez|redige|rediger|prepare|preparer|envoie|envoyer|envoyez|cree|creer|emets|emettre|delivre|delivrer)\b/.test(t) && new RegExp(`\\b${DOC_NOUN}\\b`).test(t) },
  { id: "absence", test: (t) => new RegExp(`\\b${WRITE_VERB}\\b`).test(t) && /\b(absence|absent|absente)\b/.test(t) },
  { id: "leave", test: (t) => new RegExp(`\\b${WRITE_VERB}\\b`).test(t) && /\b(conge|conges)\b/.test(t) },
];

export function detectIntent(q) {
  const t = ` ${canon(q)} `;
  const action = ACTION_RULES.find((r) => r.test(t));
  if (action) return action.id;
  const hit = INTENTS.find((i) => i.k.some((k) => t.includes(k)) || (i.re && i.re.test(t)));
  return hit ? hit.id : null;
}

/* ---------- Lectures supplémentaires (fonctions pures) ---------- */

const userById = (staff, id) => (staff || []).find((x) => String(x.id) === String(id)) || { id, firstName: `Employé #${id}` };
const deptOf = (u) => u?.department?.name || u?.departmentName || "";
const numbered = (lines) => lines.map((l, i) => `${i + 1}. ${l}`);

/** Département cité dans la question (nom complet présent dans le texte) → { name, has(userId) } ou null. */
export function deptScope(staff, q) {
  const t = ` ${norm(q)} `;
  const names = [...new Set((staff || []).map(deptOf).filter(Boolean))];
  const name = names.find((n) => norm(n).length >= 3 && t.includes(` ${norm(n)} `));
  if (!name) return null;
  const ids = new Set((staff || []).filter((u) => deptOf(u) === name).map((u) => String(u.id)));
  return { name, has: (id) => ids.has(String(id)) };
}

const PAY_STATUS_WORDS = [
  [/\b(brouillon|brouillons|a soumettre)\b/, ["draft", "rejected"], "à soumettre"],
  [/\b(en approbation|a approuver)\b/, ["pending_approval"], "en approbation"],
  [/\b(valide|valides|validee|validees)\b/, ["validated"], "validés"],
  [/\b(paye|payes|payee|payees|regle|regles)\b/, ["paid"], "payés"],
  [/\b(rejete|rejetes|refuse|refuses)\b/, ["rejected"], "rejetés"],
];
export function payStatusFilter(q) {
  const t = canon(q);
  const hit = PAY_STATUS_WORDS.find(([re]) => re.test(t));
  return hit ? { statuses: hit[1], label: hit[2] } : null;
}

/** Bulletins filtrés (période, statut, département, devise) — jamais de somme entre devises. */
export function filterPayrolls(payrolls, staff, q, now, symbolOf = () => "") {
  const per = parsePeriod(q, now);
  const period = per?.ym || currentPeriod(now);
  let rows = monthPayrolls(payrolls, period);
  const st = payStatusFilter(q);
  if (st) rows = rows.filter((p) => st.statuses.includes(String(p.status || "draft")));
  const dept = deptScope(staff, q);
  if (dept) rows = rows.filter((p) => dept.has(p.userId));
  const words = new Set(norm(q).split(" "));
  const cur = [...new Set(rows.map((p) => norm(symbolOf(p.currencyId) || "")).filter((s) => s.length >= 2))].find((s) => words.has(s));
  if (cur) rows = rows.filter((p) => norm(symbolOf(p.currencyId) || "") === cur);
  const notes = [st && st.label, dept && `département ${dept.name}`, cur && cur.toUpperCase()].filter(Boolean);
  return { rows, period, notes };
}

export function answerPayrollRows(rows, period, notes, staff, symbolOf, money) {
  if (!rows.length) return `Aucun bulletin ${period}${notes.length ? ` (${notes.join(", ")})` : ""}.`;
  const lines = numbered(rows.slice(0, 15).map((p) => `${staffName(userById(staff, p.userId))} — ${money(p.netSalary, symbolOf(p.currencyId))} (${PAY_STATUS_FR[String(p.status || "draft")] || p.status})`));
  const nets = netByCurrency(rows, symbolOf, money);
  return `Paie ${period}${notes.length ? ` — ${notes.join(", ")}` : ""} : ${plural(rows.length, "bulletin", "bulletins")}\n\n${lines.join("\n")}${rows.length > 15 ? `\n… et ${rows.length - 15} autre(s).` : ""}\n\nNet total : ${nets.join(" + ")}`;
}

const prevPeriod = (ym) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

function netMap(rows, symbolOf) {
  const map = new Map();
  for (const p of rows) { const s = symbolOf(p.currencyId) || ""; map.set(s, (map.get(s) || 0) + Number(p.netSalary || 0)); }
  return map;
}

/** Période vs période précédente, devise par devise. */
export function answerCompare(payrolls, period, symbolOf = () => "", money = moneyExactDefault) {
  const prev = prevPeriod(period);
  const a = monthPayrolls(payrolls, period);
  const b = monthPayrolls(payrolls, prev);
  if (!a.length && !b.length) return `Aucun bulletin pour ${period} ni ${prev}.`;
  const ma = netMap(a, symbolOf);
  const mb = netMap(b, symbolOf);
  const syms = [...new Set([...ma.keys(), ...mb.keys()])];
  const lines = syms.map((s) => {
    const x = ma.get(s) || 0; const y = mb.get(s) || 0;
    const diff = Number((x - y).toFixed(2)); // retire le bruit flottant, pas un arrondi métier (montants à 2 décimales)
    return `• ${s || "—"} : ${money(x, s)} (${period}) contre ${money(y, s)} (${prev}) → ${diff >= 0 ? "+" : "−"}${money(Math.abs(diff), s)}`;
  });
  return `Comparaison de la paie ${period} / ${prev} :\n\n• Bulletins : ${a.length} contre ${b.length}\n${lines.join("\n")}\n\nChaque devise est comparée séparément (aucune conversion).`;
}

/** Plus hauts / plus bas nets du mois, par devise. */
export function answerTopPay(rows, period, staff, symbolOf = () => "", money = moneyExactDefault) {
  if (!rows.length) return `Aucun bulletin pour ${period}.`;
  const bySym = new Map();
  for (const p of rows) { const s = symbolOf(p.currencyId) || ""; if (!bySym.has(s)) bySym.set(s, []); bySym.get(s).push(p); }
  const out = [`Salaires nets ${period} (par devise) :`];
  for (const [s, list] of bySym) {
    const sorted = [...list].sort((x, y) => Number(y.netSalary || 0) - Number(x.netSalary || 0));
    const fmt = (p) => `${staffName(userById(staff, p.userId))} — ${money(p.netSalary, s)}`;
    out.push("", `${s || "—"} — plus hauts :`, ...sorted.slice(0, 3).map((p) => `• ${fmt(p)}`));
    if (sorted.length > 3) out.push("Plus bas :", ...sorted.slice(-3).reverse().map((p) => `• ${fmt(p)}`));
  }
  return out.join("\n");
}

export function activeContract(contracts, userId) {
  return (contracts || []).find((c) => String(c.userId) === String(userId) && !["terminated", "expired", "draft"].includes(String(c.status || "").toLowerCase())) || null;
}

export function answerNoContract(staff, contracts) {
  const list = activeStaff(staff).filter((u) => !activeContract(contracts, u.id));
  if (!list.length) return "Tous les employés actifs ont un contrat en cours.";
  return `${plural(list.length, "employé actif n’a pas de contrat en cours", "employés actifs n’ont pas de contrat en cours")} :\n\n${numbered(list.slice(0, 15).map(staffName)).join("\n")}${list.length > 15 ? `\n… et ${list.length - 15} autre(s).` : ""}`;
}

/** Contrats dont la fin tombe dans la période demandée (déjà échus inclus si « depuis »). */
export function contractsEndingIn(contracts, per) {
  return (contracts || [])
    .filter((c) => !["terminated", "draft"].includes(String(c?.status || "").toLowerCase()) && c.endDate)
    .map((c) => ({ c, end: parseDay(c.endDate) }))
    .filter((x) => x.end && isoDay(x.end) >= per.from && isoDay(x.end) <= per.to)
    .sort((a, b) => a.end - b.end);
}

/** Congés (toutes demandes) qui chevauchent la période, éventuellement d'un seul employé / département. */
export function leavesIn(leaves, per, { userId, dept, statuses } = {}) {
  return (leaves || [])
    .filter((l) => (!userId || String(l.userId) === String(userId)) && (!dept || dept.has(l.userId)))
    .filter((l) => !statuses || statuses.includes(String(l.status || "").toLowerCase()))
    .filter((l) => !["rejected", "cancelled"].includes(String(l.status || "").toLowerCase()) || statuses)
    .filter((l) => !per || overlaps(dayOnly(l.startDate), dayOnly(l.endDate), per.from, per.to))
    .sort((a, b) => dayOnly(a.startDate).localeCompare(dayOnly(b.startDate)));
}

export function answerLeaves(list, staff, titre, { showName = true } = {}) {
  if (!list.length) return `Aucun congé : ${titre}.`;
  const lines = numbered(list.slice(0, 15).map((l) => `${showName ? `${nameOf(staff, l.userId)} — ` : ""}${l.type || "Congé"} du ${fmtDay(l.startDate)} au ${fmtDay(l.endDate)} (${LEAVE_STATUS_FR[String(l.status || "").toLowerCase()] || l.status || "—"})`));
  return `${plural(list.length, "congé", "congés")} ${titre} :\n\n${lines.join("\n")}${list.length > 15 ? `\n… et ${list.length - 15} autre(s).` : ""}`;
}

/** Absents (congé approuvé ou pointage « absent ») sur une période. */
export function absentIn(leaves, attendances, per, dept) {
  const onLeave = (leaves || []).filter((l) => String(l?.status || "").toLowerCase() === "approved" && overlaps(dayOnly(l.startDate), dayOnly(l.endDate), per.from, per.to) && (!dept || dept.has(l.userId)));
  const absent = (attendances || []).filter((a) => String(a?.status || "").toLowerCase() === "absent" && dayOnly(a.workDate) >= per.from && dayOnly(a.workDate) <= per.to && (!dept || dept.has(a.userId)));
  return { onLeave, absent };
}

export function answerAbsentRange(leaves, attendances, staff, per, dept) {
  const { onLeave, absent } = absentIn(leaves, attendances, per, dept);
  const where = dept ? ` (département ${dept.name})` : "";
  if (!onLeave.length && !absent.length) return `Personne n’est en congé approuvé ni marqué absent ${per.label}${where}.`;
  const out = [`Absences ${per.label}${where} :`];
  if (onLeave.length) out.push("", `En congé (${onLeave.length}) :`, ...onLeave.slice(0, 15).map((l) => `• ${nameOf(staff, l.userId)} — ${l.type || "Congé"}, du ${fmtDay(l.startDate)} au ${fmtDay(l.endDate)}`));
  if (absent.length) out.push("", `Marqués absents (${absent.length}) :`, ...absent.slice(0, 15).map((a) => `• ${nameOf(staff, a.userId)} — le ${fmtDay(a.workDate)}`));
  return out.join("\n");
}

/** Oui/non : cet employé est-il absent / en congé sur la période ? */
export function answerEmployeeAbsent(leaves, attendances, user, per) {
  const mine = (a) => String(a.userId) === String(user.id);
  const { onLeave, absent } = absentIn((leaves || []).filter(mine), (attendances || []).filter(mine), per);
  if (!onLeave.length && !absent.length) return `Non : ${staffName(user)} n’est ni en congé approuvé ni marqué absent ${per.label}.`;
  const parts = [
    ...onLeave.map((l) => `en congé (${l.type || "Congé"}) du ${fmtDay(l.startDate)} au ${fmtDay(l.endDate)}`),
    ...absent.map((a) => `marqué absent le ${fmtDay(a.workDate)}`),
  ];
  return `Oui : ${staffName(user)} est ${parts.join(" ; ")}.`;
}

/** Historique d'un employé : contrat, congés, bulletins, documents. */
export function answerHistory({ user, contracts, leaves, payrolls, documents }, symbolOf = () => "", money = moneyExactDefault) {
  const id = String(user.id);
  const mineC = (contracts || []).filter((c) => String(c.userId) === id).sort((a, b) => dayOnly(b.startDate).localeCompare(dayOnly(a.startDate)));
  const mineL = (leaves || []).filter((l) => String(l.userId) === id).sort((a, b) => dayOnly(b.startDate).localeCompare(dayOnly(a.startDate)));
  const mineP = (payrolls || []).filter((p) => String(p.userId) === id).sort((a, b) => String(b.period).localeCompare(String(a.period)));
  const mineD = employeeDocuments(documents, user.id);
  return [
    `Historique de ${staffName(user)}${isActiveStaff(user) ? "" : " (inactif)"} :`,
    "",
    `Contrats (${mineC.length}) :`,
    ...(mineC.length ? mineC.slice(0, 4).map((c) => `• ${c.contractType || "Contrat"} — ${c.status || "—"}, du ${fmtDay(c.startDate)}${c.endDate ? ` au ${fmtDay(c.endDate)}` : " (sans fin)"}`) : ["• aucun"]),
    "",
    `Congés (${mineL.length}) :`,
    ...(mineL.length ? mineL.slice(0, 5).map((l) => `• ${l.type || "Congé"} du ${fmtDay(l.startDate)} au ${fmtDay(l.endDate)} — ${LEAVE_STATUS_FR[String(l.status || "").toLowerCase()] || l.status}`) : ["• aucun"]),
    "",
    `Bulletins de paie (${mineP.length}) :`,
    ...(mineP.length ? mineP.slice(0, 6).map((p) => `• ${p.period} — ${money(p.netSalary, symbolOf(p.currencyId))} (${PAY_STATUS_FR[String(p.status || "draft")] || p.status})`) : ["• aucun"]),
    "",
    `Documents (${mineD.length}) :`,
    ...(mineD.length ? mineD.slice(0, 5).map((d) => `• ${d.documentType || "Document"}${d.reference ? ` (${d.reference})` : ""} — ${d.status || "—"}`) : ["• aucun"]),
  ].join("\n");
}

/** Points à surveiller. */
export function answerAlerts({ staff, leaves, attendances, contracts, payrolls }, now = new Date(), symbolOf = () => "") {
  const out = [];
  const ended = expiringContracts(contracts, now, 0);
  if (ended.length) out.push(`• ${plural(ended.length, "contrat est échu ou se termine aujourd’hui", "contrats sont échus ou se terminent aujourd’hui")}`);
  const soon = expiringContracts(contracts, now, 30).length - ended.length;
  if (soon > 0) out.push(`• ${plural(soon, "contrat se termine", "contrats se terminent")} dans les 30 jours`);
  const pend = pendingLeaves(leaves);
  const old = pend.filter((l) => { const c = parseDay(l.createdAt); return c && (now - c) / 86_400_000 > 7; }).length;
  if (pend.length) out.push(`• ${plural(pend.length, "demande de congé attend", "demandes de congé attendent")} une décision${old ? ` (dont ${old} depuis plus de 7 jours)` : ""}`);
  const rows = monthPayrolls(payrolls, currentPeriod(now));
  const drafts = rows.filter((p) => ["draft", "rejected"].includes(String(p.status || "draft"))).length;
  if (drafts) out.push(`• ${plural(drafts, "bulletin du mois est", "bulletins du mois sont")} à soumettre`);
  const pendPay = rows.filter((p) => String(p.status) === "pending_approval").length;
  if (pendPay) out.push(`• ${plural(pendPay, "bulletin attend", "bulletins attendent")} l’approbation du supérieur`);
  const noC = activeStaff(staff).filter((u) => !activeContract(contracts, u.id)).length;
  if (noC) out.push(`• ${plural(noC, "employé actif n’a", "employés actifs n’ont")} pas de contrat en cours`);
  const { onLeave, absent } = absentToday(leaves, attendances, now);
  if (onLeave.length + absent.length) out.push(`• Aujourd’hui : ${onLeave.length} en congé, ${absent.length} absent(s)`);
  return out.length ? `À surveiller au ${fmtDay(now)} :\n\n${out.join("\n")}` : `Rien d’urgent au ${fmtDay(now)}. 👍`;
}

/** Ce qui est prévu sur la période : congés, fins de contrat, absences saisies. */
export function answerAgenda({ staff, leaves, attendances, contracts }, per) {
  const lv = leavesIn(leaves, per).filter((l) => ["approved", "pending", "manager_approved"].includes(String(l.status || "").toLowerCase()));
  const ends = contractsEndingIn(contracts, per);
  const { absent } = absentIn([], attendances, per);
  if (!lv.length && !ends.length && !absent.length) return `Rien de prévu ${per.label} (ni congé, ni fin de contrat, ni absence saisie).`;
  const out = [`Prévu ${per.label} :`];
  if (lv.length) out.push("", `Congés (${lv.length}) :`, ...lv.slice(0, 12).map((l) => `• ${nameOf(staff, l.userId)} — ${l.type || "Congé"} du ${fmtDay(l.startDate)} au ${fmtDay(l.endDate)} (${LEAVE_STATUS_FR[String(l.status).toLowerCase()] || l.status})`));
  if (ends.length) out.push("", `Fins de contrat (${ends.length}) :`, ...ends.slice(0, 12).map(({ c, end }) => `• ${nameOf(staff, c.userId)} — ${c.contractType || "Contrat"} le ${fmtDay(end)}`));
  if (absent.length) out.push("", `Absences saisies (${absent.length}) :`, ...absent.slice(0, 12).map((a) => `• ${nameOf(staff, a.userId)} — le ${fmtDay(a.workDate)}`));
  return out.join("\n");
}

/* ---------- Responder ---------- */

const MAX_SEQ = 15;
const NAV_LABELS = { conges: "Congés & absences", contrats: "Contrats", dossiers: "Dossiers & documents", paie: "Paie", presences: "Présences & pointage", employes: "Employés" };
const nav = (text, key) => ({ text, actions: [{ label: `Ouvrir l’écran ${NAV_LABELS[key]}`, go: key, goText: `J’ouvre l’écran ${NAV_LABELS[key]}.` }] });
const EMP_INTENTS = new Set(["documents", "history", "contracts", "payroll", "leavesList", "pendingLeaves", "absent"]);
const isWeekend = (iso) => { const d = parseDay(iso); return d.getDay() === 0 || d.getDay() === 6; };
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/**
 * `api` = objet api.js (injecté). Options : now, ttlMs, symbolOf(currencyId), money(v, sym).
 * Mémoire de conversation : dernier employé cité + dernière liste (« lui », « son contrat », « le 2e », « tous »).
 * Les lots (« tous ») sont une suite de confirmations unitaires, jamais une écriture groupée.
 */
export function createHrResponder(api, { now = () => new Date(), ttlMs = 60_000, symbolOf = () => "", money = moneyExactDefault } = {}) {
  const cache = new Map();
  const load = async (key, fn) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    const data = await fn();
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  const staff = () => load("staff", async () => arr(await api.overview(), "staff"));
  const leaves = () => load("leaves", async () => arr(await api.leaveRequests(), "getAllHrLeaveRequest"));
  const attendances = () => load("attendances", async () => arr(await api.attendances(), "getAllHrAttendance"));
  const contracts = () => load("contracts", async () => arr(await api.hrContracts(), "getAllHrContract"));
  const payrolls = () => load("payrolls", async () => arr(await api.payrolls(), "getAllHrPayroll"));
  const documents = () => load("documents", async () => arr(await api.hrDocuments(), "getAllHrDocument"));

  const mem = { emp: null, list: null, lastRead: null };
  const remember = (user) => { if (user) mem.emp = user; };
  const setList = (kind, items) => {
    mem.list = items.length ? { kind, items } : null;
    if (items.length === 1) remember(items[0].user);
  };

  /** Employé visé : nom (fautes tolérées), puis « le 2e / tous » (dernière liste), puis « lui / son… » (dernier employé). */
  async function lookup(q, { activeOnly = false, allowAll = false } = {}) {
    const s = await staff();
    const named = findEmployees(s, q).filter((u) => !activeOnly || isActiveStaff(u));
    if (named.length === 1) { remember(named[0]); return { user: named[0] }; }
    if (named.length > 1) return { text: `Plusieurs employés correspondent. Précise le nom complet :\n\n${named.slice(0, 5).map((u) => `• ${staffName(u)}`).join("\n")}` };
    const ord = mem.list ? parseOrdinal(q) : null;
    if (ord === "all" && allowAll) return { all: true, items: mem.list.items };
    if (ord && ord !== "all") {
      const it = ord === "last" ? mem.list.items[mem.list.items.length - 1] : mem.list.items[ord - 1];
      if (!it?.user) return { text: `Je n’ai pas d’élément n°${ord} dans la dernière liste.` };
      if (activeOnly && !isActiveStaff(it.user)) return { text: `${staffName(it.user)} n’est plus actif.` };
      remember(it.user);
      return { user: it.user, item: it };
    }
    if (mem.emp && hasPronoun(q) && (!activeOnly || isActiveStaff(mem.emp))) return { user: mem.emp };
    return { none: true };
  }

  async function pickEmployee(q, example, opts = {}) {
    const r = await lookup(q, { activeOnly: true, ...opts });
    if (r.user || r.all || r.text) return r;
    return { text: `Pour quel employé ? Cite son nom dans la phrase. ${example}` };
  }

  /** Suite de confirmations unitaires : une pièce à la fois, la suivante n'est proposée qu'après exécution de la précédente. */
  function sequence(units, i = 0, pre = []) {
    const u = units[i];
    const n = units.length;
    const text = [...(i === 0 ? pre : []), ...(n > 1 ? [`Étape ${i + 1}/${n} — une confirmation par pièce :`] : []), ...u.recap, "", "Je confirme ?"].join("\n");
    return {
      text,
      actions: [
        {
          label: n > 1 ? `${u.label} (${i + 1}/${n})` : u.label,
          run: async () => {
            const done = await u.exec();
            cache.clear();
            if (i + 1 < n) { const nx = sequence(units, i + 1); return { text: `${done}\n\n${nx.text}`, actions: nx.actions }; }
            return done;
          },
        },
        { label: "Annuler", ghost: true, run: () => (i === 0 ? "Annulé : rien n’a été fait." : `Arrêté : ${n - i} étape(s) non faite(s).`) },
      ],
    };
  }

  const uniqUsers = (items) => { const seen = new Set(); return items.map((x) => x.user).filter((u) => u && !seen.has(String(u.id)) && seen.add(String(u.id))); };
  const tooMany = (n) => `${n} pièces d’un coup, c’est trop pour une conversation (maximum ${MAX_SEQ}). Précise un département, un employé, ou passe par l’écran.`;

  async function docFlow(q) {
    const example = "Exemple : « génère une attestation de travail pour Kabamba ».";
    const tpl = matchTemplate(q);
    if (!tpl) return `Quel document ? Possibles : ${DOC_TEMPLATES.map((d) => d.label).join(", ")}. ${example}`;
    const r = await pickEmployee(q, example, { allowAll: true });
    if (r.text) return r.text;
    const users = r.all ? uniqUsers(r.items).filter(isActiveStaff) : [r.user];
    if (!users.length) return "Aucun employé actif dans la dernière liste.";
    if (users.length > MAX_SEQ) return tooMany(users.length);
    return sequence(users.map((u) => ({
      label: "Générer le document",
      recap: [
        "Je vais générer ce document RH :",
        `• Employé : ${staffName(u)}`,
        `• Document : ${tpl.label}`,
        "",
        "Il sera créé en brouillon dans le dossier de l’employé (écran Dossiers & documents), à partir du modèle de l’app. Ensuite : « soumets » puis approbation/signature dans l’écran, puis « envoie … par mail ».",
      ],
      exec: async () => {
        await api.generateHrDocument({ userId: Number(u.id), templateType: tpl.value });
        return `${tpl.label} généré pour ${staffName(u)}. ✅ Retrouve-le dans Dossiers & documents.`;
      },
    })));
  }

  const tplMatches = (d, tpl) => !tpl || norm(d.templateType) === tpl.value || norm(d.documentType).includes(tpl.k[0]);
  const docLabel = (d) => `${d.documentType || "Document"}${d.reference ? ` (${d.reference})` : ""}`;
  const latest = (list) => [...list].sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0];

  async function submitDocFlow(q) {
    const example = "Exemple : « soumets l’attestation de Kabamba pour approbation ».";
    const r = await pickEmployee(q, example);
    if (r.text) return r.text;
    const u = r.user;
    const tpl = matchTemplate(q);
    const mine = employeeDocuments(await documents(), u.id).filter((d) => tplMatches(d, tpl));
    const cands = mine.filter((d) => ["draft", "received", "rejected"].includes(String(d.status || "draft")));
    if (!cands.length) return mine.length ? `Aucun document « brouillon » à soumettre pour ${staffName(u)} (statut actuel : ${mine.map((d) => d.status).join(", ")}).` : `Aucun document${tpl ? ` « ${tpl.label} »` : ""} au dossier de ${staffName(u)}. Génère-le d’abord.`;
    if (!tpl && new Set(cands.map((d) => d.documentType)).size > 1) return `${staffName(u)} a plusieurs documents à soumettre (${[...new Set(cands.map((d) => d.documentType))].join(", ")}). Précise le type.`;
    const d = latest(cands);
    return sequence([{
      label: "Soumettre le document",
      recap: ["Je vais soumettre ce document pour approbation :", `• Employé : ${staffName(u)}`, `• Document : ${docLabel(d)}`, "", "Je ne l’approuve ni ne le signe : le supérieur valide ensuite dans l’écran Dossiers & documents."],
      exec: async () => { await api.submitHrDocument(d.id); return `${docLabel(d)} soumis pour approbation. ✅`; },
    }]);
  }

  async function sendDocFlow(q) {
    const example = "Exemple : « envoie l’attestation de Kabamba par mail ».";
    const r = await pickEmployee(q, example);
    if (r.text) return r.text;
    const u = r.user;
    const tpl = matchTemplate(q);
    const mine = employeeDocuments(await documents(), u.id).filter((d) => tplMatches(d, tpl));
    if (!mine.length) return `Aucun document${tpl ? ` « ${tpl.label} »` : ""} au dossier de ${staffName(u)}. Génère-le d’abord (« génère … »).`;
    const ok = mine.filter((d) => ["approved", "signed"].includes(String(d.status)));
    if (!ok.length) return nav(`Le document de ${staffName(u)} est « ${mine.map((d) => d.status).join(", ")} » : il doit être approuvé ou signé avant l’envoi. Soumets-le (« soumets … »), puis l’approbation/signature se fait dans l’écran.`, "dossiers");
    if (!tpl && new Set(ok.map((d) => d.documentType)).size > 1) return `${staffName(u)} a plusieurs documents envoyables (${[...new Set(ok.map((d) => d.documentType))].join(", ")}). Précise le type.`;
    const d = latest(ok);
    return sequence([{
      label: "Envoyer par e-mail",
      recap: ["Je vais envoyer ce document par e-mail :", `• Employé : ${staffName(u)}`, `• Document : ${docLabel(d)} — ${d.status === "signed" ? "signé" : "approuvé"}`, "• Destinataire : l’adresse e-mail de la fiche de l’employé", "", "L’envoi est consigné dans le journal des e-mails du système."],
      exec: async () => { await api.sendHrDocumentEmail(d.id); return `${docLabel(d)} envoyé par e-mail à ${staffName(u)}. ✅`; },
    }]);
  }

  async function leaveFlow(q) {
    const example = "Exemple : « enregistre un congé de Kabamba du 05/01/2027 au 10/01/2027 ».";
    const r = await pickEmployee(q, example);
    if (r.text) return r.text;
    const u = r.user;
    const dates = parseDates(q, now());
    if (!dates.length) return `Quelles dates ? ${example}`;
    const startDate = dates[0];
    const endDate = dates[1] || dates[0];
    if (endDate < startDate) return "La date de fin est avant la date de début. Reformule avec les deux dates.";
    const type = leaveType(q) || "Conge annuel";
    return sequence([{
      label: "Enregistrer le congé",
      recap: ["Je vais enregistrer cette demande de congé :", `• Employé : ${staffName(u)}`, `• Type : ${type}`, `• Du ${fmtDay(startDate)} au ${fmtDay(endDate)}`, "• Impact paie : congé payé", "", "Elle sera créée « en attente » : la validation reste dans l’écran Congés."],
      exec: async () => {
        // Même payload que l'écran Congés (kind "leaveRequest").
        await api.createLeaveRequest({ userId: Number(u.id), type, startDate, endDate, isPaid: 1 });
        return `Demande de congé enregistrée pour ${staffName(u)} (${fmtDay(startDate)} → ${fmtDay(endDate)}). ✅`;
      },
    }]);
  }

  async function absenceFlow(q) {
    const example = "Exemple : « marque Kabamba absent le 05/01/2027 » ou « … du 05/01 au 07/01 ».";
    const r = await pickEmployee(q, example);
    if (r.text) return r.text;
    const u = r.user;
    const dates = parseDates(q, now());
    if (!dates.length) return `Quelle date ? ${example}`;
    let days = dates;
    const pre = [];
    if (dates.length === 2) {
      if (dates[1] < dates[0]) return "La date de fin est avant la date de début. Reformule avec les deux dates.";
      days = [];
      for (let d = parseDay(dates[0]); isoDay(d) <= dates[1] && days.length < 400; d = addDays(d, 1)) days.push(isoDay(d));
      const work = days.filter((d) => !isWeekend(d));
      if (work.length !== days.length) pre.push(`Une absence = un jour : je propose ${plural(work.length, "jour ouvré", "jours ouvrés")} (samedis et dimanches exclus), un par un.`);
      else pre.push("Une absence = un jour : je te propose chaque jour l’un après l’autre.");
      days = work;
    }
    if (!days.length) return "Cette période ne contient que des week-ends : rien à enregistrer.";
    const att = await attendances().catch(() => []);
    const already = new Set(att.filter((a) => String(a.userId) === String(u.id) && String(a.status || "").toLowerCase() === "absent").map((a) => dayOnly(a.workDate)));
    const todo = days.filter((d) => !already.has(d));
    if (todo.length !== days.length) pre.push(`${days.length - todo.length} jour(s) déjà marqué(s) absent : ignoré(s).`);
    if (!todo.length) return `Tous ces jours sont déjà marqués absents pour ${staffName(u)}.`;
    if (todo.length > MAX_SEQ) return tooMany(todo.length);
    return sequence(todo.map((workDate) => ({
      label: "Enregistrer l’absence",
      recap: ["Je vais enregistrer cette absence :", `• Employé : ${staffName(u)}`, `• Date : ${WEEKDAYS[parseDay(workDate).getDay()]} ${fmtDay(workDate)}`, "• Statut du pointage : absent"],
      exec: async () => {
        // Même payload que l'écran Présences (kind "attendance"), sans horaires.
        await api.createAttendance({ userId: Number(u.id), workDate, status: "absent", source: "manual" });
        return `Absence du ${fmtDay(workDate)} enregistrée pour ${staffName(u)}. ✅`;
      },
    })), 0, pre);
  }

  const wantsAll = (q) => /\b(tous|toutes|tout le monde)\b/.test(canon(q));

  /** Bulletins visés par un envoi / une soumission : un employé, la dernière liste, ou tous ceux du mois. */
  async function payrollTargets(q, r, statuses, example) {
    const period = (/(\d{4})-(\d{2})(?!-?\d)/.exec(String(q || "")) || [])[0] || parsePeriod(q, now())?.from?.slice(0, 7) || currentPeriod(now());
    const [all, s] = await Promise.all([payrolls(), staff()]);
    const month = monthPayrolls(all, period);
    if (r.user) {
      const mine = month.filter((p) => String(p.userId) === String(r.user.id));
      return { period, mine, rows: mine.filter((p) => statuses.includes(String(p.status || "draft"))), single: true };
    }
    let rows;
    if (r.all) rows = r.items.map((it) => it.payroll).filter(Boolean).length ? r.items.map((it) => it.payroll).filter(Boolean) : month.filter((p) => uniqUsers(r.items).some((u) => String(u.id) === String(p.userId)));
    else rows = filterPayrolls(all, s, q, now(), symbolOf).rows;
    rows = rows.filter((p) => statuses.includes(String(p.status || "draft")));
    return { period, mine: month, rows, single: false, example };
  }

  async function submitPayFlow(q) {
    const example = "Exemple : « soumets la paie de Kabamba » ou « soumets toutes les paies ».";
    const r = await lookup(q, { activeOnly: true, allowAll: true });
    if (r.text) return r.text;
    if (r.none && !wantsAll(q)) return `Pour quel employé ? Cite son nom dans la phrase. ${example}`;
    const s = await staff();
    const { period, mine, rows, single } = await payrollTargets(q, r, ["draft", "rejected"], example);
    const name = (p) => staffName(userById(s, p.userId));
    if (single) {
      const u = r.user;
      if (!mine.length) return `Aucun bulletin ${period} pour ${staffName(u)}. Génère-le d’abord depuis l’écran Paie.`;
      if (!rows.length) return `Le bulletin ${period} de ${staffName(u)} est déjà « ${PAY_STATUS_FR[String(mine[0].status)] || mine[0].status} » : rien à soumettre.`;
      if (rows.length > 1) return `${staffName(u)} a ${rows.length} bulletins à soumettre pour ${period} : fais-le depuis l’écran Paie pour choisir le bon.`;
    }
    if (!rows.length) return `Aucun bulletin à soumettre pour ${period}.`;
    if (rows.length > MAX_SEQ) return tooMany(rows.length);
    return sequence(rows.map((p) => ({
      label: "Soumettre le bulletin",
      recap: ["Je vais soumettre ce bulletin pour approbation :", `• Employé : ${name(p)}`, `• Période : ${period}`, `• Net : ${money(p.netSalary, symbolOf(p.currencyId))}`, "", "Je ne l’approuve ni ne le paie : le supérieur valide ensuite dans l’écran Paie."],
      exec: async () => { await api.submitPayroll(p.id); return `Bulletin ${period} de ${name(p)} soumis pour approbation. ✅`; },
    })));
  }

  async function sendPayFlow(q) {
    const example = "Exemple : « envoie le bulletin de Kabamba par mail » ou « envoie tous les bulletins validés ».";
    const r = await lookup(q, { activeOnly: true, allowAll: true });
    if (r.text) return r.text;
    if (r.none && !wantsAll(q)) return `Pour quel employé ? Cite son nom dans la phrase. ${example}`;
    const s = await staff();
    const { period, mine, rows, single } = await payrollTargets(q, r, ["validated", "paid"], example);
    const name = (p) => staffName(userById(s, p.userId));
    if (single) {
      const u = r.user;
      if (!mine.length) return `Aucun bulletin ${period} pour ${staffName(u)}.`;
      if (!rows.length) return nav(`Le bulletin ${period} de ${staffName(u)} est « ${PAY_STATUS_FR[String(mine[0].status)] || mine[0].status} » : il doit être validé avant l’envoi (validation dans l’écran Paie).`, "paie");
      if (rows.length > 1) return `${staffName(u)} a ${rows.length} bulletins ${period} : envoie-les depuis l’écran Paie pour choisir le bon.`;
    }
    if (!rows.length) return `Aucun bulletin validé ou payé à envoyer pour ${period}.`;
    if (rows.length > MAX_SEQ) return tooMany(rows.length);
    return sequence(rows.map((p) => ({
      label: "Envoyer par e-mail",
      recap: ["Je vais envoyer ce bulletin par e-mail :", `• Employé : ${name(p)}`, `• Période : ${period} — ${PAY_STATUS_FR[String(p.status)] || p.status}`, `• Net : ${money(p.netSalary, symbolOf(p.currencyId))}`, "• Destinataire : l’adresse e-mail de la fiche de l’employé", "", "L’envoi est consigné dans le journal des e-mails du système."],
      exec: async () => { await api.sendPayrollEmail(p.id); return `Bulletin ${period} de ${name(p)} envoyé par e-mail. ✅`; },
    })));
  }

  /* ----- lectures ----- */

  const withUsers = (s, rows, kind) => rows.map((x) => ({ user: userById(s, x.userId), [kind]: x }));

  async function readEmployee(intent, q, u, s) {
    mem.lastRead = intent;
    remember(u);
    const per = parsePeriod(q, now());
    switch (intent) {
      case "documents": return nav(answerDocuments(await documents(), u), "dossiers");
      case "history": {
        const [c, l, p, d] = await Promise.all([contracts(), leaves(), payrolls(), documents()]);
        return nav(answerHistory({ user: u, contracts: c, leaves: l, payrolls: p, documents: d }, symbolOf, money), "dossiers");
      }
      case "contracts": {
        const mine = (await contracts()).filter((c) => String(c.userId) === String(u.id));
        if (!mine.length) return `Non : ${staffName(u)} n’a aucun contrat enregistré.`;
        const cur = activeContract(mine, u.id);
        const lines = mine.slice(0, 5).map((c) => `• ${c.contractType || "Contrat"} — ${c.status || "—"}, du ${fmtDay(c.startDate)}${c.endDate ? ` au ${fmtDay(c.endDate)}` : " (sans date de fin)"}`);
        return nav(`${cur ? "Oui" : "Pas de contrat en cours"} — contrats de ${staffName(u)} :\n\n${lines.join("\n")}`, "contrats");
      }
      case "payroll": {
        let rows = (await payrolls()).filter((p) => String(p.userId) === String(u.id)).sort((a, b) => String(b.period).localeCompare(String(a.period)));
        if (per?.ym) rows = rows.filter((p) => String(p.period).slice(0, 7) === per.ym);
        rows = rows.slice(0, 8);
        setList("payroll", rows.map((p) => ({ user: u, payroll: p })));
        if (!rows.length) return `Aucun bulletin${per?.ym ? ` pour ${per.ym}` : ""} pour ${staffName(u)}.`;
        return nav(`Bulletins de ${staffName(u)} :\n\n${rows.map((p) => `• ${p.period} — ${money(p.netSalary, symbolOf(p.currencyId))} (${PAY_STATUS_FR[String(p.status || "draft")] || p.status})`).join("\n")}`, "paie");
      }
      case "pendingLeaves":
      case "leavesList": {
        const list = leavesIn(await leaves(), intent === "leavesList" ? per : null, { userId: u.id, statuses: intent === "pendingLeaves" ? ["pending", "manager_approved"] : undefined });
        setList("leave", list.slice(0, 15).map((l) => ({ user: u, leave: l })));
        return nav(answerLeaves(list, s, `de ${staffName(u)}${per && intent === "leavesList" ? ` ${per.label}` : ""}`, { showName: false }), "conges");
      }
      case "absent": {
        const p = per || { from: isoDay(now()), to: isoDay(now()), label: `aujourd’hui (${fmtDay(now())})` };
        return answerEmployeeAbsent(await leaves(), await attendances().catch(() => []), u, p);
      }
      default: return null;
    }
  }

  async function respond(q) {
    let intent = detectIntent(q);
    const t = canon(q);
    if (!intent && mem.lastRead && /^(et|pareil|idem|aussi|meme chose)\b/.test(t)) intent = mem.lastRead;
    // Verbe seul après une liste de bulletins (« soumets le 2e », « envoie-les par mail ») : on reprend la liste.
    if (!intent && mem.list?.kind === "payroll") {
      if (/\b(soumets|soumettre|soumettez)\b/.test(t)) intent = "submitPay";
      else if (SEND_VERB.test(t) && (MAIL_WORD.test(t) || parseOrdinal(q))) intent = "sendPay";
    }
    switch (intent) {
      case "genDoc": return docFlow(q);
      case "submitDoc": return submitDocFlow(q);
      case "sendDoc": return sendDocFlow(q);
      case "sendPay": return sendPayFlow(q);
      case "leave": return leaveFlow(q);
      case "absence": return absenceFlow(q);
      case "submitPay": return submitPayFlow(q);
      case "help": return HELP;
      default: break;
    }

    const s = await staff();
    if (intent && EMP_INTENTS.has(intent)) {
      const r = await lookup(q);
      if (r.text) return r.text;
      if (r.user) return readEmployee(intent, q, r.user, s);
      if (intent === "documents") return "De quel employé ? Écris par exemple « documents de Kabamba ».";
    }
    if (intent === "history") return "De quel employé ? Écris par exemple « historique de Kabamba ».";
    mem.lastRead = EMP_INTENTS.has(intent) ? intent : mem.lastRead;
    const per = parsePeriod(q, now());
    const dept = deptScope(s, q);

    switch (intent) {
      case "contracts": {
        const c = await contracts();
        if (per) {
          const list = contractsEndingIn(c, per);
          setList("contract", list.slice(0, 15).map(({ c: ct }) => ({ user: userById(s, ct.userId), contract: ct })));
          if (!list.length) return `Aucun contrat ne se termine ${per.label}.`;
          return nav(`${plural(list.length, "contrat se termine", "contrats se terminent")} ${per.label} :\n\n${numbered(list.slice(0, 15).map(({ c: ct, end }) => `${nameOf(s, ct.userId)} — ${ct.contractType || "Contrat"} : fin le ${fmtDay(end)}`)).join("\n")}`, "contrats");
        }
        const list = expiringContracts(c, now());
        setList("contract", list.slice(0, 15).map(({ c: ct }) => ({ user: userById(s, ct.userId), contract: ct })));
        return list.length ? nav(answerExpiringContracts(c, s, now()), "contrats") : answerExpiringContracts(c, s, now());
      }
      case "noContract": {
        const c = await contracts();
        const list = activeStaff(s).filter((u) => !activeContract(c, u.id));
        setList("employee", list.slice(0, 15).map((user) => ({ user })));
        return list.length ? nav(answerNoContract(s, c), "contrats") : answerNoContract(s, c);
      }
      case "pendingLeaves": {
        const l = await leaves();
        const list = pendingLeaves(l).filter((x) => !dept || dept.has(x.userId));
        setList("leave", list.slice(0, 15).map((x) => ({ user: userById(s, x.userId), leave: x })));
        return list.length ? nav(answerPendingLeaves(list, s), "conges") : "Aucune demande de congé en attente. 👍";
      }
      case "leavesList": {
        const p = per || { from: isoDay(now()), to: isoDay(addDays(now(), 30)), label: "à venir (30 jours)" };
        const list = leavesIn(await leaves(), p, { dept });
        setList("leave", list.slice(0, 15).map((x) => ({ user: userById(s, x.userId), leave: x })));
        return nav(answerLeaves(list, s, per ? per.label : p.label), "conges");
      }
      case "agenda": {
        const p = per || { ...weekRange(now()), label: "cette semaine" };
        const [l, a, c] = await Promise.all([leaves(), attendances().catch(() => []), contracts()]);
        return nav(answerAgenda({ staff: s, leaves: l, attendances: a, contracts: c }, p), "conges");
      }
      case "absent": {
        const [l, a] = await Promise.all([leaves(), attendances().catch(() => [])]);
        const p = per || { from: isoDay(now()), to: isoDay(now()), label: `aujourd’hui (${fmtDay(now())})` };
        const { onLeave, absent } = absentIn(l, a, p, dept);
        const seen = new Set();
        setList("employee", [...onLeave.slice(0, 15), ...absent.slice(0, 15)].map((x) => userById(s, x.userId)).filter((u) => !seen.has(String(u.id)) && seen.add(String(u.id))).map((user) => ({ user })));
        const text = !per && !dept ? answerAbsent(l, a, s, now()) : answerAbsentRange(l, a, s, p, dept);
        return onLeave.length + absent.length ? nav(text, "presences") : text;
      }
      case "payroll": {
        const all = await payrolls();
        const f = filterPayrolls(all, s, q, now(), symbolOf);
        if (!f.notes.length && !per) return nav(answerPayroll(all, f.period, symbolOf, money), "paie");
        setList("payroll", f.rows.slice(0, 15).map((p) => ({ user: userById(s, p.userId), payroll: p })));
        return nav(answerPayrollRows(f.rows, f.period, f.notes, s, symbolOf, money), "paie");
      }
      case "compare": {
        const p = per?.ym || currentPeriod(now());
        return nav(answerCompare(await payrolls(), p, symbolOf, money), "paie");
      }
      case "topPay": {
        const f = filterPayrolls(await payrolls(), s, q, now(), symbolOf);
        return nav(answerTopPay(f.rows, f.period, s, symbolOf, money), "paie");
      }
      case "alerts": {
        const [l, a, c, p] = await Promise.all([leaves(), attendances().catch(() => []), contracts(), payrolls()]);
        return answerAlerts({ staff: s, leaves: l, attendances: a, contracts: c, payrolls: p }, now(), symbolOf);
      }
      case "headcount": {
        if (!dept) return nav(answerHeadcount(s), "employes");
        const sub = s.filter((u) => deptOf(u) === dept.name);
        return nav(`Département ${dept.name} : ${plural(activeStaff(sub).length, "employé actif", "employés actifs")}.\n\n${numbered(activeStaff(sub).slice(0, 15).map(staffName)).join("\n")}`, "employes");
      }
      case "summary": {
        const [l, a, c, p] = await Promise.all([leaves(), attendances().catch(() => []), contracts(), payrolls()]);
        return answerSummary({ staff: s, leaves: l, attendances: a, contracts: c, payrolls: p }, now(), symbolOf);
      }
      default: {
        const r = await lookup(q);
        if (r.text) return r.text;
        if (r.user) {
          const u = r.user;
          const [c, l] = await Promise.all([contracts(), leaves()]);
          const myC = activeContract(c, u.id);
          const myL = pendingLeaves(l).filter((x) => String(x.userId) === String(u.id));
          return [
            `${staffName(u)}${u.designation?.name ? ` — ${u.designation.name}` : ""}${isActiveStaff(u) ? "" : " (inactif)"}`,
            myC ? `• Contrat ${myC.contractType || ""}${myC.endDate ? `, fin le ${fmtDay(myC.endDate)}` : ", sans date de fin"}` : "• Aucun contrat en cours",
            `• Congés en attente : ${myL.length}`,
            "",
            "Tu peux enchaîner : « son contrat », « ses congés », « son historique », « sa paie ».",
          ].join("\n");
        }
        return `Je n’ai pas compris la question. ${HELP}`;
      }
    }
  }

  /** Recommandations calculées sur les vraies données. */
  async function recommendations() {
    const [l, a, c, p] = await Promise.all([
      leaves().catch(() => []), attendances().catch(() => []), contracts().catch(() => []), payrolls().catch(() => []),
    ]);
    const out = [];
    const exp = expiringContracts(c, now()).length;
    if (exp) out.push({ icon: "📄", tag: "Contrats", title: "Quels contrats expirent bientôt ?", text: `${plural(exp, "contrat se termine", "contrats se terminent")} dans les 60 jours.` });
    const pend = pendingLeaves(l).length;
    if (pend) out.push({ icon: "🌴", tag: "Congés", title: "Quelles demandes de congé sont en attente ?", text: `${plural(pend, "demande attend", "demandes attendent")} une décision.` });
    const { onLeave, absent } = absentToday(l, a, now());
    if (onLeave.length + absent.length) out.push({ icon: "🕐", tag: "Présences", title: "Qui est absent aujourd’hui ?", text: `${onLeave.length} en congé, ${absent.length} marqué(s) absent(s).` });
    const drafts = monthPayrolls(p, currentPeriod(now())).filter((x) => ["draft", "rejected"].includes(String(x.status || "draft"))).length;
    if (drafts) out.push({ icon: "💰", tag: "Paie", title: "Quel est l’état de la paie ce mois-ci ?", text: `${plural(drafts, "bulletin est", "bulletins sont")} à soumettre pour approbation.` });
    out.push({ icon: "🔔", tag: "Alertes", title: "Quelles sont les alertes RH ?", text: "Les points à surveiller aujourd’hui, en un coup d’œil." });
    return out;
  }

  return { respond, recommendations, clearCache: () => { cache.clear(); } };
}
