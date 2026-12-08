// Postes de travaux Domus : copie de backend2/src/property-management/maintenance-work-category.ts (liste fixe).
export const WORK_CATEGORIES = [
  ["climatisation", "Climatisation"],
  ["plomberie", "Plomberie"],
  ["electricite", "Électricité"],
  ["peinture_mastic", "Peinture et mastic"],
  ["gyproc_plafond", "Gyproc et plafond"],
  ["carrelage", "Carrelage"],
  ["maconnerie", "Maçonnerie"],
  ["menuiserie", "Menuiserie"],
  ["nettoyage", "Nettoyage"],
  ["divers", "Divers"],
];

export const UNCLASSIFIED_LABEL = "Non classé";

export const workCategoryLabel = (key) => WORK_CATEGORIES.find(([k]) => k === key)?.[1] || UNCLASSIFIED_LABEL;

// Options de select : "" = non classe / aucun.
export const workCategoryOptions = (emptyLabel) => [["", emptyLabel], ...WORK_CATEGORIES];

// "12.3" -> 1230 (centimes entiers, sans flottant).
export function amountToCents(v) {
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(String(v ?? "0").trim().replace(",", "."));
  if (!m) return 0;
  const c = Number(m[2] || "0") * 100 + Number(((m[3] || "") + "00").slice(0, 2));
  return m[1] ? -c : c;
}

export const centsToAmount = (c) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;

// Filtre une reponse spend-by-category par texte et recalcule les totaux (centimes entiers).
export function filterSpendTree(currencies, query) {
  const q = String(query || "").trim().toLowerCase();
  const out = [];
  for (const cur of currencies || []) {
    const properties = [];
    let curCents = 0;
    for (const prop of cur.properties) {
      const categories = [];
      let propCents = 0;
      for (const cat of prop.categories) {
        const lines = q
          ? cat.lines.filter((l) => [l.description, l.ticketTitle, prop.propertyName, cat.label, l.sourceLabel].join(" ").toLowerCase().includes(q))
          : cat.lines;
        if (!lines.length) continue;
        const cents = lines.reduce((s, l) => s + amountToCents(l.amount), 0);
        propCents += cents;
        categories.push({ ...cat, lines, total: centsToAmount(cents) });
      }
      if (!categories.length) continue;
      curCents += propCents;
      properties.push({ ...prop, categories, total: centsToAmount(propCents) });
    }
    if (properties.length) out.push({ ...cur, properties, total: centsToAmount(curCents) });
  }
  return out;
}
