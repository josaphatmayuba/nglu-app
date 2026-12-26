/* ============================================================================
   Assistant Domus — compétences locales, sans LLM ni abonnement.
   Sécurité : l'assistant ne lit les données QUE via les API Domus existantes
   (`api.js`, session de l'utilisateur) → mêmes droits, même filtre
   d'organisation, même whitelist middleware, mêmes contrôles serveur.
   Écritures (relance SMS, paiement, ticket) : UNIQUEMENT sur demande, après
   un récapitulatif et un clic « Confirmer » ; elles appellent les mêmes
   endpoints que les écrans. Les montants ne sont jamais arrondis.
============================================================================ */
import { cleanCurrencySymbol, decodeCurrencyText, moneyExact, normalizeCurrencyModule } from "./data.js";

export function norm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tenantLabel(l) {
  return [l?.tenantFirstName, l?.tenantLastName].filter(Boolean).join(" ") || l?.tenantName || "Locataire";
}

export function unitLabel(l) {
  return [l?.propertyName || l?.propertyAddress, l?.unitName || l?.name].filter(Boolean).join(" · ") || "logement";
}

function isActiveLease(l) {
  return String(l?.status || "").toLowerCase() === "active";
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

function rentOf(l) {
  const n = Number(l?.rentAmount);
  return Number.isFinite(n) && n > 0 ? moneyExact(n, l?.currencySymbol || "$") : null;
}

function plural(n, one, many) {
  return `${n} ${n > 1 ? many : one}`;
}

/* ---------- Lectures métier (fonctions pures, testées) ---------- */

export function lateLeases(leases) {
  return (leases || [])
    .filter((l) => isActiveLease(l) && l.isOverdue === true && l.contractSigned !== false)
    .sort((a, b) => (Number(b.overdueDays) || 0) - (Number(a.overdueDays) || 0));
}

export function answerLate(leases) {
  const late = lateLeases(leases);
  if (!late.length) return "Aucun loyer en retard pour le moment, délai de grâce compris. 👍";
  const lines = late.slice(0, 15).map((l) => {
    const n = Number(l.lateCount) || Number(l.unpaidCount) || 0;
    const parts = [`• ${tenantLabel(l)} — ${unitLabel(l)}`];
    if (n) parts.push(plural(n, "échéance en retard", "échéances en retard"));
    if (Number(l.overdueDays) > 0) parts.push(`depuis ${plural(Number(l.overdueDays), "jour", "jours")}`);
    return parts.join(", ");
  });
  const more = late.length > 15 ? `\n… et ${late.length - 15} autre(s). Ouvre l’écran Loyers pour la liste complète.` : "";
  return `${plural(late.length, "bail a", "baux ont")} des loyers en retard :\n\n${lines.join("\n")}${more}\n\nPour une relance, écris : « relance » suivi du nom du locataire.`;
}

export function expiringLeases(leases, now = new Date(), days = 60) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const limit = new Date(today.getTime() + days * 86_400_000);
  return (leases || [])
    .filter((l) => isActiveLease(l))
    .map((l) => ({ l, end: parseDay(l.endDate) }))
    .filter((x) => x.end && x.end <= limit)
    .sort((a, b) => a.end - b.end);
}

export function answerExpiring(leases, now = new Date(), days = 60) {
  const list = expiringLeases(leases, now, days);
  if (!list.length) return `Aucun bail actif ne se termine dans les ${days} prochains jours.`;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lines = list.slice(0, 15).map(({ l, end }) => {
    const left = Math.round((end - today) / 86_400_000);
    const when = left < 0 ? `fin dépassée depuis ${plural(-left, "jour", "jours")}` : left === 0 ? "se termine aujourd’hui" : `dans ${plural(left, "jour", "jours")}`;
    return `• ${tenantLabel(l)} — ${unitLabel(l)} : fin le ${fmtDay(end)} (${when})`;
  });
  return `${plural(list.length, "bail se termine", "baux se terminent")} bientôt :\n\n${lines.join("\n")}\n\nConseil : propose le renouvellement tôt pour éviter un logement vide.`;
}

export function vacantUnits(units) {
  return (units || []).filter((u) => String(u?.status || "").toLowerCase() === "vacant" && u.isActive !== 0 && u.isActive !== false && u.propertyIsActive !== 0);
}

export function answerVacant(units) {
  const list = vacantUnits(units);
  if (!list.length) return "Aucun logement vacant : tout est loué. 👍";
  const lines = list.slice(0, 20).map((u) => {
    const rent = Number(u.monthlyRent) > 0 ? ` — loyer prévu ${moneyExact(Number(u.monthlyRent), u.currencySymbol || "$")}` : "";
    return `• ${unitLabel(u)}${rent}`;
  });
  return `${plural(list.length, "logement est vacant", "logements sont vacants")} :\n\n${lines.join("\n")}`;
}

export function openMaintenance(items) {
  return (items || []).filter((m) => ["open", "in_progress"].includes(String(m?.status || "").toLowerCase()) && m.isActive !== false && m.isActive !== 0);
}

const PRIORITY_FR = { urgent: "urgent", high: "haute", medium: "moyenne", low: "basse" };
const STATUS_FR = { open: "ouvert", in_progress: "en cours" };

export function answerMaintenance(items) {
  const list = openMaintenance(items);
  if (!list.length) return "Aucun ticket de maintenance ouvert. 👍";
  const lines = list.slice(0, 15).map((m) => {
    const where = [m.propertyName, m.unitName].filter(Boolean).join(" · ");
    const meta = [STATUS_FR[m.status] || m.status, m.priority ? `priorité ${PRIORITY_FR[m.priority] || m.priority}` : null].filter(Boolean).join(", ");
    return `• ${m.title || "Ticket"}${where ? ` — ${where}` : ""} (${meta})`;
  });
  return `${plural(list.length, "ticket de maintenance est ouvert", "tickets de maintenance sont ouverts")} :\n\n${lines.join("\n")}`;
}

/** Loyers mensuels des baux actifs, regroupés par devise (jamais additionnés entre devises). */
export function monthlyRentByCurrency(leases) {
  const map = new Map();
  for (const l of leases || []) {
    if (!isActiveLease(l)) continue;
    const n = Number(l.rentAmount);
    if (!Number.isFinite(n) || n <= 0) continue;
    const sym = l.currencySymbol || "$";
    map.set(sym, (map.get(sym) || 0) + n);
  }
  return [...map.entries()].map(([sym, total]) => moneyExact(total, sym));
}

export function answerSummary(dash, leases) {
  const d = dash || {};
  const late = lateLeases(leases).length;
  const rents = monthlyRentByCurrency(leases);
  return [
    "Résumé de ta gestion :",
    "",
    `• Biens : ${Number(d.properties) || 0}`,
    `• Logements : ${Number(d.units) || 0} (${Number(d.occupiedUnits) || 0} loués, ${Number(d.vacantUnits) || 0} vacants)`,
    `• Baux actifs : ${Number(d.activeLeases) || 0}`,
    rents.length ? `• Loyers mensuels prévus : ${rents.join(" + ")}` : null,
    `• Baux avec loyer en retard : ${late}`,
    `• Maintenance ouverte : ${Number(d.openMaintenance) || 0}`,
    Number(d.soonVacantUnits) ? `• Logements libérés sous 30 jours : ${Number(d.soonVacantUnits)}` : null,
  ].filter((x) => x !== null).join("\n");
}

const STOP = new Set(["les", "des", "pour", "une", "est", "que", "qui", "quel", "quels", "quelle", "quelles", "loyer", "loyers", "bail", "baux", "relance", "relancer", "redige", "rediger", "ecris", "ecrire", "message", "rappel", "courrier", "lettre", "locataire", "locataires", "situation", "infos", "info", "dossier", "fiche", "avec", "sur", "dans", "mon", "mes", "son", "ses", "pas", "paye", "payer", "doit", "combien", "monsieur", "madame", "mme", "mr", "envoie", "envoyer", "envoi", "enregistre", "enregistrer", "encaisse", "paiement", "versement", "facture", "especes", "espece", "cash", "caisse", "mpesa", "airtel", "orange", "banque", "bancaire", "virement", "cheque", "carte", "dollar", "dollars", "franc", "francs", "usd", "cdf", "cree", "creer", "ticket", "maintenance", "urgent", "fuite", "panne", "eau", "aujourd", "hui", "total", "ancien", "anciens", "ancienne", "depense", "depenses", "historique", "paiements", "semaine", "dernier", "dernieres", "premier", "compare", "montant", "mois", "tous", "toutes", "plus", "gros", "retards", "retard", "impaye", "impayes", "alerte", "alertes", "encaisse", "encaisses", "echeance", "echeances", "contrat", "solde", "combien", "ouvre", "ecran", "debiteurs", "versements", "recu", "quittance", "lui", "elle", "mon", "mes"]);

/** Baux dont le nom du locataire correspond à un mot de la question (actifs d'abord). */
export function findTenantLeases(leases, q) {
  const words = norm(q).split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
  if (!words.length) return [];
  const hits = (leases || []).filter((l) => {
    const name = norm(tenantLabel(l)).split(" ").filter(Boolean);
    return words.some((w) => name.some((n) => n === w || (w.length >= 4 && n.startsWith(w)) || fuzzyEq(w, n)));
  });
  return hits.sort((a, b) => Number(isActiveLease(b)) - Number(isActiveLease(a)));
}

