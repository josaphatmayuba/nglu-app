import { useEffect, useState } from "react";
import {
  LayoutDashboard, Building, Building2, MapPin, Users, FileSignature, FileCheck2,
  UserPlus, Wallet, Smartphone, Megaphone, Wrench, UserRound, HardHat, Settings, Home, Menu, LogOut, CloudUpload, TrendingUp, BedDouble,
  ShieldCheck, Receipt, Landmark, BarChart3, HandCoins, Coins,
} from "lucide-react";
import { LoginScreen, useAuthToken, useAuthUser, clearToken } from "./auth.jsx";
import { startRealtimeClient, stopRealtimeClient, useRealtimeStatus } from "./realtime.js";
import { outboxCount } from "./outbox.js";
import { t, useLang } from "./i18n.js";
import { Dashboard, Loading } from "./screens/dashboard.jsx";
import { Biens } from "./screens/biens.jsx";
import { CarteBiens } from "./screens/carte.jsx";
import { Locataires } from "./screens/locataires.jsx";
import { Proprietaires } from "./screens/proprietaires.jsx";
import { Delegues } from "./screens/delegues.jsx";
import { Communiques } from "./screens/communiques.jsx";
import { SousTraitants } from "./screens/sous-traitants.jsx";
import { Loyers, Paiement, PendingReceiptsBadge } from "./screens/loyers.jsx";
import { Maintenance } from "./screens/maintenance.jsx";
import { Depenses } from "./screens/depenses.jsx";
import { Hypotheque } from "./screens/hypotheque.jsx";
import { Prets } from "./screens/prets.jsx";
import { Pnl } from "./screens/pnl.jsx";
import { Baux } from "./screens/baux.jsx";
import { Reservations } from "./screens/reservations.jsx";
import { Reglages } from "./screens/reglages.jsx";
import { Portail } from "./screens/portail.jsx";
import { Contrats } from "./screens/contrats.jsx";
import { Onboarding } from "./screens/onboarding.jsx";
import { Prescreening } from "./screens/prescreening.jsx";
import { Forecast } from "./screens/forecast.jsx";
import { FondsSyndic, SyndicManagerSpace } from "./screens/syndic.jsx";
import { api } from "./api.js";
import { TenantOnboardingPublic } from "./screens/onboarding-public.jsx";
import { TenantPortalPublic } from "./screens/tenant-portal-public.jsx";
import { TenantReceiptUpload } from "./screens/tenant-receipt-upload.jsx";
import { OwnerPortalPublic } from "./screens/owner-portal-public.jsx";
import { DelegatePortalPublic } from "./screens/delegate-portal-public.jsx";
import { PrescreeningPublic } from "./screens/prescreening-public.jsx";
import { PublicReservationsPage } from "./screens/public-reservations.jsx";
import { useDeviceMode } from "./data.js";
import { DateRangeBar, DateRangeProvider } from "./dateRange.jsx";
import { DialogProvider } from "./components/Dialog.jsx";
import { UploadsProvider } from "./uploads/uploadManager.jsx";
import { AiAssistant } from "./aiAssistant.jsx";

const NAV = [
  { sec: "Pilotage", items: [
    { key: "dashboard", label: "Tableau de bord", icon: LayoutDashboard },
    { key: "previsionnel", label: "Prévisionnel", icon: TrendingUp },
    { key: "pnl", label: "P&L par propriété", icon: BarChart3 },
  ] },
  { sec: "Patrimoine", items: [
    { key: "biens", label: "Propriétés", icon: Building },
    { key: "carte", label: "Carte des propriétés", icon: MapPin },
    { key: "proprietaires", label: "Propriétaires", icon: UserRound },
    { key: "delegues", label: "Délégués", icon: UserRound },
    { key: "sous-traitants", label: "Sous-traitants", icon: HardHat },
    { key: "locataires", label: "Locataires", icon: Users },
    { key: "communiques", label: "Communiqués", icon: Megaphone },
  ] },
  { sec: "Locatif", items: [
    { key: "baux", label: "Baux", icon: FileSignature },
    { key: "reservations", label: "Réservations", icon: BedDouble },
    { key: "contrats", label: "Contrats & signature", icon: FileCheck2 },
    { key: "prescreening", label: "Enquête de prélocation", icon: ShieldCheck },
    { key: "onboarding", label: "Onboarding locataire", icon: UserPlus },
    { key: "loyers", label: "Loyers & paiements", icon: Wallet },
    { key: "paiement", label: "Paiement & quittance", icon: Smartphone },
    { key: "maintenance", label: "Maintenance", icon: Wrench },
    { key: "depenses", label: "Dépenses", icon: Receipt },
    { key: "hypotheque", label: "Hypothèque", icon: Landmark },
    { key: "prets", label: "Prêts", icon: HandCoins },
    { key: "fonds-syndic", label: "Fonds syndic", icon: Coins, needs: "syndic" },
  ] },
  { sec: "Espace & config", items: [
    { key: "portail", label: "Espace locataire", icon: UserRound },
    { key: "reglages", label: "Réglages", icon: Settings },
  ] },
];

