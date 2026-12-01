// Notes d'un cout de maintenance : texte libre, lignes "- " (puce) et "- [ ] " / "- [x] " (case a cocher).
// Les anciennes notes texte restent du texte (aucune migration).
const CHECK_RE = /^- \[( |x|X)\] ?(.*)$/;
const BULLET_RE = /^- (.*)$/;

export function parseNotes(text) {
  if (text === undefined || text === null || text === "") return [];
  return String(text).split(/\r?\n/).map((line) => {
    const check = CHECK_RE.exec(line);
    if (check) return { kind: "check", checked: check[1] !== " ", text: check[2] };
    const bullet = BULLET_RE.exec(line);
    if (bullet) return { kind: "bullet", text: bullet[1] };
    return { kind: "text", text: line };
  });
}

export function serializeNotes(items) {
  return (items || []).map((item) => {
    if (item.kind === "check") return `- [${item.checked ? "x" : " "}] ${item.text}`;
    if (item.kind === "bullet") return `- ${item.text}`;
    return item.text;
  }).join("\n");
}

// "check" si au moins une case, sinon "list" si au moins une puce, sinon "text".
export function detectNotesMode(text) {
  const items = parseNotes(text);
  if (items.some((i) => i.kind === "check")) return "check";
  if (items.some((i) => i.kind === "bullet")) return "list";
  return "text";
}

// Convertit toutes les lignes vers le mode demande (text | list | check) en gardant les cases deja cochees.
export function convertNotes(text, mode) {
  const items = parseNotes(text).map((item) => {
    if (mode === "text") return { kind: "text", text: item.text };
    if (mode === "list") return { kind: "bullet", text: item.text };
    return { kind: "check", checked: item.kind === "check" ? item.checked : false, text: item.text };
  });
  return serializeNotes(items);
}

// Coche / decoche la ligne d'index donne (index dans parseNotes). Renvoie le nouveau texte.
export function toggleNoteLine(text, index) {
  const items = parseNotes(text);
  if (!items[index] || items[index].kind !== "check") return String(text ?? "");
  items[index] = { ...items[index], checked: !items[index].checked };
  return serializeNotes(items);
}

export function checkStats(text) {
  const checks = parseNotes(text).filter((i) => i.kind === "check");
  return { done: checks.filter((i) => i.checked).length, total: checks.length };
}

// Minuscules, sans accents, sans ponctuation, espaces compactes.
export function normalizeDescription(value) {
  return String(value || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function tokens(value) {
  return new Set(normalizeDescription(value).split(" ").filter((w) => w.length > 2));
}

// Doublon probable : meme montant prevu (centimes) + description proche (egale, incluse ou >= 60 % de mots communs).
export function findDuplicateCost(costs, { plannedAmount, description }) {
  const cents = Math.round(Number(plannedAmount || 0) * 100);
  const norm = normalizeDescription(description);
  if (!cents || !norm) return null;
  const mine = tokens(description);
  return (costs || []).find((cost) => {
    if (Math.round(Number(cost.plannedAmount || 0) * 100) !== cents) return false;
    const other = normalizeDescription(cost.description);
    if (!other) return false;
    if (other === norm || other.includes(norm) || norm.includes(other)) return true;
    const theirs = tokens(cost.description);
    if (!mine.size || !theirs.size) return false;
    let common = 0;
    mine.forEach((w) => { if (theirs.has(w)) common += 1; });
    return common / Math.min(mine.size, theirs.size) >= 0.6;
  }) || null;
}