export function answerTenant(matches) {
  if (!matches.length) return null;
  const lines = matches.slice(0, 5).map((l) => {
    const state = !isActiveLease(l) ? `bail ${l.status || "terminé"}`
      : l.contractSigned === false ? "contrat non signé"
      : l.isOverdue ? `en retard (${plural(Number(l.lateCount) || Number(l.unpaidCount) || 0, "échéance", "échéances")})`
      : "à jour";
    const rent = rentOf(l);
    const next = l.nextDueDate ? `, prochaine échéance le ${fmtDay(l.nextDueDate)}` : "";
    return `• ${tenantLabel(l)} — ${unitLabel(l)}\n  ${state}${rent ? `, loyer ${rent}` : ""}${next}${l.endDate ? `, fin du bail le ${fmtDay(l.endDate)}` : ""}`;
  });
  return lines.join("\n");
}

export function draftReminder(l) {
  const first = l.tenantFirstName || tenantLabel(l);
  const n = Number(l.lateCount) || Number(l.unpaidCount) || 0;
  const since = l.overdueDueDate ? ` depuis le ${fmtDay(l.overdueDueDate)}` : "";
  const rent = rentOf(l);
  return [
    `Brouillon de relance pour ${tenantLabel(l)} (${unitLabel(l)}) :`,
    "",
    `« Bonjour ${first}, sauf erreur de notre part, ${n > 1 ? `${n} échéances de loyer restent impayées` : "une échéance de loyer reste impayée"}${since} pour ${unitLabel(l)}.${rent ? ` Loyer mensuel : ${rent}.` : ""} Merci de régulariser au plus vite ou de nous contacter. Cordialement. »`,
    "",
    "Rien n’est envoyé automatiquement : copie ce texte ou utilise le bouton SMS de l’écran Loyers.",
  ].join("\n");
}

/** Bail actif visé par la question : { lease } ou { text } (question de précision). */
export function resolveLease(leases, q, { verb = "relance" } = {}) {
  const matches = findTenantLeases(leases, q).filter(isActiveLease);
  if (matches.length === 1) return { lease: matches[0] };
  if (matches.length > 1) {
    const late = matches.filter((l) => l.isOverdue);
    if (verb === "relance" && late.length === 1) return { lease: late[0] };
    return { text: `Plusieurs locataires correspondent. Précise le nom complet :\n\n${matches.slice(0, 5).map((l) => `• ${tenantLabel(l)} — ${unitLabel(l)}`).join("\n")}` };
  }
  return { text: null };
}

export function answerReminder(leases, q) {
  const matches = findTenantLeases(leases, q).filter(isActiveLease);
  if (matches.length === 1 || (matches.length > 1 && matches.filter((l) => l.isOverdue).length === 1)) {
    const l = matches.length === 1 ? matches[0] : matches.find((x) => x.isOverdue);
    if (!l.isOverdue) return `${tenantLabel(l)} est à jour : pas de relance nécessaire.\n\n${answerTenant([l])}`;
    return draftReminder(l);
  }
  if (matches.length > 1) return `Plusieurs locataires correspondent. Précise le nom complet :\n\n${matches.slice(0, 5).map((l) => `• ${tenantLabel(l)} — ${unitLabel(l)}`).join("\n")}`;
  const late = lateLeases(leases);
  if (!late.length) return "Aucun loyer en retard : pas de relance à préparer.";
  return `Pour qui ? Écris « relance » suivi du nom. Locataires en retard :\n\n${late.slice(0, 10).map((l) => `• ${tenantLabel(l)}`).join("\n")}`;
}

/* ---------- Saisie : montant, devise, moyen, ticket ---------- */

/** Montant écrit dans la question, sans arrondi (« 1 500,50 », « 450.50 », « 1.500 »). */
export function parseAmount(q) {
  const m = /(?:^|[^\d])(\d{1,3}(?:[ \u00a0\u202f.]\d{3})+|\d+)(?:[,.](\d{1,2}))?(?!\d)/.exec(String(q || ""));
  if (!m) return null;
  const whole = m[1].replace(/[ \u00a0\u202f.]/g, "");
  const n = Number(`${whole}.${m[2] || "0"}`);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function currencyCode(s) {
  const t = norm(s);
  if (/\$/.test(String(s || "")) || /\b(usd|dollar|dollars)\b/.test(t)) return "USD";
  if (/\b(fc|cdf|franc|francs)\b/.test(t)) return "CDF";
  return null;
}

/** Devise citée dans la question (USD/CDF) ou null. */
export function mentionedCurrency(q) {
  return currencyCode(q);
}

const METHOD_HINTS = [
  { key: "cash", k: ["espece", "especes", "cash", "caisse", "liquide"] },
  { key: "mpesa", k: ["mpesa", "m pesa"] },
  { key: "airtel", k: ["airtel"] },
  { key: "orange", k: ["orange"] },
  { key: "bank", k: ["banque", "bancaire", "virement"] },
  { key: "card", k: ["carte"] },
  { key: "cheque", k: ["cheque"] },
];

/** Moyens actifs configurés (même règle que l'écran Loyers). */
export function activeMethods(raw) {
  const list = Array.isArray(raw?.getAllPaymentMethod) ? raw.getAllPaymentMethod : Array.isArray(raw) ? raw : [];
  return list
    .filter((m) => m && m.id != null && (m.status === "true" || m.status === true || m.status === 1))
    .map((m) => {
      const label = String(m.methodName || "").trim() || "Méthode";
      const n = norm(label);
      const isCash = n === "especes" || n === "cash" || norm(m.subAccount?.name) === "cash";
      return { key: isCash ? "cash" : (METHOD_HINTS.find((h) => h.k.some((k) => n.includes(k)))?.key || String(m.id)), label };
    });
}

/** Moyen de paiement cité dans la question, parmi les moyens actifs. */
export function matchMethod(q, methods) {
  const t = ` ${norm(q)} `;
  const byName = methods.find((m) => norm(m.label).length >= 3 && t.includes(` ${norm(m.label)} `));
  if (byName) return byName;
  const hint = METHOD_HINTS.find((h) => h.k.some((k) => t.includes(` ${k} `)));
  return hint ? methods.find((m) => m.key === hint.key) || null : null;
}

function todayIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Logement cité (nom du logement, éventuellement précisé par le bien). */
export function matchUnit(units, q) {
  const t = ` ${norm(q)} `;
  const active = (units || []).filter((u) => u.isActive !== 0 && u.isActive !== false);
  const hits = active.filter((u) => { const n = norm(u.name); return n.length >= 2 && t.includes(` ${n} `); });
  if (hits.length <= 1) return hits;
  const withProp = hits.filter((u) => { const p = norm(u.propertyName); return p.length >= 3 && t.includes(p); });
  return withProp.length ? withProp : hits;
}

/** Titre du ticket : après « : », sinon la demande sans le verbe d'introduction. */
export function ticketTitle(q) {
  const raw = String(q || "").trim();
  let title = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1) : raw.replace(/^.*?\b(cr[ée]e[rz]?|ouvr[ei]r?|ouvre|signal[ez]?|signaler|d[ée]clare[rz]?|ajoute[rz]?|enregistre[rz]?)\b\s*/i, "");
  title = title.replace(/^(un|une|le|la|nouveau|nouvelle)\s+/i, "").replace(/^(ticket|demande)(\s+de\s+maintenance)?\s*(pour\s+)?/i, "").trim();
  title = title.replace(/[.!?\s]+$/, "");
  if (!title) return null;
  return (title.charAt(0).toUpperCase() + title.slice(1)).slice(0, 150);
}

/* ---------- V2 : fautes de frappe, périodes, sommes exactes, mémoire ---------- */

/** Distance de Levenshtein (petites chaînes). */
export function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  // Damerau (OSA) : une transposition de deux lettres compte pour 1 faute (« retrad »).
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** Même mot à une faute près (≥5 lettres : 1 faute ; ≥8 lettres : 2 fautes). */
export function fuzzyEq(w, k) {
  if (w === k) return true;
  const L = Math.min(w.length, k.length);
  if (L < 5) return false;
  return lev(w, k) <= (L >= 8 ? 2 : 1);
}

/** Le nom (déjà normalisé ou non) apparaît dans le texte normalisé `t`, fautes tolérées pour un mot seul. */
export function nameIn(t, name) {
  const n = norm(name);
  if (n.length < 3) return false;
  const padded = ` ${t} `;
  if (padded.includes(` ${n} `)) return true;
  if (n.includes(" ")) return padded.includes(` ${n} `);
  return n.length >= 5 && t.split(" ").some((w) => fuzzyEq(w, n));
}