const TITLES = Object.fromEntries(NAV.flatMap((s) => s.items).map((i) => [i.key, i.label]));
const DAILY = ["dashboard", "loyers", "locataires", "maintenance"];
const MORE = ["previsionnel", "pnl", "baux", "reservations", "contrats", "prescreening", "onboarding", "carte", "proprietaires", "delegues", "communiques", "sous-traitants", "depenses", "hypotheque", "prets", "fonds-syndic", "portail", "reglages"];
// Entrees reservees : visibles seulement avec le droit syndic (readAll-syndicFund).
const visibleItem = (item, me) => item.needs !== "syndic" || !!me?.canRead;

const SCREENS = {
  "fonds-syndic": (_nav, _device, me) => <FondsSyndic me={me} />,
  dashboard: (nav, device) => <Dashboard go={nav} device={device} />,
  previsionnel: () => <Forecast />,
  pnl: () => <Pnl />,
  biens: (nav, device) => <Biens go={nav} device={device} />,
  carte: (_nav, device) => <CarteBiens device={device} />,
  locataires: (nav, device) => <Locataires go={nav} device={device} />,
  proprietaires: (nav, device) => <Proprietaires go={nav} device={device} />,
  delegues: (nav, device) => <Delegues go={nav} device={device} />,
  communiques: () => <Communiques />,
  "sous-traitants": () => <SousTraitants />,
  baux: (nav, device) => <Baux go={nav} device={device} />,
  reservations: (nav, device) => <Reservations go={nav} device={device} />,
  contrats: (_nav, device) => <Contrats device={device} />,
  prescreening: (nav) => <Prescreening go={nav} />,
  onboarding: (nav) => <Onboarding go={nav} />,
  loyers: (nav, device) => <Loyers go={nav} device={device} />,
  paiement: (nav, device) => <Paiement go={nav} device={device} />,
  maintenance: (_nav, device) => <Maintenance device={device} />,
  depenses: (_nav, device) => <Depenses device={device} />,
  hypotheque: (nav, device) => <Hypotheque go={nav} device={device} />,
  prets: (_nav, device) => <Prets device={device} />,
  portail: (nav, device) => <Portail go={nav} device={device} />,
  reglages: (nav, device) => <Reglages go={nav} device={device} />,
};

