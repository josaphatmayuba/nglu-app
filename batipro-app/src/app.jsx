import React from "react";
import { api, subcontractorSubmitUrl, clientDocumentUrl } from "./api.js";
import { usePermissions, can } from "./perms.js";
import { LoginScreen, useAuthToken, clearAuth } from "./auth.jsx";
import ViewerBoundary from "./ViewerBoundary.jsx";
import CurrencyPicker from "./CurrencyPicker.jsx";
import ProjectFunds from "./components/ProjectFunds.jsx";
import { ProjectStatement } from "./statement.jsx";
import SimpleOverview from "./SimpleOverview.jsx";
import StatementPage from "./statement-page.jsx";
import { BatiproPhoneField } from "./components/PhoneField.jsx";
import { isValidPhoneNumber } from "react-phone-number-input";
import { AiAssistant } from "./aiAssistant.jsx";

/* ────────────────────────────────────────────────────────────────────────
   Icônes (SVG inline, style lucide) — pas de dépendance externe.
   ──────────────────────────────────────────────────────────────────────── */
const P = {
  hardHat: "M2 18h20M10 5.5A6 6 0 0 0 4 11v3h16v-3a6 6 0 0 0-6-5.5M10 5.5V4a2 2 0 0 1 4 0v1.5M10 5.5h4",
  dashboard: "M3 3h7v7H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 14h7v7H3z",
  gantt: "M8 6h10M6 12h12M4 18h8M3 4v16",
  rotate3d: "M3 12a9 3 0 1 0 18 0 9 3 0 1 0-18 0M12 9v12M7 10l5 3 5-3",
  receipt: "M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1zM8 7h8M8 11h8M8 15h5",
  package: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13A4 4 0 0 1 16 11",
  plus: "M12 5v14M5 12h14",
  building2: "M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18ZM6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4",
  building: "M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01",
  home: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10",
  trendingUp: "M22 7l-8.5 8.5-5-5L2 17M16 7h6v6",
  wallet: "M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5M16 12h.01",
  alert: "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  calendarCheck: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 16l2 2 4-4",
  checkCircle: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3",
  loader: "M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83",
  circle: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  listChecks: "M11 6h10M11 12h10M11 18h10M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17",
  pieChart: "M21.21 15.89A10 10 0 1 1 8 2.83M22 12A10 10 0 0 0 12 2v10z",
  clipboard: "M9 2h6a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z",
  zap: "M13 2 3 14h9l-1 8 10-12h-9z",
  droplet: "M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z",
  paint: "M19 11H5V5h14a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2zM7 11v4a2 2 0 0 0 2 2h2v3a1 1 0 0 0 1 1h0a1 1 0 0 0 1-1v-3",
  filePlus: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 12v6M9 15h6",
  userPlus: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6",
  menu: "M3 12h18M3 6h18M3 18h18",
  chevronRight: "M9 18l6-6-6-6",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 3v4M21 5h-4M5 17v2M6 18H4",
  box: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8",
  fileDown: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 12v6M9 15l3 3 3-3",
  calculator: "M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h4",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  checkCheck: "M18 6 7 17l-4-4M22 10l-7.5 7.5L13 16",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM12 8v4M12 16h.01",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  x: "M18 6 6 18M6 6l12 12",
  wrench: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.1 2.1-2.3-2.3z",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16v-4M12 8h.01",
};
function Icon({ name, className = "ic" }) {
  const d = P[name] || P.circle;
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d.split("M").filter(Boolean).map((seg, i) => <path key={i} d={"M" + seg} />)}
    </svg>
  );
}

const NAV = [
  { id: "dashboard", label: "Tableau de bord", icon: "dashboard" },
  { id: "chantiers", label: "Projets / chantiers", icon: "hardHat" },
  { id: "equipes", label: "Équipes", icon: "userPlus" },
  { id: "pointage", label: "Pointage", icon: "calendarCheck" },
  { id: "previsionnel", label: "Prévisionnel", icon: "gantt" },
  { id: "materiaux", label: "Matériaux & achats", icon: "package" },
  { id: "depenses", label: "Dépenses et services", icon: "receipt" },
  { id: "releves", label: "Relevés", icon: "receipt" },
  { id: "parametres", label: "Paramètres", icon: "clipboard" },
];
const MOB_PRIMARY = ["dashboard", "chantiers", "pointage"];
const MOB_MORE = ["equipes", "previsionnel", "materiaux", "depenses", "releves", "parametres"];
const TITLES = Object.fromEntries(NAV.map((n) => [n.id, n.label]));

function money(value, currency) {
  // Pas de devise par défaut : sans code, montant brut + mention explicite (comme OwnerTracking).
  if (!currency) return `${Number(value || 0).toLocaleString("fr-CA", { maximumFractionDigits: 2 })} (devise non renseignée)`;
  const code = currency;
  try {
    return new Intl.NumberFormat("fr-CA", { style: "currency", currency: code, maximumFractionDigits: 4 }).format(value || 0);
  } catch {
    return `${code} ${Number(value || 0).toLocaleString("fr-CA", { maximumFractionDigits: 2 })}`;
  }
}
// Regroupe un total par devise projet (chaque projet peut avoir sa propre devise).
function moneyByCurrency(projects, field) {
  const byCurrency = new Map();
  for (const p of projects) {
    const code = p.currencyCode || null;
    byCurrency.set(code, (byCurrency.get(code) || 0) + n(p[field]));
  }
  // Une devise à 0 ne s'affiche pas à côté d'une autre (« 15 964 $ + 0 »).
  const all = [...byCurrency.entries()];
  const entries = all.filter(([, total]) => total !== 0);
  if (!entries.length) return money(0, all[0]?.[0] || undefined);
  return entries.map(([code, total]) => money(total, code)).join(" + ");
}
const n = (v) => Number(v || 0);
const projectDue = (p) => p.dueDate || p.due || "-";

// Regroupe des lignes de document {quantity, unit_price, vat_rate, currency_id} par devise
// effective (currency_id de la ligne, sinon devise par défaut du document).
// Retourne [{code, ht, vat, ttc}] — une seule entrée pour les documents mono-devise.
function sumLinesByCurrency(lines, currencies, defaultCurrencyCode) {
  const byCurrency = new Map();
  for (const l of lines || []) {
    const code = (l.currency_id && resolveCurrencyCode(currencies, l.currency_id)) || defaultCurrencyCode || null;
    const ht = n(l.quantity) * n(l.unit_price);
    const vat = ht * (n(l.vat_rate) / 100);
    const cur = byCurrency.get(code) || { code, ht: 0, vat: 0, ttc: 0 };
    cur.ht += ht; cur.vat += vat; cur.ttc += ht + vat;
    byCurrency.set(code, cur);
  }
  return [...byCurrency.values()];
}
// Formate un tableau [{code, ht|vat|ttc, ...}] pour un champ donné, dans le même style
// de jointure " + " que moneyByCurrency (ex: "500 000 USD + 200 000 CDF").
function moneyByCurrencyList(totals, field) {
  if (!totals || !totals.length) return money(0);
  const nonZero = totals.filter((t) => n(t[field]) !== 0);
  if (!nonZero.length) return money(0, totals[0].code);
  return nonZero.map((t) => money(t[field], t.code)).join(" + ");
}

// Charge la liste des devises actives (pour CurrencyPicker) — même pattern que
// Ouvriers/RecordModal (api.currencies() -> filtre status actif).
function useCurrencies() {
  const [currencies, setCurrencies] = React.useState([]);
  React.useEffect(() => {
    api.currencies().then((r) => {
      const arr = Array.isArray(r) ? r : (r?.data || r?.getAllCurrency || []);
      setCurrencies((arr || []).filter((c) => String(c.status) === "true" || c.status === true));
    }).catch(() => setCurrencies([]));
  }, []);
  return currencies;
}
// Résout le code d'une devise depuis son id, dans une liste de devises.
function resolveCurrencyCode(currencies, id) {
  const c = (currencies || []).find((x) => String(x.currencyId ?? x.id) === String(id));
  return c ? (c.currencyCode || c.currencyName || c.name) : null;
}