// Mots-clés (≥5 lettres) vers lesquels on ramène les mots mal orthographiés / dictés.
const VOCAB = ["paiement", "paiements", "versement", "versements", "relance", "relancer", "relances", "retard", "retards", "impaye", "impayes", "maintenance", "locataire", "locataires", "depense", "depenses", "vacant", "vacants", "vacante", "expirent", "expire", "renouvellement", "renouveler", "combien", "montant", "encaisse", "encaissement", "encaissements", "historique", "compare", "comparaison", "semaine", "quittance", "quittances", "enregistre", "enregistrer", "envoie", "envoyer", "ancien", "anciens", "debiteurs", "resume", "alerte", "alertes", "facture", "factures", "fuite", "panne", "reparation", "ticket", "tickets", "solde", "somme", "total", "recette", "recettes", "rentrees", "attendu", "prevu", "bientot", "disponible", "disponibles", "inoccupe", "tableau", "statistique", "statistiques", "contrat", "dernier", "dernieres", "derniers", "premier", "mensuel", "mensuelle", "trimestre", "janvier", "fevrier", "avril", "juillet", "septembre", "octobre", "novembre", "decembre", "ecran", "ouvre", "ouvrir", "ouverts", "arrieres", "dette", "dettes", "assurance", "nettoyage", "entretien", "securite", "gardiennage", "juridique"];
const VOCAB_SET = new Set(VOCAB);

/** Corrige les mots proches d'un mot-clé (jamais les noms de personnes connus). */
export function fixTypos(t, names = null) {
  return String(t || "").split(" ").map((w) => {
    if (w.length < 5 || VOCAB_SET.has(w) || (names && names.has(w))) return w;
    const hit = VOCAB.find((v) => v[0] === w[0] && fuzzyEq(w, v)); // même 1re lettre : évite « cette » → « dette »
    return hit || w;
  }).join(" ");
}

const pad2 = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const MONTHS_LABEL = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function monthPeriod(year, month) {
  return { from: ymd(new Date(year, month, 1)), to: ymd(new Date(year, month + 1, 0)), label: `${MONTHS_LABEL[((month % 12) + 12) % 12]} ${new Date(year, month, 1).getFullYear()}`, month: true, year: new Date(year, month, 1).getFullYear(), m: new Date(year, month, 1).getMonth() };
}

/** Période citée dans la question : { from, to, label } (dates AAAA-MM-JJ incluses) ou null. */
export function parsePeriod(q, now = new Date()) {
  const t = ` ${norm(q)} `;
  const y = now.getFullYear();
  const m = now.getMonth();
  const today = new Date(y, m, now.getDate());
  const mk = (a, b, label) => ({ from: ymd(a), to: ymd(b), label });
  const dep = /depuis (?:le )?(\d{1,2})(?:er)? (\d{1,2})(?: (\d{4}))?(?!\d)/.exec(t);
  if (dep) {
    const yy = dep[3] ? Number(dep[3]) : y;
    const d = new Date(yy, Number(dep[2]) - 1, Number(dep[1]));
    if (!Number.isNaN(d.getTime())) return mk(d, today, `depuis le ${fmtDay(d)}`);
  }
  const depM = /depuis (?:le )?(\d{1,2})(?:er)? ([a-z]+)/.exec(t);
  if (depM) {
    const mi = MONTHS.findIndex((mn) => fuzzyEq(depM[2], mn));
    if (mi >= 0) return mk(new Date(mi > m ? y - 1 : y, mi, Number(depM[1])), today, `depuis le ${depM[1]} ${MONTHS_LABEL[mi]}`);
  }
  if (/\baujourd hui\b/.test(t)) return mk(today, today, "aujourd’hui");
  if (/\bhier\b/.test(t)) { const d = new Date(y, m, now.getDate() - 1); return mk(d, d, "hier"); }
  const dow = (today.getDay() + 6) % 7;
  if (/\bsemaine (derniere|precedente|passee)\b/.test(t)) return mk(new Date(y, m, now.getDate() - dow - 7), new Date(y, m, now.getDate() - dow - 1), "la semaine dernière");
  if (/\bsemaine prochaine\b/.test(t)) return mk(new Date(y, m, now.getDate() - dow + 7), new Date(y, m, now.getDate() - dow + 13), "la semaine prochaine");
  if (/\b(cette|la|de la) semaine\b/.test(t) || /\bsemaine en cours\b/.test(t)) return mk(new Date(y, m, now.getDate() - dow), new Date(y, m, now.getDate() - dow + 6), "cette semaine");
  if (/\bmois (dernier|precedent|passe)\b/.test(t)) return { ...monthPeriod(y, m - 1), label: "le mois dernier" };
  if (/\b(ce mois|mois en cours|du mois|mois courant)\b/.test(t)) return { ...monthPeriod(y, m), label: "ce mois" };
  if (/\bannee (derniere|precedente|passee)\b/.test(t)) return mk(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31), String(y - 1));
  if (/\b(cette annee|annee en cours)\b/.test(t)) return mk(new Date(y, 0, 1), new Date(y, 11, 31), String(y));
  const words = t.trim().split(" ");
  for (let i = 0; i < words.length; i++) {
    const mi = MONTHS.findIndex((mn) => words[i] === mn || fuzzyEq(words[i], mn));
    if (mi < 0) continue;
    const next = /^(20\d{2})$/.test(words[i + 1] || "") ? Number(words[i + 1]) : null;
    return monthPeriod(next ?? (mi > m ? y - 1 : y), mi);
  }
  return null;
}

export function inPeriod(day, p) {
  const d = String(day || "").slice(0, 10);
  return Boolean(d) && (!p || (d >= p.from && d <= p.to));
}

/* Sommes exactes sur les montants renvoyés par l'API : entiers en 1/10000 (BigInt), sans arrondi flottant. */
const SC = 4;
function toUnits(v) {
  const s = String(v ?? 0).trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return BigInt(Math.trunc(Number(v || 0) * 10 ** SC));
  const frac = (m[3] || "").padEnd(SC, "0").slice(0, SC);
  const u = BigInt(m[2]) * 10n ** BigInt(SC) + BigInt(frac || "0");
  return m[1] ? -u : u;
}
function fromUnits(u) {
  const neg = u < 0n;
  const a = neg ? -u : u;
  const frac = String(a % 10n ** BigInt(SC)).padStart(SC, "0");
  return Number(`${neg ? "-" : ""}${a / 10n ** BigInt(SC)}.${frac}`);
}
/** Regroupe des { symbol, amount } par devise (jamais de somme entre devises) → [{ symbol, total, count }]. */
export function sumByCurrency(items) {
  const map = new Map();
  for (const it of items || []) {
    const sym = it.symbol || "?";
    const cur = map.get(sym) || { symbol: sym, units: 0n, count: 0 };
    cur.units += toUnits(it.amount);
    cur.count += 1;
    map.set(sym, cur);
  }
  return [...map.values()].map((c) => ({ symbol: c.symbol, total: fromUnits(c.units), count: c.count }));
}
export const fmtTotals = (list) => list.map((c) => moneyExact(c.total, c.symbol)).join(" + ");

function isCollected(p) {
  return p && String(p.status || "").toLowerCase() === "paid" && p.rowKind !== "due" && (p.securityDepositId == null);
}

/** Filtre bien / devise cités dans la question. */
export function filterBy(list, f) {
  return (list || []).filter((x) => (!f.prop || x.propertyName === f.prop) && (!f.cur || currencyCode(x.currencySymbol) === f.cur));
}
export function propertyIn(q, names) {
  const t = norm(q);
  const hits = [...new Set((names || []).filter(Boolean))].filter((n) => nameIn(t, n));
  return hits.sort((a, b) => b.length - a.length)[0] || null;
}

/** Mémoire de conversation : « le 2e », « lui », « relance-le »… */
export function ordinalIndex(t) {
  const s = ` ${t} `;
  const digit = /\b(\d{1,2})(?:e|eme|er|ere)\b/.exec(s) || /\b(?:numero|n|no) (\d{1,2})\b/.exec(s);
  if (digit) return Number(digit[1]) - 1;
  if (/\b(premier|premiere)\b/.test(s)) return 0;
  if (/\b(deuxieme|second|seconde)\b/.test(s)) return 1;
  if (/\btroisieme\b/.test(s)) return 2;
  if (/\bquatrieme\b/.test(s)) return 3;
  if (/\bcinquieme\b/.test(s)) return 4;
  if (/\b(dernier|derniere)\b/.test(s)) return -1;
  return null;
}
const PRONOUN = /\b(lui|elle|il|celui ci|celle ci|son|sa|ses)\b|\b[a-z]+ le$|^le$/;

const nav = (text, label, go) => ({ text, actions: [{ label, go, goText: "J’ouvre l’écran." }] });

/** Réponses lecture V2 (fonctions pures). */
export function answerUpcoming(leases, p) {
  const list = (leases || []).filter((l) => isActiveLease(l) && l.nextDueDate && inPeriod(l.nextDueDate, p))
    .sort((a, b) => String(a.nextDueDate).localeCompare(String(b.nextDueDate)));
  if (!list.length) return { list, text: `Aucune échéance de loyer prévue ${p.label}.` };
  const lines = list.slice(0, 15).map((l) => `• ${fmtDay(l.nextDueDate)} — ${tenantLabel(l)} (${unitLabel(l)})${rentOf(l) ? ` : ${rentOf(l)}` : ""}`);
  const more = list.length > 15 ? `\n… et ${list.length - 15} autre(s).` : "";
  return { list, text: `${plural(list.length, "échéance prévue", "échéances prévues")} ${p.label} :\n\n${lines.join("\n")}${more}` };
}

