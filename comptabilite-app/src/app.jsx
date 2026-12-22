// build: 3.92.2 (cache-bust redeploiement dev compta — onglet Previsionnel)
import React from "react";
import { api } from "./api.js";
import { LoginScreen, useAuthToken, clearAuth, getUser } from "./auth.jsx";
import { AiAssistant } from "./aiAssistant.jsx";
import { cleanCurrencySymbol, defaultSymbol } from "./currency.js";
import { Forecast } from "./forecast.jsx";
import { fmtDate } from "./dates.js";
import { AccountLedgerModal, ProjectEntriesModal, SupplierDetailModal, PurchaseOrderModal, EntryDetailModal, ExchangeDetailModal, PurchaseInvoiceModal, PendingDetailModal, ExchangeClearingLine, readableParticulars, curLabel, fmtExactAmount, moneyExact } from "./detail.jsx";

/* ───────────────────────────────────────────────────────────────────────
   Icônes (SVG inline, style lucide) — aucune dépendance externe.
   ─────────────────────────────────────────────────────────────────────── */
const P = {
  dashboard: "M3 3h7v7H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 14h7v7H3z",
  bookText: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5zM8 7h6M8 11h8",
  penLine: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z",
  shapes: "M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1zM6 14a4 4 0 1 0 0 8 4 4 0 0 0 0-8M14 14h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z",
  scrollText: "M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4M19 17V5a2 2 0 0 0-2-2H8M15 8h-5M15 12h-5",
  listTree: "M10 5h11M10 12h11M10 19h11M4 4v16M4 9h3M4 15h3",
  contact: "M16 2v4M8 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 13a2 2 0 1 0 4 0 2 2 0 0 0-4 0M8 18a3 3 0 0 1 8 0",
  landmark: "M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M2 9l10-6 10 6zM2 11h20",
  warehouse: "M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35a2 2 0 0 1 1.3-1.87l8-3.2a2 2 0 0 1 1.4 0l8 3.2A2 2 0 0 1 22 8.35M6 18h12M6 14h12M6 10h12",
  pieChart: "M21.21 15.89A10 10 0 1 1 8 2.83M22 12A10 10 0 0 0 12 2v10z",
  piggyBank: "M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2zM2 9v1c0 1.1.9 2 2 2h1M16 11h.01",
  gauge: "M12 14l4-4M3.34 19a10 10 0 1 1 17.32 0",
  barChart: "M3 3v18h18M7 16v-5M12 16V8M17 16v-9",
  receipt: "M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1zM8 7h8M8 11h8M8 15h5",
  bookOpenCheck: "M12 21V7M16 12l2 2 4-4M22 6V4a1 1 0 0 0-1-1h-5a4 4 0 0 0-4 4 4 4 0 0 0-4-4H3a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h6a3 3 0 0 1 3 3 3 3 0 0 1 3-3h6a1 1 0 0 0 1-1v-1.3",
  coins: "M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12M18.09 10.37A6 6 0 1 1 10.34 18M7 6h1v4M16.71 13.88l.7.71-2.82 2.82",
  dollarSign: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  trendingUp: "M22 7l-8.5 8.5-5-5L2 17M16 7h6v6",
  trendingDown: "M22 17l-8.5-8.5-5 5L2 7M16 17h6v-6",
  shuffle: "M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5",
  gitCompare: "M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6M13 6h3a2 2 0 0 1 2 2v7M11 18H8a2 2 0 0 1-2-2V9",
  scale: "M12 3v18M16 21H8M3 7l3 9c-.5.5-1.5 1-3 1s-2.5-.5-3-1l3-9zM21 7l3 9c-.5.5-1.5 1-3 1s-2.5-.5-3-1l3-9zM7 7h10",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  check: "M20 6 9 17l-5-5",
  checkCircle: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3",
  circle: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  plus: "M12 5v14M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16v-4M12 8h.01",
  lightbulb: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.5.5 1 1.3 1 2.3h6c0-1 .5-1.8 1-2.3A7 7 0 0 0 12 2z",
  x: "M18 6 6 18M6 6l12 12",
  chevronRight: "M9 18l6-6-6-6",
  home: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10",
  menu: "M3 12h18M3 6h18M3 18h18",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  fileCheck: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 15l2 2 4-4",
  alertTriangle: "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01",
  bellRing: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0M4 2C2.8 3.7 2 5.7 2 8M22 8c0-2.3-.8-4.3-2-6",
  slidersH: "M21 4H14M10 4H3M21 12H12M8 12H3M21 20H16M12 20H3M14 2v4M8 10v4M16 18v4",
  wallet: "M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5M16 12h.01",
  arrowRight: "M5 12h14M12 5l7 7-7 7",
};
function Icon({ name, className = "ic", style }) {
  const d = P[name] || P.circle;
  return (
    <svg className={className} style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d.split("M").filter(Boolean).map((seg, i) => <path key={i} d={"M" + seg} />)}
    </svg>
  );
}

/* ── Navigation (sections comme le mockup) ─────────────────────────────── */
const NAV = [
  { id: "dashboard", label: "Tableau de bord", icon: "dashboard" },
  { section: "Saisie" },
  { id: "saisie", label: "Saisie rapide", icon: "wallet" },
  { id: "approbations", label: "Approbations", icon: "bellRing" },
  { id: "journaux", label: "Journaux", icon: "bookText" },
  { id: "ecritures", label: "Écritures", icon: "penLine" },
  { id: "types", label: "Types de transaction", icon: "shapes" },
  { section: "Grands livres" },
  { id: "grandlivre", label: "Grand livre", icon: "scrollText" },
  { id: "plan", label: "Plan comptable", icon: "listTree" },
  { id: "tiers", label: "Tiers (clients/fourn.)", icon: "contact" },
  { section: "Trésorerie & immo." },
  { id: "tresorerie", label: "Trésorerie", icon: "landmark" },
  { id: "change", label: "Change (devises)", icon: "landmark" },
  { id: "immo", label: "Immobilisations", icon: "warehouse" },
  { section: "Pilotage" },
  { id: "analytique", label: "Analytique (projets)", icon: "pieChart" },
  { id: "budget", label: "Budget", icon: "piggyBank" },
  { id: "capacite", label: "Plan de trésorerie", icon: "gauge" },
  { id: "forecast", label: "Prévisionnel", icon: "gauge" },
  { section: "Achats & stock" },
  { id: "fournisseurs", label: "Fournisseurs", icon: "contact" },
  { id: "achats", label: "Factures fournisseurs", icon: "receipt" },
  { id: "stock", label: "Stock & entrepôts", icon: "warehouse" },
  { section: "États" },
  { id: "etats", label: "États financiers", icon: "barChart" },
  { id: "tva", label: "TVA & taxes", icon: "receipt" },
  { section: "Système" },
  { id: "parametres", label: "Paramètres", icon: "gauge" },
];
const ITEMS = NAV.filter((n) => n.id);
const TITLES = Object.fromEntries(ITEMS.map((n) => [n.id, n.label]));
const MOB_PRIMARY = ["dashboard", "ecritures", "tresorerie", "etats"];
const MOB_LABEL = { dashboard: "Accueil", ecritures: "Saisie", tresorerie: "Trésor.", etats: "États" };

/* ── Helpers ───────────────────────────────────────────────────────────── */
// Devise résolue depuis la BD (GET /setting + /currency), mise à jour au runtime.
let CUR = "CDF";
const nf = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const m = (v) => `${nf.format(Number(v || 0))} ${CUR}`;
const mM = (v) => `${(Number(v || 0) / 1e6).toFixed(1).replace(".", ",")} M ${CUR}`;
// Principe SIFA : chaque montant garde SA devise, jamais de conversion ni de melange.
// La devise est portee par la ligne (currencyCode renvoye par l'API) ; CUR = repli.
const curOf = (row) => (row && (row.currencyCode || row.currencyId != null)) ? (row.currencyCode || "") : CUR;
const mc = (v, row) => `${nf.format(Number(v || 0))} ${curOf(row) || CUR}`.trim();
const signed = (v) => `${v >= 0 ? "+" : "−"}${nf.format(Math.abs(Number(v)))}`;
const initialsOf = (s) => (s || "U").split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "U";
const EMPTY_INCOME = { totalRevenue: 0, totalExpense: 0, profit: 0, revenue: [], expense: [], expenses: [] };
const EMPTY_BALANCE = { match: true, totalAsset: 0, totalLiability: 0, totalEquity: 0, assets: [], liabilities: [], equity: [] };
const EMPTY_TRIAL = { match: true, totalDebit: 0, totalCredit: 0, debits: [], credits: [] };
const EMPTY_DATA = {
  transactions: [],
  accounts: [],
  mainAccounts: [],
  currencies: [],
  trialBalance: EMPTY_TRIAL,
  balanceSheet: EMPTY_BALANCE,
  incomeStatement: EMPTY_INCOME,
};
const asArray = (value, key) => {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value[key])) return value[key];
  return [];
};
const accountLabel = (a) => a.subAccount || a.name || a.account || "Compte";
// Message clair quand le backend refuse l'action faute de permission (PermissionsGuard → 403).
const permError = (e, action) => {
  const msg = String(e?.message || e);
  if (/\b403\b|Forbidden/i.test(msg)) return `Vous n'avez pas la permission de ${action}.`;
  return msg;
};
const accountType = (a) => a.accountType || a.account?.type || a.type || "—";
const accountText = (a) => `${accountLabel(a)} ${a.account || ""} ${accountType(a)}`.toLowerCase();
const balanceOf = (a) => Number((a.balance ?? (Number(a.totalDebit || 0) - Number(a.totalCredit || 0))) || 0);
const hasAny = (a, words) => words.some((w) => accountText(a).includes(w));
// Compte de passage des changes (flag backend isExchangeClearing) : exclu des soldes/listes.
const notClearing = (list) => (list || []).filter((a) => !a.isExchangeClearing);
const isTreasuryAccount = (a) => hasAny(a, ["banque", "bank", "caisse", "cash", "trésorerie", "tresorerie"]);
const isReceivableAccount = (a) => hasAny(a, ["client", "customer", "receivable", "locataire", "tenant"]);
const isPayableAccount = (a) => hasAny(a, ["fournisseur", "supplier", "payable", "dette"]);
const isTaxAccount = (a) => hasAny(a, ["tva", "vat", "tax", "dgi"]);
const isFixedAssetAccount = (a) => hasAny(a, ["immobil", "asset", "équipement", "equipement", "matériel", "materiel", "véhicule", "vehicule"]);

// Toast léger.
const DEMO = "Action à connecter au backend.";
function notify(msg) { try { window.dispatchEvent(new CustomEvent("compta:toast", { detail: msg || DEMO })); } catch {} }

