// Postes de travaux Domus : liste fixe (copiee cote domus-app : src/maintenanceWorkCategories.js).
export const MAINTENANCE_WORK_CATEGORIES = [
  { key: "climatisation", label: "Climatisation" },
  { key: "plomberie", label: "Plomberie" },
  { key: "electricite", label: "Électricité" },
  { key: "peinture_mastic", label: "Peinture et mastic" },
  { key: "gyproc_plafond", label: "Gyproc et plafond" },
  { key: "carrelage", label: "Carrelage" },
  { key: "maconnerie", label: "Maçonnerie" },
  { key: "menuiserie", label: "Menuiserie" },
  { key: "nettoyage", label: "Nettoyage" },
  { key: "divers", label: "Divers" },
] as const;

export const MAINTENANCE_WORK_CATEGORY_KEYS: string[] = MAINTENANCE_WORK_CATEGORIES.map((c) => c.key);
export const UNCLASSIFIED_KEY = "unclassified";
export const UNCLASSIFIED_LABEL = "Non classé";

export function workCategoryLabel(key: string | null | undefined): string {
  if (!key) return UNCLASSIFIED_LABEL;
  return MAINTENANCE_WORK_CATEGORIES.find((c) => c.key === key)?.label ?? UNCLASSIFIED_LABEL;
}

/** Cle valide ou null ; vide -> null ; inconnue -> undefined (a rejeter par l appelant). */
export function normalizeWorkCategory(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || String(v).trim() === "") return null;
  const k = String(v).trim();
  return MAINTENANCE_WORK_CATEGORY_KEYS.includes(k) ? k : undefined;
}

/** "12.3" / "12.34" / 12.34 -> centimes entiers, sans passer par un arrondi flottant. */
export function decimalToCents(v: unknown): number {
  const s = String(v ?? "0").trim();
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) return Math.round(Number(s) * 100) || 0;
  const frac = ((m[3] ?? "") + "00").slice(0, 2);
  const cents = Number(m[2] || "0") * 100 + Number(frac);
  return m[1] === "-" ? -cents : cents;
}

export function centsToDecimal(c: number): string {
  const sign = c < 0 ? "-" : "";
  const abs = Math.abs(c);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export interface SpendRow {
  paymentId: number;
  propertyId: number;
  propertyName: string;
  currencyId: number | null;
  currencyCode: string | null;
  currencySymbol?: string | null;
  workCategory: string | null;
  date: string | null;
  ticketId: number;
  ticketTitle: string;
  description: string;
  type: string;
  amount: string;
  sourceLabel: string;
}

export interface SpendLine {
  paymentId: number;
  date: string | null;
  ticketId: number;
  ticketTitle: string;
  description: string;
  type: string;
  amount: string;
  sourceLabel: string;
}

export interface SpendCategory { key: string; label: string; total: string; lines: SpendLine[] }
export interface SpendProperty { propertyId: number; propertyName: string; total: string; categories: SpendCategory[] }
export interface SpendCurrency { currencyId: number | null; currencyCode: string | null; currencySymbol: string | null; total: string; properties: SpendProperty[] }

/** Par devise : Bien -> Poste -> lignes. Totaux en centimes entiers (2 decimales exactes). */
export function aggregateSpendByCategory(rows: SpendRow[]): SpendCurrency[] {
  const order = [...MAINTENANCE_WORK_CATEGORY_KEYS, UNCLASSIFIED_KEY];
  const byCur = new Map<string, { cur: SpendCurrency; cents: number; props: Map<number, { p: SpendProperty; cents: number; cats: Map<string, { c: SpendCategory; cents: number }> }> }>();
  for (const r of rows) {
    const curKey = String(r.currencyId ?? "none");
    let cur = byCur.get(curKey);
    if (!cur) {
      cur = { cur: { currencyId: r.currencyId, currencyCode: r.currencyCode, currencySymbol: r.currencySymbol ?? null, total: "0.00", properties: [] }, cents: 0, props: new Map() };
      byCur.set(curKey, cur);
    }
    let prop = cur.props.get(r.propertyId);
    if (!prop) {
      prop = { p: { propertyId: r.propertyId, propertyName: r.propertyName, total: "0.00", categories: [] }, cents: 0, cats: new Map() };
      cur.props.set(r.propertyId, prop);
    }
    const key = r.workCategory && MAINTENANCE_WORK_CATEGORY_KEYS.includes(r.workCategory) ? r.workCategory : UNCLASSIFIED_KEY;
    let cat = prop.cats.get(key);
    if (!cat) {
      cat = { c: { key, label: workCategoryLabel(key === UNCLASSIFIED_KEY ? null : key), total: "0.00", lines: [] }, cents: 0 };
      prop.cats.set(key, cat);
    }
    const cents = decimalToCents(r.amount);
    cat.cents += cents;
    prop.cents += cents;
    cur.cents += cents;
    cat.c.lines.push({
      paymentId: r.paymentId, date: r.date, ticketId: r.ticketId, ticketTitle: r.ticketTitle,
      description: r.description, type: r.type, amount: centsToDecimal(cents), sourceLabel: r.sourceLabel,
    });
  }
  const out: SpendCurrency[] = [];
  for (const { cur, cents, props } of byCur.values()) {
    cur.total = centsToDecimal(cents);
    for (const { p, cents: pc, cats } of props.values()) {
      p.total = centsToDecimal(pc);
      for (const { c, cents: cc } of cats.values()) {
        c.total = centsToDecimal(cc);
        c.lines.sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")) || a.paymentId - b.paymentId);
        p.categories.push(c);
      }
      p.categories.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
      cur.properties.push(p);
    }
    cur.properties.sort((a, b) => a.propertyName.localeCompare(b.propertyName));
    out.push(cur);
  }
  out.sort((a, b) => String(a.currencyCode ?? "").localeCompare(String(b.currencyCode ?? "")));
  return out;
}