// Route publique d'inscription locataire (/domus/onboarding/tenant?token=...) —
// sans auth. URL propre servie via le fallback SPA nginx ; on tolère aussi un
// éventuel ancien lien par hash (#/onboarding?token=) par robustesse.
function useOnboardingRoute() {
  const read = () => {
    if (typeof window === "undefined") return null;
    const { pathname, search, hash } = window.location;
    if (/\/onboarding\/tenant\/?$/.test(pathname || "")) {
      return new URLSearchParams(search || "").get("token") || "";
    }
    // Lien court envoyé par SMS : /domus/i/<token> (voir ONBOARDING_SHORT_PATH).
    const short = (pathname || "").match(/\/i\/([A-Za-z0-9_-]+)\/?$/);
    if (short) return short[1];
    const m = (hash || "").match(/^#\/onboarding(?:\?(.*))?$/);
    if (m) return new URLSearchParams(m[1] || "").get("token") || "";
    return null;
  };
  const [token, setToken] = useState(read);
  useEffect(() => {
    const on = () => setToken(read());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return token;
}

// Route publique de l'enquête de prélocation (/domus/prescreening/candidature?token=...) —
// sans auth, même principe que useOnboardingRoute. Tolère un ancien lien par
// hash (#/prescreening?token=) par robustesse.
function usePrescreeningRoute() {
  const read = () => {
    if (typeof window === "undefined") return null;
    const { pathname, search, hash } = window.location;
    if (/\/prescreening\/candidature\/?$/.test(pathname || "")) {
      return new URLSearchParams(search || "").get("token") || "";
    }
    const m = (hash || "").match(/^#\/prescreening(?:\?(.*))?$/);
    if (m) return new URLSearchParams(m[1] || "").get("token") || "";
    return null;
  };
  const [token, setToken] = useState(read);
  useEffect(() => {
    const on = () => setToken(read());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return token;
}

// Route publique du portail locataire (/domus/mon-espace?token=...) — sans
// auth, même principe que useOnboardingRoute. Tolère un ancien lien par hash
// (#/mon-espace?token=) par robustesse.
function useTenantPortalRoute() {
  const read = () => {
    if (typeof window === "undefined") return null;
    const { pathname, search, hash } = window.location;
    if (/\/mon-espace\/?$/.test(pathname || "")) {
      return new URLSearchParams(search || "").get("token") || "";
    }
    const m = (hash || "").match(/^#\/mon-espace(?:\?(.*))?$/);
    if (m) return new URLSearchParams(m[1] || "").get("token") || "";
    return null;
  };
  const [token, setToken] = useState(read);
  useEffect(() => {
    const on = () => setToken(read());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return token;
}

// Route publique dediee a UNE quittance (/domus/quittance?token=...&pay=<id>)
// — ouverte par le QR individuel imprime sur chaque quittance du carnet
// (contrairement a useTenantPortalRoute, qui ouvre le dossier complet). Meme
// mecanique de lecture, renvoie {token, paymentId} ou null si hors de cette route.
function useReceiptUploadRoute() {
  const read = () => {
    if (typeof window === "undefined") return null;
    const { pathname, search, hash } = window.location;
    if (/\/quittance\/?$/.test(pathname || "")) {
      const params = new URLSearchParams(search || "");
      return { token: params.get("token") || "", paymentId: params.get("pay") || "" };
    }
    const m = (hash || "").match(/^#\/quittance(?:\?(.*))?$/);
    if (m) {
      const params = new URLSearchParams(m[1] || "");
      return { token: params.get("token") || "", paymentId: params.get("pay") || "" };
    }
    return null;
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return route;
}

// Route publique du portail proprietaire (/domus/proprietaire?token=...) —
// meme mecanique que useTenantPortalRoute, cote bailleur.
function useOwnerPortalRoute() {
  const read = () => {
    if (typeof window === "undefined") return null;
    const { pathname, search, hash } = window.location;
    if (/\/proprietaire\/?$/.test(pathname || "")) {
      return new URLSearchParams(search || "").get("token") || "";
    }
    const m = (hash || "").match(/^#\/proprietaire(?:\?(.*))?$/);
    if (m) return new URLSearchParams(m[1] || "").get("token") || "";
    return null;
  };
  const [token, setToken] = useState(read);
  useEffect(() => {
    const on = () => setToken(read());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return token;
}

// Route publique du portail delegue (/domus/delegue?token=...) — meme
// mecanique que useOwnerPortalRoute, cote mandataire du suivi de loyer.
function useDelegatePortalRoute() {
  const read = () => {
    if (typeof window === "undefined") return null;
    const { pathname, search, hash } = window.location;
    if (/\/delegue\/?$/.test(pathname || "")) {
      return new URLSearchParams(search || "").get("token") || "";
    }
    const m = (hash || "").match(/^#\/delegue(?:\?(.*))?$/);
    if (m) return new URLSearchParams(m[1] || "").get("token") || "";
    return null;
  };
  const [token, setToken] = useState(read);
  useEffect(() => {
    const on = () => setToken(read());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return token;
}

function usePublicReservationsRoute() {
  const read = () => {
    if (typeof window === "undefined") return null;
    const { pathname, hash } = window.location;
    const match = (pathname || "").match(/\/public(?:\/([^/?#]+))?\/?$/);
    if (match) return decodeURIComponent(match[1] || "");
    const hashMatch = (hash || "").match(/^#\/public(?:\/([^/?#]+))?$/);
    if (hashMatch) return decodeURIComponent(hashMatch[1] || "");
    return null;
  };
  const [key, setKey] = useState(read);
  useEffect(() => {
    const on = () => setKey(read());
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return key;
}

export default function App() {
  const token = useAuthToken();
  const onboardingToken = useOnboardingRoute();
  const prescreeningToken = usePrescreeningRoute();
  const tenantPortalToken = useTenantPortalRoute();
  const receiptUploadRoute = useReceiptUploadRoute();
  const ownerPortalToken = useOwnerPortalRoute();
  const delegatePortalToken = useDelegatePortalRoute();
  const publicReservationsKey = usePublicReservationsRoute();
  const [view, setView] = useState("dashboard");
  const [moreOpen, setMoreOpen] = useState(false);
  // Assistant IA : les boutons « Ouvrir l’écran … » émettent aiw:navigate (clé d'écran).
  useEffect(() => {
    const h = (e) => { if (SCREENS[e.detail]) { setView(e.detail); setMoreOpen(false); window.scrollTo(0, 0); } };
    window.addEventListener("aiw:navigate", h);
    return () => window.removeEventListener("aiw:navigate", h);
  }, []);
  const device = useDeviceMode();
  const realtimeOnline = useRealtimeStatus();
  const [lang, setLang] = useLang();
  const authUser = useAuthUser();
  // Droits syndic (undefined = chargement, null = indisponible -> application complete). Un compte
  // « Gestionnaire syndic » (managerOnly) ne voit QUE son espace Syndic.
  const [syndicMe, setSyndicMe] = useState(undefined);
  useEffect(() => {
    if (!token) { setSyndicMe(undefined); return undefined; }
    let live = true;
    api.syndicMe().then((r) => { if (live) setSyndicMe(r || null); }).catch(() => { if (live) setSyndicMe(null); });
    return () => { live = false; };
  }, [token]);

  // Connexion temps réel maintenue tant qu'une session est ouverte.
  useEffect(() => {
    if (!token || onboardingToken !== null || prescreeningToken !== null || tenantPortalToken !== null || receiptUploadRoute !== null) return undefined;
    startRealtimeClient();
    return () => stopRealtimeClient();
  }, [token, onboardingToken, prescreeningToken, tenantPortalToken, receiptUploadRoute]);

  // Page publique d'onboarding : prioritaire sur l'authentification.
  if (onboardingToken !== null) return <TenantOnboardingPublic token={onboardingToken} />;
  if (prescreeningToken !== null) return <PrescreeningPublic token={prescreeningToken} />;
  if (receiptUploadRoute !== null) return <TenantReceiptUpload token={receiptUploadRoute.token} paymentId={receiptUploadRoute.paymentId} />;
  if (tenantPortalToken !== null) return <TenantPortalPublic token={tenantPortalToken} />;
  if (ownerPortalToken !== null) return <OwnerPortalPublic token={ownerPortalToken} />;
  if (delegatePortalToken !== null) return <DelegatePortalPublic token={delegatePortalToken} />;
  if (publicReservationsKey !== null) return <PublicReservationsPage routeKey={publicReservationsKey} />;

  if (!token) return <LoginScreen />;
  if (syndicMe === undefined) return <Loading />;
  if (syndicMe?.managerOnly) {
    return (
      <DialogProvider>
        <SyndicManagerSpace me={syndicMe} />
      </DialogProvider>
    );
  }

  const go = (key) => {
    setView(key);
    setMoreOpen(false);
    window.scrollTo(0, 0);
  };

  const ScreenEl = (SCREENS[view] || SCREENS.dashboard)(go, device, syndicMe);

  return (
    <DateRangeProvider>
    <DialogProvider>
    <UploadsProvider>
    <div className="shell" data-layout={device.mode} data-mobile={device.isMobile ? "true" : "false"}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo"><Building2 size={18} color="#fff" /></div>
          <div className="font-display" style={{ fontWeight: 600, fontSize: 15 }}>Domus</div>
        </div>
        {NAV.map((s) => (
          <div key={s.sec}>
            <div className="nav-sec">{t(s.sec)}</div>
            {s.items.filter((i) => visibleItem(i, syndicMe)).map((i) => {
              const Icon = i.icon;
              return (
                <button key={i.key} className={`navlink ${view === i.key ? "active" : ""}`} onClick={() => go(i.key)}>
                  <Icon size={16} /> {t(i.label)}
                  {i.key === "paiement" && !device.isMobile && <PendingReceiptsBadge />}
                </button>
              );
            })}
          </div>
        ))}
        <div className="sidebar-user">
          <div className="avatar">{authUser.initials}</div>
          <div style={{ fontSize: 12, lineHeight: 1.2, minWidth: 0, flex: "1 1 auto" }}>
            <div style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {authUser.displayName}
            </div>
            <div style={{ color: "var(--ink-400)", fontSize: 11 }}>{t(authUser.roleLabel)}</div>
          </div>
          <button className="lang-toggle" style={{ marginLeft: "auto" }} title="Langue / Language"
            onClick={() => setLang(lang === "fr" ? "en" : "fr")}>
            {lang === "fr" ? "EN" : "FR"}
          </button>
          <button className="navlink" style={{ width: "auto", padding: 8 }} title={t("Se deconnecter")} onClick={clearToken}>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="eyebrow">{t("Domus - Gestion locative")}</div>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            <OutboxPill />
            <RealtimePill online={realtimeOnline} />
          </div>
        </div>
        <DateRangeBar />

        <div className="mobhead mob-only">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div className="brand-logo" style={{ width: 32, height: 32 }}><Building2 size={16} color="#fff" /></div>
            <span className="mh-title">{t(TITLES[view])}</span>
          </div>
          <RealtimePill online={realtimeOnline} compact />
          <div className="avatar">{authUser.initials}</div>
        </div>

        <div className="content">{ScreenEl}</div>
      </main>

      <nav className="mobnav">
        {DAILY.map((k) => {
          const item = NAV.flatMap((s) => s.items).find((i) => i.key === k);
          const Icon = k === "dashboard" ? Home : item.icon;
          const label = k === "dashboard" ? t("Accueil") : k === "locataires" ? t("Locataires") : k === "maintenance" ? t("Maintenance") : t(item.label);
          return (
            <button key={k} className={view === k ? "active" : ""} onClick={() => go(k)}>
              <Icon size={20} /> <span>{label}</span>
            </button>
          );
        })}
        <button className={MORE.includes(view) ? "active" : ""} onClick={() => setMoreOpen(true)}>
          <Menu size={20} /> <span>{t("Plus")}</span>
        </button>
      </nav>

      <div className={`moresheet ${moreOpen ? "open" : ""}`}>
        <div className="scrim" onClick={() => setMoreOpen(false)} />
        <div className="panel">
          <div className="grip" />
          <div className="nav-sec" style={{ color: "var(--ink-400)" }}>{t("Tout le reste")}</div>
          {MORE.filter((k) => visibleItem(NAV.flatMap((s) => s.items).find((i) => i.key === k), syndicMe)).map((k) => {
            const item = NAV.flatMap((s) => s.items).find((i) => i.key === k);
            const Icon = item.icon;
            return (
              <div key={k} className="mrow" onClick={() => go(k)}>
                <Icon size={20} /> {t(item.label)}
                {k === "paiement" && device.isMobile && <PendingReceiptsBadge />}
              </div>
            );
          })}
        </div>
      </div>
      <AiAssistant />
    </div>
    </UploadsProvider>
    </DialogProvider>
    </DateRangeProvider>
  );
}

function useOutboxCount() {
  const [n, setN] = useState(() => outboxCount());
  useEffect(() => {
    const refresh = () => setN(outboxCount());
    window.addEventListener("domus-outbox-changed", refresh);
    window.addEventListener("domus-outbox-synced", refresh);
    return () => {
      window.removeEventListener("domus-outbox-changed", refresh);
      window.removeEventListener("domus-outbox-synced", refresh);
    };
  }, []);
  return n;
}

function OutboxPill() {
  const count = useOutboxCount();
  if (!count) return null;
  return (
    <div className="rt-pill outbox-pill" title={`${count} modification(s) en attente de synchronisation (hors ligne)`}>
      <CloudUpload size={13} />
      <span>{count} {t("en attente")}</span>
    </div>
  );
}

function RealtimePill({ online: sseOnline, compact = false, style }) {
  // Avant la 1re connexion SSE (quelques secondes), « Connexion… » plutot que « Hors ligne ».
  const [offline, setOffline] = useState(typeof navigator !== "undefined" && navigator.onLine === false);
  const online = sseOnline && !offline;
  const [grace, setGrace] = useState(true);
  useEffect(() => {
    if (online) { setGrace(false); return undefined; }
    const id = setTimeout(() => setGrace(false), 8000);
    return () => clearTimeout(id);
  }, [online]);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  const connecting = !online && grace && !offline;
  const label = online ? t("Direct") : connecting ? t("Connexion…") : t("Hors ligne");
  return (
    <div
      className={`rt-pill ${online ? "rt-on" : connecting ? "" : "rt-off"}`}
      style={style}
      title={online ? "Temps réel actif - les données se mettent à jour automatiquement" : connecting ? "Connexion au temps réel…" : "Temps réel interrompu - reconnexion..."}
    >
      <span className="rt-dot" />
      {!compact && <span>{label}</span>}
    </div>
  );
}