// Export CSV réel côté client (pas d'endpoint requis) : rows = tableau d'objets, cols = [[clé,libellé]].
function exportCsv(filename, cols, rows) {
  if (!rows || !rows.length) { notify("Rien à exporter."); return; }
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = cols.map((c) => esc(c[1])).join(",");
  const body = rows.map((r) => cols.map((c) => esc(typeof c[0] === "function" ? c[0](r) : r[c[0]])).join(",")).join("\n");
  const csv = "﻿" + head + "\n" + body; // BOM pour Excel/accents
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

/* Pagination d'affichage : on ne rend que `step` lignes à la fois (évite de
   rendre des centaines de lignes d'un coup → freeze UI). Même UX que le Grand livre.
   `signature` = clé optionnelle : si elle change (filtres, données), on revient à `step`. */
function usePaginated(list, step = 20, signature) {
  const [visible, setVisible] = React.useState(step);
  React.useEffect(() => { setVisible(step); }, [signature, step]);
  const arr = Array.isArray(list) ? list : [];
  return { shown: arr.slice(0, visible), total: arr.length, visible, more: () => setVisible((v) => v + step) };
}
/* Bouton « Afficher plus » réutilisable (rendu seulement s'il reste des lignes). */
function ShowMore({ page, step = 20 }) {
  if (!page || page.total <= page.visible) return null;
  return (
    <div className="section-head" style={{ justifyContent: "center", marginTop: 8 }}>
      <button className="btn btn-ghost" onClick={page.more}>Afficher plus ({page.total - page.visible} restantes)</button>
    </div>
  );
}

/* Autocomplete recherchable (remplace les <select> de listes de données).
   options = [{ value, label }]. onChange reçoit la valeur. */
function Autocomplete({ value, onChange, options, placeholder = "—", allowClear = true, style }) {
  const norm = (options || []).map((o) => ({ value: o.value, label: o.label }));
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const wrapRef = React.useRef(null);
  const selected = norm.find((o) => String(o.value) === String(value));
  const display = open ? query : (selected ? selected.label : "");
  const q = query.trim().toLowerCase();
  const filtered = !open ? norm : (q ? norm.filter((o) => o.label.toLowerCase().includes(q)) : norm);
  React.useEffect(() => {
    const onDoc = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) { setOpen(false); setQuery(""); } };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const pick = (o) => { onChange(o.value); setOpen(false); setQuery(""); };
  return (
    <div ref={wrapRef} style={{ position: "relative", ...style }}>
      <input className="ac-input" autoComplete="off" placeholder={placeholder} value={display}
        onFocus={() => { setQuery(""); setOpen(true); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "Escape") { setOpen(false); setQuery(""); } else if (e.key === "Enter" && filtered.length) { e.preventDefault(); pick(filtered[0]); } }}
        style={{ width: "100%", padding: "7px 9px", borderRadius: 6, border: "1px solid var(--border-1, #d8d5cc)", fontSize: 13 }} />
      {allowClear && value && !open && (
        <button type="button" onMouseDown={(e) => { e.preventDefault(); onChange(""); }} aria-label="effacer"
          style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "transparent", border: 0, cursor: "pointer", color: "var(--ink-500)", padding: 4, lineHeight: 1 }}>
          <Icon name="x" style={{ width: 11, height: 11 }} />
        </button>
      )}
      {open && (
        <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, background: "#fff", border: "1px solid var(--border-1, #d8d5cc)", borderRadius: 8, boxShadow: "0 8px 24px -8px rgba(14,36,24,0.18)", maxHeight: 240, overflowY: "auto", zIndex: 200 }}>
          {filtered.length === 0 && <div style={{ padding: "10px 12px", fontSize: 12.5, color: "var(--ink-500)" }}>—</div>}
          {filtered.map((o) => (
            <div key={o.value} onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              style={{ padding: "8px 12px", fontSize: 13.5, cursor: "pointer", background: String(o.value) === String(value) ? "var(--bg-sunken, #f4f3ef)" : "transparent" }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-sunken, #f4f3ef)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = String(o.value) === String(value) ? "var(--bg-sunken, #f4f3ef)" : "transparent")}>
              {o.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function Toaster() {
  const [msg, setMsg] = React.useState(null);
  React.useEffect(() => {
    let t;
    const on = (e) => { setMsg(e.detail); clearTimeout(t); t = setTimeout(() => setMsg(null), 2600); };
    window.addEventListener("compta:toast", on);
    return () => { window.removeEventListener("compta:toast", on); clearTimeout(t); };
  }, []);
  if (!msg) return null;
  return <div className="toast">{msg}</div>;
}

// Classement produit / charge d'une transaction (comme le CRM).
const txRev = (t) => /revenue|produit|vente|sales|don|subvention|loyer|rental|locatif/i.test(`${t.credit?.name || t.creditAccountName || ""}`);
const txExp = (t) => /charge|expense|salaire|salary|achat|purchase|frais|cost|carburant|maintenance|fourniture/i.test(`${t.debit?.name || t.debitAccountName || ""}`);
const monthKey = (d) => String(d || "").slice(0, 7);
const DAY_MS = 86400000;
const isoDate = (d) => d.toISOString().slice(0, 10);
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};
function presetRange(preset) {
  const today = startOfToday();
  const end = isoDate(today);
  if (preset === "all") return { from: "", to: "" };
  if (preset === "today") return { from: end, to: end };
  if (preset === "7d") return { from: isoDate(new Date(today.getTime() - 6 * DAY_MS)), to: end };
  if (preset === "30d") return { from: isoDate(new Date(today.getTime() - 29 * DAY_MS)), to: end };
  if (preset === "quarter") {
    const q = Math.floor(today.getMonth() / 3) * 3;
    return { from: isoDate(new Date(today.getFullYear(), q, 1)), to: end };
  }
  if (preset === "year") return { from: isoDate(new Date(today.getFullYear(), 0, 1)), to: end };
  return { from: "", to: "" };
}
function defaultDateRange() {
  return { preset: "custom", from: "2022-01-01", to: isoDate(startOfToday()) };
}

function useIsMobile() {
  const get = () => (typeof window !== "undefined" ? window.innerWidth <= 960 : false);
  const [m, setM] = React.useState(get);
  React.useEffect(() => {
    const on = () => setM(get());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return m;
}

function DateRangeFilter({ value, onChange }) {
  const current = value || defaultDateRange();
  const presets = [["today", "Aujourd'hui"], ["7d", "7 j"], ["30d", "30 j"], ["quarter", "Trim."], ["year", "Annee"], ["all", "Tout"]];
  const setPreset = (preset) => onChange({ preset, ...presetRange(preset) });
  const setCustom = (patch) => onChange({ ...current, preset: "custom", ...patch });
  return (
    <div className="date-filter">
      <div className="date-presets">
        {presets.map(([id, label]) => (
          <button key={id} type="button" className={`date-preset ${current.preset === id ? "active" : ""}`} onClick={() => setPreset(id)}>{label}</button>
        ))}
      </div>
      <label><span>Du</span><input type="date" value={current.from || ""} onChange={(e) => setCustom({ from: e.target.value })} /></label>
      <label><span>Au</span><input type="date" value={current.to || ""} onChange={(e) => setCustom({ to: e.target.value })} /></label>
    </div>
  );
}

/* ── Petits composants ─────────────────────────────────────────────────── */
function KPI({ label, value, sub, valueClass = "", icon, tone, onClick, hint }) {
  const cls = tone === "warn" ? "warn" : tone === "good" ? "good" : tone === "info" ? "info" : tone === "danger" ? "danger" : "";
  return (
    <div className={`card pad ${cls}`} {...(onClick ? { role: "button", tabIndex: 0, title: hint || "Voir le détail", style: { cursor: "pointer", minHeight: 44 }, onClick, onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } } : {})}>
      <div className="kpi-head"><span className="kpi-label">{label}</span>{icon && <Icon name={icon} />}</div>
      <div className={`kpi-value font-display num ${valueClass}`}>{value}</div>
      {sub != null && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}
function Mini({ label, value, valueClass = "", tone }) {
  return <div className={`card pad ${tone === "warn" ? "warn" : tone === "danger" ? "danger" : tone === "info" ? "info" : ""}`}><div className="kpi-label">{label}</div><div className={`font-display num ${valueClass}`} style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>{value}</div></div>;
}
function PageAction({ action, onAction, actionIcon = "plus", disabled, ghost }) {
  return <button className={`btn page-action ${ghost ? "btn-ghost" : "btn-accent grad-accent"}`} disabled={disabled} onClick={onAction}><Icon name={actionIcon} /> {action}</button>;
}
function PageHead({ eyebrow, title, action, onAction, actionIcon = "plus", disabled, ghost }) {
  return (
    <div className="topbar">
      <div><p className="eyebrow">{eyebrow}</p><h2 className="title font-display">{title}</h2></div>
      {action && <button className={`btn ${ghost ? "btn-ghost" : "btn-accent grad-accent"}`} disabled={disabled} onClick={onAction}><Icon name={actionIcon} /> {action}</button>}
    </div>
  );
}
function Note({ icon = "lightbulb", children }) {
  return <div className="note blue"><Icon name={icon} /> <span>{children}</span></div>;
}
function EmptyState({ title = "Aucune donnée réelle disponible", detail = "Cet écran attend les données du backend.", action, onAction, icon = "info" }) {
  return (
    <div className="card pad" style={{ color: "var(--ink-600)", fontSize: 13 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="row-ic" style={{ background: "var(--blue-100)", color: "var(--blue-600)" }}><Icon name={icon} /></span>
          <div><div style={{ fontWeight: 700, color: "var(--ink-800)" }}>{title}</div><div className="muted">{detail}</div></div>
        </div>
        {action && <button className="btn btn-ghost" type="button" onClick={onAction}>{action}</button>}
      </div>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────────────────
   Shell
   ─────────────────────────────────────────────────────────────────────── */
function AppShell() {
  const token = useAuthToken();
  if (!token) return <LoginScreen />;
  return <App />;
}

function App() {
  const [route, setRoute] = React.useState("dashboard");
  const [data, setData] = React.useState(EMPTY_DATA);
  const [apiStatus, setApiStatus] = React.useState("local");
  const [modal, setModal] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [curFilter, setCurFilter] = React.useState(""); // "" = toutes les devises ; sinon currencyCode (ex. "USD")
  const [dateRange, setDateRange] = React.useState(() => defaultDateRange());
  const isMobile = useIsMobile();
  const dateParams = React.useMemo(() => ({
    startDate: dateRange.from || undefined,
    endDate: dateRange.to || undefined,
  }), [dateRange.from, dateRange.to]);

  const [, forceCur] = React.useState(0);
  const load = React.useCallback(() => {
    Promise.allSettled([
      api.ledgerEntries({ ...dateParams, limit: 1000 }),
      api.ledgerBalances(dateParams),
      api.mainAccounts(),
      api.ledgerTrialBalance(dateParams),
      api.ledgerBalanceSheet(dateParams),
      api.ledgerIncomeStatement(dateParams),
      api.setting(),
      api.currencies(),
    ])
      .then(([entries, balances, ma, tb, bs, is, setting, currencies]) => {
        const txs = asArray(entries.value, "entries");
        const accounts = asArray(balances.value, "balances");
        const mainAccounts = asArray(ma.value, "getAllAccount");
        const curList = currencies.value?.getAllCurrency || (Array.isArray(currencies.value) ? currencies.value : null);
        if (setting.value && curList) { CUR = defaultSymbol(setting.value, curList, CUR); forceCur((n) => n + 1); }
        setData({
          transactions: txs,
          accounts,
          mainAccounts,
          currencies: curList || [],
          defaultCurrencyId: setting.value?.currencyId ?? (curList && (curList[0]?.currencyId ?? curList[0]?.id)) ?? null,
          trialBalance: tb.value || EMPTY_TRIAL,
          balanceSheet: bs.value || EMPTY_BALANCE,
          incomeStatement: is.value || EMPTY_INCOME,
        });
        setApiStatus([entries, balances, tb].some((r) => r.status === "fulfilled" && r.value) ? "api" : "local");
      })
      .catch(() => setApiStatus("local"));
  }, [dateParams]);
  React.useEffect(() => load(), [load]);
  const me = getUser();
  const myInitials = initialsOf(me.name);
  const myRole = me.role || "Comptabilité";

  const canMutate = apiStatus === "api";
  const go = (id) => { setRoute(id); setMoreOpen(false); window.scrollTo(0, 0); };

  async function save(kind, form) {
    setBusy(true); setError("");
    try {
      if (kind === "transaction") {
        if (!form.currencyId) { setError("La devise est obligatoire."); setBusy(false); return; }
        await api.createTransaction({
          date: new Date(form.date).toISOString(), debitId: Number(form.debitId), creditId: Number(form.creditId),
          particulars: form.particulars, amount: Number(form.amount), currencyId: Number(form.currencyId),
          type: form.type || "transaction", relatedId: "0", status: "true",
        });
      }
      if (kind === "account") await api.createAccount({ name: form.name, accountId: Number(form.accountId) });
      setModal(null); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  }

  const newEntry = () => setModal({ kind: "transaction" });

  // Filtre par devise (SIFA — on ne convertit jamais, on restreint l'affichage à une devise).
  // Prédicat commun : transactions, comptes et listes *ByCurrency portent tous currencyCode.
  // On filtre par CODE devise (vrai filtre robuste, insensible aux écarts d'id legacy/orphelins).
  const matchCur = React.useCallback(
    (row) => !curFilter || String(row?.currencyCode ?? "") === curFilter,
    [curFilter]
  );
  const fc = React.useMemo(() => {
    if (!curFilter) return data;
    const keepCur = (list) => (Array.isArray(list) ? list.filter(matchCur) : list);
    // Recopie les champs *ByCurrency d'un rapport en les filtrant sur la devise choisie.
    const filterReport = (rep) => {
      if (!rep || typeof rep !== "object") return rep;
      const out = { ...rep };
      Object.keys(out).forEach((k) => { if (/byCurrency$/i.test(k)) out[k] = keepCur(out[k]); });
      return out;
    };
    return {
      ...data,
      transactions: keepCur(data.transactions),
      accounts: keepCur(data.accounts),
      trialBalance: filterReport(data.trialBalance),
      balanceSheet: filterReport(data.balanceSheet),
      incomeStatement: filterReport(data.incomeStatement),
    };
  }, [data, curFilter, matchCur]);

  const views = {
    dashboard: <Dashboard is={fc.incomeStatement} transactions={fc.transactions} go={go} onNew={newEntry} canMutate={canMutate} />,
    journaux: <Journaux transactions={fc.transactions} onNew={newEntry} canMutate={canMutate} />,
    ecritures: <Ecritures curFilter={curFilter} dateRange={dateRange} onNew={newEntry} canMutate={canMutate} />,
    saisie: <SaisieRapide save={save} busy={busy} currencies={data.currencies} defaultCurrencyId={data.defaultCurrencyId} canMutate={canMutate} />,
    types: <Types canMutate={canMutate} accounts={data.accounts} />,
    approbations: <Approbations canMutate={canMutate} />,
    grandlivre: <GrandLivre curFilter={curFilter} dateRange={dateRange} />,
    plan: <Plan accounts={notClearing(fc.accounts)} hasClearing={(fc.accounts || []).some((a) => a.isExchangeClearing)} trialBalance={fc.trialBalance} incomeStatement={fc.incomeStatement} balanceSheet={fc.balanceSheet} canMutate={canMutate} onNew={() => setModal({ kind: "account" })} />,
    tiers: <Tiers accounts={notClearing(fc.accounts)} />,
    tresorerie: <Tresorerie canMutate={canMutate} />,
    change: <Change accounts={data.accounts} currencies={data.currencies} canMutate={canMutate} />,
    immo: <Immo accounts={notClearing(fc.accounts)} />,
    analytique: <Analytique />,
    budget: <Budget />,
    capacite: <Capacite accounts={notClearing(fc.accounts)} />,
    forecast: <Forecast />,
    fournisseurs: <Fournisseurs canMutate={canMutate} />,
    achats: <Achats canMutate={canMutate} />,
    stock: <Stock />,
    etats: <Etats is={fc.incomeStatement} bs={fc.balanceSheet} tb={fc.trialBalance} curFilter={curFilter} />,
    tva: <Tva accounts={notClearing(fc.accounts)} canMutate={canMutate} />,
    parametres: <Parametres />,
  };

  return (
    <div className="app">
      <aside className="sidebar grad-dark">
        <a className="brand" href={import.meta.env.BASE_URL}>
          <span className="brand-icon grad-accent"><Icon name="bookOpenCheck" /></span>
          <span className="brand-title font-display">Compta</span>
        </a>
        <nav className="nav">
          {NAV.map((item, i) => item.section
            ? <div key={`s${i}`} className="nav-section">{item.section}</div>
            : <button key={item.id} className={`navlink ${route === item.id ? "active" : ""}`} onClick={() => go(item.id)}><Icon name={item.icon} /><span>{item.label}</span></button>)}
        </nav>
        <div className="user-chip">
          <span className="user-avatar grad-accent">{myInitials}</span>
          <div><div className="user-name">{me.name}</div><div className="user-role">{myRole}</div></div>
          <button className="user-logout" title="Se déconnecter" onClick={clearAuth}><Icon name="logout" /></button>
        </div>
      </aside>

      <div className="mob-topbar grad-dark">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="brand-icon grad-accent"><Icon name="bookOpenCheck" /></span>
          <span className="mob-title font-display">{TITLES[route]}</span>
        </div>
        <span className="user-avatar grad-accent">{myInitials}</span>
      </div>

      <main className="main">
        <div className="content">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
            <DateRangeFilter value={dateRange} onChange={setDateRange} />
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink-500)" }}>
              <Icon name="landmark" style={{ width: 14, height: 14 }} /> Devise
              <select className="select" style={{ height: 30 }} value={curFilter} onChange={(e) => setCurFilter(e.target.value)}>
                <option value="">Toutes les devises</option>
                {(data.currencies || []).map((c) => {
                  const id = String(c.currencyId ?? c.id);
                  const code = c.currencyCode || c.currencyName || cleanCurrencySymbol(c);
                  return <option key={id} value={code}>{code}</option>;
                })}
              </select>
            </label>
            <span className={`source-pill ${apiStatus}`}>{apiStatus === "api" ? "Données live" : "Démo locale"}</span>
          </div>
          {error && <div className="inline-error">{error}</div>}
          {views[route]}
        </div>
      </main>

      <nav className="mob-nav">
        {MOB_PRIMARY.map((id) => {
          const item = ITEMS.find((x) => x.id === id);
          return <button key={id} className={route === id ? "active" : ""} onClick={() => go(id)}><Icon name={id === "dashboard" ? "home" : item.icon} /><span>{MOB_LABEL[id]}</span></button>;
        })}
        <button className={!MOB_PRIMARY.includes(route) ? "active" : ""} onClick={() => setMoreOpen(true)}><Icon name="menu" /><span>Plus</span></button>
      </nav>

      {moreOpen && (
        <div className="more-sheet">
          <div className="more-scrim" onClick={() => setMoreOpen(false)} />
          <div className="more-panel">
            <div className="more-handle" />
            {NAV.filter((n) => n.section || !MOB_PRIMARY.includes(n.id)).map((item, i) => item.section
              ? <div key={`ms${i}`} className="nav-section">{item.section}</div>
              : <button key={item.id} className="navlink" onClick={() => go(item.id)}><Icon name={item.icon} /><span>{item.label}</span></button>)}
          </div>
        </div>
      )}

      {modal && <RecordModal modal={modal} accounts={data.accounts} mainAccounts={data.mainAccounts} currencies={data.currencies} defaultCurrencyId={data.defaultCurrencyId} busy={busy} error={error} onSave={save} onClose={() => setModal(null)} />}
      <Toaster />
      <AiAssistant />
    </div>
  );
}

/* ── Dashboard ─────────────────────────────────────────────────────────── */
function Parametres() {
  const base = import.meta.env.VITE_APP_BASE_VERSION || "—";
  const build = import.meta.env.VITE_APP_BUILD_VERSION || base;
  const commit = import.meta.env.VITE_APP_COMMIT || "—";
  const env = /dev\.|localhost|127\.0\.0\.1/.test(window.location.hostname) ? "dev" : "prod";
  const buildDate = import.meta.env.VITE_APP_BUILD_DATE;
  const lastUpdate = buildDate
    ? new Date(buildDate).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })
    : "—";
  const Row = ({ k, v }) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--border, #e5e7eb)" }}>
      <span style={{ color: "#6b7280", fontSize: 13 }}>{k}</span>
      <span style={{ fontFamily: "ui-monospace,Menlo,monospace", fontSize: 13 }}>{v}</span>
    </div>
  );
  return (
    <>
      <PageHead eyebrow="Système" title="Paramètres" />
      <div className="card" style={{ maxWidth: 560, padding: 18 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>À propos</div>
        <Row k="Version" v={`v${base}`} />
        <Row k="Build" v={build} />
        <Row k="Commit" v={commit} />
        <Row k="Dernière mise à jour" v={lastUpdate} />
        <Row k="Environnement" v={env} />
      </div>
    </>
  );
}

function Dashboard({ is, transactions, go, onNew, canMutate }) {
  const txs = transactions || [];
  const [openId, setOpenId] = React.useState(null);
  const [chartCur, setChartCur] = React.useState("");
  const rev = Number(is.totalRevenue || 0) || txs.filter(txRev).reduce((s, t) => s + Number(t.totalCredit || t.amount || 0), 0);
  const exp = Math.abs(Number(is.totalExpenses ?? is.totalExpense ?? 0)) || txs.filter(txExp).reduce((s, t) => s + Number(t.totalDebit || t.amount || 0), 0);
  const profit = Number(is.netIncome ?? is.profit ?? rev - exp);
  // Par devise (SIFA) depuis le compte de résultat live ; repli mono-devise si absent.
  const revByCur = is.revenueByCurrency || (rev ? [{ currencyId: null, currencyCode: CUR, total: rev }] : []);
  const expByCur = is.expensesByCurrency || is.expenseByCurrency || (exp ? [{ currencyId: null, currencyCode: CUR, total: exp }] : []);
  const profitByCur = netByCurrency(revByCur, expByCur);
  const brouillons = txs.filter((t) => /brouillon|draft|false/i.test(`${t.status ?? ""}`)).length;
  const MN = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

  // 6 derniers mois calculés depuis les transactions réelles, UNE devise à la fois (jamais d'addition inter-devises).
  const chartCodes = [...new Set(txs.map((t) => t.currencyCode || ""))].sort();
  const activeCur = chartCodes.includes(chartCur) ? chartCur : (chartCodes[0] ?? "");
  const now = new Date();
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    let p = 0, c = 0;
    txs.forEach((t) => { if (monthKey(t.date) === key && (t.currencyCode || "") === activeCur) { const a = Number(t.amount || 0); if (txRev(t)) p += a; else if (txExp(t)) c += a; } });
    months.push({ label: MN[d.getMonth()], p, c, now: i === 0 });
  }
  const max = Math.max(1, ...months.map((x) => Math.max(x.p, x.c)));
  const hasData = months.some((x) => x.p || x.c);

  return (
    <>
      <PageHead eyebrow={`Exercice ${now.getFullYear()}`} title="Comptabilité" />
      <div className="g4 kpis" style={{ marginBottom: 16 }}>
        <KPI label="Produits" value={<ByCur list={revByCur} />} sub="dons, loyers, ventes" valueClass="pos" icon="trendingUp" onClick={() => go("etats")} hint="Voir le compte de résultat" />
        <KPI label="Charges" value={<ByCur list={expByCur} />} sub="salaires, terrain, logistique" valueClass="neg" icon="trendingDown" onClick={() => go("etats")} hint="Voir le compte de résultat" />
        <KPI label="Résultat net" value={<ByCur list={profitByCur} />} sub={profit >= 0 ? "excédent" : "déficit"} valueClass={profit >= 0 ? "pos" : "neg"} icon="scale" tone={profit >= 0 ? "good" : "danger"} onClick={() => go("etats")} hint="Voir le compte de résultat" />
        <KPI label="Écritures" value={txs.length} sub={`${brouillons} brouillon(s)`} icon="penLine" onClick={() => go("ecritures")} hint="Voir les écritures" />
      </div>
      <div className="searchbar"><PageAction action="Nouvelle écriture" actionIcon="penLine" onAction={onNew} disabled={!canMutate} /></div>
      <div className="g3">
        <section className="card pad span2">
          <div className="section-head"><h3 className="font-display">Produits vs charges</h3><span className="tiny">6 derniers mois ({activeCur || "devise non précisée"})</span></div>
          {chartCodes.length > 1 && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>{chartCodes.map((c) => <button type="button" key={c || "none"} className={`btn ${c === activeCur ? "btn-accent grad-accent" : "btn-ghost"}`} style={{ minHeight: 44, minWidth: 56 }} onClick={() => setChartCur(c)}>{c || "—"}</button>)}</div>}
          {hasData ? (
            <div className="barchart">
              {months.map((mo, i) => (
                <div className="col" key={i}>
                  <div className="bars"><i style={{ height: `${Math.round((mo.p / max) * 100)}%`, background: mo.now ? "var(--emerald-500)" : "var(--emerald-400)" }} /><i style={{ height: `${Math.round((mo.c / max) * 100)}%`, background: mo.now ? "var(--rose-400)" : "var(--rose-300)" }} /></div>
                  <span className="tiny" style={mo.now ? { color: "var(--ink-600)", fontWeight: 500 } : undefined}>{mo.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 13, padding: "24px 0" }}>Pas encore d'écritures sur la période — le graphique se remplira au fil des saisies.</p>
          )}
          <div style={{ display: "flex", gap: 16, marginTop: 12, fontSize: 11 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--emerald-500)" }} /> Produits</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--rose-400)" }} /> Charges</span>
          </div>
        </section>
        <section className="card pad">
          <h3 className="block-title font-display"><Icon name="bell" style={{ color: "var(--rose-500)" }} /> À traiter</h3>
          <Todo icon="penLine" tone="accent" title={`${brouillons} écriture(s) à valider`} sub="brouillons" onClick={() => go("ecritures")} />
          <Todo icon="gitCompare" tone="amber" title="Rapprochement banque" sub="lignes à pointer" onClick={() => go("tresorerie")} />
          <Todo icon="receipt" tone="rose" title="TVA à déclarer" sub="échéance mensuelle" onClick={() => go("tva")} />
        </section>
      </div>
      <section className="card pad" style={{ marginTop: 16 }}>
        <div className="section-head"><h3 className="font-display">Dernières écritures</h3><span className="tiny">toucher une ligne pour le détail</span></div>
        {txs.length === 0 ? <p className="muted tiny">Aucune écriture réelle.</p> : txs.slice(0, 6).map((t) => (
          <button type="button" key={t.id} onClick={() => setOpenId(t.id)} style={{ display: "flex", width: "100%", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "center", minHeight: 44, padding: "8px 0", background: "none", border: 0, borderBottom: "1px solid var(--ink-100)", textAlign: "left", cursor: "pointer", font: "inherit" }}>
            <span style={{ minWidth: 0, flex: "1 1 180px", overflowWrap: "anywhere" }}><b>{t.reference || `#${t.id}`}</b> · {fmtDate(t.date, "")}<span className="muted tiny" style={{ display: "block" }}>{readableParticulars(t.particulars)}</span></span>
            <span className="num" style={{ fontWeight: 600 }}>{fmtExact(String(t.totalDebit ?? t.amount ?? "0"))} {t.currencyCode || "(devise non précisée)"}</span>
          </button>
        ))}
      </section>
      {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}
function Todo({ icon, tone, title, sub, onClick }) {
  const bg = { accent: "var(--blue-100)", amber: "var(--amber-100)", rose: "var(--rose-100)", emerald: "var(--emerald-100)" }[tone];
  const fg = { accent: "var(--blue-600)", amber: "var(--amber-600)", rose: "var(--rose-600)", emerald: "var(--emerald-600)" }[tone];
  return (
    <div className="row" style={{ cursor: "pointer", borderBottom: 0, padding: "4px 0", marginBottom: 8 }} onClick={onClick}>
      <span className="row-ic" style={{ background: bg, color: fg, width: 32, height: 32 }}><Icon name={icon} /></span>
      <div style={{ fontSize: 12, flex: 1 }}><div style={{ fontWeight: 500 }}>{title}</div><div className="muted">{sub}</div></div>
      <Icon name="chevronRight" style={{ color: "var(--ink-300)" }} />
    </div>
  );
}

/* ── Journaux ──────────────────────────────────────────────────────────── */
function Journaux({ transactions, onNew, canMutate }) {
  const [openId, setOpenId] = React.useState(null);
  const txs = transactions || [];
  const codeFor = (t) => String(t.type || t.sourceModule || "OD").slice(0, 2).toUpperCase();
  const rows = txs.slice(0, 8).map((t) => ({
    id: t.id,
    date: fmtDate(t.date, ""),
    piece: t.reference || `${codeFor(t)}-${String(t.id).padStart(4, "0")}`,
    label: readableParticulars(t.particulars),
    debit: Number(t.totalDebit ?? t.amount ?? 0),
    credit: Number(t.totalCredit ?? t.amount ?? 0),
    currencyCode: t.currencyCode || CUR,
  }));
  const list = rows;
  // Journaux agrégés en temps réel depuis les écritures.
  const JMETA = { CA: { name: "Caisse (CA)", icon: "coins", tone: "accent" }, BQ: { name: "Banque (BQ)", icon: "landmark", tone: "accent" }, VE: { name: "Ventes (VE)", icon: "trendingUp", tone: "emerald" }, AC: { name: "Achats (AC)", icon: "trendingDown", tone: "rose" }, OD: { name: "Opérations diverses (OD)", icon: "shuffle", tone: "ink" } };
  const agg = {};
  txs.forEach((t) => {
    const k = JMETA[codeFor(t)] ? codeFor(t) : "OD";
    const a = (agg[k] = agg[k] || { count: 0, byCur: new Map() });
    a.count++;
    const ck = String(t.currencyId ?? "null");
    const acc = a.byCur.get(ck) || { currencyId: t.currencyId ?? null, currencyCode: t.currencyCode || CUR, total: 0 };
    acc.total += Number(t.totalDebit ?? t.amount ?? 0);
    a.byCur.set(ck, acc);
  });
  const real = Object.keys(JMETA).filter((k) => agg[k]).map((k) => ({ code: k, ...JMETA[k], count: agg[k].count, byCur: [...agg[k].byCur.values()] }));
  const cards = real;
  const toneBg = { emerald: "var(--emerald-100)", rose: "var(--rose-100)", ink: "var(--ink-100)" };
  const toneFg = { emerald: "var(--emerald-600)", rose: "var(--rose-600)", ink: "var(--ink-600)" };
  return (
    <>
      <PageHead eyebrow="Saisie" title="Journaux" action="Nouvelle écriture" actionIcon="penLine" onAction={onNew} disabled={!canMutate} />
      {cards.length ? <div className="g3" style={{ marginBottom: 18 }}>
        {cards.map((j) => (
          <div className="card pad" key={j.code}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <span className="row-ic" style={{ width: 32, height: 32, background: toneBg[j.tone] || "var(--blue-100)", color: toneFg[j.tone] || "var(--blue-600)" }}><Icon name={j.icon} /></span>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{j.name}</span>
              <span className="chip ink" style={{ marginLeft: "auto" }}>{j.count} mvts</span>
            </div>
            <div className="tiny" style={{ fontSize: 12, color: "var(--ink-500)" }}>Cumul : <b className="num" style={{ color: "var(--ink-800)" }}><ByCur list={j.byCur} /></b></div>
          </div>
        ))}
      </div> : <div style={{ marginBottom: 18 }}><EmptyState title="Aucun journal alimenté" detail="Les journaux se rempliront avec les écritures du grand livre." action={canMutate ? "Créer une écriture" : undefined} onAction={onNew} /></div>}
      <div className="card pad table-card">
        <h3 className="block-title font-display">Dernières écritures — Journal de caisse</h3>
        <div className="searchbar"><div className="search-input"><Icon name="search" /> Rechercher un libellé, une pièce…</div></div>
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 560 }}>
            <thead><tr><th>Date</th><th>Pièce</th><th>Libellé</th><th className="r">Débit</th><th className="r">Crédit</th></tr></thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={i} style={{ cursor: r.id != null ? "pointer" : undefined }} onClick={() => r.id != null && setOpenId(r.id)} title="Voir le détail"><td>{r.date}</td><td className="muted">{r.piece}</td><td style={{ fontVariantNumeric: "normal" }}>{r.label}</td><td className="r pos">{r.debit ? `${nf.format(r.debit)} ${r.currencyCode}` : <span className="muted">—</span>}</td><td className="r neg">{r.credit ? `${nf.format(r.credit)} ${r.currencyCode}` : <span className="muted">—</span>}</td></tr>
              ))}
              {list.length === 0 && <tr><td colSpan={5} className="muted">Aucune écriture réelle.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

/* ── Écritures ─────────────────────────────────────────────────────────── */
function Ecritures({ curFilter, dateRange, onNew, canMutate }) {
  const [q, setQ] = React.useState("");
  const [journal, setJournal] = React.useState(""); // = sourceModule côté serveur
  const [statut, setStatut] = React.useState("");   // posted | pending
  const [minMt, setMinMt] = React.useState("");
  const [maxMt, setMaxMt] = React.useState("");
  const [raw, setRaw] = React.useState(null);  // écritures chargées (page cumulée)
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [openId, setOpenId] = React.useState(null);
  const PAGE = 20;

  // Pagination + filtres CÔTÉ SERVEUR (mêmes query params que le Grand livre).
  const params = React.useMemo(() => ({
    startDate: dateRange?.from || undefined,
    endDate: dateRange?.to || undefined,
    q: q.trim() || undefined,
    currencyCode: curFilter || undefined,
    sourceModule: journal || undefined,
    status: statut || undefined,
    minAmount: minMt === "" ? undefined : Number(minMt),
    maxAmount: maxMt === "" ? undefined : Number(maxMt),
  }), [dateRange?.from, dateRange?.to, q, curFilter, journal, statut, minMt, maxMt]);

  const fetchPage = React.useCallback(async (offset, reset) => {
    setLoading(true);
    try {
      setError("");
      const res = await api.ledgerEntries({ ...params, limit: PAGE, offset, paged: 1 });
      const data = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      setTotal(Number(res?.total ?? data.length));
      setRaw((cur) => reset || cur === null ? data : [...cur, ...data]);
    } catch (e) {
      setError(String(e.message || e));
      if (reset) setRaw([]);
    } finally { setLoading(false); }
  }, [params]);

  React.useEffect(() => {
    const t = setTimeout(() => fetchPage(0, true), 250);
    return () => clearTimeout(t);
  }, [fetchPage]);
  const loadMore = () => fetchPage(raw?.length || 0, false);

  const rows = (raw || []).map((t) => ({
    id: t.id,
    date: fmtDate(t.date, ""),
    journal: String(t.sourceModule || t.type || "OD").slice(0, 12),
    reference: t.reference || (t.id != null ? `#${t.id}` : ""),
    label: readableParticulars(t.particulars),
    amount: Number(t.totalDebit ?? t.amount ?? 0),
    currencyCode: t.currencyCode,
    currencyId: t.currencyId,
    status: /reversed/i.test(`${t.status ?? ""}`) ? "Contre-passée" : /pending|draft|brouillon|false/i.test(`${t.status ?? ""}`) ? "Brouillon" : "Validée",
  }));
  rows.forEach((r) => { r.montant = mc(r.amount, r); });
  // Modules réellement présents dans les pages chargées (pour le menu).
  const journaux = Array.from(new Set((raw || []).map((t) => t.sourceModule).filter(Boolean))).sort();
  const list = rows;
  return (
    <>
      <PageHead eyebrow="Saisie en partie double" title="Écritures" />
      <div className="card pad" style={{ marginBottom: 18 }}>
        <div className="section-head"><h3 className="font-display">Saisie réelle</h3><span className="chip emerald"><Icon name="check" style={{ width: 11, height: 11 }} /> Contrôle backend</span></div>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>Les montants affichés ci-dessous proviennent du grand livre. Les exemples de maquette ont été retirés pour éviter toute confusion avec la comptabilité réelle.</p>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 12, flexWrap: "wrap", gap: 8 }}>
          <span className="pos" style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}><Icon name="checkCircle" style={{ width: 16, height: 16 }} /> Débit = Crédit validé côté API ledger.</span>
          <button className="btn btn-accent grad-accent" style={{ height: 34 }} disabled={!canMutate} onClick={onNew}><Icon name="plus" /> Créer</button>
        </div>
      </div>
      <div className="card pad table-card">
        <div className="section-head"><h3 className="font-display">Liste des écritures <span className="tiny" style={{ fontWeight: 400 }}>{raw ? `(${list.length} / ${total})` : ""}</span></h3><button className="link" onClick={() => exportCsv("ecritures.csv", [["date", "Date"], ["journal", "Journal"], ["label", "Libellé"], ["montant", "Montant"], ["status", "Statut"]], list)}><Icon name="download" style={{ width: 13, height: 13 }} /> Exporter</button></div>
        {error && <div className="tiny" style={{ color: "var(--rose-600)", marginBottom: 8 }}>{error}</div>}
        <div className="searchbar">
          <label className="search-input" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un libellé, une pièce…"
              style={{ border: "none", outline: "none", background: "transparent", flex: 1, font: "inherit", color: "inherit" }} />
          </label>
          <select className="select" value={journal} onChange={(e) => setJournal(e.target.value)}>
            <option value="">Tous journaux</option>
            {journaux.map((j) => <option key={j} value={j}>{j}</option>)}
          </select>
          <select className="select" value={statut} onChange={(e) => setStatut(e.target.value)}>
            <option value="">Tous statuts</option>
            <option value="posted">Validée (posted)</option>
            <option value="pending">Brouillon (pending)</option>
          </select>
          <input className="select" type="number" inputMode="decimal" value={minMt} onChange={(e) => setMinMt(e.target.value)} placeholder="Montant min" style={{ width: 120 }} />
          <input className="select" type="number" inputMode="decimal" value={maxMt} onChange={(e) => setMaxMt(e.target.value)} placeholder="Montant max" style={{ width: 120 }} />
          <PageAction action="Nouvelle écriture" actionIcon="penLine" onAction={onNew} disabled={!canMutate} />
        </div>
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 620 }}>
            <thead><tr><th>Date</th><th>Journal</th><th>Libellé</th><th className="r">Montant</th><th className="r">Statut</th></tr></thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={i} style={{ cursor: "pointer" }} onClick={() => setOpenId(r.id)} title="Voir le détail"><td>{r.date}</td><td><span className="chip ink">{r.journal}</span></td><td style={{ fontVariantNumeric: "normal" }}>{r.label}</td><td className="r">{mc(r.amount, r)}</td><td className="r"><span className={`chip ${r.status === "Brouillon" ? "amber" : r.status === "Contre-passée" ? "ink" : "emerald"}`}>{r.status}</span></td></tr>
              ))}
              {raw === null && <tr><td colSpan={5} className="muted">Chargement…</td></tr>}
              {raw && list.length === 0 && <tr><td colSpan={5} className="muted">Aucune écriture ne correspond aux filtres.</td></tr>}
            </tbody>
          </table>
        </div>
        {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
        {raw && list.length < total && (
          <div className="section-head" style={{ justifyContent: "center", marginTop: 8 }}>
            <button className="btn btn-ghost" disabled={loading} onClick={loadMore}>{loading ? "Chargement…" : `Afficher plus (${total - list.length} restantes)`}</button>
          </div>
        )}
      </div>
    </>
  );
}
/* ── Saisie rapide (cartes de types → montant + devise → enregistrer) ──────
   Affiche chaque type de transaction actif en carte. Un clic ouvre un mini-modal
   qui demande seulement le montant et la devise : le débit/crédit vient du type. */
function SaisieRapide({ save, busy, currencies = [], defaultCurrencyId = null, canMutate }) {
  const [types, setTypes] = React.useState(null);
  const [error, setError] = React.useState("");
  const [picked, setPicked] = React.useState(null); // type choisi (ouvre le mini-modal)

  React.useEffect(() => {
    api.transactionTypes()
      .then((list) => setTypes((Array.isArray(list) ? list : []).filter((t) => t.isActive)))
      .catch((e) => { setError(String(e.message || e)); setTypes([]); });
  }, []);

  return (
    <>
      <PageHead eyebrow="Saisie · le plus rapide" title="Saisie rapide"
        action="Rafraîchir" actionIcon="download"
        onAction={() => { setTypes(null); api.transactionTypes().then((l) => setTypes((Array.isArray(l) ? l : []).filter((t) => t.isActive))).catch(() => setTypes([])); }} />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}
      {!canMutate && <div className="card pad muted tiny" style={{ marginBottom: 12 }}>Lecture seule (données démo) — la saisie nécessite la connexion API.</div>}

      {types === null
        ? <div className="card pad muted">Chargement des types…</div>
        : types.length === 0
          ? <div className="card pad muted">Aucun type de transaction actif. Créez-en un dans « Types de transaction ».</div>
          : (
            <div className="qa-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12 }}>
              {types.map((t) => (
                <button key={t.id} type="button" className="card pad qa-card"
                  disabled={!canMutate}
                  onClick={() => setPicked(t)}
                  style={{ textAlign: "left", cursor: canMutate ? "pointer" : "not-allowed", border: "1px solid var(--ink-100, #e7e5df)", display: "flex", flexDirection: "column", gap: 6, minHeight: 92 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="brand-icon grad-accent" style={{ width: 28, height: 28 }}><Icon name="wallet" /></span>
                    <span style={{ fontWeight: 600, lineHeight: 1.2 }}>{t.name}</span>
                  </span>
                  <span className="tiny muted" style={{ lineHeight: 1.3 }}>
                    {(t.debitAccount?.name || "—")} → {(t.creditAccount?.name || "—")}
                  </span>
                </button>
              ))}
            </div>
          )}

      {picked && (
        <QuickEntryModal
          type={picked}
          busy={busy}
          currencies={currencies}
          defaultCurrencyId={defaultCurrencyId}
          onClose={() => setPicked(null)}
          onSave={async (form) => {
            await save("transaction", {
              date: new Date().toISOString(),
              debitId: picked.debitAccount?.id ?? picked.debitAccountId,
              creditId: picked.creditAccount?.id ?? picked.creditAccountId,
              particulars: form.particulars || picked.name,
              amount: form.amount,
              currencyId: form.currencyId,
              type: picked.name,
            });
            setPicked(null);
          }}
        />
      )}
    </>
  );
}

/* Mini-modal : montant + devise (+ note optionnelle) pour un type donné. */
function QuickEntryModal({ type, busy, currencies = [], defaultCurrencyId, onClose, onSave }) {
  const [amount, setAmount] = React.useState("");
  const [currencyId, setCurrencyId] = React.useState(defaultCurrencyId ? String(defaultCurrencyId) : "");
  const [particulars, setParticulars] = React.useState("");
  const [err, setErr] = React.useState("");

  const submit = (e) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!(amt > 0)) { setErr("Montant invalide."); return; }
    if (!currencyId) { setErr("La devise est obligatoire."); return; }
    onSave({ amount: amt, currencyId: Number(currencyId), particulars: particulars.trim() });
  };

  const curCodeSel = curCode(currencies, currencyId) || CUR;
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-head">
          <div><h2 className="font-display">{type.name}</h2><p>Débit {type.debitAccount?.name || "—"} · Crédit {type.creditAccount?.name || "—"}</p></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <label className="field"><span>Devise *</span>
            <Autocomplete value={currencyId} allowClear={false} placeholder="Choisir la devise…"
              options={(currencies || []).map((c) => ({ value: String(c.currencyId ?? c.id), label: cleanCurrencySymbol(c) || c.currencyName || c.currencyCode }))}
              onChange={setCurrencyId} />
          </label>
          <label className="field"><span>{`Montant (${curCodeSel})`} *</span>
            <input required type="number" min="0" step="any" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
          </label>
          <label className="field"><span>Note (optionnel)</span>
            <input type="text" value={particulars} onChange={(e) => setParticulars(e.target.value)} placeholder={type.name} />
          </label>
        </div>
        {err && <div className="login-error">{err}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-accent grad-accent" disabled={busy || !currencyId}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

/* ── Types de transaction ──────────────────────────────────────────────── */
function Types({ canMutate, accounts = [] }) {
  const [types, setTypes] = React.useState(null);
  const [rules, setRules] = React.useState(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState(null); // type SIFA en édition (objet) ou null

  const load = React.useCallback(async () => {
    try {
      setError("");
      const [legacy, sifa] = await Promise.all([
        api.transactionTypes().catch(() => []),
        api.typeRules().catch(() => []),
      ]);
      setTypes(Array.isArray(legacy) ? legacy : []);
      setRules(Array.isArray(sifa) ? sifa : []);
    } catch (e) { setError(String(e.message || e)); setTypes([]); setRules([]); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const saveType = async (form) => {
    setBusy(true);
    try { await api.saveType(form); setEditing(null); await load(); }
    catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };
  const removeType = async (type) => {
    if (!window.confirm(`Désactiver le type « ${type} » ?`)) return;
    setBusy(true);
    try { await api.deleteType(type); await load(); }
    catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  return (
    <>
      <PageHead eyebrow="Paramétrage · le cœur du système" title="Types de transaction" action={canMutate ? "Nouveau type (SIFA)" : "Rafraîchir"} actionIcon={canMutate ? "plus" : "download"} onAction={canMutate ? () => setEditing({ type: "", lines: [{ role: "debit", accountId: accounts[0]?.id || "", side: "DEBIT" }, { role: "credit", accountId: accounts[0]?.id || "", side: "CREDIT" }] }) : load} />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}

      {/* Types SIFA modernes (règles multi-lignes paramétrables). */}
      <div className="card pad table-card" style={{ marginBottom: 16 }}>
        <div className="section-head"><h3 className="font-display">Types SIFA (règles multi-lignes) <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>({rules ? rules.length : "..."})</span></h3><span className="tiny">Comptes par rôle métier · partie double</span></div>
        <div className="tbl-scroll">
          <table className="tbl" style={{ minWidth: 640 }}>
            <thead><tr><th>Type</th><th>Lignes (rôle · compte · sens)</th><th className="r">Action</th></tr></thead>
            <tbody>
              {(rules || []).map((r) => (
                <tr key={r.type}>
                  <td style={{ fontWeight: 500 }}>{r.type}</td>
                  <td className="tiny">{r.lines.map((l) => `${l.role}: ${l.accountName || `#${l.accountId}`} (${l.side})`).join(" · ")}</td>
                  <td className="r">
                    {canMutate ? <span style={{ display: "inline-flex", gap: 6 }}>
                      <button className="btn-sm" style={{ minHeight: 44 }} disabled={busy} onClick={() => setEditing({ type: r.type, lines: r.lines.map((l) => ({ role: l.role, accountId: l.accountId, side: l.side })) })}>Éditer</button>
                      <button className="btn-sm" style={{ minHeight: 44 }} disabled={busy} onClick={() => removeType(r.type)}>Suppr.</button>
                    </span> : <span className="muted tiny">lecture seule</span>}
                  </td>
                </tr>
              ))}
              {rules && rules.length === 0 && <tr><td colSpan={3} className="muted">Aucun type SIFA. Cliquez « Nouveau type (SIFA) » pour en créer un (ex. Dépense = Débit charge / Crédit caisse).</td></tr>}
              {rules === null && <tr><td colSpan={3} className="muted">Chargement…</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="tiny muted" style={{ marginTop: 10 }}>Un type SIFA génère des écritures en partie double : chaque ligne nomme un <b>rôle métier</b> (résolu en compte + sens). Les modules comptabilisent en fournissant les montants par rôle.</p>
      </div>

      {/* Types legacy (lecture seule, débit/crédit fixe). */}
      <div className="card pad table-card">
        <div className="section-head"><h3 className="font-display">Types legacy <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>({types ? types.length : "..."})</span></h3><span className="tiny">débit/crédit fixe · lecture</span></div>
        <div className="tbl-scroll">
          <table className="tbl" style={{ minWidth: 680 }}>
            <thead><tr><th>Activité (type)</th><th>Compte débit</th><th>Compte crédit</th><th>Statut</th><th>Description</th></tr></thead>
            <tbody>
              {(types || []).map((t) => (
                <tr key={t.id}><td style={{ fontWeight: 500 }}>{t.name}</td><td>{t.debitAccount?.name || "—"}</td><td>{t.creditAccount?.name || "—"}</td><td><span className={`chip ${t.isActive ? "emerald-soft" : "ink"}`}>{t.isActive ? "actif" : "inactif"}</span></td><td className="muted">{t.description || "—"}</td></tr>
              ))}
              {types && types.length === 0 && <tr><td colSpan={5} className="muted">Aucun type legacy.</td></tr>}
              {types === null && <tr><td colSpan={5} className="muted">Chargement...</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <TypeRuleModal initial={editing} accounts={accounts} busy={busy} onSave={saveType} onClose={() => setEditing(null)} />}
    </>
  );
}

/* Modal d'édition d'un type SIFA : nom + N lignes (rôle / compte / sens). */
function TypeRuleModal({ initial, accounts, busy, onSave, onClose }) {
  const [type, setType] = React.useState(initial.type || "");
  const [lines, setLines] = React.useState(initial.lines?.length ? initial.lines : [{ role: "debit", accountId: accounts[0]?.id || "", side: "DEBIT" }]);
  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => j === i ? { ...l, [k]: v } : l));
  const addLine = () => setLines((ls) => [...ls, { role: "", accountId: accounts[0]?.id || "", side: "DEBIT" }]);
  const delLine = (i) => setLines((ls) => ls.filter((_, j) => j !== i));
  const submit = (e) => {
    e.preventDefault();
    if (!type.trim()) return;
    onSave({ type: type.trim(), lines: lines.map((l) => ({ role: l.role, accountId: Number(l.accountId), side: l.side, formula: "amount" })) });
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 640 }} onSubmit={submit}>
        <div className="modal-head"><div><h2 className="font-display">{initial.type ? "Modifier le type" : "Nouveau type (SIFA)"}</h2><p>Règles multi-lignes · partie double</p></div><button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button></div>
        <div style={{ padding: "0 4px" }}>
          <label className="field"><span>Nom du type (identifiant)</span><input value={type} onChange={(e) => setType(e.target.value)} placeholder="ex. farm_expense" required disabled={!!initial.type} /></label>
          <div style={{ marginTop: 12, marginBottom: 6, fontSize: 12, fontWeight: 600, color: "var(--ink-600)" }}>Lignes comptables</div>
          {lines.map((l, i) => (
            <div key={i} style={{ display: "flex", gap: 6, marginBottom: 8, alignItems: "center" }}>
              <input style={{ flex: 1 }} placeholder="rôle (ex. cash)" value={l.role} onChange={(e) => setLine(i, "role", e.target.value)} required />
              <Autocomplete style={{ flex: 1.4 }} value={l.accountId} onChange={(v) => setLine(i, "accountId", v)} placeholder="Compte…"
                options={accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))} />
              <select style={{ width: 96 }} value={l.side} onChange={(e) => setLine(i, "side", e.target.value)}>
                <option value="DEBIT">Débit</option><option value="CREDIT">Crédit</option>
              </select>
              {lines.length > 1 && <button type="button" className="icon-btn" onClick={() => delLine(i)}><Icon name="x" /></button>}
            </div>
          ))}
          <button type="button" className="link" onClick={addLine}><Icon name="plus" style={{ width: 13, height: 13 }} /> Ajouter une ligne</button>
          <p className="tiny muted" style={{ marginTop: 8 }}>Au moins un Débit et un Crédit. Le rôle est l'identifiant métier (ex. expense, cash) que les modules fournissent à la saisie.</p>
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-accent grad-accent" disabled={busy}>{busy ? "…" : "Enregistrer"}</button></div>
      </form>
    </div>
  );
}

/* ── Grand livre ───────────────────────────────────────────────────────── */
/* ── Approbations (gate de dépense + workflow) ─────────────────────────── */
const MODULE_LABELS = {
  farmos_expense: "Dépense FarmOS",
  payroll: "Paie (HR)",
  purchase: "Facture d'achat",
  maintenance: "Maintenance (immobilier)",
};
const apCents = (s) => { if (s == null) return 0; const [i, d = ""] = String(s).replace("-", "").split("."); const c = Number(i) * 100 + Number((d + "00").slice(0, 2)); return String(s).startsWith("-") ? -c : c; };
const apCentsText = (c) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;
// Totaux PAR devise (jamais de somme entre devises).
function totalsByCurrency(items) {
  const m = new Map();
  for (const i of items) {
    if (i.amount == null) continue;
    const label = curLabel(i.currency) || "(devise non précisée)";
    m.set(label, (m.get(label) || 0) + apCents(i.amount));
  }
  return [...m.entries()].map(([label, c]) => `${fmtExactAmount(apCentsText(c))} ${label}`);
}
const bienOf = (i) => i.maintenance ? [i.maintenance.propertyName, i.maintenance.unitName].filter(Boolean).join(" / ") : "";

function Approbations({ canMutate }) {
  const [pending, setPending] = React.useState(null);
  const [reqs, setReqs] = React.useState([]);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [detail, setDetail] = React.useState(null);
  const [sel, setSel] = React.useState(() => new Set());
  const [q, setQ] = React.useState("");
  const [mod, setMod] = React.useState("");
  const [bien, setBien] = React.useState("");
  const [minMt, setMinMt] = React.useState("");
  const [maxMt, setMaxMt] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      setError("");
      const [p, r] = await Promise.all([
        api.pendingApprovalDetails().catch(async (e) => {
          // Repli : liste brute (contrat historique) si l'endpoint enrichi est indisponible.
          const raw = await api.pendingApprovals().catch(() => { throw e; });
          return (Array.isArray(raw) ? raw : []).map((i) => ({ instanceId: i.id, entityType: i.entityType, entityId: i.entityId, currentStep: i.currentStep, submittedAt: i.createdAt, amount: null, currency: null, lines: [], history: [] }));
        }),
        api.approvalRequirements().catch(() => []),
      ]);
      setPending(Array.isArray(p) ? p : []);
      setSel(new Set());
      setReqs(Array.isArray(r) ? r : []);
    } catch (e) { setError(String(e.message || e)); setPending([]); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const approve = async (item) => {
    setBusy(true);
    try { await api.approveInstance(item.instanceId, ""); setDetail(null); await load(); }
    catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };
  const reject = async (item, reason) => {
    if (!reason) return;
    setBusy(true);
    try { await api.rejectInstance(item.instanceId, reason); setDetail(null); await load(); }
    catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  const modules = Array.from(new Set((pending || []).map((i) => i.entityType))).sort();
  const biens = Array.from(new Set((pending || []).map(bienOf).filter(Boolean))).sort();
  const filtered = (pending || []).filter((i) => {
    if (mod && i.entityType !== mod) return false;
    if (bien && bienOf(i) !== bien) return false;
    if (minMt !== "" && (i.amount == null || apCents(i.amount) < Math.round(Number(minMt) * 100))) return false;
    if (maxMt !== "" && (i.amount == null || apCents(i.amount) > Math.round(Number(maxMt) * 100))) return false;
    const t = q.trim().toLowerCase();
    if (t) {
      const hay = `${i.description || ""} ${i.entityId} ${i.reference || ""} ${i.vendor || ""} ${bienOf(i)} ${i.maintenance?.ticketTitle || ""}`.toLowerCase();
      if (!hay.includes(t)) return false;
    }
    return true;
  });
  const selected = filtered.filter((i) => sel.has(i.instanceId));
  const toggle = (id) => setSel((c) => { const n = new Set(c); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSelected = filtered.length > 0 && selected.length === filtered.length;

  const approveSelection = async () => {
    if (!selected.length) return;
    const totals = totalsByCurrency(selected);
    if (!window.confirm(`Approuver ${selected.length} dépense(s) ?\n\nTotal :\n${totals.length ? totals.join("\n") : "montants non disponibles"}`)) return;
    setBusy(true);
    const failed = [];
    for (const i of selected) {
      try { await api.approveInstance(i.instanceId, ""); }
      catch (e) { failed.push(`#${i.entityId} : ${String(e.message || e)}`); }
    }
    setBusy(false);
    await load();
    if (failed.length) setError(`${failed.length} échec(s) : ${failed.join(" ; ")}`);
  };

  // Active/désactive le gate d'approbation d'un module (comptabilisation différée).
  const toggleGate = async (sourceModule, isActive) => {
    if (!window.confirm(isActive
      ? `Activer l'approbation obligatoire pour « ${MODULE_LABELS[sourceModule] || sourceModule} » ? Les écritures seront différées jusqu'à validation.`
      : `Désactiver l'approbation pour « ${MODULE_LABELS[sourceModule] || sourceModule} » ? Les écritures seront comptabilisées directement.`)) return;
    setBusy(true);
    try {
      await api.setApprovalRequirement({ sourceModule, workflowKey: "exp_approval", isActive });
      await load();
    } catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  // Vue des 4 modules de dépense connus (état dérivé des requirements ; ignore les gates de test).
  const gateState = Object.keys(MODULE_LABELS).map((mod) => {
    const r = reqs.find((x) => x.sourceModule === mod);
    return { sourceModule: mod, isActive: !!(r && r.isActive) };
  });
  const totalsAll = totalsByCurrency(filtered);
  const tb = { minHeight: 44, minWidth: 44 };

  return (
    <>
      <PageHead eyebrow="Gate de comptabilisation" title="Approbations" action="Rafraîchir" actionIcon="bellRing" onAction={load} ghost />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}

      <div className="card pad table-card" style={{ marginBottom: 16 }}>
        <div className="section-head"><h3 className="font-display">Dépenses en attente d'approbation</h3><span className="tiny">{pending ? `${filtered.length} / ${pending.length} en attente` : "Chargement…"}</span></div>
        {pending && pending.length > 0 && (
          <div className="tiny" style={{ marginBottom: 8 }}>Total en attente par devise : <b>{totalsAll.length ? totalsAll.join(" · ") : "—"}</b></div>
        )}
        <div className="searchbar">
          <label className="search-input" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Description, fournisseur, bien, référence…" style={{ border: "none", outline: "none", background: "transparent", flex: 1, font: "inherit", color: "inherit" }} />
          </label>
          <select className="select" style={tb} value={mod} onChange={(e) => setMod(e.target.value)}>
            <option value="">Tous modules</option>
            {modules.map((m) => <option key={m} value={m}>{MODULE_LABELS[m] || m}</option>)}
          </select>
          <select className="select" style={tb} value={bien} onChange={(e) => setBien(e.target.value)}>
            <option value="">Tous biens</option>
            {biens.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <input className="select" style={{ ...tb, width: 110 }} type="number" inputMode="decimal" value={minMt} onChange={(e) => setMinMt(e.target.value)} placeholder="Montant min" />
          <input className="select" style={{ ...tb, width: 110 }} type="number" inputMode="decimal" value={maxMt} onChange={(e) => setMaxMt(e.target.value)} placeholder="Montant max" />
          {canMutate && <button className="btn btn-accent grad-accent" style={tb} disabled={busy || !selected.length} onClick={approveSelection}>Approuver la sélection ({selected.length})</button>}
        </div>
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 860 }}>
            <thead><tr>
              {canMutate && <th style={{ width: 48, padding: 0 }}><label className="chk-hit"><input type="checkbox" aria-label="Tout sélectionner" checked={allSelected} onChange={() => setSel(allSelected ? new Set() : new Set(filtered.map((i) => i.instanceId)))} /></label></th>}
              <th>Soumis le</th><th>Module</th><th>Description</th><th>Bien / Unité</th><th className="r">Montant</th><th>Étape</th><th className="r">Action</th></tr></thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.instanceId} style={{ cursor: "pointer" }} onClick={() => setDetail(i)}>
                  {canMutate && <td style={{ padding: 0 }} onClick={(e) => e.stopPropagation()}><label className="chk-hit"><input type="checkbox" aria-label={`Sélectionner ${i.entityId}`} checked={sel.has(i.instanceId)} onChange={() => toggle(i.instanceId)} /></label></td>}
                  <td>{fmtDate(i.submittedAt, "")}</td>
                  <td><span className="chip">{MODULE_LABELS[i.entityType] || i.entityType}</span><div className="muted tiny">#{i.entityId}</div></td>
                  <td style={{ fontVariantNumeric: "normal", maxWidth: 280 }}>{i.description || <span className="muted">Détail non disponible</span>}{i.vendor ? <div className="muted tiny">{i.vendor}</div> : null}</td>
                  <td style={{ fontVariantNumeric: "normal" }}>{bienOf(i) || "—"}{i.maintenance ? <div className="muted tiny">Ticket #{i.maintenance.ticketId}</div> : null}</td>
                  <td className="r">{moneyExact(i.amount, i.currency)}</td>
                  <td>étape {Number(i.currentStep) + 1}</td>
                  <td className="r" onClick={(e) => e.stopPropagation()}>
                    <button className="btn-sm" style={tb} onClick={() => setDetail(i)}>Détail</button>
                  </td>
                </tr>
              ))}
              {pending && pending.length > 0 && filtered.length === 0 && <tr><td colSpan={8} className="muted">Aucun élément ne correspond aux filtres.</td></tr>}
              {pending && pending.length === 0 && <tr><td colSpan={8} className="muted">Aucune dépense en attente.</td></tr>}
              {pending === null && <tr><td colSpan={8} className="muted">Chargement…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {detail && <PendingDetailModal item={detail} canMutate={canMutate} busy={busy} onApprove={approve} onReject={reject} onClose={() => setDetail(null)} />}

      <div className="card pad table-card">
        <div className="section-head"><h3 className="font-display">Modules sous approbation obligatoire</h3><span className="tiny">Gate de comptabilisation différée</span></div>
        <div className="tbl-scroll">
          <table className="tbl" style={{ minWidth: 480 }}>
            <thead><tr><th>Module de dépense</th><th>Statut</th><th className="r">Action</th></tr></thead>
            <tbody>
              {gateState.map((g) => (
                <tr key={g.sourceModule}>
                  <td>{MODULE_LABELS[g.sourceModule]}</td>
                  <td>{g.isActive ? <span className="chip pos">actif</span> : <span className="chip">inactif</span>}</td>
                  <td className="r">
                    {canMutate
                      ? <button className={`btn-sm ${g.isActive ? "" : "grad-accent"}`} disabled={busy} onClick={() => toggleGate(g.sourceModule, !g.isActive)}>{g.isActive ? "Désactiver" : "Activer"}</button>
                      : <span className="muted tiny">lecture seule</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="tiny muted" style={{ marginTop: 10 }}>Gate actif = toute écriture du module est différée (mise en attente) jusqu'à approbation du workflow, puis comptabilisée. Gate inactif = comptabilisation directe.</p>
      </div>
    </>
  );
}

function GrandLivre({ curFilter, dateRange }) {
  const [allEntries, setAllEntries] = React.useState(null); // null = chargement
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [reverseId, setReverseId] = React.useState(null); // id de l'écriture à contre-passer (ouvre le modal)
  const [openId, setOpenId] = React.useState(null);
  const [total, setTotal] = React.useState(0); // nb total d'écritures (côté serveur) pour « Afficher plus »
  const [loading, setLoading] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [module, setModule] = React.useState("");
  const [statut, setStatut] = React.useState("");
  const [minMt, setMinMt] = React.useState("");
  const [maxMt, setMaxMt] = React.useState("");
  const PAGE = 20;

  // Pagination + filtres CÔTÉ SERVEUR (SQL) : on ne charge que PAGE lignes à la fois,
  // filtrées sur tout le dataset (pas seulement la page affichée).
  const params = React.useMemo(() => ({
    startDate: dateRange?.from || undefined,
    endDate: dateRange?.to || undefined,
    q: q.trim() || undefined,
    currencyCode: curFilter || undefined,
    sourceModule: module || undefined,
    status: statut || undefined,
    minAmount: minMt === "" ? undefined : Number(minMt),
    maxAmount: maxMt === "" ? undefined : Number(maxMt),
  }), [dateRange?.from, dateRange?.to, q, curFilter, module, statut, minMt, maxMt]);

  // Récupère une page. reset=true remplace la liste (changement de filtre) ; sinon append.
  const fetchPage = React.useCallback(async (offset, reset) => {
    setLoading(true);
    try {
      setError("");
      const res = await api.ledgerEntries({ ...params, limit: PAGE, offset, paged: 1 });
      const data = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      setTotal(Number(res?.total ?? data.length));
      setAllEntries((cur) => reset || cur === null ? data : [...cur, ...data]);
    } catch (e) {
      setError(String(e.message || e));
      if (reset) setAllEntries([]);
    } finally { setLoading(false); }
  }, [params]);

  // Rechargement (page 0) à chaque changement de filtre, avec un léger debounce pour la recherche.
  React.useEffect(() => {
    const t = setTimeout(() => fetchPage(0, true), 250);
    return () => clearTimeout(t);
  }, [fetchPage]);

  const load = React.useCallback(() => fetchPage(0, true), [fetchPage]);
  const loadMore = () => fetchPage(allEntries?.length || 0, false);

  const entries = allEntries; // déjà filtré/paginé côté serveur
  const modules = React.useMemo(
    () => Array.from(new Set((allEntries || []).map((e) => e.sourceModule).filter(Boolean))).sort(),
    [allEntries]
  );

  const reverse = async ({ reason }) => {
    if (!reason || !reverseId) return;
    setBusy(true);
    try {
      const res = await api.reverseEntry(reverseId, reason);
      // MAJ locale (pas de rechargement des ~1000 lignes → évite le freeze UI après submit) :
      // l'écriture originale devient « contre-passée » (badge + bouton masqué). La ligne de
      // contre-passation apparaîtra au prochain « Rafraîchir ».
      const revId = res?.reversalEntryId ?? null;
      setAllEntries((cur) => (cur || []).map((e) =>
        e.id === reverseId ? { ...e, status: "reversed", reversedById: revId, reason } : e));
      setReverseId(null);
    }
    catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  const hasFilter = !!(q.trim() || curFilter || module || statut || minMt !== "" || maxMt !== "");

  // Pas encore d'écriture moderne (ou API indispo) : ne pas afficher de démo comptable.
  // (Uniquement si AUCUN filtre actif : un filtre qui ne matche rien doit garder la barre de filtres.)
  if (allEntries && allEntries.length === 0 && !hasFilter) {
    return (
      <>
        <PageHead eyebrow="Détail par compte" title="Grand livre" ghost />
        {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}><b>API grand livre indisponible.</b> <span className="tiny">{error}</span></div>}
        <EmptyState title="Aucune écriture au grand livre" detail="Le journal des écritures affichera uniquement les écritures postées dans `/ledger`." action="Rafraîchir" onAction={load} icon="scrollText" />
      </>
    );
  }

  const fmt = (v) => nf.format(Number(v || 0));
  return (
    <>
      <PageHead eyebrow="Partie double · écritures réelles" title="Grand livre" />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}
      <div className="card pad table-card">
        <div className="section-head"><h3 className="font-display">Journal des écritures</h3><span className="tiny">{entries ? `${entries.length} / ${total} écriture(s)` : "Chargement…"}</span></div>
        <div className="searchbar">
          <label className="search-input" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un libellé, une pièce…"
              style={{ border: "none", outline: "none", background: "transparent", flex: 1, font: "inherit", color: "inherit" }} />
          </label>
          <select className="select" value={module} onChange={(e) => setModule(e.target.value)}>
            <option value="">Tous modules</option>
            {modules.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select className="select" value={statut} onChange={(e) => setStatut(e.target.value)}>
            <option value="">Tous statuts</option>
            <option value="posted">posted</option>
            <option value="pending">pending</option>
            <option value="reversed">reversed (contre-passée)</option>
          </select>
          <input className="select" type="number" inputMode="decimal" value={minMt} onChange={(e) => setMinMt(e.target.value)} placeholder="Montant min" style={{ width: 120 }} />
          <input className="select" type="number" inputMode="decimal" value={maxMt} onChange={(e) => setMaxMt(e.target.value)} placeholder="Montant max" style={{ width: 120 }} />
          <PageAction action="Rafraîchir" actionIcon="download" onAction={load} ghost />
        </div>
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 720 }}>
            <thead><tr><th>Date</th><th>Pièce</th><th>Libellé</th><th>Module</th><th className="r">Débit</th><th className="r">Crédit</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              {(entries || []).map((e) => (
                <tr key={e.id} style={{ cursor: "pointer", ...(e.reversalOfId ? { opacity: 0.6 } : {}) }} onClick={() => setOpenId(e.id)} title="Voir le détail">
                  <td>{fmtDate(e.date, "")}</td>
                  <td className="muted">{e.reference || `#${e.id}`}</td>
                  <td style={{ fontVariantNumeric: "normal" }}>{readableParticulars(e.particulars)}</td>
                  <td><span className="chip">{e.sourceModule || "—"}</span></td>
                  <td className="r pos">{fmt(e.totalDebit)} {e.currencyCode || CUR}</td>
                  <td className="r neg">{fmt(e.totalCredit)} {e.currencyCode || CUR}</td>
                  <td>{e.reversalOfId ? <span className="chip">contre-passation</span> : e.reversedById ? <span className="chip">contre-passée</span> : <span className="chip pos">{e.status}</span>}</td>
                  <td className="r" onClick={(ev) => ev.stopPropagation()}>{!e.reversalOfId && !e.reversedById && <button className="navlink" style={{ minHeight: 44, minWidth: 44 }} disabled={busy} onClick={() => setReverseId(e.id)} title="Contre-passer"><Icon name="gitCompare" /></button>}</td>
                </tr>
              ))}
              {entries === null && <tr><td colSpan={8} className="muted">Chargement…</td></tr>}
              {entries && entries.length === 0 && <tr><td colSpan={8} className="muted">Aucune écriture ne correspond aux filtres.</td></tr>}
            </tbody>
          </table>
        </div>
        {entries && entries.length < total && (
          <div className="section-head" style={{ justifyContent: "center", marginTop: 8 }}>
            <button className="btn btn-ghost" disabled={loading} onClick={loadMore}>{loading ? "Chargement…" : `Afficher plus (${total - entries.length} restantes)`}</button>
          </div>
        )}
      </div>
      {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
      {reverseId != null && (
        <FormModal
          title="Contre-passer l'écriture"
          subtitle={`Pièce #${reverseId} · partie double`}
          fields={[{ key: "reason", label: "Motif de la contre-passation", type: "textarea", required: true }]}
          submitLabel="Contre-passer"
          busy={busy}
          onSubmit={reverse}
          onClose={() => setReverseId(null)}
        />
      )}
    </>
  );
}

/* ── Plan comptable ────────────────────────────────────────────────────── */
function Plan({ accounts, hasClearing, trialBalance, incomeStatement, balanceSheet, canMutate, onNew }) {
  // SIFA : pas de melange de devises. On affiche les totaux par devise.
  const assetsCur = balanceSheet?.assetsByCurrency || [];
  const liabCur = balanceSheet?.liabilitiesByCurrency || [];
  const revCur = incomeStatement?.revenueByCurrency || [];
  const expCur = incomeStatement?.expenseByCurrency || incomeStatement?.expensesByCurrency || [];
  const page = usePaginated(accounts || [], 20, (accounts || []).length);
  const [acct, setAcct] = React.useState(null);
  return (
    <>
      <PageHead eyebrow="SYSCOHADA · OHADA" title="Plan comptable" />
      {acct && <AccountLedgerModal accountId={acct.id} title={acct.name} currencyCode={acct.cur} onClose={() => setAcct(null)} />}
      <div className="g4 kpis" style={{ marginBottom: 18 }}>
        <Mini label="Actif" value={<ByCur list={assetsCur} />} />
        <Mini label="Passif" value={<ByCur list={liabCur} />} />
        <Mini label="Produits (cumul)" value={<ByCur list={revCur} />} valueClass="pos" />
        <Mini label="Charges (cumul)" value={<ByCur list={expCur} />} valueClass="neg" />
      </div>
      <div className="searchbar"><PageAction action="Nouveau compte" onAction={onNew} disabled={!canMutate} /></div>
      {hasClearing && <ExchangeClearingLine style={{ marginBottom: 12 }} />}
      <div className="card pad table-card">
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 560 }}>
            <thead><tr><th>Compte</th><th>Intitulé</th><th>Type</th><th className="r">Solde</th></tr></thead>
            <tbody>
              {page.shown.map((a) => (
                <tr key={`${a.id}-${a.currencyId ?? "x"}`} style={{ cursor: "pointer" }} title="Voir les écritures du compte" onClick={() => setAcct({ id: a.id, name: accountLabel(a), cur: a.currencyCode || "" })}><td style={{ fontWeight: 500 }}>{a.code || a.id}</td><td style={{ fontVariantNumeric: "normal" }}>{accountLabel(a)}</td><td><span className="chip ink">{accountType(a)}</span></td><td className={`r ${Number(a.balance || 0) >= 0 ? "pos" : "neg"}`}>{mc(Number(a.balance || 0), a)}</td></tr>
              ))}
              {(!accounts || accounts.length === 0) && <tr><td colSpan={4} className="muted">Aucun sous-compte réel disponible.</td></tr>}
            </tbody>
            <tfoot>
              <tr><td colSpan={3}>Balance</td><td className="r">{trialBalance?.match ? "équilibrée" : "à vérifier"}</td></tr>
              {(trialBalance?.byCurrency || []).map((c) => (
                <tr key={`tb-${c.currencyId ?? "x"}`}><td colSpan={3} className="muted">Débit / Crédit ({c.currencyCode || "—"})</td><td className="r">{nf.format(Number(c.totalDebit || 0))} / {nf.format(Math.abs(Number(c.totalCredit || 0)))}</td></tr>
              ))}
            </tfoot>
          </table>
        </div>
        <ShowMore page={page} />
        <p className="tiny" style={{ marginTop: 10 }}>{accounts?.length || 0} ligne(s) (sous-compte × devise) connectées à l'API.</p>
      </div>
    </>
  );
}

/* Additionne plusieurs listes "par devise" en restant separe par devise (SIFA). */
function sumByCurrency(...lists) {
  const map = new Map();
  lists.forEach((list) => (list || []).forEach((c) => {
    const k = String(c.currencyId ?? "null");
    const acc = map.get(k) || { currencyId: c.currencyId, currencyCode: c.currencyCode, total: 0 };
    acc.total += Number(c.total || 0);
    map.set(k, acc);
  }));
  return [...map.values()];
}

/* Resultat net par devise = produits − charges, devise par devise (SIFA, pas de conversion). */
function netByCurrency(revByCur, expByCur) {
  const map = new Map();
  (revByCur || []).forEach((c) => map.set(String(c.currencyId ?? "null"), { currencyId: c.currencyId, currencyCode: c.currencyCode, total: Number(c.total || 0) }));
  (expByCur || []).forEach((c) => {
    const k = String(c.currencyId ?? "null");
    const acc = map.get(k) || { currencyId: c.currencyId, currencyCode: c.currencyCode, total: 0 };
    acc.total -= Number(c.total || 0);
    map.set(k, acc);
  });
  return [...map.values()];
}

/* Totaux par devise (SIFA — jamais de conversion). Affiche une valeur par devise. */
function ByCur({ list }) {
  const arr = (list || []).filter((c) => Number(c.total || 0) !== 0);
  if (arr.length === 0) return <>{nf.format(0)} {CUR}</>;
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", lineHeight: 1.2 }}>
      {arr.map((c) => <span key={c.currencyId ?? "x"}>{nf.format(Number(c.total || 0))} {c.currencyCode || CUR}</span>)}
    </span>
  );
}

/* Regroupe des comptes (balance + devise par ligne) en totaux par devise,
   au format attendu par <ByCur>. SIFA : aucune conversion, une valeur par devise.
   pick = fonction qui extrait le montant signé d'un compte (défaut: balanceOf). */
function accBalByCur(rows, pick = balanceOf) {
  const map = new Map();
  (rows || []).forEach((a) => {
    const k = String(a.currencyId ?? "null");
    const acc = map.get(k) || { currencyId: a.currencyId ?? null, currencyCode: a.currencyCode || null, total: 0 };
    acc.total += Number(pick(a) || 0);
    map.set(k, acc);
  });
  return [...map.values()];
}

/* ── Tiers ─────────────────────────────────────────────────────────────── */
function Tiers({ accounts = [] }) {
  const [acct, setAcct] = React.useState(null);
  const receivables = accounts.filter(isReceivableAccount);
  const payables = accounts.filter(isPayableAccount);
  const rows = [...receivables.map((a) => ({ ...a, family: "Créance" })), ...payables.map((a) => ({ ...a, family: "Dette" }))];
  const page = usePaginated(rows, 20, rows.length);
  // Totaux par devise (SIFA) : créances = soldes débiteurs, dettes = soldes créditeurs.
  const receivableByCur = accBalByCur(receivables, (a) => Math.max(0, balanceOf(a)));
  const payableByCur = accBalByCur(payables, (a) => Math.abs(Math.min(0, balanceOf(a))));
  if (rows.length) {
    return (
      <>
        <PageHead eyebrow="Comptes auxiliaires" title="Tiers — clients & fournisseurs" />
        <div className="g4 kpis" style={{ marginBottom: 18 }}>
          <Mini label="Créances clients" value={<ByCur list={receivableByCur} />} valueClass="pos" />
          <Mini label="Dettes fournisseurs" value={<ByCur list={payableByCur} />} valueClass="neg" />
          <Mini label="Comptes clients" value={receivables.length} />
          <Mini label="Comptes fournisseurs" value={payables.length} />
        </div>
        <div className="card pad table-card">
          <div className="section-head"><h3 className="font-display">Soldes auxiliaires</h3><span className="tiny">Depuis le ledger</span></div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 620 }}>
              <thead><tr><th>Compte</th><th>Famille</th><th>Type</th><th className="r">Solde</th></tr></thead>
              <tbody>{page.shown.map((a) => <tr key={`${a.family}-${a.id}-${a.currencyId ?? "x"}`} style={{ cursor: "pointer" }} title="Voir les écritures du compte" onClick={() => setAcct({ id: a.id, name: accountLabel(a), cur: a.currencyCode || "" })}><td style={{ fontWeight: 500 }}>{accountLabel(a)}</td><td><span className="chip ink">{a.family}</span></td><td>{accountType(a)}</td><td className={`r ${balanceOf(a) >= 0 ? "pos" : "neg"}`}>{mc(balanceOf(a), a)}</td></tr>)}</tbody>
            </table>
          </div>
          <ShowMore page={page} />
        </div>
      {acct && <AccountLedgerModal accountId={acct.id} title={acct.name} currencyCode={acct.cur} onClose={() => setAcct(null)} />}
      </>
    );
  }
  return (
    <>
      <PageHead eyebrow="Comptes auxiliaires" title="Tiers — clients & fournisseurs" />
      <EmptyState title="Aucun compte tiers mouvementé" detail="Connecté au grand livre : les créances (clients) et dettes (fournisseurs) s'afficheront dès qu'un sous-compte de tiers aura des écritures." icon="contact" />
    </>
  );
}

/* ── Change (échange de devise — modèle bancaire) ──────────────────────────
   Une opération enregistre les VRAIS montants des deux côtés (devise vendue /
   devise reçue) + le taux réel + des frais optionnels. Aucune conversion estimée :
   le backend pose 2-3 écritures liées via un sous-compte « Compte de change ». */
function curCode(currencies, id) {
  const c = (currencies || []).find((x) => (x.currencyId ?? x.id) === Number(id));
  return c ? (cleanCurrencySymbol(c) || c.currencyCode || "") : "";
}
function Change({ accounts = [], currencies = [], canMutate }) {
  const [rows, setRows] = React.useState(null);
  const [showNew, setShowNew] = React.useState(false);
  const [openEx, setOpenEx] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  // Liste complete des sous-comptes (y compris ceux sans ecriture, absents des
  // balances) pour alimenter les selecteurs du modal — ex. compte de frais de change.
  const [allAccounts, setAllAccounts] = React.useState(null);

  const load = React.useCallback(() => {
    api.exchanges().then((r) => setRows(asArray(r, "exchanges"))).catch(() => setRows([]));
  }, []);
  React.useEffect(() => load(), [load]);
  React.useEffect(() => {
    api.accounts().then((r) => setAllAccounts(asArray(r, "getAllAccount"))).catch(() => setAllAccounts(null));
  }, []);
  // Comptes pour les selecteurs : liste complete si dispo, sinon repli sur les balances.
  const modalAccounts = (allAccounts && allAccounts.length) ? allAccounts : accounts;

  async function create(form) {
    setBusy(true); setError("");
    try {
      await api.createExchange(form);
      setShowNew(false); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  }
  async function reverse(id) {
    const reason = window.prompt("Motif d'annulation de cet échange ?");
    if (!reason) return;
    try { await api.reverseExchange(id, reason); load(); }
    catch (err) { notify(err.message || String(err)); }
  }

  const list = rows || [];
  const posted = list.filter((r) => r.status !== "reversed");
  const code = (id) => curCode(currencies, id);

  return (
    <>
      <PageHead eyebrow="Trésorerie · multi-devises" title="Change (devises)"
        action={canMutate ? "Nouvel échange" : undefined} onAction={() => setShowNew(true)} disabled={!canMutate} />
      <Note icon="lightbulb">
        Comme une banque : on enregistre les <strong>montants réels des deux côtés</strong> (devise vendue → devise reçue),
        le <strong>taux réel</strong> et les <strong>frais</strong>. Aucune valeur n'est estimée.
      </Note>
      <div className="g3" style={{ margin: "14px 0 18px" }}>
        <Mini label="Échanges" value={posted.length} />
        <Mini label="Annulés" value={list.length - posted.length} tone={list.length - posted.length ? "warn" : undefined} />
        <Mini label="Source" value="Ledger" tone="info" />
      </div>
      <ExchangeClearingLine key={`clr-${list.length}-${posted.length}`} style={{ marginBottom: 14 }} />
      {rows === null ? (
        <div className="card pad muted">Chargement…</div>
      ) : list.length === 0 ? (
        <EmptyState title="Aucun échange de devise" detail="Enregistrez un achat/vente de devise (ex. USD → CDF) : les deux montants réels, le taux et les frais seront comptabilisés." icon="landmark"
          action={canMutate ? "Nouvel échange" : undefined} onAction={() => setShowNew(true)} />
      ) : (
        <div className="card pad table-card">
          <div className="section-head"><h3 className="font-display">Opérations de change</h3><span className="tiny">Montants réels des deux côtés</span></div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 720 }}>
              <thead><tr><th>Date</th><th>Réf.</th><th className="r">Vendu</th><th></th><th className="r">Reçu</th><th className="r">Taux</th><th className="r">Frais</th><th>État</th><th></th></tr></thead>
              <tbody>{list.map((r) => (
                <tr key={r.id} onClick={() => setOpenEx(r)} title="Voir le détail" style={{ cursor: "pointer", ...(r.status === "reversed" ? { opacity: 0.5, textDecoration: "line-through" } : {}) }}>
                  <td>{fmtDate(r.date, "")}</td>
                  <td>{r.reference || r.note || "—"}</td>
                  <td className="r neg">{nf.format(Number(r.fromAmount || 0))} <span className="chip">{code(r.fromCurrencyId)}</span></td>
                  <td style={{ color: "var(--ink-500)" }}>→</td>
                  <td className="r pos">{nf.format(Number(r.toAmount || 0))} <span className="chip">{code(r.toCurrencyId)}</span></td>
                  <td className="r">{Number(r.rate || 0).toLocaleString("fr-FR", { maximumFractionDigits: 6 })}</td>
                  <td className="r">{Number(r.feeAmount || 0) > 0 ? `${nf.format(Number(r.feeAmount))} ${code(r.fromCurrencyId)}` : "—"}</td>
                  <td>{r.status === "reversed" ? <span className="chip">annulé</span> : <span className="chip" style={{ background: "var(--blue-100)", color: "var(--blue-600)" }}>comptabilisé</span>}</td>
                  <td onClick={(ev) => ev.stopPropagation()}>{canMutate && r.status !== "reversed" && <button className="btn btn-ghost" style={{ padding: "4px 8px", fontSize: 12, minHeight: 44 }} onClick={() => reverse(r.id)}>Annuler</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
      {openEx && <ExchangeDetailModal exchange={openEx} code={code} onClose={() => setOpenEx(null)} />}
      {showNew && <ExchangeModal accounts={modalAccounts} currencies={currencies} exchanges={list} busy={busy} error={error}
        onSave={create} onClose={() => setShowNew(false)} />}
    </>
  );
}

/* Modal d'échange : saisie flexible (montant reçu OU taux), frais optionnels.
   Devise déduite du sous-compte si renseignée, sinon sélecteur de devise. */
function ExchangeModal({ accounts, currencies, exchanges, busy, error, onSave, onClose }) {
  const acctOpts = (accounts || []).map((a) => ({ value: String(a.id), label: `${accountLabel(a)}${a.currencyCode ? " · " + a.currencyCode : ""}` }));
  const curOpts = (currencies || []).map((c) => ({ value: String(c.currencyId ?? c.id), label: cleanCurrencySymbol(c) || c.currencyName || c.currencyCode }));
  // Pont de change = clearing/virement (exclut les comptes de frais).
  const exchangeAccts = (accounts || []).filter((a) => /clearing|virement|compte de change/i.test(accountText(a)));
  const feeAccts = (accounts || []).filter((a) => /frais|fee/i.test(accountText(a)));

  // Référence générée automatiquement : CHG-AAAA-MM-NNN (N = séquence du mois).
  const autoRef = React.useMemo(() => {
    const d = new Date();
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const prefix = `CHG-${ym}-`;
    const max = (exchanges || []).reduce((m, r) => {
      const ref = String(r.reference || "");
      if (!ref.startsWith(prefix)) return m;
      const n = parseInt(ref.slice(prefix.length), 10);
      return Number.isFinite(n) && n > m ? n : m;
    }, 0);
    return `${prefix}${String(max + 1).padStart(3, "0")}`;
  }, [exchanges]);

  const [f, setF] = React.useState({
    date: new Date().toISOString().slice(0, 10), reference: autoRef, note: "",
    fromCurrencyId: "", fromAccountId: "", fromAmount: "",
    toCurrencyId: "", toAccountId: "", mode: "amount", toAmount: "", rate: "",
    feeAmount: "", feeAccountId: feeAccts[0] ? String(feeAccts[0].id) : "",
    fromExchangeAccountId: exchangeAccts[0] ? String(exchangeAccts[0].id) : "",
    toExchangeAccountId: exchangeAccts[0] ? String(exchangeAccts[0].id) : "",
  });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  // Devise auto depuis le sous-compte choisi (si l'API la fournit).
  const acctCur = (id) => { const a = (accounts || []).find((x) => String(x.id) === String(id)); return a && a.currencyId != null ? String(a.currencyId) : ""; };

  const from = Number(f.fromAmount) || 0;
  const rate = Number(f.rate) || 0;
  const toAmt = Number(f.toAmount) || 0;
  // Aperçu live : le 3ᵉ champ déduit (mêmes règles que le backend).
  const previewTo = f.mode === "amount" ? toAmt : (from > 0 && rate > 0 ? from * rate : 0);
  const previewRate = f.mode === "amount" ? (from > 0 && toAmt > 0 ? toAmt / from : 0) : rate;
  const fromCode = curCode(currencies, f.fromCurrencyId) || "?";
  const toCode = curCode(currencies, f.toCurrencyId) || "?";

  function submit(e) {
    e.preventDefault();
    const body = {
      date: new Date(f.date).toISOString(),
      reference: f.reference || undefined, note: f.note || undefined,
      fromCurrencyId: Number(f.fromCurrencyId), fromAccountId: Number(f.fromAccountId), fromAmount: from,
      toCurrencyId: Number(f.toCurrencyId), toAccountId: Number(f.toAccountId),
      fromExchangeAccountId: Number(f.fromExchangeAccountId), toExchangeAccountId: Number(f.toExchangeAccountId),
    };
    if (f.mode === "amount") body.toAmount = toAmt; else body.rate = rate;
    if (Number(f.feeAmount) > 0) { body.feeAmount = Number(f.feeAmount); body.feeAccountId = Number(f.feeAccountId); }
    onSave(body);
  }
  const valid = f.fromCurrencyId && f.toCurrencyId && f.fromCurrencyId !== f.toCurrencyId
    && f.fromAccountId && f.toAccountId && from > 0 && f.fromExchangeAccountId && f.toExchangeAccountId
    && (f.mode === "amount" ? toAmt > 0 : rate > 0)
    && (!(Number(f.feeAmount) > 0) || f.feeAccountId);

  const Field = ({ label, children }) => <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--ink-700)" }}>{label}<div style={{ marginTop: 4 }}>{children}</div></label>;
  const inp = { width: "100%", padding: "7px 9px", borderRadius: 6, border: "1px solid var(--border-1, #d8d5cc)", fontSize: 13 };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 680 }} onSubmit={submit}>
        <div className="modal-head"><div><h2 className="font-display">Nouvel échange de devise</h2><p>Vrais montants des deux côtés · taux réel</p></div><button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button></div>
        <div className="modal-body" style={{ display: "grid", gap: 12 }}>
          <div className="g2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Field label="Date"><input type="date" style={inp} value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
            <Field label="Référence (auto)"><input style={{ ...inp, background: "var(--ink-50, #f4f3ef)", color: "var(--ink-500)" }} value={f.reference} readOnly title="Référence générée automatiquement" /></Field>
          </div>

          <div style={{ fontWeight: 700, fontSize: 12, color: "var(--ink-600)", textTransform: "uppercase", letterSpacing: 0.4 }}>Devise vendue (sortie)</div>
          <div className="g2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Field label="Compte source"><Autocomplete value={f.fromAccountId} options={acctOpts} placeholder="Caisse/banque…" onChange={(v) => setF((s) => ({ ...s, fromAccountId: v, fromCurrencyId: acctCur(v) || s.fromCurrencyId }))} /></Field>
            <Field label="Devise"><Autocomplete value={f.fromCurrencyId} options={curOpts} placeholder="USD…" onChange={(v) => set("fromCurrencyId", v)} /></Field>
            <Field label="Montant sorti"><input type="number" step="0.01" min="0" style={inp} value={f.fromAmount} onChange={(e) => set("fromAmount", e.target.value)} /></Field>
          </div>

          <div style={{ fontWeight: 700, fontSize: 12, color: "var(--ink-600)", textTransform: "uppercase", letterSpacing: 0.4 }}>Devise reçue (entrée)</div>
          <div className="g2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Field label="Compte cible"><Autocomplete value={f.toAccountId} options={acctOpts} placeholder="Caisse/banque…" onChange={(v) => setF((s) => ({ ...s, toAccountId: v, toCurrencyId: acctCur(v) || s.toCurrencyId }))} /></Field>
            <Field label="Devise"><Autocomplete value={f.toCurrencyId} options={curOpts} placeholder="CDF…" onChange={(v) => set("toCurrencyId", v)} /></Field>
          </div>
          <div className="segtabs" style={{ display: "inline-flex", gap: 4 }}>
            <button type="button" className={`segtab ${f.mode === "amount" ? "active grad-accent" : ""}`} onClick={() => set("mode", "amount")}>Montant reçu</button>
            <button type="button" className={`segtab ${f.mode === "rate" ? "active grad-accent" : ""}`} onClick={() => set("mode", "rate")}>Taux</button>
          </div>
          <div className="g2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {f.mode === "amount"
              ? <Field label={`Montant reçu (${toCode})`}><input type="number" step="0.01" min="0" style={inp} value={f.toAmount} onChange={(e) => set("toAmount", e.target.value)} /></Field>
              : <Field label={`Taux (1 ${fromCode} = ? ${toCode})`}><input type="number" step="0.000001" min="0" style={inp} value={f.rate} onChange={(e) => set("rate", e.target.value)} /></Field>}
            <div style={{ alignSelf: "end", fontSize: 12.5, color: "var(--ink-600)", padding: "7px 0" }}>
              {from > 0 && (previewTo > 0) ? <>≈ <strong>{nf.format(previewTo)} {toCode}</strong> · taux <strong>{previewRate.toLocaleString("fr-FR", { maximumFractionDigits: 6 })}</strong></> : "Aperçu après saisie"}
            </div>
          </div>

          <div style={{ fontWeight: 700, fontSize: 12, color: "var(--ink-600)", textTransform: "uppercase", letterSpacing: 0.4 }}>Frais (optionnel)</div>
          <div className="g2" style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
            <Field label={`Frais (${fromCode})`}><input type="number" step="0.01" min="0" style={inp} value={f.feeAmount} onChange={(e) => set("feeAmount", e.target.value)} /></Field>
            <Field label="Compte de frais"><Autocomplete value={f.feeAccountId} options={acctOpts} placeholder={feeAccts[0] ? "Frais de change…" : "Compte de charge…"} onChange={(v) => set("feeAccountId", v)} /></Field>
          </div>

          <details>
            <summary style={{ cursor: "pointer", fontSize: 12.5, color: "var(--ink-600)" }}>Comptes de change (pont)</summary>
            <div className="g2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 8 }}>
              <Field label="Compte de change (source)"><Autocomplete value={f.fromExchangeAccountId} options={acctOpts} onChange={(v) => set("fromExchangeAccountId", v)} /></Field>
              <Field label="Compte de change (cible)"><Autocomplete value={f.toExchangeAccountId} options={acctOpts} onChange={(v) => set("toExchangeAccountId", v)} /></Field>
            </div>
          </details>

          {f.fromCurrencyId && f.fromCurrencyId === f.toCurrencyId && <div className="note" style={{ color: "var(--danger-600, #b4232a)" }}>Les devises source et cible doivent être différentes.</div>}
          {error && <div className="note" style={{ color: "var(--danger-600, #b4232a)" }}>{error}</div>}
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-accent grad-accent" disabled={busy || !valid}>{busy ? "Enregistrement…" : "Comptabiliser l'échange"}</button></div>
      </form>
    </div>
  );
}

/* ── Trésorerie : caisse centrale / sous-caisses / banque & mobile money ───
   Source : GET /ledger/treasury-accounts. Soldes PAR DEVISE (chaîne exacte du
   serveur, jamais additionnés entre devises, jamais convertis ni arrondis). */
const TREASURY_MODULES = [["domus", "Domus"], ["batipro", "BâtiPro"], ["farmos", "FarmOS"], ["hr", "RH"], ["kodatill", "KodaTill"]];
const MODULE_LABEL = Object.fromEntries(TREASURY_MODULES);
// Sous-caisse d'activite = affectee a une activite, ou nommee « Caisse <activite> ».
// Les autres caisses (Caisse principale historique, caisse d'un intervenant, caisse chantier) ne sont pas des sous-caisses.
const foldName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
const ACTIVITY_CASH_NAMES = new Set(TREASURY_MODULES.map(([, l]) => foldName(`Caisse ${l}`)));
const isActivityCash = (a) => (a.routes || []).length > 0 || ACTIVITY_CASH_NAMES.has(foldName(a.name));
// Message lisible depuis « API 400 Bad Request - {"message":...} ».
function apiMsg(err) {
  const raw = String((err && err.message) || err || "");
  const i = raw.indexOf("{");
  if (i >= 0) {
    try { const j = JSON.parse(raw.slice(i)); const m = Array.isArray(j.message) ? j.message.join(" ; ") : j.message; if (m) return String(m); } catch { /* texte brut */ }
  }
  if (/API 403/.test(raw)) return "Action refusée : permission insuffisante.";
  return raw.replace(/^API \d+ [^-]*- ?/, "") || "Erreur inattendue.";
}
const AMOUNT_RE = /^\d+([.,]\d{1,2})?$/;
const toCents = (s) => { const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s ?? "0").trim()); if (!m) return 0n; const c = BigInt(m[2]) * 100n + BigInt(((m[3] || "") + "00").slice(0, 2)); return m[1] ? -c : c; };
const fromCents = (c) => { const neg = c < 0n; const a = neg ? -c : c; return `${neg ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`; };
// Mise en forme sans arrondi : séparateur de milliers + 2 décimales exactes de la chaîne.
function fmtExact(s) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s ?? "0").trim());
  if (!m) return String(s ?? "0");
  return `${m[1]}${m[2].replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${((m[3] || "") + "00").slice(0, 2)}`;
}
const balCode = (b) => b.code || b.currencyCode || b.symbol || b.currencySymbol || "?";
function BalLines({ list }) {
  const rows = (list || []).filter((b) => b.currencyId == null
    ? toCents(b.balance) !== 0n
    : (toCents(b.balance) !== 0n || toCents(b.totalDebit) !== 0n || toCents(b.totalCredit) !== 0n));
  if (!rows.length) return <span className="muted tiny">Aucun mouvement</span>;
  return (
    <div style={{ display: "grid", gap: 2 }}>
      {rows.map((b, i) => (
        <div key={`${b.currencyId ?? "x"}-${i}`} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 15 }}>
          <span className="chip">{balCode(b)}</span>
          <span className={`num ${toCents(b.balance) < 0n ? "neg" : "pos"}`} style={{ fontWeight: 600 }}>{fmtExact(b.balance)}</span>
        </div>
      ))}
    </div>
  );
}
// Somme par devise (même devise seulement) pour les KPI.
function sumByCur(accts) {
  const m = new Map();
  accts.forEach((a) => (a.balances || []).forEach((b) => {
    const k = String(b.currencyId ?? balCode(b));
    const cur = m.get(k) || { currencyId: b.currencyId, code: balCode(b), c: 0n };
    cur.c += toCents(b.balance); m.set(k, cur);
  }));
  return [...m.values()].map((x) => ({ currencyId: x.currencyId, code: x.code, balance: fromCents(x.c), totalDebit: "0", totalCredit: "0" }));
}
const tfield = { display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--ink-700)" };
const tinp = { width: "100%", padding: "10px 9px", minHeight: 44, borderRadius: 6, border: "1px solid var(--border-1, #d8d5cc)", fontSize: 14, boxSizing: "border-box" };
const tbtn = { minHeight: 44 };
const TField = ({ label, children }) => <label style={tfield}>{label}<div style={{ marginTop: 4 }}>{children}</div></label>;