export function answerTop(leases, n = 5) {
  const list = lateLeases(leases).slice(0, n);
  if (!list.length) return { list, text: "Aucun loyer en retard : personne dans le classement. 👍" };
  const lines = list.map((l, i) => `${i + 1}. ${tenantLabel(l)} — ${unitLabel(l)} : ${plural(Number(l.overdueDays) || 0, "jour", "jours")} de retard${Number(l.lateCount) ? `, ${plural(Number(l.lateCount), "échéance", "échéances")}` : ""}`);
  return { list, text: `Les plus gros retards :\n\n${lines.join("\n")}\n\nTu peux dire « relance le premier » ou « combien doit le 2e ».` };
}

export function answerCollected(payments, p, { f = {}, symbolFallback = "" } = {}) {
  const rows = filterBy((payments || []).filter(isCollected).filter((x) => inPeriod(x.paymentDate, p)), f);
  const sums = sumByCurrency(rows.map((x) => ({ symbol: x.currencySymbol || symbolFallback, amount: x.amount })));
  if (!rows.length) return `Aucun paiement encaissé ${p.label}.`;
  return `Encaissé ${p.label} (${plural(rows.length, "paiement", "paiements")}) :\n\n${sums.map((c) => `• ${moneyExact(c.total, c.symbol)} (${plural(c.count, "paiement", "paiements")})`).join("\n")}`;
}

export function answerCompare(payments, cur, prev, f = {}) {
  const part = (p) => sumByCurrency(filterBy((payments || []).filter(isCollected).filter((x) => inPeriod(x.paymentDate, p)), f).map((x) => ({ symbol: x.currencySymbol, amount: x.amount })));
  const a = part(cur);
  const b = part(prev);
  const syms = [...new Set([...a.map((c) => c.symbol), ...b.map((c) => c.symbol)])];
  if (!syms.length) return `Aucun paiement encaissé ni ${cur.label} ni ${prev.label}.`;
  const lines = syms.map((s) => {
    const x = a.find((c) => c.symbol === s)?.total ?? 0;
    const y = b.find((c) => c.symbol === s)?.total ?? 0;
    const diff = fromUnits(toUnits(x) - toUnits(y));
    const trend = diff > 0 ? `en hausse de ${moneyExact(diff, s)}` : diff < 0 ? `en baisse de ${moneyExact(-diff, s)}` : "stable";
    return `• ${moneyExact(x, s)} ${cur.label} contre ${moneyExact(y, s)} ${prev.label} : ${trend}`;
  });
  return `Encaissements, ${cur.label} comparé à ${prev.label} :\n\n${lines.join("\n")}`;
}

export function answerHistory(lease, payments, n = 8) {
  const rows = (payments || []).filter((x) => Number(x.leaseId) === Number(lease.id) && isCollected(x))
    .sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)) || Number(b.id) - Number(a.id)).slice(0, n);
  if (!rows.length) return `Aucun paiement enregistré pour ${tenantLabel(lease)} (${unitLabel(lease)}).`;
  const lines = rows.map((x) => `• ${fmtDay(x.paymentDate)} — ${moneyExact(Number(x.amount), x.currencySymbol || lease.currencySymbol || "$")}${x.method ? ` (${x.method})` : ""}`);
  return `Derniers paiements de ${tenantLabel(lease)} (${unitLabel(lease)}) :\n\n${lines.join("\n")}`;
}

export function answerFormerDebtors(res) {
  const rows = Array.isArray(res?.rows) ? res.rows : [];
  if (!rows.length) return "Aucun ancien locataire ne doit d’argent. 👍";
  const symOf = new Map(rows.map((r) => [r.currency?.id ?? null, r.currency?.symbol || r.currency?.code || ""]));
  const lines = rows.slice(0, 12).map((r) => {
    const name = (r.tenants || []).map((x) => x.companyName || x.name).filter(Boolean).join(" & ") || `Bail #${r.reference || r.leaseId}`;
    return `• ${name}${r.unitName ? ` — ${[r.propertyName, r.unitName].filter(Boolean).join(" · ")}` : ""} : ${moneyExact(Number(r.balance), r.currency?.symbol || r.currency?.code || "")}`;
  });
  const totals = (Array.isArray(res?.totals) ? res.totals : []).map((t) => moneyExact(Number(t.amount), symOf.get(t.currencyId ?? null) || ""));
  return `${plural(rows.length, "ancien locataire doit", "anciens locataires doivent")} de l’argent (hors comptabilité) :\n\n${lines.join("\n")}${rows.length > 12 ? `\n… et ${rows.length - 12} autre(s).` : ""}${totals.length ? `\n\nTotal par devise : ${totals.join(" + ")}` : ""}`;
}

/** Montant dû d'un bail à partir de la réponse serveur leaseDues (aucun recalcul). */
export function answerOwed(lease, st, now = new Date()) {
  const sym = lease.currencySymbol || "$";
  if (st?.contractUnsigned) return `Le contrat de ${tenantLabel(lease)} n’est pas signé : rien n’est dû pour l’instant.`;
  const total = Number(st?.totalDue) || 0;
  const today = ymd(now);
  const open = (st?.dues || []).filter((d) => Number(d.remaining) > 0 && String(d.dueDate).slice(0, 10) <= today);
  const lines = [`${tenantLabel(lease)} — ${unitLabel(lease)}`, total > 0 ? `• Dû à ce jour : ${moneyExact(total, sym)} (échéances échues non payées, délai de grâce compris)` : "• Rien n’est dû à ce jour. 👍"];
  open.slice(0, 4).forEach((d) => lines.push(`  – échéance du ${fmtDay(d.dueDate)} : reste ${moneyExact(Number(d.remaining), sym)}`));
  if (open.length > 4) lines.push(`  – … et ${open.length - 4} autre(s) échéance(s)`);
  if (Number(st?.credit) > 0) lines.push(`• Avance (crédit) : ${moneyExact(Number(st.credit), sym)}`);
  return lines.join("\n");
}

export function answerOwedTotals(rows, skipped = 0, label = "") {
  const owing = rows.filter((r) => Number(r.due) > 0).sort((a, b) => Number(b.due) - Number(a.due));
  if (!owing.length) return `Aucun montant dû parmi les baux en retard${label}. 👍`;
  const sums = sumByCurrency(owing.map((r) => ({ symbol: r.lease.currencySymbol || "$", amount: r.due })));
  const lines = owing.slice(0, 12).map((r) => `• ${tenantLabel(r.lease)} — ${unitLabel(r.lease)} : ${moneyExact(Number(r.due), r.lease.currencySymbol || "$")}`);
  return [
    `Impayés des baux en retard${label} :`,
    "",
    ...lines,
    owing.length > 12 ? `… et ${owing.length - 12} autre(s).` : "",
    "",
    `Total par devise : ${fmtTotals(sums)}`,
    skipped ? `(${plural(skipped, "bail n’a pas pu être lu", "baux n’ont pas pu être lus")}.)` : "",
  ].filter((x, i, a) => x !== "" || (a[i - 1] !== "" && i < a.length - 1)).join("\n");
}

/* ---------- Dépense de bien : analyse de la phrase ---------- */

const EXPENSE_CATS = [
  ["insurance", ["assurance", "assure"]],
  ["property_tax", ["taxe", "impot", "foncier", "foncière"]],
  ["hoa", ["copropriete", "syndic", "charges"]],
  ["maintenance_general", ["entretien", "reparation", "plomberie", "peinture", "travaux", "electricite", "jardin"]],
  ["management_fee", ["gestion", "honoraires de gestion", "commission"]],
  ["security", ["securite", "gardiennage", "gardien", "alarme", "cloture"]],
  ["cleaning", ["nettoyage", "menage", "balayage", "ordures"]],
  ["legal_fees", ["avocat", "juridique", "notaire", "huissier", "tribunal"]],
];
export const EXPENSE_CATEGORY_FR = { insurance: "Assurance", property_tax: "Taxe foncière", hoa: "Charges de copropriété", maintenance_general: "Entretien général", management_fee: "Frais de gestion", security: "Sécurité", cleaning: "Nettoyage", legal_fees: "Honoraires juridiques", other: "Autre" };