function useIsMobile(breakpoint = 960) {
  const get = () => (typeof window !== "undefined" ? window.innerWidth <= breakpoint : false);
  const [m, setM] = React.useState(get);
  React.useEffect(() => {
    const on = () => setM(get());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return m;
}

function AppShell() {
  const token = useAuthToken();
  if (!token) return <LoginScreen />;
  return <><App /><AiAssistant /></>;
}

function useCurrentUser() {
  return React.useMemo(() => {
    const name = (typeof window !== "undefined" && localStorage.getItem("user")) || "Utilisateur";
    const role = (typeof window !== "undefined" && localStorage.getItem("role")) || "—";
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
    return { name, role, initials };
  }, []);
}

function App() {
  const { name: userName, role: userRole, initials: userInitials } = useCurrentUser();
  const [route, setRoute] = React.useState("dashboard");
  const [snapshot, setSnapshot] = React.useState(null);
  const [apiStatus, setApiStatus] = React.useState("loading");
  const [modal, setModal] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [openProjectId, setOpenProjectId] = React.useState(null);
  const isMobile = useIsMobile();

  const loadDashboard = React.useCallback(() => {
    setApiStatus((s) => (s === "api" ? s : "loading"));
    api.dashboard()
      .then((data) => { setSnapshot(data); setApiStatus("api"); })
      .catch(() => setApiStatus("error"));
  }, []);
  React.useEffect(() => { loadDashboard(); }, [loadDashboard]);

  const [restock, setRestock] = React.useState(null);
  const projectRows = snapshot?.projects || [];
  const taskRows = snapshot?.tasks || [];
  const materialRows = snapshot?.materials || [];
  const can = usePermissions(); // bug #11 : re-rend App quand les permissions arrivent
  const canMutate = apiStatus === "api";

  const go = (id) => { setRoute(id); setOpenProjectId(null); setMoreOpen(false); window.scrollTo(0, 0); };

  // Ouvre le chantier concerné par une notification (task/document/project → page dédiée du projet).
  const goToProject = (projectId) => {
    if (projectId != null) setOpenProjectId(projectId);
  };

  const saveRecord = async (kind, form) => {
    setBusy(true); setError("");
    try {
      const payload = payloadFor(kind, form);
      if (kind === "project") form.id ? await api.updateProject(form.id, payload) : await api.createProject(payload);
      else if (kind === "material") form.id ? await api.updateMaterial(form.id, payload) : await api.createMaterial(payload);
      setModal(null); loadDashboard();
    } catch (err) {
      if (kind === "material" && err.status === 409 && err.data?.existingId) {
        // Doublon détecté par le serveur : bascule la fiche en mode « Ajouter au stock ».
        setModal((m) => ({ ...m, serverDup: { id: err.data.existingId, unit: err.data.unit, name: form.name } }));
      } else setError(err.message || String(err));
    }
    finally { setBusy(false); }
  };

  const views = {
    dashboard: <Dashboard projects={projectRows} tasks={taskRows} go={go} onNew={() => setModal({ kind: "project" })} canMutate={canMutate} isMobile={isMobile} onOpen={setOpenProjectId} />,
    chantiers: <Chantiers projects={projectRows} onNew={() => setModal({ kind: "project" })} canMutate={canMutate} onOpen={setOpenProjectId} />,
    pointage: <Pointage projects={projectRows} canMutate={canMutate && can("create-batipro") && can("update-batipro")} />,
    equipes: <Equipes canMutate={canMutate} />,
    previsionnel: <Forecast />,
    materiaux: <Materiaux materials={materialRows} onNew={() => { setError(""); setModal({ kind: "material" }); }} onRestock={setRestock} onOpenProject={setOpenProjectId} canMutate={canMutate} />,
    depenses: <ServiceExpensesPage projects={projectRows} canMutate={canMutate} onOpenProject={setOpenProjectId} />,
    releves: <StatementPage projects={projectRows} />,
    parametres: <Parametres />,
  };

  const openProject = openProjectId != null ? projectRows.find((p) => p.id === openProjectId) : null;

  return (
    <div className="app">
      <aside className="sidebar grad-dark">
        <a className="brand" href={import.meta.env.BASE_URL}>
          <span className="brand-icon grad-amber"><Icon name="hardHat" /></span>
          <span className="brand-title font-display">BâtiPro</span>
        </a>
        <nav className="nav">
          {NAV.map((item) => (
            <button key={item.id} className={`navlink ${route === item.id ? "active" : ""}`} onClick={() => go(item.id)}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.ia && <span className="ia-badge grad-iris">IA</span>}
            </button>
          ))}
        </nav>
        <div className="user-chip">
          <NotificationBell goToProject={goToProject} />
          <span className="user-avatar grad-amber">{userInitials}</span>
          <div>
            <div className="user-name">{userName}</div>
            <div className="user-role">{userRole}</div>
          </div>
          <button className="user-logout" title="Se déconnecter" onClick={clearAuth}><Icon name="logout" /></button>
        </div>
      </aside>

      {/* Mobile topbar */}
      <div className="mob-topbar grad-dark">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="brand-icon grad-amber"><Icon name="hardHat" /></span>
          <span className="mob-title font-display">{TITLES[route]}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <NotificationBell goToProject={goToProject} />
          <span className="user-avatar grad-amber">{userInitials}</span>
        </div>
      </div>

      <main className="main">
        <div className="content">
          {error && <div className="inline-error">{error}</div>}
          {apiStatus === "loading" && <div className="card pad" style={{ marginBottom: 16 }}><span className="muted">Connexion au serveur…</span></div>}
          {apiStatus === "error" && <div className="inline-error">Impossible de contacter le serveur BâtiPro. Vérifiez votre connexion, puis réessayez.</div>}
          {apiStatus === "api" && (openProject
            ? <ProjectDetail project={openProject} onBack={() => setOpenProjectId(null)} canMutate={canMutate} projects={projectRows} tasks={taskRows} materials={materialRows} onEdit={(project) => setModal({ kind: "project", project })} />
            : views[route])}
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="mob-nav">
        {MOB_PRIMARY.map((id) => {
          const item = NAV.find((x) => x.id === id);
          const lbl = { dashboard: "Accueil", chantiers: "Chantiers", pointage: "Pointage" }[id];
          return (
            <button key={id} className={route === id ? "active" : ""} onClick={() => go(id)}>
              <Icon name={id === "dashboard" ? "home" : item.icon} /><span>{lbl}</span>
            </button>
          );
        })}
        <button className={MOB_MORE.includes(route) ? "active" : ""} onClick={() => setMoreOpen(true)}>
          <Icon name="menu" /><span>Plus</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="more-sheet">
          <div className="more-scrim" onClick={() => setMoreOpen(false)} />
          <div className="more-panel">
            <div className="more-handle" />
            <p className="kv-title" style={{ paddingLeft: 8 }}>Tout le reste</p>
            {MOB_MORE.map((id) => {
              const item = NAV.find((x) => x.id === id);
              return (
                <button key={id} className="navlink" onClick={() => go(id)}>
                  <Icon name={item.icon} /><span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {modal && <RecordModal modal={modal} materials={materialRows} busy={busy} error={error} onClose={() => setModal(null)} onSave={saveRecord} onRestock={(m) => { setModal(null); setRestock(m); }} />}
      {restock && <RestockModal material={restock} onClose={() => setRestock(null)} onDone={loadDashboard} />}
    </div>
  );
}

/* ── Dashboard ─────────────────────────────────────────────────────────── */
function Dashboard({ projects, tasks, go, onNew, canMutate, onOpen }) {
  const active = projects.filter((p) => p.status !== "Livre" && p.status !== "Livré");
  const avg = Math.round(projects.reduce((s, p) => s + n(p.progress), 0) / Math.max(1, projects.length));
  const late = tasks.filter((t) => t.status === "Bloque" || t.status === "Bloqué").length;
  const projColor = (i) => ["grad-amber", "", "grad-iris"][i % 3] || "grad-amber";

  return (
    <>
      <div className="topbar">
        <div>
          <p className="eyebrow">Vue d'ensemble · {new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</p>
          <h2 className="title font-display">Vos chantiers</h2>
        <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro")} onClick={onNew}><Icon name="plus" /> Nouveau projet</button>
      </div>

      <div className="g4 kpis" style={{ marginBottom: 16 }}>
        <KPI label="Chantiers actifs" value={active.length} sub={`${projects.length} au total`} icon="hardHat" />
        <KPI label="Avancement moyen" value={`${avg} %`} sub="tous projets" subClass="up" icon="trendingUp" />
        <KPI label="Budget engagé" value={moneyByCurrency(projects, "cost_actual")} sub={`/ ${moneyByCurrency(projects, "reference_budget")} contractés`} icon="wallet" />
        <KPI label="Retards / blocages" value={late} sub={late ? "à traiter" : "aucun"} subClass={late ? "down" : ""} icon="alert" danger={late > 0} />
      </div>
      <div className="page-toolbar">
        </div>
      </div>

      <div className="g3">
        <section className="card pad span2">
          <div className="section-head">
            <h3 className="font-display">Chantiers en cours</h3>
            <button className="link" onClick={() => go("chantiers")}>Tout voir</button>
          </div>
          {active.slice(0, 4).map((p, i) => (
            <div className="proj-row" key={p.id} onClick={() => onOpen?.(p.id)} style={{ cursor: onOpen ? "pointer" : "default" }}>
              <span className={`proj-ic ${projColor(i)}`} style={projColor(i) === "" ? { background: "#0f172a" } : undefined}>
                <Icon name={i % 3 === 2 ? "home" : "building2"} />
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="proj-name" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
                  <span className="chip ink">{p.status}</span>
                </div>
                <div className="progress" style={{ marginTop: 8 }}>
                  <span className={projColor(i) || "grad-amber"} style={{ width: `${n(p.progress)}%`, background: projColor(i) ? undefined : "var(--ink-900)" }} />
                </div>
              </div>
              <div style={{ textAlign: "right" }}><strong className="font-display">{n(p.progress)} %</strong></div>
            </div>
          ))}
        </section>

        <section className="card pad">
          <h3 className="font-display" style={{ fontSize: 15, margin: "0 0 14px", display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="bell" className="ic" /> À traiter
          </h3>
          {(() => {
            const blocked = tasks.filter((t) => t.status === "Bloque" || t.status === "Bloqué");
            if (!blocked.length) return <p className="muted" style={{ fontSize: 12 }}>Aucun blocage en cours.</p>;
            return blocked.slice(0, 5).map((t) => {
              const proj = projects.find((p) => p.id === t.projectId);
              return <Todo key={t.id} icon="alert" tone="rose" title={t.label} sub={proj?.name || "Chantier"} />;
            });
          })()}
        </section>
      </div>
    </>
  );
}

function KPI({ label, value, sub, subClass = "", icon, danger }) {
  return (
    <div className={`card pad ${danger ? "danger" : ""}`}>
      <div className="kpi-head"><span className="kpi-label">{label}</span><Icon name={icon} /></div>
      <div className="kpi-value font-display">{value}</div>
      <div className={`kpi-sub ${subClass}`}>{sub}</div>
    </div>
  );
}
function Todo({ icon, tone, title, sub }) {
  const bg = { amber: "var(--amber-100)", rose: "var(--rose-100)", iris: "var(--iris-50)" }[tone];
  const fg = { amber: "var(--amber-600)", rose: "var(--rose-600)", iris: "var(--iris-600)" }[tone];
  return (
    <div className="todo-row">
      <span className="todo-ic" style={{ background: bg, color: fg }}><Icon name={icon} /></span>
      <div style={{ fontSize: 12 }}>
        <div style={{ fontWeight: 600 }}>{title}</div>
        <div style={{ color: "var(--ink-400)" }}>{sub}</div>
      </div>
    </div>
  );
}

/* ── Chantiers ─────────────────────────────────────────────────────────── */
/* ── Notifications (cloche header) ───────────────────────────────────────
   Panneau déroulant listant les notifications actives ; réutilise le
   pattern chip/tone existant (amber=warning, rose=critical, ink=info). */
const NOTIF_TONE = { critical: "rose", warning: "amber", info: "ink" };
const NOTIF_ICON = { task_overdue: "alert", invoice_pending: "receipt", budget_exceeded: "wallet" };
function notifRelativeTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const diffMin = Math.round((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return "à l'instant";
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `il y a ${diffH} h`;
  const diffD = Math.round(diffH / 24);
  if (diffD < 7) return `il y a ${diffD} j`;
  return d.toLocaleDateString("fr-FR");
}
function NotificationBell({ goToProject }) {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState([]);
  const [loaded, setLoaded] = React.useState(false);
  const rootRef = React.useRef(null);

  const load = React.useCallback(() => {
    api.listNotifications().then((data) => { setItems(Array.isArray(data) ? data : []); setLoaded(true); }).catch(() => {});
  }, []);

  // Rafraîchissement léger : au montage puis toutes les 60s (pas de canal SSE/publish dans cette app).
  React.useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);
  React.useEffect(() => { if (open) load(); }, [open, load]);

  // Ferme le panneau au clic en dehors.
  React.useEffect(() => {
    if (!open) return;
    const onClick = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const unreadCount = items.filter((it) => !it.isRead).length;

  const handleClick = async (it) => {
    if (!it.isRead) {
      setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, isRead: true } : x)));
      api.markNotificationRead(it.id).catch(() => {});
    }
    setOpen(false);
    if (it.projectId != null) goToProject(it.projectId);
  };

  const markAllRead = () => {
    setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
    api.markAllNotificationsRead().catch(() => {});
  };

  const dismiss = (e, id) => {
    e.stopPropagation();
    setItems((prev) => prev.filter((x) => x.id !== id));
    api.dismissNotification(id).catch(() => {});
  };

  return (
    <div className="notif-bell" ref={rootRef}>
      <button type="button" className="notif-bell-btn" title="Notifications" onClick={() => setOpen((v) => !v)}>
        <Icon name="bell" />
        {unreadCount > 0 && <span className="notif-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && (
        <div className="notif-panel card">
          <div className="notif-panel-head">
            <span className="kv-title">Notifications</span>
            <button type="button" className="link" onClick={markAllRead} disabled={!unreadCount}>Tout marquer comme lu</button>
          </div>
          <div className="notif-list">
            {!loaded && <p className="muted" style={{ fontSize: 12, padding: "8px 4px" }}>Chargement…</p>}
            {loaded && !items.length && <p className="muted" style={{ fontSize: 12, padding: "8px 4px" }}>Aucune notification.</p>}
            {items.map((it) => (
              <div key={it.id} className={`notif-row ${it.isRead ? "" : "unread"}`} onClick={() => handleClick(it)}>
                <span className={`todo-ic notif-ic-${NOTIF_TONE[it.severity] || "ink"}`}><Icon name={NOTIF_ICON[it.type] || "bell"} /></span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span className={`chip ${NOTIF_TONE[it.severity] || "ink"}`}>{it.severity}</span>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>{it.title}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink-500)", marginTop: 2 }}>{it.message}</div>
                  <div style={{ fontSize: 11, color: "var(--ink-400)", marginTop: 2 }}>{notifRelativeTime(it.createdAt)}</div>
                </div>
                <button type="button" className="notif-dismiss" title="Ignorer" onClick={(e) => dismiss(e, it.id)}><Icon name="x" /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Chantiers({ projects, onNew, canMutate, onOpen }) {
  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Projets</p><h2 className="title font-display">Projets / chantiers</h2></div>
        <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro")} onClick={onNew}><Icon name="plus" /> Nouveau projet</button>
      </div>

      <div className="g3" style={{ marginBottom: 18 }}>
        {projects.map((p) => (
          <div className="card pad" key={p.id} onClick={() => onOpen?.(p.id)} style={{ cursor: "pointer" }}>
            <div className="proj-card-head">
              <span style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</span>
              {Number(p.ownerSmsEnabled) === 1 && <span className="chip emerald" title="SMS automatiques au propriétaire actifs"><Icon name="bell" /> SMS propriétaire</span>}</div>
            <div style={{ fontSize: 12, color: "var(--ink-500)", marginBottom: 10 }}>{p.client} · {p.location}</div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 12, color: "var(--ink-500)", marginBottom: 4 }}>
              <span>Avancement chantier</span>
              <b style={{ fontSize: 13, color: "var(--ink-900)" }}>{n(p.progress)} %</b>
            </div>
            <div className="progress" style={{ marginBottom: 10 }}><span className="grad-amber" style={{ width: `${n(p.progress)}%` }} /></div>

            {(() => {
              const budget = n(p.reference_budget ?? p.budget);
              const spent = n(p.cost_actual ?? p.spent);
              const budgetPct = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
              return (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 12, color: "var(--ink-500)", marginBottom: 4 }}>
                    <span>Budget consommé</span>
                    <b style={{ fontSize: 13, color: "var(--ink-900)" }}>{budgetPct} %</b>
                  </div>
                  <div className="progress"><span style={{ width: `${budgetPct}%`, background: "var(--ink-900)" }} /></div>
                </>
              );
            })()}

            <div className="proj-meta" style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--ink-100)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>{money(p.cost_actual ?? p.spent, p.currencyCode)} / {money(p.reference_budget ?? p.budget, p.currencyCode)}</span>
              <span
                className={`chip ${p.risk === "Eleve" || p.risk === "Élevé" ? "rose" : p.risk === "Moyen" ? "amber" : "emerald"}`}
                title="Risque budget calcule automatiquement (EVM par phase) : cout engage vs avancement. Ne couvre pas le retard de planning. Voir l'onglet Aperçu du chantier pour le detail par phase."
              >
                {p.risk}
              </span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
function BudgetBar({ label, txt, pct }) {
  return (
    <div style={{ marginBottom: 12, fontSize: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span>{label}</span><span style={{ color: "var(--ink-500)" }}>{txt}</span></div>
      <div className="progress"><span className="grad-amber" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/* ── ProjectDetail : page dédiée d'un chantier avec tous ses onglets ────── */
const PROJECT_TABS = [
  { id: "apercu", label: "Aperçu", icon: "pieChart" },
  { id: "devis", label: "Devis", icon: "receipt" },
  { id: "bonscommande", label: "Bons de commande", icon: "receipt" },
  { id: "materiaux", label: "Matériaux", icon: "hardHat" },
  { id: "situations", label: "Avenants & sous-traitants", icon: "receipt", hint: "Le marché : montant initial, avenants (+/-) et soumissions des sous-traitants." },
  { id: "situationstravaux", label: "Situations de travaux", icon: "receipt", hint: "Décomptes d'avancement : combien vous pouvez facturer selon l'avancement des phases." },
  { id: "factures", label: "Factures", icon: "receipt", hint: "Réclamer l'argent au client à partir d'une situation validée (génère l'écriture comptable)." },
  { id: "photos", label: "Photos & rapport", icon: "camera" },
  { id: "planning", label: "Planning", icon: "gantt" },
  { id: "plan3d", label: "Plan 3D", icon: "rotate3d" },
  { id: "soustraitants", label: "Sous-traitants", icon: "users" },
  { id: "fonds", label: "Fonds", icon: "wallet" },
  { id: "releve", label: "Relevé", icon: "receipt", hint: "Relevé de compte du chantier : entrées, sorties et solde." },
];
function ProjectDetail({ project, onBack, canMutate, projects, tasks, materials, onEdit }) {
  const [tab, setTab] = React.useState("apercu");
  const p = project;
  const [budget, setBudget] = React.useState(null);
  const [shareOpen, setShareOpen] = React.useState(false);
  React.useEffect(() => {
    if (tab !== "apercu" || !p.id) return;
    api.budgetSummary(p.id).then(setBudget).catch(() => setBudget(null));
  }, [tab, p.id]);
  const budgetCur = budget?.currency_code || p.currencyCode;
  // Aperçu simplifié : phase en cours, paiements d'honoraires et prochaine livraison
  // (phases + BC + dépenses du chantier ; lecture seule, échecs silencieux).
  const [ovExtra, setOvExtra] = React.useState({ loading: true, phases: [], docs: [], lines: {} });
  React.useEffect(() => {
    if (tab !== "apercu" || !p.id) return undefined;
    let cancelled = false;
    Promise.all([
      api.phases(p.id).catch(() => []),
      api.documents(p.id, "purchase_order").catch(() => []),
      api.documents(p.id, "expense").catch(() => []),
    ]).then(async ([phases, pos, exps]) => {
      const nextDocs = (pos || [])
        .filter((d) => !["draft", "cancelled", "received"].includes(d.status) && n(d.paidAmount) > 0)
        .sort((a, b) => String(a.expectedDeliveryDate || "9999").localeCompare(String(b.expectedDeliveryDate || "9999")))
        .slice(0, 3);
      const pairs = await Promise.all(nextDocs.map((d) => api.getDocument(d.id).then((full) => [d.id, full.lines || []]).catch(() => [d.id, []])));
      if (!cancelled) setOvExtra({ loading: false, phases: phases || [], docs: [...(pos || []), ...(exps || [])], nextDocs, lines: Object.fromEntries(pairs) });
    });
    return () => { cancelled = true; };
  }, [tab, p.id]);
  const overviewProps = React.useMemo(() => {
    const codeOfId = (id) => (id == null || id === budget?.currency_id ? budgetCur : ((budget?.converted_amounts || []).find((c) => c.currency_id === id)?.currency_code || budgetCur));
    const curPhase = (ovExtra.phases || []).find((ph) => ph.status === "En_cours") || (ovExtra.phases || []).find((ph) => ph.status !== "Termine") || null;
    const rows = Array.isArray(budget?.spent_by_nature) ? budget.spent_by_nature : [];
    return {
      loading: ovExtra.loading,
      name: p.name,
      progress: p.progress,
      phaseLabel: curPhase?.label || null,
      currency: budgetCur,
      funds: budget && budget.funds_received != null ? { received: budget.funds_received, available: budget.funds_available, account: budget.funds_account || null } : null,
      nature: { rows, total: rows.reduce((s, r) => s + Number(r.amount || 0), 0) },
      fees: (budget?.fees || []).map((f) => ({
        ...f,
        currency_code: codeOfId(f.currency_id),
        payments: (ovExtra.docs || [])
          .filter((d) => d.subcontractorId === f.subcontractor_id && n(d.paidAmount) > 0 && d.status !== "cancelled" && (d.currencyId ?? budget?.currency_id) === (f.currency_id ?? budget?.currency_id))
          .map((d) => ({ date: d.issueDate || d.createdAt, label: d.number || null, amount: n(d.paidAmount) }))
          .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))),
      })),
      deliveries: (ovExtra.nextDocs || []).map((d) => ({
        number: d.number || null,
        expected_date: d.expectedDeliveryDate || null,
        paid: n(d.paidAmount),
        total: n(d.totalTtc),
        currency_code: d.currencyCode || budgetCur,
        lines: (ovExtra.lines[d.id] || []).filter((l) => l.materialId && n(l.quantity) - n(l.receivedQuantity) > 0)
          .map((l) => ({ designation: l.designation, remaining: n(l.quantity) - n(l.receivedQuantity) })),
      })).filter((d) => d.lines.length > 0),
    };
  }, [budget, budgetCur, ovExtra, p.name, p.progress]);

  return (
    <>
      <div className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button type="button" className="btn btn-ghost btn-touch" onClick={onBack}><Icon name="chevronRight" className="ic" style={{ transform: "rotate(180deg)" }} /> Retour</button>
          <div>
            <p className="eyebrow">Chantier</p>
            <h2 className="title font-display">{p.name}</h2>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {p.ownerName && <span style={{ fontSize: 12, color: "var(--ink-500)" }} title="Propriétaire du chantier">Propriétaire : {p.ownerName}</span>}
          {Number(p.ownerSmsEnabled) === 1 && <span className="chip emerald" title="Les SMS automatiques au propriétaire sont actifs"><Icon name="bell" /> SMS propriétaire</span>}
          {Number(p.domusVisible) === 1 && <span className="chip ink" title="Visible dans Domus comme bien en construction">Dans Domus</span>}
          <span className="chip amber">{n(p.progress)} % avancé</span>
          {canMutate && can("update-batipro") && <button type="button" className="btn btn-ghost btn-touch" aria-label="Partager le chantier (propriétaire ou ingénieur)" onClick={() => setShareOpen(true)}>Partager le chantier</button>}
          {canMutate && can("update-batipro") && onEdit && <button type="button" className="btn btn-ghost btn-touch" aria-label="Modifier le chantier" onClick={() => onEdit(p)}>Modifier</button>}
        </div>
      </div>
      {shareOpen && <ShareTrackingModal project={p} onClose={() => setShareOpen(false)} />}

      <div className="selected-banner grad-amber">
        <div>
          <div style={{ fontSize: 12, opacity: .85, display: "flex", alignItems: "center", gap: 6 }}><Icon name="hardHat" /> {p.client} · {p.location} · {p.manager}</div>
          <div className="font-display" style={{ fontSize: 24, fontWeight: 700 }}>{p.name}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 11, opacity: .85 }}>Avancement</div>
          <div className="font-display" style={{ fontSize: 36, fontWeight: 700 }}>{n(p.progress)} %</div>
        </div>
      </div>

      <div className="proj-tabs">
        {PROJECT_TABS.map((t) => (
          <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined} className={`proj-tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)} title={t.hint || undefined}>
            <Icon name={t.icon} />
            <span>{t.label}</span>
            {t.hint && <span className="tab-info" title={t.hint} aria-hidden="true"><Icon name="info" /></span>}
          </button>
        ))}
      </div>

      <div className="proj-tab-body">
        {tab === "apercu" && (
          <>
          <SimpleOverview {...overviewProps} wide onOpenStatement={() => setTab("releve")} />
          <details style={{ marginTop: 16 }}>
            <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", fontSize: 13, color: "var(--ink-500)" }}>Détail du budget, de la facturation et du risque</summary>
          <div className="g3">
            <div className="card pad">
              <p className="kv-title">
                <Icon name="pieChart" /> Budget
              </p>
              <BudgetFxLines budget={budget} budgetCur={budgetCur} />
              <div onClick={() => setTab("bonscommande")} style={{ cursor: "pointer" }}>
                <BudgetBar
                  label="Coût"
                  txt={`${money(budget?.cost_committed, budgetCur)} / ${money(budget?.budget, budgetCur)}`}
                  pct={n(budget?.budget) ? Math.min(100, Math.round((n(budget?.cost_committed) / n(budget?.budget)) * 100)) : 0}
                />
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11, color: "var(--ink-500)", marginTop: -6, marginBottom: 12 }}>
                  <span>Décaissé : {money(budget?.cost_actual, budgetCur)}</span>
                  <span>Devis accepté : {money(budget?.quote_accepted, budgetCur)}</span>
                  <DocFxNote converted={budget?.quote_converted_amounts} unconverted={budget?.quote_unconverted_amounts} budgetCur={budgetCur} onFix={() => setTab("devis")} />
                </div>
              </div>
              <div onClick={() => setTab("fonds")} style={{ cursor: "pointer" }}>
                {budget && (budget.funds_received != null || budget.funds_available != null) && (
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", fontSize: 11, color: "var(--ink-500)", marginBottom: 12 }}>
                    {budget.funds_received != null && <span>Fonds reçus : {money(budget.funds_received, budgetCur)}</span>}
                    {budget.funds_available != null && <span>Disponible : {money(budget.funds_available, budgetCur)}{n(budget.funds_available) < 0 ? " (préfinancé)" : ""}</span>}
                    {n(budget.funds_shortfall) > 0 && <span className="chip amber" title="Montant engagé non couvert par les fonds reçus">Manque {money(budget.funds_shortfall, budgetCur)}</span>}
                  </div>
                )}
              </div>
              <div onClick={() => setTab("factures")} style={{ cursor: "pointer" }}>
                <BudgetBar
                  label="Facturation"
                  txt={`${money(budget?.billed_issued, budgetCur)} / ${money(budget?.contract_with_change_orders, budgetCur)}`}
                  pct={n(budget?.contract_with_change_orders) ? Math.min(100, Math.round((n(budget?.billed_issued) / n(budget?.contract_with_change_orders)) * 100)) : 0}
                />
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11, color: "var(--ink-500)", marginTop: -6 }}>
                  <span>Encaissé : {money(budget?.billed_cashed, budgetCur)}</span>
                  <DocFxNote converted={budget?.invoice_converted_amounts} unconverted={budget?.invoice_unconverted_amounts} budgetCur={budgetCur} onFix={() => setTab("factures")} />
                </div>
              </div>
              <SpentByNature budget={budget} budgetCur={budgetCur} defaultOpen />
            </div>
            {(() => {
              const phasesEvm = budget?.phases_evm || [];
              const worst = phasesEvm.reduce((acc, ph) => {
                const rank = { Faible: 0, Moyen: 1, Eleve: 2 };
                return !acc || rank[ph.risk] > rank[acc.risk] ? ph : acc;
              }, null);
              const lowCoverage = budget && n(budget.coverage_pct) < 60 && phasesEvm.length > 0;
              const tone = p.risk === "Eleve" || p.risk === "Élevé" ? "rose" : (p.risk === "Moyen" ? "amber" : "emerald");
              return (
                <div className="card pad">
                  <p className="kv-title"><Icon name="alert" /> Risque budget (calcul automatique)</p>
                  <div
                    className={`chip ${tone}`}
                    style={{ marginBottom: 8 }}
                    title="Calcule automatiquement par phase (EVM : cout engage en BC vs avancement saisi). Ne couvre pas le retard de planning. Plus editable a la main."
                  >
                    {p.risk}
                  </div>
                  {worst ? (
                    <div style={{ fontSize: 12, color: "var(--ink-500)" }}>
                      Phase la plus a risque : <strong>{worst.label}</strong> — avancement {n(worst.progress)}%,
                      {" "}engagé {money(worst.spent_amount, worst.currency_code || budgetCur)} / prévu {money(worst.planned_budget, worst.currency_code || budgetCur)}
                      {worst.cpi != null && <> (CPI {worst.cpi})</>}
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: "var(--ink-500)" }}>Aucun signal de derive détecté sur les phases actives.</div>
                  )}
                  {lowCoverage && (
                    <div style={{ fontSize: 11, color: "var(--ink-400)", marginTop: 6, display: "flex", alignItems: "center", gap: 4 }}>
                      <Icon name="alert" /> Estimation partielle : {n(budget.coverage_pct)}% des achats seulement sont rattachés à une phase.
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          </details>
          </>
        )}
        {tab === "devis" && <Devis projects={projects} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "bonscommande" && <BonsCommande projects={projects} canMutate={canMutate} fixedProjectId={p.id} materials={materials} />}
        {tab === "materiaux" && <Materiaux canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "situations" && <Situations projects={projects} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "situationstravaux" && <SituationsTravaux projects={projects} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "factures" && <Factures projects={projects} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "photos" && <SitePhotos projects={projects} tasks={tasks} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "planning" && <Planning projects={projects} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "plan3d" && <Plan3D projects={projects} materials={materials} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "soustraitants" && <SousTraitants projects={projects} canMutate={canMutate} fixedProjectId={p.id} />}
        {tab === "fonds" && <ProjectFunds project={p} canMutate={canMutate} money={money} Icon={Icon} useCurrencies={useCurrencies} />}
        {tab === "releve" && <ProjectStatement projectId={p.id} />}
      </div>
    </>
  );
}

/* ── Prévisionnel (échéancier chantiers : à facturer − coût restant) ────── */
const BPF_HORIZONS = [
  { v: 1, label: "1 mois" }, { v: 3, label: "3 mois" }, { v: 6, label: "6 mois" },
  { v: 12, label: "1 an" }, { v: 24, label: "2 ans" }, { v: 36, label: "3 ans" },
];
const BPF_MODES = [
  { v: "prudent", label: "Prudent", hint: "engagé seul", enabled: true },
  { v: "realiste", label: "Réaliste", hint: "+ tendance", enabled: true },
  { v: "optimiste", label: "Optimiste", hint: "+ IA (à venir)", enabled: false },
];
const bpfNf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const bpfSigned = (v) => (v > 0 ? "+" : "") + bpfNf.format(Number(v || 0));
function bpfMonth(key) {
  const [y, m] = key.split("-");
  const names = ["janv", "févr", "mars", "avr", "mai", "juin", "juil", "août", "sept", "oct", "nov", "déc"];
  return `${names[Number(m) - 1]} ${y}`;
}
function bpfSeries(months) {
  const byCur = new Map();
  for (const m of months) {
    for (const c of m.currencies) {
      const key = String(c.currencyId ?? "null");
      const code = c.currencyCode || c.currencySymbol || "—";
      const entry = byCur.get(key) || { code, points: [] };
      const last = entry.points.length ? entry.points[entry.points.length - 1] : null;
      const prev = last ? last.cumul : 0, prevLow = last ? last.low : 0, prevHigh = last ? last.high : 0;
      const opening = Number(c.opening || 0), net = Number(c.net || 0);
      const cumul = prev + opening + net;
      const low = prevLow + opening + Number(c.netLow ?? net);
      const high = prevHigh + opening + Number(c.netHigh ?? net);
      entry.points.push({ month: m.month, net, opening, cumul, low, high });
      byCur.set(key, entry);
    }
  }
  return [...byCur.values()];
}
function BpfChart({ serie }) {
  const W = 560, H = 170, pad = 30, color = "#d97706";
  const pts = serie.points;
  if (pts.length < 2) return <p className="muted" style={{ fontSize: 13, padding: "12px 0" }}>Pas assez de points pour tracer une courbe.</p>;
  const ys = pts.flatMap((p) => [p.cumul, p.low ?? p.cumul, p.high ?? p.cumul]);
  const min = Math.min(0, ...ys), max = Math.max(0, ...ys), span = max - min || 1;
  const x = (i) => pad + (i * (W - 2 * pad)) / (pts.length - 1);
  const y = (v) => H - pad - ((v - min) * (H - 2 * pad)) / span;
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.cumul).toFixed(1)}`).join(" ");
  const areaFill = `${line} L${x(pts.length - 1).toFixed(1)},${y(min).toFixed(1)} L${x(0).toFixed(1)},${y(min).toFixed(1)} Z`;
  const hasBand = pts.some((p) => (p.high ?? p.cumul) !== (p.low ?? p.cumul));
  const bandUp = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.high ?? p.cumul).toFixed(1)}`).join(" ");
  const bandDown = pts.map((p, i) => `L${x(pts.length - 1 - i).toFixed(1)},${y(pts[pts.length - 1 - i].low ?? pts[pts.length - 1 - i].cumul).toFixed(1)}`).join(" ");
  const zeroY = y(0), gid = `bpf-${serie.code}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", overflow: "visible" }} role="img" aria-label={`Courbe ${serie.code}`}>
      <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={color} stopOpacity="0.2" /><stop offset="100%" stopColor={color} stopOpacity="0" />
      </linearGradient></defs>
      <line x1={pad} y1={zeroY} x2={W - pad} y2={zeroY} stroke="var(--ink-200)" strokeDasharray="3 3" />
      <path d={areaFill} fill={`url(#${gid})`} stroke="none" />
      {hasBand && <path d={`${bandUp} ${bandDown} Z`} fill={color} opacity="0.1" stroke="none" />}
      <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p, i) => (
        <circle key={p.month} cx={x(i)} cy={y(p.cumul)} r="3.5" fill="#fff" stroke={color} strokeWidth="2">
          <title>{`${bpfMonth(p.month)} : ${bpfSigned(p.cumul)} ${serie.code}`}</title>
        </circle>
      ))}
      {pts.map((p, i) => (i === 0 || i === pts.length - 1) && (
        <text key={`x-${p.month}`} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : "end"} fontSize="10" fill="var(--ink-400)">{bpfMonth(p.month)}</text>
      ))}
    </svg>
  );
}
function BpfSeg({ active, disabled, onClick, title, children }) {
  return (
    <button onClick={onClick} disabled={disabled} title={title}
      style={{
        height: 32, padding: "0 14px", borderRadius: 999, fontSize: 13, fontWeight: 600,
        cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1,
        border: active ? 0 : "1px solid var(--ink-200)",
        background: active ? "var(--amber-500)" : "#fff",
        color: active ? "#fff" : "var(--ink-500)",
      }}>{children}</button>
  );
}
function Forecast() {
  const [horizon, setHorizon] = React.useState(3);
  const [mode, setMode] = React.useState("prudent");
  const [data, setData] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let alive = true;
    setLoading(true); setError("");
    api.forecastCashFlow({ horizon, mode, scope: "batipro" })
      .then((res) => { if (alive) setData(res); })
      .catch((e) => { if (alive) setError(String(e.message || e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [horizon, mode]);

  const series = React.useMemo(() => (data ? bpfSeries(data.months) : []), [data]);
  const summary = series.map((s) => { const last = s.points[s.points.length - 1]; return { code: s.code, cumul: last ? last.cumul : 0 }; });
  const horizonLabel = BPF_HORIZONS.find((h) => h.v === horizon)?.label;
  const upper = { fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6, color: "var(--ink-400)" };

  return (
    <div style={{ maxWidth: 880 }}>
      <div style={{ marginBottom: 14 }}>
        <p className="eyebrow">Pilotage</p>
        <h2 className="title font-display">Prévisionnel — Chantiers</h2>
        <p className="muted" style={{ fontSize: 13, margin: "2px 0 0" }}>Échéancier de trésorerie des chantiers (à facturer − coût restant), étalé jusqu'à l'échéance, par devise.</p>
      </div>

      <div className="card" style={{ padding: 18, marginBottom: 14, display: "flex", flexWrap: "wrap", gap: 18, alignItems: "flex-start" }}>
        <div>
          <div style={upper}>Horizon</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {BPF_HORIZONS.map((h) => <BpfSeg key={h.v} active={horizon === h.v} onClick={() => setHorizon(h.v)}>{h.label}</BpfSeg>)}
          </div>
        </div>
        <div>
          <div style={upper}>Hypothèse</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {BPF_MODES.map((m) => (
              <BpfSeg key={m.v} active={mode === m.v} disabled={!m.enabled} title={m.enabled ? m.hint : `${m.hint} — à venir`} onClick={() => m.enabled && setMode(m.v)}>
                {m.label} <span style={{ fontWeight: 400, opacity: 0.75 }}>· {m.hint}</span>
              </BpfSeg>
            ))}
          </div>
        </div>
      </div>

      {loading && <div className="card" style={{ padding: 18 }}><span className="muted">Calcul de la projection…</span></div>}
      {error && <div className="card" style={{ padding: 18, color: "var(--rose-600)" }}>Erreur : {error}</div>}

      {!loading && !error && data && (summary.length === 0 ? (
        <div className="card" style={{ padding: 18 }}><span className="muted">Aucun chantier à projeter. Renseignez budget, montant contrat et échéance sur vos chantiers.</span></div>
      ) : (
        <>
          <div className="card" style={{ padding: 18, marginBottom: 14 }}>
            <div style={{ fontSize: 15, lineHeight: 1.5 }}>
              À ce rythme, le solde de trésorerie chantiers projeté à <strong>{horizonLabel}</strong> serait de{" "}
              {summary.map((s, i) => (
                <strong key={s.code} style={{ color: s.cumul >= 0 ? "var(--emerald-600)" : "var(--rose-600)" }}>{i > 0 ? " et " : ""}{bpfSigned(s.cumul)} {s.code}</strong>
              ))}.
            </div>
            <div className="kpis" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginTop: 14 }}>
              {summary.map((s) => (
                <div key={s.code} className="card" style={{ padding: 16, background: "var(--amber-50)" }}>
                  <div className="kpi-label">Solde chantiers · {s.code}</div>
                  <div className="kpi-value" style={{ color: s.cumul >= 0 ? "var(--emerald-600)" : "var(--rose-600)" }}>{bpfSigned(s.cumul)} {s.code}</div>
                  <div className="kpi-sub">sur {horizonLabel}</div>
                </div>
              ))}
            </div>
          </div>
          {series.map((s) => (
            <div className="card" style={{ padding: 18, marginBottom: 14 }} key={s.code}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
                <strong className="font-display" style={{ fontSize: 15 }}>Trésorerie chantiers · {s.code}</strong>
                <span className="chip">{mode === "prudent" ? "certain · engagé" : "engagé + tendance"}</span>
              </div>
              <BpfChart serie={s} />
            </div>
          ))}
          {data.months.length > 0 && (
            <details className="card" style={{ padding: 18 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 15 }} className="font-display">Détail mensuel</summary>
              <div style={{ marginTop: 8 }}>
                {data.months.map((m) => (
                  <div key={m.month} style={{ borderTop: "1px solid var(--ink-100)", padding: "10px 0" }}>
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{bpfMonth(m.month)}</div>
                    {m.currencies.map((c) => {
                      const code = c.currencyCode || c.currencySymbol || "—";
                      return (
                        <div key={code} style={{ marginLeft: 8, marginBottom: 6 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                            <span className="muted">Variation nette {code}</span>
                            <strong style={{ color: c.net >= 0 ? "var(--emerald-600)" : "var(--rose-600)" }}>{bpfSigned(c.net)} {code}</strong>
                          </div>
                          {c.lines.map((l, idx) => (
                            <div key={idx} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: "var(--ink-500)", marginLeft: 8, padding: "1px 0" }}>
                              <span>{l.amount >= 0 ? "+ " : "− "}{l.source} <em style={{ opacity: 0.7 }}>· {l.basis}</em></span>
                              <span className="chip">{l.confidence === "certain" ? "certain" : "estimé"}</span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      ))}
    </div>
  );
}

/* ── Paramètres ────────────────────────────────────────────────────────── */
function Parametres() {
  const base = import.meta.env.VITE_APP_BASE_VERSION || "—";
  const build = import.meta.env.VITE_APP_BUILD_VERSION || base;
  const commit = import.meta.env.VITE_APP_COMMIT || "—";
  const env = /dev\.|localhost|127\.0\.0\.1/.test(window.location.hostname) ? "dev" : "prod";
  const buildDate = import.meta.env.VITE_APP_BUILD_DATE;
  const lastUpdate = buildDate
    ? new Date(buildDate).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })
    : "—";
  const [currencies, setCurrencies] = React.useState([]);
  React.useEffect(() => {
    api.currencies()
      .then((res) => setCurrencies(res?.getAllCurrency || (Array.isArray(res) ? res : [])))
      .catch(() => setCurrencies([]));
  }, []);
  const Row = ({ k, v }) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--border, #e5e7eb)" }}>
      <span style={{ color: "#6b7280", fontSize: 13 }}>{k}</span>
      <span style={{ fontFamily: "ui-monospace,Menlo,monospace", fontSize: 13 }}>{v}</span>
    </div>
  );
  return (
    <section>
      <h1 className="page-title font-display" style={{ marginBottom: 16 }}>Paramètres</h1>
      <div className="card" style={{ maxWidth: 560, padding: 18, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Devises actives</div>
        {!currencies.length ? (
          <span className="muted" style={{ fontSize: 13 }}>Aucune devise chargée.</span>
        ) : (
          currencies.map((c) => (
            <Row
              key={c.currencyId ?? c.id}
              k={`${c.currencyCode || "—"} ${c.currencySymbol ? `(${c.currencySymbol})` : ""}`.trim()}
              v={c.exchangeRate ? `Taux : ${c.exchangeRate}` : "—"}
            />
          ))
        )}
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Gestion des taux dans Comptabilité → Change.</p>
      </div>
      <div className="card" style={{ maxWidth: 560, padding: 18 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>À propos</div>
        <Row k="Version" v={`v${base}`} />
        <Row k="Build" v={build} />
        <Row k="Commit" v={commit} />
        <Row k="Dernière mise à jour" v={lastUpdate} />
        <Row k="Environnement" v={env} />
      </div>
    </section>
  );
}

function Planning({ projects, canMutate, fixedProjectId }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [phases, setPhases] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [detail, setDetail] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [budget, setBudget] = React.useState(null);

  React.useEffect(() => {
    if (!projectId) { setBudget(null); return; }
    api.budgetSummary(projectId).then(setBudget).catch(() => setBudget(null));
  }, [projectId]);

  const load = React.useCallback(() => {
    if (!projectId) { setPhases([]); setLoading(false); return; }
    setLoading(true);
    api.phases(projectId).then((rows) => setPhases(rows || [])).catch(() => setPhases([])).finally(() => setLoading(false));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const selected = projects.find((p) => p.id === projectId);
  const range = React.useMemo(() => {
    const dates = phases.flatMap((p) => [p.startDate, p.endDate]).filter(Boolean).map((d) => new Date(d));
    if (!dates.length) return null;
    const min = new Date(Math.min(...dates)), max = new Date(Math.max(...dates));
    return { min, max, span: Math.max(1, max - min) };
  }, [phases]);

  const statusTone = (s) => (s === "Termine" || s === "Terminé" ? "emerald" : s === "En_cours" || s === "En cours" ? "amber" : "ink");
  const pctFor = (d) => range ? ((new Date(d) - range.min) / range.span) * 100 : 0;

  const save = async (form) => {
    setBusy(true); setError("");
    try {
      const payload = {
        project_id: projectId, label: form.label, position: Number(form.position || 0),
        status: form.status || "A_venir", progress: Number(form.progress || 0),
        start_date: form.start_date || null, end_date: form.end_date || null,
        planned_budget: form.planned_budget === "" || form.planned_budget == null ? undefined : Number(form.planned_budget),
        planned_duration_days: form.planned_duration_days === "" || form.planned_duration_days == null ? undefined : Number(form.planned_duration_days),
        cap_mode: form.cap_mode || "planning",
        currency_id: form.currency_id === "" || form.currency_id == null ? undefined : Number(form.currency_id),
      };
      form.id ? await api.updatePhase(form.id, payload) : await api.createPhase(payload);
      setModal(null); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="topbar">
        <div>
          <p className="eyebrow">Planning</p>
          <h2 className="title font-display">Planning{selected ? ` — ${selected.name}` : ""}</h2>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!fixedProjectId && (
            <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro") || !projectId} onClick={() => setModal({})}><Icon name="plus" /> Phase</button>
        </div>
      </div>

      {loading ? (
        <div className="card pad"><span className="muted">Chargement…</span></div>
      ) : !phases.length ? (
        <div className="card pad"><span className="muted">Aucune phase définie pour ce chantier.</span></div>
      ) : (
        <div className="phase-list">
          {(() => {
            // Totaux par devise (pas de conversion : une phase garde sa devise).
            const byCur = {};
            for (const r of phases) {
              const cur = r.currencyCode || selected?.currencyCode || "";
              byCur[cur] = byCur[cur] || { planned: 0, spent: 0 };
              byCur[cur].planned += n(r.plannedBudget);
              byCur[cur].spent += n(r.spentAmount);
            }
            return (
              <div className="phase-card" style={{ background: "var(--ink-50, #f8fafc)" }}>
                <div className="phase-card-top"><span className="phase-name">Total des phases</span></div>
                {Object.entries(byCur).map(([cur, t]) => (
                  <div className="phase-card-bottom" key={cur} style={{ marginTop: 4 }}>
                    <span>Utilisé {money(t.spent, cur)} / Prévu {money(t.planned, cur)} — Reste {money(t.planned - t.spent, cur)}</span>
                    {t.planned > 0 && <strong>{Math.round((t.spent / t.planned) * 100)} % du budget</strong>}
                  </div>
                ))}
              </div>
            );
          })()}
          {phases.map((r) => {
            const tone = statusTone(r.status);
            const barColor = tone === "emerald" ? "var(--emerald-500)" : tone === "amber" ? "var(--amber-500)" : "var(--ink-300)";
            const hasRange = range && r.startDate && r.endDate;
            return (
              <div className="phase-card" key={r.id} onClick={() => setDetail(r)} style={{ cursor: "pointer" }}>
                <div className="phase-card-top">
                  <span className="phase-name">{r.label}</span>
                  <span className={`chip ${tone}`}>{r.status?.replace(/_/g, " ")}</span>
                </div>
                <div className="progress" style={{ marginTop: 8 }}>
                  <span style={{ width: `${Math.max(0, Math.min(100, n(r.progress)))}%`, background: barColor }} />
                </div>
                <div className="phase-card-bottom">
                  <span>{hasRange ? `${r.startDate} → ${r.endDate}` : "Dates non définies"}</span>
                  <strong>{n(r.progress)} %</strong>
                </div>
                {(() => {
                  const cur = r.currencyCode || selected?.currencyCode;
                  const planned = n(r.plannedBudget), spent = n(r.spentAmount);
                  const usedPct = planned > 0 ? Math.round((spent / planned) * 100) : null;
                  return (
                    <div className="phase-card-bottom" style={{ marginTop: 4 }}>
                      <span>Utilisé {money(spent, cur)} / Prévu {r.plannedBudget != null ? money(planned, cur) : "—"}</span>
                      {usedPct != null && <strong style={{ color: usedPct > 100 ? "var(--rose-600, #e11d48)" : undefined }}>{usedPct} % du budget</strong>}
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      {detail && !modal && (
        <PhaseDetailModal
          phase={detail} canMutate={canMutate}
          onClose={() => setDetail(null)}
          onEdit={() => { setError(""); setModal(detail); setDetail(null); }}
        />
      )}

      {modal && (
        <PhaseModal
          modal={modal} busy={busy} error={error}
          currencyId={selected?.currencyId} currencyCode={selected?.currencyCode}
          remainingBudget={budget?.budget != null ? Number(budget.budget) - Number(budget.cost_committed || 0) : null}
          onClose={() => setModal(null)} onSave={save}
        />
      )}
    </>
  );
}

const PHASE_ALERT_LABELS = {
  artisan_over_planned: "Le devis de l'artisan dépasse le prévu",
  committed_over_planned: "Le montant engagé dépasse le prévu",
  paid_over_planned: "Le montant payé dépasse le prévu",
};
// Meme alerte quand rien n'est prevu (aucun devis accepte sur la phase).
const PHASE_ALERT_NO_PLAN_LABELS = {
  artisan_over_planned: "Devis de l'artisan",
  committed_over_planned: "Engagé",
  paid_over_planned: "Payé",
};
const EXPENSE_STATUS_LABEL = { recorded: "Enregistrée", paid: "Payée", cancelled: "Annulée" };

// Détail d'une phase : prévu (devis clients acceptés) vs devis artisan vs dépensé (BC).
// Lecture seule : visible sans droit de modification ; l'édition passe par PhaseModal.
function PhaseDetailModal({ phase, canMutate, onClose, onEdit }) {
  const [data, setData] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    let alive = true;
    setLoading(true); setErr("");
    api.phaseDetail(phase.id)
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setErr(e.message || "Impossible de charger le détail de la phase."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [phase.id]);

  const totals = data?.totals_by_currency || [];
  const alerts = data?.alerts || [];
  const artisan = data?.artisan_lines || [];
  const expenses = data?.expense_lines || [];
  const toBuy = data?.materials_to_buy || [];
  const empty = data && !totals.length && !artisan.length && !expenses.length && !(data.planned_lines || []).length;
  const lineStyle = { display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--ink-100)", flexWrap: "wrap" };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxHeight: "92vh", overflowY: "auto" }}>
        <div className="modal-head">
          <div>
            <h2 className="font-display">{data?.phase?.label || phase.label}</h2>
            <p className="muted" style={{ margin: 0 }}>Prévu, devis de l'artisan et dépenses de la phase</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer"><Icon name="x" /></button>
        </div>

        {loading && <div className="card pad"><span className="muted">Chargement…</span></div>}
        {err && <div className="card pad" style={{ color: "var(--rose-700)" }}>{err}</div>}
        {empty && <div className="card pad"><span className="muted">Aucun devis ni dépense rattaché à cette phase.</span></div>}

        {data && alerts.map((a, i) => (
          <div key={i} className="chip rose" style={{ display: "flex", margin: "6px 0", borderRadius: 10, padding: "8px 10px", whiteSpace: "normal" }}>
            {n(a.planned) > 0
              ? <>{PHASE_ALERT_LABELS[a.code] || a.code} : {money(a.amount, a.currency_code)} pour {money(a.planned, a.currency_code)} prévu</>
              : <>{PHASE_ALERT_NO_PLAN_LABELS[a.code] || PHASE_ALERT_LABELS[a.code] || a.code} : {money(a.amount, a.currency_code)}, sans devis accepté sur cette phase</>}
          </div>
        ))}

        {totals.map((t) => (
          <div className="card pad" key={t.currency_id ?? "none"} style={{ margin: "8px 0" }}>
            <div style={lineStyle}><span>Prévu HT (devis accepté)</span><strong>{money(t.planned, t.currency_code)}</strong></div>
            <div style={lineStyle}><span>Devis de l'artisan HT</span><strong>{money(t.artisan_quote, t.currency_code)}</strong></div>
            <div style={lineStyle}><span>Engagé HT (bons de commande)</span><strong>{money(t.committed, t.currency_code)}</strong></div>
            <div style={lineStyle}><span>Payé HT</span><strong>{money(t.paid, t.currency_code)}</strong></div>
            <div style={{ ...lineStyle, borderBottom: 0 }}><span>Reste à dépenser HT</span><strong style={{ color: n(t.remaining) < 0 ? "var(--rose-700)" : undefined }}>{money(t.remaining, t.currency_code)}</strong></div>
          </div>
        ))}

        {toBuy.length > 0 && (
          <>
            <h3 className="font-display" style={{ marginTop: 14 }}>Matériaux à acheter</h3>
            <p className="muted" style={{ margin: "0 0 4px" }}>Quantités du devis accepté, moins ce qui est déjà commandé (bons de commande).</p>
            {toBuy.map((m, i) => (
              <div key={i} style={lineStyle}>
                <span style={{ flex: "1 1 160px", minWidth: 0 }}>
                  {m.designation}
                  <br /><small className="muted">Prévu {n(m.planned_qty)} · commandé {n(m.ordered_qty)} · reçu {n(m.received_qty)} · {money(m.unit_price, m.currency_code)} / u</small>
                </span>
                <span style={{ textAlign: "right" }}>
                  {n(m.remaining_qty) > 0
                    ? <><strong>Reste {n(m.remaining_qty)}</strong><br /><small className="muted">{money(m.remaining_total, m.currency_code)}</small></>
                    : <span className="chip emerald">Commandé</span>}
                </span>
              </div>
            ))}
          </>
        )}

        {(data?.planned_lines || []).length > 0 && (
          <>
            <h3 className="font-display" style={{ marginTop: 14 }}>Prévu (devis acceptés)</h3>
            {data.planned_lines.map((l, i) => (
              <div key={i} style={lineStyle}>
                <span style={{ flex: "1 1 160px", minWidth: 0 }}>
                  {l.designation}
                  <br /><small className="muted">{l.document_number || `Doc. #${l.document_id}`} · {n(l.quantity)} × {money(l.unit_price, l.currency_code)}</small>
                </span>
                <strong>{money(l.total, l.currency_code)}</strong>
              </div>
            ))}
          </>
        )}

        {artisan.length > 0 && (
          <>
            <h3 className="font-display" style={{ marginTop: 14 }}>Devis de l'artisan</h3>
            {artisan.map((l, i) => (
              <div key={i} style={lineStyle}>
                <span style={{ flex: "1 1 160px", minWidth: 0 }}>
                  {l.designation}
                  <br /><small className="muted">{l.document_number || `Doc. #${l.document_id}`}{l.submitted_by ? ` · ${l.submitted_by}` : ""} · {n(l.quantity)} × {money(l.unit_price, l.currency_code)}</small>
                </span>
                <strong>{money(l.total, l.currency_code)}</strong>
              </div>
            ))}
          </>
        )}

        {expenses.length > 0 && (
          <>
            <h3 className="font-display" style={{ marginTop: 14 }}>Dépenses (bons de commande)</h3>
            {expenses.map((l, i) => (
              <div key={i} style={lineStyle}>
                <span style={{ flex: "1 1 160px", minWidth: 0 }}>
                  {l.designation}
                  <br /><small className="muted">{l.document_number || `BC #${l.document_id}`} · {l.date || "date inconnue"} · {PO_STATUS_LABEL[l.status] || EXPENSE_STATUS_LABEL[l.status] || String(l.status || "").replace(/_/g, " ")}</small>
                </span>
                <span style={{ textAlign: "right" }}>
                  <strong>{money(l.total, l.currency_code)}</strong>
                  <br /><small className="muted">payé {money(l.paid, l.currency_code)}</small>
                </span>
              </div>
            ))}
          </>
        )}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Fermer</button>
          {canMutate && can("update-batipro") && <button type="button" className="btn btn-amber grad-amber" onClick={onEdit}><Icon name="edit" /> Modifier la phase</button>}
        </div>
      </div>
    </div>
  );
}
function PhaseModal({ modal, busy, error, currencyId, currencyCode, remainingBudget, onClose, onSave }) {
  const [form, setForm] = React.useState(() => ({
    id: modal.id, label: modal.label || "", position: modal.position ?? 0, status: modal.status || "A_venir",
    progress: modal.progress ?? 0, start_date: modal.startDate || "", end_date: modal.endDate || "",
    planned_budget: modal.plannedBudget ?? "", planned_duration_days: modal.plannedDurationDays ?? "",
    cap_mode: modal.capMode || "planning",
    currency_id: modal.currencyId || currencyId || "",
  }));
  const currencies = useCurrencies();
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  const sameCurrencyAsProject = !form.currency_id || Number(form.currency_id) === Number(currencyId);
  // remainingBudget = budget chantier - cout engage (bons de commande), qui
  // n'inclut pas le planned_budget des phases : pas de reintegration a faire
  // ici (sinon rouvrir/agrandir une phase deja budgetee gonfle artificiellement
  // le plafond, cf. bug QA SCRUM budget plafonne).
  const cap = sameCurrencyAsProject && remainingBudget != null ? remainingBudget : null;
  const overCap = cap != null && form.planned_budget !== "" && Number(form.planned_budget) > cap;
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
        <div className="modal-head">
          <div><h2 className="font-display">{form.id ? "Modifier la phase" : "Nouvelle phase"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <Field label="Nom" value={form.label} onChange={(v) => set("label", v)} required />
          <label className="field">
            <span>Statut</span>
            <select value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="A_venir">À venir</option>
              <option value="En_cours">En cours</option>
              <option value="Termine">Terminé</option>
            </select>
          </label>
          <Field label="Avancement %" type="number" value={form.progress} onChange={(v) => set("progress", v)} />
          <Field label="Ordre" type="number" value={form.position} onChange={(v) => set("position", v)} />
          <Field label="Début" type="date" value={form.start_date} onChange={(v) => set("start_date", v)} />
          <Field label="Fin" type="date" value={form.end_date} onChange={(v) => set("end_date", v)} />
          <label className="field">
            <span>Devise</span>
            <CurrencyPicker value={form.currency_id} onChange={(id) => set("currency_id", id)} currencies={currencies} />
          </label>
          <label className="field">
            <span>Budget planifié</span>
            <input type="number" min="0" max={cap != null ? cap : undefined} value={form.planned_budget} onChange={(e) => set("planned_budget", e.target.value)} />
            {cap != null && (
              <span style={{ color: overCap ? "var(--red-600, #b91c1c)" : "var(--ink-500)", fontSize: 12, marginTop: 4 }}>
                Budget restant du chantier : {money(cap, currencyCode)}
              </span>
            )}
            {!sameCurrencyAsProject && (
              <span style={{ color: "var(--amber-600, #b45309)", fontSize: 12, marginTop: 4 }}>
                Devise différente de celle du chantier : aucun plafond de budget ne s'applique (pas de taux de change disponible).
              </span>
            )}
          </label>
          <Field label="Durée planifiée (jours)" type="number" value={form.planned_duration_days} onChange={(v) => set("planned_duration_days", v)} />
          <label className="field">
            <span>Mode de plafond</span>
            <select value={form.cap_mode} onChange={(e) => set("cap_mode", e.target.value)}>
              <option value="planning">Planning</option>
              <option value="manual">Manuel</option>
              <option value="off">Désactivé</option>
            </select>
          </label>
        </div>
        {overCap && <div className="login-error">Le budget planifié dépasse le budget restant du chantier ({money(cap, currencyCode)}).</div>}
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !form.label || overCap}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

/* ── Plan 3D architectural par chantier ────────────────────────────────── */
const Plan3DViewer = React.lazy(() => import("./Plan3DViewer.jsx"));
const Plan3DEditor = React.lazy(() => import("./Plan3DEditor.jsx"));
const Plan2DView = React.lazy(() => import("./Plan2DView.jsx"));
const PlanOriginalView = React.lazy(() => import("./PlanOriginalView.jsx"));
const ROOF_LABELS = { flat: "Plat / terrasse", gable: "2 pentes (pignon)", hip: "4 pentes", none: "Sans toit" };

function Plan3D({ projects, materials, canMutate, fixedProjectId }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [model, setModel] = React.useState(undefined); // undefined=chargement, null=aucun
  const [tab, setTab] = React.useState("view3d"); // view2d | view3d | editor
  const [levelIdx, setLevelIdx] = React.useState(0);
  const [isolated, setIsolated] = React.useState(false);
  const [exploded, setExploded] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [overlayUrl, setOverlayUrl] = React.useState(null); // plan importé (image) en fond de calque
  const fileRef = React.useRef(null);

  const selected = projects.find((p) => p.id === projectId);

  const load = React.useCallback(() => {
    if (!projectId) { setModel(null); return; }
    setModel(undefined); setError("");
    api.buildingModel(projectId).then((m) => setModel(m)).catch((e) => { setModel(null); setError(String(e.message || e)); });
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const levels = model?.levels || [];
  React.useEffect(() => { if (levelIdx >= levels.length) setLevelIdx(Math.max(0, levels.length - 1)); }, [levels.length, levelIdx]);
  const currentLevel = levels[levelIdx];

  // Calque : charge l'image importée (hors PDF) en object URL pour la mettre en fond de l'éditeur 2D.
  // Chaque étage a désormais son propre plan ; fallback sur le plan du modèle
  // (legacy) uniquement si l'étage courant n'a pas encore le sien.
  const modelId = model?.id;
  const levelId = currentLevel?.id;
  const levelFileKey = currentLevel?.importedFileKey;
  const levelFileFmt = currentLevel?.importedFileFormat;
  const modelFileKey = model?.importedFileKey;
  const modelFileFmt = model?.importedFileFormat;
  React.useEffect(() => {
    let url = null, alive = true;
    setOverlayUrl(null);
    if (levelId && levelFileKey && levelFileFmt !== "pdf") {
      api.levelPlanUrl(levelId).then((r) => { if (alive) { url = r.url; setOverlayUrl(r.url); } }).catch(() => {});
    } else if (modelId && modelFileKey && modelFileFmt !== "pdf" && !levelFileKey) {
      // Fallback legacy : modèle importé avant l'existence du plan par étage.
      api.modelPlanUrl(modelId).then((r) => { if (alive) { url = r.url; setOverlayUrl(r.url); } }).catch(() => {});
    }
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [modelId, modelFileKey, modelFileFmt, levelId, levelFileKey, levelFileFmt]);

  const createModel = async () => {
    setBusy(true); setError("");
    try { await api.createBuildingModel({ project_id: projectId, name: selected?.name }); load(); }
    catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  };
  const addLevel = async () => {
    setBusy(true); setError("");
    try {
      const idx = levels.length;
      await api.createBuildingLevel({ model_id: model.id, project_id: projectId, level_index: idx, label: idx === 0 ? "RDC" : `R+${idx}`, elevation: idx * Number(model.storeyHeight || 2.8), geometry: { rooms: [], walls: [], openings: [] } });
      load(); setTab("editor"); setLevelIdx(idx);
    } catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  };
  const removeLevel = async (id) => {
    setBusy(true); setError("");
    try { await api.deleteBuildingLevel(id); load(); }
    catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  };
  const saveLevel = async (id, geometry) => {
    setBusy(true); setError("");
    try { await api.updateBuildingLevel(id, { geometry }); load(); }
    catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  };
  const setRoof = async (roof_type) => {
    setBusy(true); setError("");
    try { await api.updateBuildingModel(model.id, { roof_type }); load(); }
    catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  };
  const uploadPlan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !currentLevel) return;
    setBusy(true); setError("");
    try { await api.uploadLevelPlan(currentLevel.id, file); load(); setTab("original"); }
    catch (err) { setError(String(err.message || err)); } finally { setBusy(false); }
  };
  const removePlan = async () => {
    if (!currentLevel) return;
    setBusy(true); setError("");
    try { await api.deleteLevelPlan(currentLevel.id); load(); }
    catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  };

  const colors = ["#475569", "#64748b", "#f59e0b", "#6366f1", "#10b981", "#f43f5e"];
  const metre = materials.slice(0, 6).map((m, i) => ({ i: i + 1, c: colors[i % colors.length], name: m.name, q: `${n(m.stock)} ${m.unit}` }));

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow iris">Plan architectural</p><h2 className="title font-display">Maquette 3D{selected ? ` — ${selected.name}` : ""}</h2></div>
        {!fixedProjectId && (
          <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
      </div>

      {error && <div className="inline-error" style={{ marginBottom: 12 }}>{error}</div>}

      {model === undefined ? (
        <div className="card pad"><span className="muted">Chargement du plan…</span></div>
      ) : model === null ? (
        <div className="card pad" style={{ textAlign: "center", padding: 32 }}>
          <p className="muted" style={{ marginBottom: 14 }}>Aucun plan 3D pour ce chantier.</p>
          <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro") || !projectId} onClick={createModel}><Icon name="plus" /> Créer le plan</button>
        </div>
      ) : (
        <>
          <div className="card" style={{ overflow: "hidden", marginBottom: 14 }}>
            <div style={{ display: "flex", gap: 6, padding: "12px 14px", borderBottom: "1px solid var(--ink-100)", flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className={`chip ${tab === "view2d" ? "iris-solid grad-iris" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setTab("view2d")}>Vue 2D</button>
              <button type="button" className={`chip ${tab === "view3d" ? "iris-solid grad-iris" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setTab("view3d")}>Vue 3D</button>
              {(currentLevel?.importedFileKey || model.importedFileKey) && <button type="button" className={`chip ${tab === "original" ? "iris-solid grad-iris" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setTab("original")}>Plan original</button>}
              <button type="button" className={`chip ${tab === "editor" ? "iris-solid grad-iris" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setTab("editor")} disabled={!canMutate}>Éditeur</button>
              {currentLevel && (tab === "editor" || tab === "view2d" || tab === "view3d") && (
                <>
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" style={{ display: "none" }} onChange={uploadPlan} />
                  <button type="button" className="chip ink" style={{ cursor: "pointer", border: 0 }} disabled={!canMutate || busy} onClick={() => fileRef.current?.click()}><Icon name="filePlus" /> {currentLevel.importedFileKey ? "Remplacer le plan" : "Importer un plan"}</button>
                  {currentLevel.importedFileKey && <button type="button" className="chip rose" style={{ cursor: "pointer", border: 0 }} disabled={!canMutate || busy} onClick={removePlan}>Retirer</button>}
                </>
              )}
              {(tab === "view2d" || tab === "view3d") && levels.length > 0 && (
                <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {levels.map((lv, i) => (
                    <button key={lv.id} type="button" className={`chip ${i === levelIdx ? "amber" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setLevelIdx(i)}>{lv.label || `Niv. ${lv.levelIndex}`}</button>
                  ))}
                  {tab === "view3d" && <>
                    <button type="button" className={`chip ${isolated ? "amber" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setIsolated((v) => !v)}>Isoler</button>
                    <button type="button" className={`chip ${exploded ? "amber" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setExploded((v) => !v)}><Icon name="box" /> Éclatée</button>
                  </>}
                </span>
              )}
            </div>

            {tab === "view3d" ? (
              <div className="viewer3d" style={{ height: 420 }}>
                <ViewerBoundary>
                  <React.Suspense fallback={<div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-400)", fontSize: 13 }}>Chargement du moteur 3D…</div>}>
                    <Plan3DViewer model={model} isolatedIndex={isolated ? levelIdx : null} exploded={exploded} />
                  </React.Suspense>
                </ViewerBoundary>
              </div>
            ) : tab === "view2d" ? (
              <div className="viewer3d" style={{ height: 420, background: "#f8fafc" }}>
                <React.Suspense fallback={<div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-400)", fontSize: 13 }}>Chargement…</div>}>
                  <Plan2DView level={currentLevel} />
                </React.Suspense>
              </div>
            ) : tab === "original" ? (
              <div className="viewer3d" style={{ height: 420, background: "#334155" }}>
                <React.Suspense fallback={<div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-400)", fontSize: 13 }}>Chargement…</div>}>
                  <PlanOriginalView level={currentLevel} model={model} />
                </React.Suspense>
              </div>
            ) : (
              <div className="pad">
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
                  <label className="field" style={{ minWidth: 180 }}>
                    <span>Toit</span>
                    <select value={model.roofType} onChange={(e) => setRoof(e.target.value)}>
                      {Object.entries(ROOF_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <button className="btn btn-ghost" type="button" onClick={addLevel} disabled={busy}>+ Étage</button>
                </div>
                {!levels.length ? (
                  <p className="muted" style={{ fontSize: 13 }}>Aucun étage. Ajoutez un étage pour commencer à dessiner le plan.</p>
                ) : (
                  <>
                    <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
                      {levels.map((lv, i) => (
                        <span key={lv.id} style={{ display: "inline-flex", alignItems: "center" }}>
                          <button type="button" className={`chip ${i === levelIdx ? "iris-solid grad-iris" : "ink"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => setLevelIdx(i)}>{lv.label || `Niv. ${lv.levelIndex}`}</button>
                          {i === levelIdx && levels.length > 1 && <button type="button" className="icon-btn" title="Supprimer l'étage" style={{ marginLeft: 2 }} onClick={() => removeLevel(lv.id)}>✕</button>}
                        </span>
                      ))}
                    </div>
                    {currentLevel && (
                      <React.Suspense fallback={<span className="muted">Chargement de l'éditeur…</span>}>
                        <Plan3DEditor level={currentLevel} model={model} busy={busy} onSaveLevel={saveLevel} overlayUrl={overlayUrl} />
                      </React.Suspense>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="card pad">
            <p className="kv-title"><Icon name="package" /> Matériaux suivis</p>
            {metre.length ? metre.map((m) => (
              <div className="metre-row" key={m.i}>
                <span className="metre-idx" style={{ background: m.c }}>{m.i}</span>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 500 }}>{m.name}</div><div style={{ color: "var(--ink-400)" }}>{m.q}</div></div>
              </div>
            )) : <p className="muted" style={{ fontSize: 12 }}>Aucun matériau enregistré.</p>}
          </div>
        </>
      )}
    </>
  );
}
/* ── Devis clients (documents sortants — Phase 1) ──────────────────────── */
const DOC_STATUS_TONE = { draft: "ink", sent: "amber", viewed: "amber", accepted: "emerald", refused: "rose", expired: "ink" };
const DOC_STATUS_LABEL = { draft: "Brouillon", sent: "Envoyé", viewed: "Consulté", accepted: "Accepté", refused: "Refusé", expired: "Expiré" };
const emptyDocLine = () => ({ designation: "", quantity: 1, unit_price: 0, vat_rate: 0, phase_id: "", currency_id: "" });

function Devis({ projects, canMutate, fixedProjectId }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [docs, setDocs] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [error, setError] = React.useState("");

  const selected = projects.find((p) => p.id === projectId);
  const cur = selected?.currencyCode;

  const load = React.useCallback(() => {
    if (!projectId) { setDocs([]); setLoading(false); return; }
    setLoading(true);
    api.documents(projectId, "quote")
      .then((d) => setDocs(d || []))
      .catch(() => setDocs([]))
      .finally(() => setLoading(false));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const openPreview = async (id) => {
    try { const { url } = await api.documentHtmlUrl(id); window.open(url, "_blank", "noopener"); }
    catch (err) { setError(err.message || String(err)); }
  };
  const removeDoc = async (id) => {
    if (!window.confirm("Supprimer ce devis ?")) return;
    try { await api.deleteDocument(id); load(); }
    catch (err) { setError(err.message || String(err)); }
  };
  // Devis négocié hors ligne : décision saisie par l'utilisateur (aucun SMS envoyé).
  const decide = async (d, decision) => {
    const label = decision === "accepted" ? "accepté" : "refusé";
    if (!window.confirm(`Marquer le devis ${d.number || `#${d.id}`} comme ${label} ?\n\nCe devis a été négocié/${label} hors ligne (hors du lien client). Aucun message ne sera envoyé au client.`)) return;
    setError("");
    try { await api.decideDocument(d.id, decision); load(); }
    catch (err) { setError(err.message || String(err)); }
  };
  const attachPdf = async (id, file) => {
    if (!file) return;
    setError("");
    try { await api.uploadDocumentAttachment(id, file); load(); }
    catch (err) { setError(err.message || String(err)); }
  };

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Documents</p><h2 className="title font-display">Devis clients</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!fixedProjectId && (
            <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro") || !projectId} onClick={() => setModal({ kind: "new" })}><Icon name="filePlus" /> Nouveau devis</button>
        </div>
      </div>

      {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, marginBottom: 8 }}>{error}</div>}

      <div className="card table-card">
        <table className="bp card-table">
          <thead><tr><th>Numéro</th><th>Émis le</th><th>Total TTC</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={5} className="muted">Chargement…</td></tr> :
              !docs.length ? <tr><td colSpan={5} className="muted">Aucun devis pour ce chantier.</td></tr> :
              docs.map((d) => (
                <tr key={d.id}>
                  <td data-label="Numéro" style={{ fontWeight: 500 }}>{d.number || `#${d.id}`}</td>
                  <td data-label="Émis le" style={{ color: "var(--ink-500)" }}>{d.issueDate || (d.createdAt ? String(d.createdAt).slice(0, 10) : "—")}</td>
                  <td data-label="Total TTC">{money(d.totalTtc, d.currencyCode || cur)}</td>
                  <td data-label="Statut"><span className={`chip ${DOC_STATUS_TONE[d.status] || "ink"}`}>{DOC_STATUS_LABEL[d.status] || d.status}</span></td>
                  <td data-label="">
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button className="link" onClick={() => openPreview(d.id)}><Icon name="eye" /> Aperçu</button>
                      {canMutate && can("update-batipro") && <button className="link" onClick={() => setModal({ kind: "edit", id: d.id })}>Modifier</button>}
                      {canMutate && can("update-batipro") && <button className="link" onClick={() => setModal({ kind: "share", id: d.id })}><Icon name="userPlus" /> Envoyer</button>}
                      {canMutate && can("update-batipro") && <button className="link" onClick={() => setModal({ kind: "rates", id: d.id })}>Taux de change</button>}
                      {canMutate && can("update-batipro") && ["draft", "sent", "viewed"].includes(d.status) && <button className="link link-success" onClick={() => decide(d, "accepted")}>Marquer accepté</button>}
                      {canMutate && can("update-batipro") && ["draft", "sent", "viewed"].includes(d.status) && <button className="link link-danger" onClick={() => decide(d, "refused")}>Marquer refusé</button>}
                      {canMutate && can("update-batipro") && (
                        <label className="link" style={{ cursor: "pointer" }}>
                          <Icon name="filePlus" /> Joindre le PDF
                          <input type="file" accept="application/pdf" style={{ display: "none" }}
                            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; attachPdf(d.id, f); }} />
                        </label>
                      )}
                      {d.attachedFileKey && <button className="link" onClick={() => setModal({ kind: "attachment", id: d.id })}><Icon name="eye" /> Voir la pièce jointe</button>}
                      {canMutate && can("delete-batipro") && <button className="link link-danger" onClick={() => removeDoc(d.id)}>Suppr.</button>}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {modal?.kind === "attachment" && <DocumentAttachmentModal id={modal.id} title="Pièce jointe du devis" onClose={() => setModal(null)} />}
      {(modal?.kind === "new" || modal?.kind === "edit") && (
        <DevisEditorModal
          docId={modal.kind === "edit" ? modal.id : null}
          projectId={projectId}
          currencyId={selected?.currencyId}
          currencyCode={cur}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
      {modal?.kind === "share" && <DevisShareModal docId={modal.id} onClose={() => setModal(null)} onShared={load} />}
      {modal?.kind === "rates" && (
        <CurrencyRatesModal docId={modal.id} projectCurrencyId={selected?.currencyId} projectCurrencyCode={cur}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); }} />
      )}
    </>
  );
}

// Avertissement non bloquant : postes deja chiffres dans un autre devis du chantier.
const MATERIAL_KEYWORDS = { ciment: "Ciment", gravier: "Gravier", sable: "Sable", bloc: "Bloc", parpaing: "Bloc", fer: "Fer", barre: "Barre", bois: "Bois" };
const normText = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const materialKeys = (s) => {
  const out = new Set();
  normText(s).split(/[^a-z0-9]+/).filter(Boolean).forEach((w) => {
    const k = MATERIAL_KEYWORDS[w] ? w : w.replace(/s$/, "");
    if (MATERIAL_KEYWORDS[k]) out.add(MATERIAL_KEYWORDS[k]);
  });
  return out;
};
function findDuplicateWarnings(lines, others, phases, currencies) {
  const warnings = [];
  const seen = new Set();
  const phaseLabel = (id) => phases.find((p) => String(p.id) === String(id))?.label || `#${id}`;
  const clean = lines.filter((l) => String(l.designation || "").trim() || l.phase_id);
  others.forEach((o) => {
    const oLines = o.lines || [];
    const num = o.number || `#${o.id}`;
    // Meme phase : une seule alerte par phase et par devis.
    new Set(clean.filter((l) => l.phase_id).map((l) => String(l.phase_id))).forEach((pid) => {
      const inPhase = oLines.filter((x) => String(x.phaseId || "") === pid);
      if (!inPhase.length) return;
      const tot = {};
      inPhase.forEach((x) => {
        const code = resolveCurrencyCode(currencies, x.currencyId ?? o.currencyId) || "";
        tot[code] = (tot[code] || 0) + n(x.quantity) * n(x.unitPrice);
      });
      const amount = Object.entries(tot).map(([c, v]) => money(v, c)).join(" + ");
      const key = `p:${pid}:${o.id}`;
      if (!seen.has(key)) { seen.add(key); warnings.push(`La phase « ${phaseLabel(pid)} » est déjà chiffrée dans ${num} (${amount}).`); }
    });
    // Meme materiau (designation normalisee).
    const oKeys = new Set();
    oLines.forEach((x) => materialKeys(x.designation).forEach((k) => oKeys.add(k)));
    const mine = new Set();
    clean.forEach((l) => materialKeys(l.designation).forEach((k) => mine.add(k)));
    mine.forEach((k) => {
      const key = `m:${k}:${o.id}`;
      if (oKeys.has(k) && !seen.has(key)) { seen.add(key); warnings.push(`${k} figure déjà dans ${num}.`); }
    });
  });
  return warnings;
}

function DevisEditorModal({ docId, projectId, currencyId, currencyCode, onClose, onSaved }) {
  const [lines, setLines] = React.useState([emptyDocLine()]);
  const [otherDocs, setOtherDocs] = React.useState([]);
  const [dueDate, setDueDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [phases, setPhases] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(!!docId);
  // Scan OCR (pre-remplissage) : le formulaire reste entierement editable ensuite.
  const [scanBusy, setScanBusy] = React.useState(false);
  const [scanPhotoId, setScanPhotoId] = React.useState(null);
  const [scanJustApplied, setScanJustApplied] = React.useState(false);
  const scanInputRef = React.useRef(null);
  const currencies = useCurrencies();
  // Devise héritée du chantier par défaut — modifiable via le picker ci-dessous.
  const [docCurrencyId, setDocCurrencyId] = React.useState(currencyId || "");
  const docCurrencyCode = resolveCurrencyCode(currencies, docCurrencyId) || currencyCode;

  React.useEffect(() => {
    let cancelled = false;
    api.phases(projectId).then((p) => { if (!cancelled) setPhases(p || []); }).catch(() => { if (!cancelled) setPhases([]); });
    // Lignes des AUTRES devis actifs (hors refuse/annule) du chantier, pour l'avertissement doublon.
    api.documents(projectId, "quote")
      .then((list) => Promise.all((list || [])
        .filter((d) => d.id !== docId && !["refused", "cancelled"].includes(d.status))
        .slice(0, 20)
        .map((d) => api.getDocument(d.id).then((full) => ({ ...d, lines: full?.lines || [] })).catch(() => null))))
      .then((res) => { if (!cancelled) setOtherDocs(res.filter(Boolean)); })
      .catch(() => {});
    if (docId) {
      api.getDocument(docId)
        .then((d) => {
          setLines((d.lines || []).length ? d.lines.map((l) => ({ designation: l.designation, quantity: l.quantity, unit_price: l.unitPrice, is_adjustment: n(l.unitPrice) < 0, vat_rate: l.vatRate, phase_id: l.phaseId || "", currency_id: l.currencyId || "", line_type: l.lineType === "service" ? "service" : "material", service_category: l.serviceCategory || "" })) : [emptyDocLine()]);
          setDueDate(d.dueDate || "");
          setNotes(d.notes || "");
        })
        .catch((e) => setError(e.message || String(e)))
        .finally(() => setLoading(false));
      api.listPhotos(projectId)
        .then((photos) => {
          const src = (photos || []).find((p) => p.linkedDocumentId === docId);
          if (src) setScanPhotoId(src.id);
        })
        .catch(() => {});
    }
    return () => { cancelled = true; };
  }, [docId, projectId]);

  const setLine = (i, k, v) => setLines((c) => c.map((l, idx) => (idx === i ? { ...l, [k]: v } : l)));
  const addLine = () => setLines((c) => [...c, emptyDocLine()]);
  const removeLine = (i) => setLines((c) => (c.length > 1 ? c.filter((_, idx) => idx !== i) : c));

  const totalsByCurrency = sumLinesByCurrency(lines, currencies, docCurrencyCode);
  const dupWarnings = React.useMemo(() => findDuplicateWarnings(lines, otherDocs, phases, currencies), [lines, otherDocs, phases, currencies]);

  // Upload immediat + OCR best-effort. Pre-remplit les champs EXISTANTS du
  // formulaire (lignes/echeance/notes) qui restent 100% editables ensuite.
  const handleScanFile = async (file) => {
    if (!file) return;
    setError(""); setScanBusy(true); setScanJustApplied(false);
    try {
      const res = await api.ocrScanDocument(projectId, file);
      setScanPhotoId(res?.photoId ?? null);
      const parsed = res?.parsed || {};
      if (parsed.date) {
        const m = parsed.date.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
        if (m) {
          const [, d, mo, y] = m;
          const yyyy = y.length === 2 ? `20${y}` : y;
          setDueDate(`${yyyy}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`);
        }
      }
      const noteBits = [];
      if (parsed.documentNumber) noteBits.push(`N° document : ${parsed.documentNumber}`);
      if (parsed.totalHt != null) noteBits.push(`Total HT scanné : ${parsed.totalHt}`);
      if (parsed.totalTtc != null) noteBits.push(`Total TTC scanné : ${parsed.totalTtc}`);
      if (noteBits.length) setNotes((c) => (c ? `${c}\n${noteBits.join(" — ")}` : noteBits.join(" — ")));
      if (Array.isArray(parsed.lines) && parsed.lines.length) {
        setLines(parsed.lines.map((l) => ({
          designation: l.designation || "",
          quantity: l.quantity ?? 1,
          unit_price: l.unitPrice ?? 0,
          vat_rate: 0,
          phase_id: "",
          currency_id: "",
        })));
      }
      setScanJustApplied(true);
    } catch (err) { setError(err.message || String(err)); }
    finally { setScanBusy(false); }
  };

  const save = async () => {
    setError("");
    const clean = lines.filter((l) => l.designation.trim());
    if (!clean.length) { setError("Ajoutez au moins une ligne."); return; }
    if (clean.some((l) => n(l.unit_price) < 0 && !l.is_adjustment)) { setError("Un prix négatif n'est permis que pour une ligne cochée « Remise / ajustement »."); return; }
    if (clean.some((l) => n(l.quantity) < 0)) { setError("La quantité ne peut pas être négative."); return; }
    if (sumLinesByCurrency(clean, currencies, docCurrencyCode).some((t) => t.ht < 0 || t.ttc < 0)) { setError("Le total ne peut pas être négatif : les remises dépassent le montant des lignes."); return; }
    setBusy(true);
    try {
      const payload = {
        project_id: projectId,
        currency_id: docCurrencyId ? Number(docCurrencyId) : undefined,
        due_date: dueDate || undefined,
        notes: notes.trim() || undefined,
        ...(!docId ? { sourcePhotoId: scanPhotoId || undefined } : {}),
        lines: clean.map((l) => ({
          designation: l.designation.trim(),
          quantity: n(l.quantity),
          unit_price: n(l.unit_price),
          ...(l.is_adjustment ? { is_adjustment: true } : {}),
          vat_rate: n(l.vat_rate),
          phase_id: l.phase_id ? Number(l.phase_id) : undefined,
          currency_id: l.currency_id ? Number(l.currency_id) : undefined,
          line_type: l.line_type === "service" ? "service" : "material",
          ...(l.line_type === "service" ? { service_category: l.service_category || "other" } : {}),
        })),
      };
      docId ? await api.updateDocument(docId, payload) : await api.createDocument(payload);
      onSaved();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: scanPhotoId ? 1040 : 720 }}>
        <div className="modal-head">
          <div><h2 className="font-display">{docId ? "Modifier le devis" : "Nouveau devis"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        {loading ? <p className="muted">Chargement…</p> : (
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start", minWidth: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: "1 1 480px", minWidth: 0 }}>
            {dupWarnings.length > 0 && (
              <div role="alert" style={{ background: "#fef3c7", border: "1px solid #f59e0b", color: "#78350f", borderRadius: 8, padding: "8px 12px", fontSize: 13, overflowWrap: "anywhere" }}>
                <strong>Attention : possible doublon avec un autre devis de ce chantier</strong>
                <ul style={{ margin: "4px 0 4px 18px", padding: 0 }}>
                  {dupWarnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
                <span>Un achat de matériaux se saisit en bon de commande. Vous pouvez quand même enregistrer.</span>
              </div>
            )}
            {!docId && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <input
                  ref={scanInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  capture="environment"
                  style={{ display: "none" }}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handleScanFile(f); }}
                />
                <button type="button" className="btn btn-ghost" disabled={scanBusy} onClick={() => scanInputRef.current?.click()}>
                  <Icon name={scanBusy ? "loader" : "camera"} /> {scanBusy ? "Analyse du document…" : "Scanner un document"}
                </button>
                {scanJustApplied && (
                  <span className="chip amber" style={{ fontSize: 12 }}>Champs extraits automatiquement — vérifiez avant d'enregistrer</span>
                )}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {lines.map((l, i) => (
                <div key={i} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 8, position: "relative" }}>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Supprimer la ligne"
                    style={{ position: "absolute", top: 6, right: 6, color: "var(--rose-600, #b91c1c)" }}
                    onClick={() => removeLine(i)}
                  >
                    <Icon name="x" />
                  </button>
                  <label className="field" style={{ paddingRight: 28 }}>
                    <span>Type de ligne</span>
                    <select value={l.line_type || "material"} onChange={(e) => setLines((c) => c.map((line, idx) => (idx === i ? { ...line, line_type: e.target.value, material_id: e.target.value === "service" ? "" : line.material_id } : line)))}>
                      <option value="material">Matériau (suivi en stock)</option>
                      <option value="service">Service / dépense (sans stock)</option>
                    </select>
                  </label>
                  <label className="field" style={{ paddingRight: 28 }}>
                    <span>Désignation</span>
                    <input value={l.designation} onChange={(e) => setLine(i, "designation", e.target.value)} placeholder="Prestation…" />
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <label className="field" style={{ flex: "1 1 90px", minWidth: 90 }}>
                      <span>Qté</span>
                      <input type="number" min="0" step="any" value={l.quantity} onChange={(e) => setLine(i, "quantity", e.target.value)} />
                    </label>
                    <label className="field" style={{ flex: "1 1 110px", minWidth: 110 }}>
                      <span>P.U.</span>
                      <input type="number" min={l.is_adjustment ? undefined : "0"} step="any" value={l.unit_price} onChange={(e) => setLine(i, "unit_price", e.target.value)} />
                    </label>
                    <label className="field" style={{ flex: "1 1 150px", minWidth: 150, flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <input type="checkbox" checked={!!l.is_adjustment} onChange={(e) => setLine(i, "is_adjustment", e.target.checked)} />
                      <span>Remise / ajustement</span>
                    </label>
                    <label className="field" style={{ flex: "1 1 130px", minWidth: 130 }}>
                      <span>Devise</span>
                      <CurrencyPicker value={l.currency_id || docCurrencyId} onChange={(id) => setLine(i, "currency_id", id)} currencies={currencies} />
                    </label>
                    <label className="field" style={{ flex: "1 1 90px", minWidth: 90 }}>
                      <span>TVA %</span>
                      <input type="number" min="0" max="100" step="any" value={l.vat_rate} onChange={(e) => setLine(i, "vat_rate", e.target.value)} />
                    </label>
                    <label className="field" style={{ flex: "1 1 160px", minWidth: 160 }}>
                      <span>Phase</span>
                      <select value={l.phase_id} onChange={(e) => setLine(i, "phase_id", e.target.value)}>
                        <option value="">—</option>
                        {phases.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                      </select>
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-ghost" onClick={addLine}>+ Ajouter une ligne</button>

            <div className="card pad" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>Total HT</span><strong>{moneyByCurrencyList(totalsByCurrency, "ht")}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>TVA</span><strong>{moneyByCurrencyList(totalsByCurrency, "vat")}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16 }}><span>Total TTC</span><strong>{moneyByCurrencyList(totalsByCurrency, "ttc")}</strong></div>
            </div>
            {totalsByCurrency.length > 1 && (
              <div style={{ fontSize: 12, color: "var(--amber-700, #b45309)" }}>Ce document mélange plusieurs devises : la comptabilisation ne sera pas possible tant qu'il n'y a pas une seule devise.</div>
            )}

            <label className="field"><span>Validité / échéance</span><input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
            <label className="field"><span>Notes</span><textarea value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 60 }} placeholder="Précisions…" /></label>

            {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
            <button className="btn btn-amber grad-amber" disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer le devis"}</button>
          </div>
          {scanPhotoId != null && (
            <div style={{ flex: "1 1 260px", minWidth: 220, maxWidth: 320 }}>
              <p className="eyebrow" style={{ marginBottom: 6 }}>Document scanné</p>
              <ScanSourcePreview photoId={scanPhotoId} />
            </div>
          )}
          </div>
        )}
      </div>
    </div>
  );
}

function DevisShareModal({ docId, onClose, onShared }) {
  const [link, setLink] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  const generate = async () => {
    setBusy(true); setError("");
    try {
      const res = await api.shareDocument(docId);
      setLink(clientDocumentUrl(res.token));
      onShared && onShared();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };
  const copy = () => { try { navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* noop */ } };
  const whatsapp = () => window.open(`https://wa.me/?text=${encodeURIComponent(`Votre devis : ${link}`)}`, "_blank", "noopener");

  React.useEffect(() => { generate(); }, []);

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card">
        <div className="modal-head">
          <div><h2 className="font-display">Envoyer au client</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
        {busy && !link ? <p className="muted">Génération du lien…</p> : link ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <p style={{ fontSize: 13, color: "var(--ink-500)" }}>Partagez ce lien avec le client (il pourra consulter et accepter le devis) :</p>
            <input readOnly value={link} onFocus={(e) => e.target.select()} style={{ width: "100%", padding: "9px 10px", border: "1px solid var(--ink-200, #cbd5e1)", borderRadius: 8, fontSize: 13 }} />
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn" onClick={copy}>{copied ? "Copié ✓" : "Copier"}</button>
              <button className="btn btn-amber grad-amber" onClick={whatsapp}>WhatsApp</button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ── Bons de commande (documents sortants — Phase 2) ─────────────────────
   Calque de Devis : meme socle batipro_documents (type=purchase_order),
   ajoute le rattachement fournisseur/sous-traitant + le suivi budgétaire
   chantier (devis accepté vs BC engagés vs budget/contrat). */
const PO_STATUS_TONE = { draft: "ink", sent: "amber", confirmed: "sky", partially_received: "amber", received: "emerald", cancelled: "rose" };
const PO_STATUS_LABEL = { draft: "Brouillon", sent: "Envoyé", confirmed: "Confirmé", partially_received: "Reçu partiellement", received: "Réceptionné", cancelled: "Annulé" };
// Statuts manuels proposés dans le select de l'éditeur — confirmed/partially_received/received
// sont dérivés des actions dédiées (Confirmer/Réceptionner), pas des choix libres.
const PO_STATUS_MANUAL_LABEL = { draft: "Brouillon", sent: "Envoyé", cancelled: "Annulé" };
const emptyPoLine = () => ({ designation: "", quantity: 1, unit_price: 0, vat_rate: 0, phase_id: "", material_id: "", line_type: "material", service_category: "", line_note: "", currency_id: "" });

const PO_SERVICE_CATEGORIES = [
  ["labor", "Main-d'œuvre"], ["handling", "Manutention"], ["fees", "Honoraires et avances"],
  ["transport", "Transport et frais"], ["hardware_invoice", "Quincaillerie / facture"], ["other", "Autre dépense"],
];

function BonsCommande({ projects, canMutate, fixedProjectId, materials }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [docs, setDocs] = React.useState([]);
  const [linesById, setLinesById] = React.useState({});
  const [budget, setBudget] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [payModal, setPayModal] = React.useState(null);
  const [confirmModal, setConfirmModal] = React.useState(null);
  const [receiveModal, setReceiveModal] = React.useState(null);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(0);
  // Factures fournisseur (type=invoice, direction=inbound) rattachées à un BC —
  // un BC peut en recevoir plusieurs (facturation partielle/échelonnée). Panneau
  // repliable par BC, chargé à la demande (évite N appels au chargement de la liste).
  const [expandedPoId, setExpandedPoId] = React.useState(null);
  const [moreId, setMoreId] = React.useState(null);
  const [poInvoices, setPoInvoices] = React.useState({});
  const [invoiceModal, setInvoiceModal] = React.useState(null); // { po }
  const [invoicePayModal, setInvoicePayModal] = React.useState(null); // { invoice, po }
  const [cancelPayDoc, setCancelPayDoc] = React.useState(null); // { doc, po } : annulation du dernier règlement
  const [fxModal, setFxModal] = React.useState(null); // BC dont on fixe le taux

  const selected = projects.find((p) => p.id === projectId);
  const cur = selected?.currencyCode;

  const load = React.useCallback(() => {
    if (!projectId) { setDocs([]); setBudget(null); setLinesById({}); setLoading(false); return; }
    setLoading(true);
    Promise.all([
      api.documents(projectId, "purchase_order"),
      api.budgetSummary(projectId).catch(() => null),
    ])
      .then(([d, b]) => {
        setDocs(d || []);
        setBudget(b);
        // Lignes (dont received_quantity) uniquement pour les BC ayant quitté le
        // brouillon — la liste /documents ne les renvoie pas (fiche = getDocument).
        const relevant = (d || []).filter((doc) => doc.status !== "draft" && doc.status !== "cancelled");
        Promise.all(relevant.map((doc) => api.getDocument(doc.id).then((full) => [doc.id, full.lines || []]).catch(() => [doc.id, []])))
          .then((pairs) => setLinesById(Object.fromEntries(pairs)));
      })
      .catch(() => { setDocs([]); setBudget(null); setLinesById({}); })
      .finally(() => setLoading(false));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const openPreview = async (id) => {
    try { const { url } = await api.documentHtmlUrl(id); window.open(url, "_blank", "noopener"); }
    catch (err) { setError(err.message || String(err)); }
  };
  const [attachModal, setAttachModal] = React.useState(null); // { id } de la facture dont on affiche la photo
  const removeDoc = async (id) => {
    if (!window.confirm("Supprimer ce bon de commande ?")) return;
    try { await api.deleteDocument(id); load(); }
    catch (err) { setError(err.message || String(err)); }
  };
  const pay = (d) => setPayModal(d);
  const confirmPay = async (amount, fxRate, _fxSource, source) => {
    const d = payModal;
    setError(""); setNotice(""); setBusy(d.id); setPayModal(null);
    try {
      if (d.status === "draft") await api.shareDocument(d.id);
      const r = await api.recordPayment(d.id, amount, fxRate, source);
      setNotice(`Règlement enregistré. Solde : ${money(r.balance, d.currencyCode || cur)}.`);
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  const confirmDoc = async (payload) => {
    const d = confirmModal;
    setError(""); setNotice(""); setBusy(d.id); setConfirmModal(null);
    try {
      await api.confirmDocument(d.id, payload);
      setNotice("Bon de commande confirmé par le fournisseur.");
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  const receiveDoc = async (payload) => {
    const d = receiveModal;
    setError(""); setNotice(""); setBusy(d.id); setReceiveModal(null);
    try {
      await api.receiveDocument(d.id, payload);
      setNotice("Réception enregistrée.");
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  const postPurchase = async (d) => {
    if (!window.confirm("Comptabiliser ce bon de commande ? Une écriture comptable d'achat sera créée.")) return;
    setError(""); setNotice(""); setBusy(d.id);
    try {
      const r = await api.postPurchase(d.id);
      setNotice(r?.deferred
        ? "Bon de commande comptabilisé. Écriture comptable EN ATTENTE d'approbation (gate)."
        : `Bon de commande comptabilisé${r?.ledger_entry_id ? ` (écriture #${r.ledger_entry_id})` : ""}.`);
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  // Factures fournisseur rattachées à un BC (chargement à la demande, à l'ouverture du panneau).
  const loadPoInvoices = React.useCallback((poId) => {
    api.purchaseOrderInvoices(poId)
      .then((r) => setPoInvoices((c) => ({ ...c, [poId]: r })))
      .catch((err) => setError(err.message || String(err)));
  }, []);
  const toggleInvoices = (d) => {
    const next = expandedPoId === d.id ? null : d.id;
    setExpandedPoId(next);
    if (next && !poInvoices[next]) loadPoInvoices(next);
  };
  const confirmCreatePoInvoice = async (payload) => {
    const d = invoiceModal?.po;
    const { photo, ...body } = payload;
    setError(""); setNotice(""); setBusy(d.id); setInvoiceModal(null);
    try {
      const created = await api.createInvoiceFromPurchaseOrder(d.id, body);
      // Bug #6 : confirmation + liste rafraîchie dès la création ; la photo part en arrière-plan.
      setNotice("Facture fournisseur créée.");
      loadPoInvoices(d.id);
      load();
      setBusy(0);
      if (photo && created?.id) sendInvoicePhoto(created.id, d.id, photo);
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };
  // Envoi (ou renvoi) de la photo d'une facture déjà créée — ne recrée jamais la facture.
  const [photoUploads, setPhotoUploads] = React.useState({}); // { [invoiceId]: { poId, file, status, message } }
  const sendInvoicePhoto = async (invoiceId, poId, file) => {
    setPhotoUploads((c) => ({ ...c, [invoiceId]: { poId, file, status: "sending" } }));
    try {
      await api.uploadDocumentAttachment(invoiceId, file);
      setPhotoUploads((c) => { const n = { ...c }; delete n[invoiceId]; return n; });
      setNotice("Photo de la facture envoyée.");
      loadPoInvoices(poId);
    } catch (err) {
      setPhotoUploads((c) => ({ ...c, [invoiceId]: { poId, file, status: "error", message: err.message || String(err) } }));
    }
  };
  const confirmPayInvoice = async (amount, fxRate, _fxSource, source) => {
    const { invoice, po } = invoicePayModal;
    setError(""); setNotice(""); setBusy(invoice.id); setInvoicePayModal(null);
    try {
      const r = await api.recordPayment(invoice.id, amount, fxRate, source);
      setNotice(`Règlement enregistré. Solde : ${money(r.balance, invoice.currencyCode || cur)}.`);
      loadPoInvoices(po.id);
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  // Photo/scan de la facture papier (achat en magasin) rattachée à une facture
  // fournisseur existante — input file caché, un seul déclenché à la fois via attachTarget.
  const attachInputRef = React.useRef(null);
  const [attachTarget, setAttachTarget] = React.useState(null); // { invoice, po }
  const triggerAttach = (invoice, po) => { setAttachTarget({ invoice, po }); attachInputRef.current?.click(); };
  const handleAttachFile = async (file) => {
    const target = attachTarget;
    if (!file || !target) return;
    const { invoice, po } = target;
    setError(""); setNotice(""); setBusy(invoice.id);
    try {
      await api.uploadDocumentAttachment(invoice.id, file);
      setNotice("Photo de la facture attachée.");
      loadPoInvoices(po.id);
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); setAttachTarget(null); }
  };

  const budgetCur = budget?.currency_code || cur;

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Documents</p><h2 className="title font-display">Bons de commande</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!fixedProjectId && (
            <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro") || !projectId} onClick={() => setModal({ kind: "new" })}><Icon name="filePlus" /> Nouveau BC</button>
        </div>
      </div>

      {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, marginBottom: 8 }}>{error}</div>}
      {notice && <div style={{ color: "var(--emerald-600, #047857)", fontSize: 13, marginBottom: 8 }}>{notice}</div>}
      {Object.entries(photoUploads).map(([invId, u]) => (
        <div key={invId} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 13, marginBottom: 8, color: u.status === "error" ? "var(--rose-600, #b91c1c)" : "var(--ink-500)" }}>
          {u.status === "sending"
            ? <span>Photo de la facture en cours d'envoi…</span>
            : <>
                <span>Facture créée, mais la photo n'a pas pu être envoyée : {u.message}</span>
                <button type="button" className="link" onClick={() => sendInvoicePhoto(Number(invId), u.poId, u.file)}>Réessayer l'envoi de la photo</button>
              </>}
        </div>
      ))}

      <input
        ref={attachInputRef}
        type="file"
        accept="image/*,application/pdf"
        capture="environment"
        style={{ display: "none" }}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handleAttachFile(f); }}
      />

      {budget && (
        <div className="card pad" style={{ marginBottom: 12 }}>
          <p className="eyebrow" style={{ marginBottom: 8 }}>Suivi budgétaire chantier</p>
          <BudgetBar
            label="Engagé (BC) vs budget/contrat"
            txt={`${money(budget.purchase_orders_engaged, budgetCur)} / ${money(budget.contract_amount || budget.budget, budgetCur)}`}
            pct={budget.engagement_rate != null ? Math.min(100, Math.round(budget.engagement_rate)) : 0}
          />
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: "var(--ink-500)" }}>
            <span>Devis accepté (prévu) : <strong style={{ color: "var(--ink-900, #111)" }}>{money(budget.quote_accepted, budgetCur)}</strong></span>
            <DocFxNote converted={budget.quote_converted_amounts} unconverted={budget.quote_unconverted_amounts} budgetCur={budgetCur} />
            <span>Déjà dépensé : <strong style={{ color: "var(--ink-900, #111)" }}>{money(budget.spent, budgetCur)}</strong></span>
            <span>Reste vs budget : <strong style={{ color: "var(--ink-900, #111)" }}>{money(budget.remaining_vs_budget, budgetCur)}</strong></span>
          </div>
          <SpentByNature budget={budget} budgetCur={budgetCur} />
          <div style={{ marginTop: 8 }}><BudgetFxLines budget={budget} budgetCur={budgetCur} /></div>
        </div>
      )}

      <div className="card table-card">
        <table className="bp po-table">
          <thead><tr><th>Numéro</th><th>Fournisseur / sous-traitant</th><th>Émis le</th><th>Total TTC</th><th>Payé / solde</th><th>Statut</th><th>Réception</th><th></th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={8} className="muted">Chargement…</td></tr> :
              !docs.length ? <tr><td colSpan={8} className="muted">Aucun bon de commande pour ce chantier.</td></tr> :
              docs.map((d) => {
                const balance = Math.max(0, n(d.totalTtc) - n(d.paidAmount));
                const canPay = canMutate && can("update-batipro") && d.status !== "cancelled" && balance > 0.001;
                const canPost = canMutate && can("update-batipro") && d.status !== "draft" && d.status !== "cancelled" && !d.ledgerEntryId;
                const canConfirm = canMutate && can("update-batipro") && d.status === "sent";
                const canReceive = canMutate && can("update-batipro") && ["sent", "confirmed", "partially_received"].includes(d.status);
                const trackedLines = (linesById[d.id] || []).filter((l) => l.materialId);
                const orderedQty = trackedLines.reduce((s, l) => s + n(l.quantity), 0);
                const receivedQty = trackedLines.reduce((s, l) => s + n(l.receivedQuantity), 0);
                const showProgress = d.status !== "draft" && trackedLines.length > 0;
                const canInvoice = canMutate && can("create-batipro") && d.status !== "draft" && d.status !== "cancelled";
                const invData = poInvoices[d.id];
                return (
                <React.Fragment key={d.id}>
                <tr role="group" aria-label={d.number || `#${d.id}`}>
                  <td className="po-num" data-label="Numéro" style={{ fontWeight: 500 }}>{d.number || `#${d.id}`}</td>
                  <td className="po-sup" data-label="Fournisseur / sous-traitant">{d.supplierName || d.subcontractorName || "—"}</td>
                  <td className="po-date" data-label="Émis le" style={{ color: "var(--ink-500)" }}>{d.issueDate || (d.createdAt ? String(d.createdAt).slice(0, 10) : "—")}</td>
                  <td className="po-total" data-label="Total TTC">
                    {money(d.totalTtc, d.currencyCode || cur)}
                    {isForeignCurrency(d.currencyId, d.currencyCode, selected?.currencyId, cur) && (
                      <div style={{ fontSize: 11, color: "var(--ink-500)" }}>
                        {d.fxRate != null && d.totalTtcProjectCcy != null ? (
                          <>(≈ {money(d.totalTtcProjectCcy, cur)} @ {fmtRate(d.fxRate)})
                            {canMutate && can("update-batipro") && <> <button className="link" onClick={() => setFxModal(d)}>Modifier le taux</button></>}
                          </>
                        ) : (
                          <>
                            <span className="chip amber" style={{ fontSize: 11 }}>Taux à fixer</span>
                            {canMutate && can("update-batipro") && <> <button className="link" onClick={() => setFxModal(d)}>Fixer le taux</button></>}
                          </>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="po-pay" data-label="Payé / solde" style={{ color: "var(--ink-500)", fontSize: 12 }}>
                    Payé {money(n(d.paidAmount), d.currencyCode || cur)} · <strong className={balance > 0.001 ? "po-due" : ""}>Solde {money(balance, d.currencyCode || cur)}</strong>
                    {d.fxRate != null && n(d.paidAmountProjectCcy) > 0 && (
                      <div style={{ fontSize: 11 }}>(≈ {money(d.paidAmountProjectCcy, cur)} payés)</div>
                    )}
                  </td>
                  <td className="po-status" data-label="Statut"><span className={`chip ${PO_STATUS_TONE[d.status] || "ink"}`}>{PO_STATUS_LABEL[d.status] || d.status}</span></td>
                  <td className="po-recv" data-label="Réception" style={{ fontSize: 12, color: "var(--ink-500)" }}>
                    {showProgress ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 70 }}>
                        <span>{receivedQty}/{orderedQty}</span>
                        <div style={{ height: 4, borderRadius: 2, background: "var(--ink-200, #e2e8f0)", overflow: "hidden" }}>
                          <div style={{ height: "100%", width: `${orderedQty > 0 ? Math.min(100, Math.round((receivedQty / orderedQty) * 100)) : 0}%`, background: "var(--emerald-500, #10b981)" }} />
                        </div>
                      </div>
                    ) : "—"}
                  </td>
                  <td className="po-act">
                    <div className="po-actions">
                      <button type="button" className="link" onClick={() => openPreview(d.id)}><Icon name="eye" /> Aperçu</button>
                      {d.attachedFileKey && <button type="button" className="link" onClick={() => setAttachModal({ id: d.id })}><Icon name="camera" /> Facture</button>}
                      {canConfirm ? <button type="button" className="link link-accent" disabled={busy === d.id} onClick={() => setConfirmModal(d)}>Confirmer</button> : canReceive ? <button type="button" className="link link-accent" disabled={busy === d.id} onClick={() => setReceiveModal(d)}>Réceptionner</button> : canPay ? <button type="button" className="link link-success" disabled={busy === d.id} onClick={() => pay(d)}>Régler</button> : null}
                      <button type="button" className="link po-more-toggle" aria-expanded={moreId === d.id} aria-label={`Plus d'actions pour ${d.number || d.id}`} onClick={() => setMoreId(moreId === d.id ? null : d.id)}>Plus ▾</button>
                      <div className={`po-more-menu${moreId === d.id ? " open" : ""}`}>
                        
                        {canReceive && canConfirm && <button type="button" className="link" disabled={busy === d.id} onClick={() => setReceiveModal(d)}>Réceptionner</button>}
                        {canPay && (canConfirm || canReceive) && <button type="button" className="link link-success" disabled={busy === d.id} onClick={() => pay(d)}>Régler</button>}
                        {canPost && <button type="button" className="link link-accent" disabled={busy === d.id} onClick={() => postPurchase(d)}>Comptabiliser</button>}
                        {canMutate && can("update-batipro") && d.status !== "cancelled" && n(d.paidAmount) > 0 && <button type="button" className="link link-danger" disabled={busy === d.id} onClick={() => setCancelPayDoc({ doc: d })}>Annuler le règlement</button>}
                        {canInvoice && <button type="button" className="link" onClick={() => toggleInvoices(d)}>{expandedPoId === d.id ? "Masquer factures" : "Factures"}</button>}
                        {canMutate && can("update-batipro") && <button type="button" className="link" onClick={() => setModal({ kind: "edit", id: d.id })}>Modifier</button>}
                        {canMutate && can("delete-batipro") && <button type="button" className="link link-danger" onClick={() => removeDoc(d.id)}>Suppr.</button>}
                      </div>
                    </div>
                  </td>
                </tr>
                {expandedPoId === d.id && (
                  <tr>
                    <td colSpan={8} style={{ background: "var(--ink-50, #f8fafc)", padding: "10px 14px" }}>
                      {!invData ? <span className="muted" style={{ fontSize: 12 }}>Chargement des factures fournisseur…</span> : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                            <div style={{ fontSize: 12, color: "var(--ink-500)" }}>
                              Facturé : <strong style={{ color: "var(--ink-900, #111)" }}>{money(invData.invoiced_ttc, d.currencyCode || cur)}</strong>
                              {" / "}{money(invData.po_total_ttc, d.currencyCode || cur)}
                              {" — "}Reste à facturer : <strong style={{ color: "var(--ink-900, #111)" }}>{money(invData.remaining_to_invoice_ttc, d.currencyCode || cur)}</strong>
                            </div>
                            {canInvoice && invData.remaining_to_invoice_ttc > 0.001 && (
                              <button className="btn btn-ghost" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => setInvoiceModal({ po: d, remaining: invData.remaining_to_invoice_ttc })}>
                                <Icon name="filePlus" /> Facture
                              </button>
                            )}
                          </div>
                          {!invData.invoices.length ? (
                            <span className="muted" style={{ fontSize: 12 }}>Aucune facture fournisseur rattachée. Le paiement direct sur le BC ci-dessus reste utilisable.</span>
                          ) : (
                            <table className="bp" style={{ fontSize: 12 }}>
                              <thead><tr><th>N° facture</th><th>Total TTC</th><th>Payé / solde</th><th>Statut</th><th></th></tr></thead>
                              <tbody>
                                {invData.invoices.map((inv) => {
                                  const invBalance = Math.max(0, n(inv.totalTtc) - n(inv.paidAmount));
                                  const canPayInv = canMutate && can("update-batipro") && inv.status !== "cancelled" && invBalance > 0.001;
                                  return (
                                    <tr key={inv.id}>
                                      <td>{inv.number || `#${inv.id}`}</td>
                                      <td>{money(inv.totalTtc, inv.currencyCode || cur)}</td>
                                      <td>{money(n(inv.paidAmount), inv.currencyCode || cur)} / solde {money(invBalance, inv.currencyCode || cur)}</td>
                                      <td><span className={`chip ${inv.status === "paid" ? "emerald" : inv.status === "cancelled" ? "rose" : "amber"}`}>{inv.status}</span></td>
                                      <td>
                                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                          <button className="link" onClick={() => openPreview(inv.id)}><Icon name="eye" /> Aperçu</button>
                                          {canPayInv && <button className="link link-success" disabled={busy === inv.id} onClick={() => setInvoicePayModal({ invoice: inv, po: d })}>Régler</button>}
                                          {canMutate && can("update-batipro") && inv.status !== "cancelled" && n(inv.paidAmount) > 0 && <button className="link link-danger" disabled={busy === inv.id} onClick={() => setCancelPayDoc({ doc: inv, po: d })}>Annuler le règlement</button>}
                                          {inv.attachedFileKey && (
                                            <button className="link" onClick={() => setAttachModal({ id: inv.id })}>
                                              <Icon name="eye" /> Voir photo
                                            </button>
                                          )}
                                          {canMutate && can("update-batipro") && (
                                            <button className="link" disabled={busy === inv.id} onClick={() => triggerAttach(inv, d)}>
                                              <Icon name="camera" /> {inv.attachedFileKey ? "Reprendre photo" : "Photo"}
                                            </button>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
                </React.Fragment>
                );
              })}
          </tbody>
        </table>
      </div>

      {(modal?.kind === "new" || modal?.kind === "edit") && (
        <BonCommandeEditorModal
          docId={modal.kind === "edit" ? modal.id : null}
          projectId={projectId}
          currencyId={selected?.currencyId}
          currencyCode={cur}
          materials={materials}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
      {cancelPayDoc && (
        <ExpenseConfirmModal
          title={`Annuler le règlement ${cancelPayDoc.doc.number || `#${cancelPayDoc.doc.id}`}`}
          message="Le dernier règlement sera annulé et son écriture comptable contre-passée. Indiquez le motif."
          confirmLabel="Annuler le règlement" danger reasonRequired
          onClose={() => setCancelPayDoc(null)}
          onConfirm={async (reason) => {
            const r = await api.cancelDocumentPayment(cancelPayDoc.doc.id, reason);
            const po = cancelPayDoc.po;
            setCancelPayDoc(null);
            setNotice(`Règlement annulé. Solde : ${money(r.balance, cancelPayDoc.doc.currencyCode || cur)}.`);
            if (po) loadPoInvoices(po.id);
            load();
          }}
        />
      )}
      {payModal && (
        <PaymentModal
          projectId={projectId}
          balance={Math.max(0, n(payModal.totalTtc) - n(payModal.paidAmount))}
          currencyCode={payModal.currencyCode || cur}
          currencyId={payModal.currencyId}
          projectCurrencyId={selected?.currencyId}
          projectCurrencyCode={cur}
          onClose={() => setPayModal(null)}
          onConfirm={confirmPay}
        />
      )}
      {fxModal && (
        <FxRateModal
          doc={fxModal}
          projectCurrencyId={selected?.currencyId}
          projectCurrencyCode={cur}
          onClose={() => setFxModal(null)}
          onSaved={(r) => {
            setFxModal(null);
            setNotice(r?.paid_fx_rate_missing ? "Taux enregistré. Les règlements déjà faits n'ont pas de contre-valeur : indiquez leur taux pour calculer l'écart de change." : "Taux enregistré.");
            load();
          }}
        />
      )}
      {confirmModal && (
        <ConfirmPoModal
          doc={confirmModal}
          projectCurrencyId={selected?.currencyId}
          projectCurrencyCode={cur}
          onClose={() => setConfirmModal(null)}
          onConfirm={confirmDoc}
        />
      )}
      {receiveModal && (
        <ReceivePoModal
          doc={receiveModal}
          currencyCode={receiveModal.currencyCode || cur}
          onClose={() => setReceiveModal(null)}
          onConfirm={receiveDoc}
        />
      )}
      {invoiceModal && (
        <PoInvoiceModal
          po={invoiceModal.po}
          remaining={invoiceModal.remaining}
          currencyCode={invoiceModal.po.currencyCode || cur}
          onClose={() => setInvoiceModal(null)}
          onConfirm={confirmCreatePoInvoice}
        />
      )}
      {invoicePayModal && (
        <PaymentModal
          projectId={projectId}
          balance={Math.max(0, n(invoicePayModal.invoice.totalTtc) - n(invoicePayModal.invoice.paidAmount))}
          currencyCode={invoicePayModal.invoice.currencyCode || cur}
          currencyId={invoicePayModal.invoice.currencyId}
          projectCurrencyId={selected?.currencyId}
          projectCurrencyCode={cur}
          onClose={() => setInvoicePayModal(null)}
          onConfirm={confirmPayInvoice}
        />
      )}
      {attachModal && (
        <DocumentAttachmentModal id={attachModal.id} onClose={() => setAttachModal(null)} />
      )}
    </>
  );
}

// Modale de consultation de la photo/scan attachee a une facture fournisseur
// (bouton "Voir photo") — fetch blob authentifie (jamais <img src> direct).
function DocumentAttachmentModal({ id, onClose, title = "Photo de la facture" }) {
  const [src, setSrc] = React.useState(null);
  const [type, setType] = React.useState(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let revoke; let active = true;
    api.documentAttachmentUrl(id).then(({ url, type: t }) => {
      if (!active) { URL.revokeObjectURL(url); return; }
      revoke = url; setSrc(url); setType(t);
    }).catch((err) => setError(err.message || String(err)));
    return () => { active = false; if (revoke) URL.revokeObjectURL(revoke); };
  }, [id]);

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><h2 className="font-display">{title}</h2></div>
          <button className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="modal-body">
          {error ? <p className="error-text">{error}</p> :
            !src ? <p className="muted" style={{ fontSize: 12 }}>Chargement de l'aperçu…</p> :
            type === "application/pdf" ? (
              <embed src={src} type="application/pdf" style={{ width: "100%", height: 480, border: "1px solid var(--ink-200, #cbd5e1)", borderRadius: 8 }} />
            ) : (
              <img src={src} alt="Photo de la facture" style={{ width: "100%", borderRadius: 8, border: "1px solid var(--ink-200, #cbd5e1)" }} />
            )}
        </div>
      </div>
    </div>
  );
}

// Création d'une facture fournisseur (type=invoice, direction=inbound) depuis un BC.
// V1 : facturation par MONTANT global (pas de répartition ligne par ligne) — le mode le
// plus courant fournisseur (facturation échelonnée sans détail par ligne). Pré-rempli
// avec le solde restant à facturer (facturation totale en un clic si rien n'est changé).
function PoInvoiceModal({ po, remaining, currencyCode, onClose, onConfirm }) {
  const [amountTtc, setAmountTtc] = React.useState(remaining);
  const [photo, setPhoto] = React.useState(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const photoInputRef = React.useRef(null);
  const save = async (e) => {
    e.preventDefault();
    if (!(n(amountTtc) > 0)) { setError("Montant invalide."); return; }
    if (n(amountTtc) > remaining + 0.01) { setError(`Le montant dépasse le solde restant à facturer (${money(remaining, currencyCode)}).`); return; }
    setError(""); setBusy(true);
    try { await onConfirm({ amount_ttc: n(amountTtc), photo }); }
    catch (err) { setError(err.message || String(err)); setBusy(false); }
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save}>
        <div className="modal-head">
          <div><h2 className="font-display">Facture fournisseur — BC {po.number || `#${po.id}`}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Reste à facturer</span>
            <input type="text" value={money(remaining, currencyCode)} disabled />
          </label>
          <label className="field">
            <span>Montant de cette facture TTC ({currencyCode || "—"})</span>
            <input type="number" step="0.01" min="0" max={remaining} value={amountTtc} onChange={(e) => setAmountTtc(e.target.value)} autoFocus required />
          </label>
        </div>
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*,application/pdf"
          capture="environment"
          style={{ display: "none" }}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setPhoto(f); }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost" onClick={() => photoInputRef.current?.click()}>
            <Icon name="camera" /> {photo ? "Reprendre la photo" : "Photo de la facture"}
          </button>
          {photo && <span className="chip amber" style={{ fontSize: 12 }}>{photo.name}</span>}
        </div>
        <p className="muted" style={{ fontSize: 12 }}>Une facturation partielle est possible : plusieurs factures peuvent être créées successivement sur ce BC.</p>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy}>{busy ? "Création…" : "Créer la facture"}</button>
        </div>
      </form>
    </div>
  );
}

function BonCommandeEditorModal({ docId, projectId, currencyId, currencyCode, materials, onClose, onSaved }) {
  const [lines, setLines] = React.useState([emptyPoLine()]);
  const [dueDate, setDueDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [phases, setPhases] = React.useState([]);
  const [suppliers, setSuppliers] = React.useState([]);
  const [subcontractors, setSubcontractors] = React.useState([]);
  const [supplierId, setSupplierId] = React.useState("");
  const [subcontractorId, setSubcontractorId] = React.useState("");
  const [status, setStatus] = React.useState("draft");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(!!docId);
  // Scan OCR (pre-remplissage) : le formulaire reste entierement editable ensuite.
  const [scanBusy, setScanBusy] = React.useState(false);
  const [scanPhotoId, setScanPhotoId] = React.useState(null);
  const [scanJustApplied, setScanJustApplied] = React.useState(false);
  const scanInputRef = React.useRef(null);
  const currencies = useCurrencies();
  // Devise héritée du chantier par défaut — modifiable via le picker ci-dessous.
  const [docCurrencyId, setDocCurrencyId] = React.useState(currencyId || "");
  const docCurrencyCode = resolveCurrencyCode(currencies, docCurrencyId) || currencyCode;
  // Taux figé (BC en autre devise que le chantier) — facultatif.
  const [fxRate, setFxRate] = React.useState("");
  const [fxSource, setFxSource] = React.useState("manual");
  const poCurId = Number((lines.find((l) => l.designation.trim()) || lines[0])?.currency_id || docCurrencyId) || 0;
  const poCurCode = resolveCurrencyCode(currencies, poCurId) || docCurrencyCode;
  const poForeign = isForeignCurrency(poCurId, poCurCode, currencyId, currencyCode);
  const poTotalTtc = sumLinesByCurrency(lines, currencies, poCurCode).find((t) => t.code === poCurCode)?.ttc;

  React.useEffect(() => {
    api.phases(projectId).then((p) => setPhases(p || [])).catch(() => setPhases([]));
    api.suppliers().then((s) => setSuppliers(s || [])).catch(() => setSuppliers([]));
    api.subcontractors().then((s) => setSubcontractors(s || [])).catch(() => setSubcontractors([]));
    if (docId) {
      api.getDocument(docId)
        .then((d) => {
          setLines((d.lines || []).length ? d.lines.map((l) => ({ designation: l.designation, quantity: l.quantity, unit_price: l.unitPrice, is_adjustment: n(l.unitPrice) < 0, vat_rate: l.vatRate, phase_id: l.phaseId || "", material_id: l.materialId || "", line_type: l.lineType === "service" || !l.materialId ? "service" : "material", service_category: l.serviceCategory || "", line_note: l.lineNote || "", currency_id: l.currencyId || "" })) : [emptyPoLine()]);
          setDueDate(d.dueDate || "");
          setNotes(d.notes || "");
          setSupplierId(d.supplierId || "");
          setSubcontractorId(d.subcontractorId || "");
          setStatus(d.status || "draft");
          if (d.fxRate != null) { setFxRate(String(d.fxRate)); setFxSource(d.fxRateSource || "manual"); }
        })
        .catch((e) => setError(e.message || String(e)))
        .finally(() => setLoading(false));
      // Document deja cree : retrouve la photo source du scan (traçabilité) en
      // filtrant la galerie du chantier par linkedDocumentId — pas de nouvel
      // endpoint backend necessaire, listPhotos renvoie deja toutes les colonnes.
      api.listPhotos(projectId)
        .then((photos) => {
          const src = (photos || []).find((p) => p.linkedDocumentId === docId);
          if (src) setScanPhotoId(src.id);
        })
        .catch(() => {});
    }
  }, [docId, projectId]);

  const setLine = (i, k, v) => setLines((c) => c.map((l, idx) => (idx === i ? { ...l, [k]: v } : l)));
  const addLine = () => setLines((c) => [...c, emptyPoLine()]);
  const removeLine = (i) => setLines((c) => (c.length > 1 ? c.filter((_, idx) => idx !== i) : c));

  const totalsByCurrency = sumLinesByCurrency(lines, currencies, docCurrencyCode);

  // Upload immediat + OCR best-effort. Pre-remplit les champs EXISTANTS du
  // formulaire (fournisseur/lignes/echeance/notes) qui restent 100% editables
  // ensuite — aucun champ ne devient lecture seule.
  const handleScanFile = async (file) => {
    if (!file) return;
    setError(""); setScanBusy(true); setScanJustApplied(false);
    try {
      const res = await api.ocrScanDocument(projectId, file);
      setScanPhotoId(res?.photoId ?? null);
      const parsed = res?.parsed || {};
      if (parsed.supplierName) {
        const match = suppliers.find((s) => s.name && s.name.trim().toLowerCase() === parsed.supplierName.trim().toLowerCase());
        if (match) setSupplierId(String(match.id));
      }
      if (parsed.date) {
        // JJ/MM/AAAA ou JJ-MM-AAAA -> input date (AAAA-MM-JJ)
        const m = parsed.date.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
        if (m) {
          const [, d, mo, y] = m;
          const yyyy = y.length === 2 ? `20${y}` : y;
          setDueDate(`${yyyy}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`);
        }
      }
      const noteBits = [];
      if (parsed.documentNumber) noteBits.push(`N° document fournisseur : ${parsed.documentNumber}`);
      if (parsed.totalHt != null) noteBits.push(`Total HT scanné : ${parsed.totalHt}`);
      if (parsed.totalTtc != null) noteBits.push(`Total TTC scanné : ${parsed.totalTtc}`);
      if (noteBits.length) setNotes((c) => (c ? `${c}\n${noteBits.join(" — ")}` : noteBits.join(" — ")));
      if (Array.isArray(parsed.lines) && parsed.lines.length) {
        setLines(parsed.lines.map((l) => ({
          designation: l.designation || "",
          quantity: l.quantity ?? 1,
          unit_price: l.unitPrice ?? 0,
          vat_rate: 0,
          phase_id: "",
          material_id: "",
          line_type: "material",
          service_category: "",
          line_note: "",
          currency_id: "",
        })));
      }
      setScanJustApplied(true);
    } catch (err) { setError(err.message || String(err)); }
    finally { setScanBusy(false); }
  };

  const save = async () => {
    setError("");
    const clean = lines.filter((l) => l.designation.trim());
    if (!clean.length) { setError("Ajoutez au moins une ligne."); return; }
    if (clean.some((l) => n(l.unit_price) < 0 && !l.is_adjustment)) { setError("Un prix négatif n'est permis que pour une ligne cochée « Remise / ajustement »."); return; }
    if (clean.some((l) => n(l.quantity) < 0)) { setError("La quantité ne peut pas être négative."); return; }
    if (sumLinesByCurrency(clean, currencies, docCurrencyCode).some((t) => t.ht < 0 || t.ttc < 0)) { setError("Le total ne peut pas être négatif : les remises dépassent le montant des lignes."); return; }
    // Un BC = une seule devise (règlement/comptabilisation mono-devise). Si toutes
    // les lignes sont dans une autre devise que le chantier (ex. FC), le BC prend
    // cette devise ; sinon son total ignorerait ces lignes (0 $).
    const lineCurrencies = [...new Set(clean.map((l) => Number(l.currency_id || docCurrencyId) || 0))];
    if (lineCurrencies.length > 1) {
      setError("Un bon de commande ne peut contenir qu'une seule devise. Faites un bon par devise (ex. un bon en $ et un bon en FC).");
      return;
    }
    const poCurrencyId = lineCurrencies[0] || (docCurrencyId ? Number(docCurrencyId) : undefined);
    setBusy(true);
    try {
      const payload = {
        project_id: projectId,
        type: "purchase_order",
        currency_id: poCurrencyId || undefined,
        supplier_id: supplierId ? Number(supplierId) : undefined,
        subcontractor_id: subcontractorId ? Number(subcontractorId) : undefined,
        due_date: dueDate || undefined,
        notes: notes.trim() || undefined,
        // Statut derive (confirmed/received...) : non modifiable ici, donc non envoye.
        ...(docId ? (PO_STATUS_MANUAL_LABEL[status] ? { status } : {}) : { sourcePhotoId: scanPhotoId || undefined }),
        ...(poForeign && n(fxRate) > 0 ? { fx_rate: n(fxRate), fx_rate_source: fxSource } : {}),
        lines: clean.map((l) => ({
          designation: l.designation.trim(),
          quantity: n(l.quantity),
          unit_price: n(l.unit_price),
          ...(l.is_adjustment ? { is_adjustment: true } : {}),
          vat_rate: n(l.vat_rate),
          phase_id: l.phase_id ? Number(l.phase_id) : undefined,
          line_type: l.line_type === "service" ? "service" : "material",
          ...(l.line_type === "service" ? { service_category: l.service_category || "other" } : { material_id: l.material_id ? Number(l.material_id) : undefined }),
          ...(l.line_note && l.line_note.trim() ? { line_note: l.line_note.trim() } : {}),
          currency_id: l.currency_id ? Number(l.currency_id) : undefined,
        })),
      };
      docId ? await api.updateDocument(docId, payload) : await api.createDocument(payload);
      onSaved();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: scanPhotoId ? 1040 : 720 }}>
        <div className="modal-head">
          <div><h2 className="font-display">{docId ? "Modifier le bon de commande" : "Nouveau bon de commande"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        {loading ? <p className="muted">Chargement…</p> : (
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start", minWidth: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: "1 1 480px", minWidth: 0 }}>
            {!docId && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <input
                  ref={scanInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  capture="environment"
                  style={{ display: "none" }}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handleScanFile(f); }}
                />
                <button type="button" className="btn btn-ghost" disabled={scanBusy} onClick={() => scanInputRef.current?.click()}>
                  <Icon name={scanBusy ? "loader" : "camera"} /> {scanBusy ? "Analyse du document…" : "Scanner un document"}
                </button>
                {scanJustApplied && (
                  <span className="chip amber" style={{ fontSize: 12 }}>Champs extraits automatiquement — vérifiez avant d'enregistrer</span>
                )}
              </div>
            )}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <label className="field" style={{ flex: 1, minWidth: 200 }}>
                <span>Fournisseur</span>
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">—</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="field" style={{ flex: 1, minWidth: 200 }}>
                <span>Sous-traitant</span>
                <select value={subcontractorId} onChange={(e) => setSubcontractorId(e.target.value)}>
                  <option value="">—</option>
                  {subcontractors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {lines.map((l, i) => (
                <div key={i} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 8, position: "relative" }}>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Supprimer la ligne"
                    style={{ position: "absolute", top: 6, right: 6, color: "var(--rose-600, #b91c1c)" }}
                    onClick={() => removeLine(i)}
                  >
                    <Icon name="x" />
                  </button>
                  <label className="field" style={{ paddingRight: 28 }}>
                    <span>Désignation</span>
                    <input
                      value={l.designation}
                      onChange={(e) => {
                        const v = e.target.value;
                        const match = (materials || []).find((m) => m.name.trim().toLowerCase() === v.trim().toLowerCase());
                        setLines((c) => c.map((line, idx) => (idx === i ? { ...line, designation: v, material_id: line.line_type === "service" ? "" : (match ? match.id : "") } : line)));
                      }}
                      list="batipro-materials-list"
                      placeholder={l.line_type === "service" ? "Libellé court (dates, taux, n° de facture : voir Note)" : "Matériau… (tapez pour retrouver un article)"}
                    />
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <label className="field" style={{ flex: "1 1 90px", minWidth: 90 }}>
                      <span>Qté</span>
                      <input type="number" min="0" step="any" value={l.quantity} onChange={(e) => setLine(i, "quantity", e.target.value)} />
                    </label>
                    <label className="field" style={{ flex: "1 1 110px", minWidth: 110 }}>
                      <span>P.U.</span>
                      <input type="number" min={l.is_adjustment ? undefined : "0"} step="any" value={l.unit_price} onChange={(e) => setLine(i, "unit_price", e.target.value)} />
                    </label>
                    <label className="field" style={{ flex: "1 1 150px", minWidth: 150, flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <input type="checkbox" checked={!!l.is_adjustment} onChange={(e) => setLine(i, "is_adjustment", e.target.checked)} />
                      <span>Remise / ajustement</span>
                    </label>
                    <label className="field" style={{ flex: "1 1 90px", minWidth: 90 }}>
                      <span>TVA %</span>
                      <input type="number" min="0" max="100" step="any" value={l.vat_rate} onChange={(e) => setLine(i, "vat_rate", e.target.value)} />
                    </label>
                    <label className="field" style={{ flex: "1 1 130px", minWidth: 130 }}>
                      <span>Devise</span>
                      <CurrencyPicker value={l.currency_id || docCurrencyId} onChange={(id) => setLine(i, "currency_id", id)} currencies={currencies} />
                    </label>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <label className="field" style={{ flex: "1 1 160px", minWidth: 160 }}>
                      <span>Phase</span>
                      <select value={l.phase_id} onChange={(e) => setLine(i, "phase_id", e.target.value)}>
                        <option value="">—</option>
                        {phases.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                      </select>
                    </label>
                    {l.line_type === "service" ? (
                      <label className="field" style={{ flex: "1 1 160px", minWidth: 160 }}>
                        <span>Catégorie de dépense</span>
                        <select value={l.service_category || "other"} onChange={(e) => setLine(i, "service_category", e.target.value)}>
                          {PO_SERVICE_CATEGORIES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                        </select>
                      </label>
                    ) : (
                      <label className="field" style={{ flex: "1 1 160px", minWidth: 160 }}>
                        <span>Matériau suivi en stock</span>
                        <select value={l.material_id} onChange={(e) => setLine(i, "material_id", e.target.value)}>
                          <option value="">— (nouveau matériau selon la désignation)</option>
                          {(materials || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                  <label className="field">
                    <span>Note de ligne (dates, taux, n° de facture)</span>
                    <input value={l.line_note || ""} maxLength={500} onChange={(e) => setLine(i, "line_note", e.target.value)} />
                  </label>
                </div>
              ))}
              <datalist id="batipro-materials-list">
                {(materials || []).map((m) => <option key={m.id} value={m.name} />)}
              </datalist>
            </div>
            <button type="button" className="btn btn-ghost" onClick={addLine}>+ Ajouter une ligne</button>

            <div className="card pad" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>Total HT</span><strong>{moneyByCurrencyList(totalsByCurrency, "ht")}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>TVA</span><strong>{moneyByCurrencyList(totalsByCurrency, "vat")}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16 }}><span>Total TTC</span><strong>{moneyByCurrencyList(totalsByCurrency, "ttc")}</strong></div>
            </div>
            {totalsByCurrency.length > 1 && (
              <div style={{ fontSize: 12, color: "var(--amber-700, #b45309)" }}>Ce document mélange plusieurs devises : la comptabilisation (règlement) ne sera pas possible tant qu'il n'y a pas une seule devise.</div>
            )}

            {poForeign && totalsByCurrency.length <= 1 && (
              <FxRateField
                optional
                projectCurrencyId={currencyId} projectCurrencyCode={currencyCode}
                docCurrencyId={poCurId} docCurrencyCode={poCurCode}
                value={fxRate}
                onChange={(v, src) => { setFxRate(v); setFxSource(src || "manual"); }}
                amount={poTotalTtc}
              />
            )}

            <label className="field"><span>Échéance / livraison prévue</span><input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
            {docId && !PO_STATUS_MANUAL_LABEL[status] && (
              <label className="field">
                <span>Statut</span>
                <input value={PO_STATUS_LABEL[status] || status} readOnly disabled />
              </label>
            )}
            {docId && PO_STATUS_MANUAL_LABEL[status] && (
              <label className="field">
                <span>Statut</span>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  {Object.entries(PO_STATUS_MANUAL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            )}
            <label className="field"><span>Notes</span><textarea value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 60 }} placeholder="Précisions…" /></label>

            {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
            <button className="btn btn-amber grad-amber" disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer le bon de commande"}</button>
          </div>
          {scanPhotoId != null && (
            <div style={{ flex: "1 1 260px", minWidth: 220, maxWidth: 320 }}>
              <p className="eyebrow" style={{ marginBottom: 6 }}>Document scanné</p>
              <ScanSourcePreview photoId={scanPhotoId} />
            </div>
          )}
          </div>
        )}
      </div>
    </div>
  );
}

// Confirmation fournisseur d'un BC envoyé (sent -> confirmed). Champs facultatifs.
function ConfirmPoModal({ doc, projectCurrencyId, projectCurrencyCode, onClose, onConfirm }) {
  const [supplierReference, setSupplierReference] = React.useState("");
  const [expectedDeliveryDate, setExpectedDeliveryDate] = React.useState("");
  const [fxRate, setFxRate] = React.useState(doc.fxRate != null ? String(doc.fxRate) : "");
  const [fxSource, setFxSource] = React.useState(doc.fxRateSource || "manual");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const foreign = isForeignCurrency(doc.currencyId, doc.currencyCode, projectCurrencyId, projectCurrencyCode);
  const save = async (e) => {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      await onConfirm({
        supplier_reference: supplierReference.trim() || undefined,
        expected_delivery_date: expectedDeliveryDate || undefined,
        ...(foreign && n(fxRate) > 0 ? { fx_rate: n(fxRate), fx_rate_source: fxSource } : {}),
      });
    } catch (err) { setError(err.message || String(err)); setBusy(false); }
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save}>
        <div className="modal-head">
          <div><h2 className="font-display">Confirmer le bon de commande {doc.number || `#${doc.id}`}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Référence fournisseur (facultatif)</span>
            <input value={supplierReference} onChange={(e) => setSupplierReference(e.target.value)} placeholder="N° de commande côté fournisseur…" />
          </label>
          <label className="field">
            <span>Livraison prévue (facultatif)</span>
            <input type="date" value={expectedDeliveryDate} onChange={(e) => setExpectedDeliveryDate(e.target.value)} />
          </label>
          {foreign && (
            <FxRateField
              optional
              projectCurrencyId={projectCurrencyId} projectCurrencyCode={projectCurrencyCode}
              docCurrencyId={doc.currencyId} docCurrencyCode={doc.currencyCode}
              value={fxRate}
              onChange={(v, src) => { setFxRate(v); setFxSource(src || "manual"); }}
              amount={n(doc.totalTtc)}
            />
          )}
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy}>{busy ? "Confirmation…" : "Confirmer"}</button>
        </div>
      </form>
    </div>
  );
}

// Réception (partielle ou totale) d'un BC — une ligne par article suivi en
// stock (material_id). Les lignes sans material_id (main d'œuvre/prestation)
// sont satisfaites automatiquement côté backend, affichées en lecture seule ici.
function ReceivePoModal({ doc, currencyCode, onClose, onConfirm }) {
  const isNarrow = useIsMobile(640);
  const [lines, setLines] = React.useState([]);
  const [untrackedCount, setUntrackedCount] = React.useState(0);
  const [receipts, setReceipts] = React.useState([]);
  const [receivedDate, setReceivedDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [cancellingId, setCancellingId] = React.useState(null);
  const [photos, setPhotos] = React.useState([]);
  const [existingPhotos, setExistingPhotos] = React.useState([]);
  const [uploadingPhotos, setUploadingPhotos] = React.useState(false);
  const receptionPhotoInputRef = React.useRef(null);

  const reload = React.useCallback(() => {
    let active = true;
    setLoading(true);
    Promise.all([api.getDocument(doc.id), api.stockMovements(doc.projectId), api.listPhotos(doc.projectId, { linkedDocumentId: doc.id })])
      .then(([full, movements, docPhotos]) => {
        if (!active) return;
        const all = full.lines || [];
        const tracked = all.filter((l) => l.materialId != null);
        setUntrackedCount(all.length - tracked.length);
        setLines(tracked.map((l) => {
          const ordered = n(l.quantity);
          const received = n(l.receivedQuantity);
          const remaining = Math.max(0, ordered - received);
          return { id: l.id, designation: l.designation, ordered, received, remaining, input: remaining };
        }));
        setReceipts((movements || []).filter((m) => m.documentId === doc.id && m.movementType === "reception"));
        setExistingPhotos((docPhotos || []).filter((p) => p.kind === "reception"));
      })
      .catch((err) => setError(err.message || String(err)))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [doc.id, doc.projectId]);

  React.useEffect(() => reload(), [reload]);

  const setInput = (lineId, v) => setLines((c) => c.map((l) => (l.id === lineId ? { ...l, input: v } : l)));
  const receiveAll = () => setLines((c) => c.map((l) => ({ ...l, input: l.remaining })));

  const addPhotos = (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setPhotos((c) => [...c, ...files]);
  };
  const removePhoto = (idx) => setPhotos((c) => c.filter((_, i) => i !== idx));

  const cancelOne = async (movementId) => {
    setError("");
    setCancellingId(movementId);
    try { await api.cancelReceipt(doc.id, movementId); reload(); }
    catch (err) { setError(err.message || String(err)); }
    finally { setCancellingId(null); }
  };

  const save = async () => {
    setError("");
    const payload = {
      lines: lines
        .filter((l) => n(l.input) > 0)
        .map((l) => ({ line_id: l.id, quantity: n(l.input) })),
      note: note.trim() || undefined,
      received_date: receivedDate || undefined,
    };
    if (!payload.lines.length) { setError("Saisissez au moins une quantité reçue."); return; }
    setBusy(true);
    try {
      await onConfirm(payload);
      if (photos.length) {
        setUploadingPhotos(true);
        for (const file of photos) {
          await api.uploadPhoto(doc.projectId, file, { takenAt: receivedDate, kind: "reception", linkedDocumentId: doc.id });
        }
        setUploadingPhotos(false);
      }
    }
    catch (err) { setError(err.message || String(err)); setBusy(false); setUploadingPhotos(false); }
  };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 720 }}>
        <div className="modal-head">
          <div><h2 className="font-display">Réceptionner le bon de commande {doc.number || `#${doc.id}`}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        {loading ? <p className="muted">Chargement…</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
            {!lines.length ? (
              <p className="muted">Aucun article suivi en stock sur ce bon de commande.</p>
            ) : (
              <>
                <button type="button" className="link" style={{ alignSelf: "flex-start" }} onClick={receiveAll}>Tout réceptionner</button>

                {isNarrow ? (
                  // Mobile (<640px) : cartes empilées plutôt qu'un tableau à colonnes numériques qui déborderait.
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {lines.map((l) => (
                      <div key={l.id} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <strong>{l.designation}</strong>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--ink-500)" }}>
                          <span>Commandé : {l.ordered}</span><span>Déjà reçu : {l.received}</span><span>Reste : {l.remaining}</span>
                        </div>
                        <label className="field">
                          <span>Reçu maintenant</span>
                          <input type="number" min="0" max={l.remaining} step="any" value={l.input}
                            onChange={(e) => setInput(l.id, e.target.value)} />
                        </label>
                      </div>
                    ))}
                  </div>
                ) : (
                  // Desktop/tablette : tableau avec scroll horizontal tactile (cf. fix cbecb119, min-width:0 sur les parents flex).
                  <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch", minWidth: 0 }}>
                    <table style={{ width: "100%", minWidth: 520, borderCollapse: "collapse", fontSize: 13 }}>
                      <thead>
                        <tr style={{ textAlign: "left", color: "var(--ink-500)" }}>
                          <th style={{ padding: "6px" }}>Désignation</th>
                          <th style={{ padding: "6px" }}>Commandé</th>
                          <th style={{ padding: "6px" }}>Déjà reçu</th>
                          <th style={{ padding: "6px" }}>Reste</th>
                          <th style={{ padding: "6px" }}>Reçu maintenant</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l) => (
                          <tr key={l.id}>
                            <td style={{ padding: "3px 6px" }}>{l.designation}</td>
                            <td style={{ padding: "3px 6px" }}>{l.ordered}</td>
                            <td style={{ padding: "3px 6px" }}>{l.received}</td>
                            <td style={{ padding: "3px 6px" }}>{l.remaining}</td>
                            <td style={{ padding: "3px 6px" }}>
                              <input type="number" min="0" max={l.remaining} step="any" value={l.input}
                                onChange={(e) => setInput(l.id, e.target.value)} style={{ width: 90 }} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {untrackedCount > 0 && (
                  <p className="muted" style={{ fontSize: 12 }}>
                    {untrackedCount} ligne(s) de main d'œuvre / prestation (sans matériau suivi en stock) — satisfaites automatiquement, aucune saisie requise.
                  </p>
                )}
              </>
            )}

            {receipts.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Réceptions enregistrées</span>
                {receipts.map((r) => (
                  <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, gap: 8, padding: "4px 0", borderBottom: "1px solid var(--ink-100, #e2e8f0)" }}>
                    <span>{r.materialName || "—"} · {r.quantity}{r.materialUnit ? ` ${r.materialUnit}` : ""}{r.createdAt ? ` · ${new Date(r.createdAt).toLocaleDateString("fr-FR")}` : ""}</span>
                    <button type="button" className="link link-danger"
                      disabled={cancellingId === r.id} onClick={() => cancelOne(r.id)}>
                      {cancellingId === r.id ? "Annulation…" : "Annuler"}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <label className="field" style={{ flex: "1 1 200px" }}>
                <span>Date de réception</span>
                <input type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} />
              </label>
            </div>
            <label className="field"><span>Note</span><textarea value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 60 }} placeholder="Précisions sur la réception…" /></label>

            <input
              ref={receptionPhotoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              style={{ display: "none" }}
              onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }}
            />
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-ghost" onClick={() => receptionPhotoInputRef.current?.click()}>
                <Icon name="camera" /> Photos de la réception
              </button>
              <span className="muted" style={{ fontSize: 12 }}>Optionnel, plusieurs possibles</span>
            </div>
            {photos.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {photos.map((f, idx) => (
                  <div key={idx} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, background: "var(--ink-50)", borderRadius: 6, padding: "4px 8px" }}>
                    <span>{f.name}</span>
                    <button type="button" className="icon-btn" onClick={() => removePhoto(idx)}><Icon name="x" /></button>
                  </div>
                ))}
              </div>
            )}
            {existingPhotos.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Photos déjà jointes</span>
                <div className="photo-grid">
                  {existingPhotos.map((p) => <PhotoThumb key={p.id} photo={p} onOpen={() => {}} />)}
                </div>
              </div>
            )}

            {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
              <button className="btn btn-amber grad-amber" disabled={busy || !lines.length} onClick={save}>{uploadingPhotos ? "Envoi des photos…" : busy ? "Enregistrement…" : "Enregistrer la réception"}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Apercu du document source (photo/PDF scanné) — meme helper que la galerie
// Photos (api.photoBlobUrl : fetch blob authentifié, jamais <img src> direct
// vers l'API). Consultable pendant la saisie ET, via ce meme composant, dans
// la fiche du document une fois créé.
function ScanSourcePreview({ photoId }) {
  const [src, setSrc] = React.useState(null);
  const [type, setType] = React.useState(null);
  React.useEffect(() => {
    let revoke; let active = true;
    api.photoBlobUrl(photoId).then(({ url, type: t }) => {
      if (!active) { URL.revokeObjectURL(url); return; }
      revoke = url; setSrc(url); setType(t);
    }).catch(() => {});
    return () => { active = false; if (revoke) URL.revokeObjectURL(revoke); };
  }, [photoId]);

  if (!src) return <p className="muted" style={{ fontSize: 12 }}>Chargement de l'aperçu…</p>;
  if (type === "application/pdf") {
    return <embed src={src} type="application/pdf" style={{ width: "100%", height: 360, border: "1px solid var(--ink-200, #cbd5e1)", borderRadius: 8 }} />;
  }
  return <img src={src} alt="Document scanné" style={{ width: "100%", borderRadius: 8, border: "1px solid var(--ink-200, #cbd5e1)" }} />;
}

/* ── Situations de travaux (Phase 3 — documentaire, type=situation) ───────
   Nouveau : décompte périodique d'avancement branché sur les PHASES du chantier,
   sur le socle batipro_documents (type=situation). COEXISTE avec l'onglet legacy
   "Situations & avenants" (table batipro_situations) — aucun des deux ne casse
   l'autre. Montant de période calculé serveur = marché_phase × (Δ avancement). */
const SIT_DOC_STATUS_TONE = { draft: "ink", submitted: "amber", validated: "emerald", invoiced: "emerald" };
const SIT_DOC_STATUS_LABEL = { draft: "Brouillon", submitted: "Soumise", validated: "Validée", invoiced: "Facturée" };

function SituationsTravaux({ projects, canMutate, fixedProjectId }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [docs, setDocs] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(false);
  const [error, setError] = React.useState("");

  const selected = projects.find((p) => p.id === projectId);
  const cur = selected?.currencyCode;

  const load = React.useCallback(() => {
    if (!projectId) { setDocs([]); setLoading(false); return; }
    setLoading(true);
    api.documents(projectId, "situation")
      .then((d) => setDocs(d || []))
      .catch(() => setDocs([]))
      .finally(() => setLoading(false));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const openPreview = async (id) => {
    try { const { url } = await api.documentHtmlUrl(id); window.open(url, "_blank", "noopener"); }
    catch (err) { setError(err.message || String(err)); }
  };
  const removeDoc = async (id) => {
    if (!window.confirm("Supprimer cette situation de travaux ?")) return;
    try { await api.deleteDocument(id); load(); }
    catch (err) { setError(err.message || String(err)); }
  };

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Documents</p><h2 className="title font-display">Situations de travaux</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!fixedProjectId && (
            <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro") || !projectId} onClick={() => setModal(true)}><Icon name="filePlus" /> Nouvelle situation</button>
        </div>
      </div>

      {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, marginBottom: 8 }}>{error}</div>}

      <div className="card table-card">
        <table className="bp card-table">
          <thead><tr><th>Numéro</th><th>Période</th><th>Émise le</th><th>Montant période TTC</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={6} className="muted">Chargement…</td></tr> :
              !docs.length ? <tr><td colSpan={6} className="muted">Aucune situation de travaux pour ce chantier.</td></tr> :
              docs.map((d) => (
                <tr key={d.id}>
                  <td data-label="Numéro" style={{ fontWeight: 500 }}>{d.number || `#${d.id}`}</td>
                  <td data-label="Période" style={{ color: "var(--ink-500)" }}>{(d.notes && /Période\s*:\s*([^\n]+)/.exec(d.notes)?.[1]) || "—"}</td>
                  <td data-label="Émise le" style={{ color: "var(--ink-500)" }}>{d.issueDate || (d.createdAt ? String(d.createdAt).slice(0, 10) : "—")}</td>
                  <td data-label="Montant période TTC">{money(d.totalTtc, d.currencyCode || cur)}</td>
                  <td data-label="Statut"><span className={`chip ${SIT_DOC_STATUS_TONE[d.status] || "ink"}`}>{SIT_DOC_STATUS_LABEL[d.status] || d.status}</span></td>
                  <td data-label="">
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button className="link" onClick={() => openPreview(d.id)}><Icon name="eye" /> Aperçu</button>
                      {canMutate && can("delete-batipro") && <button className="link link-danger" onClick={() => removeDoc(d.id)}>Suppr.</button>}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {modal && (
        <SituationTravauxEditorModal
          projectId={projectId}
          currencyId={selected?.currencyId}
          currencyCode={cur}
          onClose={() => setModal(false)}
          onSaved={() => { setModal(false); load(); }}
        />
      )}
    </>
  );
}

/* ── Factures (Phase 4 — type=invoice, compta ledger) ─────────────────────
   Génération depuis une situation VALIDÉE, émission (= comptabilisation ledger
   via postByRules, idempotent), suivi paiement/solde. Montants + devise DB. */
const INV_STATUS_TONE = { draft: "ink", issued: "amber", paid: "emerald", cancelled: "rose" };
const INV_STATUS_LABEL = { draft: "Brouillon", issued: "Émise", paid: "Payée", cancelled: "Annulée" };

function Factures({ projects, canMutate, fixedProjectId }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [invoices, setInvoices] = React.useState([]);
  const [situations, setSituations] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(0);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [payModal, setPayModal] = React.useState(null);
  const [ratesDocId, setRatesDocId] = React.useState(null);

  const selected = projects.find((p) => p.id === projectId);
  const cur = selected?.currencyCode;

  const load = React.useCallback(() => {
    if (!projectId) { setInvoices([]); setSituations([]); setLoading(false); return; }
    setLoading(true);
    Promise.all([
      api.invoices(projectId).catch(() => []),
      api.documents(projectId, "situation").catch(() => []),
    ])
      .then(([inv, sit]) => {
        setInvoices(inv || []);
        // Seules les situations VALIDÉES (pas encore facturées) sont facturables.
        setSituations((sit || []).filter((s) => s.status === "validated"));
      })
      .finally(() => setLoading(false));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const openPreview = async (id) => {
    try { const { url } = await api.documentHtmlUrl(id); window.open(url, "_blank", "noopener"); }
    catch (err) { setError(err.message || String(err)); }
  };

  const generateFrom = async (situationId) => {
    setError(""); setNotice(""); setBusy(situationId);
    try { await api.createInvoiceFromSituation(situationId); setNotice("Facture générée (brouillon)."); load(); }
    catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  const issue = async (id) => {
    if (!window.confirm("Émettre et comptabiliser cette facture ? Une écriture comptable sera créée.")) return;
    setError(""); setNotice(""); setBusy(id);
    try {
      const r = await api.issueInvoice(id);
      setNotice(r?.deferred
        ? "Facture émise. Écriture comptable EN ATTENTE d'approbation (gate)."
        : `Facture émise et comptabilisée${r?.ledger_entry_id ? ` (écriture #${r.ledger_entry_id})` : ""}.`);
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  const pay = (d) => setPayModal(d);
  const confirmPay = async (amount, fxRate, _fxSource, source) => {
    const d = payModal;
    setError(""); setNotice(""); setBusy(d.id); setPayModal(null);
    try {
      const r = await api.recordPayment(d.id, amount, fxRate, source);
      setNotice(`Règlement enregistré. Solde : ${money(r.balance, d.currencyCode || cur)}.`);
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(0); }
  };

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Documents</p><h2 className="title font-display">Factures</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!fixedProjectId && (
            <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
      </div>

      {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, marginBottom: 8 }}>{error}</div>}
      {notice && <div style={{ color: "var(--emerald-600, #047857)", fontSize: 13, marginBottom: 8 }}>{notice}</div>}

      {canMutate && can("create-batipro") && situations.length > 0 && (
        <div className="card pad" style={{ marginBottom: 12 }}>
          <div className="kpi-label" style={{ marginBottom: 6 }}>Situations validées à facturer</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {situations.map((s) => (
              <button key={s.id} className="btn btn-amber grad-amber" disabled={busy === s.id} onClick={() => generateFrom(s.id)}>
                <Icon name="filePlus" /> {s.number || `#${s.id}`} — {money(s.totalTtc, s.currencyCode || cur)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card table-card" style={{ overflowX: "auto" }}>
        <table className="bp card-table">
          <thead><tr><th>Numéro</th><th>Émise le</th><th>Total TTC</th><th>Réglé</th><th>Solde</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={7} className="muted">Chargement…</td></tr> :
              !invoices.length ? <tr><td colSpan={7} className="muted">Aucune facture pour ce chantier.</td></tr> :
              invoices.map((d) => {
                const balance = Math.max(0, n(d.totalTtc) - n(d.paidAmount));
                return (
                  <tr key={d.id}>
                    <td data-label="Numéro" style={{ fontWeight: 500 }}>{d.number || `#${d.id}`}</td>
                    <td data-label="Émise le" style={{ color: "var(--ink-500)" }}>{d.issueDate || (d.createdAt ? String(d.createdAt).slice(0, 10) : "—")}</td>
                    <td data-label="Total TTC">{money(d.totalTtc, d.currencyCode || cur)}</td>
                    <td data-label="Réglé">{money(d.paidAmount, d.currencyCode || cur)}</td>
                    <td data-label="Solde">{money(balance, d.currencyCode || cur)}</td>
                    <td data-label="Statut"><span className={`chip ${INV_STATUS_TONE[d.status] || "ink"}`}>{INV_STATUS_LABEL[d.status] || d.status}</span></td>
                    <td data-label="">
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button className="link" onClick={() => openPreview(d.id)}><Icon name="eye" /> Aperçu</button>
                        {canMutate && can("update-batipro") && d.status === "draft" && (
                          <button className="link link-accent" disabled={busy === d.id} onClick={() => issue(d.id)}>Émettre / Comptabiliser</button>
                        )}
                        {canMutate && can("update-batipro") && (d.status === "issued") && (
                          <button className="link link-success" disabled={busy === d.id} onClick={() => pay(d)}>Encaisser</button>
                        )}
                        {canMutate && can("update-batipro") && <button className="link" onClick={() => setRatesDocId(d.id)}>Taux de change</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {payModal && (
        <PaymentModal
          projectId={projectId}
          balance={Math.max(0, n(payModal.totalTtc) - n(payModal.paidAmount))}
          currencyCode={payModal.currencyCode || cur}
          currencyId={payModal.currencyId}
          projectCurrencyId={selected?.currencyId}
          projectCurrencyCode={cur}
          onClose={() => setPayModal(null)}
          onConfirm={confirmPay}
        />
      )}
      {ratesDocId && (
        <CurrencyRatesModal docId={ratesDocId} projectCurrencyId={selected?.currencyId} projectCurrencyCode={cur}
          onClose={() => setRatesDocId(null)} onSaved={() => { setRatesDocId(null); load(); }} />
      )}
    </>
  );
}

function SituationTravauxEditorModal({ projectId, currencyId, currencyCode, onClose, onSaved }) {
  const [advancement, setAdvancement] = React.useState(null);
  const [rows, setRows] = React.useState([]); // { phase_id, label, contract_amount, previous_progress_pct, progress_pct }
  const [period, setPeriod] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const currencies = useCurrencies();
  // Pas de picker : la devise est pilotée par phase (voir rowCurrencyCode ci-dessous).
  const docCurrencyId = currencyId || "";
  const docCurrencyCode = resolveCurrencyCode(currencies, docCurrencyId) || currencyCode;

  React.useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api.situationsAdvancement(projectId)
      .then((a) => {
        setAdvancement(a);
        setRows((a.phases || []).map((p) => ({
          phase_id: p.phase_id,
          label: p.label,
          contract_amount: p.contract_amount,
          previous_progress_pct: p.previous_progress_pct,
          // Pré-remplit avec le cumul précédent (le gestionnaire relève à la valeur courante).
          progress_pct: p.previous_progress_pct,
          payment_cap: p.payment_cap,
          over_cap: p.over_cap,
          // Devise propre à la phase (hérite de celle du chantier si absente côté API) —
          // affichage lecture seule uniquement, pas de picker éditable sur cet écran.
          currency_id: p.currency_id ?? p.currencyId ?? "",
          currency_code: p.currency_code ?? p.currencyCode ?? null,
        })));
      })
      .catch((e) => setError(e.message || String(e)))
      .finally(() => setLoading(false));
  }, [projectId]);

  const setRow = (i, v) => setRows((c) => c.map((r, idx) => (idx === i ? { ...r, progress_pct: v } : r)));

  // Aperçu du montant de période = marché_phase × (courant − précédent) borné ≥ 0.
  const periodAmount = (r) => Math.max(0, n(r.progress_pct) - n(r.previous_progress_pct)) / 100 * n(r.contract_amount);
  const rowCurrencyCode = (r) => r.currency_code || resolveCurrencyCode(currencies, r.currency_id) || docCurrencyCode;
  // Groupe le montant de période par devise de PHASE (pas un picker éditable ici — la
  // devise suit celle de la phase). Un seul groupe si toutes les phases partagent la
  // même devise (cas normal) → affichage strictement identique à avant.
  const periodTotalsByCurrency = React.useMemo(() => {
    const byCurrency = new Map();
    for (const r of rows) {
      const code = rowCurrencyCode(r);
      byCurrency.set(code, (byCurrency.get(code) || 0) + periodAmount(r));
    }
    return [...byCurrency.entries()].map(([code, ttc]) => ({ code, ttc }));
  }, [rows, currencies, docCurrencyCode]);
  const totalPeriodLabel = periodTotalsByCurrency.length
    ? periodTotalsByCurrency.map((t) => money(t.ttc, t.code)).join(" + ")
    : money(0, docCurrencyCode);

  const save = async () => {
    setError("");
    // Ne garde que les phases avec un avancement en progression (delta > 0).
    const lines = rows
      .filter((r) => n(r.progress_pct) > n(r.previous_progress_pct))
      .map((r) => ({ phase_id: r.phase_id, progress_pct: n(r.progress_pct) }));
    if (!lines.length) { setError("Relevez l'avancement d'au moins une phase (au-dessus du cumul précédent)."); return; }
    setBusy(true);
    try {
      await api.createSituationDocument({
        project_id: projectId,
        period: period.trim() || undefined,
        currency_id: docCurrencyId ? Number(docCurrencyId) : undefined,
        notes: notes.trim() || undefined,
        lines,
      });
      onSaved();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 760 }}>
        <div className="modal-head">
          <div><h2 className="font-display">Nouvelle situation de travaux</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        {loading ? <p className="muted">Chargement…</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <label className="field" style={{ flex: 1, minWidth: 160 }}><span>Période</span><input value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="ex. Juin 2026" /></label>
            </div>

            {!rows.length ? (
              <p className="muted">Ce chantier n'a aucune phase. Ajoutez des phases (onglet Planning) pour établir une situation.</p>
            ) : (
              /* scroll horizontal tactile plutot que flexWrap sur mobile */
              <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
                <table style={{ width: "100%", minWidth: 620, borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: "var(--ink-500)" }}>
                      <th style={{ padding: "6px" }}>Phase</th>
                      <th style={{ padding: "6px" }}>Marché</th>
                      <th style={{ padding: "6px" }}>Cumul préc.</th>
                      <th style={{ padding: "6px" }}>Avanc. cumulé %</th>
                      <th style={{ padding: "6px" }}>Devise</th>
                      <th style={{ padding: "6px" }}>Montant période</th>
                      <th style={{ padding: "6px" }}>Plafond à ce jour</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.phase_id}>
                        <td style={{ padding: "3px 6px" }}>
                          {r.label}
                          {r.over_cap && (
                            <span className="chip rose" style={{ marginLeft: 6 }} title="L'avancement réel dépasse le plafond planifié">⚠ Dépasse le plafond planifié</span>
                          )}
                        </td>
                        <td style={{ padding: "3px 6px", color: "var(--ink-500)" }}>{money(r.contract_amount, rowCurrencyCode(r))}</td>
                        <td style={{ padding: "3px 6px", color: "var(--ink-500)" }}>{n(r.previous_progress_pct).toFixed(2)} %</td>
                        <td style={{ padding: "3px 6px" }}>
                          <input type="number" min={r.previous_progress_pct} max="100" step="any" value={r.progress_pct} onChange={(e) => setRow(i, e.target.value)} style={{ width: 90 }} />
                        </td>
                        {/* Devise pilotée par la phase — lecture seule, pas de picker sur cet écran. */}
                        <td style={{ padding: "3px 6px", color: "var(--ink-500)" }}>{rowCurrencyCode(r)}</td>
                        <td style={{ padding: "3px 6px", fontWeight: 600 }}>{money(periodAmount(r), rowCurrencyCode(r))}</td>
                        <td style={{ padding: "3px 6px", color: r.over_cap ? "var(--rose-700, #be123c)" : "var(--ink-500)" }}>
                          {r.payment_cap != null ? money(r.payment_cap, rowCurrencyCode(r)) : "Aucun plafond"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="card pad" style={{ display: "flex", justifyContent: "space-between", fontSize: 16 }}>
              <span>Montant HT à facturer sur la période</span><strong>{totalPeriodLabel}</strong>
            </div>
            <p className="muted" style={{ fontSize: 11 }}>Le montant définitif (TVA/TTC) est recalculé côté serveur à l'enregistrement, sur la base du marché de chaque phase (devis acceptés du chantier).</p>

            <label className="field"><span>Notes</span><textarea value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 60 }} placeholder="Précisions…" /></label>

            {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
            <button className="btn btn-amber grad-amber" disabled={busy || !rows.length} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer la situation"}</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Photos de chantier (galerie + rapport imprimable) ─────────────────── */
function dateInputValue(v) {
  if (!v) return "";
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
}
function formatDate(v) {
  if (!v) return "—";
  // Date seule (« 2026-12-25 ») ou minuit UTC : afficher le jour saisi, sans décalage de fuseau.
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(s)) return s.slice(0, 10);
  try { return new Date(v).toLocaleDateString("fr-CA"); } catch { return s.slice(0, 10); }
}

function SitePhotos({ projects, tasks, canMutate, fixedProjectId }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [photos, setPhotos] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [modal, setModal] = React.useState(null); // { kind: "upload" | "edit" | "lightbox" | "report", ... }

  const projectTasks = tasks.filter((t) => t.projectId === projectId);

  const load = React.useCallback(() => {
    if (!projectId) { setPhotos([]); setLoading(false); return; }
    setLoading(true);
    api.listPhotos(projectId)
      .then((p) => setPhotos(p || []))
      .catch((e) => { setPhotos([]); setError(e.message || String(e)); })
      .finally(() => setLoading(false));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const removePhoto = async (id) => {
    if (!window.confirm("Retirer cette photo de la galerie ?")) return;
    try { await api.deletePhoto(id); load(); }
    catch (err) { setError(err.message || String(err)); }
  };

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Suivi</p><h2 className="title font-display">Photos de chantier</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {!fixedProjectId && (
            <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <button className="btn btn-ghost" disabled={!projectId} onClick={() => setModal({ kind: "report" })}><Icon name="fileDown" /> Générer un rapport</button>
          <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro") || !projectId} onClick={() => setModal({ kind: "upload" })}><Icon name="camera" /> Ajouter une photo</button>
        </div>
      </div>

      {error && <div className="inline-error">{error}</div>}

      <div className="card pad">
        {loading ? <p className="muted">Chargement…</p> :
          !photos.length ? <p className="muted">Aucune photo pour ce chantier.</p> : (
          <div className="photo-grid">
            {photos.map((p) => <PhotoThumb key={p.id} photo={p} onOpen={() => setModal({ kind: "lightbox", photo: p })} />)}
          </div>
        )}
      </div>

      {modal?.kind === "upload" && (
        <PhotoUploadModal projectId={projectId} tasks={projectTasks} onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); }} />
      )}
      {modal?.kind === "lightbox" && (
        <PhotoLightbox
          photo={modal.photo}
          tasks={projectTasks}
          canMutate={canMutate}
          onClose={() => setModal(null)}
          onDeleted={() => { setModal(null); load(); }}
          onSaved={(updated) => { setModal(null); load(); }}
          removePhoto={removePhoto}
        />
      )}
      {modal?.kind === "report" && (
        <ReportModal projectId={projectId} onClose={() => setModal(null)} />
      )}
    </>
  );
}

// Vignette : le fichier est protégé par JWT donc jamais de <img src> direct
// vers l'API — on récupère un blob authentifié (api.photoBlobUrl) puis on
// affiche une object URL locale, révoquée au démontage.
function PhotoThumb({ photo, onOpen }) {
  const [src, setSrc] = React.useState(null);
  React.useEffect(() => {
    let revoke;
    let active = true;
    api.photoBlobUrl(photo.id).then(({ url }) => {
      if (!active) { URL.revokeObjectURL(url); return; }
      revoke = url; setSrc(url);
    }).catch(() => {});
    return () => { active = false; if (revoke) URL.revokeObjectURL(revoke); };
  }, [photo.id]);

  return (
    <button type="button" className="photo-thumb" onClick={onOpen}>
      {src ? <img src={src} alt={photo.caption || "Photo de chantier"} /> : <span className="muted" style={{ fontSize: 11 }}>…</span>}
      <span className="photo-thumb-date">{formatDate(photo.takenAt)}</span>
    </button>
  );
}

function PhotoUploadModal({ projectId, tasks, onClose, onSaved }) {
  const [file, setFile] = React.useState(null);
  const [caption, setCaption] = React.useState("");
  const [takenAt, setTakenAt] = React.useState(dateInputValue(new Date().toISOString()));
  const [taskId, setTaskId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const photoFileInputRef = React.useRef(null);

  const save = async () => {
    if (!file) { setError("Choisissez ou prenez une photo."); return; }
    setError(""); setBusy(true);
    try {
      await api.uploadPhoto(projectId, file, { caption: caption.trim() || undefined, takenAt: takenAt || undefined, taskId: taskId ? Number(taskId) : undefined });
      onSaved();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 480 }}>
        <div className="modal-head">
          <div><h2 className="font-display">Ajouter une photo</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            ref={photoFileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-ghost" onClick={() => photoFileInputRef.current?.click()}>
              <Icon name="camera" /> {file ? "Reprendre la photo" : "Photo"}
            </button>
            {file && <span className="chip amber" style={{ fontSize: 12 }}>{file.name}</span>}
          </div>
          <label className="field"><span>Légende (optionnel)</span><input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Ex. Coulage dalle RDC" /></label>
          <label className="field"><span>Date</span><input type="date" value={takenAt} onChange={(e) => setTakenAt(e.target.value)} /></label>
          <label className="field">
            <span>Tâche liée (optionnel)</span>
            <select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">—</option>
              {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </label>
          {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
            <button type="button" className="btn btn-amber grad-amber" disabled={busy} onClick={save}>{busy ? "Envoi…" : "Ajouter"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Visionneuse plein écran : zoom molette / boutons / double-clic / pincement, déplacement au glisser.
function PhotoZoomViewer({ src, alt, onClose }) {
  const [scale, setScale] = React.useState(1);
  const [pos, setPos] = React.useState({ x: 0, y: 0 });
  const pointers = React.useRef(new Map());
  const pinch = React.useRef(null);
  const drag = React.useRef(null);
  const clamp = (s) => Math.min(8, Math.max(1, s));
  const applyScale = (s) => { const n = clamp(s); setScale(n); if (n === 1) setPos({ x: 0, y: 0 }); };

  React.useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "+" || e.key === "=") setScale((s) => clamp(s * 1.25));
      else if (e.key === "-") setScale((s) => { const n = clamp(s / 1.25); if (n === 1) setPos({ x: 0, y: 0 }); return n; });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const onWheel = (e) => { e.preventDefault(); applyScale(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); };
  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale };
      drag.current = null;
    } else {
      drag.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    }
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      applyScale(pinch.current.scale * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.dist));
    } else if (drag.current && scale > 1) {
      setPos({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
    }
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) drag.current = null;
  };

  const btn = { background: "rgba(255,255,255,.15)", color: "#fff", border: "1px solid rgba(255,255,255,.3)", borderRadius: 10, minWidth: 44, height: 44, fontSize: 18, cursor: "pointer" };
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo en plein écran" style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,.92)", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", padding: 10 }}>
        <button type="button" style={btn} aria-label="Dézoomer" onClick={() => applyScale(scale / 1.25)}>−</button>
        <span style={{ color: "#fff", minWidth: 56, textAlign: "center", fontSize: 14 }}>{Math.round(scale * 100)} %</span>
        <button type="button" style={btn} aria-label="Zoomer" onClick={() => applyScale(scale * 1.25)}>+</button>
        <button type="button" style={{ ...btn, fontSize: 14, padding: "0 10px" }} onClick={() => applyScale(1)}>Ajuster</button>
        <button type="button" style={btn} aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => applyScale(scale > 1 ? 1 : 2.5)}
        style={{ flex: 1, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", touchAction: "none", cursor: scale > 1 ? "grab" : "zoom-in" }}
      >
        <img src={src} alt={alt} draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`, transition: pointers.current.size ? "none" : "transform .12s ease-out", userSelect: "none" }} />
      </div>
    </div>
  );
}

function PhotoLightbox({ photo, tasks, canMutate, onClose, removePhoto }) {
  const [src, setSrc] = React.useState(null);
  const [editing, setEditing] = React.useState(false);
  const [caption, setCaption] = React.useState(photo.caption || "");
  const [takenAt, setTakenAt] = React.useState(dateInputValue(photo.takenAt));
  const [taskId, setTaskId] = React.useState(photo.taskId || "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [current, setCurrent] = React.useState(photo);
  const [zoomOpen, setZoomOpen] = React.useState(false);

  React.useEffect(() => {
    let revoke;
    let active = true;
    api.photoBlobUrl(photo.id).then(({ url }) => { if (!active) { URL.revokeObjectURL(url); return; } revoke = url; setSrc(url); }).catch(() => {});
    return () => { active = false; if (revoke) URL.revokeObjectURL(revoke); };
  }, [photo.id]);

  const save = async () => {
    setError(""); setBusy(true);
    try {
      const updated = await api.updatePhoto(photo.id, { caption: caption.trim() || null, taken_at: takenAt || undefined, task_id: taskId ? Number(taskId) : null });
      setCurrent(updated);
      setEditing(false);
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <div><h2 className="font-display">{formatDate(current.takenAt)}</h2>{current.caption && <p>{current.caption}</p>}</div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div style={{ display: "flex", justifyContent: "center", background: "var(--ink-50)", borderRadius: 12, minHeight: 220 }}>
          {src ? (
            <button type="button" onClick={() => setZoomOpen(true)} title="Agrandir / zoomer" aria-label="Agrandir la photo" style={{ position: "relative", padding: 0, border: 0, background: "none", cursor: "zoom-in" }}>
              <img src={src} alt={current.caption || "Photo de chantier"} style={{ display: "block", maxWidth: "100%", maxHeight: "60vh", borderRadius: 12 }} />
              <span style={{ position: "absolute", right: 8, bottom: 8, background: "rgba(0,0,0,.6)", color: "#fff", borderRadius: 8, padding: "4px 8px", fontSize: 12 }}>🔍 Zoomer</span>
            </button>
          ) : <p className="muted" style={{ alignSelf: "center" }}>Chargement…</p>}
        </div>
        {zoomOpen && src && <PhotoZoomViewer src={src} alt={current.caption || "Photo de chantier"} onClose={() => setZoomOpen(false)} />}

        {editing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label className="field"><span>Légende</span><input value={caption} onChange={(e) => setCaption(e.target.value)} /></label>
            <label className="field"><span>Date</span><input type="date" value={takenAt} onChange={(e) => setTakenAt(e.target.value)} /></label>
            <label className="field">
              <span>Tâche liée</span>
              <select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                <option value="">—</option>
                {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </label>
            {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Annuler</button>
              <button type="button" className="btn btn-amber grad-amber" disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
            </div>
          </div>
        ) : canMutate && (can("update-batipro") || can("delete-batipro")) && (
          <div className="modal-actions">
            {can("delete-batipro") && <button type="button" className="link link-danger" onClick={() => removePhoto(current.id)}>Retirer de la galerie</button>}
            {can("update-batipro") && <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>Modifier</button>}
          </div>
        )}
      </div>
    </div>
  );
}

// Rapport imprimable : sélection de période puis mise en page propre via
// window.print() (pas de génération PDF côté client, cf. backend siteReport).
function ReportModal({ projectId, onClose }) {
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [report, setReport] = React.useState(null);
  const [thumbs, setThumbs] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const generate = async () => {
    setError(""); setBusy(true);
    try {
      const r = await api.getReport(projectId, { from: from || undefined, to: to || undefined });
      setReport(r);
      const entries = await Promise.all((r.photos || []).map(async (p) => {
        try { const { url } = await api.photoBlobUrl(p.id); return [p.id, url]; }
        catch { return [p.id, null]; }
      }));
      setThumbs(Object.fromEntries(entries));
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  React.useEffect(() => () => { Object.values(thumbs).forEach((u) => u && URL.revokeObjectURL(u)); }, [thumbs]);

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 840 }}>
        <div className="modal-head no-print">
          <div><h2 className="font-display">Rapport photo de chantier</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>

        <div className="no-print" style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <label className="field"><span>Du</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field"><span>Au</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button type="button" className="btn btn-amber grad-amber" disabled={busy} onClick={generate}>{busy ? "Génération…" : "Générer"}</button>
          {report && <button type="button" className="btn btn-ghost" onClick={() => window.print()}><Icon name="fileDown" /> Imprimer / PDF</button>}
        </div>
        {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }} className="no-print">{error}</div>}

        {report && (
          <div className="report-print">
            <h3 className="font-display" style={{ margin: "4px 0 0" }}>{report.project?.name}</h3>
            <p className="muted" style={{ margin: "2px 0 12px" }}>
              {report.project?.client ? `Client : ${report.project.client} — ` : ""}
              {report.project?.location ? `${report.project.location} — ` : ""}
              Période : {report.from ? formatDate(report.from) : "début"} au {report.to ? formatDate(report.to) : "aujourd'hui"}
            </p>
            {!report.photos?.length ? <p className="muted">Aucune photo sur cette période.</p> : (
              <div className="photo-grid report-grid">
                {report.photos.map((p) => (
                  <div key={p.id} className="report-photo">
                    {thumbs[p.id] ? <img src={thumbs[p.id]} alt={p.caption || "Photo de chantier"} /> : <div className="muted" style={{ fontSize: 11 }}>…</div>}
                    <div className="report-photo-caption">
                      <strong>{formatDate(p.takenAt)}</strong>
                      {p.caption && <span>{p.caption}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Situations & avenants ─────────────────────────────────────────────── */
const SITUATION_STATUS_TONE = { Payee: "emerald", "Payée": "emerald", En_validation: "amber", Rejetee: "rose" };
const CHANGE_ORDER_STATUS_TONE = { Valide: "emerald", "Validé": "emerald", En_attente: "amber", Refuse: "rose" };

function Situations({ projects, canMutate, fixedProjectId }) {
  const [projectId, setProjectId] = React.useState(fixedProjectId ?? projects[0]?.id ?? null);
  const [situations, setSituations] = React.useState([]);
  const [changeOrders, setChangeOrders] = React.useState([]);
  const [submissions, setSubmissions] = React.useState([]);
  const [subcontractors, setSubcontractors] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const selected = projects.find((p) => p.id === projectId);

  const load = React.useCallback(() => {
    if (!projectId) { setSituations([]); setChangeOrders([]); setSubmissions([]); setLoading(false); return; }
    setLoading(true);
    Promise.all([api.situations(projectId), api.changeOrders(projectId), api.submissions(projectId), api.subcontractors()])
      .then(([s, c, sub, st]) => { setSituations(s || []); setChangeOrders(c || []); setSubmissions(sub || []); setSubcontractors(st || []); })
      .catch(() => { setSituations([]); setChangeOrders([]); setSubmissions([]); })
      .finally(() => setLoading(false));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  const reviewSubmission = async (id, action, motif) => {
    setBusy(true); setError("");
    try { await api.reviewSubmission(id, { action, motif: motif || undefined }); setModal(null); load(); }
    catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };
  const openSubmissionFile = async (id) => {
    try { const { url } = await api.submissionFileUrl(id); window.open(url, "_blank", "noopener"); }
    catch (err) { setError(err.message || String(err)); }
  };

  const billedToDate = situations.reduce((sum, s) => sum + n(s.amount), 0);
  const changeOrdersTotal = changeOrders.reduce((sum, c) => sum + n(c.amount), 0);
  const cur = selected?.currencyCode;

  const saveSituation = async (form) => {
    setBusy(true); setError("");
    try {
      const payload = { project_id: projectId, number: Number(form.number), period: form.period || null, progress: Number(form.progress || 0), amount: Number(form.amount || 0), currency_id: form.currency_id ? Number(form.currency_id) : null, status: form.status || "En_validation" };
      form.id ? await api.updateSituation(form.id, payload) : await api.createSituation(payload);
      setModal(null); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };
  const saveChangeOrder = async (form) => {
    setBusy(true); setError("");
    try {
      const payload = { project_id: projectId, title: form.title, reference: form.reference || null, amount: Number(form.amount || 0), currency_id: form.currency_id ? Number(form.currency_id) : null, delay_days: Number(form.delay_days || 0), status: form.status || "En_attente", notes: form.notes || null };
      form.id ? await api.updateChangeOrder(form.id, payload) : await api.createChangeOrder(payload);
      setModal(null); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Le marché</p><h2 className="title font-display">Avenants & sous-traitants</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!fixedProjectId && (
            <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <button className="btn" disabled={!canMutate || !can("create-batipro") || !projectId} onClick={() => setModal({ kind: "subLink" })}><Icon name="userPlus" /> Lien sous-traitant</button>
        </div>
      </div>

      {selected && (
        <div className="g2" style={{ marginBottom: 16 }}>
          <div className="card pad"><div className="kpi-label">Marché initial</div><div className="font-display" style={{ fontSize: 20, fontWeight: 700 }}>{money(selected.contractAmount, cur)}</div></div>
          <div className="card pad" style={{ boxShadow: "inset 0 0 0 1px var(--amber-100)", background: "rgba(254,243,199,.3)" }}><div className="kpi-label" style={{ color: "var(--amber-700)" }}>Marché révisé (+ avenants)</div><div className="font-display" style={{ fontSize: 20, fontWeight: 700, color: "var(--amber-700)" }}>{money(n(selected.contractAmount) + changeOrdersTotal, cur)} <span style={{ fontSize: 12, color: "var(--ink-400)", fontWeight: 400 }}>(+{money(changeOrdersTotal, cur)})</span></div></div>
        </div>
      )}

      <p className="muted" style={{ fontSize: 13, margin: "0 0 14px" }}>
        Les décomptes d'avancement (situations de travaux) se gèrent désormais dans l'onglet <strong>Situations de travaux</strong>.
      </p>

      {false && (
      <div className="card table-card" style={{ marginBottom: 18 }}>
        <table className="bp">
          <thead><tr><th>Situation</th><th>Période</th><th>Avancement</th><th>Montant</th><th>Statut</th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={5} className="muted">Chargement…</td></tr> :
              !situations.length ? <tr><td colSpan={5} className="muted">Aucune situation enregistrée.</td></tr> :
              situations.map((r) => (
                <tr key={r.id} onClick={() => canMutate && setModal({ kind: "situation", ...r })} style={{ cursor: canMutate ? "pointer" : "default" }}>
                  <td style={{ fontWeight: 500 }}>Situation n° {r.number}</td>
                  <td style={{ color: "var(--ink-500)" }}>{r.period || "—"}</td>
                  <td>{r.progress} %</td>
                  <td>{money(r.amount, r.currencyCode || cur)}</td>
                  <td><span className={`chip ${SITUATION_STATUS_TONE[r.status] || "ink"}`}>{r.status?.replace(/_/g, " ")}</span></td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      )}

      <div className="section-head" style={{ marginBottom: 8 }}>
        <h3 className="font-display" style={{ fontSize: 15, margin: 0 }}>Avenants / ordres de changement</h3>
        <button className="link" disabled={!canMutate || !projectId} onClick={() => setModal({ kind: "changeOrder" })}>+ Ajouter</button>
      </div>
      <div className="g2">
        {loading ? <p className="muted">Chargement…</p> :
          !changeOrders.length ? <p className="muted">Aucun avenant.</p> :
          changeOrders.map((c) => (
            <div className="card pad" key={c.id} onClick={() => canMutate && setModal({ kind: "changeOrder", ...c })} style={{ cursor: canMutate ? "pointer" : "default" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <span className="chip amber">{c.reference || `Avenant ${c.id}`}</span>
                <span style={{ marginLeft: "auto", color: "var(--emerald-600)", fontWeight: 700 }}>+{money(c.amount, c.currencyCode || cur)}</span>
              </div>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{c.title}</div>
              <div style={{ fontSize: 12, color: "var(--ink-400)", marginTop: 4 }}>{c.status?.replace(/_/g, " ")}{c.delayDays ? ` · délai +${c.delayDays} j` : ""}</div>
            </div>
          ))}
      </div>

      <h3 className="font-display" style={{ fontSize: 15, margin: "18px 0 8px" }}>Soumissions sous-traitants</h3>
      <div className="card table-card" style={{ marginBottom: 18 }}>
        <table className="bp card-table">
          <thead><tr><th>Sous-traitant</th><th>Type</th><th>Montant TTC</th><th>Fichier</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={6} className="muted">Chargement…</td></tr> :
              !submissions.length ? <tr><td colSpan={6} className="muted">Aucune soumission reçue.</td></tr> :
              submissions.map((s) => (
                <tr key={s.id}>
                  <td data-label="Sous-traitant" style={{ fontWeight: 500 }}>{s.subcontractorName || s.submittedByCompany || s.submittedByName || "—"}</td>
                  <td data-label="Type">{s.type === "invoice" ? "Facture" : "Devis"}</td>
                  <td data-label="Montant TTC">{money(s.totalTtc, s.currencyCode || cur)}</td>
                  <td data-label="Fichier">{s.attachedFileKey ? <button className="link" onClick={() => openSubmissionFile(s.id)}><Icon name="eye" /> Voir</button> : <span className="muted">—</span>}</td>
                  <td data-label="Statut"><span className={`chip ${SUBMISSION_STATUS_TONE[s.status] || "ink"}`}>{s.status?.replace(/_/g, " ")}</span></td>
                  <td data-label="">
                    {s.status === "submitted" && canMutate ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button className="link link-accent" onClick={() => reviewSubmission(s.id, "validate")}><Icon name="checkCheck" /> Valider</button>
                        <button className="link" onClick={() => setModal({ kind: "returnSubmission", id: s.id })}>Renvoyer</button>
                      </div>
                    ) : <span className="muted">—</span>}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {modal?.kind === "situation" && <SituationModal modal={modal} defaultCurrencyId={selected?.currencyId} busy={busy} error={error} onClose={() => setModal(null)} onSave={saveSituation} />}
      {modal?.kind === "changeOrder" && <ChangeOrderModal modal={modal} defaultCurrencyId={selected?.currencyId} busy={busy} error={error} onClose={() => setModal(null)} onSave={saveChangeOrder} />}
      {modal?.kind === "subLink" && <SubcontractorLinkModal projectId={projectId} subcontractors={subcontractors} onClose={() => setModal(null)} />}
      {modal?.kind === "returnSubmission" && <ReturnSubmissionModal busy={busy} error={error} onClose={() => setModal(null)} onSubmit={(motif) => reviewSubmission(modal.id, "return", motif)} />}
    </>
  );
}

const SUBMISSION_STATUS_TONE = { submitted: "amber", validated: "emerald", returned: "rose" };

const SHARE_STATUS = { active: ["Actif", "emerald"], revoked: ["Révoqué", "rose"], expired: ["Expiré", "ink"] };
const fmtShareDate = (d) => (d ? new Date(d).toLocaleString("fr-CA", { dateStyle: "short", timeStyle: "short" }) : "—");

// Accessibilité d'une fenêtre : focus sur le premier champ, Échap ferme, focus rendu au déclencheur.
function useModalA11y(onClose) {
  const ref = React.useRef(null);
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;
  React.useEffect(() => {
    const trigger = document.activeElement;
    const first = ref.current?.querySelector("select, input:not([readonly]), button:not([aria-label='Fermer'])");
    (first || ref.current)?.focus();
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); if (trigger && trigger.focus) trigger.focus(); };
  }, []);
  return ref;
}
const SHARE_PHONE_RE = /^\+\d{8,15}$/;
const SHARE_TOUCH = { minHeight: 44 };

function fmtShareSmsDate(v) {
  const d = v ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} à ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Etat d'envoi SMS + bouton « Envoyer / Renvoyer par SMS » d'un lien actif.
function ShareLinkSmsRow({ projectId, link, onSent }) {
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const [phone, setPhone] = React.useState("+243");
  const [error, setError] = React.useState("");
  const [okPhone, setOkPhone] = React.useState("");
  const sent = Boolean(link.smsSentAt);
  const count = Number(link.smsSentCount) || 0;
  const canSend = link.can_send_sms !== false;
  const hasPhone = Boolean(String(link.recipientPhone || "").trim());

  const send = async () => {
    if (!hasPhone && !asking) { setAsking(true); setError(""); setOkPhone(""); return; }
    const body = {};
    if (!hasPhone) {
      const norm = phone.replace(/\s+/g, "");
      if (!SHARE_PHONE_RE.test(norm)) {
        setError("Numéro invalide. Écrivez-le avec l'indicatif du pays, par exemple +243 812 345 678.");
        return;
      }
      body.phone = norm;
    }
    setBusy(true); setError(""); setOkPhone("");
    try {
      const res = await api.sendShareLinkSms(projectId, link.id, body);
      setOkPhone(res?.phone || body.phone || link.recipientPhone || "");
      setAsking(false);
      onSent && onSent();
    } catch (err) { setError(err.message || "Envoi du SMS impossible."); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ color: "var(--ink-500)" }}>
        {sent ? `SMS accepté par la passerelle le ${fmtShareSmsDate(link.smsSentAt)} (${count} ${count > 1 ? "fois" : "fois"})` : "SMS jamais envoyé"}
      </div>
      {!canSend ? (
        <>
          <button type="button" className="btn btn-touch" disabled style={{ maxWidth: "100%" }}>{sent ? "Renvoyer par SMS" : "Envoyer par SMS"}</button>
          <div style={{ color: "var(--ink-500)" }}>Lien ancien : recréez-le pour l'envoyer par SMS</div>
        </>
      ) : (
        <>
          {asking && !hasPhone && (
            <label className="field" style={{ minWidth: 0 }}>
              <span>Téléphone du destinataire</span>
              <input style={{ ...SHARE_TOUCH, maxWidth: "100%", boxSizing: "border-box" }} type="tel" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setError(""); }} />
            </label>
          )}
          <button type="button" className="btn btn-touch" disabled={busy} style={{ maxWidth: "100%" }} onClick={send}>
            {busy ? "Envoi…" : asking && !hasPhone ? "Envoyer" : sent ? "Renvoyer par SMS" : "Envoyer par SMS"}
          </button>
        </>
      )}
      {okPhone && <div role="status" style={{ color: "var(--ink-700, #334155)" }}>SMS accepté par la passerelle pour {okPhone}</div>}
      {error && <div role="alert" style={{ color: "var(--rose-600, #b91c1c)" }}>{error}</div>}
    </div>
  );
}

// Liens publics de suivi financier pour le propriétaire (lecture seule, sans compte).
// Le jeton n'est affiché qu'une fois, à la création (seul son hash est stocké).
function ShareTrackingModal({ project, onClose }) {
  const [links, setLinks] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [days, setDays] = React.useState("90");
  const [sendSms, setSendSms] = React.useState(false);
  // owner = suivi financier lecture seule ; engineer = ingénieur / responsable de chantier.
  const [kind, setKind] = React.useState("owner");
  const [engName, setEngName] = React.useState("");
  const [engPhone, setEngPhone] = React.useState("+243");
  // Sous-traitants enregistrés (préremplissent nom + téléphone ; saisie manuelle toujours possible).
  const [subs, setSubs] = React.useState([]);
  const [supplierPhones, setSupplierPhones] = React.useState({});
  const [subPick, setSubPick] = React.useState("");
  const [subsLoading, setSubsLoading] = React.useState(false);
  const [subsError, setSubsError] = React.useState(false);
  const [pickNoPhone, setPickNoPhone] = React.useState(false);
  // Champs modifiés à la main : on ne les écrase pas en choisissant un sous-traitant.
  const nameEdited = React.useRef(false);
  const phoneEdited = React.useRef(false);
  const dialogRef = useModalA11y(onClose);
  React.useEffect(() => {
    if (kind !== "engineer") return;
    setSubsLoading(true); setSubsError(false);
    api.subcontractors().then((r) => setSubs(r || [])).catch(() => { setSubs([]); setSubsError(true); }).finally(() => setSubsLoading(false));
    api.suppliers().then((r) => {
      const arr = Array.isArray(r) ? r : (r?.getAllSupplier || r?.data || []);
      setSupplierPhones(Object.fromEntries((arr || []).map((x) => [x.id, x.phone])));
    }).catch(() => setSupplierPhones({}));
  }, [kind]);
  const pickSub = (id) => {
    setSubPick(id); setPickNoPhone(false);
    const s = subs.find((x) => String(x.id) === String(id));
    if (!s) return;
    if (!engName.trim() || !nameEdited.current) { setEngName(s.name || ""); nameEdited.current = false; }
    const ph = String(supplierPhones[s.supplierId] || "").trim();
    const phoneEmpty = engPhone.replace(/[\s+]/g, "").length <= 3;
    if (ph) {
      if (phoneEmpty || !phoneEdited.current) { setEngPhone(ph.startsWith("+") ? ph : `+${ph.replace(/^0+/, "")}`); phoneEdited.current = false; }
    } else if (phoneEmpty) {
      setPickNoPhone(true);
    }
  };
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [created, setCreated] = React.useState(null); // { url, sms_sent }
  const [copied, setCopied] = React.useState(false);
  const isEng = kind === "engineer";
  const engPhoneSet = engPhone.replace(/[\s+]/g, "").length > 3;

  const load = React.useCallback(() => {
    setLoading(true);
    api.shareLinks(project.id).then(setLinks).catch((e) => setError(e.message || String(e))).finally(() => setLoading(false));
  }, [project.id]);
  React.useEffect(load, [load]);

  const create = async () => {
    if (isEng && !engName.trim()) { setError("Indiquez le nom de l'ingénieur / responsable."); return; }
    const phoneNorm = engPhone.replace(/\s+/g, "");
    if (isEng && (engPhoneSet || sendSms) && !SHARE_PHONE_RE.test(phoneNorm)) {
      setError("Numéro de téléphone invalide. Écrivez-le avec l'indicatif du pays, par exemple +243 812 345 678.");
      return;
    }
    setBusy(true); setError(""); setCopied(false);
    try {
      const body = isEng
        ? { recipient_type: "engineer", recipient_name: engName.trim(), ...(engPhoneSet ? { recipient_phone: phoneNorm } : {}), send_sms: Boolean(engPhoneSet && sendSms) }
        : { expires_in_days: Number(days), send_sms: Boolean(project.ownerPhone && sendSms) };
      const res = await api.createShareLink(project.id, body);
      setCreated({ url: res.url, sms_sent: res.sms_sent, sms_error: res.sms_error });
      if (isEng) { setEngName(""); setEngPhone("+243"); setSendSms(false); setSubPick(""); setPickNoPhone(false); nameEdited.current = false; phoneEdited.current = false; }
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };
  const revoke = async (l) => {
    const msg = l.recipientType === "engineer"
      ? "Révoquer ce lien ? L'ingénieur ne pourra plus accéder au chantier."
      : "Révoquer ce lien ? Le propriétaire ne pourra plus consulter le suivi.";
    if (!window.confirm(msg)) return;
    setError("");
    try { await api.revokeShareLink(project.id, l.id); load(); }
    catch (err) { setError(err.message || String(err)); }
  };
  const copy = () => { try { navigator.clipboard.writeText(created.url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* noop */ } };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-labelledby="share-modal-title" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card" ref={dialogRef} tabIndex={-1}>
        <div className="modal-head">
          <div><h2 className="font-display" id="share-modal-title">Partager le chantier</h2><p style={{ fontSize: 12, color: "var(--ink-500)", margin: 0 }}>Lien sans compte, révocable à tout moment.</p></div>
          <button type="button" className="icon-btn" style={{ width: 44, height: 44 }} aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Destinataire</span>
            <select style={SHARE_TOUCH} value={kind} onChange={(e) => { setKind(e.target.value); setSendSms(false); setCreated(null); setError(""); }}>
              <option value="owner">Propriétaire — suivi financier (lecture seule)</option>
              <option value="engineer">Ingénieur / responsable de chantier</option>
            </select>
          </label>
          {isEng ? (
            <>
              <p style={{ fontSize: 12, color: "var(--ink-500)", margin: 0 }}>
                Il pourra voir tout le chantier (montants compris), mettre à jour l'avancement des phases, ajouter des photos et réceptionner les bons de commande. Lien actif jusqu'à révocation.
              </p>
              {subsLoading && <p className="muted" role="status" style={{ fontSize: 12, margin: 0 }}>Chargement des sous-traitants…</p>}
              {subsError && <p role="alert" style={{ fontSize: 12, color: "var(--rose-600, #b91c1c)", margin: 0 }}>Impossible de charger les sous-traitants. Vous pouvez saisir le nom et le téléphone à la main.</p>}
              {subs.length > 0 && (
                <label className="field">
                  <span>Choisir un sous-traitant enregistré</span>
                  <select style={SHARE_TOUCH} value={subPick} onChange={(e) => pickSub(e.target.value)}>
                    <option value="">Aucun : saisir à la main</option>
                    {subs.map((s) => <option key={s.id} value={s.id}>{s.name}{s.trade ? ` (${s.trade})` : ""}</option>)}
                  </select>
                </label>
              )}
              <label className="field">
                <span>{subPick ? "Nom du destinataire (modifiable)" : "Nom de l'ingénieur / responsable"}</span>
                <input style={SHARE_TOUCH} type="text" value={engName} onChange={(e) => { nameEdited.current = true; setEngName(e.target.value); }} />
              </label>
              {/* Téléphone international — défaut RDC +243. */}
              <label className="field">
                <span>Téléphone (optionnel)</span>
                <input style={SHARE_TOUCH} type="tel" inputMode="tel" value={engPhone} onChange={(e) => { phoneEdited.current = true; setPickNoPhone(false); setEngPhone(e.target.value); }} />
              </label>
              {pickNoPhone && <p role="status" style={{ fontSize: 12, color: "var(--ink-500)", margin: 0 }}>Téléphone non renseigné : saisissez-le.</p>}
              {engPhoneSet && (
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, minHeight: 44 }}>
                  <input type="checkbox" checked={sendSms} onChange={(e) => setSendSms(e.target.checked)} />
                  <span>Envoyer le lien par SMS ({engPhone})</span>
                </label>
              )}
            </>
          ) : (
          <label className="field">
            <span>Expiration</span>
            <select style={SHARE_TOUCH} value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="30">30 jours</option>
              <option value="90">90 jours</option>
              <option value="365">1 an (sans expiration)</option>
            </select>
          </label>
          )}
          {!isEng && project.ownerPhone && (
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, minHeight: 44 }}>
              <input type="checkbox" checked={sendSms} onChange={(e) => setSendSms(e.target.checked)} />
              <span>Envoyer par SMS au propriétaire ({project.ownerPhone})</span>
            </label>
          )}
          <button type="button" className="btn btn-amber grad-amber btn-touch" disabled={busy} onClick={create}>{busy ? "Création…" : "Créer un lien"}</button>
        </div>

        {error && <div role="alert" style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}

        {created && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <p role="status" style={{ fontSize: 13, color: "var(--ink-500)", margin: 0 }}>
              Lien créé. Cette adresse complète n'est affichée qu'ici : copiez-la maintenant si besoin. Si un numéro est renseigné, un lien court est aussi envoyé par SMS.
              {created.sms_sent === true && " SMS accepté par la passerelle."}
              {created.sms_sent === false && ` SMS non envoyé : ${created.sms_error || "échec de l'envoi"} Partagez le lien manuellement.`}
            </p>
            <input readOnly value={created.url} onFocus={(e) => e.target.select()} style={{ width: "100%", padding: "9px 10px", border: "1px solid var(--ink-200, #cbd5e1)", borderRadius: 8, fontSize: 13, boxSizing: "border-box", minHeight: 44 }} aria-label="Lien créé" />
            <button type="button" className="btn btn-touch" onClick={copy}>{copied ? "Copié ✓" : "Copier le lien"}</button>
          </div>
        )}

        <div>
          <p className="kv-title">Liens existants</p>
          {loading ? <p className="muted">Chargement…</p> : !links.length ? <p className="muted">Aucun lien.</p> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {links.map((l) => {
                const [label, tone] = SHARE_STATUS[l.status] || [l.status, "ink"];
                return (
                  <div key={l.id} style={{ border: "1px solid var(--ink-100, #e2e8f0)", borderRadius: 10, padding: "8px 10px", fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>{l.recipientName || (l.recipientType === "engineer" ? "Ingénieur" : "Propriétaire")}</strong>
                      <span className={`chip ${tone}`}>{label}</span>
                    </div>
                    <div style={{ color: "var(--ink-500)" }}>{l.recipientType === "engineer" ? "Ingénieur / responsable de chantier" : "Propriétaire — suivi financier"}</div>
                    <div style={{ color: "var(--ink-500)" }}>Créé : {fmtShareDate(l.createdAt)} · Expire : {l.recipientType === "engineer" && !l.expiresAt ? "jusqu'à révocation" : fmtShareDate(l.expiresAt)}</div>
                    <div style={{ color: "var(--ink-500)" }}>Dernière consultation : {fmtShareDate(l.lastViewedAt)}</div>
                    {l.status === "active" && <ShareLinkSmsRow projectId={project.id} link={l} onSent={load} />}
                    {l.status === "active" && <div><button type="button" className="btn btn-ghost btn-touch" onClick={() => revoke(l)}>Révoquer</button></div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SubcontractorLinkModal({ projectId, subcontractors, onClose }) {
  const [subId, setSubId] = React.useState("");
  const [expiryDays, setExpiryDays] = React.useState(7);
  const [link, setLink] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const dialogRef = useModalA11y(onClose);

  const generate = async () => {
    setBusy(true); setError("");
    try {
      const res = await api.createSubcontractorLink({ project_id: projectId, subcontractor_id: subId ? Number(subId) : undefined, expiry_days: Number(expiryDays) || 7 });
      setLink(subcontractorSubmitUrl(res.token));
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };
  const copy = () => { try { navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* noop */ } };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-labelledby="sublink-modal-title">
      <div className="modal-card" ref={dialogRef} tabIndex={-1}>
        <div className="modal-head">
          <div><h2 className="font-display" id="sublink-modal-title">Lien sous-traitant</h2></div>
          <button type="button" className="icon-btn" style={{ width: 44, height: 44 }} aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
        </div>
        {!link ? (
          <div className="form-grid">
            <label className="field">
              <span>Sous-traitant (optionnel — sinon lien générique)</span>
              <select style={{ minHeight: 44 }} value={subId} onChange={(e) => setSubId(e.target.value)}>
                <option value="">Lien générique (le sous-traitant s'identifie)</option>
                {subcontractors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <Field label="Expiration (jours)" type="number" value={expiryDays} onChange={(v) => setExpiryDays(v)} />
            {error && <div role="alert" style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
            <button type="button" className="btn btn-amber grad-amber btn-touch" disabled={busy} onClick={generate}>{busy ? "Génération…" : "Générer le lien"}</button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <p style={{ fontSize: 13, color: "var(--ink-500)" }}>Partagez ce lien avec le sous-traitant (copier / WhatsApp) :</p>
            <input readOnly value={link} onFocus={(e) => e.target.select()} style={{ width: "100%", padding: "9px 10px", border: "1px solid var(--ink-200, #cbd5e1)", borderRadius: 8, fontSize: 13 }} />
            <button type="button" className="btn btn-touch" onClick={copy}>{copied ? "Copié ✓" : "Copier le lien"}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function ReturnSubmissionModal({ busy, error, onClose, onSubmit }) {
  const [motif, setMotif] = React.useState("");
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSubmit(motif); }}>
        <div className="modal-head">
          <div><h2 className="font-display">Renvoyer pour correction</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Motif du renvoi</span>
            <textarea value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ce qui doit être corrigé…" />
          </label>
          {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13 }}>{error}</div>}
          <button className="btn btn-amber grad-amber" type="submit" disabled={busy}>{busy ? "Envoi…" : "Renvoyer"}</button>
        </div>
      </form>
    </div>
  );
}
function SituationModal({ modal, defaultCurrencyId, busy, error, onClose, onSave }) {
  const [form, setForm] = React.useState(() => ({ id: modal.id, number: modal.number ?? "", period: modal.period || "", progress: modal.progress ?? 0, amount: modal.amount ?? 0, currency_id: modal.currencyId || defaultCurrencyId || "", status: modal.status || "En_validation" }));
  const currencies = useCurrencies();
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
        <div className="modal-head">
          <div><h2 className="font-display">{form.id ? "Modifier la situation" : "Nouvelle situation"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <Field label="Numéro" type="number" value={form.number} onChange={(v) => set("number", v)} required />
          <Field label="Période" value={form.period} onChange={(v) => set("period", v)} />
          <Field label="Avancement %" type="number" value={form.progress} onChange={(v) => set("progress", v)} />
          <Field label="Montant" type="number" value={form.amount} onChange={(v) => set("amount", v)} />
          <label className="field">
            <span>Devise</span>
            <CurrencyPicker value={form.currency_id} onChange={(id) => set("currency_id", id)} currencies={currencies} />
          </label>
          <label className="field">
            <span>Statut</span>
            <select value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="En_validation">En validation</option>
              <option value="Payee">Payée</option>
              <option value="Rejetee">Rejetée</option>
            </select>
          </label>
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !form.number}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}
function ChangeOrderModal({ modal, defaultCurrencyId, busy, error, onClose, onSave }) {
  const [form, setForm] = React.useState(() => ({ id: modal.id, title: modal.title || "", reference: modal.reference || "", amount: modal.amount ?? 0, currency_id: modal.currencyId || defaultCurrencyId || "", delay_days: modal.delayDays ?? 0, status: modal.status || "En_attente", notes: modal.notes || "" }));
  const currencies = useCurrencies();
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
        <div className="modal-head">
          <div><h2 className="font-display">{form.id ? "Modifier l'avenant" : "Nouvel avenant"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <Field label="Titre" value={form.title} onChange={(v) => set("title", v)} required />
          <Field label="Référence" value={form.reference} onChange={(v) => set("reference", v)} />
          <Field label="Montant" type="number" value={form.amount} onChange={(v) => set("amount", v)} />
          <label className="field">
            <span>Devise</span>
            <CurrencyPicker value={form.currency_id} onChange={(id) => set("currency_id", id)} currencies={currencies} />
          </label>
          <Field label="Délai ajouté (jours)" type="number" value={form.delay_days} onChange={(v) => set("delay_days", v)} />
          <label className="field">
            <span>Statut</span>
            <select value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="En_attente">En attente</option>
              <option value="Valide">Validé</option>
              <option value="Refuse">Refusé</option>
            </select>
          </label>
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !form.title}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

/* ── Matériaux & achats ────────────────────────────────────────────────── */
const STOCK_MOVEMENT_LABEL = { reception: "Reçu", consumption: "Consommé", adjustment: "Ajustement" };
const STOCK_MOVEMENT_TONE = { reception: "emerald", consumption: "amber", adjustment: "ink" };

function Materiaux({ materials: globalMaterials, onNew, onRestock, onOpenProject, canMutate, fixedProjectId }) {
  // Mode projet (fixedProjectId) : matériaux + mouvements de CE chantier uniquement.
  // Mode global (sidebar, sans fixedProjectId) : comportement inchangé (props materials).
  const [projectMaterials, setProjectMaterials] = React.useState([]);
  const [movements, setMovements] = React.useState([]);
  const [loading, setLoading] = React.useState(!!fixedProjectId);
  const [modal, setModal] = React.useState(null);
  const [error, setError] = React.useState("");
  const [openMat, setOpenMat] = React.useState(null);

  const load = React.useCallback(() => {
    if (!fixedProjectId) return;
    setLoading(true);
    Promise.all([
      api.materials({ projectId: fixedProjectId }),
      api.stockMovements(fixedProjectId),
    ])
      .then(([mats, mvts]) => { setProjectMaterials(mats || []); setMovements(mvts || []); })
      .catch((err) => setError(err.message || String(err)))
      .finally(() => setLoading(false));
  }, [fixedProjectId]);
  React.useEffect(() => { load(); }, [load]);

  if (fixedProjectId) {
    const totalReceived = projectMaterials.reduce((s, m) => s + n(m.received), 0);
    const totalConsumed = projectMaterials.reduce((s, m) => s + n(m.consumed), 0);
    const totalRemaining = projectMaterials.reduce((s, m) => s + n(m.remaining), 0);
    return (
      <>
        <div className="topbar">
          <div><p className="eyebrow">Achats</p><h2 className="title font-display">Matériaux du chantier</h2></div>
          <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro")} onClick={() => setModal({})}><Icon name="box" /> Déclarer une sortie</button>
        {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, marginBottom: 8 }}>{error}</div>}
        <div className="g3 kpis" style={{ marginBottom: 16 }}>
          <div className="card pad"><div className="kpi-label">Reçu (total)</div><div className="font-display kpi-value" style={{ color: "var(--emerald-600)" }}>{totalReceived}</div></div>
          <div className="card pad"><div className="kpi-label">Consommé (total)</div><div className="font-display kpi-value" style={{ color: "var(--amber-600)" }}>{totalConsumed}</div></div>
          <div className="card pad"><div className="kpi-label">Restant (total)</div><div className="font-display kpi-value">{totalRemaining}</div></div>
        </div>
        <div className="page-toolbar">
          </div>
        </div>
        <div className="card table-card" style={{ marginBottom: 16 }}>
          <table className="bp">
            <thead><tr><th>Matériau</th><th>Reçu</th><th>Consommé</th><th>Restant</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={4} className="muted">Chargement…</td></tr> :
                !projectMaterials.length ? <tr><td colSpan={4} className="muted">Aucun mouvement de stock pour ce chantier. Le stock s'alimente à la réception d'un bon de commande (onglet Bons de commande).</td></tr> :
                projectMaterials.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontWeight: 500 }}>{m.name}{(m.last_note ?? m.lastNote) ? <div style={{ fontWeight: 400, fontSize: 12, color: "var(--ink-500)", overflowWrap: "anywhere" }}>{m.last_note ?? m.lastNote}</div> : null}</td>
                    <td style={{ color: "var(--emerald-600)" }}>{n(m.received)} {m.unit}</td>
                    <td style={{ color: "var(--amber-600)" }}>{n(m.consumed)} {m.unit}</td>
                    <td style={{ fontWeight: 600 }}>{n(m.remaining)} {m.unit}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="eyebrow" style={{ marginBottom: 8 }}>Historique des mouvements</p>
        <div className="card table-card">
          <table className="bp card-table">
            <thead><tr><th>Date</th><th>Matériau</th><th>Type</th><th>Quantité</th><th>Phase</th><th>Note</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={6} className="muted">Chargement…</td></tr> :
                !movements.length ? <tr><td colSpan={6} className="muted">Aucun mouvement enregistré.</td></tr> :
                movements.map((mv) => (
                  <tr key={mv.id}>
                    <td data-label="Date" style={{ color: "var(--ink-500)" }}>{mv.createdAt ? String(mv.createdAt).slice(0, 10) : "—"}</td>
                    <td data-label="Matériau">{mv.materialName}</td>
                    <td data-label="Type"><span className={`chip ${STOCK_MOVEMENT_TONE[mv.movementType] || "ink"}`}>{STOCK_MOVEMENT_LABEL[mv.movementType] || mv.movementType}</span></td>
                    <td data-label="Quantité">{n(mv.quantity)} {mv.materialUnit}</td>
                    <td data-label="Phase" style={{ color: "var(--ink-500)" }}>{mv.phaseLabel || "—"}</td>
                    <td data-label="Note" style={{ color: "var(--ink-500)" }}>{mv.note || "—"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {modal && (
          <StockMovementModal
            projectId={fixedProjectId}
            materials={projectMaterials}
            onClose={() => setModal(null)}
            onSaved={() => { setModal(null); load(); }}
          />
        )}
      </>
    );
  }

  // Vue globale (sidebar, hors projet) — comportement inchangé.
  const materials = globalMaterials || [];
  const low = materials.filter((m) => n(m.stock) < n(m.min ?? m.minStock)).length;

  // Bons de commande — tous chantiers (nouveau, en plus du catalogue matériaux).
  const currencies = useCurrencies();
  const [curFilter, setCurFilter] = React.useState(""); // "" = toutes les devises
  const [allPos, setAllPos] = React.useState([]);
  const [posLoading, setPosLoading] = React.useState(true);
  React.useEffect(() => {
    setPosLoading(true);
    api.documents(null, "purchase_order")
      .then((d) => setAllPos(d || []))
      .catch(() => setAllPos([]))
      .finally(() => setPosLoading(false));
  }, []);
  const filteredPos = curFilter ? allPos.filter((d) => (d.currencyCode || "") === curFilter) : allPos;

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Achats</p><h2 className="title font-display">Matériaux & achats</h2></div>
      </div>
      <div className="g4 kpis" style={{ marginBottom: 16 }}>
        <div className="card pad"><div className="kpi-label">Références suivies</div><div className="font-display kpi-value">{materials.length}</div></div>
        <div className="card pad"><div className="kpi-label">Sous le seuil</div><div className="font-display kpi-value" style={{ color: low ? "var(--rose-600)" : undefined }}>{low}</div></div>
        <div className="card pad"><div className="kpi-label">Réservé total</div><div className="font-display kpi-value">{materials.reduce((s, m) => s + n(m.reserved), 0)}</div></div>
        <div className="card pad"><div className="kpi-label">En stock total</div><div className="font-display kpi-value">{materials.reduce((s, m) => s + n(m.stock), 0)}</div></div>
      </div>
      <div className="page-toolbar" style={{ flexWrap: "wrap" }}>
        {onNew && <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro")} onClick={onNew}><Icon name="plus" /> Nouveau matériau</button>}
      </div>
      <>
      <div className="card table-card" style={{ marginBottom: 16, overflowX: "auto" }}>
        <table className="bp mat-table">
          <thead><tr><th>Matériau</th><th className="num">Stock</th><th className="num col-opt">Réservé</th><th className="num col-opt">Seuil</th><th>Statut</th><th className="col-act"><span className="mat-btn-label">Actions</span></th></tr></thead>
          <tbody>
            {!materials.length && <tr><td colSpan={6} className="muted">Aucun matériau suivi. Créez-en un avec « Nouveau matériau » ou recevez un bon de commande.</td></tr>}
            {materials.map((m) => {
              const min = n(m.min ?? m.minStock);
              const lowStock = n(m.stock) < min;
              return (
                <React.Fragment key={m.id ?? m.name}>
                <tr className={openMat === m.id ? "mat-open" : undefined}>
                  <td>
                    <button type="button" className="mat-toggle"
                      aria-expanded={openMat === m.id} aria-label={`Répartition par chantier de ${m.name}`} disabled={m.id == null}
                      onClick={() => setOpenMat(openMat === m.id ? null : m.id)}>
                      <span aria-hidden="true" className="mat-chevron">›</span>
                      <span>{m.name}</span>
                    </button>
                    <div className="mat-sub">Seuil {min} · Réservé {n(m.reserved)}</div>
                  </td>
                  <td className="num" style={{ fontWeight: 600, color: lowStock ? "var(--rose-700)" : undefined }}>{n(m.stock)} {m.unit}</td>
                  <td className="num col-opt" style={{ color: "var(--ink-500)" }}>{n(m.reserved)}</td>
                  <td className="num col-opt" style={{ color: "var(--ink-500)" }}>{min}</td>
                  <td><span className={`chip ${lowStock ? "rose" : "emerald"}`}>{lowStock ? "À commander" : "OK"}</span></td>
                  <td className="col-act">
                    <button type="button" className="btn btn-ghost mat-btn-restock" style={{ minHeight: 44, minWidth: 44, whiteSpace: "nowrap" }} title={`Réapprovisionner ${m.name}`} aria-label={`Réapprovisionner ${m.name}`}
                      disabled={!canMutate || !can("update-batipro") || m.id == null} onClick={() => onRestock && onRestock({ id: m.id, name: m.name, unit: m.unit, stock: m.stock })}><span aria-hidden="true">+</span><span className="mat-btn-label"> Réappro</span></button>
                  </td>
                </tr>
                {openMat === m.id && (
                  <tr><td colSpan={6} className="mat-detail"><MaterialBreakdown materialId={m.id} unit={m.unit} onOpenProject={onOpenProject} /></td></tr>
                )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
        <h3 className="font-display" style={{ margin: 0 }}>Bons de commande — tous chantiers</h3>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink-500)" }}>
          Devise
          <select className="select" style={{ height: 30 }} value={curFilter} onChange={(e) => setCurFilter(e.target.value)}>
            <option value="">Toutes les devises</option>
            {currencies.map((c) => {
              const code = c.currencyCode || c.currencyName;
              return <option key={c.currencyId ?? c.id} value={code}>{code}</option>;
            })}
          </select>
        </label>
      </div>
      <div className="card table-card">
        <table className="bp card-table">
          <thead><tr><th>N°</th><th>Chantier</th><th>Montant TTC</th><th>Devise</th><th>Statut</th></tr></thead>
          <tbody>
            {posLoading ? <tr><td colSpan={5} className="muted">Chargement…</td></tr> :
              !filteredPos.length ? <tr><td colSpan={5} className="muted">Aucun bon de commande.</td></tr> :
              filteredPos.map((d) => (
                <tr key={d.id}>
                  <td data-label="N°" style={{ fontWeight: 500 }}>{d.number}</td>
                  <td data-label="Chantier">{d.projectName || "—"}</td>
                  <td data-label="Montant TTC">{money(d.totalTtc, d.currencyCode)}</td>
                  <td data-label="Devise" style={{ color: "var(--ink-500)" }}>{d.currencyCode || "—"}</td>
                  <td data-label="Statut"><span className={`chip ${PO_STATUS_TONE[d.status] || "ink"}`}>{PO_STATUS_LABEL[d.status] || d.status}</span></td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      </>
    </>
  );
}

// Répartition d'un matériau par chantier (project_id null = stock général).
function MaterialBreakdown({ materialId, unit, onOpenProject }) {
  const [rows, setRows] = React.useState(null);
  const [err, setErr] = React.useState("");
  React.useEffect(() => {
    let alive = true;
    setRows(null); setErr("");
    api.stockByProject({ material_id: materialId })
      .then((r) => { if (alive) setRows(Array.isArray(r) ? r : (Array.isArray(r?.items) ? r.items : [])); })
      .catch((e) => { if (alive) setErr(e.message || String(e)); });
    return () => { alive = false; };
  }, [materialId]);
  if (err) return <div role="alert" style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, padding: 8 }}>Impossible de charger la répartition : {err}</div>;
  if (!rows) return <div className="muted" role="status" style={{ padding: 8 }}>Chargement…</div>;
  if (!rows.length) return <div className="muted" style={{ padding: 8 }}>Aucun mouvement enregistré pour ce matériau.</div>;
  return (
    <div style={{ padding: "4px 8px", maxWidth: "100%", overflowX: "auto" }}>
      <p className="eyebrow" style={{ margin: "4px 0" }}>Répartition par chantier</p>
      <table className="bp">
        <thead><tr><th>Chantier</th><th>Reçu</th><th>Consommé</th><th>Restant</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.project_id ?? "general"}>
              <td style={{ fontWeight: 500 }}>
                {r.project_id == null ? "Stock général" : (r.project_name || `Chantier #${r.project_id}`)}
                {r.project_id != null && (
                  <div style={{ fontWeight: 400, fontSize: 12, color: "var(--ink-500)", overflowWrap: "anywhere" }}>
                    {r.project_location
                      ? <>Lieu : {r.project_location}</>
                      : (onOpenProject
                        ? <button type="button" className="link" style={{ minHeight: 32, fontSize: 12 }} onClick={() => onOpenProject(r.project_id)}>Lieu non renseigné</button>
                        : "Lieu non renseigné")}
                    {r.project_client ? <> · Client : {r.project_client}</> : null}
                    {r.project_manager ? <> · Responsable : {r.project_manager}</> : null}
                    {(r.last_note ?? r.note) ? <> · Emplacement / note : {r.last_note ?? r.note}</> : null}
                  </div>
                )}
              </td>
              <td>{n(r.received)} {unit}</td>
              <td>{n(r.consumed)} {unit}</td>
              <td style={{ fontWeight: 600 }}>{n(r.remaining)} {unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const MATERIAL_UNITS = ["sac", "kg", "tonne", "m", "m²", "m³", "litre", "pièce", "barre", "rouleau", "unité"];
const qtyOk = (s) => /^\d+([.,]\d{1,3})?$/.test(String(s).trim()) && Number(String(s).replace(",", ".")) > 0;

function RestockModal({ material, onClose, onDone }) {
  const [qty, setQty] = React.useState("");
  const [dest, setDest] = React.useState("");
  const [note, setNote] = React.useState("");
  const [projects, setProjects] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [done, setDone] = React.useState("");
  React.useEffect(() => {
    api.projects().then((r) => setProjects(Array.isArray(r) ? r : (r?.data || []))).catch(() => setProjects([]));
  }, []);
  const unit = material.unit || "";
  const hasStock = material.stock != null;
  const cur = n(material.stock);
  const q = qtyOk(qty) ? Number(String(qty).replace(",", ".")) : null;
  const next = q != null ? Number((cur + q).toFixed(3)) : null;
  const submit = async (e) => {
    e.preventDefault();
    if (q == null) { setError("Quantité invalide : nombre > 0, 3 décimales maximum."); return; }
    if (!note.trim()) { setError("Indiquez l emplacement ou une note (ex. dépôt du chantier, étage 1)."); return; }
    setBusy(true); setError("");
    try {
      const payload = { quantity: q, ...(dest ? { project_id: Number(dest) } : {}), note: note.trim() };
      const res = await api.restockMaterial(material.id, payload);
      const total = res?.material?.stock;
      const target = dest ? `au chantier ${projects.find((p) => String(p.id) === dest)?.name || `#${dest}`}` : "au stock général";
      setDone(`+${q} ${unit} ajoutés ${target} de ${material.name}${!dest && total != null ? ` (total ${n(total)} ${unit})` : ""}.`);
      onDone && onDone();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };
  return (
    <div className="modal-scrim restock-scrim" role="dialog" aria-modal="true" aria-labelledby="restock-title">
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-head">
          <div><h2 id="restock-title" className="font-display">Réapprovisionner {material.name}</h2>{hasStock && <p>Stock actuel : {cur} {unit}</p>}</div>
          <button type="button" className="icon-btn" aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
        </div>
        {done ? (
          <>
            <div role="status" style={{ padding: "8px 0" }}>{done}</div>
            <div className="modal-actions"><button type="button" className="btn btn-amber grad-amber" onClick={onClose}>Fermer</button></div>
          </>
        ) : (
          <>
            <div className="form-grid">
              <label className="field">
                <span>Quantité</span>
                <div className="restock-qty">
                  <input inputMode="decimal" required autoFocus value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
                  <span className="unit" aria-label="Unité">{unit}</span>
                </div>
              </label>
              <label className="field">
                <span>Destination</span>
                <select value={dest} onChange={(e) => setDest(e.target.value)}>
                  <option value="">Stock général</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Emplacement / note (obligatoire)</span>
                <input required maxLength={500} placeholder="ex. dépôt du chantier, étage 1" value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              {!dest && next != null && hasStock && <div className="muted">Nouveau stock : {next} {unit}</div>}
            </div>
            {error && <div className="login-error" role="alert">{error}</div>}
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
              <button className="btn btn-amber grad-amber" disabled={busy || q == null}>{busy ? "Enregistrement…" : "Réapprovisionner"}</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}

// Onglet « Dépenses et services » : lignes de BC de type service (lecture seule, sans stock)
// + vraies dépenses chantier (documents type 'expense', sans fournisseur/stock/réception).
// Totaux par devise (jamais de devises additionnées), décimales exactes (BigInt, aucun arrondi).
const EXPENSE_STATUS_FILTER = [["recorded", "Enregistrée"], ["paid", "Payée"], ["cancelled", "Annulée"]];
const BENEFICIARY_KIND_LABEL = [["text", "Texte libre"], ["supplier", "Fournisseur"], ["subcontractor", "Sous-traitant"], ["worker", "Ouvrier"]];

// Décimal exact (échelle 1e6) depuis une chaîne/nombre — jamais Math.round.
function decToBig(v) {
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(String(v ?? "0").trim());
  if (!m) return 0n;
  const frac = ((m[3] || "") + "000000").slice(0, 6);
  const big = BigInt((m[2] || "0") + frac);
  return m[1] ? -big : big;
}
function bigToDec(b) {
  const neg = b < 0n; const abs = (neg ? -b : b).toString().padStart(7, "0");
  const int = abs.slice(0, -6); const frac = abs.slice(-6).replace(/0+$/, "").padEnd(2, "0");
  return `${neg ? "-" : ""}${int}.${frac}`;
}
const beneficiaryName = (r) => (r.beneficiary && typeof r.beneficiary === "object" ? r.beneficiary.name : r.beneficiary) || "";
const isExpenseRow = (r) => r.documentType === "expense";
// Statut affiché : dépense = Enregistrée / Payée partiellement / Payée / Annulée ; BC = statut du BC.
function expenseRowStatus(r) {
  if (!isExpenseRow(r)) return { label: PO_STATUS_LABEL[r.documentStatus] || r.documentStatus || "—", tone: PO_STATUS_TONE[r.documentStatus] || "ink" };
  if (r.documentStatus === "cancelled") return { label: "Annulée", tone: "rose" };
  const paid = decToBig(r.docPaidAmount); const total = decToBig(r.docTotalTtc);
  if (r.documentStatus === "paid" || (total > 0n && paid >= total)) return { label: "Payée", tone: "emerald" };
  if (paid > 0n) return { label: "Payée partiellement", tone: "amber" };
  return { label: "Enregistrée", tone: "ink" };
}

function ServiceExpensesPage({ projects = [], canMutate = true, onOpenProject }) {
  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Achats</p><h2 className="title font-display">Dépenses et services</h2></div>
      </div>
      <ServiceExpensesTab projects={projects} canMutate={canMutate} onOpenProject={onOpenProject} />
    </>
  );
}

// Confirmation dans l'appli (pas de confirm()) ; reasonRequired = motif obligatoire.
function ExpenseConfirmModal({ title, message, confirmLabel, danger, reasonRequired, onClose, onConfirm }) {
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (reasonRequired && !reason.trim()) { setError("Le motif est obligatoire."); return; }
    setError(""); setBusy(true);
    try { await onConfirm(reason.trim()); }
    catch (err) { setError(err.message || String(err)); setBusy(false); }
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-head">
          <div><h2 className="font-display">{title}</h2></div>
          <button type="button" className="icon-btn btn-touch" aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
        </div>
        <p style={{ margin: 0 }}>{message}</p>
        {reasonRequired && (
          <label className="field">
            <span>Motif (obligatoire)</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} autoFocus required />
          </label>
        )}
        {error && <div className="login-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost btn-touch" onClick={onClose}>Retour</button>
          <button className={`btn btn-touch ${danger ? "btn-dark" : "btn-amber grad-amber"}`} disabled={busy}>{busy ? "En cours…" : confirmLabel}</button>
        </div>
      </form>
    </div>
  );
}

// Création / modification d'une dépense chantier. expenseId = édition (GET /expenses/:id).
function ExpenseEditorModal({ expenseId, projects, defaultProjectId, onClose, onSaved }) {
  const currencies = useCurrencies();
  const [form, setForm] = React.useState({
    project_id: defaultProjectId ? String(defaultProjectId) : "", category: "other", designation: "",
    expense_date: new Date().toISOString().slice(0, 10), currency_id: "", amount_ttc: "", amount_ht: "",
    beneficiary_kind: "text", beneficiary_name: "", beneficiary_id: "", phase_id: "", line_note: "", notes: "",
  });
  const [fx, setFx] = React.useState({ rate: "", source: "manual" });
  const [phases, setPhases] = React.useState([]);
  const [lists, setLists] = React.useState({ supplier: [], subcontractor: [], worker: [] });
  const [loading, setLoading] = React.useState(Boolean(expenseId));
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const project = projects.find((p) => String(p.id) === String(form.project_id));

  React.useEffect(() => {
    if (!expenseId) return;
    api.expense(expenseId).then((e) => {
      const b = e.beneficiary || {};
      setForm({
        project_id: String(e.projectId ?? ""), category: e.category || "other", designation: e.designation || "",
        expense_date: String(e.expenseDate || "").slice(0, 10), currency_id: e.currencyId != null ? String(e.currencyId) : "",
        amount_ttc: e.amountTtc ?? "", amount_ht: e.amountHt ?? "",
        beneficiary_kind: b.kind || "text", beneficiary_name: b.name || "", beneficiary_id: b.id != null ? String(b.id) : "",
        phase_id: e.phaseId != null ? String(e.phaseId) : "", line_note: e.lineNote || "", notes: e.notes || "",
      });
      if (e.fxRate != null && Number(e.fxRate) > 0) setFx({ rate: String(e.fxRate), source: "manual" });
    }).catch((err) => setError(err.message || String(err))).finally(() => setLoading(false));
  }, [expenseId]);

  // Devise par défaut = devise du chantier choisi (création).
  React.useEffect(() => {
    if (!expenseId && project?.currencyId && !form.currency_id) set("currency_id", String(project.currencyId));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.currencyId, expenseId]);
  React.useEffect(() => {
    if (!form.project_id) { setPhases([]); return; }
    api.phases(form.project_id).then((p) => setPhases(p || [])).catch(() => setPhases([]));
  }, [form.project_id]);
  React.useEffect(() => {
    const k = form.beneficiary_kind;
    if (k === "text" || lists[k].length) return;
    const loadList = k === "supplier" ? api.suppliers("goods").then((r) => (Array.isArray(r) ? r : (r?.getAllSupplier || r?.data || [])).filter((s) => String(s.status) === "true"))
      : k === "subcontractor" ? api.subcontractors() : api.listWorkers();
    loadList.then((rows) => setLists((l) => ({ ...l, [k]: rows || [] }))).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.beneficiary_kind]);

  const curCode = resolveCurrencyCode(currencies, form.currency_id);
  const foreign = Boolean(project && form.currency_id) && isForeignCurrency(form.currency_id, curCode, project.currencyId, project.currencyCode);
  const itemLabel = (k, x) => (k === "worker" ? x.fullName : x.name);

  const save = async (e) => {
    e.preventDefault();
    if (!form.project_id) { setError("Choisissez un chantier."); return; }
    if (!form.designation.trim()) { setError("La désignation est obligatoire."); return; }
    if (!(n(form.amount_ttc) > 0)) { setError("Montant TTC invalide."); return; }
    if (!form.currency_id) { setError("Choisissez une devise."); return; }
    if (foreign && !(n(fx.rate) > 0)) { setError("Le taux de change est obligatoire : la devise diffère de celle du chantier."); return; }
    const k = form.beneficiary_kind;
    const body = {
      project_id: Number(form.project_id), category: form.category, designation: form.designation.trim(),
      expense_date: form.expense_date, currency_id: Number(form.currency_id), amount_ttc: n(form.amount_ttc),
      ...(String(form.amount_ht).trim() !== "" ? { amount_ht: n(form.amount_ht) } : {}),
      beneficiary_kind: k,
      ...(k === "text" ? { beneficiary_name: form.beneficiary_name.trim() } : {}),
      ...(k !== "text" && form.beneficiary_id ? { [`${k}_id`]: Number(form.beneficiary_id), beneficiary_name: itemLabel(k, lists[k].find((x) => String(x.id) === String(form.beneficiary_id)) || {}) || undefined } : {}),
      ...(form.phase_id ? { phase_id: Number(form.phase_id) } : {}),
      line_note: form.line_note.trim() || undefined, notes: form.notes.trim() || undefined,
      ...(foreign ? { fx_rate: n(fx.rate), fx_rate_date: form.expense_date, fx_rate_source: fx.source } : {}),
    };
    setError(""); setBusy(true);
    try { const r = expenseId ? await api.updateExpense(expenseId, body) : await api.createExpense(body); onSaved(r); }
    catch (err) { setError(err.message || String(err)); setBusy(false); }
  };

  return (
    <div className="modal-scrim restock-scrim" role="dialog" aria-modal="true" aria-labelledby="expense-editor-title">
      <form className="modal-card exp-form" onSubmit={save}>
        <div className="modal-head">
          <div><h2 className="font-display" id="expense-editor-title">{expenseId ? "Modifier la dépense" : "Nouvelle dépense"}</h2><p>Dépense chantier sans fournisseur, sans stock ni réception.</p></div>
          <button type="button" className="icon-btn btn-touch" aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
        </div>
        {loading ? <p className="muted">Chargement…</p> : (
          <div className="form-grid">
            <label className="field span2">
              <span>Chantier *</span>
              <select value={form.project_id} onChange={(e) => { set("project_id", e.target.value); set("phase_id", ""); }} required>
                <option value="">— Choisir —</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Catégorie *</span>
              <select value={form.category} onChange={(e) => set("category", e.target.value)}>
                {PO_SERVICE_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Date *</span>
              <input type="date" value={form.expense_date} onChange={(e) => set("expense_date", e.target.value)} required />
            </label>
            <label className="field span2">
              <span>Désignation *</span>
              <input value={form.designation} onChange={(e) => set("designation", e.target.value)} maxLength={255} required />
            </label>
            <label className="field">
              <span>Devise *</span>
              <CurrencyPicker value={form.currency_id} onChange={(id) => set("currency_id", id ? String(id) : "")} currencies={currencies} required />
            </label>
            <label className="field">
              <span>Montant TTC{curCode ? ` (${curCode})` : ""} *</span>
              <input type="number" step="0.01" min="0" inputMode="decimal" value={form.amount_ttc} onChange={(e) => set("amount_ttc", e.target.value)} required />
            </label>
            <label className="field">
              <span>Montant HT{curCode ? ` (${curCode})` : ""} — facultatif</span>
              <input type="number" step="0.01" min="0" inputMode="decimal" value={form.amount_ht} onChange={(e) => set("amount_ht", e.target.value)} />
            </label>
            {foreign && (
              <div className="span2">
                <FxRateField
                  required
                  projectCurrencyId={project.currencyId} projectCurrencyCode={project.currencyCode}
                  docCurrencyId={form.currency_id} docCurrencyCode={curCode}
                  value={fx.rate}
                  onChange={(v, src) => setFx({ rate: v, source: src || "manual" })}
                  amount={n(form.amount_ttc)}
                />
              </div>
            )}
            <label className="field">
              <span>Bénéficiaire</span>
              <select value={form.beneficiary_kind} onChange={(e) => { set("beneficiary_kind", e.target.value); set("beneficiary_id", ""); }}>
                {BENEFICIARY_KIND_LABEL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            {form.beneficiary_kind === "text" ? (
              <label className="field">
                <span>Nom du bénéficiaire</span>
                <input value={form.beneficiary_name} onChange={(e) => set("beneficiary_name", e.target.value)} maxLength={255} placeholder="ex. journalier, transporteur…" />
              </label>
            ) : (
              <label className="field">
                <span>{(BENEFICIARY_KIND_LABEL.find(([v]) => v === form.beneficiary_kind) || [])[1]}</span>
                <select value={form.beneficiary_id} onChange={(e) => set("beneficiary_id", e.target.value)}>
                  <option value="">— Aucun —</option>
                  {lists[form.beneficiary_kind].map((x) => <option key={x.id} value={x.id}>{itemLabel(form.beneficiary_kind, x)}</option>)}
                </select>
              </label>
            )}
            <label className="field span2">
              <span>Phase — facultatif</span>
              <select value={form.phase_id} onChange={(e) => set("phase_id", e.target.value)} disabled={!form.project_id}>
                <option value="">— Aucune —</option>
                {phases.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label className="field span2">
              <span>Note de ligne</span>
              <input value={form.line_note} onChange={(e) => set("line_note", e.target.value)} />
            </label>
            <label className="field span2">
              <span>Notes</span>
              <textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} />
            </label>
          </div>
        )}
        {error && <div className="login-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost btn-touch" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber btn-touch" disabled={busy || loading}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

function ServiceExpensesTab({ projects = [], canMutate = true, onOpenProject }) {
  const [data, setData] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [cat, setCat] = React.useState("");
  const [projectId, setProjectId] = React.useState("");
  const [source, setSource] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [editor, setEditor] = React.useState(null); // { id|null }
  const [confirm, setConfirm] = React.useState(null); // { kind: "cancel"|"delete", row }
  const [payRow, setPayRow] = React.useState(null);
  const [attachRow, setAttachRow] = React.useState(null);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [menuKey, setMenuKey] = React.useState(null);
  const activeFilters = [cat, projectId, source, status].filter(Boolean).length;
  const fileRef = React.useRef(null);
  const uploadFor = React.useRef(null);
  const load = React.useCallback(() => {
    setLoading(true); setError("");
    api.serviceExpenses({ category: cat, projectId, source, status })
      .then((d) => setData(d || { rows: [], totalsByCategoryAndCurrency: [] }))
      .catch((e) => setError(e.message || String(e)))
      .finally(() => setLoading(false));
  }, [cat, projectId, source, status]);
  React.useEffect(() => { load(); }, [load]);

  const label = (c) => (PO_SERVICE_CATEGORIES.find(([v]) => v === c) || [c, c])[1];
  const q = query.trim().toLowerCase();
  const rows = (data?.rows || []).filter((r) => !q || [r.designation, r.projectName, r.documentNumber, r.lineNote, beneficiaryName(r)].some((x) => String(x || "").toLowerCase().includes(q)));
  const groups = new Map();
  for (const r of rows) { if (!groups.has(r.category)) groups.set(r.category, []); groups.get(r.category).push(r); }
  // Totaux par devise sur les lignes affichées (hors annulées), décimales exactes.
  const totalsOf = (list) => {
    const m = new Map();
    for (const r of list) {
      if (r.documentStatus === "cancelled") continue;
      const code = r.currencyCode || "";
      m.set(code, (m.get(code) || 0n) + decToBig(r.lineTtc));
    }
    return [...m.entries()].map(([code, v]) => ({ code, ttc: bigToDec(v) }));
  };
  const totalsText = (list) => totalsOf(list).map((t) => money(t.ttc, t.code || undefined)).join(" + ") || "—";
  const all = totalsOf(rows);
  const canCreate = canMutate && can("create-batipro");
  const canUpdate = canMutate && can("update-batipro");
  const canDelete = canMutate && can("delete-batipro");
  const projectOf = (id) => projects.find((p) => String(p.id) === String(id));

  const done = (msg) => { setNotice(msg); load(); };
  const doCancel = async (reason) => { await api.cancelExpense(confirm.row.documentId, reason); setConfirm(null); done("Dépense annulée."); };
  const doDelete = async () => { await api.deleteExpense(confirm.row.documentId); setConfirm(null); done("Dépense supprimée."); };
  const doPay = async (amount, fxRate, _fxSource, source) => { await api.recordPayment(payRow.documentId, amount, fxRate, source); setPayRow(null); done("Règlement enregistré."); };
  const onFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    const id = uploadFor.current; uploadFor.current = null;
    if (!f || !id) return;
    setError("");
    try { await api.uploadDocumentAttachment(id, f); done("Pièce jointe enregistrée."); }
    catch (err) { setError(err.message || String(err)); }
  };

  return (
    <>
      <div className="g3 kpis exp-kpis" style={{ marginBottom: 16 }}>
        <div className="card pad"><div className="kpi-label">Lignes de dépense</div><div className="font-display kpi-value">{rows.length}</div></div>
        <div className="card pad"><div className="kpi-label">Catégories</div><div className="font-display kpi-value">{groups.size}</div></div>
        <div className="card pad exp-kpi-total"><div className="kpi-label">Total TTC (par devise, hors annulées)</div><div className="font-display kpi-value" style={{ fontSize: 16 }}>{all.length ? all.map((t) => money(t.ttc, t.code || undefined)).join(" + ") : "—"}</div></div>
      </div>
      <div className="page-toolbar exp-toolbar">
        <input className="input exp-search" type="search" aria-label="Rechercher une dépense" placeholder="Rechercher (libellé, chantier, n°, bénéficiaire, note)…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="btn btn-ghost btn-touch exp-filter-toggle" aria-expanded={filtersOpen} aria-controls="exp-filters" onClick={() => setFiltersOpen((v) => !v)}>Filtres{activeFilters ? ` (${activeFilters})` : ""}</button>
        {can("create-batipro") && (
          <button type="button" className="btn btn-amber grad-amber exp-new-mobile" disabled={!canCreate} onClick={() => setEditor({ id: null })}><Icon name="plus" /> Nouvelle dépense</button>
        )}
        <div id="exp-filters" className={`exp-filters${filtersOpen ? " open" : ""}`}>
        <select className="select" aria-label="Catégorie" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Toutes les catégories</option>
          {PO_SERVICE_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className="select" aria-label="Chantier" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">Tous les chantiers</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select" aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Toutes les sources</option>
          <option value="bc">Bons de commande</option>
          <option value="expense">Dépenses chantier</option>
        </select>
        <select className="select" aria-label="Statut" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          {EXPENSE_STATUS_FILTER.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        </div>
        {can("create-batipro") && (
          <button type="button" className="btn btn-amber grad-amber exp-new-desktop" disabled={!canCreate} onClick={() => setEditor({ id: null })}><Icon name="plus" /> Nouvelle dépense</button>
        )}
      </div>
      {notice && <div className="card pad" role="status" style={{ marginBottom: 12, color: "var(--emerald-700)" }}>{notice} <button type="button" className="link" onClick={() => setNotice("")}>OK</button></div>}
      <input ref={fileRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }} onChange={onFile} />
      {error ? (
        <div className="card pad" role="alert" style={{ color: "var(--rose-600, #b91c1c)" }}>
          {error} <button type="button" className="btn btn-ghost btn-touch" onClick={load}>Réessayer</button>
        </div>
      ) : loading ? <p className="muted">Chargement…</p> : !groups.size ? (
        <p className="muted">Aucune dépense… Créez-en une avec « + Nouvelle dépense » (ou ajoutez une ligne « Service / dépense » dans un bon de commande).</p>
      ) : [...groups.entries()].map(([c, list]) => (
        <div key={c} style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
            <h3 className="font-display" style={{ margin: 0 }}>{label(c)} <span className="muted" style={{ fontSize: 12 }}>({list.length})</span></h3>
            <strong>{totalsText(list)}</strong>
          </div>
          <div className="exp-cards">
            {list.map((r) => {
              const isExp = isExpenseRow(r);
              const st = expenseRowStatus(r);
              const cancelled = r.documentStatus === "cancelled";
              const paid = decToBig(r.docPaidAmount);
              const balance = decToBig(r.docTotalTtc) - paid;
              const key = `${r.documentId}-${r.id}`;
              const canPay = isExp && canUpdate && !cancelled && balance > 0n;
              const secondary = isExp ? [
                canUpdate && !cancelled && { k: "edit", label: "Modifier", fn: () => setEditor({ id: r.documentId }) },
                r.hasAttachment && { k: "att", label: "Pièce jointe", fn: () => setAttachRow(r) },
                canUpdate && !cancelled && { k: "up", label: r.hasAttachment ? "Remplacer la pièce" : "Joindre une pièce", fn: () => { uploadFor.current = r.documentId; fileRef.current?.click(); } },
                canUpdate && !cancelled && { k: "cancel", label: "Annuler", danger: true, fn: () => setConfirm({ kind: "cancel", row: r }) },
                canDelete && paid === 0n && { k: "del", label: "Supprimer", danger: true, fn: () => setConfirm({ kind: "delete", row: r }) },
              ].filter(Boolean) : [];
              return (
                <article key={key} className="card exp-card">
                  <div className="exp-card-head">
                    <div className="exp-card-title">{r.designation}{r.lineNote ? <div className="muted exp-card-note">{r.lineNote}</div> : null}</div>
                    <div className="exp-card-amount">{money(r.lineTtc, r.currencyCode || undefined)}</div>
                  </div>
                  <div className="exp-card-meta">
                    {isExp ? <strong>{r.documentNumber}</strong> : (
                      onOpenProject && r.projectId != null
                        ? <button type="button" className="link" onClick={() => onOpenProject(r.projectId)}>BC {r.documentNumber}</button>
                        : <span>BC {r.documentNumber}</span>
                    )}
                    <span>{r.projectName || "—"}</span>
                    <span>{beneficiaryName(r) || "—"}</span>
                    <span>{r.date ? String(r.date).slice(0, 10) : "—"}</span>
                  </div>
                  <div className="exp-card-foot">
                    <span className={`chip ${st.tone}`}>{st.label}</span>
                    {!isExp && <span className="muted" style={{ fontSize: 11 }}>Lecture seule</span>}
                    <span className="exp-card-btns">
                      {canPay && <button type="button" className="btn btn-touch link-success exp-pay" onClick={() => setPayRow(r)}>Régler</button>}
                      {secondary.length > 0 && <button type="button" className="btn btn-ghost btn-touch exp-more" aria-label={`Autres actions pour ${r.documentNumber}`} aria-expanded={menuKey === key} onClick={() => setMenuKey(menuKey === key ? null : key)}>…</button>}
                    </span>
                  </div>
                  {menuKey === key && secondary.length > 0 && (
                    <div className="exp-card-menu">
                      {secondary.map((a) => <button key={a.k} type="button" className={`link${a.danger ? " link-danger" : ""}`} onClick={() => { setMenuKey(null); a.fn(); }}>{a.label}</button>)}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <div className="card table-card exp-scroll exp-table-wrap">
            <table className="bp exp-table" style={{ minWidth: 860 }}>
              <thead><tr><th>Source</th><th>Chantier</th><th>Désignation</th><th>Bénéficiaire</th><th>Date</th><th>Montant TTC</th><th>Statut</th><th>Actions</th></tr></thead>
              <tbody>
                {list.map((r) => {
                  const isExp = isExpenseRow(r);
                  const st = expenseRowStatus(r);
                  const cancelled = r.documentStatus === "cancelled";
                  const paid = decToBig(r.docPaidAmount);
                  const balance = decToBig(r.docTotalTtc) - paid;
                  return (
                    <tr key={`${r.documentId}-${r.id}`}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {isExp ? <strong>{r.documentNumber}</strong> : (
                          onOpenProject && r.projectId != null
                            ? <button type="button" className="link" title="Ouvrir le chantier (bon de commande)" onClick={() => onOpenProject(r.projectId)}>BC {r.documentNumber}</button>
                            : <span>BC {r.documentNumber}</span>
                        )}
                      </td>
                      <td>{r.projectName || "—"}</td>
                      <td style={{ fontWeight: 500 }}>{r.designation}{r.lineNote ? <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>{r.lineNote}</div> : null}</td>
                      <td>{beneficiaryName(r) || "—"}</td>
                      <td style={{ color: "var(--ink-500)", whiteSpace: "nowrap" }}>{r.date ? String(r.date).slice(0, 10) : "—"}</td>
                      <td style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{money(r.lineTtc, r.currencyCode || undefined)}</td>
                      <td><span className={`chip ${st.tone}`}>{st.label}</span></td>
                      <td>
                        {isExp ? (
                          <div className="exp-actions">
                            {canUpdate && !cancelled && <button type="button" className="link" onClick={() => setEditor({ id: r.documentId })}>Modifier</button>}
                            {r.hasAttachment && <button type="button" className="link" onClick={() => setAttachRow(r)}><Icon name="eye" /> Pièce jointe</button>}
                            {canUpdate && !cancelled && <button type="button" className="link" onClick={() => { uploadFor.current = r.documentId; fileRef.current?.click(); }}><Icon name="camera" /> {r.hasAttachment ? "Remplacer" : "Joindre"}</button>}
                            {canUpdate && !cancelled && balance > 0n && <button type="button" className="link link-success" onClick={() => setPayRow(r)}>Régler</button>}
                            {canUpdate && !cancelled && <button type="button" className="link link-danger" onClick={() => setConfirm({ kind: "cancel", row: r })}>Annuler</button>}
                            {canDelete && paid === 0n && <button type="button" className="link link-danger" onClick={() => setConfirm({ kind: "delete", row: r })}>Supprimer</button>}
                          </div>
                        ) : <span className="muted" style={{ fontSize: 11 }}>Lecture seule</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {editor && (
        <ExpenseEditorModal
          expenseId={editor.id}
          projects={projects}
          defaultProjectId={projectId}
          onClose={() => setEditor(null)}
          onSaved={(r) => { setEditor(null); done(`Dépense ${r?.number || ""} enregistrée.`.replace("  ", " ")); }}
        />
      )}
      {confirm?.kind === "cancel" && (
        <ExpenseConfirmModal
          title={`Annuler ${confirm.row.documentNumber}`}
          message="La dépense sera annulée et n'entrera plus dans les totaux. Indiquez le motif."
          confirmLabel="Annuler la dépense" danger reasonRequired
          onClose={() => setConfirm(null)} onConfirm={doCancel}
        />
      )}
      {confirm?.kind === "delete" && (
        <ExpenseConfirmModal
          title={`Supprimer ${confirm.row.documentNumber}`}
          message="Supprimer cette dépense ? Elle disparaîtra de la liste."
          confirmLabel="Supprimer" danger
          onClose={() => setConfirm(null)} onConfirm={doDelete}
        />
      )}
      {payRow && (
        <PaymentModal
          projectId={payRow.projectId}
          balance={Number(bigToDec(decToBig(payRow.docTotalTtc) - decToBig(payRow.docPaidAmount)))}
          currencyCode={payRow.currencyCode}
          currencyId={payRow.currencyId}
          projectCurrencyId={projectOf(payRow.projectId)?.currencyId}
          projectCurrencyCode={projectOf(payRow.projectId)?.currencyCode}
          onClose={() => setPayRow(null)}
          onConfirm={doPay}
        />
      )}
      {attachRow && <DocumentAttachmentModal id={attachRow.documentId} title={`Pièce jointe — ${attachRow.documentNumber}`} onClose={() => setAttachRow(null)} />}
    </>
  );
}

// ── Multi-devise : taux figé par document ──
// Sens : taux = unités de la devise du DOCUMENT pour 1 unité de la devise du CHANTIER ;
// contre-valeur = montant / taux. Jamais d'arrondi à 0 décimale (taux jusqu'à 6 décimales).
function isForeignCurrency(docId, docCode, projId, projCode) {
  if (docId && projId) return Number(docId) !== Number(projId);
  return !!(docCode && projCode && docCode !== projCode);
}
function fmtRate(r) {
  return Number(r || 0).toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}
const FX_SOURCE_LABEL = {
  last_exchange: "dernier échange de devise",
  last_document: "dernier taux utilisé sur un document",
};

// Champ « 1 <devise chantier> = ? <devise doc> » pré-rempli via /fx-rate-suggestion.
// onChange(valeur, source) — source ∈ 'manual' | 'last_exchange'.
function FxRateField({ projectCurrencyId, projectCurrencyCode, docCurrencyId, docCurrencyCode, value, onChange, required, optional, label = "Taux de change", amount }) {
  const [sugg, setSugg] = React.useState(null);
  const touched = React.useRef(false);
  const valueRef = React.useRef(value);
  valueRef.current = value;
  React.useEffect(() => {
    if (!projectCurrencyId || !docCurrencyId) return undefined;
    let active = true;
    api.fxRateSuggestion(projectCurrencyId, docCurrencyId)
      .then((s) => {
        if (!active) return;
        setSugg(s || null);
        if (s?.rate && !touched.current && !String(valueRef.current ?? "").trim()) {
          onChange(String(s.rate), s.source === "last_exchange" ? "last_exchange" : "manual");
        }
      })
      .catch(() => { if (active) setSugg(null); });
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectCurrencyId, docCurrencyId]);
  const rate = n(value);
  const hasAmount = amount != null && Number.isFinite(Number(amount));
  return (
    <label className="field" style={{ minWidth: 0 }}>
      <span>{label} (1 {projectCurrencyCode || "devise chantier"} = ? {docCurrencyCode || "devise du document"}){required ? "" : " — facultatif"}</span>
      <input
        type="number" step="any" min="0" inputMode="decimal"
        value={value}
        onChange={(e) => { touched.current = true; onChange(e.target.value, "manual"); }}
        required={!!required}
        placeholder="ex. 2850"
      />
      {sugg?.rate ? (
        <small className="muted">
          Suggestion : {fmtRate(sugg.rate)} ({FX_SOURCE_LABEL[sugg.source] || "taux précédent"}{sugg.date ? `, ${String(sugg.date).slice(0, 10)}` : ""}){sugg.inverted ? " — taux inversé" : ""}
        </small>
      ) : (
        <small className="muted">Aucun taux connu entre ces deux devises : saisissez-le.</small>
      )}
      {rate > 0 && hasAmount && (
        <small style={{ color: "var(--ink-700, #334155)" }}>≈ {money(Number(amount) / rate, projectCurrencyCode)}</small>
      )}
      {optional && <small className="muted">Sans taux, ce bon de commande ne sera pas compté dans le suivi budgétaire.</small>}
    </label>
  );
}

// Fixer / corriger le taux d'un document en autre devise (PATCH /documents/:id/fx-rate).
function FxRateModal({ doc, projectCurrencyId, projectCurrencyCode, onClose, onSaved }) {
  const [rate, setRate] = React.useState(doc.fxRate != null ? String(doc.fxRate) : "");
  const [source, setSource] = React.useState(doc.fxRateSource || "manual");
  const [paidRate, setPaidRate] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const needsPaidRate = n(doc.paidAmount) > 0 && !(n(doc.paidAmountProjectCcy) > 0);
  const save = async (e) => {
    e.preventDefault();
    if (!(n(rate) > 0)) { setError("Taux invalide."); return; }
    setError(""); setBusy(true);
    try {
      const r = await api.setDocumentFxRate(doc.id, {
        fx_rate: n(rate),
        fx_rate_source: source,
        ...(needsPaidRate && n(paidRate) > 0 ? { paid_fx_rate: n(paidRate) } : {}),
      });
      onSaved(r);
    } catch (err) { setError(err.message || String(err)); setBusy(false); }
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save}>
        <div className="modal-head">
          <div><h2 className="font-display">Fixer le taux — {doc.number || `#${doc.id}`}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <FxRateField
            required
            label="Taux du document"
            projectCurrencyId={projectCurrencyId} projectCurrencyCode={projectCurrencyCode}
            docCurrencyId={doc.currencyId} docCurrencyCode={doc.currencyCode}
            value={rate}
            onChange={(v, src) => { setRate(v); setSource(src || "manual"); }}
            amount={n(doc.totalTtc)}
          />
          {needsPaidRate && (
            <label className="field" style={{ minWidth: 0 }}>
              <span>Taux appliqué aux règlements déjà faits (1 {projectCurrencyCode || "devise chantier"} = ? {doc.currencyCode || "devise du document"})</span>
              <input type="number" step="any" min="0" inputMode="decimal" value={paidRate} onChange={(e) => setPaidRate(e.target.value)} placeholder="facultatif" />
              <small className="muted">Ce bon de commande a déjà {money(doc.paidAmount, doc.currencyCode)} de règlements sans contre-valeur : indiquez le taux payé pour calculer l'écart de change.</small>
            </label>
          )}
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer le taux"}</button>
        </div>
      </form>
    </div>
  );
}

// Depense par nature (decaisse reel, total == "Deja depense"), replie par defaut.
function SpentByNature({ budget, budgetCur, defaultOpen = false }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const rows = Array.isArray(budget?.spent_by_nature) ? budget.spent_by_nature : [];
  if (!rows.length) return null;
  const total = rows.reduce((s, r) => s + Math.round(Number(r.amount || 0) * 100), 0) / 100;
  return (
    <div style={{ marginTop: 8, fontSize: 12 }}>
      <button type="button" className="link" aria-expanded={open} aria-controls="spent-by-nature" onClick={() => setOpen((v) => !v)}>
        {open ? "▾" : "▸"} Dépensé par nature
      </button>
      {open && (
        <div id="spent-by-nature" style={{ marginTop: 6, maxWidth: 420 }}>
          {rows.map((r) => (
            <div key={r.nature} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "2px 0", color: "var(--ink-500)" }}>
              <span>{r.label}</span><strong style={{ color: "var(--ink-900, #111)" }}>{money(r.amount, budgetCur)}</strong>
            </div>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "4px 0 0", borderTop: "1px solid var(--line, #e5e7eb)", marginTop: 4 }}>
            <span>Total</span><strong>{money(total, budgetCur)}</strong>
          </div>
        </div>
      )}
    </div>
  );
}

// Lignes multi-devise du suivi budgétaire : convertis / non comptés / écart de change.
function BudgetFxLines({ budget, budgetCur }) {
  if (!budget) return null;
  const converted = (budget.converted_amounts || []).filter((c) => n(c.converted_amount) > 0 || n(c.origin_amount) > 0);
  const uncounted = budget.other_currency_amounts || [];
  const pending = n(budget.po_without_fx_rate_count);
  const gl = n(budget.fx_gain_loss);
  const hasGl = budget.fx_gain_loss != null && (gl !== 0 || (budget.fx_gain_loss_by_currency || []).length > 0);
  if (!converted.length && !uncounted.length && !pending && !hasGl) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11, color: "var(--ink-500)", marginBottom: 8 }}>
      {converted.map((c, i) => (
        <span key={c.currency_id ?? i}>
          dont <strong>{money(c.converted_amount, budgetCur)}</strong> convertis ({money(c.origin_amount, c.currency_code)}, taux figé par document)
        </span>
      ))}
      {(uncounted.length > 0 || pending > 0) && (
        <span style={{ color: "var(--amber-700, #b45309)" }}>
          <Icon name="alert" /> non comptés : {uncounted.length ? uncounted.map((o) => money(o.amount, o.currency_code)).join(" + ") : "—"}
          {pending > 0 ? ` (taux à fixer, ${pending} BC)` : ""}
        </span>
      )}
      {hasGl && (
        <span style={{ color: gl > 0 ? "var(--emerald-600, #047857)" : gl < 0 ? "var(--rose-600, #b91c1c)" : undefined }}>
          Écart de change : <strong>{gl > 0 ? "+" : gl < 0 ? "−" : "±"}{money(Math.abs(gl), budgetCur)}</strong> {gl > 0 ? "(gain)" : gl < 0 ? "(perte)" : ""}
        </span>
      )}
    </div>
  );
}

// Taux PAR DEVISE d'un devis/facture (y compris multi-devises), modifiable à tout
// moment (PATCH /documents/:id/currency-rates). Champ vide = retirer le taux.
function CurrencyRatesModal({ docId, projectCurrencyId, projectCurrencyCode, onClose, onSaved }) {
  const [doc, setDoc] = React.useState(null);
  const [rates, setRates] = React.useState({}); // currencyId -> { value, source }
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    api.getDocument(docId).then((d) => {
      if (!active) return;
      setDoc(d);
      const init = {};
      (d.totalsByCurrency || []).forEach((t) => {
        init[t.currencyId] = { value: t.fxRate != null ? String(Number(t.fxRate)) : "", source: t.fxRateSource || "manual" };
      });
      setRates(init);
    }).catch((e) => { if (active) setError(e.message || String(e)); });
    return () => { active = false; };
  }, [docId]);
  const foreign = (doc?.totalsByCurrency || []).filter((t) => t.currencyId !== projectCurrencyId);
  const save = async (e) => {
    e.preventDefault();
    const bad = foreign.find((t) => String(rates[t.currencyId]?.value ?? "").trim() && !(n(rates[t.currencyId].value) > 0));
    if (bad) { setError(`Taux invalide pour ${bad.currencyCode || "une devise"}.`); return; }
    setError(""); setBusy(true);
    try {
      const r = await api.setDocumentCurrencyRates(docId, {
        rates: foreign.map((t) => {
          const v = String(rates[t.currencyId]?.value ?? "").trim();
          return v ? { currency_id: t.currencyId, fx_rate: n(v), fx_rate_source: rates[t.currencyId].source || "manual" } : { currency_id: t.currencyId, fx_rate: null };
        }),
      });
      onSaved(r);
    } catch (err) { setError(err.message || String(err)); setBusy(false); }
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save}>
        <div className="modal-head">
          <div><h2 className="font-display">Taux de change — {doc?.number || `#${docId}`}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        {!doc && !error && <p className="muted">Chargement…</p>}
        {doc && !foreign.length && <p className="muted">Ce document est entièrement en {projectCurrencyCode || "devise du chantier"} : aucun taux à fixer.</p>}
        {foreign.length > 0 && (
          <div className="form-grid">
            {foreign.map((t) => (
              <FxRateField
                key={t.currencyId}
                label={`Part en ${t.currencyCode || "autre devise"} : ${money(t.totalTtc, t.currencyCode)}`}
                projectCurrencyId={projectCurrencyId} projectCurrencyCode={projectCurrencyCode}
                docCurrencyId={t.currencyId} docCurrencyCode={t.currencyCode}
                value={rates[t.currencyId]?.value ?? ""}
                onChange={(v, src) => setRates((prev) => ({ ...prev, [t.currencyId]: { value: v, source: src || "manual" } }))}
                amount={n(t.totalTtc)}
              />
            ))}
            <small className="muted">Le taux reste modifiable à tout moment ; videz le champ pour retirer le taux (la part redevient « à convertir »).</small>
          </div>
        )}
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Fermer</button>
          {foreign.length > 0 && <button className="btn btn-amber grad-amber" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer les taux"}</button>}
        </div>
      </form>
    </div>
  );
}

// Parts en autre devise d'un total devis/facture : converties (taux par devise) / à convertir.
function DocFxNote({ converted, unconverted, budgetCur, onFix }) {
  const conv = (converted || []).filter((c) => n(c.origin_amount) > 0);
  const todo = (unconverted || []).filter((c) => n(c.amount) > 0);
  if (!conv.length && !todo.length) return null;
  return (
    <>
      {conv.map((c) => (
        <span key={`c${c.currency_id}`}>dont {money(c.converted_amount, budgetCur)} convertis ({money(c.origin_amount, c.currency_code)})</span>
      ))}
      {todo.length > 0 && (
        <span style={{ color: "var(--amber-700, #b45309)" }}>
          <Icon name="alert" /> + {todo.map((o) => money(o.amount, o.currency_code)).join(" + ")} à convertir
          {onFix && <> — <button type="button" className="link" onClick={(e) => { e.stopPropagation(); onFix(); }}>fixer le taux</button></>}
        </span>
      )}
    </>
  );
}

// Règlement d'un document (bon de commande / facture) — montant toujours dans
// la devise du document (le backend ne convertit pas), affichée en lecture seule.
function PaymentModal({ projectId, balance, currencyCode, currencyId, projectCurrencyId, projectCurrencyCode, onClose, onConfirm }) {
  const [amount, setAmount] = React.useState(Number.isFinite(Number(balance)) ? Number(Number(balance).toFixed(2)) : balance);
  // Compte source : par défaut le compte chantier si son solde dans la devise du paiement couvre le montant, sinon la Caisse.
  const [sources, setSources] = React.useState(null);
  const [sourceKey, setSourceKey] = React.useState("");
  const [sourceTouched, setSourceTouched] = React.useState(false);
  React.useEffect(() => {
    if (!projectId) return;
    api.projectPaymentSources(projectId).then(setSources).catch(() => setSources(null));
  }, [projectId]);
  const balanceIn = (opt) => (opt?.balances || []).find((b) => Number(b.currencyId) === Number(currencyId ?? projectCurrencyId))?.balance ?? 0;
  React.useEffect(() => {
    if (!sources || sourceTouched) return;
    const fund = sources.options.find((o) => o.key === "project_fund");
    setSourceKey(fund && n(balanceIn(fund)) >= n(amount) && n(amount) > 0 ? "project_fund" : "treasury:cash");
  }, [sources, amount, sourceTouched]);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [fxRate, setFxRate] = React.useState("");
  const [fxSource, setFxSource] = React.useState("manual");
  const foreign = isForeignCurrency(currencyId, currencyCode, projectCurrencyId, projectCurrencyCode);
  const save = async (e) => {
    e.preventDefault();
    if (!(n(amount) > 0)) { setError("Montant invalide."); return; }
    if (foreign && !(n(fxRate) > 0)) { setError("Le taux du jour est obligatoire : ce document est dans une autre devise que le chantier."); return; }
    setError(""); setBusy(true);
    try { await onConfirm(n(amount), foreign ? n(fxRate) : undefined, fxSource, sourceKey || undefined); }
    catch (err) { setError(err.message || String(err)); setBusy(false); }
  };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save}>
        <div className="modal-head">
          <div><h2 className="font-display">Enregistrer un règlement</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Solde dû</span>
            <input type="text" value={money(balance, currencyCode)} disabled />
          </label>
          <label className="field">
            <span>Montant réglé ({currencyCode || "—"})</span>
            <input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
          </label>
          {sources && (
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span>Compte source</span>
              <select value={sourceKey} onChange={(e) => { setSourceTouched(true); setSourceKey(e.target.value); }}>
                {sources.options.map((o) => {
                  const bal = (o.balances || []).filter((b) => n(b.balance) !== 0).map((b) => money(b.balance, b.currencyCode)).join(" + ");
                  return <option key={o.key} value={o.key}>{o.label}{bal ? ` — solde ${bal}` : ""}</option>;
                })}
              </select>
              <small className="muted">Seul le compte choisi est débité.</small>
            </label>
          )}
          {foreign && (
            <FxRateField
              required
              label="Taux du jour"
              projectCurrencyId={projectCurrencyId} projectCurrencyCode={projectCurrencyCode}
              docCurrencyId={currencyId} docCurrencyCode={currencyCode}
              value={fxRate}
              onChange={(v, src) => { setFxRate(v); setFxSource(src || "manual"); }}
              amount={n(amount)}
            />
          )}
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

// Déclaration d'une sortie (consommation) manuelle — rattachée à une phase du
// planning du chantier. Le backend force movementType: 'consumption'.
function StockMovementModal({ projectId, materials, onClose, onSaved }) {
  const [materialId, setMaterialId] = React.useState("");
  const [phaseId, setPhaseId] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);
  const [note, setNote] = React.useState("");
  const [phases, setPhases] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    api.phases(projectId).then((p) => setPhases(p || [])).catch(() => setPhases([]));
  }, [projectId]);

  const selected = (materials || []).find((m) => String(m.id) === String(materialId));
  const maxQty = selected ? Math.max(0, n(selected.remaining)) : undefined;
  const noMaterials = !(materials || []).length;

  const save = async (e) => {
    e.preventDefault();
    setError("");
    if (!materialId) { setError("Choisissez un matériau."); return; }
    if (!(n(quantity) > 0)) { setError("La quantité doit être supérieure à 0."); return; }
    if (maxQty != null && n(quantity) > maxQty) { setError(`Stock insuffisant : ${maxQty} ${selected.unit || ""} restant(s)`); return; }
    setBusy(true);
    try {
      await api.createStockMovement({
        project_id: Number(projectId),
        material_id: Number(materialId),
        phase_id: phaseId ? Number(phaseId) : undefined,
        quantity: n(quantity),
        note: note.trim() || undefined,
      });
      onSaved();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save}>
        <div className="modal-head">
          <div><h2 className="font-display">Déclarer une sortie de stock</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        {noMaterials && <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>Aucun matériau en stock sur ce chantier : réceptionnez d'abord un bon de commande.</div>}
        <div className="form-grid">
          <label className="field">
            <span>Matériau</span>
            <select value={materialId} onChange={(e) => setMaterialId(e.target.value)} required>
              <option value="">—</option>
              {(materials || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            {selected && <small className="muted">Restant : {maxQty} {selected.unit}</small>}
          </label>
          <label className="field">
            <span>Phase</span>
            <select value={phaseId} onChange={(e) => setPhaseId(e.target.value)}>
              <option value="">—</option>
              {phases.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            {!phases.length && <small className="muted">Aucune phase : créez-en dans le Planning (facultatif).</small>}
          </label>
          <label className="field">
            <span>Quantité</span>
            <input type="number" min="0.001" step="any" max={maxQty != null ? maxQty : undefined} value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
          </label>
          <label className="field"><span>Note (optionnel)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 50 }} placeholder="Précisions…" /></label>
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !materialId || noMaterials}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

/* ── Sous-traitants ────────────────────────────────────────────────────── */
const SUBCONTRACTOR_STATUS_TONE = { Actif: "emerald", En_cours: "amber", Termine: "ink", "Terminé": "ink" };

function SousTraitants({ projects, canMutate, fixedProjectId }) {
  const [subs, setSubs] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const load = React.useCallback(() => {
    setLoading(true);
    api.subcontractors().then((rows) => setSubs(rows || [])).catch(() => setSubs([])).finally(() => setLoading(false));
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const visibleSubs = fixedProjectId ? subs.filter((s) => (s.projectId ?? s.project_id) === fixedProjectId) : subs;

  const save = async (form) => {
    setBusy(true); setError("");
    try {
      const payload = {
        name: form.name, trade: form.trade || null, project_id: form.project_id ? Number(form.project_id) : null,
        contract_amount: form.fee_mode === "percent_materials" ? 0 : n(form.contract_amount), currency_id: form.currency_id ? Number(form.currency_id) : null,
        fee_mode: form.fee_mode || null,
        fee_percent: form.fee_mode === "percent_materials" ? n(form.fee_percent) : null,
        fee_bases: form.fee_mode === "percent_materials" ? (form.fee_bases.length ? form.fee_bases : ["materials"]) : null,
        status: form.status || "En_cours",
      };
      form.id ? await api.updateSubcontractor(form.id, payload) : await api.createSubcontractor(payload);
      setModal(null); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  const siteName = (s) => projects.find((p) => p.id === s.projectId)?.name || "—";

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Partenaires</p><h2 className="title font-display">Sous-traitants</h2></div>
        <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro")} onClick={() => setModal({ projectId: fixedProjectId ?? undefined })}><Icon name="userPlus" /> Ajouter</button>
      </div>
      {loading ? (
        <div className="card pad"><span className="muted">Chargement…</span></div>
      ) : !visibleSubs.length ? (
        <div className="card pad"><span className="muted">Aucun sous-traitant enregistré.</span></div>
      ) : (
        <div className="g3">
          {visibleSubs.map((s) => (
            <div className="card pad" key={s.id} onClick={() => canMutate && setModal(s)} style={{ cursor: canMutate ? "pointer" : "default" }}>
              <div className="sub-head">
                <span className="sub-ic" style={{ background: "#0f172a" }}><Icon name="wrench" /></span>
                <div><div style={{ fontWeight: 600, fontSize: 14 }}>{s.name}</div><div style={{ fontSize: 12, color: "var(--ink-500)" }}>{s.trade || "—"}</div></div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <span style={{ color: "var(--ink-500)" }}>{siteName(s)}</span>
                <span style={{ fontWeight: 600 }}>{s.feeMode === "percent_materials" ? `${s.feePercent ?? 0} % des bases choisies` : money(s.contractAmount, s.currencyCode)}</span>
              </div>
              <div style={{ marginTop: 8 }}><span className={`chip ${SUBCONTRACTOR_STATUS_TONE[s.status] || "ink"}`}>{s.status?.replace(/_/g, " ")}</span></div>
            </div>
          ))}
        </div>
      )}
      {modal && <SubcontractorModal modal={modal} projects={projects} busy={busy} error={error} onClose={() => setModal(null)} onSave={save} />}
    </>
  );
}
const FEE_BASES = [
  { code: "materials", label: "Matériaux achetés" },
  { code: "labor", label: "Main-d'œuvre" },
  { code: "handling", label: "Manutention et transport" },
  { code: "other", label: "Autres" },
  { code: "accepted_quote", label: "Devis accepté" },
];
function SubcontractorModal({ modal, projects, busy, error, onClose, onSave }) {
  const project = projects.find((p) => p.id === modal.projectId);
  const [form, setForm] = React.useState(() => ({
    id: modal.id, name: modal.name || "", trade: modal.trade || "", project_id: modal.projectId || "",
    contract_amount: modal.contractAmount ?? 0, currency_id: modal.currencyId || project?.currencyId || "", status: modal.status || "En_cours",
    fee_mode: modal.feeMode || (n(modal.contractAmount) > 0 ? "fixed" : ""),
    fee_percent: modal.feePercent ?? "",
    fee_bases: modal.feeBases ? String(modal.feeBases).split(",").filter((c) => FEE_BASES.some((b) => b.code === c)) : ["materials"],
  }));
  // Aperçu du dû en mode % : bases du chantier (synthèse budget), calcul identique au backend.
  const [feeSummary, setFeeSummary] = React.useState(null);
  React.useEffect(() => {
    if (form.project_id) api.budgetSummary(form.project_id).then(setFeeSummary).catch(() => setFeeSummary(null));
    else setFeeSummary(null);
  }, [form.project_id]);
  const feeBaseAmount = (code) => code === "accepted_quote" ? n(feeSummary?.quote_accepted) : n((feeSummary?.spent_by_nature || []).find((r) => r.nature === code)?.amount);
  const feePreview = (n(form.fee_percent) / 100) * form.fee_bases.reduce((t, c) => t + feeBaseAmount(c), 0);
  const toggleBase = (code) => setForm((c) => ({ ...c, fee_bases: c.fee_bases.includes(code) ? c.fee_bases.filter((x) => x !== code) : [...c.fee_bases, code] }));
  const currencies = useCurrencies();
  const feeCur = resolveCurrencyCode(currencies, form.currency_id) || project?.currencyCode;
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
        <div className="modal-head">
          <div><h2 className="font-display">{form.id ? "Modifier le sous-traitant" : "Nouveau sous-traitant"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <Field label="Nom" value={form.name} onChange={(v) => set("name", v)} required />
          <Field label="Corps de métier" value={form.trade} onChange={(v) => set("trade", v)} />
          <label className="field">
            <span>Chantier</span>
            <select value={form.project_id} onChange={(e) => set("project_id", e.target.value)}>
              <option value="">— Aucun —</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Honoraires</span>
            <select value={form.fee_mode} onChange={(e) => set("fee_mode", e.target.value)}>
              <option value="">Aucun</option>
              <option value="fixed">Montant fixe</option>
              <option value="percent_materials">Pourcentage (choix des bases)</option>
            </select>
          </label>
          {form.fee_mode === "fixed" && <Field label="Montant contrat" type="number" value={form.contract_amount} onChange={(v) => set("contract_amount", v)} />}
          {form.fee_mode === "percent_materials" && (
            <>
              <label className="field">
                <span>Pourcentage (%)</span>
                <input type="number" min="0" max="100" step="any" value={form.fee_percent} onChange={(e) => set("fee_percent", e.target.value)} required />
              </label>
              <div className="field" style={{ gridColumn: "1 / -1" }}>
                <span>% de :</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
                  {FEE_BASES.map((b) => (
                    <label key={b.code} style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 36 }}>
                      <input type="checkbox" checked={form.fee_bases.includes(b.code)} onChange={() => toggleBase(b.code)} />
                      {b.label}
                    </label>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: "var(--ink-500)", marginTop: 4 }}>
                  {form.project_id ? `Dû calculé : ${money(feePreview, feeCur)} (sur les montants actuels du chantier)` : "Choisir un chantier pour voir le dû calculé."}
                </div>
              </div>
            </>
          )}
          <label className="field">
            <span>Devise</span>
            <CurrencyPicker value={form.currency_id} onChange={(id) => set("currency_id", id)} currencies={currencies} />
          </label>
          <label className="field">
            <span>Statut</span>
            <select value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="En_cours">En cours</option>
              <option value="Actif">Actif</option>
              <option value="Termine">Terminé</option>
            </select>
          </label>
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !form.name || (form.fee_mode === "percent_materials" && (form.fee_percent === "" || !form.fee_bases.length))}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

/* ── Équipes ───────────────────────────────────────────────────────────── */
const CREW_STATUS_TONE = { Actif: "emerald", "En_pause": "amber", Termine: "ink", "Terminé": "ink" };
function Equipes({ canMutate }) {
  const [sub, setSub] = React.useState("equipes"); // "equipes" | "ouvriers"
  const [crews, setCrews] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const load = React.useCallback(() => {
    setLoading(true);
    api.crews().then((rows) => setCrews(rows || [])).catch(() => setCrews([])).finally(() => setLoading(false));
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const save = async (form) => {
    setBusy(true); setError("");
    try {
      const payload = { name: form.name, people: n(form.people), site: form.site || null, status: form.status || "Actif", lead: form.lead || null };
      form.id ? await api.updateCrew(form.id, payload) : await api.createCrew(payload);
      setModal(null); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  const remove = async (id) => {
    if (!window.confirm("Supprimer cette équipe ?")) return;
    try { await api.deleteCrew(id); load(); }
    catch (err) { setError(err.message || String(err)); }
  };

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Ressources humaines</p><h2 className="title font-display">Équipes</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <div className="seg" role="tablist" style={{ display: "flex", gap: 4, background: "var(--ink-100)", borderRadius: 10, padding: 3 }}>
            <button type="button" className={`btn ${sub === "equipes" ? "btn-dark" : "btn-ghost"}`} style={{ padding: "6px 12px", fontSize: 13 }} onClick={() => setSub("equipes")}>Équipes</button>
            <button type="button" className={`btn ${sub === "ouvriers" ? "btn-dark" : "btn-ghost"}`} style={{ padding: "6px 12px", fontSize: 13 }} onClick={() => setSub("ouvriers")}>Ouvriers</button>
          </div>
          {sub === "equipes" && <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro")} onClick={() => setModal({})}><Icon name="userPlus" /> Nouvelle équipe</button>}
        </div>
      </div>

      {sub === "equipes" ? (
        <>
          {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, marginBottom: 8 }}>{error}</div>}

          <div className="card table-card">
            <table className="bp card-table">
              <thead><tr><th>Équipe</th><th>Chef d'équipe</th><th>Effectif</th><th>Chantier</th><th>Statut</th><th></th></tr></thead>
              <tbody>
                {loading ? <tr><td colSpan={6} className="muted">Chargement…</td></tr> :
                  !crews.length ? <tr><td colSpan={6} className="muted">Aucune équipe enregistrée.</td></tr> :
                  crews.map((c) => (
                    <tr key={c.id}>
                      <td data-label="Équipe" style={{ fontWeight: 500 }}>{c.name}</td>
                      <td data-label="Chef d'équipe" style={{ color: "var(--ink-500)" }}>{c.lead || "—"}</td>
                      <td data-label="Effectif">{n(c.people)}</td>
                      <td data-label="Chantier" style={{ color: "var(--ink-500)" }}>{c.site || "—"}</td>
                      <td data-label="Statut"><span className={`chip ${CREW_STATUS_TONE[c.status] || "ink"}`}>{c.status ? c.status.replace(/_/g, " ") : "—"}</span></td>
                      <td data-label="">
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {canMutate && can("update-batipro") && <button className="link" onClick={() => setModal(c)}>Modifier</button>}
                          {canMutate && can("delete-batipro") && <button className="link link-danger" onClick={() => remove(c.id)}>Suppr.</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {modal && <CrewModal modal={modal} busy={busy} error={error} onClose={() => setModal(null)} onSave={save} />}
        </>
      ) : (
        <Ouvriers crews={crews} canMutate={canMutate} />
      )}
    </>
  );
}

/* ── Ouvriers nominatifs (rattachés à une équipe) ─────────────────────── */
const WORKER_ROLES = ["Maçon", "Chef d'équipe", "Électricien", "Plombier", "Menuisier", "Peintre", "Manœuvre", "Ferrailleur", "Autre"];
function Ouvriers({ crews, canMutate }) {
  const [workers, setWorkers] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [modal, setModal] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [currencies, setCurrencies] = React.useState([]);

  const load = React.useCallback(() => {
    setLoading(true);
    api.listWorkers().then((rows) => setWorkers(rows || [])).catch(() => setWorkers([])).finally(() => setLoading(false));
  }, []);
  React.useEffect(() => { load(); }, [load]);
  React.useEffect(() => {
    api.currencies().then((r) => {
      const arr = Array.isArray(r) ? r : (r?.data || r?.getAllCurrency || []);
      setCurrencies((arr || []).filter((c) => String(c.status) === "true" || c.status === true));
    }).catch(() => setCurrencies([]));
  }, []);

  const currencyLabel = (id) => {
    const c = currencies.find((x) => String(x.id) === String(id));
    return c ? (c.currencyCode || c.currencyName || c.name) : null;
  };

  const save = async (form) => {
    setBusy(true); setError("");
    try {
      const payload = {
        fullName: form.fullName, role: form.role || null, phone: form.phone || null,
        dailyRate: n(form.dailyRate), currencyId: form.currencyId ? Number(form.currencyId) : null,
        crewId: form.crewId ? Number(form.crewId) : null,
      };
      form.id ? await api.updateWorker(form.id, payload) : await api.createWorker(payload);
      setModal(null); load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  const remove = async (id) => {
    if (!window.confirm("Retirer cet ouvrier ? (désactivation, l'historique est conservé)")) return;
    try { await api.deleteWorker(id); load(); }
    catch (err) { setError(err.message || String(err)); }
  };

  return (
    <>
      <div className="topbar" style={{ marginTop: 12 }}>
        <div><p className="eyebrow">Ressources humaines</p><h2 className="title font-display">Ouvriers</h2></div>
        <button className="btn btn-amber grad-amber" disabled={!canMutate || !can("create-batipro")} onClick={() => setModal({})}><Icon name="userPlus" /> Nouvel ouvrier</button>
      </div>

      {error && <div style={{ color: "var(--rose-600, #b91c1c)", fontSize: 13, marginBottom: 8 }}>{error}</div>}

      <div className="card table-card">
        <table className="bp card-table">
          <thead><tr><th>Nom</th><th>Rôle</th><th>Téléphone</th><th>Taux journalier</th><th>Équipe</th><th></th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={6} className="muted">Chargement…</td></tr> :
              !workers.length ? <tr><td colSpan={6} className="muted">Aucun ouvrier enregistré.</td></tr> :
              workers.map((w) => {
                const crew = crews.find((c) => String(c.id) === String(w.crewId));
                return (
                  <tr key={w.id}>
                    <td data-label="Nom" style={{ fontWeight: 500 }}>{w.fullName}</td>
                    <td data-label="Rôle" style={{ color: "var(--ink-500)" }}>{w.role || "—"}</td>
                    <td data-label="Téléphone" style={{ color: "var(--ink-500)" }}>{w.phone || "—"}</td>
                    <td data-label="Taux journalier">{w.dailyRate != null ? money(w.dailyRate, w.currencyCode || currencyLabel(w.currencyId)) : "—"}</td>
                    <td data-label="Équipe" style={{ color: "var(--ink-500)" }}>{crew?.name || "—"}</td>
                    <td data-label="">
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {canMutate && can("update-batipro") && <button className="link" onClick={() => setModal(w)}>Modifier</button>}
                        {canMutate && can("delete-batipro") && <button className="link link-danger" onClick={() => remove(w.id)}>Suppr.</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {modal && (
        <WorkerModal modal={modal} crews={crews} currencies={currencies} busy={busy} error={error} onClose={() => setModal(null)} onSave={save} />
      )}
    </>
  );
}
function WorkerModal({ modal, crews, currencies, busy, error, onClose, onSave }) {
  const [form, setForm] = React.useState(() => ({
    id: modal.id, fullName: modal.fullName || "", role: modal.role || WORKER_ROLES[0],
    phone: modal.phone || "+243", dailyRate: modal.dailyRate ?? 0,
    currencyId: modal.currencyId || "", crewId: modal.crewId || "",
  }));
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
        <div className="modal-head">
          <div><h2 className="font-display">{form.id ? "Modifier l'ouvrier" : "Nouvel ouvrier"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <Field label="Nom complet" value={form.fullName} onChange={(v) => set("fullName", v)} required />
          <label className="field">
            <span>Rôle</span>
            <select value={form.role} onChange={(e) => set("role", e.target.value)}>
              {WORKER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          {/* Téléphone international — défaut RDC +243 (pas de composant PhoneInput partagé dans batipro-app). */}
          <Field label="Téléphone" type="tel" value={form.phone} onChange={(v) => set("phone", v)} />
          <Field label="Taux journalier" type="number" value={form.dailyRate} onChange={(v) => set("dailyRate", v)} />
          <label className="field">
            <span>Devise</span>
            <CurrencyPicker value={form.currencyId} onChange={(id) => set("currencyId", id)} currencies={currencies} />
          </label>
          <label className="field">
            <span>Équipe</span>
            <select value={form.crewId} onChange={(e) => set("crewId", e.target.value)}>
              <option value="">— Sans équipe —</option>
              {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !form.fullName}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}
function CrewModal({ modal, busy, error, onClose, onSave }) {
  const [form, setForm] = React.useState(() => ({
    id: modal.id, name: modal.name || "", lead: modal.lead || "", people: modal.people ?? 0,
    site: modal.site || "", status: modal.status || "Actif",
  }));
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
        <div className="modal-head">
          <div><h2 className="font-display">{form.id ? "Modifier l'équipe" : "Nouvelle équipe"}</h2></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          <Field label="Nom de l'équipe" value={form.name} onChange={(v) => set("name", v)} required />
          <Field label="Chef d'équipe" value={form.lead} onChange={(v) => set("lead", v)} />
          <Field label="Effectif" type="number" value={form.people} onChange={(v) => set("people", v)} />
          <Field label="Chantier" value={form.site} onChange={(v) => set("site", v)} />
          <label className="field">
            <span>Statut</span>
            <select value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="Actif">Actif</option>
              <option value="En_pause">En pause</option>
              <option value="Termine">Terminé</option>
            </select>
          </label>
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !form.name}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}

/* ── Pointage (présence journalière par chantier) ─────────────────────── */
const ATTENDANCE_STATUSES = [
  { id: "present", label: "Présent", tone: "emerald" },
  { id: "absent", label: "Absent", tone: "rose" },
  { id: "partiel", label: "Partiel", tone: "amber" },
  { id: "conge", label: "Congé", tone: "ink" },
];
function todayInputValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function Pointage({ projects, canMutate }) {
  const [projectId, setProjectId] = React.useState(projects[0]?.id ?? null);
  const [date, setDate] = React.useState(todayInputValue());
  const [workers, setWorkers] = React.useState([]);
  const [entries, setEntries] = React.useState({}); // workerId -> { status, hours, notes }
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");

  const selected = projects.find((p) => p.id === projectId);
  // Filtre par équipe assignée au chantier si l'info existe sur le projet, sinon tous les ouvriers actifs.
  const projectCrewId = selected?.crewId ?? selected?.crew_id ?? null;
  const visibleWorkers = projectCrewId
    ? workers.filter((w) => String(w.crewId) === String(projectCrewId))
    : workers;

  const load = React.useCallback(() => {
    if (!projectId) { setWorkers([]); setEntries({}); setLoading(false); return; }
    setLoading(true); setNotice("");
    Promise.all([api.listWorkers(), api.getAttendance(projectId, { date })])
      .then(([w, att]) => {
        setWorkers(w || []);
        const map = {};
        for (const a of att || []) {
          map[a.workerId] = { id: a.id, status: a.status || "present", hours: a.hours ?? "", notes: a.notes || "" };
        }
        setEntries(map);
      })
      .catch((e) => { setWorkers([]); setEntries({}); setError(e.message || String(e)); })
      .finally(() => setLoading(false));
  }, [projectId, date]);
  React.useEffect(() => { load(); }, [load]);

  const setEntry = (workerId, patch) => {
    setEntries((c) => ({ ...c, [workerId]: { status: "present", hours: "", notes: "", ...c[workerId], ...patch } }));
  };

  const save = async () => {
    if (!projectId) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const payload = visibleWorkers.map((w) => {
        const e = entries[w.id] || { status: "present" };
        return {
          workerId: w.id,
          status: e.status || "present",
          hours: e.status === "partiel" && e.hours !== "" ? Number(e.hours) : undefined,
          notes: e.notes || undefined,
        };
      });
      await api.saveAttendance(projectId, payload);
      setNotice("Pointage enregistré.");
      load();
    } catch (err) { setError(err.message || String(err)); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="topbar">
        <div><p className="eyebrow">Suivi</p><h2 className="title font-display">Pointage</h2></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select value={projectId ?? ""} onChange={(e) => setProjectId(Number(e.target.value) || null)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ minHeight: 40, borderRadius: 8, border: "1px solid var(--ink-200)", padding: "0 10px" }} />
        </div>
      </div>

      {error && <div className="inline-error">{error}</div>}
      {notice && <div style={{ color: "var(--emerald-600)", fontSize: 13, marginBottom: 8, fontWeight: 600 }}>{notice}</div>}

      <div className="card pad">
        {loading ? <p className="muted">Chargement…</p> :
          !visibleWorkers.length ? <p className="muted">Aucun ouvrier {projectCrewId ? "dans l'équipe de ce chantier" : "enregistré"}.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {visibleWorkers.map((w) => {
              const e = entries[w.id] || { status: "present", hours: "", notes: "" };
              return (
                <div key={w.id} className="card" style={{ padding: 12, border: "1px solid var(--line)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{w.fullName}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{w.role || "—"}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {ATTENDANCE_STATUSES.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={!canMutate}
                        className={`chip ${e.status === s.id ? s.tone : "ink"}`}
                        style={{ minHeight: 40, minWidth: 84, fontSize: 13, cursor: canMutate ? "pointer" : "default", border: e.status === s.id ? "2px solid currentColor" : "1px solid transparent" }}
                        onClick={() => setEntry(w.id, { status: s.id })}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  {e.status === "partiel" && (
                    <div style={{ marginTop: 8 }}>
                      <label className="field" style={{ maxWidth: 160 }}>
                        <span>Heures effectuées</span>
                        <input type="number" min="0" step="0.5" value={e.hours} disabled={!canMutate}
                          onChange={(ev) => setEntry(w.id, { hours: ev.target.value })} />
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {Boolean(visibleWorkers.length) && (
        <div style={{ position: "sticky", bottom: 0, paddingTop: 12, background: "linear-gradient(to top, var(--bg, #f6f7f9) 60%, transparent)" }}>
          <button className="btn btn-amber grad-amber" style={{ width: "100%", minHeight: 48, fontSize: 16 }} disabled={!canMutate || busy || !projectId} onClick={save}>
            {busy ? "Enregistrement…" : "Enregistrer le pointage"}
          </button>
        </div>
      )}
    </>
  );
}

/* ── Modal création (chantier / matériau) ──────────────────────────────── */
function payloadFor(kind, form) {
  if (kind === "project") {
    return {
      code: form.code || `BAT-${Date.now()}`, name: form.name, client: form.client || null, manager: form.manager || null,
      status: form.status || "Planifie", budget: n(form.budget), spent: n(form.spent),
      // En edition, la devise d'un chantier existant n'est jamais renvoyee (documents deja emis).
      ...(form.id && form.currency_id ? {} : { currency_id: form.currency_id ? Number(form.currency_id) : null }),
      contract_amount: n(form.contractAmount), billed_amount: n(form.billedAmount),
      due_date: form.dueDate || form.due || null, location: form.location || null, risk: form.risk || "Faible",
      owner_name: (form.ownerName || "").trim() || null,
      owner_phone: form.ownerPhone || null,
      owner_sms_enabled: form.ownerPhone && form.ownerSmsEnabled ? 1 : 0,
      domus_visible: form.domusVisible ? 1 : 0,
    };
  }
  return { name: form.name, unit: form.unit || "unite", stock: n(form.stock), min_stock: n(form.minStock ?? form.min), reserved: n(form.reserved), supplier: form.supplier || null, supplier_id: form.supplier_id ? Number(form.supplier_id) : null };
}
function RecordModal({ modal, materials = [], busy, error, onClose, onSave, onRestock }) {
  const { kind } = modal;
  const editing = kind === "project" ? modal.project : null;
  const [form, setForm] = React.useState(() => (kind === "project"
    ? (editing
      ? {
        id: editing.id, code: editing.code, name: editing.name || "", client: editing.client || "", manager: editing.manager || "",
        status: editing.status || "Planifie", risk: editing.risk || "Faible", progress: editing.progress || 0,
        budget: editing.budget ?? 0, spent: editing.spent ?? 0, currency_id: editing.currencyId || null,
        contractAmount: editing.contractAmount ?? 0, billedAmount: editing.billedAmount ?? 0,
        dueDate: editing.dueDate ? String(editing.dueDate).slice(0, 10) : "", location: editing.location || "",
        ownerName: editing.ownerName || "", ownerPhone: editing.ownerPhone || "", ownerSmsEnabled: Number(editing.ownerSmsEnabled) === 1,
        domusVisible: Number(editing.domusVisible) === 1,
      }
      : { name: "", status: "Planifie", risk: "Faible", progress: 0, budget: 0, spent: 0, ownerPhone: "", ownerSmsEnabled: false, domusVisible: false })
    : { name: "", unit: "unité", stock: 0, minStock: 0, reserved: 0 }));
  const set = (k, v) => setForm((c) => ({ ...c, [k]: v }));
  const [suppliers, setSuppliers] = React.useState([]);
  const [currencies, setCurrencies] = React.useState([]);
  React.useEffect(() => {
    if (kind !== "material") return;
    api.suppliers("goods").then((r) => {
      const arr = Array.isArray(r) ? r : (r?.getAllSupplier || r?.data || []);
      setSuppliers((arr || []).filter((s) => String(s.status) === "true"));
    }).catch(() => setSuppliers([]));
  }, [kind]);
  React.useEffect(() => {
    if (kind !== "project") return;
    api.currencies().then((r) => {
      const arr = Array.isArray(r) ? r : (r?.data || r?.getAllCurrency || []);
      setCurrencies((arr || []).filter((c) => String(c.status) === "true" || c.status === true));
    }).catch(() => setCurrencies([]));
  }, [kind]);
  const normName = String(form.name || "").trim().toLowerCase();
  let dup = null;
  if (kind === "material" && !form.id && normName) {
    const hit = materials.find((m) => String(m.name || "").trim().toLowerCase() === normName);
    if (hit) dup = { id: hit.id, name: hit.name, unit: hit.unit, stock: hit.stock };
    else if (modal.serverDup && String(modal.serverDup.name || "").trim().toLowerCase() === normName) {
      dup = { id: modal.serverDup.id, name: form.name.trim(), unit: modal.serverDup.unit, stock: undefined };
    }
  }
  const canSave = Boolean(form.name) && !dup;
  const phoneInvalid = kind === "project" && Boolean(form.ownerPhone) && !isValidPhoneNumber(form.ownerPhone);
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => { e.preventDefault(); if (phoneInvalid) return; onSave(kind, form); }}>
        <div className="modal-head">
          <div><h2 className="font-display">{kind === "project" ? (editing ? "Modifier le chantier" : "Nouveau chantier") : "Nouveau matériau"}</h2><p>BâtiPro Construction</p></div>
          <button type="button" className="icon-btn" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="form-grid">
          {kind === "project" ? (
            <>
              <Field label="Nom" value={form.name} onChange={(v) => set("name", v)} required />
              <Field label="Client" value={form.client || ""} onChange={(v) => set("client", v)} />
              <Field label="Responsable" value={form.manager || ""} onChange={(v) => set("manager", v)} />
              <Field label="Lieu" value={form.location || ""} onChange={(v) => set("location", v)} />
              <label className="field">
                <span>Devise</span>
                <CurrencyPicker value={form.currency_id || ""} onChange={(id) => set("currency_id", id || null)} currencies={currencies} disabled={Boolean(editing?.currencyId)} />
              </label>
              <Field label="Budget (coût)" type="number" value={form.budget} onChange={(v) => set("budget", v)} />
              <Field label="Montant contrat (client)" type="number" value={form.contractAmount} onChange={(v) => set("contractAmount", v)} />
              <Field label="Échéance" type="date" value={form.dueDate || ""} onChange={(v) => set("dueDate", v)} />
              <Field label="Nom du propriétaire" value={form.ownerName || ""} onChange={(v) => set("ownerName", v)} />
              <BatiproPhoneField
                label="Téléphone du propriétaire"
                value={form.ownerPhone}
                error={phoneInvalid ? "Numéro de téléphone invalide pour le pays sélectionné." : ""}
                onChange={(v) => setForm((c) => ({ ...c, ownerPhone: v, ownerSmsEnabled: v ? c.ownerSmsEnabled : false }))}
              />
              <label className={`owner-sms-toggle ${form.ownerPhone ? "" : "disabled"}`}>
                <input type="checkbox" aria-describedby={form.ownerPhone ? undefined : "owner-sms-hint"} disabled={!form.ownerPhone} checked={Boolean(form.ownerPhone && form.ownerSmsEnabled)} onChange={(e) => set("ownerSmsEnabled", e.target.checked)} />
                <span>Envoyer des SMS au propriétaire (dépenses, devis, avancement)</span>
              </label>
              {!form.ownerPhone && <small id="owner-sms-hint" className="owner-sms-hint">Renseignez un numéro pour activer les SMS.</small>}
              <label className="owner-sms-toggle">
                <input type="checkbox" checked={Boolean(form.domusVisible)} onChange={(e) => set("domusVisible", e.target.checked)} />
                <span>Afficher dans Domus (bien « En construction »)</span>
              </label>
            </>
          ) : (
            <>
              <Field label="Matériau" value={form.name} onChange={(v) => set("name", v)} required />
              {dup && (
                <div role="alert" className="login-error dup-banner">
                  <span>« {dup.name} » existe déjà{dup.stock != null ? ` (${n(dup.stock)} ${dup.unit || ""})` : ""}.</span>
                  <button type="button" className="btn btn-amber grad-amber" onClick={() => onRestock && onRestock(dup)}>Ajouter au stock</button>
                </div>
              )}
              <label className="field">
                <span>Unité</span>
                <select value={form.unit} onChange={(e) => set("unit", e.target.value)}>
                  {(MATERIAL_UNITS.includes(form.unit) ? MATERIAL_UNITS : [...MATERIAL_UNITS, form.unit]).map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </label>
              <Field label="Stock" type="number" value={form.stock} onChange={(v) => set("stock", v)} />
              <Field label="Seuil minimum" type="number" value={form.minStock} onChange={(v) => set("minStock", v)} />
              <Field label="Réservé" type="number" value={form.reserved} onChange={(v) => set("reserved", v)} />
              <label className="field">
                <span>Fournisseur</span>
                <select value={form.supplier_id || ""} onChange={(e) => {
                  const id = e.target.value;
                  const s = suppliers.find((x) => String(x.id) === id);
                  setForm((c) => ({ ...c, supplier_id: id || null, supplier: s ? s.name : (id ? c.supplier : "") }));
                }}>
                  <option value="">— Choisir un fournisseur —</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.partyType === "individual" ? " (personne)" : ""}</option>)}
                </select>
              </label>
            </>
          )}
        </div>
        {error && <div className="login-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn-amber grad-amber" disabled={busy || !canSave || phoneInvalid}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </form>
    </div>
  );
}
function Field({ label, value, onChange, type = "text", required }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input required={required} type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export default AppShell;