function Tresorerie({ canMutate }) {
  const [accts, setAccts] = React.useState(null);
  const [loadErr, setLoadErr] = React.useState("");
  const [curs, setCurs] = React.useState([]);
  const [roots, setRoots] = React.useState([]);
  const [moves, setMoves] = React.useState(null);
  const [modal, setModal] = React.useState(null); // "contribution" | "transfer" | "sub"
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [warn, setWarn] = React.useState("");
  const [q, setQ] = React.useState("");
  const [cancelFor, setCancelFor] = React.useState(null);
  const [openEntry, setOpenEntry] = React.useState(null);
  const [openAcct, setOpenAcct] = React.useState(null);

  const load = React.useCallback(() => {
    setLoadErr("");
    api.treasuryAccounts().then((r) => setAccts(Array.isArray(r) ? r : [])).catch((e) => { setAccts([]); setLoadErr(apiMsg(e)); });
    Promise.all([api.ledgerEntries({ sourceModule: "treasury_transfer", limit: 50 }), api.ledgerEntries({ sourceModule: "treasury_contribution", limit: 50 })])
      .then(([a, b]) => setMoves([...asArray(a, "entries"), ...asArray(b, "entries")].sort((x, y) => String(y.date).localeCompare(String(x.date)) || y.id - x.id)))
      .catch(() => setMoves([]));
  }, []);
  React.useEffect(() => {
    load();
    api.currencies().then((r) => setCurs(asArray(r, "getAllCurrency"))).catch(() => setCurs([]));
    api.mainAccounts().then((r) => setRoots(asArray(r, "getAllAccount"))).catch(() => setRoots([]));
  }, [load]);

  const list = (accts || []).filter((a) => !/[eé]cart de caisse/i.test(a.name));
  const needle = q.trim().toLowerCase();
  const match = (a) => !needle || a.name.toLowerCase().includes(needle) || (a.routes || []).some((r) => (MODULE_LABEL[r] || r).toLowerCase().includes(needle));
  const central = list.filter((a) => a.kind === "cash_central" && match(a));
  const subs = list.filter((a) => a.kind === "cash_sub" && isActivityCash(a) && match(a));
  const others = list.filter((a) => a.kind === "cash_sub" && !isActivityCash(a) && match(a));
  const banks = list.filter((a) => (a.kind === "bank" || a.kind === "mobile_money") && match(a));
  const subCash = list.filter((a) => a.kind === "cash_sub");
  const moveCur = (m) => m.currencyCode || m.currencySymbol || "";

  async function run(fn, after) {
    setBusy(true); setError("");
    try { const res = await fn(); setWarn(res && res.warning ? res.warning : ""); if (after) after(res); load(); return true; }
    catch (e) { setError(apiMsg(e)); return false; }
    finally { setBusy(false); }
  }
  async function saveRoute(module, value) {
    try { if (value === "") await api.clearTreasuryRoute(module); else await api.setTreasuryRoute(module, Number(value)); notify("Affectation enregistrée."); load(); }
    catch (e) { notify(apiMsg(e)); }
  }
  const routeOf = (m) => (list.find((a) => (a.routes || []).includes(m)) || {}).id;
  const open = (k) => { setError(""); setWarn(""); setModal(k); };
  const noData = accts !== null && !list.length;

  return (
    <>
      <PageHead eyebrow="Caisses & banques" title="Trésorerie" />
      <div className="g3" style={{ marginBottom: 14 }}>
        <Mini label="Caisse centrale (par devise)" value={<BalLines list={sumByCur(central)} />} />
        <Mini label="Sous-caisses (par devise)" value={<BalLines list={sumByCur(subs)} />} />
        <Mini label="Banque & Mobile Money (par devise)" value={<BalLines list={sumByCur(banks)} />} />
      </div>
      <div className="searchbar">
        <input style={{ ...tinp, flex: "1 1 180px", maxWidth: 320 }} placeholder="Rechercher une caisse, une activité…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
        <button type="button" className="btn btn-accent grad-accent page-action" style={tbtn} disabled={!canMutate || !list.length} onClick={() => open("contribution")}><Icon name="plus" /> Apport</button>
        <button type="button" className="btn btn-ghost page-action" style={tbtn} disabled={!canMutate || list.length < 2} onClick={() => open("transfer")}>Transfert</button>
        <button type="button" className="btn btn-ghost page-action" style={tbtn} disabled={!canMutate} onClick={() => open("sub")}>Nouvelle sous-caisse</button>
      </div>
      <p className="tiny muted" style={{ margin: "0 0 12px" }}>« Dû aux propriétaires » : non affiché ici (le solde n'existe que par propriétaire dans Domus, aucun total global disponible).</p>
      {warn && <div className="note" style={{ color: "var(--amber-700, #92400e)", marginBottom: 12 }}>Attention : {warn}</div>}
      {loadErr && <div className="note" style={{ color: "var(--danger-600, #b4232a)", marginBottom: 12 }}>{loadErr} <button type="button" className="btn btn-ghost" style={tbtn} onClick={load}>Réessayer</button></div>}
      {accts === null ? <div className="card pad muted">Chargement…</div>
        : noData ? <EmptyState title="Aucun compte de trésorerie" detail="Les caisses, banques et mobile money de l'organisation s'afficheront ici." icon="landmark" />
        : (
          <>
            <TreasuryBlock onOpen={setOpenAcct} title="Caisse centrale" hint="Cash — caisse par défaut de toutes les activités" accts={central} empty="Aucune caisse centrale." />
            <TreasuryBlock onOpen={setOpenAcct} title="Sous-caisses" hint="Espèces par activité" accts={subs} empty="Aucune sous-caisse. Utilisez « Nouvelle sous-caisse »." showRoutes />
            {others.length > 0 && <TreasuryBlock onOpen={setOpenAcct} title="Autres caisses" hint="Historique, intervenants, chantiers — non affectées à une activité" accts={others} />}
            <TreasuryBlock onOpen={setOpenAcct} title="Banque & Mobile Money" accts={banks} empty="Aucun compte bancaire ou mobile money." />
            <div className="card pad" style={{ marginBottom: 16 }}>
              <div className="section-head"><h3 className="font-display">Affectation des activités</h3><span className="tiny">Caisse qui reçoit les espèces de chaque activité</span></div>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
                {TREASURY_MODULES.map(([m, label]) => (
                  <TField key={m} label={label}>
                    <select style={tinp} disabled={!canMutate} value={routeOf(m) ? String(routeOf(m)) : ""} onChange={(e) => saveRoute(m, e.target.value)}>
                      <option value="">Caisse centrale (par défaut)</option>
                      {subCash.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </TField>
                ))}
              </div>
            </div>
            <div className="card pad table-card">
              <div className="section-head"><h3 className="font-display">Apports & transferts</h3><span className="tiny">50 derniers de chaque type</span></div>
              {moves === null ? <div className="muted">Chargement…</div> : !moves.length ? <div className="muted">Aucun apport ni transfert.</div> : (
                <div style={{ display: "grid", gap: 8 }}>
                  {moves.map((m) => {
                    const rev = m.status === "reversed";
                    return (
                      <div key={`${m.sourceModule}-${m.id}`} onClick={() => setOpenEntry(m.id)} title="Voir le détail" style={{ cursor: "pointer", display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderTop: "1px solid var(--border-1, #eee)", opacity: rev ? 0.55 : 1 }}>
                        <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                          <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{m.sourceModule === "treasury_contribution" ? "Apport" : "Transfert"} · {fmtDate(m.date, "")} {rev && <span className="chip">annulé</span>}</div>
                          <div className="tiny muted" style={{ overflowWrap: "anywhere" }}>{m.particulars}</div>
                        </div>
                        <div className="num" style={{ fontWeight: 600 }}>{fmtExact(String(m.totalDebit ?? "0"))} <span className="chip">{moveCur(m)}</span></div>
                        {canMutate && !rev && m.reversalOfId == null && <button type="button" className="btn btn-ghost" style={tbtn} onClick={(ev) => { ev.stopPropagation(); setError(""); setCancelFor(m); }}>Annuler</button>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      {openEntry != null && <EntryDetailModal entryId={openEntry} onClose={() => setOpenEntry(null)} />}
      {openAcct && <AccountLedgerModal accountId={openAcct.id} title={openAcct.name} onClose={() => setOpenAcct(null)} />}
      {modal === "contribution" && <TreasuryMoveModal kind="contribution" accts={list} curs={curs} busy={busy} error={error} onClose={() => setModal(null)}
        onSave={(f) => run(() => api.treasuryContribution(f), () => { setModal(null); notify("Apport enregistré."); })} />}
      {modal === "transfer" && <TreasuryMoveModal kind="transfer" accts={list} curs={curs} busy={busy} error={error} onClose={() => setModal(null)}
        onSave={(f) => run(() => api.treasuryTransfer(f), (r) => { setModal(null); notify(r && r.idempotent ? "Transfert déjà enregistré." : "Transfert enregistré."); })} />}
      {modal === "sub" && <SubCashModal roots={roots} busy={busy} error={error} onClose={() => setModal(null)}
        onSave={(f) => run(() => api.createAccount(f), () => { setModal(null); notify("Sous-caisse créée."); })} />}
      {cancelFor && <CancelMoveModal move={cancelFor} busy={busy} error={error} onClose={() => setCancelFor(null)}
        onSave={(reason) => run(() => api.cancelTreasuryMove(cancelFor.id, reason), () => { setCancelFor(null); notify("Opération annulée."); })} />}
    </>
  );
}

function TreasuryBlock({ title, hint, accts, empty, showRoutes, onOpen }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div className="section-head"><h3 className="font-display">{title}</h3>{hint && <span className="tiny">{hint}</span>}</div>
      {!accts.length ? <div className="card pad muted">{empty}</div> : (
        <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" }}>
          {accts.map((a) => (
            <div key={a.id} className="card pad" style={{ cursor: onOpen ? "pointer" : undefined }} title="Voir les écritures du compte" onClick={() => onOpen && onOpen({ id: a.id, name: a.name })}>
              <div style={{ fontWeight: 700, marginBottom: 6, overflowWrap: "anywhere" }}>{a.name}</div>
              <BalLines list={a.balances} />
              {showRoutes && (
                <div className="tiny muted" style={{ marginTop: 8 }}>
                  Activités : {(a.routes || []).length ? a.routes.map((r) => MODULE_LABEL[r] || r).join(", ") : "aucune"}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TreasuryMoveModal({ kind, accts, curs, busy, error, onClose, onSave }) {
  const isTransfer = kind === "transfer";
  const idem = React.useRef((window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const [f, setF] = React.useState({ from: "", to: "", currencyId: "", amount: "", date: new Date().toISOString().slice(0, 10), description: "" });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const amountOk = AMOUNT_RE.test(f.amount.trim()) && toCents(f.amount.trim().replace(",", ".")) > 0n;
  const valid = amountOk && f.currencyId && f.date && f.to && (!isTransfer || (f.from && f.from !== f.to));
  const opt = (a) => <option key={a.id} value={a.id}>{a.name}</option>;
  function submit(e) {
    e.preventDefault();
    if (!valid || busy) return;
    // Le DTO attend un nombre (IsNumber maxDecimalPlaces 2) ; la chaine est deja validee a 2 decimales par AMOUNT_RE.
    const body = { toAccountId: Number(f.to), amount: Number(f.amount.trim().replace(",", ".")), currencyId: Number(f.currencyId), date: f.date, description: f.description.trim() || undefined, idempotencyKey: idem.current };
    if (isTransfer) body.fromAccountId = Number(f.from);
    onSave(body);
  }
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 520 }} onSubmit={submit}>
        <div className="modal-head"><div><h2 className="font-display">{isTransfer ? "Transfert entre caisses" : "Apport en compte courant associé"}</h2><p>{isTransfer ? "Déplace de l'argent d'un compte de trésorerie à un autre, dans une même devise." : "Crédite le compte courant associé et alimente la caisse choisie."}</p></div><button type="button" className="icon-btn" aria-label="Fermer" style={{ minWidth: 44, minHeight: 44 }} onClick={onClose}><Icon name="x" /></button></div>
        <div className="modal-body" style={{ display: "grid", gap: 12 }}>
          {isTransfer && <TField label="Depuis"><select style={tinp} value={f.from} onChange={(e) => set("from", e.target.value)}><option value="">Choisir…</option>{accts.map(opt)}</select></TField>}
          <TField label={isTransfer ? "Vers" : "Caisse / compte bénéficiaire"}><select style={tinp} value={f.to} onChange={(e) => set("to", e.target.value)}><option value="">Choisir…</option>{accts.filter((a) => !isTransfer || String(a.id) !== f.from).map(opt)}</select></TField>
          <TField label="Devise"><select style={tinp} value={f.currencyId} onChange={(e) => set("currencyId", e.target.value)}><option value="">Choisir…</option>{curs.map((c) => { const id = c.currencyId ?? c.id; return <option key={id} value={id}>{cleanCurrencySymbol(c) || c.currencyName || c.currencyCode}</option>; })}</select></TField>
          <TField label="Montant (2 décimales max)"><input style={tinp} inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0.00" />
            {f.amount && !amountOk && <span className="tiny" style={{ color: "var(--danger-600, #b4232a)" }}>Montant positif avec 2 décimales maximum.</span>}</TField>
          <TField label="Date"><input type="date" style={tinp} value={f.date} onChange={(e) => set("date", e.target.value)} /></TField>
          <TField label="Description (optionnel)"><input style={tinp} maxLength={250} value={f.description} onChange={(e) => set("description", e.target.value)} /></TField>
          {error && <div className="note" style={{ color: "var(--danger-600, #b4232a)" }}>{error}</div>}
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-ghost" style={tbtn} onClick={onClose}>Fermer</button><button className="btn btn-accent grad-accent" style={tbtn} disabled={busy || !valid}>{busy ? "Enregistrement…" : isTransfer ? "Transférer" : "Enregistrer l'apport"}</button></div>
      </form>
    </div>
  );
}

function SubCashModal({ roots, busy, error, onClose, onSave }) {
  const asset = roots.find((r) => String(r.name || r.account || "").toLowerCase() === "asset");
  const [name, setName] = React.useState("Caisse ");
  const clean = name.trim();
  const full = /^caisse\s+\S/i.test(clean) ? clean : (clean ? `Caisse ${clean.replace(/^caisse\s*/i, "")}`.trim() : "");
  const valid = !!asset && /^caisse\s+\S/i.test(full);
  function submit(e) { e.preventDefault(); if (valid && !busy) onSave({ name: full, accountId: Number(asset.id ?? asset.accountId) }); }
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 460 }} onSubmit={submit}>
        <div className="modal-head"><div><h2 className="font-display">Nouvelle sous-caisse</h2><p>Le nom doit commencer par « Caisse » (ex. Caisse Domus).</p></div><button type="button" className="icon-btn" aria-label="Fermer" style={{ minWidth: 44, minHeight: 44 }} onClick={onClose}><Icon name="x" /></button></div>
        <div className="modal-body" style={{ display: "grid", gap: 12 }}>
          <TField label="Nom"><input style={tinp} value={name} onChange={(e) => setName(e.target.value)} autoFocus /></TField>
          {clean && <div className="tiny muted">Nom enregistré : <strong>{full}</strong></div>}
          {!asset && <div className="note" style={{ color: "var(--danger-600, #b4232a)" }}>Compte racine « Asset » introuvable.</div>}
          {error && <div className="note" style={{ color: "var(--danger-600, #b4232a)" }}>{error}</div>}
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-ghost" style={tbtn} onClick={onClose}>Fermer</button><button className="btn btn-accent grad-accent" style={tbtn} disabled={busy || !valid}>{busy ? "Création…" : "Créer"}</button></div>
      </form>
    </div>
  );
}

function CancelMoveModal({ move, busy, error, onClose, onSave }) {
  const [reason, setReason] = React.useState("");
  const [sure, setSure] = React.useState(false);
  const valid = reason.trim().length > 0 && sure;
  function submit(e) { e.preventDefault(); if (valid && !busy) onSave(reason.trim()); }
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 460 }} onSubmit={submit}>
        <div className="modal-head"><div><h2 className="font-display">Annuler {move.sourceModule === "treasury_contribution" ? "l'apport" : "le transfert"}</h2><p>{fmtDate(move.date, "")} · {move.particulars}</p></div><button type="button" className="icon-btn" aria-label="Fermer" style={{ minWidth: 44, minHeight: 44 }} onClick={onClose}><Icon name="x" /></button></div>
        <div className="modal-body" style={{ display: "grid", gap: 12 }}>
          <TField label="Motif (obligatoire)"><input style={tinp} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></TField>
          <label className="chk-row" style={{ fontSize: 13 }}><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> Je confirme l'annulation (contre-passation comptable).</label>
          {error && <div className="note" style={{ color: "var(--danger-600, #b4232a)" }}>{error}</div>}
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-ghost" style={tbtn} onClick={onClose}>Fermer</button><button className="btn btn-accent grad-accent" style={tbtn} disabled={busy || !valid}>{busy ? "Annulation…" : "Annuler l'opération"}</button></div>
      </form>
    </div>
  );
}

/* ── Immobilisations ───────────────────────────────────────────────────── */
function Immo({ accounts = [] }) {
  const [acct, setAcct] = React.useState(null);
  const rows = accounts.filter((a) => accountType(a) === "Asset" && isFixedAssetAccount(a) && !isTreasuryAccount(a));
  const totalByCur = accBalByCur(rows);
  const page = usePaginated(rows, 20, rows.length);
  if (rows.length) {
    return (
      <>
        <PageHead eyebrow="Registre & amortissements" title="Immobilisations" />
        <div className="g3" style={{ marginBottom: 18 }}>
          <Mini label="Valeur nette comptable (par devise)" value={<ByCur list={totalByCur} />} tone="info" />
          <Mini label="Comptes immo." value={rows.length} />
          <Mini label="Source" value="Ledger" />
        </div>
        <div className="card pad table-card">
          <div className="section-head"><h3 className="font-display">Soldes immobilisations</h3><span className="tiny">Depuis le ledger</span></div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 560 }}>
              <thead><tr><th>Compte</th><th>Type</th><th className="r">Solde</th></tr></thead>
              <tbody>{page.shown.map((a) => <tr key={`${a.id}-${a.currencyId ?? "x"}`} style={{ cursor: "pointer" }} title="Voir les écritures du compte" onClick={() => setAcct({ id: a.id, name: accountLabel(a), cur: a.currencyCode || "" })}><td style={{ fontWeight: 500 }}>{accountLabel(a)}</td><td>{accountType(a)}</td><td className={`r ${balanceOf(a) >= 0 ? "pos" : "neg"}`}>{mc(balanceOf(a), a)}</td></tr>)}</tbody>
            </table>
          </div>
          <ShowMore page={page} />
        </div>
      {acct && <AccountLedgerModal accountId={acct.id} title={acct.name} currencyCode={acct.cur} onClose={() => setAcct(null)} />}
      </>
    );
  }
  return (
    <>
      <PageHead eyebrow="Registre & amortissements" title="Immobilisations" />
      <EmptyState title="Aucune immobilisation au grand livre" detail="Connecté au grand livre : les comptes d'actif immobilisé s'afficheront dès qu'un sous-compte d'immobilisation aura des écritures (le registre détaillé amortissements viendra d'un module dédié)." icon="warehouse" />
    </>
  );
}

/* ── Analytique (projets / financeurs) ─────────────────────────────────── */
function Analytique() {
  const [projects, setProjects] = React.useState(null);
  const [reports, setReports] = React.useState({}); // id -> rapport
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [edit, setEdit] = React.useState(null);    // projet en cours d'édition
  const [expense, setExpense] = React.useState(null); // projet pour lequel on saisit une dépense
  const [entriesFor, setEntriesFor] = React.useState(null); // projet dont on consulte les écritures
  const [accounts, setAccounts] = React.useState([]);   // sous-comptes (pour la dépense)
  const [currencies, setCurrencies] = React.useState([]);
  const [defCur, setDefCur] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      setError("");
      const list = await api.projects();
      const arr = Array.isArray(list) ? list : [];
      setProjects(arr);
      const entries = await Promise.all(arr.map(async (p) => {
        try { return [p.id, await api.projectReport(p.id)]; } catch { return [p.id, null]; }
      }));
      setReports(Object.fromEntries(entries));
    } catch (e) { setError(String(e.message || e)); setProjects([]); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  // Comptes + devises pour la saisie de dépense (best-effort, n'empêche pas l'écran).
  React.useEffect(() => {
    (async () => {
      try {
        const [acc, cur, set] = await Promise.allSettled([api.accounts(), api.currencies(), api.setting()]);
        if (acc.status === "fulfilled") setAccounts(asArray(acc.value, "balances"));
        const curList = cur.status === "fulfilled" ? (cur.value?.getAllCurrency || (Array.isArray(cur.value) ? cur.value : [])) : [];
        setCurrencies(curList);
        const sId = set.status === "fulfilled" ? set.value?.currencyId : null;
        setDefCur(sId != null ? String(sId) : (curList[0] ? String(curList[0].currencyId ?? curList[0].id) : ""));
      } catch { /* ignore : la saisie reste possible mais sans listes */ }
    })();
  }, []);

  const expenseAccounts = accounts.filter((a) => accountType(a) === "Expense");
  const treasuryAccounts = accounts.filter((a) => accountType(a) !== "Expense" && accountType(a) !== "Revenue");

  const newProject = () => setShowNew(true);
  const submitProject = async (form) => {
    const budgetAmount = form.budget ? Number(String(form.budget).replace(/\s/g, "")) : undefined;
    setBusy(true);
    try {
      await api.createProject({ name: form.name, donor: form.donor || undefined, budgetAmount, currencyId: form.currencyId ? Number(form.currencyId) : undefined });
      setShowNew(false);
      await load();
    } catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  // Modifier un projet (permission backend : update-transaction → 403 sinon).
  const submitEdit = async (form) => {
    setBusy(true); setError("");
    try {
      await api.updateProject(edit.id, {
        name: form.name,
        donor: form.donor || null,
        budgetAmount: form.budget ? Number(String(form.budget).replace(/\s/g, "")) : null,
        currencyId: form.currencyId ? Number(form.currencyId) : undefined,
      });
      setEdit(null);
      await load();
    } catch (e) { setError(permError(e, "modifier le projet")); }
    finally { setBusy(false); }
  };

  // Ajouter une dépense au projet SANS modifier le projet
  // (permission backend : create-transaction ; écriture portant project_id).
  const submitExpense = async (form) => {
    const amount = Number(String(form.amount).replace(/\s/g, ""));
    if (!amount || amount <= 0) { setError("Le montant doit être positif."); return; }
    if (!form.expenseId || !form.creditId) { setError("Choisir le compte de charge et le compte de trésorerie."); return; }
    if (!form.currencyId) { setError("La devise est obligatoire."); return; }
    setBusy(true); setError("");
    try {
      await api.createLedgerEntry({
        date: new Date(form.date).toISOString(),
        particulars: form.particulars || `Dépense projet : ${expense.name}`,
        currencyId: Number(form.currencyId),
        sourceModule: "comptabilite",
        lines: [
          // La charge porte le project_id → remonte dans le rapport analytique.
          { accountId: Number(form.expenseId), side: "DEBIT", amount, projectId: expense.id },
          { accountId: Number(form.creditId), side: "CREDIT", amount },
        ],
      });
      setExpense(null);
      await load();
    } catch (e) { setError(permError(e, "ajouter une dépense")); }
    finally { setBusy(false); }
  };

  const curOptions = currencies.map((c) => ({ value: String(c.currencyId ?? c.id), label: cleanCurrencySymbol(c) || c.currencyCode || c.currencyName || String(c.currencyId ?? c.id) }));

  const projectModal = showNew && (
    <FormModal
      title="Nouveau projet"
      subtitle="Axe analytique / financeur"
      submitLabel="Créer le projet"
      busy={busy}
      onClose={() => setShowNew(false)}
      onSubmit={submitProject}
      fields={[
        { key: "name", label: "Nom du projet", required: true },
        { key: "donor", label: "Financeur (optionnel)" },
        { key: "budget", label: "Budget (optionnel)", type: "money", placeholder: "ex. 480 000 000",
          curKey: "currencyId", curOptions: curOptions, curDefault: defCur },
      ]}
    />
  );
  const editModal = edit && (
    <FormModal
      title="Modifier le projet"
      subtitle="Nom, financeur et budget"
      submitLabel="Enregistrer"
      busy={busy}
      onClose={() => setEdit(null)}
      onSubmit={submitEdit}
      fields={[
        { key: "name", label: "Nom du projet", required: true, default: edit.name || "" },
        { key: "donor", label: "Financeur (optionnel)", default: edit.donor || "" },
        { key: "budget", label: "Budget (optionnel)", type: "money", placeholder: "ex. 480 000 000",
          default: edit.budgetAmount != null ? String(edit.budgetAmount) : "",
          curKey: "currencyId", curOptions: curOptions, curDefault: edit.currencyId != null ? String(edit.currencyId) : defCur },
      ]}
    />
  );
  const expenseModal = expense && (
    <FormModal
      title={`Dépense — ${expense.name}`}
      subtitle="Écriture imputée au projet (n'altère pas le projet)"
      submitLabel="Enregistrer la dépense"
      busy={busy}
      onClose={() => setExpense(null)}
      onSubmit={submitExpense}
      fields={[
        { key: "date", label: "Date", type: "date", default: new Date().toISOString().slice(0, 10), required: true },
        { key: "particulars", label: "Libellé", default: "" },
        { key: "amount", label: "Montant", type: "money", required: true, placeholder: "ex. 480 000 000",
          curKey: "currencyId", curRequired: true, curOptions: curOptions, default: "", curDefault: defCur },
        { key: "expenseId", label: "Compte de charge (débit)", type: "select", required: true,
          options: expenseAccounts.map((a) => ({ value: String(a.id), label: accountLabel(a) })) },
        { key: "creditId", label: "Payé depuis (caisse/banque)", type: "select", required: true,
          options: treasuryAccounts.map((a) => ({ value: String(a.id), label: accountLabel(a) })) },
      ]}
    />
  );

  // Aucun projet réel (ou API indispo) : ne pas afficher de fausses consommations.
  if (projects && projects.length === 0) {
    return (
      <>
        <PageHead eyebrow="Suivi par projet / financeur" title="Comptabilité analytique" action="Nouveau projet" onAction={newProject} disabled={busy} />
        {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}><b>API projets indisponible.</b> <span className="tiny">{error}</span></div>}
        <EmptyState title="Aucun projet analytique" detail="Les rapports financeurs s'afficheront après création de projets et écritures portant un project_id." action="Nouveau projet" onAction={newProject} icon="pieChart" />
        {projectModal}
        {editModal}
        {expenseModal}
      </>
    );
  }

  return (
    <>
      <PageHead eyebrow="Suivi par projet / financeur · live grand livre" title="Comptabilité analytique" action="Nouveau projet" onAction={newProject} disabled={busy} />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}
      {projects === null && <div className="card pad muted">Chargement…</div>}
      <div className="g3" style={{ marginBottom: 18 }}>
        {(projects || []).map((p) => {
          const r = reports[p.id];
          const pct = r && r.consumptionPct != null ? r.consumptionPct : 0;
          const warn = pct >= 90;
          return (
            <div className={`card pad ${warn ? "warn" : ""}`} key={p.id}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}><span style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</span>{r && r.consumptionPct != null && <span className={`chip ${warn ? "" : "emerald"}`} style={warn ? { background: "var(--rose-50)", color: "var(--rose-600)" } : undefined}>{pct} %</span>}</div>
              <div className="tiny" style={{ fontSize: 12, color: "var(--ink-500)", marginBottom: 8 }}>Financeur : {p.donor || "—"}</div>
              {r && r.budget ? <div className="bar"><span style={{ width: `${Math.min(100, pct)}%`, background: warn ? "var(--rose-500)" : undefined }} /></div> : null}
              {/* SIFA : depense ventilee par devise (jamais d'addition inter-devises). */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 8, gap: 8 }} className="tiny num">
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {(r && r.byCurrency && r.byCurrency.length)
                    ? r.byCurrency.filter((b) => b.totalExpenses).map((b) => <span key={b.currencyId ?? "x"}>Dépensé {nf.format(b.totalExpenses)} {b.currencyCode || curCode(currencies, b.currencyId) || CUR}</span>)
                    : <span>Dépensé 0 {curCode(currencies, p.currencyId) || CUR}</span>}
                </span>
                <span>Budget {r && r.budget ? `${nf.format(r.budget)} ${curCode(currencies, p.currencyId) || CUR}` : "—"}</span>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button type="button" className="btn btn-ghost tiny" style={{ flex: 1, minHeight: 44 }} onClick={() => setEntriesFor(p)}>Écritures</button>
                <button type="button" className="btn btn-ghost tiny" style={{ flex: 1, minHeight: 44 }} onClick={() => setEdit(p)}>Modifier</button>
                <button type="button" className="btn btn-accent grad-accent tiny" style={{ flex: 1, minHeight: 44 }} onClick={() => setExpense(p)}>+ Dépense</button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="card pad table-card tbl-scroll">
        <h3 className="block-title font-display">Produits & charges par projet</h3>
        <table className="tbl num" style={{ minWidth: 560 }}>
          <thead><tr><th>Projet (financeur)</th><th className="r">Produits</th><th className="r">Charges</th><th className="r">Solde</th></tr></thead>
          <tbody>
            {/* SIFA : une ligne par (projet, devise) — aucun melange inter-devises. */}
            {(projects || []).flatMap((p) => {
              const r = reports[p.id];
              const cur = (r && r.byCurrency && r.byCurrency.length) ? r.byCurrency : [{ currencyId: p.currencyId, currencyCode: curCode(currencies, p.currencyId), totalRevenue: 0, totalExpenses: 0, net: 0 }];
              return cur.map((b, i) => {
                const prod = b.totalRevenue || 0, charge = b.totalExpenses || 0, solde = b.net || 0;
                const code = b.currencyCode || curCode(currencies, b.currencyId) || CUR;
                return <tr key={`${p.id}-${b.currencyId ?? i}`} style={{ cursor: "pointer" }} title="Voir les écritures du projet" onClick={() => setEntriesFor(p)}><td style={{ fontWeight: 500 }}>{i === 0 ? <>{p.name}{p.donor ? <span className="muted"> · {p.donor}</span> : null}</> : ""}</td><td className="r pos">{prod ? `${nf.format(prod)} ${code}` : <span className="muted">—</span>}</td><td className="r neg">{nf.format(charge)} {code}</td><td className="r" style={{ fontWeight: 600, color: solde < 0 ? "var(--rose-600)" : undefined }}>{signed(solde)} {code}</td></tr>;
              });
            })}
          </tbody>
        </table>
        <p className="tiny" style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 6 }}><Icon name="info" style={{ width: 13, height: 13 }} /> Chiffres calculés depuis le grand livre (écritures portant le project_id) → rapport financeur en temps réel.</p>
      </div>
      {entriesFor && <ProjectEntriesModal project={entriesFor} onClose={() => setEntriesFor(null)} />}
      {projectModal}
      {editModal}
      {expenseModal}
    </>
  );
}

/* ── Budget ────────────────────────────────────────────────────────────── */
function Budget() {
  const [budgets, setBudgets] = React.useState(null);
  const [statuses, setStatuses] = React.useState({}); // id -> status live
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [projects, setProjects] = React.useState([]);
  const [accounts, setAccounts] = React.useState([]);
  const [currencies, setCurrencies] = React.useState([]);
  const [defCur, setDefCur] = React.useState("");
  const [openAcct, setOpenAcct] = React.useState(null);

  const load = React.useCallback(async () => {
    try {
      setError("");
      const list = await api.budgets();
      const arr = Array.isArray(list) ? list : [];
      setBudgets(arr);
      const entries = await Promise.all(arr.map(async (b) => {
        try { return [b.id, await api.budgetStatus(b.id)]; } catch { return [b.id, null]; }
      }));
      setStatuses(Object.fromEntries(entries));
    } catch (e) { setError(String(e.message || e)); setBudgets([]); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  // Projets + comptes + devises pour le formulaire (best-effort, n'empêche pas l'écran).
  React.useEffect(() => {
    (async () => {
      try {
        const [proj, acc, cur, set] = await Promise.allSettled([api.projects(), api.accounts(), api.currencies(), api.setting()]);
        if (proj.status === "fulfilled") setProjects(Array.isArray(proj.value) ? proj.value : []);
        if (acc.status === "fulfilled") setAccounts(asArray(acc.value, "balances"));
        const curList = cur.status === "fulfilled" ? (cur.value?.getAllCurrency || (Array.isArray(cur.value) ? cur.value : [])) : [];
        setCurrencies(curList);
        const sId = set.status === "fulfilled" ? set.value?.currencyId : null;
        setDefCur(sId != null ? String(sId) : (curList[0] ? String(curList[0].currencyId ?? curList[0].id) : ""));
      } catch { /* ignore : la création reste possible mais sans listes */ }
    })();
  }, []);

  const expenseAccounts = accounts.filter((a) => accountType(a) === "Expense");
  const curOptions = currencies.map((c) => ({ value: String(c.currencyId ?? c.id), label: cleanCurrencySymbol(c) || c.currencyCode || c.currencyName || String(c.currencyId ?? c.id) }));
  const projectOptions = projects.map((p) => ({ value: String(p.id), label: p.name }));

  const newBudget = () => setShowNew(true);
  const submitBudget = async (form) => {
    const plannedAmount = Number(String(form.plannedAmount || "").replace(/\s/g, ""));
    if (!plannedAmount || plannedAmount <= 0) { setError("Le montant planifié doit être positif."); return; }
    if (!form.accountId) { setError("Choisir un compte comptable pour la ligne budgétaire."); return; }
    setBusy(true); setError("");
    try {
      const budget = await api.createBudget({
        name: form.name,
        projectId: form.projectId ? Number(form.projectId) : undefined,
        currencyId: form.currencyId ? Number(form.currencyId) : undefined,
      });
      await api.addBudgetLine(budget.id, {
        accountId: Number(form.accountId),
        plannedAmount,
        label: form.label || undefined,
        projectId: form.projectId ? Number(form.projectId) : undefined,
      });
      setShowNew(false);
      await load();
    } catch (e) { setError(permError(e, "créer le budget")); }
    finally { setBusy(false); }
  };

  const newBudgetModal = showNew && (
    <FormModal
      title="Nouveau budget"
      subtitle="Budget lié à un projet + première ligne budgétaire"
      submitLabel="Créer le budget"
      busy={busy}
      onClose={() => setShowNew(false)}
      onSubmit={submitBudget}
      fields={[
        { key: "name", label: "Nom du budget", required: true },
        { key: "projectId", label: "Projet lié (optionnel)", type: "select", options: projectOptions },
        { key: "accountId", label: "Compte comptable (ligne budgétaire)", type: "select", required: true,
          options: expenseAccounts.map((a) => ({ value: String(a.id), label: accountLabel(a) })) },
        { key: "label", label: "Libellé de la ligne (optionnel)" },
        { key: "plannedAmount", label: "Montant planifié", type: "money", required: true, placeholder: "ex. 480 000 000",
          curKey: "currencyId", curOptions: curOptions, default: "", curDefault: defCur },
      ]}
    />
  );

  // Pas de budget réel (ou API indispo) : ne pas afficher de fausses lignes.
  if (budgets && budgets.length === 0) {
    return (
      <>
        <PageHead eyebrow="Suivi budgétaire" title="Budget vs réalisé" action="Nouveau budget" onAction={newBudget} disabled={busy} />
        {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}><b>API budget indisponible.</b> <span className="tiny">{error}</span></div>}
        <EmptyState title="Aucun budget réel" detail="Le suivi budgétaire utilise `/budget/:id/status-ledger` et s'affichera après création d'un budget avec lignes." action="Nouveau budget" onAction={newBudget} icon="piggyBank" />
        {newBudgetModal}
      </>
    );
  }

  const fmt = (v) => nf.format(Number(v || 0));
  return (
    <>
      <PageHead eyebrow="Suivi budgétaire · live grand livre" title="Budget vs réalisé" action="Nouveau budget" onAction={newBudget} disabled={busy} />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}
      {budgets === null && <div className="card pad muted">Chargement…</div>}
      {(budgets || []).map((b) => {
        const st = statuses[b.id];
        const lines = (st && st.lines) || [];
        // Devise du budget depuis la DB (repli : devise par défaut de l'app).
        const bc = currencies.find((c) => String(c.currencyId ?? c.id) === String(b.currencyId));
        const bcode = bc ? (cleanCurrencySymbol(bc) || bc.currencyCode) : CUR;
        return (
          <div className="card pad" key={b.id} style={{ marginBottom: 16 }}>
            <div className="section-head"><h3 className="font-display">{b.name}</h3><span className="tiny">{b.fiscalYear || b.period || ""}</span></div>
            {lines.length === 0 && <p className="muted tiny">Aucune ligne budgétaire.</p>}
            {lines.map((l, i) => {
              const allocated = Number(l.allocated ?? l.allocatedAmount ?? l.planned ?? l.plannedAmount ?? 0);
              const consumed = Number(l.consumed ?? l.consumedAmount ?? 0);
              const pct = allocated > 0 ? Math.min(100, Math.round((consumed / allocated) * 100)) : 0;
              const warn = pct >= 90;
              return (
                <div key={i} style={{ marginBottom: 16, fontSize: 13, cursor: l.accountId ? "pointer" : undefined, minHeight: 44 }} title="Voir les écritures du compte" onClick={() => l.accountId && setOpenAcct({ id: l.accountId, name: l.label || l.name || `Compte #${l.accountId}`, cur: bc ? (bc.currencyCode || "") : "" })}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
                    <span style={{ fontWeight: 500 }}>{l.label || l.name || `Ligne ${i + 1}`}</span>
                    <span className="num" style={warn ? { color: "var(--rose-600)" } : { color: "var(--ink-500)" }}>{fmt(consumed)} / {fmt(allocated)} {bcode} · {pct}%</span>
                  </div>
                  <div className="bar"><span style={{ width: `${pct}%`, background: warn ? "var(--rose-500)" : undefined }} /></div>
                </div>
              );
            })}
          </div>
        );
      })}
      {openAcct && <AccountLedgerModal accountId={openAcct.id} title={openAcct.name} currencyCode={openAcct.cur} onClose={() => setOpenAcct(null)} />}
      {newBudgetModal}
    </>
  );
}

/* ── Plan de trésorerie & capacité ─────────────────────────────────────── */
function Capacite({ accounts = [] }) {
  const [budgets, setBudgets] = React.useState(null);
  const [statuses, setStatuses] = React.useState({});
  const [currencies, setCurrencies] = React.useState([]);
  const [acct, setAcct] = React.useState(null);

  React.useEffect(() => { api.currencies().then((r) => setCurrencies(asArray(r, "getAllCurrency"))).catch(() => setCurrencies([])); }, []);
  React.useEffect(() => {
    (async () => {
      try {
        const list = await api.budgets();
        const arr = Array.isArray(list) ? list : [];
        setBudgets(arr);
        const entries = await Promise.all(arr.map(async (b) => {
          try { return [b.id, await api.budgetStatus(b.id)]; } catch { return [b.id, null]; }
        }));
        setStatuses(Object.fromEntries(entries));
      } catch { setBudgets([]); }
    })();
  }, []);

  const treasury = accounts.filter(isTreasuryAccount);
  const payablesAcc = accounts.filter(isPayableAccount);
  const receivablesAcc = accounts.filter(isReceivableAccount);

  // Capacité PAR DEVISE (SIFA) : on ne soustrait jamais des devises différentes.
  // Pour chaque devise présente : trésorerie, dettes, créances, disponible immédiat/projeté.
  const cap = new Map(); // currencyId -> { code, cash, payables, receivables }
  const bump = (a, field, val) => {
    const k = String(a.currencyId ?? "null");
    const row = cap.get(k) || { currencyId: a.currencyId ?? null, currencyCode: a.currencyCode || CUR, cash: 0, payables: 0, receivables: 0 };
    row[field] += val;
    cap.set(k, row);
  };
  treasury.forEach((a) => bump(a, "cash", balanceOf(a)));
  payablesAcc.forEach((a) => bump(a, "payables", Math.abs(Math.min(0, balanceOf(a)))));
  receivablesAcc.forEach((a) => bump(a, "receivables", Math.max(0, balanceOf(a))));
  const caps = [...cap.values()].map((c) => ({ ...c, netNow: c.cash - c.payables, netProjected: c.cash + c.receivables - c.payables }));

  // Totaux par devise pour les KPI (format <ByCur>).
  const cashByCur = caps.map((c) => ({ currencyId: c.currencyId, currencyCode: c.currencyCode, total: c.cash }));
  const payByCur = caps.map((c) => ({ currencyId: c.currencyId, currencyCode: c.currencyCode, total: c.payables }));
  const recByCur = caps.map((c) => ({ currencyId: c.currencyId, currencyCode: c.currencyCode, total: c.receivables }));
  const nowByCur = caps.map((c) => ({ currencyId: c.currencyId, currencyCode: c.currencyCode, total: c.netNow }));

  if (!treasury.length && !payablesAcc.length && !receivablesAcc.length) {
    return (
      <>
        <PageHead eyebrow="Disponibilité financière" title="Plan de trésorerie & capacité" />
        <EmptyState title="Capacité non calculable" detail="Aucun compte de trésorerie, dette ou créance n'existe encore dans le grand livre." icon="gauge" />
      </>
    );
  }

  return (
    <>
      <PageHead eyebrow="Disponibilité financière · depuis le grand livre" title="Plan de trésorerie & capacité" />
      <Note icon="lightbulb">Calculé <strong>par devise</strong> (principe SIFA) : aucune devise n'est convertie ni mélangée.</Note>
      <div className="g4 kpis" style={{ margin: "14px 0 18px" }}>
        <Mini label="Trésorerie (par devise)" value={<ByCur list={cashByCur} />} />
        <Mini label="Dettes fournisseurs" value={<ByCur list={payByCur} />} valueClass="neg" />
        <Mini label="Créances à encaisser" value={<ByCur list={recByCur} />} valueClass="pos" />
        <Mini label="Disponible immédiat" value={<ByCur list={nowByCur} />} tone="info" />
      </div>
      <div className="g2" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 14, marginBottom: 18 }}>
        {caps.map((c) => (
          <div key={c.currencyId ?? "x"} className="card pad">
            <h3 className="block-title font-display">Capacité — {c.currencyCode}</h3>
            <div className="stmt num">
              <div className="ln"><span className="muted">Trésorerie disponible</span><span className={c.cash >= 0 ? "pos" : "neg"}>{nf.format(c.cash)} {c.currencyCode}</span></div>
              <div className="ln"><span className="muted">− Dettes fournisseurs</span><span className="neg">{nf.format(c.payables)} {c.currencyCode}</span></div>
              <div className="ln bold"><span>= Disponible immédiat</span><span className={c.netNow >= 0 ? "pos" : "neg"}>{nf.format(c.netNow)} {c.currencyCode}</span></div>
              <div className="ln"><span className="muted">+ Créances à encaisser</span><span className="pos">{nf.format(c.receivables)} {c.currencyCode}</span></div>
              <div className="ln total" style={{ background: c.netProjected >= 0 ? "var(--emerald-50)" : "var(--rose-50)" }}>
                <span style={{ color: c.netProjected >= 0 ? "var(--emerald-800)" : "var(--rose-600)" }}>Disponible projeté</span>
                <span className={c.netProjected >= 0 ? "pos" : "neg"}>{signed(c.netProjected)} {c.currencyCode}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="card pad table-card" style={{ marginBottom: 18 }}>
        <div className="section-head"><h3 className="font-display">Comptes pris en compte</h3><span className="tiny">toucher une ligne pour voir ses écritures</span></div>
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 480 }}>
            <thead><tr><th>Compte</th><th>Famille</th><th className="r">Solde</th></tr></thead>
            <tbody>
              {[...treasury.map((a) => ({ a, fam: "Trésorerie" })), ...receivablesAcc.map((a) => ({ a, fam: "Créance" })), ...payablesAcc.map((a) => ({ a, fam: "Dette" }))].map(({ a, fam }) => (
                <tr key={`${fam}-${a.id}-${a.currencyId ?? "x"}`} style={{ cursor: "pointer" }} title="Voir les écritures du compte" onClick={() => setAcct({ id: a.id, name: accountLabel(a), cur: a.currencyCode || "" })}><td style={{ fontWeight: 500 }}>{accountLabel(a)}</td><td><span className="chip ink">{fam}</span></td><td className={`r ${balanceOf(a) >= 0 ? "pos" : "neg"}`}>{mc(balanceOf(a), a)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {budgets && budgets.length > 0 && (() => {
        // Par devise du budget (jamais d'addition inter-devises, devise lue en base).
        const remMap = new Map();
        budgets.forEach((b) => {
          const st = statuses[b.id];
          if (!st || !Array.isArray(st.lines)) return;
          const cur = currencies.find((c) => String(c.currencyId ?? c.id) === String(b.currencyId));
          const k = String(b.currencyId ?? "null");
          const row = remMap.get(k) || { code: cur ? (cleanCurrencySymbol(cur) || cur.currencyCode) : "", total: 0 };
          row.total += st.lines.reduce((acc, l) => acc + Math.max(0, Number(l.allocated || 0) - Number(l.consumed || 0)), 0);
          remMap.set(k, row);
        });
        return (
          <div className="card pad">
            <div className="section-head"><h3 className="font-display">Engagements budgétaires restants</h3><span className="tiny">Reste à engager (toutes lignes)</span></div>
            {[...remMap.values()].map((r, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0" }} className="num">
                <span className="muted">Budget encore disponible</span>
                <span className="pos">{nf.format(r.total)} {r.code || "(devise non précisée)"}</span>
              </div>
            ))}
          </div>
        );
      })()}
      {acct && <AccountLedgerModal accountId={acct.id} title={acct.name} currencyCode={acct.cur} onClose={() => setAcct(null)} />}
    </>
  );
}

/* ── Fournisseurs (référentiel central des tiers, partagé BâtiPro/Domus/FarmOS) ── */
const PARTY_TYPES = [
  { id: "company", label: "Entreprise" },
  { id: "individual", label: "Personne" },
];
const SUPPLIER_TYPES = [
  { id: "general", label: "Général" },
  { id: "construction", label: "Construction (BâtiPro)" },
  { id: "real_estate", label: "Immobilier (Domus)" },
  { id: "farm", label: "Ferme (FarmOS)" },
  { id: "factory", label: "Usine" },
];
// Ce que fait le tiers, independamment des apps ou il apparait (SUPPLIER_TYPES).
// Le journalier de chantier n'est pas ici : il ne facture pas et vit dans
// batipro_workers avec son pointage.
const SUPPLIER_NATURES = [
  { id: "goods", label: "Fournisseur", hint: "Nous livre des produits, des matériaux" },
  { id: "subcontractor", label: "Sous-traitant", hint: "Travaille sur le chantier et nous facture (tâcheron inclus)" },
  { id: "service", label: "Prestataire", hint: "Prestation ponctuelle hors chantier (plomberie, nettoyage)" },
];
const partyLabel = (v) => PARTY_TYPES.find((p) => p.id === v)?.label || "Entreprise";
const supplierTypeLabel = (v) => SUPPLIER_TYPES.find((s) => s.id === v)?.label || "Général";
// Un tiers non classe reste affiche comme "Tiers" plutot que "Fournisseur" : tant
// que la nature n'est pas saisie, on ne prejuge pas de ce qu'il fait.
const natureLabel = (codes) => {
  const list = (codes || []).map((c) => SUPPLIER_NATURES.find((n) => n.id === c)?.label).filter(Boolean);
  return list.length ? list.join(" · ") : "Tiers";
};

function Fournisseurs({ canMutate }) {
  const [rows, setRows] = React.useState(null);
  const [error, setError] = React.useState("");
  const [editing, setEditing] = React.useState(null); // objet fournisseur (ou {} pour nouveau)
  const [viewing, setViewing] = React.useState(null); // fiche détail (factures)
  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("");
  const [natureFilter, setNatureFilter] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      setError("");
      const list = await api.suppliers();
      const arr = Array.isArray(list) ? list : (list?.getAllSupplier || list?.data || []);
      setRows(Array.isArray(arr) ? arr : []);
    } catch (e) { setError(String(e.message || e)); setRows([]); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const toggleStatus = async (s) => {
    const next = String(s.status) === "true" ? "false" : "true";
    if (next === "false" && !window.confirm(`Désactiver le fournisseur « ${s.name} » ?`)) return;
    try { await api.setSupplierStatus(s.id, next); await load(); }
    catch (e) { setError(String(e.message || e)); }
  };

  const filtered = (rows || []).filter((s) => {
    // Le domaine principal ne suffit pas : un tiers coche sur plusieurs domaines
    // doit ressortir sur chacun d'eux.
    if (typeFilter && s.supplierType !== typeFilter && !(s.domains || []).includes(typeFilter)) return false;
    if (natureFilter === "__unset" && (s.natures?.length || 0) > 0) return false;
    if (natureFilter && natureFilter !== "__unset" && !(s.natures || []).includes(natureFilter)) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return [s.name, s.phone, s.email, s.contactPerson, s.rccm, s.nationalId].some((v) => String(v || "").toLowerCase().includes(q));
  });
  const active = (rows || []).filter((s) => String(s.status) === "true");
  const companies = active.filter((s) => (s.partyType || "company") === "company").length;
  const persons = active.length - companies;
  const page = usePaginated(filtered, 20, filtered.length);

  return (
    <>
      <PageHead eyebrow="Référentiel central · partagé entre apps" title="Fournisseurs" />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}
      <div className="g4 kpis" style={{ marginBottom: 18 }}>
        <Mini label="Fournisseurs actifs" value={active.length} />
        <Mini label="Entreprises" value={companies} />
        <Mini label="Personnes" value={persons} />
        <Mini label="Total (avec inactifs)" value={(rows || []).length} />
      </div>
      <div className="card pad" style={{ marginBottom: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input className="input" style={{ flex: 1, minWidth: 200 }} placeholder="Rechercher (nom, téléphone, contact, RCCM…)" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="select" style={{ height: 36 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">Tous les domaines</option>
          {SUPPLIER_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <select className="select" style={{ height: 36 }} value={natureFilter} onChange={(e) => setNatureFilter(e.target.value)}>
          <option value="">Toutes les natures</option>
          {SUPPLIER_NATURES.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          <option value="__unset">— Non classés —</option>
        </select>
        <PageAction action={canMutate ? "Nouveau fournisseur" : "Rafraîchir"} actionIcon={canMutate ? "plus" : "download"} onAction={canMutate ? () => setEditing({}) : load} />
      </div>
      <div className="card pad table-card">
        <div className="section-head"><h3 className="font-display">Liste des fournisseurs</h3><span className="tiny">{rows ? `${filtered.length} fournisseur(s)` : "Chargement…"}</span></div>
        <div className="tbl-scroll">
          <table className="tbl" style={{ minWidth: 940 }}>
            <thead><tr><th>Nom</th><th>Type</th><th>Nature</th><th>Domaine</th><th>Contact</th><th>Téléphone</th><th>Pièces légales</th><th className="r">Action</th></tr></thead>
            <tbody>
              {page.shown.map((s) => {
                const inactive = String(s.status) !== "true";
                const isCompany = (s.partyType || "company") === "company";
                return (
                  <tr key={s.id} style={{ cursor: "pointer", ...(inactive ? { opacity: 0.5 } : {}) }} title="Voir la fiche et les factures" onClick={() => setViewing(s)}>
                    <td style={{ fontWeight: 500 }}>{s.name}{inactive && <span className="chip" style={{ marginLeft: 6 }}>inactif</span>}</td>
                    <td><span className="chip">{isCompany ? "🏢 Entreprise" : "👤 Personne"}</span></td>
                    <td className="muted">{natureLabel(s.natures)}</td>
                    <td className="muted" title={(s.domains || []).map(supplierTypeLabel).join(", ")}>{supplierTypeLabel(s.supplierType)}{(s.domains?.length || 0) > 1 ? ` +${s.domains.length - 1}` : ""}</td>
                    <td className="muted">{s.contactPerson || (isCompany ? "—" : s.name)}</td>
                    <td className="muted">{s.phone || "—"}</td>
                    <td className="tiny muted">{isCompany ? (s.rccm ? `RCCM ${s.rccm}` : "—") : (s.nationalId ? `ID ${s.nationalId}` : "—")}{s.taxId ? ` · NIF ${s.taxId}` : ""}</td>
                    <td className="r" style={{ whiteSpace: "nowrap" }} onClick={(ev) => ev.stopPropagation()}>
                      {canMutate && <button className="btn-sm" style={{ minHeight: 44 }} onClick={() => setEditing(s)}>Modifier</button>}
                      {canMutate && <button className="btn-sm" style={{ marginLeft: 6, minHeight: 44 }} onClick={() => toggleStatus(s)}>{inactive ? "Activer" : "Désactiver"}</button>}
                    </td>
                  </tr>
                );
              })}
              {rows && !filtered.length && <tr><td colSpan={7} className="muted" style={{ textAlign: "center", padding: 24 }}>Aucun fournisseur.</td></tr>}
            </tbody>
          </table>
        </div>
        <ShowMore page={page} />
      </div>
      {viewing && <SupplierDetailModal supplier={viewing} onClose={() => setViewing(null)} />}
      {editing && <SupplierModal initial={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />}
    </>
  );
}

function SupplierModal({ initial, onClose, onSaved }) {
  const [f, setF] = React.useState({
    name: initial.name || "", partyType: initial.partyType || "company", supplierType: initial.supplierType || "general",
    // Multi-valeurs : un menuisier peut nous vendre des portes ET poser un plafond,
    // et un sous-traitant peut devoir apparaitre dans BatiPro et Domus a la fois.
    domains: initial.domains?.length ? initial.domains : [initial.supplierType || "general"],
    natures: initial.natures || [],
    phone: initial.phone || "", email: initial.email || "", address: initial.address || "",
    contactPerson: initial.contactPerson || "", rccm: initial.rccm || "", nationalId: initial.nationalId || "",
    taxId: initial.taxId || "", paymentTerms: initial.paymentTerms || "", notes: initial.notes || "",
  });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const toggle = (k, v) => setF((p) => ({ ...p, [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] }));
  const isCompany = f.partyType === "company";

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name.trim()) { setError("Le nom est requis."); return; }
    if (!f.phone.trim()) { setError("Le téléphone est requis."); return; }
    setBusy(true); setError("");
    // n'envoie que les champs renseignés (les optionnels vides → non transmis)
    const body = { name: f.name.trim(), partyType: f.partyType, supplierType: f.supplierType, phone: f.phone.trim() };
    // Le domaine principal reste dans supplierType (lu par les ecrans existants) ;
    // le backend le rajoute de lui-meme aux domaines, d'ou l'absence de doublon ici.
    body.domains = f.domains.length ? f.domains : [f.supplierType];
    body.natures = f.natures;
    ["email", "address", "contactPerson", "rccm", "nationalId", "taxId", "paymentTerms", "notes"].forEach((k) => { if (f[k]?.trim()) body[k] = f[k].trim(); });
    try {
      if (initial.id) await api.updateSupplier(initial.id, body);
      else await api.createSupplier(body);
      await onSaved();
    } catch (e2) { setError(String(e2.message || e2)); setBusy(false); }
  };

  const Field = ({ label, children }) => <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--ink-700)" }}>{label}<div style={{ marginTop: 4 }}>{children}</div></label>;

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 640 }} onSubmit={submit}>
        <div className="modal-head">
          <div><h2 className="font-display">{initial.id ? "Modifier le fournisseur" : "Nouveau fournisseur"}</h2><p>Référentiel central · réutilisé par BâtiPro, Domus, FarmOS</p></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="modal-body" style={{ display: "grid", gap: 12 }}>
          <Field label="Type de tiers">
            <div className="segtabs">
              {PARTY_TYPES.map((p) => <button key={p.id} type="button" className={`segtab ${f.partyType === p.id ? "active grad-accent" : ""}`} onClick={() => set("partyType", p.id)}>{p.id === "company" ? "🏢 " : "👤 "}{p.label}</button>)}
            </div>
          </Field>
          <Field label={isCompany ? "Nom de l'entreprise" : "Nom complet"}>
            <input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={isCompany ? "Ex : SARL Kintambo Matériaux" : "Ex : Jean Mukendi"} autoFocus />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Domaine principal"><select className="select" value={f.supplierType} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, supplierType: v, domains: p.domains.includes(v) ? p.domains : [...p.domains, v] })); }}>{SUPPLIER_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></Field>
            <Field label="Téléphone"><input className="input" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+243…" /></Field>
          </div>
          <Field label="Visible aussi dans">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {SUPPLIER_TYPES.map((t) => {
                const on = f.domains.includes(t.id);
                const locked = t.id === f.supplierType; // le domaine principal ne se decoche pas
                return (
                  <label key={t.id} className="chk-row" style={{ fontSize: 12.5, opacity: locked ? 0.6 : 1 }}>
                    <input type="checkbox" checked={on} disabled={locked} onChange={() => toggle("domains", t.id)} />
                    {t.label}
                  </label>
                );
              })}
            </div>
            <p style={{ margin: "4px 0 0", fontSize: 11.5, color: "var(--ink-500)" }}>Un sous-traitant coché sur plusieurs domaines reste une seule fiche, avec un seul historique de facturation.</p>
          </Field>
          <Field label="Nature (ce que fait le tiers)">
            <div style={{ display: "grid", gap: 6 }}>
              {SUPPLIER_NATURES.map((n) => (
                <label key={n.id} className="chk-row" style={{ fontSize: 12.5 }}>
                  <input type="checkbox" checked={f.natures.includes(n.id)} onChange={() => toggle("natures", n.id)} />
                  <span><strong>{n.label}</strong> <span style={{ color: "var(--ink-500)" }}>— {n.hint}</span></span>
                </label>
              ))}
            </div>
            <p style={{ margin: "4px 0 0", fontSize: 11.5, color: "var(--ink-500)" }}>Laissé vide, le tiers reste visible partout — il n'est simplement pas encore classé.</p>
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="E-mail"><input className="input" value={f.email} onChange={(e) => set("email", e.target.value)} placeholder="contact@…" /></Field>
            <Field label={isCompany ? "Personne de contact" : "Téléphone secondaire (optionnel)"}><input className="input" value={f.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} placeholder={isCompany ? "Nom du contact" : "—"} /></Field>
          </div>
          <Field label="Adresse"><input className="input" value={f.address} onChange={(e) => set("address", e.target.value)} placeholder="Quartier, commune, ville" /></Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            {isCompany
              ? <Field label="RCCM"><input className="input" value={f.rccm} onChange={(e) => set("rccm", e.target.value)} placeholder="CD/KIN/RCCM/…" /></Field>
              : <Field label="ID national"><input className="input" value={f.nationalId} onChange={(e) => set("nationalId", e.target.value)} placeholder="N° pièce d'identité" /></Field>}
            <Field label="NIF (n° impôt)"><input className="input" value={f.taxId} onChange={(e) => set("taxId", e.target.value)} placeholder="Optionnel" /></Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Conditions de paiement"><input className="input" value={f.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} placeholder="Ex : 30 jours, comptant" /></Field>
            <Field label="Notes"><input className="input" value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optionnel" /></Field>
          </div>
          {error && <div className="inline-error">{error}</div>}
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-accent grad-accent" disabled={busy}>{busy ? "…" : "Enregistrer"}</button></div>
      </form>
    </div>
  );
}

/* ── Achats / Factures fournisseurs ────────────────────────────────────── */
function Achats({ canMutate }) {
  const [rows, setRows] = React.useState(null);
  const [info, setInfo] = React.useState(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [openInv, setOpenInv] = React.useState(null);

  const load = React.useCallback(async () => {
    try {
      setError("");
      const [list, agg] = await Promise.all([
        api.purchaseInvoices().catch(() => []),
        api.purchaseInvoicesInfo().catch(() => null),
      ]);
      // findAll renvoie { data, total } ou un tableau selon la version : on normalise.
      const arr = Array.isArray(list) ? list : (list?.data || list?.rows || []);
      setRows(Array.isArray(arr) ? arr : []);
      setInfo(agg && agg._sum ? agg : null);
    } catch (e) { setError(String(e.message || e)); setRows([]); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const approve = async (id) => {
    const comment = window.prompt("Commentaire d'approbation (optionnel) :") ?? "";
    setBusy(true);
    try { await api.approvePurchaseInvoice(id, comment); await load(); }
    catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  // Totaux par devise (SIFA) : chaque facture porte sa devise (currencyId/currencyCode).
  const invByCur = (pick) => {
    const map = new Map();
    (rows || []).forEach((r) => {
      const k = String(r.currencyId ?? "null");
      const acc = map.get(k) || { currencyId: r.currencyId ?? null, currencyCode: r.currencyCode || null, total: 0 };
      acc.total += Number(pick(r) || 0);
      map.set(k, acc);
    });
    return [...map.values()];
  };
  const amountByCur = invByCur((r) => r.totalAmount);
  const paidByCur = invByCur((r) => r.paidAmount ?? (Number(r.totalAmount || 0) - Number(r.dueAmount || 0)));
  const dueByCur = invByCur((r) => r.dueAmount);
  const page = usePaginated(rows || [], 20, (rows || []).length);

  return (
    <>
      <PageHead eyebrow="Comptes fournisseurs · gate purchase" title="Factures fournisseurs" />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}
      <div className="g4 kpis" style={{ marginBottom: 18 }}>
        <Mini label="Factures" value={(rows || []).length} />
        <Mini label="Total facturé (par devise)" value={<ByCur list={amountByCur} />} />
        <Mini label="Payé (par devise)" value={<ByCur list={paidByCur} />} valueClass="pos" />
        <Mini label="Reste dû (par devise)" value={<ByCur list={dueByCur} />} valueClass="neg" />
      </div>
      <div className="searchbar"><PageAction action="Rafraîchir" actionIcon="bellRing" onAction={load} ghost /></div>
      <div className="card pad table-card">
        <div className="section-head"><h3 className="font-display">Liste des factures d'achat</h3><span className="tiny">{rows ? `${rows.length} facture(s)` : "Chargement…"}</span></div>
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 720 }}>
            <thead><tr><th>Date</th><th>Pièce</th><th>Fournisseur</th><th className="r">Total</th><th className="r">Reste dû</th><th className="r">Action</th></tr></thead>
            <tbody>
              {page.shown.map((r) => (
                <tr key={r.id} style={{ cursor: "pointer" }} title="Voir le détail" onClick={() => setOpenInv(r.id)}>
                  <td>{fmtDate(r.date, "")}</td>
                  <td className="muted">{r.invoiceMemoNo || `#${r.id}`}</td>
                  <td style={{ fontWeight: 500 }}>{r.supplierName || `Fournisseur #${r.supplierId}`}</td>
                  <td className="r">{mc(Number(r.totalAmount || 0), r)}</td>
                  <td className={`r ${Number(r.dueAmount) > 0 ? "neg" : "pos"}`}>{mc(Number(r.dueAmount || 0), r)}</td>
                  <td className="r" onClick={(ev) => ev.stopPropagation()}>
                    {canMutate
                      ? <button className="btn-sm grad-accent" style={{ minHeight: 44 }} disabled={busy} onClick={() => approve(r.id)}>Approuver</button>
                      : <span className="muted tiny">lecture seule</span>}
                  </td>
                </tr>
              ))}
              {rows && rows.length === 0 && <tr><td colSpan={7} className="muted">Aucune facture d'achat. Connecté à <code>/purchase-invoice</code>.</td></tr>}
              {rows === null && <tr><td colSpan={7} className="muted">Chargement…</td></tr>}
            </tbody>
          </table>
        </div>
        <ShowMore page={page} />
        {openInv != null && <PurchaseInvoiceModal invoiceId={openInv} onClose={() => setOpenInv(null)} />}
        <p className="tiny muted" style={{ marginTop: 10 }}>Module gaté (sourceModule « purchase ») : l'approbation déclenche la comptabilisation de l'écriture différée via le workflow.</p>
      </div>
    </>
  );
}

/* ── Stock & entrepôts ─────────────────────────────────────────────────── */
const ORDER_STATUS_FR = { draft: "Brouillon", ordered: "Commandé", received: "Reçu", cancelled: "Annulé" };
function Stock() {
  const [warehouses, setWarehouses] = React.useState(null);
  const [stockByWh, setStockByWh] = React.useState({});
  const [currencies, setCurrencies] = React.useState([]);
  const [openPo, setOpenPo] = React.useState(null);
  const [orders, setOrders] = React.useState(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      setError("");
      const [whs, ords] = await Promise.all([
        api.warehouses(),
        api.purchaseOrders().catch(() => []),
      ]);
      const arr = Array.isArray(whs) ? whs : (whs?.data || []);
      setWarehouses(arr);
      setOrders(Array.isArray(ords) ? ords : (ords?.data || []));
      const entries = await Promise.all(arr.map(async (w) => {
        try { return [w.id, await api.warehouseStock(w.id)]; } catch { return [w.id, []]; }
      }));
      setStockByWh(Object.fromEntries(entries));
    } catch (e) { setError(String(e.message || e)); setWarehouses([]); }
  }, []);
  React.useEffect(() => { load(); api.currencies().then((r) => setCurrencies(asArray(r, "getAllCurrency"))).catch(() => setCurrencies([])); }, [load]);

  // Réception : récupère les lignes restant à recevoir et appelle receiveOrder.
  const receive = async (orderId) => {
    setBusy(true);
    try {
      const detail = await api.purchaseOrder(orderId);
      const order = detail.order || detail;
      const lines = (detail.lines || []).map((l) => ({
        productId: l.productId,
        purchaseOrderLineId: l.id,
        quantity: Math.max(0, Number(l.quantity || 0) - Number(l.receivedQuantity || 0)),
        unitCost: Number(l.unitPrice || 0),
      })).filter((l) => l.quantity > 0);
      if (!lines.length) { notify("Rien à recevoir (déjà tout reçu)."); return; }
      await api.receiveOrder(orderId, { warehouseId: order.warehouseId, lines });
      await load();
    } catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  if (warehouses && warehouses.length === 0 && (!orders || orders.length === 0)) {
    return (
      <>
        <PageHead eyebrow="Inventaire · procurement" title="Stock & entrepôts" action="Rafraîchir" actionIcon="bellRing" onAction={load} ghost />
        {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}
        <EmptyState title="Aucun entrepôt ni commande" detail="Connecté à /procurement : les entrepôts, niveaux de stock et bons de commande s'afficheront après création." icon="warehouse" />
      </>
    );
  }

  return (
    <>
      <PageHead eyebrow="Inventaire · procurement" title="Stock & entrepôts" action="Rafraîchir" actionIcon="bellRing" onAction={load} ghost />
      {error && <div className="card pad" style={{ marginBottom: 12, color: "var(--rose-600)" }}>{error}</div>}

      {orders && orders.length > 0 && (
        <div className="card pad table-card" style={{ marginBottom: 16 }}>
          <div className="section-head"><h3 className="font-display">Bons de commande</h3><span className="tiny">{orders.length} commande(s)</span></div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 560 }}>
              <thead><tr><th>Réf.</th><th>Fournisseur</th><th>Statut</th><th className="r">Total</th><th className="r">Action</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} style={{ cursor: "pointer" }} title="Voir le détail du bon de commande" onClick={() => setOpenPo(o)}>
                    <td className="muted">{o.reference || `PO-${o.id}`}</td>
                    <td>{o.supplierName || (o.supplierId ? `Fournisseur #${o.supplierId}` : "—")}</td>
                    <td><span className={`chip ${o.status === "received" ? "pos" : o.status === "cancelled" ? "" : "ink"}`}>{ORDER_STATUS_FR[o.status] || o.status}</span></td>
                    <td className="r">{nf.format(Number(o.totalAmount || 0))} {curCode(currencies, o.currencyId) || "(devise non précisée)"}</td>
                    <td className="r" onClick={(ev) => ev.stopPropagation()}>
                      {o.status !== "received" && o.status !== "cancelled"
                        ? <button className="btn-sm grad-accent" style={{ minHeight: 44 }} disabled={busy} onClick={() => receive(o.id)}>Recevoir</button>
                        : <span className="muted tiny">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tiny muted" style={{ marginTop: 10 }}>Recevoir une commande crée les mouvements de stock et incrémente les quantités en entrepôt.</p>
        </div>
      )}

      {openPo && <PurchaseOrderModal orderId={openPo.id} code={curCode(currencies, openPo.currencyId)} onClose={() => setOpenPo(null)} />}
      {warehouses === null && <div className="card pad muted">Chargement…</div>}
      {(warehouses || []).map((w) => {
        const stock = stockByWh[w.id] || [];
        return (
          <div className="card pad table-card" key={w.id} style={{ marginBottom: 16 }}>
            <div className="section-head"><h3 className="font-display">{w.name}{w.code ? ` · ${w.code}` : ""}</h3><span className="tiny">{stock.length} référence(s)</span></div>
            <div className="tbl-scroll">
              <table className="tbl num" style={{ minWidth: 480 }}>
                <thead><tr><th>Article</th><th className="r">Quantité</th><th>Unité</th></tr></thead>
                <tbody>
                  {stock.map((s, i) => (
                    <tr key={s.id || i}><td style={{ fontWeight: 500 }}>{s.itemName || s.name || s.productName || `Article #${s.itemId || s.id}`}</td><td className="r">{nf.format(Number(s.quantity ?? s.qty ?? 0))}</td><td>{s.unit || "—"}</td></tr>
                  ))}
                  {stock.length === 0 && <tr><td colSpan={3} className="muted">Aucun mouvement de stock.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </>
  );
}

/* ── États financiers ──────────────────────────────────────────────────── */
function Etats({ is, bs, tb, curFilter = "" }) {
  const [tab, setTab] = React.useState("resultat");
  const [acct, setAcct] = React.useState(null);
  // Drill-down : clic sur un compte -> ses écritures -> détail d'écriture.
  const drill = (r) => ({ onClick: () => setAcct({ id: r.id, name: r.subAccount || r.account, cur: r.currencyCode || "" }), style: { cursor: "pointer" }, title: "Voir les écritures du compte" });
  const tabs = [["resultat", "Compte de résultat"], ["bilan", "Bilan"], ["balance", "Balance"], ["flux", "Flux de trésorerie"]];
  // États réels depuis le grand livre moderne.
  // Filtre devise global (SIFA, sans conversion) : on restreint chaque liste du rapport
  // — lignes ET totaux *ByCurrency — à la devise choisie. Les scalaires (totaux toutes
  // devises confondues) ne sont plus fiables en mono-devise → recalculés depuis les byCurrency.
  const filterReport = React.useCallback((rep) => {
    if (!rep || !curFilter) return rep;
    const keep = (l) => (Array.isArray(l) ? l.filter((row) => String(row?.currencyCode ?? "") === curFilter) : l);
    const out = { ...rep };
    Object.keys(out).forEach((k) => { if (Array.isArray(out[k])) out[k] = keep(out[k]); });
    return out;
  }, [curFilter]);
  const liveIs = React.useMemo(() => filterReport(is), [is, filterReport]);
  const liveBs = React.useMemo(() => filterReport(bs), [bs, filterReport]);
  const liveTb = React.useMemo(() => filterReport(tb), [tb, filterReport]);
  const hasLiveIs = liveIs && (liveIs.revenue?.length || liveIs.expenses?.length);
  const hasLiveBs = liveBs && (liveBs.assets?.length || liveBs.liabilities?.length || liveBs.equity?.length);
  const hasLiveTb = liveTb && ((liveTb.debits?.length || 0) + (liveTb.credits?.length || 0) > 0);

  // En mono-devise les scalaires (toutes devises) ne s'appliquent plus : on somme les byCurrency filtrés.
  const sumBy = (list) => (Array.isArray(list) ? list.reduce((s, c) => s + Number(c.total ?? c.amount ?? 0), 0) : 0);
  const rev = hasLiveIs ? (curFilter ? sumBy(liveIs.revenueByCurrency) : Number(liveIs.totalRevenue)) : 0;
  const exp = hasLiveIs ? (curFilter ? sumBy(liveIs.expensesByCurrency) : Number(liveIs.totalExpenses)) : 0;
  const profit = hasLiveIs ? (curFilter ? rev - exp : Number(liveIs.netIncome)) : 0;

  // Export CSV de l'onglet courant (depuis le grand livre).
  const exportCurrent = () => {
    if (tab === "resultat" && hasLiveIs) {
      const rows = [
        ...liveIs.revenue.map((r) => ({ poste: r.subAccount || r.account, sens: "Produit", montant: r.amount })),
        ...liveIs.expenses.map((r) => ({ poste: r.subAccount || r.account, sens: "Charge", montant: r.amount })),
        { poste: "Résultat net", sens: profit >= 0 ? "Excédent" : "Déficit", montant: profit },
      ];
      exportCsv("compte-resultat.csv", [["poste", "Poste"], ["sens", "Sens"], ["montant", "Montant"]], rows);
    } else if (tab === "bilan" && hasLiveBs) {
      const rows = [
        ...(liveBs.assets || []).map((r) => ({ poste: r.subAccount || r.account, classe: "Actif", montant: r.amount })),
        ...(liveBs.liabilities || []).map((r) => ({ poste: r.subAccount || r.account, classe: "Passif", montant: r.amount })),
        ...(liveBs.equity || []).map((r) => ({ poste: r.subAccount || r.account, classe: "Capitaux", montant: r.amount })),
      ];
      exportCsv("bilan.csv", [["poste", "Poste"], ["classe", "Classe"], ["montant", "Montant"]], rows);
    } else if (tab === "balance" && hasLiveTb) {
      exportCsv("balance.csv", [["account", "Compte"], ["debit", "Solde débit"], ["credit", "Solde crédit"]],
        [...(liveTb.debits || []).map((r) => ({ account: r.subAccount || r.account, debit: r.balance, credit: "" })),
         ...(liveTb.credits || []).map((r) => ({ account: r.subAccount || r.account, debit: "", credit: Math.abs(r.balance) }))]);
    } else { notify("Rien à exporter sur cet onglet."); }
  };
  return (
    <>
      <PageHead eyebrow="Depuis le grand livre" title="États financiers" action="Exporter (CSV)" actionIcon="download" onAction={exportCurrent} ghost />
      {acct && <AccountLedgerModal accountId={acct.id} title={acct.name} currencyCode={acct.cur} onClose={() => setAcct(null)} />}
      <div className="segtabs">{tabs.map(([id, lbl]) => <button key={id} className={`segtab ${tab === id ? "active grad-accent" : ""}`} onClick={() => setTab(id)}>{lbl}</button>)}</div>

      {tab === "resultat" && (
        hasLiveIs ? <div className="card pad" style={{ maxWidth: 680 }}>
          <h3 className="block-title font-display">Compte de résultat</h3>
          <div className="stmt num">
            {liveIs.revenue.map((r) => <div className="ln" {...drill(r)} key={`r${r.id}-${r.currencyId ?? "x"}`}><span className="muted">{r.subAccount || r.account}</span><span className="pos">{mc(r.amount, r)}</span></div>)}
            <div className="ln bold"><span>Total produits</span><span className="pos"><ByCur list={liveIs.revenueByCurrency} /></span></div>
            {liveIs.expenses.map((r) => <div className="ln" {...drill(r)} key={`e${r.id}-${r.currencyId ?? "x"}`} style={{ marginTop: 0, cursor: "pointer" }}><span className="muted">{r.subAccount || r.account}</span><span className="neg">{mc(r.amount, r)}</span></div>)}
            <div className="ln bold"><span>Total charges</span><span className="neg"><ByCur list={liveIs.expensesByCurrency} /></span></div>
            <div className="ln total" style={{ background: "var(--emerald-50)" }}><span style={{ color: "var(--emerald-800)" }}>Résultat (par devise)</span><span><ByCur list={netByCurrency(liveIs.revenueByCurrency, liveIs.expensesByCurrency)} /></span></div>
          </div>
        </div> : <EmptyState title="Compte de résultat vide" detail="Aucune ligne produit/charge réelle n'est disponible dans le grand livre." icon="barChart" />
      )}

      {tab === "bilan" && (
        hasLiveBs ? <div className="card pad" style={{ maxWidth: 820 }}>
          <h3 className="block-title font-display">Bilan</h3>
          <div className="g2">
            <div>
              <div className="tiny" style={{ textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 4 }}>Actif</div>
              <div className="stmt num">
                {liveBs.assets.map((r) => <div className="ln" {...drill(r)} key={`a${r.id}-${r.currencyId ?? "x"}`}><span className="muted">{r.subAccount || r.account}</span><span>{mc(r.amount, r)}</span></div>)}
                <div className="ln total" style={{ background: "var(--blue-50)" }}><span style={{ color: "var(--blue-800)" }}>Total Actif</span><span><ByCur list={liveBs.assetsByCurrency} /></span></div>
              </div>
              {(liveBs.exchangeClearing || []).length > 0 && <ExchangeClearingLine style={{ marginTop: 8 }} />}
            </div>
            <div>
              <div className="tiny" style={{ textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 4 }}>Passif + Capitaux propres</div>
              <div className="stmt num">
                {[...liveBs.liabilities.map((r) => <div className="ln" {...drill(r)} key={`l${r.id}-${r.currencyId ?? "x"}`}><span className="muted">{r.subAccount || r.account}</span><span>{mc(r.amount, r)}</span></div>),
                  ...liveBs.equity.map((r) => <div className="ln" {...drill(r)} key={`eq${r.id}-${r.currencyId ?? "x"}`}><span className="muted">{r.subAccount || r.account}</span><span>{mc(r.amount, r)}</span></div>)]}
                <div className="ln total" style={{ background: "var(--blue-50)" }}><span style={{ color: "var(--blue-800)" }}>Total Passif + CP</span><span><ByCur list={sumByCurrency(liveBs.liabilitiesByCurrency, liveBs.equityByCurrency)} /></span></div>
              </div>
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            {liveBs.balanced
              ? <span className="chip emerald"><Icon name="check" style={{ width: 11, height: 11 }} /> Bilan équilibré · Actif = Passif + CP</span>
              : <span className="chip" style={{ background: "var(--rose-50)", color: "var(--rose-600)" }}>Écart de bilan à vérifier</span>}
          </div>
        </div> : <EmptyState title="Bilan vide" detail="Aucune ligne bilan réelle n'est disponible dans le grand livre." icon="scale" />
      )}

      {tab === "balance" && (
        hasLiveTb ? <div className="card pad table-card">
          <div className="section-head"><h3 className="font-display">Balance générale</h3><button className="link" onClick={() => exportCsv("balance.csv", [["account", "Compte"], ["debit", "Solde débit"], ["credit", "Solde crédit"]], [...(liveTb.debits || []).map((r) => ({ account: r.subAccount || r.account, debit: r.balance, credit: "" })), ...(liveTb.credits || []).map((r) => ({ account: r.subAccount || r.account, debit: "", credit: Math.abs(r.balance) }))])}><Icon name="download" style={{ width: 13, height: 13 }} /> Exporter</button></div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 560 }}>
              <thead><tr><th>Compte</th><th>Intitulé</th><th className="r">Solde débit</th><th className="r">Solde crédit</th></tr></thead>
              <tbody>
                {[...(liveTb.debits || []).map((r) => ({ ...r, debit: r.balance, credit: null })), ...(liveTb.credits || []).map((r) => ({ ...r, debit: null, credit: Math.abs(r.balance) }))].map((r) => (
                  <tr {...drill(r)} key={`${r.id}-${r.currencyId ?? "x"}`}><td style={{ fontWeight: 500 }}>{r.id}</td><td style={{ fontVariantNumeric: "normal" }}>{r.subAccount || r.account}</td><td className="r">{r.debit ? `${r.currencyCode || ""} ${nf.format(r.debit)}`.trim() : <span className="muted">—</span>}</td><td className="r">{r.credit ? `${r.currencyCode || ""} ${nf.format(r.credit)}`.trim() : <span className="muted">—</span>}</td></tr>
                ))}
              </tbody>
              <tfoot>
                {(liveTb.byCurrency || []).map((c) => (
                  <tr key={`tot-${c.currencyId ?? "x"}`}><td colSpan={2}>Totaux</td><td className="r">{`${c.currencyCode || ""} ${nf.format(Number(c.totalDebit || 0))}`.trim()}</td><td className="r">{`${c.currencyCode || ""} ${nf.format(Math.abs(Number(c.totalCredit || 0)))}`.trim()}</td></tr>
                ))}
              </tfoot>
            </table>
          </div>
          <div style={{ marginTop: 12 }}><span className={`chip ${liveTb.match ? "emerald" : "amber"}`}><Icon name={liveTb.match ? "check" : "alertTriangle"} style={{ width: 11, height: 11 }} /> {liveTb.match ? "Balance équilibrée" : "Balance à vérifier"}</span></div>
        </div> : <EmptyState title="Balance générale vide" detail="Aucun solde réel n'est disponible dans `/ledger/trial-balance`." icon="barChart" />
      )}

      {tab === "flux" && (() => {
        // Flux de trésorerie (méthode indirecte simplifiée), STRICTEMENT par devise (jamais d'addition
        // entre devises, jamais de devise en dur) : résultat net par devise + position de trésorerie du bilan.
        const treasury = hasLiveBs ? (liveBs.assets || []).filter((a) => /banque|bank|caisse|cash|trésor|tresor/i.test(a.subAccount || a.account || "")) : [];
        const netCur = hasLiveIs ? netByCurrency(liveIs.revenueByCurrency, liveIs.expensesByCurrency) : [];
        const codes = [...new Set([...netCur.map((c) => c.currencyCode || ""), ...treasury.map((a) => a.currencyCode || "")])];
        if (!hasLiveIs && !treasury.length) {
          return <EmptyState title="Flux de trésorerie indisponible" detail="Aucun résultat ni compte de trésorerie réel dans le grand livre pour construire le tableau des flux." icon="wallet" />;
        }
        const money = (v, code) => `${nf.format(Number(v || 0))} ${code || "(devise non précisée)"}`;
        return (
          <div className="card pad" style={{ maxWidth: 680 }}>
            <h3 className="block-title font-display">Flux de trésorerie (méthode indirecte)</h3>
            <p className="tiny muted" style={{ margin: "0 0 8px" }}>Un tableau par devise, sans conversion. Cliquer un compte de trésorerie pour voir ses écritures puis le détail.</p>
            {codes.map((code) => {
              const net = netCur.find((c) => (c.currencyCode || "") === code);
              const accts = treasury.filter((a) => (a.currencyCode || "") === code);
              const closing = accts.reduce((s, a) => s + Math.round(Number(a.amount || 0) * 100), 0) / 100;
              return (
                <div key={code || "none"} className="stmt num" style={{ marginBottom: 16 }}>
                  <div className="ln bold"><span>Devise : {code || "(non précisée)"}</span><span /></div>
                  <div className="ln bold"><span>Activités opérationnelles</span><span /></div>
                  <div className="ln"><span className="muted">Résultat net de l'exercice</span>{net ? <span className={net.total >= 0 ? "pos" : "neg"}>{money(net.total, code)}</span> : <span className="muted">—</span>}</div>
                  <div className="ln bold" style={{ marginTop: 10 }}><span>Position de trésorerie</span><span /></div>
                  {accts.length
                    ? accts.map((a, i) => <div className="ln" key={i} {...drill(a)} style={{ cursor: "pointer", minHeight: 44, alignItems: "center" }}><span className="muted">{a.subAccount || a.account}</span><span className={Number(a.amount) >= 0 ? "pos" : "neg"}>{money(a.amount, code)}</span></div>)
                    : <div className="ln"><span className="muted">Aucun compte de trésorerie</span><span className="muted">—</span></div>}
                  <div className="ln total" style={{ background: closing >= 0 ? "var(--emerald-50)" : "var(--rose-50)" }}>
                    <span style={{ color: closing >= 0 ? "var(--emerald-800)" : "var(--rose-600)" }}>Trésorerie de clôture ({code || "devise non précisée"})</span>
                    <span className={closing >= 0 ? "pos" : "neg"}>{money(closing, code)}</span>
                  </div>
                </div>
              );
            })}
            <p className="tiny muted" style={{ marginTop: 10 }}>Méthode indirecte simplifiée : résultat net + position de trésorerie du bilan. La variation période-à-période nécessitera un historique daté.</p>
          </div>
        );
      })()}
    </>
  );
}

/* ── TVA ───────────────────────────────────────────────────────────────── */
function Tva({ accounts = [], canMutate = true }) {
  const [acct, setAcct] = React.useState(null);
  const rows = accounts.filter(isTaxAccount);
  const page = usePaginated(rows, 20, rows.length);
  // Par devise (SIFA) : déductible = soldes débiteurs, collectée = soldes créditeurs.
  const deductibleByCur = accBalByCur(rows, (a) => Math.max(0, balanceOf(a)));
  const collectedByCur = accBalByCur(rows, (a) => Math.abs(Math.min(0, balanceOf(a))));
  const netByCur = netByCurrency(collectedByCur, deductibleByCur);

  // Taux de taxe paramétrables (réutilise l'API product-vat existante).
  const [rates, setRates] = React.useState(null);
  const [showNew, setShowNew] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const loadRates = React.useCallback(async () => {
    try { const r = await api.taxRates(); setRates(Array.isArray(r) ? r : (r?.data || [])); }
    catch (e) { setError(String(e.message || e)); setRates([]); }
  }, []);
  React.useEffect(() => { loadRates(); }, [loadRates]);
  const createRate = async (form) => {
    setBusy(true);
    try { await api.createTaxRate({ title: form.title, percentage: Number(form.percentage) }); setShowNew(false); await loadRates(); }
    catch (e) { setError(String(e.message || e)); }
    finally { setBusy(false); }
  };

  const ratesPanel = (
    <>
      <div className="card pad table-card" style={{ marginBottom: 16 }}>
        <div className="section-head"><h3 className="font-display">Taux de taxe</h3>{canMutate && <button className="btn-sm grad-accent" onClick={() => setShowNew(true)}>+ Nouveau taux</button>}</div>
        {error && <div className="tiny" style={{ color: "var(--rose-600)", marginBottom: 8 }}>{error}</div>}
        <div className="tbl-scroll">
          <table className="tbl" style={{ minWidth: 360 }}>
            <thead><tr><th>Libellé</th><th className="r">Taux</th><th>Statut</th></tr></thead>
            <tbody>
              {(rates || []).map((t) => (
                <tr key={t.id}><td style={{ fontWeight: 500 }}>{t.title}</td><td className="r">{Number(t.percentage)} %</td><td><span className={`chip ${String(t.status) === "true" ? "emerald-soft" : "ink"}`}>{String(t.status) === "true" ? "actif" : "inactif"}</span></td></tr>
              ))}
              {rates && rates.length === 0 && <tr><td colSpan={3} className="muted">Aucun taux. Créez-en un (ex. TVA 16 %).</td></tr>}
              {rates === null && <tr><td colSpan={3} className="muted">Chargement…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {showNew && <FormModal title="Nouveau taux de taxe" subtitle="TVA / autre taxe" submitLabel="Créer le taux" busy={busy}
        onClose={() => setShowNew(false)} onSubmit={createRate}
        fields={[{ key: "title", label: "Libellé (ex. TVA 16%)", required: true }, { key: "percentage", label: "Taux (%)", type: "number", required: true }]} />}
    </>
  );

  if (rows.length) {
    return (
      <>
        <PageHead eyebrow="Déclaration fiscale" title="TVA & taxes" />
        {ratesPanel}
        <div className="g3" style={{ marginBottom: 18 }}>
          <Mini label="TVA collectée (par devise)" value={<ByCur list={collectedByCur} />} valueClass="pos" />
          <Mini label="TVA déductible (par devise)" value={<ByCur list={deductibleByCur} />} valueClass="neg" />
          <Mini label="TVA nette (par devise)" value={<ByCur list={netByCur} />} tone="warn" />
        </div>
        <div className="card pad table-card">
          <div className="section-head"><h3 className="font-display">Soldes fiscaux</h3><span className="tiny">Depuis le ledger</span></div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 560 }}>
              <thead><tr><th>Compte</th><th>Type</th><th className="r">Solde</th></tr></thead>
              <tbody>{page.shown.map((a) => <tr key={`${a.id}-${a.currencyId ?? "x"}`} style={{ cursor: "pointer" }} title="Voir les écritures du compte" onClick={() => setAcct({ id: a.id, name: accountLabel(a), cur: a.currencyCode || "" })}><td style={{ fontWeight: 500 }}>{accountLabel(a)}</td><td>{accountType(a)}</td><td className={`r ${balanceOf(a) >= 0 ? "pos" : "neg"}`}>{mc(balanceOf(a), a)}</td></tr>)}</tbody>
            </table>
          </div>
          <ShowMore page={page} />
        </div>
      {acct && <AccountLedgerModal accountId={acct.id} title={acct.name} currencyCode={acct.cur} onClose={() => setAcct(null)} />}
      </>
    );
  }
  return (
    <>
      <PageHead eyebrow="Déclaration fiscale" title="TVA & taxes" />
      {ratesPanel}
      <EmptyState title="Aucun compte de taxe mouvementé" detail="Connecté au grand livre : les soldes TVA collectée/déductible s'afficheront dès qu'un sous-compte de taxe aura des écritures. Les taux ci-dessus servent à paramétrer la taxe." icon="receipt" />
    </>
  );
}

/* ── Modal création (écriture / compte) ────────────────────────────────── */
function RecordModal({ modal, accounts, mainAccounts, currencies = [], defaultCurrencyId, busy, error, onSave, onClose }) {
  const [form, setForm] = React.useState(() => defaults(modal.kind, accounts, mainAccounts, defaultCurrencyId));
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  const curCodeSel = curCode(currencies, form.currencyId) || CUR;
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSave(modal.kind, form); }}>
        <div className="modal-head"><div><h2 className="font-display">{modal.kind === "account" ? "Nouveau compte" : "Nouvelle écriture"}</h2><p>Compta NgoluApp</p></div><button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button></div>
        <div className="form-grid">
          {modal.kind === "transaction" && (
            <>
              <FField label="Date" type="date" value={form.date} onChange={(v) => set("date", v)} required />
              <FField label="Libellé" value={form.particulars} onChange={(v) => set("particulars", v)} required />
              <FSelect label="Débit" value={form.debitId} onChange={(v) => set("debitId", v)} rows={accounts} />
              <FSelect label="Crédit" value={form.creditId} onChange={(v) => set("creditId", v)} rows={accounts} />
              <label className="field"><span>Devise *</span>
                <Autocomplete value={form.currencyId} allowClear={false} placeholder="Choisir la devise…"
                  options={(currencies || []).map((c) => ({ value: String(c.currencyId ?? c.id), label: cleanCurrencySymbol(c) || c.currencyName || c.currencyCode }))}
                  onChange={(v) => set("currencyId", v)} />
              </label>
              <FField label={`Montant (${curCodeSel})`} type="number" value={form.amount} onChange={(v) => set("amount", v)} required />
              <FField label="Type / journal" value={form.type} onChange={(v) => set("type", v)} />
            </>
          )}
          {modal.kind === "account" && (
            <>
              <FField label="Nom" value={form.name} onChange={(v) => set("name", v)} required />
              <FSelect label="Compte principal" value={form.accountId} onChange={(v) => set("accountId", v)} rows={mainAccounts} />
            </>
          )}
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-accent grad-accent" disabled={busy || (modal.kind === "transaction" && !form.currencyId)}>{busy ? "Enregistrement…" : "Enregistrer"}</button></div>
      </form>
    </div>
  );
}
function FField({ label, value, onChange, type = "text", required = false }) {
  return <label className="field"><span>{label}</span><input required={required} type={type} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}
function FSelect({ label, value, onChange, rows }) {
  return <label className="field"><span>{label}</span>
    <Autocomplete value={value} onChange={onChange} placeholder="Rechercher un compte…"
      options={(rows || []).map((r) => ({ value: r.id, label: accountLabel(r) }))} />
  </label>;
}

/* Modal générique (remplace window.prompt) : titre + champs configurables. */
function FormModal({ title, subtitle, fields, submitLabel = "Enregistrer", busy, onSubmit, onClose }) {
  const [form, setForm] = React.useState(() => {
    const init = {};
    for (const f of fields) {
      init[f.key] = f.default ?? "";
      if (f.type === "money" && f.curKey) init[f.curKey] = f.curDefault ?? "";
    }
    return init;
  });
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  const submit = (e) => {
    e.preventDefault();
    if (fields.some((f) => f.required && !String(form[f.key] ?? "").trim())) return;
    onSubmit(form);
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-head"><div><h2 className="font-display">{title}</h2><p>{subtitle || "Compta NgoluApp"}</p></div><button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button></div>
        <div className="form-grid">
          {fields.map((f) => f.type === "textarea"
            ? <label className="field" key={f.key} style={{ gridColumn: "1 / -1" }}><span>{f.label}</span><textarea rows={3} value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} required={f.required} /></label>
            : f.type === "money"
            ? <label className="field" key={f.key} style={{ gridColumn: "1 / -1" }}><span>{f.label}</span><div className="money-row"><input type="number" placeholder={f.placeholder} value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} required={f.required} /><select value={form[f.curKey]} onChange={(e) => set(f.curKey, e.target.value)} required={f.curRequired}>{(f.curOptions || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div></label>
            : f.type === "select"
            ? <label className="field" key={f.key}><span>{f.label}</span><select value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} required={f.required}><option value="">—</option>{(f.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
            : <FField key={f.key} label={f.label} type={f.type || "text"} value={form[f.key]} onChange={(v) => set(f.key, v)} required={f.required} />)}
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-accent grad-accent" disabled={busy}>{busy ? "…" : submitLabel}</button></div>
      </form>
    </div>
  );
}
function defaults(kind, accounts, mainAccounts, defaultCurrencyId) {
  if (kind === "account") return { name: "", accountId: mainAccounts[0]?.id || 1 };
  return { date: new Date().toISOString().slice(0, 10), particulars: "", debitId: accounts[0]?.id || 1, creditId: accounts[1]?.id || accounts[0]?.id || 2, amount: 0, type: "transaction", currencyId: defaultCurrencyId != null ? String(defaultCurrencyId) : "" };
}

export default AppShell;