export function expenseCategory(q) {
  const t = ` ${norm(q)} `;
  const hit = EXPENSE_CATS.find(([, ks]) => ks.some((k) => t.includes(` ${norm(k)}`)));
  return hit ? hit[0] : "other";
}
export function expenseMethod(q) {
  const t = ` ${norm(q)} `;
  if (/\b(banque|bancaire|virement)\b/.test(t)) return "bank";
  if (/\b(mpesa|m pesa|airtel|orange|mobile|momo)\b/.test(t)) return "mobile_money";
  if (/\bcheque\b/.test(t)) return "cheque";
  return "cash";
}
/** Date de la dépense : « hier », « le 12/12(/2026) », sinon aujourd'hui. */
export function expenseDate(q, now = new Date()) {
  if (/\bhier\b/.test(norm(q))) return ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const m = /(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/.exec(String(q || ""));
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31) {
    const yy = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : now.getFullYear();
    const d = new Date(yy, Number(m[2]) - 1, Number(m[1]));
    if (!Number.isNaN(d.getTime())) return ymd(d);
  }
  return ymd(now);
}
/** Libellé : après « : », sinon le texte restant sans verbe, montant, devise ni nom du bien. */
export function expenseDescription(q, propertyName) {
  const raw = String(q || "");
  let d;
  if (raw.includes(":")) d = raw.slice(raw.indexOf(":") + 1).trim();
  else {
    d = raw.replace(/^.*?\bd[ée]penses?\b/i, " ").replace(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/g, " ").replace(/\b\d[\d .,]*\s*(\$|usd|dollars?|fc|cdf|francs?)?(?=\s|$)/gi, " ");
    if (propertyName) d = d.replace(new RegExp(propertyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), " ");
    d = d.replace(/\b(hier|en esp[èe]ces|par virement|en cash|en banque|par banque)\b/gi, " ").replace(/[\s,.;!?]+/g, " ").trim().replace(/^((de|du|des|d'|pour|la|le|les|sur|un|une|à|a|au)\s+)+/i, "").trim();
  }
  d = d.replace(/[\s.!?]+$/, "");
  return d ? (d.charAt(0).toUpperCase() + d.slice(1)).slice(0, 250) : null;
}

export const HELP = [
  "Je lis tes données Domus en direct (lecture seule) et je comprends les fautes de frappe et la dictée vocale. Exemples :",
  "",
  "Lectures",
  "• « quels loyers sont en retard ? », « les plus gros retards », « alertes »,",
  "• « combien doit Kabamba ? », « total des impayés » (par devise), « anciens locataires qui doivent »,",
  "• « paiements encaissés ce mois », « en novembre », « depuis le 01/12 », « compare avec le mois dernier »,",
  "• « échéances de cette semaine », « historique de Kabamba », « dépenses du mois »,",
  "• « baux qui expirent bientôt », « logements vacants », « maintenance ouverte », « résumé »,",
  "• filtres : un bien (« en retard à la Villa »), une devise (« en dollars »), une période.",
  "",
  "Suite de conversation : « et lui ? », « son contrat », « le 2e », « relance-le ».",
  "",
  "Actions (toujours après ta confirmation, une à la fois)",
  "• relance SMS (aperçu du message) : « envoie la relance à Kabamba »,",
  "• « relance tous les retards » : je te propose chaque SMS un par un,",
  "• paiement : « enregistre un paiement de 450 $ pour Kabamba en espèces »,",
  "• dépense : « enregistre une dépense de 120 $ pour la Villa : réparation du portail »,",
  "• ticket : « crée un ticket : fuite d’eau à A1 »,",
  "• reçu / quittance et paiements avec syndic : je t’ouvre l’écran concerné (« ouvre l’écran Loyers »).",
].join("\n");

/* ---------- Routage des questions ---------- */

// Mots-clés des lectures simples. Ordre = priorité.
export const INTENTS = [
  { id: "late", k: ["retard", "impaye", "arriere", "dette", "doivent", "pas paye", "non paye", "en defaut", "mauvais payeur", "qui doit", "n ont pas paye", "pas encore paye", "retardataire"] },
  { id: "expiring", k: ["expir", "renouvel", "fin de bail", "fin des baux", "se termin", "finissent", "echeance des baux", "bail se termine", "fin du bail", "arrive a terme", "contrats qui"] },
  { id: "vacant", k: ["vacant", "libre", "inoccup", "disponible", "vide", "a louer", "sans locataire", "pas loue"] },
  { id: "maintenance", k: ["maintenance", "panne", "reparation", "ticket", "travaux", "fuite", "probleme technique", "intervention"] },
  { id: "summary", k: ["resume", "bilan", "situation generale", "tableau de bord", "dashboard", "apercu", "vue d ensemble", "statistique", "etat des lieux general", "ou en est", "chiffres"] },
  { id: "help", k: ["aide", "que peux", "que sais", "tu fais quoi", "help", "comment ca marche", "sais tu faire", "tu peux faire", "quoi faire"] },
];

const RULES = [
  { id: "goto", test: (t) => /\b(ouvre|ouvrir|va|aller|affiche|emmene|amene|montre moi)\b/.test(t) && /\b(ecran|page|onglet|section|menu)\b/.test(t) },
  { id: "createExpense", test: (t) => /\b(enregistre|enregistrer|ajoute|ajouter|saisis|saisir|note|noter|cree|creer|declare|declarer|nouvelle|fais|faire|inscris|inscrire)\b/.test(t) && /\bdepenses?\b/.test(t) },
  { id: "createTicket", test: (t) => /\b(cree|creer|creez|ouvre|ouvrir|signale|signaler|declare|declarer|ajoute|ajouter|enregistre|enregistrer|nouveau|nouvelle)\b/.test(t) && /\b(ticket|panne|fuite|reparation|maintenance|travaux|casse|cassee|bouche|bouchee)\b/.test(t) },
  { id: "pay", test: (t) => (/\b(enregistre|enregistrer|encaisse|encaisser|saisis|saisir|ajoute|ajouter|note|noter|inscris|inscrire)\b/.test(t) && /\b(paiement|versement|loyer|reglement)\b/.test(t)) || (/\ba (paye|verse|regle)\b/.test(t) && /\d/.test(t)) },
  { id: "bulk", test: (t) => /\b(relance|relancer|relancez|rappelle|rappeler|envoie|envoyer)\b/.test(t) && /\b(tous|toutes|tout le monde|chacun|l ensemble)\b/.test(t) },
  { id: "receipt", test: (t) => /\b(recu|recus|quittance|quittances)\b/.test(t) && !/\b(paiements?|versements?|encaiss\w*|combien|total)\b/.test(t) },
  { id: "send", test: (t) => /\b(envoi|envoie|envoies|envoyer|envoyez|relance|relancer|relancez|rappel|rappeler|rappelle|redige|rediger|courrier|lettre|facture|factures)\b/.test(t) },
  { id: "follow", test: (t) => /^ (et )?(lui|elle|celui ci|celle ci)\b/.test(t) || /\b(son|sa|ses) (contrat|bail|fiche|dossier|situation|solde|historique|paiements?|loyer|dette)\b/.test(t) || /^ (et )?(le|la) (premier|premiere|dernier|derniere|second|seconde|deuxieme|troisieme|\d+(e|eme|er|ere))\b/.test(t) },
  { id: "owed", test: (t) => (/\b(combien|montant|total|somme|solde|reste|quel)\b/.test(t) && /\b(doit|doivent|dus?|due?s?|impaye|impayes|retard|arrieres?|dette|dettes|devoir|redevable)\b/.test(t)) || /\b(montant des impayes|total des impayes|total impaye)\b/.test(t) },
  { id: "former", test: (t) => /\b(anciens?|ancienne|ex|sortis?|partis?)\b/.test(t) && /\b(locataires?|debiteurs?|dettes?|doivent|doit)\b/.test(t) || /\bdebiteurs?\b/.test(t) },
  { id: "compare", test: (t) => /\b(compar\w*|par rapport|evolution|versus|vs|progress\w*|baisse|hausse|mieux)\b/.test(t) && /\b(mois|encaiss\w*|paiements?|recettes?|rentrees?|loyers?)\b/.test(t) },
  { id: "upcoming", test: (t) => /\b(a venir|prochains?|prochaines?|attendus?|attendues?|prevus?|prevues?|cette semaine|semaine prochaine|bientot|a encaisser)\b/.test(t) && /\b(echeances?|loyers?|paiements?|encaisser|rentrees?|versements?)\b/.test(t) && !/\bbaux?\b/.test(t) },
  { id: "top", test: (t) => /\b(plus gros|plus gros retards?|pires?|plus longs?|top|classement|plus en retard|mauvais payeurs?|plus grands?)\b/.test(t) && /\b(retards?|payeurs?|locataires?|impayes?|dettes?)\b/.test(t) },
  { id: "alerts", test: (t) => /\b(alertes?|a surveiller|attention|prioritaires?|priorites?|urgences?|a traiter|a faire|problemes?|anomalies?|quoi de neuf|points? d attention)\b/.test(t) },
  { id: "history", test: (t) => /\b(historique|derniers? (paiements?|versements?)|a deja paye|a paye quand|releve)\b/.test(t) },
  { id: "collected", test: (t) => /\b(encaiss\w*|rentrees?|recettes?|paiements?|versements?|perçus?|percus?|reglements?|recus|combien (on a|j ai|nous avons) (recu|touche|encaisse))\b/.test(t) },
  { id: "expenses", test: (t) => /\bdepenses?\b/.test(t) || /\b(charges|frais) (du mois|de ce mois)\b/.test(t) },
];

export function detectIntent(q, names = null) {
  const t = ` ${fixTypos(norm(q), names)} `;
  const rule = RULES.find((r) => r.test(t));
  if (rule) return rule.id;
  const hit = INTENTS.find((i) => i.k.some((k) => t.includes(k)));
  return hit ? hit.id : null;
}

const NAV_TARGETS = [
  ["loyers", /loyers?|paiements?/, "Loyers & paiements"],
  ["locataires", /locataires?/, "Locataires"],
  ["baux", /baux|bail|contrats?/, "Baux"],
  ["maintenance", /maintenance|tickets?/, "Maintenance"],
  ["depenses", /depenses?/, "Dépenses"],
  ["biens", /biens?|proprietes?|logements?|immeubles?/, "Propriétés"],
  ["paiement", /quittance|recu/, "Paiement & quittance"],
  ["dashboard", /tableau|accueil|dashboard/, "Tableau de bord"],
  ["reglages", /reglages?|parametres?/, "Réglages"],
];

/** Fabrique la fonction de réponse ; `api` = l'objet api.js (injecté pour les tests). */
export function createDomusResponder(api, { now = () => new Date(), ttlMs = 60_000 } = {}) {
  const cache = new Map();
  const load = async (key, fn) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    const data = await fn();
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  const leases = () => load("leases", () => api.leases());
  // Mémoire de conversation : dernier locataire cité + dernière liste affichée.
  const mem = { lease: null, list: [] };
  const remember = (lease, list) => { if (lease) mem.lease = lease; if (list) mem.list = list; };
  const listOf = (x) => (Array.isArray(x) ? x : Array.isArray(x?.data) ? x.data : []);

  const cancel = { label: "Annuler", ghost: true, run: () => "Annulé : rien n’a été fait." };

  /** « le 2e », « lui », « relance-le » → bail mémorisé ; sinon null. */
  function memLease(q) {
    const t = norm(q);
    const idx = ordinalIndex(t);
    if (idx != null && mem.list.length) {
      const l = mem.list[idx < 0 ? mem.list.length + idx : idx];
      if (l) return l;
    }
    return mem.lease && PRONOUN.test(t) ? mem.lease : null;
  }
  function pickLease(ls, q, verb) {
    const r = resolveLease(ls, q, { verb });
    if (r.lease || r.text) return r;
    const m = memLease(q);
    return m ? { lease: m } : r;
  }
  const filtersOf = (q, ls) => ({
    period: parsePeriod(q, now()),
    cur: mentionedCurrency(q),
    prop: propertyIn(q, (ls || []).map((l) => l.propertyName)),
  });
  const suffix = (f) => [f.prop ? `bien : ${f.prop}` : null, f.cur ? `devise : ${f.cur}` : null].filter(Boolean).join(", ");
  const withSuffix = (text, f) => (suffix(f) ? `${text}\n\n(Filtre — ${suffix(f)})` : text);

  /** Une proposition de relance (aperçu serveur) ; `rest` = suite d'un lot : confirmations unitaires. */
  async function proposeReminder(l, rest = [], opts = {}) {
    const preview = await api.remindLease(l.id, { tenant: true }, { preview: true });
    const messages = preview?.messages || [];
    if (!messages.length) {
      const note = `Aucun SMS ne peut partir pour ${tenantLabel(l)} : aucun numéro de téléphone utilisable.`;
      if (!rest.length) return opts.prefix ? `${opts.prefix}\n\n${note}` : note;
      return proposeReminder(rest[0], rest.slice(1), { prefix: [opts.prefix, note].filter(Boolean).join("\n") });
    }
    remember(l);
    const lines = messages.slice(0, 3).map((m) => `À : ${m.label || "Destinataire"} ${m.phone || ""}\n« ${m.text} »`);
    const segs = messages.reduce((s, m) => s + (Number(m.segments) || 0), 0);
    const step = opts.total ? `Relance ${opts.total - rest.length} sur ${opts.total} — ` : "";
    const text = [
      opts.prefix || "",
      `${step}Relance pour ${tenantLabel(l)} (${unitLabel(l)}) :`,
      l.isOverdue ? "" : "Attention : ce locataire n’est pas en retard.",
      ...lines,
      `${plural(messages.length, "SMS", "SMS")} · ${plural(segs, "segment facturé", "segments facturés")}.`,
      preview?.smsDisabled ? "L’envoi de SMS est désactivé dans les réglages : il sera noté « ignoré »." : "",
      "Je l’envoie ?",
    ].filter(Boolean).join("\n\n");
    const next = async (prefix) => (rest.length ? proposeReminder(rest[0], rest.slice(1), { total: opts.total, prefix }) : prefix);
    return {
      text,
      actions: [{
        label: "Envoyer le SMS",
        run: async () => {
          const res = await api.remindLease(l.id, { tenant: true }, { previewHash: preview.hash });
          cache.clear();
          const msg = res?.enabled === false ? "Envoi des rappels désactivé sur cet environnement : rien n’est parti."
            : res?.smsStatus === "no_phone" ? `Aucun SMS : ${tenantLabel(l)} n’a pas de numéro de téléphone.`
            : res?.smsStatus === "failed" ? `SMS non envoyé à ${tenantLabel(l)} : ${res.smsError || "échec de l’envoi"}.`
            : `Relance envoyée à ${tenantLabel(l)}. ✅`;
          return next(msg);
        },
      },
      ...(rest.length ? [
        { label: "Passer au suivant", ghost: true, run: () => next(`${tenantLabel(l)} : passé, rien envoyé.`) },
        { label: "Arrêter", ghost: true, run: () => "Lot arrêté : plus aucune relance ne sera proposée." },
      ] : [cancel])],
    };
  }

  async function sendFlow(q) {
    const ls = await leases();
    const r = pickLease(ls, q, "relance");
    if (!r.lease) {
      if (r.text) return r.text;
      const late = lateLeases(ls);
      return late.length
        ? `À qui dois-je envoyer la relance ? Écris par exemple « envoie la relance à ${tenantLabel(late[0])} » ou « relance tous les retards ». Locataires en retard :\n\n${late.slice(0, 10).map((l) => `• ${tenantLabel(l)}`).join("\n")}`
        : "Aucun loyer en retard. Si tu veux quand même relancer quelqu’un, écris « envoie la relance à » suivi de son nom.";
    }
    return proposeReminder(r.lease);
  }

  async function bulkFlow(q) {
    const ls = await leases();
    const f = filtersOf(q, ls);
    const queue = filterBy(lateLeases(ls), f);
    if (!queue.length) return withSuffix("Aucun loyer en retard : rien à relancer.", f);
    remember(null, queue);
    return proposeReminder(queue[0], queue.slice(1), {
      total: queue.length,
      prefix: `${plural(queue.length, "relance à confirmer", "relances à confirmer")} une par une (aucun envoi groupé). Voici la première.`,
    });
  }

  async function payFlow(q) {
    const example = "Exemple : « enregistre un paiement de 450 $ pour Kabamba en espèces ».";
    const amount = parseAmount(q);
    if (!amount) return `Quel montant ? ${example}`;
    const ls = await leases();
    const r = pickLease(ls, q, "paiement");
    if (!r.lease) return r.text || `Pour quel locataire ? ${example}`;
    const l = r.lease;
    const toLoyers = (text) => nav(text, "Ouvrir l’écran Loyers", "loyers");
    if (l.contractSigned === false) return toLoyers(`Le contrat de ${tenantLabel(l)} n’est pas signé : rien n’est dû. Fais la saisie depuis l’écran Loyers si besoin.`);
    const said = mentionedCurrency(q);
    const leaseCur = currencyCode(l.currencySymbol);
    if (said && leaseCur && said !== leaseCur) {
      return toLoyers(`Le bail de ${tenantLabel(l)} est en ${l.currencySymbol}. Je ne convertis pas les devises : saisis ce paiement depuis l’écran Loyers.`);
    }
    const syn = await api.leaseFeeDues(l.id).catch(() => null);
    if (syn?.hasSyndic) return toLoyers(`Le bail de ${tenantLabel(l)} a des charges de syndic : la répartition loyer/syndic se fait dans l’écran Loyers.`);
    const methods = activeMethods(await load("methods", () => api.paymentMethods()));
    const method = matchMethod(q, methods);
    if (!method) {
      return `Quel moyen de paiement ? ${methods.length ? `Possibles : ${methods.map((m) => m.label).join(", ")}.` : ""} ${example}`.trim();
    }
    remember(l);
    const sym = l.currencySymbol || "$";
    const day = todayIso(now());
    const text = [
      "Je vais enregistrer ce paiement :",
      `• Locataire : ${tenantLabel(l)} — ${unitLabel(l)}`,
      `• Montant : ${moneyExact(amount, sym)}`,
      `• Moyen : ${method.label}`,
      `• Date : ${fmtDay(day)}`,
      "",
      "Il sera imputé sur les échéances les plus anciennes. Selon tes réglages, un SMS de reçu peut partir au locataire.",
      "Je confirme ?",
    ].join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer le paiement",
        run: async () => {
          const created = await api.createPayment({
            leaseId: l.id,
            paymentDate: day,
            amount,
            method: method.label,
            reference: null,
            receivedBy: null,
            ...(l.currencyId ? { currencyId: Number(l.currencyId) } : {}),
          });
          cache.clear();
          const w = created?.allocationWarning;
          return `Paiement de ${moneyExact(amount, sym)} enregistré pour ${tenantLabel(l)}. ✅${w ? `\n\nÀ noter : ${typeof w === "string" ? w : w.message || ""}` : ""}`;
        },
      }, cancel],
    };
  }

  async function ticketFlow(q) {
    const example = "Exemple : « crée un ticket : fuite d’eau à A1 ».";
    const title = ticketTitle(q);
    if (!title) return `Quel est le problème ? ${example}`;
    const units = await load("units", () => api.units());
    const hits = matchUnit(units, q);
    if (!hits.length) return `Pour quel logement ? Cite son nom dans la phrase. ${example}`;
    if (hits.length > 1) return `Plusieurs logements portent ce nom. Précise le bien :\n\n${hits.slice(0, 6).map((u) => `• ${unitLabel(u)}`).join("\n")}`;
    const u = hits[0];
    const priority = /\burgent|urgence\b/.test(norm(q)) ? "high" : "medium";
    const text = [
      "Je vais créer ce ticket de maintenance :",
      `• Problème : ${title}`,
      `• Logement : ${unitLabel(u)}`,
      `• Priorité : ${PRIORITY_FR[priority]}`,
      "",
      "Je confirme ?",
    ].join("\n");
    return {
      text,
      actions: [{
        label: "Créer le ticket",
        run: async () => {
          await api.createMaintenance({
            title,
            propertyId: Number(u.propertyId),
            unitId: Number(u.id),
            priority,
            status: "open",
            scheduledDate: null,
            estimatedCost: null,
            currencyId: null,
            assigneeId: null,
            description: String(q || "").trim(),
            defaultWorkCategory: null,
          });
          cache.clear();
          return `Ticket « ${title} » créé pour ${unitLabel(u)}. ✅`;
        },
      }, cancel],
    };
  }

  /** Devises (liste + défaut des réglages) comme l'écran Dépenses. */
  async function currencyModule() {
    const [cur, setting] = await Promise.all([load("currencies", () => api.currencies()), load("setting", () => api.setting()).catch(() => null)]);
    return normalizeCurrencyModule(cur, setting);
  }
  const symbolOfCurrency = (c) => cleanCurrencySymbol(c) || decodeCurrencyText(c?.currencyCode || "");

  async function expenseFlow(q) {
    const example = "Exemple : « enregistre une dépense de 120 $ pour la Villa : réparation du portail ».";
    const clean = String(q || "").replace(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/g, " ");
    const amount = parseAmount(clean);
    if (!amount) return `Quel montant ? ${example}`;
    const props = listOf(await load("properties", () => api.properties()));
    const t = norm(q);
    const hits = props.filter((p) => p.isActive !== 0 && p.isActive !== false && nameIn(t, p.name));
    if (!hits.length) return `Pour quel bien ? Cite son nom. ${props.length ? `Biens : ${props.slice(0, 8).map((p) => p.name).join(", ")}.` : ""} ${example}`.trim();
    const longest = Math.max(...hits.map((p) => String(p.name).length));
    const top = hits.filter((p) => String(p.name).length === longest);
    if (top.length > 1) return `Plusieurs biens correspondent. Précise :\n\n${top.slice(0, 6).map((p) => `• ${p.name}`).join("\n")}`;
    const prop = top[0];
    const description = expenseDescription(q, prop.name);
    if (!description || description.length < 3) return `Quel est le motif de la dépense ? ${example}`;
    const cm = await currencyModule();
    const said = mentionedCurrency(q);
    const cur = said
      ? cm.activeCurrencies.find((c) => norm(c.currencyCode) === norm(said) || (said === "USD" && /\$/.test(symbolOfCurrency(c))))
      : cm.currencyById.get(Number(cm.defaultCurrencyId));
    if (!cur) return `Je ne trouve pas la devise demandée dans tes réglages. Saisis cette dépense depuis l’écran Dépenses.`;
    const curId = Number(cur.id ?? cur.currencyId);
    const sym = symbolOfCurrency(cur) || cm.defaultCurrencySymbol;
    const category = expenseCategory(q);
    const paymentMethod = expenseMethod(q);
    const expenseDt = expenseDate(q, now());
    const METHOD_FR = { cash: "Cash", bank: "Banque", mobile_money: "Mobile money", cheque: "Chèque" };
    const text = [
      "Je vais enregistrer cette dépense de bien :",
      `• Bien : ${prop.name}`,
      `• Catégorie : ${EXPENSE_CATEGORY_FR[category]}`,
      `• Motif : ${description}`,
      `• Montant : ${moneyExact(amount, sym)}`,
      `• Règlement : ${METHOD_FR[paymentMethod]}, payé`,
      `• Date : ${fmtDay(expenseDt)}`,
      "",
      "Elle suit le circuit habituel : selon tes réglages, elle peut attendre une approbation avant d’être comptabilisée.",
      "Je confirme ?",
    ].join("\n");
    return {
      text,
      actions: [{
        label: "Enregistrer la dépense",
        run: async () => {
          // Même payload que l'écran Dépenses (saveExpense).
          const payload = {
            propertyId: Number(prop.id),
            unitId: null,
            leaseId: null,
            category,
            description,
            amount,
            currencyId: Number.isFinite(curId) ? curId : null,
            expenseDate: expenseDt,
            paymentMethod,
            paymentStatus: "paid",
            paymentPlan: "single",
          };
          await api.createPropertyExpense(payload);
          cache.clear();
          return `Dépense de ${moneyExact(amount, sym)} enregistrée pour ${prop.name}. ✅ Elle suit le circuit d’approbation habituel.`;
        },
      }, cancel],
    };
  }

  async function owedFlow(q) {
    const ls = await leases();
    const f = filtersOf(q, ls);
    const named = findTenantLeases(ls, q);
    const r = named.length || memLease(q) ? pickLease(ls, q, "owed") : { text: null };
    if (r.text) return r.text;
    if (!r.lease && named.length && !named.some(isActiveLease)) return formerFlow(q);
    if (r.lease) {
      const st = await api.leaseDues(r.lease.id);
      remember(r.lease);
      return nav(answerOwed(r.lease, st, now()), "Ouvrir l’écran Loyers", "loyers");
    }
    const late = filterBy(lateLeases(ls), f);
    const batch = late.slice(0, 40);
    const res = await Promise.allSettled(batch.map((l) => api.leaseDues(l.id)));
    const rows = batch.map((l, i) => (res[i].status === "fulfilled" ? { lease: l, due: Number(res[i].value?.totalDue) || 0 } : null)).filter(Boolean);
    const skipped = batch.length - rows.length + Math.max(0, late.length - batch.length);
    remember(null, rows.filter((x) => x.due > 0).sort((a, b) => b.due - a.due).map((x) => x.lease));
    return nav(withSuffix(answerOwedTotals(rows, skipped), f), "Ouvrir l’écran Loyers", "loyers");
  }

  async function formerFlow(q) {
    const ls = await leases().catch(() => []);
    const named = findTenantLeases(ls, q);
    const params = named.length ? { search: tenantLabel(named[0]) } : {};
    const res = await api.formerDebtors(params);
    return nav(answerFormerDebtors(res), "Ouvrir l’écran Loyers", "loyers");
  }

  async function collectedFlow(q, intent) {
    const ls = await leases();
    const f = filtersOf(q, ls);
    const named = findTenantLeases(ls, q);
    const payments = await load("payments", () => api.payments());
    if (intent === "history" || named.length || (memLease(q) && /\b(il|elle|lui)\b/.test(norm(q)))) {
      const r = named.length ? { lease: named[0] } : memLease(q) ? { lease: memLease(q) } : null;
      if (r) { remember(r.lease); return nav(answerHistory(r.lease, listOf(payments)), "Ouvrir l’écran Loyers", "loyers"); }
      return "De quel locataire veux-tu l’historique ? Cite son nom.";
    }
    const p = f.period || { ...monthPeriod(now().getFullYear(), now().getMonth()), label: "ce mois" };
    return nav(withSuffix(answerCollected(listOf(payments), p, { f }), f), "Ouvrir l’écran Loyers", "loyers");
  }

  async function compareFlow(q) {
    const ls = await leases();
    const f = filtersOf(q, ls);
    const n = now();
    const base = f.period?.month ? f.period : { ...monthPeriod(n.getFullYear(), n.getMonth()), label: "ce mois" };
    const prev = { ...monthPeriod(base.year, base.m - 1), label: "le mois précédent" };
    const payments = listOf(await load("payments", () => api.payments()));
    return nav(withSuffix(answerCompare(payments, base, prev, f), f), "Ouvrir l’écran Loyers", "loyers");
  }

  async function expensesFlow(q) {
    const t = norm(q);
    const props = listOf(await load("properties", () => api.properties()));
    const prop = props.find((p) => nameIn(t, p.name)) || null;
    const n = now();
    const p = parsePeriod(q, n) || { ...monthPeriod(n.getFullYear(), n.getMonth()), label: "ce mois" };
    const rows = listOf(await api.propertyExpenses({ propertyId: prop ? prop.id : undefined, dateFrom: p.from, dateTo: p.to }));
    if (!rows.length) return nav(`Aucune dépense ${p.label}${prop ? ` pour ${prop.name}` : ""}.`, "Ouvrir l’écran Dépenses", "depenses");
    const cm = await currencyModule();
    const sym = (e) => (e.currencyId != null && cm.currencyById.get(Number(e.currencyId)) ? symbolOfCurrency(cm.currencyById.get(Number(e.currencyId))) : "") || cleanCurrencySymbol(e) || cm.defaultCurrencySymbol;
    const cur = mentionedCurrency(q);
    const kept = rows.filter((e) => !cur || currencyCode(sym(e)) === cur);
    const sums = sumByCurrency(kept.map((e) => ({ symbol: sym(e), amount: e.amount })));
    const byCat = new Map();
    kept.forEach((e) => byCat.set(e.category, (byCat.get(e.category) || 0) + 1));
    const topCat = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    return nav([
      `Dépenses ${p.label}${prop ? ` — ${prop.name}` : ""} (${plural(kept.length, "dépense", "dépenses")}) :`,
      "",
      ...sums.map((c) => `• ${moneyExact(c.total, c.symbol)} (${plural(c.count, "dépense", "dépenses")})`),
      topCat ? `\nCatégorie la plus fréquente : ${EXPENSE_CATEGORY_FR[topCat[0]] || topCat[0]} (${topCat[1]}).` : "",
    ].filter((x) => x !== "").join("\n"), "Ouvrir l’écran Dépenses", "depenses");
  }

  async function alertsFlow() {
    const [ls, units, maint] = await Promise.all([leases(), load("units", () => api.units()).catch(() => []), load("maintenance", () => api.maintenance()).catch(() => [])]);
    const lines = [];
    const late = lateLeases(ls);
    if (late.length) lines.push(`• ${plural(late.length, "bail a", "baux ont")} un loyer en retard (le plus ancien : ${tenantLabel(late[0])}, ${plural(Number(late[0].overdueDays) || 0, "jour", "jours")}).`);
    const unsigned = ls.filter((l) => isActiveLease(l) && l.contractSigned === false);
    if (unsigned.length) lines.push(`• ${plural(unsigned.length, "contrat actif n’est pas signé", "contrats actifs ne sont pas signés")}.`);
    const exp = expiringLeases(ls, now(), 30);
    if (exp.length) lines.push(`• ${plural(exp.length, "bail se termine", "baux se terminent")} dans les 30 jours.`);
    const urgent = openMaintenance(maint).filter((m) => ["urgent", "high"].includes(String(m.priority || "").toLowerCase()));
    if (urgent.length) lines.push(`• ${plural(urgent.length, "ticket de maintenance urgent ou prioritaire est ouvert", "tickets de maintenance urgents ou prioritaires sont ouverts")}.`);
    const vac = vacantUnits(units);
    if (vac.length) lines.push(`• ${plural(vac.length, "logement vacant", "logements vacants")}.`);
    remember(null, late);
    if (!lines.length) return "Aucune alerte : tout est en ordre. 👍";
    return nav(`À surveiller :\n\n${lines.join("\n")}`, "Ouvrir l’écran Loyers", "loyers");
  }

  async function followFlow(q) {
    const l = memLease(q) || mem.lease;
    if (!l) return "De qui parles-tu ? Cite d’abord un nom, par exemple « situation de Kabamba ».";
    remember(l);
    const t = norm(q);
    if (/\b(contrat|bail)\b/.test(t)) return nav(answerTenant([l]), "Ouvrir l’écran Baux", "baux");
    if (/\b(solde|doit|dette|combien|montant)\b/.test(t)) return nav(answerOwed(l, await api.leaseDues(l.id), now()), "Ouvrir l’écran Loyers", "loyers");
    if (/\b(historique|paiements?|verse)\b/.test(t)) return nav(answerHistory(l, listOf(await load("payments", () => api.payments()))), "Ouvrir l’écran Loyers", "loyers");
    return nav(answerTenant([l]), "Ouvrir l’écran Loyers", "loyers");
  }

  async function respond(q) {
    const ls0 = await leases().catch(() => []);
    const names = new Set((ls0 || []).flatMap((l) => norm(tenantLabel(l)).split(" ")));
    const intent = detectIntent(q, names);
    switch (intent) {
      case "send": return sendFlow(q);
      case "bulk": return bulkFlow(q);
      case "pay": return payFlow(q);
      case "createTicket": return ticketFlow(q);
      case "createExpense": return expenseFlow(q);
      case "receipt": return nav("Je ne peux pas envoyer de reçu moi-même. L’écran « Paiement & quittance » le fait (reçu ou carnet de quittances) : je t’y emmène.", "Ouvrir Paiement & quittance", "paiement");
      case "goto": {
        const t = norm(q);
        const tgt = NAV_TARGETS.find(([, re]) => re.test(t));
        return tgt ? nav(`D’accord, j’ouvre « ${tgt[2]} ».`, `Ouvrir ${tgt[2]}`, tgt[0]) : "Quel écran ? Par exemple : Loyers, Locataires, Baux, Maintenance, Dépenses, Propriétés.";
      }
      case "follow": return followFlow(q);
      case "owed": return owedFlow(q);
      case "former": return formerFlow(q);
      case "compare": return compareFlow(q);
      case "collected": case "history": return collectedFlow(q, intent);
      case "expenses": return expensesFlow(q);
      case "alerts": return alertsFlow();
      case "upcoming": {
        const ls = await leases();
        const f = filtersOf(q, ls);
        const n = now();
        const p = f.period || { from: ymd(n), to: ymd(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 7)), label: "dans les 7 prochains jours" };
        const r = answerUpcoming(filterBy(ls, f), p);
        remember(null, r.list);
        return nav(withSuffix(r.text, f), "Ouvrir l’écran Loyers", "loyers");
      }
      case "top": {
        const ls = await leases();
        const f = filtersOf(q, ls);
        const r = answerTop(filterBy(ls, f));
        remember(null, r.list);
        return nav(withSuffix(r.text, f), "Ouvrir l’écran Loyers", "loyers");
      }
      case "late": {
        const ls = await leases();
        const f = filtersOf(q, ls);
        const list = filterBy(lateLeases(ls), f);
        remember(null, list);
        return nav(withSuffix(answerLate(list), f), "Ouvrir l’écran Loyers", "loyers");
      }
      case "expiring": {
        const ls = await leases();
        const f = filtersOf(q, ls);
        const list = filterBy(ls, f);
        if (f.period) {
          const hits = expiringLeases(list, now(), 100000).filter(({ end }) => inPeriod(ymd(end), f.period));
          remember(null, hits.map((x) => x.l));
          const txt = hits.length
            ? `${plural(hits.length, "bail se termine", "baux se terminent")} ${f.period.label} :\n\n${hits.slice(0, 15).map(({ l, end }) => `• ${tenantLabel(l)} — ${unitLabel(l)} : fin le ${fmtDay(end)}`).join("\n")}`
            : `Aucun bail actif ne se termine ${f.period.label}.`;
          return nav(withSuffix(txt, f), "Ouvrir l’écran Baux", "baux");
        }
        remember(null, expiringLeases(list, now()).map((x) => x.l));
        return nav(withSuffix(answerExpiring(list, now()), f), "Ouvrir l’écran Baux", "baux");
      }
      case "vacant": {
        const f = filtersOf(q, ls0);
        const units = await load("units", () => api.units());
        return nav(withSuffix(answerVacant(f.prop ? units.filter((u) => u.propertyName === f.prop) : units), f), "Ouvrir l’écran Propriétés", "biens");
      }
      case "maintenance": {
        const f = filtersOf(q, ls0);
        const items = await load("maintenance", () => api.maintenance());
        return nav(withSuffix(answerMaintenance(f.prop ? items.filter((m) => m.propertyName === f.prop) : items), f), "Ouvrir l’écran Maintenance", "maintenance");
      }
      case "summary": {
        const [dash, ls] = await Promise.all([load("dashboard", () => api.dashboard()), leases()]);
        return answerSummary(dash, ls);
      }
      case "help": return HELP;
      default: {
        const named = findTenantLeases(await leases(), q);
        const m = named.length ? named : (memLease(q) ? [memLease(q)] : []);
        const tenant = answerTenant(m);
        if (tenant) { remember(m[0], m); return tenant; }
        return `Je n’ai pas compris la question. ${HELP}`;
      }
    }
  }

  /** Recommandations calculées sur les vraies données (onglet « Recommandations »). */
  async function recommendations() {
    const [ls, units, maint] = await Promise.all([
      leases(),
      load("units", () => api.units()).catch(() => []),
      load("maintenance", () => api.maintenance()).catch(() => []),
    ]);
    const out = [];
    const late = lateLeases(ls).length;
    if (late) out.push({ icon: "🏠", tag: "Loyers", title: "Quels loyers sont en retard ?", text: `${plural(late, "bail a", "baux ont")} un loyer en retard. Je peux te donner la liste, les montants dus et préparer les relances.` });
    const exp = expiringLeases(ls, now()).length;
    if (exp) out.push({ icon: "📑", tag: "Baux", title: "Quels baux expirent bientôt ?", text: `${plural(exp, "bail se termine", "baux se terminent")} dans les 60 jours. Propose le renouvellement tôt.` });
    const vac = vacantUnits(units).length;
    if (vac) out.push({ icon: "🔑", tag: "Logements", title: "Quels logements sont vacants ?", text: `${plural(vac, "logement est vacant", "logements sont vacants")} et ne rapportent rien.` });
    const mt = openMaintenance(maint).length;
    if (mt) out.push({ icon: "🔧", tag: "Maintenance", title: "Quels tickets de maintenance sont ouverts ?", text: `${plural(mt, "ticket est ouvert", "tickets sont ouverts")}.` });
    return out;
  }

  return { respond, recommendations, clearCache: () => { cache.clear(); } };
}

