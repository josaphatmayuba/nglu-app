import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Camera,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  CircleDollarSign,
  Columns3,
  Eye,
  FolderKanban,
  Images,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Table2,
  Trash2,
  Download,
  User,
  Wrench,
} from "lucide-react";
import { useDateRange } from "../dateRange.jsx";
import { moneyExact, normalizeCurrencyModule, cleanCurrencySymbol, useApi } from "../data.js";
import { useRealtimeReload } from "../realtime.js";
import { api } from "../api.js";
import { ApiError, Loading } from "./dashboard.jsx";
import { ImmoToolbar } from "./ui.jsx";
import { MaintenanceSpend } from "./maintenanceSpend.jsx";
import { workCategoryOptions, workCategoryLabel } from "../maintenanceWorkCategories.js";
import { DomusPropertyField, DomusPropertySelect, FormSection, Modal, ModalActions } from "./biens.jsx";
import { useConfirm } from "../components/Dialog.jsx";
import { Lightbox } from "../components/Lightbox.jsx";
import { AuthImg } from "../components/AuthImg.jsx";
import { takeMaintenancePrefill } from "./reservationPrefill.js";
import { t, tf } from "../i18n.js";
import { checkStats, convertNotes, detectNotesMode, findDuplicateCost, parseNotes, serializeNotes, toggleNoteLine } from "../costNotes.js";
import { fmtDateShort } from "../rentBookUtils.js";
import { convertCents, costOverrunWarning, currencyKey, formatPercent, fromCents, sumBudgetRows, ticketBudgetRows, toCents } from "../budgetOverrun.js";

const VIEWS = [
  { key: "kanban", label: t("Kanban"), icon: Columns3 },
  { key: "list", label: t("Liste"), icon: List },
  { key: "table", label: t("Tableau"), icon: Table2 },
  { key: "calendar", label: t("Calendrier"), icon: CalendarRange },
];

const COLUMNS = [
  { key: "open", label: t("Ouvert"), accent: "#ef4444" },
  { key: "in_progress", label: t("En cours"), accent: "#f59e0b" },
  { key: "done", label: t("Resolu"), accent: "#10b981" },
];

const STATUS_LABEL = {
  open: t("Ouvert"),
  in_progress: t("En cours"),
  done: t("Resolu"),
  resolved: t("Resolu"),
  closed: t("Cloture"),
};
const NEXT_STATUS = { open: "in_progress", in_progress: "done" };
const PRIORITY_LABEL = { urgent: t("Urgent"), high: t("Urgent"), medium: t("Moyen"), low: t("Bas") };
const PRIORITY_CLASS = { urgent: "chip-rose", high: "chip-rose", medium: "chip-amber", low: "chip-ink" };

const PHOTO_TYPES = [
  { key: "before", label: t("Avant") },
  { key: "after", label: t("Apres") },
  { key: "invoice", label: t("Facture/recu") },
];
// Types utilisables au moment de la création : "after" n'a de sens qu'une fois le ticket résolu.
const CREATE_PHOTO_TYPES = PHOTO_TYPES.filter((type) => type.key !== "after");

const emptyTicket = {
  title: "",
  propertyId: "",
  unitId: "",
  priority: "medium",
  status: "open",
  scheduledDate: "",
  estimatedCost: "",
  currencyId: "",
  assigneeId: "",
  description: "",
  defaultWorkCategory: "",
};

const emptyCost = {
  type: "service",
  workCategory: "",
  description: "",
  amount: "",
  plannedAmount: "",
  paidTouched: false,
  currencyId: "",
  supplierId: "",
  vendorName: "",
  workerName: "",
  paymentMethod: "cash",
  paymentDate: "",
  notes: "",
  // Devise d'origine (si la devise choisie differe de celle du ticket) : taux = unites d'origine pour 1 devise du ticket.
  originalAmount: "",
  exchangeRate: "",
  exchangeRateDate: "",
  plannedTouched: false,
};

const statusKey = (status) => (status === "resolved" ? "done" : status || "open");
const isDone = (ticket) => ["done", "resolved", "closed"].includes(statusKey(ticket.status));
const isUrgent = (ticket) => ["urgent", "high"].includes(ticket.priority);
const assigneeName = (ticket) =>
  [ticket.assigneeFirstName, ticket.assigneeLastName].filter(Boolean).join(" ") ||
  ticket.assigneeUsername ||
  ticket.assignee ||
  null;
const ticketDate = (ticket) => ticket.scheduledDate || ticket.createdAt || ticket.updatedAt || "";
const compactDate = (value) => (value ? fmtDateShort(value) : "-");

function toId(value) {
  if (value === "" || value === null || value === undefined) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function toMoney(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

// Dépense réelle groupée par devise renvoyée par le backend (SIFA : pas de somme inter-devises).
// Repli : si le backend ne fournit rien mais que spentCost > 0, on utilise la devise du ticket.
function spentEntries(ticket, fallbackSymbol) {
  let raw = ticket?.spentByCurrency;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const list = Array.isArray(raw)
    ? raw.map((e) => ({
        currencyId: e.currencyId ?? null,
        symbol: cleanCurrencySymbol({ currencySymbol: e.symbol }) || fallbackSymbol,
        amount: Number(e.amount || 0),
      }))
    : [];
  const filtered = list.filter((e) => e.amount > 0);
  if (filtered.length) return filtered;
  const spent = Number(ticket?.spentCost || 0);
  return spent > 0 ? [{ currencyId: null, symbol: fallbackSymbol, amount: spent }] : [];
}

// Budget par devise d'un ticket (estime vs depense, rapproche par currencyId).
function buildTicketBudget(ticket, sym, defaultCurrencyId) {
  const ticketCurrencyId = toId(ticket.currencyId) ?? toId(defaultCurrencyId) ?? null;
  return ticketBudgetRows({
    estimatedCost: ticket.estimatedCost,
    ticketCurrencyId,
    ticketSymbol: sym,
    spent: spentEntries(ticket, sym),
  });
}

// Barre + badge de budget (une ligne par devise ayant un estime). Rien si pas d'estime.
function BudgetMeter({ rows }) {
  const list = (rows || []).filter((r) => r.status !== "none");
  if (!list.length) return null;
  return list.map((row) => {
    const width = Math.min(100, Math.max(0, row.percent));
    const label = row.status === "over"
      ? tf(t("Dépassé de {amount} (+{pct} %)"), { amount: moneyExact(row.diffCents / 100, row.symbol), pct: formatPercent(row.overPercent) })
      : tf(t("{pct} % du budget"), { pct: formatPercent(row.percent) });
    return (
      <div className={`budget-meter budget-${row.status}`} key={row.key}>
        <div className="budget-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(width)} aria-label={t("Budget consommé")}>
          <span style={{ width: `${width}%` }} />
        </div>
        <span className="budget-badge">{label}</span>
      </div>
    );
  });
}

// Liste par devise {symbol, amount} depuis un JSON renvoye par le backend (prevu / reste a payer).
function currencyEntries(raw, fallbackSymbol) {
  let list = raw;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { list = null; }
  }
  return Array.isArray(list)
    ? list.map((e) => ({
        symbol: cleanCurrencySymbol({ currencySymbol: e.symbol }) || fallbackSymbol,
        amount: Number(e.amount || 0),
      }))
    : [];
}

const remainingEntries = (ticket, fallbackSymbol) =>
  currencyEntries(ticket?.remainingByCurrency, fallbackSymbol).filter((e) => e.amount > 0);

export function Maintenance() {
  const dateRange = useDateRange();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState(() => {
    try { return localStorage.getItem("domus-maintenance-view") || "kanban"; } catch { return "kanban"; }
  });
  const [ticketModal, setTicketModal] = useState(null);
  const [costModal, setCostModal] = useState(null);
  const [photosModal, setPhotosModal] = useState(null);
  const [detailModal, setDetailModal] = useState(null);
  const [resolveModal, setResolveModal] = useState(null);
  const [menuId, setMenuId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");
  const [showSpend, setShowSpend] = useState(false);

  // Prefill contextuel « Declarer un probleme » depuis la fiche d'un bien.
  useEffect(() => {
    const prefill = takeMaintenancePrefill();
    if (prefill) {
      setTicketModal({ ...emptyTicket, propertyId: prefill.propertyId, unitId: prefill.unitId });
    }
  }, []);

  const confirm = useConfirm();
  const maintenanceApi = useApi(() => api.maintenance(), []);
  const propertiesApi = useApi(() => api.properties(), []);
  const unitsApi = useApi(() => api.units(), []);
  const currenciesApi = useApi(() => api.currencies(), []);
  const settingApi = useApi(() => api.setting(), []);
  const suppliersApi = useApi(() => api.suppliers("service,subcontractor"), []);
  const candidatesApi = useApi(() => api.delegateCandidates(), []);
  useRealtimeReload(maintenanceApi.reload, ["maintenance"]);

  // Personnes assignables : uniquement les comptes utilisateurs (assigneeId = FK users).
  const assigneeOptions = useMemo(() => {
    const raw = candidatesApi.data;
    const arr = Array.isArray(raw) ? raw : raw?.data || [];
    return (arr || [])
      .filter((c) => c.source === "user")
      .map((c) => [String(c.id), c.displayName]);
  }, [candidatesApi.data]);

  // Fournisseurs actifs du référentiel central (options [id, libellé] pour le select)
  const supplierOptions = useMemo(() => {
    const raw = suppliersApi.data;
    const arr = Array.isArray(raw) ? raw : (raw?.getAllSupplier || raw?.data || []);
    return (arr || [])
      .filter((s) => String(s.status) === "true")
      .map((s) => [String(s.id), `${s.name}${s.partyType === "individual" ? " (personne)" : ""}`]);
  }, [suppliersApi.data]);

  const loading = maintenanceApi.loading || propertiesApi.loading || unitsApi.loading;
  const error = maintenanceApi.error || propertiesApi.error || unitsApi.error;
  const baseTickets = useMemo(() => {
    const raw = maintenanceApi.data;
    const list = Array.isArray(raw) ? raw : raw?.data || [];
    return list.map((ticket) => ({ ...ticket, status: statusKey(ticket.status) }));
  }, [maintenanceApi.data]);
  const properties = useMemo(() => (Array.isArray(propertiesApi.data) ? propertiesApi.data : propertiesApi.data?.data || []), [propertiesApi.data]);
  const units = useMemo(() => (Array.isArray(unitsApi.data) ? unitsApi.data : unitsApi.data?.data || []), [unitsApi.data]);
  const currency = useMemo(
    () => normalizeCurrencyModule(currenciesApi.data, settingApi.data),
    [currenciesApi.data, settingApi.data],
  );

  // Symbole de la devise PROPRE au ticket (SIFA : jamais le défaut global).
  // Résout currencyId -> devise via la table des devises ; repli sur les champs
  // portés par le ticket puis sur la devise par défaut.
  const costSymbol = useCallback((ticket) => {
    const byId = ticket?.currencyId != null ? currency.currencyById?.get(Number(ticket.currencyId)) : null;
    const fromId = byId ? cleanCurrencySymbol(byId) : "";
    return fromId || cleanCurrencySymbol(ticket) || currency.defaultCurrencySymbol;
  }, [currency]);

  // Tickets enrichis du budget par devise (estime vs depense, rapproche par currencyId).
  const tickets = useMemo(
    () => baseTickets.map((ticket) => ({ ...ticket, budget: buildTicketBudget(ticket, costSymbol(ticket), currency.defaultCurrencyId) })),
    [baseTickets, costSymbol, currency.defaultCurrencyId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (ticketDate(ticket) && !dateRange.inRange(String(ticketDate(ticket)).slice(0, 10))) return false;
      if (filter === "urgent" && !isUrgent(ticket)) return false;
      if (filter === "in_progress" && ticket.status !== "in_progress") return false;
      if (filter === "done" && !isDone(ticket)) return false;
      if (!q) return true;
      return [ticket.title, ticket.description, ticket.propertyName, ticket.unitName, assigneeName(ticket)]
        .some((value) => String(value || "").toLowerCase().includes(q));
    });
  }, [tickets, query, filter, dateRange]);

  const openTickets = tickets.filter((ticket) => !isDone(ticket));
  const urgentTickets = tickets.filter(isUrgent);
  const inProgressTickets = tickets.filter((ticket) => ticket.status === "in_progress");
  const doneTickets = tickets.filter(isDone);
  // Totaux estimé + dépensé GROUPÉS par devise (currencyId ; jamais de somme inter-devises).
  const costTotalsByCurrency = useMemo(() => sumBudgetRows(tickets.map((ticket) => ticket.budget)), [tickets]);

  const filterChips = [
    { key: "all", label: t("Tous"), count: tickets.length },
    { key: "urgent", label: t("Urgent"), count: urgentTickets.length },
    { key: "in_progress", label: t("En cours"), count: inProgressTickets.length },
    { key: "done", label: t("Resolus"), count: doneTickets.length },
  ];

  const setViewAndStore = (next) => {
    setView(next);
    try { localStorage.setItem("domus-maintenance-view", next); } catch {}
  };

  const reloadAll = async () => {
    await Promise.all([maintenanceApi.reload(), propertiesApi.reload(), unitsApi.reload()]);
  };

  const saveTicket = async (form, pendingPhotos) => {
    setBusy(true);
    setActionError("");
    try {
      const payload = {
        title: form.title?.trim(),
        propertyId: toId(form.propertyId),
        unitId: toId(form.unitId) ?? null,
        priority: form.priority || "medium",
        status: form.status || "open",
        scheduledDate: form.scheduledDate || null,
        estimatedCost: toMoney(form.estimatedCost),
        currencyId: toId(form.currencyId) ?? null,
        assigneeId: toId(form.assigneeId) ?? null,
        description: form.description?.trim() || null,
        defaultWorkCategory: form.defaultWorkCategory || null,
      };
      if (!payload.title || !payload.propertyId) throw new Error(t("Titre et bien obligatoires."));
      const wasNew = !form.id;
      let ticketId = form.id;
      if (form.id) await api.updateMaintenance(form.id, payload);
      else {
        const created = await api.createMaintenance(payload);
        ticketId = created?.id ?? created?.data?.id;
      }
      // Upload des photos mises en attente pendant la création (avant que le ticket n'existe).
      let uploadError = "";
      if (wasNew && ticketId && pendingPhotos?.length) {
        for (const item of pendingPhotos) {
          try {
            await api.uploadMaintenancePhoto(ticketId, item.file, item.type);
          } catch (err) {
            uploadError = err.message || String(err);
          }
        }
      }
      setTicketModal(null);
      await reloadAll();
      // Le ticket est créé ; une erreur d'upload ne doit pas bloquer/rouvrir le modal.
      if (uploadError) setActionError(tf(t("Ticket créé, mais échec de l'envoi d'une photo : {err}"), { err: uploadError }));
    } catch (err) {
      setActionError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteTicket = async (ticket) => {
    if (!(await confirm({
      title: t("Supprimer le ticket"),
      message: tf(t("Supprimer le ticket {title} ?"), { title: ticket.title }),
      confirmLabel: t("Supprimer"),
      danger: true,
    }))) return;
    setBusyId(ticket.id);
    setActionError("");
    try {
      await api.deleteMaintenance(ticket.id);
      await maintenanceApi.reload();
    } catch (err) {
      setActionError(err.message || String(err));
    } finally {
      setBusyId(null);
    }
  };

  const changeStatus = async (ticket, status) => {
    setBusyId(ticket.id);
    setActionError("");
    try {
      await api.updateMaintenance(ticket.id, { status });
      await maintenanceApi.reload();
    } catch (err) {
      setActionError(err.message || String(err));
    } finally {
      setBusyId(null);
    }
  };

  // Passage à "done" : exige une photo "after" ou un commentaire (ouvre resolveModal) ;
  // les autres transitions passent directement par changeStatus comme avant.
  const requestStatusChange = (ticket, status) => {
    if (status === "done") setResolveModal({ ticket });
    else changeStatus(ticket, status);
  };

  const advance = (ticket) => {
    const next = NEXT_STATUS[ticket.status];
    if (next) requestStatusChange(ticket, next);
  };

  const resolveTicket = async (ticket, { comment, hasPhoto }) => {
    setBusyId(ticket.id);
    setActionError("");
    try {
      const payload = { status: "done" };
      if (comment?.trim()) {
        payload.description = `${ticket.description ? `${ticket.description}\n\n` : ""}${t("[Résolution]")} ${comment.trim()}`;
      }
      await api.updateMaintenance(ticket.id, payload);
      await maintenanceApi.reload();
      setResolveModal(null);
    } catch (err) {
      setActionError(err.message || String(err));
    } finally {
      setBusyId(null);
    }
  };

  const saveCost = async (ticket, form) => {
    setBusy(true);
    setActionError("");
    try {
      // Prevu = engagement ; paye = seul montant qui sort de la caisse (defaut = prevu).
      const planned = toMoney(form.plannedAmount);
      const paid = form.paidTouched ? toMoney(form.amount) : planned;
      const payload = {
        type: form.type || "service",
        // Poste explicite ; vide = le serveur applique le poste par defaut du ticket.
        ...(form.workCategory ? { workCategory: form.workCategory } : {}),
        description: form.description?.trim(),
        plannedAmount: planned,
        amount: paid,
        currencyId: toId(ticket.currencyId) ?? toId(currency.defaultCurrencyId) ?? toId(form.currencyId),
        supplierId: toId(form.supplierId) ?? undefined,
        vendorName: form.vendorName?.trim() || undefined,
        workerName: form.workerName?.trim() || undefined,
        paymentMethod: form.paymentMethod || "cash",
        paymentDate: form.paymentDate || undefined,
        notes: form.notes?.trim() || undefined,
        // Compte source explicite du paye initial (sinon le serveur applique son defaut).
        ...(paid > 0 ? sourceFields(form) : {}),
      };
      const ticketCurId = toId(ticket.currencyId) ?? toId(currency.defaultCurrencyId);
      if (toId(form.currencyId) && ticketCurId && toId(form.currencyId) !== ticketCurId) {
        if (!(toMoney(form.originalAmount) > 0) || !(toMoney(form.exchangeRate) > 0)) throw new Error(t("Montant d'origine et taux obligatoires pour une autre devise."));
        payload.originalAmount = toMoney(form.originalAmount);
        payload.originalCurrencyId = toId(form.currencyId);
        payload.exchangeRate = toMoney(form.exchangeRate);
        payload.exchangeRateDate = form.exchangeRateDate || todayLocal();
      }
      if (!payload.description || !planned) throw new Error(t("Description et montant prévu obligatoires."));
      if (paid < 0) throw new Error(t("Le montant payé ne peut pas être négatif."));
      if (toCents(paid) > toCents(planned)) throw new Error(t("Le montant payé ne peut pas dépasser le montant prévu."));
      await api.addMaintenanceCost(ticket.id, payload);
      setCostModal(null);
      await maintenanceApi.reload();
    } catch (err) {
      setActionError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ApiError error={error} onRetry={reloadAll} />;
  if (showSpend) return <MaintenanceSpend onBack={() => setShowSpend(false)} />;

  return (
    <>
      <div className="immo-header">
        <div>
          <h1>{t("Maintenance")}</h1>
          <p>{t("Interventions, tickets et couts")}</p>
        </div>
      </div>

      <div className="immo-metrics-grid">
        <Metric icon={<Wrench size={20} />} tone="immo-tone-amber" label={t("Tickets non resolus")} value={openTickets.length} />
        <Metric icon={<AlertTriangle size={20} />} tone="immo-tone-red" label={t("Urgents")} value={urgentTickets.length} danger />
        <Metric icon={<Columns3 size={20} />} tone="immo-tone-brand" label={t("En cours")} value={inProgressTickets.length} />
        <Metric icon={<CheckCircle2 size={20} />} tone="immo-tone-green" label={t("Termines")} value={doneTickets.length} success />
      </div>

      <ImmoToolbar>
        <label className="immo-search">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Ticket, unite, locataire...")} />
        </label>
        <button className="immo-btn" onClick={() => setViewAndStore("calendar")}><CalendarDays size={16} /> {t("Planning")}</button>
        <button className="immo-btn" onClick={() => setShowSpend(true)}><CircleDollarSign size={16} /> {t("Dépenses par poste")}</button>
        <button className="immo-btn primary" onClick={() => setTicketModal({ ...emptyTicket, currencyId: currency.defaultCurrencyId || "" })}>
          <Plus size={16} /> {t("Ticket")}
        </button>
      </ImmoToolbar>

      <div className="maintenance-toolbar">
        <div className="immo-filter-group">
          {filterChips.map((chip) => (
            <button key={chip.key} type="button" className={filter === chip.key ? "active" : ""} onClick={() => setFilter(chip.key)}>
              {chip.label} <span>{chip.count}</span>
            </button>
          ))}
        </div>
        <div className="immo-view-switch">
          {VIEWS.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.key} type="button" className={view === item.key ? "active" : ""} onClick={() => setViewAndStore(item.key)}>
                <Icon size={15} /> {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {actionError && <div className="api-error" style={{ marginBottom: 12 }}>{actionError}</div>}

      {view === "kanban" && (
        <KanbanView
          tickets={filtered}
          busyId={busyId}
          menuId={menuId}
          setMenuId={setMenuId}
          costSymbol={costSymbol}
          onAdvance={advance}
          onStatusChange={requestStatusChange}
          onEdit={(ticket) => setTicketModal(ticketToForm(ticket, currency.defaultCurrencyId))}
          onDelete={deleteTicket}
          onCost={(ticket, mode) => setCostModal({ ticket, mode })}
          onPhotos={(ticket) => setPhotosModal({ ticket })}
          onOpen={(ticket) => { setMenuId(null); setDetailModal(ticket); }}
        />
      )}
      {view === "list" && (
        <div className="maintenance-list">
          {filtered.map((ticket, index) => (
            <TicketCard
              key={ticket.id}
              ticket={ticket}
              index={index}
              busy={busyId === ticket.id}
              menuOpen={menuId === ticket.id}
              costSymbol={costSymbol}
              onMenu={() => setMenuId(menuId === ticket.id ? null : ticket.id)}
              onAdvance={advance}
              onEdit={() => setTicketModal(ticketToForm(ticket, currency.defaultCurrencyId))}
              onDelete={() => deleteTicket(ticket)}
              onCost={(mode) => setCostModal({ ticket, mode })}
              onPhotos={() => setPhotosModal({ ticket })}
              onOpen={() => { setMenuId(null); setDetailModal(ticket); }}
            />
          ))}
          {filtered.length === 0 && <EmptyMaintenance />}
        </div>
      )}
      {view === "table" && (
        <TableView
          tickets={filtered}
          currencySymbol={currency.defaultCurrencySymbol}
          costSymbol={costSymbol}
          onEdit={(ticket) => setTicketModal(ticketToForm(ticket, currency.defaultCurrencyId))}
          onDelete={deleteTicket}
          onCost={(ticket, mode) => setCostModal({ ticket, mode })}
          onPhotos={(ticket) => setPhotosModal({ ticket })}
          onOpen={setDetailModal}
        />
      )}
      {view === "calendar" && <CalendarView tickets={filtered} onOpen={(ticket) => setTicketModal(ticketToForm(ticket, currency.defaultCurrencyId))} />}

      <div className="card ops-panel maintenance-summary-card">
        <div className="panel-title">{t("Priorités")}</div>
        {costTotalsByCurrency.length === 0
          ? <div className="ops-score"><span>{t("Cout estime total")}</span><b>{moneyExact(0, currency.defaultCurrencySymbol)}</b></div>
          : costTotalsByCurrency.map((c) => (
              <div className="budget-summary-row" key={c.key}>
                <div className="budget-summary-head">
                  <span className="budget-summary-label">{tf(t("Coûts {sym}"), {sym: c.symbol})}</span>
                  {c.status === "over" && <span className="budget-badge budget-over">{tf(t("Dépassé de {amount} (+{pct} %)"), { amount: moneyExact(c.diffCents / 100, c.symbol), pct: formatPercent(c.overPercent) })}</span>}
                  {c.status === "warn" && <span className="budget-badge budget-warn">{tf(t("{pct} % du budget"), { pct: formatPercent(c.percent) })}</span>}
                </div>
                <div className="budget-summary-values">
                  <span><b>{moneyExact(c.estimatedCents / 100, c.symbol)}</b> {t("estimé")}</span>
                  {c.spentCents > 0 && <span><b>{moneyExact(c.spentCents / 100, c.symbol)}</b> {t("dépensé")}</span>}
                </div>
                {c.status !== "none" && (
                  <div className={`budget-meter budget-${c.status}`}>
                    <div className="budget-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, Math.max(0, c.percent)))} aria-label={tf(t("Budget consommé {sym}"), {sym: c.symbol})}>
                      <span style={{ width: `${Math.min(100, Math.max(0, c.percent))}%` }} />
                    </div>
                  </div>
                )}
              </div>
            ))}
        <div className="ops-list">
          {urgentTickets.slice(0, 3).map((ticket, index) => (
            <div key={ticket.id}><b>{index + 1}</b><span>{ticket.title}</span></div>
          ))}
          {urgentTickets.length === 0 && <div><b>0</b><span>{t("Aucun ticket urgent")}</span></div>}
        </div>
      </div>

      {ticketModal && (
        <TicketModal
          value={ticketModal}
          properties={properties}
          units={units}
          currencyOptions={currency.currencyOptions}
          defaultCurrencyId={currency.defaultCurrencyId}
          assigneeOptions={assigneeOptions}
          busy={busy}
          error={actionError}
          onClose={() => { setTicketModal(null); setActionError(""); }}
          onSave={saveTicket}
        />
      )}

      {costModal && (
        <CostModal
          ticket={costModal.ticket}
          mode={costModal.mode}
          currencyOptions={currency.currencyOptions}
          defaultCurrencyId={currency.defaultCurrencyId}
          defaultCurrencySymbol={currency.defaultCurrencySymbol}
          supplierOptions={supplierOptions}
          busy={busy}
          error={actionError}
          onClose={() => { setCostModal(null); setActionError(""); }}
          onSave={saveCost}
          onChanged={maintenanceApi.reload}
        />
      )}

      {detailModal && (
        <TicketDetailModal
          ticket={detailModal}
          costSymbol={costSymbol}
          onClose={() => setDetailModal(null)}
          onEdit={(ticket) => { setDetailModal(null); setTicketModal(ticketToForm(ticket, currency.defaultCurrencyId)); }}
          onCost={(ticket, mode) => { setDetailModal(null); setCostModal({ ticket, mode }); }}
        />
      )}
      {photosModal && (
        <PhotosModal
          ticket={photosModal.ticket}
          onClose={() => setPhotosModal(null)}
        />
      )}

      {resolveModal && (
        <ResolveModal
          ticket={resolveModal.ticket}
          busy={busyId === resolveModal.ticket.id}
          error={actionError}
          onClose={() => { setResolveModal(null); setActionError(""); }}
          onConfirm={(payload) => resolveTicket(resolveModal.ticket, payload)}
        />
      )}
    </>
  );
}

function Metric({ icon, tone, label, value, danger, success }) {
  return (
    <div className="immo-metric-card">
      <div className="immo-metric-head"><div className={`immo-metric-icon ${tone}`}>{icon}</div></div>
      <div className="immo-metric-label">{label}</div>
      <div className="immo-metric-value" style={danger ? { color: "#dc2626" } : success ? { color: "#059669" } : undefined}>{value}</div>
    </div>
  );
}

function KanbanView({ tickets, busyId, menuId, setMenuId, costSymbol, onAdvance, onStatusChange, onEdit, onDelete, onCost, onPhotos, onOpen }) {
  return (
    <div className="maintenance-kanban">
      {COLUMNS.map((column) => {
        const items = tickets.filter((ticket) => statusKey(ticket.status) === column.key);
        return (
          <section className="maintenance-column" key={column.key} style={{ borderTopColor: column.accent }}>
            <div className="maintenance-column-head">
              <span><i style={{ background: column.accent }} /> {column.label}</span>
              <b>{items.length}</b>
            </div>
            <div className="maintenance-column-body">
              {items.map((ticket, index) => (
                <TicketCard
                  key={ticket.id}
                  ticket={ticket}
                  index={index}
                  compact
                  busy={busyId === ticket.id}
                  menuOpen={menuId === ticket.id}
                  costSymbol={costSymbol}
                  onMenu={() => setMenuId(menuId === ticket.id ? null : ticket.id)}
                  onAdvance={onAdvance}
                  onEdit={() => onEdit(ticket)}
                  onDelete={() => onDelete(ticket)}
                  onCost={(mode) => onCost(ticket, mode)}
                  onMove={(status) => onStatusChange(ticket, status)}
                  onPhotos={() => onPhotos(ticket)}
                  onOpen={onOpen}
                />
              ))}
              {items.length === 0 && <div className="maintenance-empty-col">{t("Aucun ticket")}</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function TicketCard({ ticket, compact = false, busy, menuOpen, costSymbol, onMenu, onAdvance, onEdit, onDelete, onCost, onMove, onPhotos, onOpen }) {
  const urgent = isUrgent(ticket);
  const done = isDone(ticket);
  const assignee = assigneeName(ticket);
  const next = NEXT_STATUS[ticket.status];
  const sym = costSymbol ? costSymbol(ticket) : undefined;
  const spent = spentEntries(ticket, sym);
  const remaining = remainingEntries(ticket, sym);
  return (
    <article
      className={`ticket-card maintenance-ticket ${urgent ? "urgent" : ""} ${done ? "done" : ""}`}
      onClick={onOpen ? (e) => { if (e.target.closest("button, a, input, label")) return; onOpen(ticket); } : undefined}
    >
      <div className="ticket-head">
        <span className={`chip ${PRIORITY_CLASS[ticket.priority] || "chip-amber"}`}>
          {urgent && <AlertTriangle size={12} />} {PRIORITY_LABEL[ticket.priority] || "Moyen"}
        </span>
        <div className="maintenance-card-actions">
          {ticket.projectId && <span className="chip chip-iris"><FolderKanban size={11} /> MNT-{ticket.id}</span>}
          <ActionMenu
            open={menuOpen}
            onToggle={onMenu}
            onEdit={onEdit}
            onDelete={onDelete}
            onCost={onCost}
            onMove={onMove}
            onPhotos={onPhotos}
          />
        </div>
      </div>
      <h3>
        {onOpen
          ? <button type="button" className="maintenance-card-open" onClick={() => onOpen(ticket)}>{ticket.title}</button>
          : ticket.title}
      </h3>
      <p>{ticket.propertyName || "-"}{ticket.unitName ? ` - ${ticket.unitName}` : ""}</p>
      {!compact && ticket.description && <p className="maintenance-description">{ticket.description}</p>}
      <div className="ticket-meta">
        <span><User size={14} /> {assignee || t("Non assigne")}</span>
        <span><CalendarDays size={14} /> {compactDate(ticketDate(ticket))}</span>
        {Number(ticket.estimatedCost || 0) > 0 && <span><Wrench size={14} /> {moneyExact(ticket.estimatedCost, sym)}</span>}
        {spent.map((e) => (
          <span key={e.symbol} title={t("Coût réel déjà dépensé")}><CircleDollarSign size={14} /> {moneyExact(e.amount, e.symbol)} {t("dépensé")}</span>
        ))}
        {remaining.map((e) => (
          <span key={"r" + e.symbol} title={t("Prévu moins payé")}><CircleDollarSign size={14} /> {moneyExact(e.amount, e.symbol)} {t("reste à payer")}</span>
        ))}
      </div>
      <BudgetMeter rows={ticket.budget} />
      {next && (
        <button className="immo-btn maintenance-next" disabled={busy} onClick={(e) => { e.stopPropagation(); onAdvance(ticket); }}>
          {busy ? "..." : tf(t("Passer à {status}"), {status: STATUS_LABEL[next]})}
        </button>
      )}
    </article>
  );
}

function DetailRow({ icon, label, value, wide }) {
  return (
    <div className="info-cell" style={wide ? { gridColumn: "1 / -1" } : undefined}>
      {icon}
      <span>{label}</span>
      <b>{value || "-"}</b>
    </div>
  );
}

// Bande photos en LECTURE SEULE : aucune suppression, aucun upload.
// L'ajout/retrait reste dans PhotosModal, joignable seulement par le menu d'actions.
function TicketPhotoStrip({ ticket }) {
  const photosApi = useApi(() => api.maintenancePhotos(ticket.id), [ticket.id]);
  const [lightboxIndex, setLightboxIndex] = useState(null);

  const photos = Array.isArray(photosApi.data) ? photosApi.data : photosApi.data?.data || [];
  // Ordre Avant -> Apres -> Facture, pour que la navigation suive la chronologie du chantier.
  const ordered = PHOTO_TYPES.flatMap((type) =>
    photos
      .filter((photo) => (photo.photoType || "before") === type.key)
      .map((photo) => ({ ...photo, typeLabel: type.label })),
  );
  const items = ordered.map((photo) => ({
    path: api.maintenancePhotoPath(photo.id),
    label: `${photo.typeLabel}${photo.createdAt ? ` - ${compactDate(photo.createdAt)}` : ""}`,
  }));

  if (photosApi.loading) return <p className="muted">{t("Chargement...")}</p>;
  if (!ordered.length) return <p className="muted">{t("Aucune photo.")}</p>;

  return (
    <>
      {PHOTO_TYPES.map((type) => {
        const group = ordered.filter((photo) => (photo.photoType || "before") === type.key);
        if (!group.length) return null;
        return (
          <div key={type.key} className="maintenance-photo-group">
            <span className="muted">{type.label}</span>
            <div className="domus-photo-strip">
              {group.map((photo) => (
                <button
                  type="button"
                  className="domus-photo-thumb maintenance-photo-view"
                  key={photo.id}
                  onClick={() => setLightboxIndex(ordered.findIndex((p) => p.id === photo.id))}
                  title={t("Agrandir")}
                >
                  <AuthImg path={api.maintenancePhotoPath(photo.id)} alt={photo.originalName || type.label} />
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {lightboxIndex !== null && (
        <Lightbox items={items} index={lightboxIndex} onIndexChange={setLightboxIndex} onClose={() => setLightboxIndex(null)} />
      )}
    </>
  );
}

function TicketDetailModal({ ticket, costSymbol, onClose, onEdit, onCost }) {
  const sym = costSymbol ? costSymbol(ticket) : undefined;
  const spent = spentEntries(ticket, sym);
  const remaining = remainingEntries(ticket, sym);
  return (
    <Modal
      title={ticket.title}
      subtitle={`${ticket.propertyName || "-"}${ticket.unitName ? ` - ${ticket.unitName}` : ""}`}
      icon={isUrgent(ticket) ? <AlertTriangle size={16} /> : <Wrench size={16} />}
      onClose={onClose}
    >
      <div className="modal-body">
        <FormSection icon={<Wrench size={14} />} title={t("Informations")}>
          <div className="info-grid">
            <DetailRow icon={<AlertTriangle size={14} />} label={t("Priorite")}
              value={<span className={`chip ${PRIORITY_CLASS[ticket.priority] || "chip-amber"}`}>{PRIORITY_LABEL[ticket.priority] || t("Moyen")}</span>} />
            <DetailRow icon={<CheckCircle2 size={14} />} label={t("Statut")} value={STATUS_LABEL[ticket.status] || ticket.status} />
            <DetailRow icon={<User size={14} />} label={t("Assigne")} value={assigneeName(ticket) || t("Non assigne")} />
            <DetailRow icon={<CalendarDays size={14} />} label={t("Date prevue")} value={compactDate(ticket.scheduledDate)} />
            <DetailRow icon={<CalendarDays size={14} />} label={t("Cree le")} value={compactDate(ticket.createdAt)} />
            <DetailRow icon={<FolderKanban size={14} />} label={t("Reference")} value={`MNT-${ticket.id}`} />
          </div>
        </FormSection>
        <FormSection icon={<Images size={14} />} title={t("Photos")}>
          <TicketPhotoStrip ticket={ticket} />
        </FormSection>
        {ticket.description && (
          <FormSection icon={<List size={14} />} title={t("Description")}>
            <p className="maintenance-detail-description">{ticket.description}</p>
          </FormSection>
        )}
        <FormSection icon={<CircleDollarSign size={14} />} title={t("Coûts")}>
          <div className="info-grid">
            <DetailRow icon={<Wrench size={14} />} label={t("Cout estime")} value={moneyExact(ticket.estimatedCost, sym)} />
            {spent.map((e) => (
              <DetailRow key={e.symbol} icon={<CircleDollarSign size={14} />} label={t("Depense")} value={moneyExact(e.amount, e.symbol)} />
            ))}
            {remaining.map((e) => (
              <DetailRow key={"r" + e.symbol} icon={<CircleDollarSign size={14} />} label={t("Reste à payer")} value={moneyExact(e.amount, e.symbol)} />
            ))}
          </div>
          <BudgetMeter rows={ticket.budget} />
          {!spent.length && <p className="muted">{t("Aucun cout enregistre.")}</p>}
          <div className="maintenance-detail-cost-actions">
            <button type="button" className="btn" onClick={() => onCost?.(ticket, "add")}>
              <Plus size={14} /> {t("Ajouter une depense")}
            </button>
            <button type="button" className="btn" onClick={() => onCost?.(ticket, "view")}>
              <Eye size={14} /> {t("Voir les couts")}
            </button>
          </div>
        </FormSection>
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>{t("Fermer")}</button>
        <button className="btn btn-primary" onClick={() => onEdit(ticket)}><Pencil size={14} /> {t("Modifier")}</button>
      </div>
    </Modal>
  );
}

function ActionMenu({ open, onToggle, onEdit, onDelete, onCost, onMove, onPhotos }) {
  return (
    <span className="maintenance-menu">
      <button type="button" className="maintenance-menu-btn" onClick={(e) => { e.stopPropagation(); onToggle?.(); }} aria-label={t("Actions du ticket")}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="maintenance-menu-pop" onClick={(e) => e.stopPropagation()}>
          <button type="button" onClick={onPhotos}><Images size={14} /> {t("Photos")}</button>
          <button type="button" onClick={() => onCost?.("view")}><Eye size={14} /> {t("Voir les couts")}</button>
          <button type="button" onClick={() => onCost?.("add")}><CircleDollarSign size={14} /> {t("Enregistrer un cout")}</button>
          <button type="button" onClick={onEdit}><Pencil size={14} /> {t("Modifier")}</button>
          {onMove && <button type="button" onClick={() => onMove("open")}>{t("Mettre ouvert")}</button>}
          {onMove && <button type="button" onClick={() => onMove("in_progress")}>{t("Mettre en cours")}</button>}
          {onMove && <button type="button" onClick={() => onMove("done")}>{t("Marquer resolu")}</button>}
          <button type="button" className="danger" onClick={onDelete}><Trash2 size={14} /> {t("Supprimer")}</button>
        </div>
      )}
    </span>
  );
}

function TableView({ tickets, currencySymbol, costSymbol, onEdit, onDelete, onCost, onPhotos, onOpen }) {
  if (!tickets.length) return <EmptyMaintenance />;
  return (
    <div className="card" style={{ overflowX: "auto" }}>
      <table className="tbl" style={{ width: "100%", minWidth: 860 }}>
        <thead>
          <tr><th>{t("Ticket")}</th><th>{t("Bien")}</th><th>{t("Priorite")}</th><th>{t("Statut")}</th><th>{t("Assigne")}</th><th>{t("Date")}</th><th className="r">{t("Cout estime")}</th><th className="r">{t("Depense")}</th><th></th></tr>
        </thead>
        <tbody>
          {tickets.map((ticket) => {
            const sym = costSymbol ? costSymbol(ticket) : currencySymbol;
            const spent = spentEntries(ticket, sym);
            return (
            <tr key={ticket.id}>
              <td style={{ fontWeight: 700 }}>
                {onOpen
                  ? <button type="button" className="maintenance-card-open" onClick={() => onOpen(ticket)}>{ticket.title}</button>
                  : ticket.title}
              </td>
              <td>{ticket.propertyName || "-"}{ticket.unitName ? ` - ${ticket.unitName}` : ""}</td>
              <td><span className={`chip ${PRIORITY_CLASS[ticket.priority] || "chip-amber"}`}>{PRIORITY_LABEL[ticket.priority] || "Moyen"}</span></td>
              <td>{STATUS_LABEL[ticket.status] || ticket.status}</td>
              <td>{assigneeName(ticket) || t("Non assigne")}</td>
              <td>{compactDate(ticketDate(ticket))}</td>
              <td className="r">{moneyExact(ticket.estimatedCost, sym)}</td>
              <td className="r">
                {spent.length ? spent.map((e) => <div key={e.symbol}>{moneyExact(e.amount, e.symbol)}</div>) : <span className="muted">-</span>}
                <BudgetMeter rows={ticket.budget} />
              </td>
              <td className="r">
                <button className="immo-link" onClick={() => onCost(ticket, "view")}>{t("Coûts")}</button>
                <button className="immo-link" onClick={() => onEdit(ticket)}>{t("Modifier")}</button>
                <button className="immo-link danger" onClick={() => onDelete(ticket)}>{t("Supprimer")}</button>
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CalendarView({ tickets, onOpen }) {
  const grouped = tickets.reduce((acc, ticket) => {
    const key = compactDate(ticketDate(ticket));
    if (!acc[key]) acc[key] = [];
    acc[key].push(ticket);
    return acc;
  }, {});
  const days = Object.keys(grouped).sort();
  if (!days.length) return <EmptyMaintenance />;
  return (
    <div className="maintenance-calendar">
      {days.map((day) => (
        <section className="card maintenance-day" key={day}>
          <div className="panel-title"><CalendarDays size={15} /> {day}</div>
          {grouped[day].map((ticket) => (
            <button type="button" key={ticket.id} onClick={() => onOpen(ticket)}>
              <span className={`chip ${PRIORITY_CLASS[ticket.priority] || "chip-amber"}`}>{PRIORITY_LABEL[ticket.priority] || t("Moyen")}</span>
              <strong>{ticket.title}</strong>
              <small>{ticket.propertyName || "-"}{ticket.unitName ? ` - ${ticket.unitName}` : ""}</small>
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}

function EmptyMaintenance() {
  return <div className="card maintenance-empty">{t("Aucun ticket a afficher pour ce filtre.")}</div>;
}

function ticketToForm(ticket, defaultCurrencyId) {
  return {
    id: ticket.id,
    title: ticket.title || "",
    propertyId: ticket.propertyId ? String(ticket.propertyId) : "",
    unitId: ticket.unitId ? String(ticket.unitId) : "",
    priority: ticket.priority || "medium",
    status: ticket.status || "open",
    scheduledDate: ticket.scheduledDate ? String(ticket.scheduledDate).slice(0, 10) : "",
    estimatedCost: ticket.estimatedCost ?? "",
    currencyId: ticket.currencyId || defaultCurrencyId || "",
    assigneeId: ticket.assigneeId ? String(ticket.assigneeId) : "",
    description: ticket.description || "",
    defaultWorkCategory: ticket.defaultWorkCategory || "",
  };
}

function TicketModal({ value, properties, units, currencyOptions, defaultCurrencyId, assigneeOptions = [], busy, error, onClose, onSave }) {
  const [form, setForm] = useState({ ...value, currencyId: value.currencyId || defaultCurrencyId || "" });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const propertyUnits = units.filter((unit) => !form.propertyId || String(unit.propertyId) === String(form.propertyId));
  const isEdit = Boolean(form.id);

  // Création : photos choisies mais pas encore uploadées (le ticket n'existe pas encore).
  const [pendingPhotos, setPendingPhotos] = useState([]);
  const [pendingType, setPendingType] = useState("before");

  // Édition : upload immédiat, comme dans PhotosModal.
  const photosApi = useApi(() => (isEdit ? api.maintenancePhotos(form.id) : Promise.resolve([])), [isEdit, form.id]);
  const [editType, setEditType] = useState("before");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const existingPhotos = Array.isArray(photosApi.data) ? photosApi.data : photosApi.data?.data || [];

  function addPendingPhoto(file) {
    if (!file) return;
    setPendingPhotos((list) => [...list, { file, type: pendingType, name: file.name }]);
  }
  function removePendingPhoto(index) {
    setPendingPhotos((list) => list.filter((_, i) => i !== index));
  }

  async function uploadEditPhoto(file) {
    if (!file || !form.id) return;
    setPhotoBusy(true);
    setPhotoError("");
    try {
      await api.uploadMaintenancePhoto(form.id, file, editType);
      await photosApi.reload();
    } catch (err) {
      setPhotoError(err.message || String(err));
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <Modal title={form.id ? t("Modifier le ticket") : t("Nouveau ticket")} subtitle={t("Meme flux que le CRM immobilier")} icon={<Wrench size={20} />} className="domus-property-modal" onClose={onClose}>
      <div className="domus-property-form">
        <FormSection icon={<Wrench size={14} />} title={t("Intervention")}>
          <DomusPropertyField label={t("Titre")} value={form.title} onChange={(title) => set({ title })} required placeholder={t("ex. Fuite cuisine")} />
          <div className="domus-property-form-grid">
            <DomusPropertySelect label={t("Bien")} value={form.propertyId} required onChange={(propertyId) => set({ propertyId, unitId: "" })} options={properties.map((p) => [String(p.id), p.name])} />
            <DomusPropertySelect label={t("Unite")} value={form.unitId} onChange={(unitId) => set({ unitId })} options={propertyUnits.map((u) => [String(u.id), `${u.name}${u.propertyName ? ` - ${u.propertyName}` : ""}`])} />
            <DomusPropertySelect label={t("Priorite")} value={form.priority} onChange={(priority) => set({ priority })} options={[["low", t("Bas")], ["medium", t("Moyen")], ["high", t("Urgent")]]} />
            <DomusPropertySelect label={t("Statut")} value={form.status} onChange={(status) => set({ status })} options={[["open", t("Ouvert")], ["in_progress", t("En cours")], ["done", t("Resolu")]]} />
            <DomusPropertySelect label={t("Assigne a")} value={form.assigneeId} onChange={(assigneeId) => set({ assigneeId })} options={[["", t("— Non assigne —")], ...assigneeOptions]} />
            <DomusPropertySelect label={t("Poste par défaut")} value={form.defaultWorkCategory} onChange={(defaultWorkCategory) => set({ defaultWorkCategory })} options={workCategoryOptions(t("— Aucun —"))} />
            <DomusPropertyField label={t("Date prevue")} type="date" value={form.scheduledDate} onChange={(scheduledDate) => set({ scheduledDate })} />
            <MoneyField label={t("Cout estime")} value={form.estimatedCost} currencyId={form.currencyId} currencyOptions={currencyOptions} onAmountChange={(estimatedCost) => set({ estimatedCost })} onCurrencyChange={(currencyId) => set({ currencyId })} />
          </div>
          <DomusPropertyField label={t("Description")} value={form.description} onChange={(description) => set({ description })} textarea />
        </FormSection>

        {!isEdit && (
          <FormSection icon={<Camera size={14} />} title={t("Photos")}>
            <div className="immo-filter-group">
              {CREATE_PHOTO_TYPES.map((type) => (
                <button key={type.key} type="button" className={pendingType === type.key ? "active" : ""} onClick={() => setPendingType(type.key)}>
                  {type.label}
                </button>
              ))}
            </div>
            <div className="domus-photo-strip">
              {pendingPhotos.map((item, index) => (
                <div className="domus-photo-thumb" key={`${item.name}-${index}`}>
                  <img src={URL.createObjectURL(item.file)} alt={item.name} />
                  <button type="button" onClick={() => removePendingPhoto(index)} title={t("Retirer")}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <label className="domus-photo-add">
                <Camera size={16} />
                <span>{t("Ajouter")}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    addPendingPhoto(file);
                  }}
                />
              </label>
            </div>
          </FormSection>
        )}

        {isEdit && (
          <FormSection icon={<Camera size={14} />} title={t("Photos")}>
            <div className="immo-filter-group">
              {CREATE_PHOTO_TYPES.map((type) => (
                <button key={type.key} type="button" className={editType === type.key ? "active" : ""} onClick={() => setEditType(type.key)}>
                  {type.label}
                </button>
              ))}
            </div>
            <div className="domus-photo-strip">
              {existingPhotos
                .filter((photo) => (photo.photoType || "before") === editType)
                .map((photo) => (
                  <div className="domus-photo-thumb" key={photo.id}>
                    <AuthImg path={api.maintenancePhotoPath(photo.id)} alt={photo.originalName || editType} />
                  </div>
                ))}
              <label className="domus-photo-add">
                <Camera size={16} />
                <span>{t("Ajouter")}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={photoBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) uploadEditPhoto(file);
                  }}
                />
              </label>
            </div>
            {photoError && <div className="api-error">{photoError}</div>}
          </FormSection>
        )}
      </div>
      {error && <div className="api-error" style={{ margin: "0 24px" }}>{error}</div>}
      <ModalActions busy={busy} disabled={!form.title || !form.propertyId} onClose={onClose} onSave={() => onSave(form, pendingPhotos)} />
    </Modal>
  );
}

const costMethodOptions = () => [["cash", t("Cash")], ["bank", t("Banque")], ["mobile_money", t("Mobile money")], ["cheque", t("Cheque")]];
// Compte source choisi -> champs de l'API (compte maintenance, fonds, ou tresorerie caisse/banque).
function sourceFields(form) {
  const key = form.sourceKey || "";
  if (key === "maintenance") return { sourceAccount: "maintenance" };
  if (key.startsWith("fund:")) return { sourceFundId: Number(key.slice(5)) };
  if (key.startsWith("treasury:")) return { sourceAccount: "treasury", paymentMethod: key.slice(9) };
  return {};
}
function sourceBalancesText(opt) {
  const list = (opt?.balances || []).filter((b) => b.balance != null);
  return list.length ? list.map((b) => moneyExact(b.balance, b.currencyCode || "")).join(" · ") : "";
}
const costMethodLabel = (method) => costMethodOptions().find(([key]) => key === method)?.[1] || method;

const PAY_STATUS_LABEL = { unpaid: "Non payé", partial: "Partiel", paid: "Payé" };

function todayLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function CostModal({ ticket, mode, currencyOptions, defaultCurrencyId, defaultCurrencySymbol, supplierOptions, busy, error, onClose, onSave, onChanged }) {
  const costsApi = useApi(() => api.maintenanceCosts(ticket.id), [ticket.id]);
  const sourcesApi = useApi(() => (mode === "view" ? Promise.resolve(null) : api.maintenanceTicketPaymentSources(ticket.id)), [ticket.id, mode]);
  const confirm = useConfirm();
  const [form, setForm] = useState({ ...emptyCost, currencyId: ticket.currencyId || defaultCurrencyId || "" });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  // Versement en cours de saisie (une seule ligne a la fois) et lignes dont les versements sont deployes.
  const [payForm, setPayForm] = useState(null);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState("");
  const [openPayments, setOpenPayments] = useState({});
  const [detailId, setDetailId] = useState(null);
  const costs = Array.isArray(costsApi.data) ? costsApi.data : costsApi.data?.data || [];
  const detailCost = detailId ? costs.find((c) => c.id === detailId) : null;
  // Noms d'intervenants déjà saisis, pour l'autocomplétion du champ "Intervenant".
  const workerNames = [...new Set(costs.map((c) => c.workerName).filter(Boolean))];
  // Symbole porté par le coût lui-même (repli sur la devise par défaut).
  const costSym = (cost) => cleanCurrencySymbol(cost) || defaultCurrencySymbol;
  // Devise du coût : currencyId du coût, sinon celle du ticket, sinon la devise par défaut.
  const costCurKey = (cost) => currencyKey(toId(cost.currencyId) ?? toId(ticket.currencyId) ?? toId(defaultCurrencyId), costSym(cost));
  // Totaux Prévu / Payé / Reste GROUPÉS par devise (currencyId ; SIFA : pas de somme inter-devises).
  const totalsByCur = [...costs.reduce((map, cost) => {
    const key = costCurKey(cost);
    const cur = map.get(key) || { sym: costSym(cost), planned: 0, paid: 0, remaining: 0 };
    cur.planned += toCents(cost.plannedAmount);
    cur.paid += toCents(cost.paidAmount);
    cur.remaining += toCents(cost.remainingAmount);
    map.set(key, cur);
    return map;
  }, new Map()).entries()];

  // Sous-totaux par categorie puis par devise (jamais de somme inter-devises).
  const typeSubtotals = COST_TYPES().map(([type, label]) => {
    const map = new Map();
    costs.filter((c) => (c.type || "service") === type).forEach((cost) => {
      const key = costCurKey(cost);
      const cur = map.get(key) || { sym: costSym(cost), planned: 0, paid: 0 };
      cur.planned += toCents(cost.plannedAmount);
      cur.paid += toCents(cost.paidAmount);
      map.set(key, cur);
    });
    return { type, label, entries: [...map.entries()] };
  }).filter((row) => row.entries.length > 0);

  const reloadAll = async () => {
    await costsApi.reload();
    if (onChanged) await onChanged();
  };

  const startPayment = (cost) => {
    setPayError("");
    setPayForm({
      costId: cost.id,
      amount: cost.remainingAmount,
      paymentDate: todayLocal(),
      paymentMethod: cost.paymentMethod || "cash",
      file: null,
      sources: null,
      sourceKey: "",
    });
    // Comptes sources : compte maintenance du proprietaire, fonds, caisse / banque (defaut propose par l API).
    api.maintenanceCostPaymentSources(cost.id)
      .then((res) => setPayForm((cur) => (cur && cur.costId === cost.id ? { ...cur, sources: res?.options || [], sourceKey: res?.defaultKey || "treasury:cash" } : cur)))
      .catch(() => setPayForm((cur) => (cur && cur.costId === cost.id ? { ...cur, sources: [], sourceKey: "" } : cur)));
  };

  const submitPayment = async () => {
    const cost = costs.find((c) => c.id === payForm.costId);
    const amount = Number(payForm.amount);
    if (!(amount > 0)) { setPayError(t("Montant du versement invalide.")); return; }
    if (cost && toCents(amount) > toCents(cost.remainingAmount)) { setPayError(t("Le versement dépasse le reste à payer.")); return; }
    setPayBusy(true);
    setPayError("");
    try {
      await api.addMaintenanceCostPayment(
        payForm.costId,
        {
          amount: payForm.amount,
          paymentMethod: payForm.paymentMethod,
          paymentDate: payForm.paymentDate || undefined,
          ...sourceFields(payForm),
        },
        payForm.file,
      );
      setPayForm(null);
      await reloadAll();
    } catch (err) {
      setPayError(err.message || String(err));
    } finally {
      setPayBusy(false);
    }
  };

  const removePayment = async (payment, cost) => {
    if (!(await confirm({
      title: t("Supprimer le versement"),
      message: tf(t("Supprimer ce versement de {amount} ? L'écriture comptable sera annulée."), { amount: moneyExact(payment.amount, costSym(cost)) }),
      confirmLabel: t("Supprimer"),
      danger: true,
    }))) return;
    setPayError("");
    try {
      await api.deleteMaintenanceCostPayment(payment.id);
      await reloadAll();
    } catch (err) {
      setPayError(err.message || String(err));
    }
  };

  const paidValue = form.paidTouched ? form.amount : form.plannedAmount;
  const formCurrency = currencyOptions.find((o) => String(o.value) === String(form.currencyId));
  const ticketCurId = String(ticket.currencyId || defaultCurrencyId || "");
  const ticketCurrency = currencyOptions.find((o) => String(o.value) === ticketCurId);
  const ticketSym = ticketCurrency?.symbol || ticketCurrency?.label || defaultCurrencySymbol;
  const originSym = formCurrency?.symbol || formCurrency?.label || "";
  // Devise choisie differente de celle du ticket : montant d'origine + taux (1 devise du ticket = taux devises d'origine).
  const isConv = Boolean(form.currencyId) && Boolean(ticketCurId) && String(form.currencyId) !== ticketCurId;
  const formSym = isConv ? ticketSym : (formCurrency?.symbol || formCurrency?.label || defaultCurrencySymbol);
  // Compte source du paye initial : defaut = compte maintenance du proprietaire s'il couvre le paye
  // dans la devise du ticket, sinon la caisse. Modifiable ; seul le compte choisi est debite.
  const paidCentsNow = toCents(paidValue);
  const sourceOptions = Array.isArray(sourcesApi.data?.options) ? sourcesApi.data.options : [];
  const maintOpt = sourceOptions.find((o) => o.key === "maintenance");
  const maintBal = maintOpt?.balances?.find((b) => String(b.currencyId) === ticketCurId);
  const autoSourceKey = maintOpt && maintBal && paidCentsNow > 0 && toCents(maintBal.balance) >= paidCentsNow ? "maintenance" : "treasury:cash";
  const effectiveSourceKey = form.sourceTouched && form.sourceKey ? form.sourceKey : autoSourceKey;
  const setConv = (patch) => setForm((current) => {
    const next = { ...current, ...patch };
    const nextIsConv = Boolean(next.currencyId) && Boolean(ticketCurId) && String(next.currencyId) !== ticketCurId;
    if (!nextIsConv) {
      // Retour a la devise du ticket : plus de conversion, on vide origine / taux (jamais envoyes).
      next.originalAmount = "";
      next.exchangeRate = "";
      next.exchangeRateDate = "";
      next.plannedTouched = false;
      return next;
    }
    const cents = convertCents(next.originalAmount, next.exchangeRate);
    if (!current.plannedTouched && cents !== null) next.plannedAmount = fromCents(cents);
    return next;
  });
  const convCents = isConv ? convertCents(form.originalAmount, form.exchangeRate) : null;
  const duplicate = form.description && form.plannedAmount ? findDuplicateCost(costs, form) : null;
  // Budget du ticket (meme devise que le ticket) : prevu saisi + deja depense (couts charges) vs estime. Non bloquant.
  const ticketKey = currencyKey(toId(ticketCurId), ticketSym);
  const spentSoFar = costs.reduce((sum, cost) => (costCurKey(cost) === ticketKey ? sum + toCents(cost.paidAmount) : sum), 0);
  const overrun = !costsApi.error && !costsApi.loading
    ? costOverrunWarning({ estimatedCents: toCents(ticket.estimatedCost), spentCents: spentSoFar, plannedCents: toCents(form.plannedAmount) })
    : null;

  // 7 : modification du prevu (jamais sous le deja paye).
  const [planEdit, setPlanEdit] = useState(null);
  const submitPlanEdit = async () => {
    const cost = costs.find((c) => c.id === planEdit.costId);
    const planned = Number(planEdit.value);
    if (!(planned > 0)) { setPlanEdit((cur) => ({ ...cur, error: t("Montant prévu invalide.") })); return; }
    if (cost && toCents(planned) < toCents(cost.paidAmount)) {
      setPlanEdit((cur) => ({ ...cur, error: tf(t("Le prévu ne peut pas être inférieur au payé ({paid})."), { paid: moneyExact(cost.paidAmount, costSym(cost)) }) }));
      return;
    }
    setPlanEdit((cur) => ({ ...cur, busy: true, error: "" }));
    try {
      await api.updateMaintenanceCost(planEdit.costId, { plannedAmount: planned });
      setPlanEdit(null);
      await reloadAll();
    } catch (err) {
      setPlanEdit((cur) => ({ ...cur, busy: false, error: err.message || String(err) }));
    }
  };

  return (
    <Modal title={tf(t("Couts - {title}"), {title: ticket.title})} subtitle={ticket.propertyName || ""} icon={<CircleDollarSign size={20} />} className="domus-property-modal" onClose={onClose}>
      <div className="domus-property-form">
        <FormSection icon={<Eye size={14} />} title={t("Couts existants")}>
          {costsApi.loading ? <p className="muted">{t("Chargement...")}</p> : costsApi.error ? (
            <div className="api-error" role="alert">
              <p>{t("Impossible de charger les coûts.")} {String(costsApi.error?.message || costsApi.error)}</p>
              <button type="button" className="btn" onClick={() => costsApi.reload()}>{t("Réessayer")}</button>
            </div>
          ) : (
            <div className="mcost-list">
              {costs.map((cost) => {
                const sym = costSym(cost);
                const payments = Array.isArray(cost.payments) ? cost.payments : [];
                const status = cost.paymentStatus || "paid";
                const canPay = mode !== "view" && toCents(cost.remainingAmount) > 0;
                return (
                  <div
                    className="mcost-card mcost-card-click"
                    key={cost.id}
                    onClick={(e) => { if (!e.target.closest("button,input,select,textarea,a,label,.mcost-payform,.mcost-payments")) setDetailId(cost.id); }}
                  >
                    <div className="mcost-head">
                      <strong>
                        <button type="button" className="mcost-open" aria-label={tf(t("Ouvrir la fiche du coût « {name} »"), { name: cost.description })} onClick={() => setDetailId(cost.id)}>{cost.description}</button>
                      </strong>
                      <span className={`mcost-badge mcost-${status}`}>{t(PAY_STATUS_LABEL[status] || status)}</span>
                    </div>
                    <div className="mcost-sub">
                      {[costTypeLabel(cost.type), cost.workerName || cost.vendorName, costDate(cost)].filter(Boolean).join(" · ")}
                      {cost.hasReceipt && <span className="mcost-pill">{t("Reçu joint")}</span>}
                      {(() => { const st = checkStats(cost.notes); return st.total > 0 ? <span className="mcost-pill">{tf(t("{done}/{total} faits"), st)}</span> : null; })()}
                    </div>
                    <div className="mcost-amounts">
                      {tf(t("Payé {paid} / Prévu {planned}"), { paid: moneyExact(cost.paidAmount, sym), planned: moneyExact(cost.plannedAmount, sym) })}
                      {" — "}
                      <b>{tf(t("Reste {rest}"), { rest: moneyExact(cost.remainingAmount, sym) })}</b>
                    </div>
                    {conversionLine(cost, sym, currencyOptions) && <div className="mcost-sub">{conversionLine(cost, sym, currencyOptions)}</div>}
                    <div className="mcost-actions">
                      {canPay && (
                        <button type="button" className="btn btn-primary" onClick={() => startPayment(cost)}>
                          <Plus size={14} /> {t("Ajouter un versement")}
                        </button>
                      )}
                      {mode !== "view" && (
                        <button type="button" className="btn" onClick={() => setPlanEdit({ costId: cost.id, value: cost.plannedAmount, error: "", busy: false })}>
                          <Pencil size={14} /> {t("Modifier le prévu")}
                        </button>
                      )}
                      {payments.length > 0 && (
                        <button type="button" className="btn" onClick={() => setOpenPayments((cur) => ({ ...cur, [cost.id]: !cur[cost.id] }))}>
                          {tf(t("Versements ({n})"), { n: payments.length })}
                        </button>
                      )}
                    </div>
                    {planEdit && planEdit.costId === cost.id && (
                      <div className="mcost-payform">
                        <DomusPropertyField label={tf(t("Montant prévu ({sym})"), { sym })} type="number" value={planEdit.value} onChange={(value) => setPlanEdit((cur) => ({ ...cur, value }))} helper={tf(t("Déjà payé : {paid}"), { paid: moneyExact(cost.paidAmount, sym) })} />
                        {planEdit.error && <div className="api-error">{planEdit.error}</div>}
                        <div className="mcost-pay-actions">
                          <button type="button" className="btn" disabled={planEdit.busy} onClick={() => setPlanEdit(null)}>{t("Annuler")}</button>
                          <button type="button" className="btn btn-primary" disabled={planEdit.busy} onClick={submitPlanEdit}>{planEdit.busy ? t("Enregistrement...") : t("Enregistrer le prévu")}</button>
                        </div>
                      </div>
                    )}
                    {openPayments[cost.id] && (
                      <div className="mcost-payments">
                        {payments.map((payment) => (
                          <div className="mcost-payment" key={payment.id}>
                            <span>{compactDate(payment.paidDate)} - {costMethodLabel(payment.paymentMethod)}</span>
                            <b>{moneyExact(payment.amount, sym)}</b>
                            <span className="mcost-payment-btns">
                              {payment.hasReceipt && (
                                <>
                                <button type="button" className="btn" onClick={() => api.maintenanceCostPaymentReceiptUrl(payment.id).catch((err) => setPayError(err.message || String(err)))}>{t("Reçu")}</button>
                                <button type="button" className="btn" aria-label={t("Télécharger")} title={t("Télécharger")} onClick={() => api.maintenanceCostPaymentReceiptDownload(payment.id).catch((err) => setPayError(err.message || String(err)))}><Download size={14} /></button>
                              </>
                              )}
                              {mode !== "view" && (
                                <button type="button" className="btn" aria-label={t("Supprimer le versement")} onClick={() => removePayment(payment, cost)}><Trash2 size={14} /></button>
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {payForm && payForm.costId === cost.id && (
                      <div className="mcost-payform">
                        <DomusPropertyField label={t("Date")} type="date" value={payForm.paymentDate} onChange={(paymentDate) => setPayForm((cur) => ({ ...cur, paymentDate }))} />
                        {Array.isArray(payForm.sources) && payForm.sources.length > 0 && (
                          <label className="domus-property-field">
                            <span>{t("Compte source")}</span>
                            <select value={payForm.sourceKey} style={{ minHeight: 44 }} onChange={(e) => setPayForm((cur) => ({ ...cur, sourceKey: e.target.value }))}>
                              {payForm.sources.map((o) => (
                                <option key={o.key} value={o.key}>{o.label}{sourceBalancesText(o) ? ` (${sourceBalancesText(o)})` : ""}</option>
                              ))}
                            </select>
                            <small className="muted">{t("Seul le compte choisi est débité.")}</small>
                          </label>
                        )}
                        <DomusPropertySelect label={t("Paiement")} value={payForm.paymentMethod} onChange={(paymentMethod) => setPayForm((cur) => ({ ...cur, paymentMethod }))} options={costMethodOptions()} />
                        <DomusPropertyField label={tf(t("Montant du versement ({sym})"), { sym })} type="number" value={payForm.amount} onChange={(amount) => setPayForm((cur) => ({ ...cur, amount }))} helper={tf(t("Reste à payer : {rest}"), { rest: moneyExact(cost.remainingAmount, sym) })} />
                        <label className="domus-property-field">
                          <span>{t("Reçu (optionnel)")}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { const file = e.target.files?.[0] || null; setPayForm((cur) => ({ ...cur, file })); }} />
                        </label>
                        {payError && <div className="api-error">{payError}</div>}
                        <div className="mcost-pay-actions">
                          <button type="button" className="btn" disabled={payBusy} onClick={() => { setPayForm(null); setPayError(""); }}>{t("Annuler")}</button>
                          <button type="button" className="btn btn-primary" disabled={payBusy || !(Number(payForm.amount) > 0)} onClick={submitPayment}>
                            {payBusy ? t("Enregistrement...") : t("Enregistrer le versement")}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {costs.length === 0 && <p className="muted">{t("Aucun cout enregistre.")}</p>}
            </div>
          )}
          {payError && !payForm && <div className="api-error">{payError}</div>}
          {!costsApi.error && (<>
          <div className="mcost-totals">
            {totalsByCur.length === 0
              ? <div className="ops-score"><span>{t("Total")}</span><b>{moneyExact(0, defaultCurrencySymbol)}</b></div>
              : totalsByCur.map(([key, tot]) => {
                  const sym = tot.sym;
                  return (
                  <div key={key}>
                    <div className="ops-score"><span>{tf(t("Prévu {sym}"), {sym})}</span><b>{moneyExact(tot.planned / 100, sym)}</b></div>
                    <div className="ops-score"><span>{tf(t("Payé {sym}"), {sym})}</span><b>{moneyExact(tot.paid / 100, sym)}</b></div>
                    <div className="ops-score"><span>{tf(t("Reste {sym}"), {sym})}</span><b>{moneyExact(tot.remaining / 100, sym)}</b></div>
                  </div>
                  );
                })}
          </div>
          {typeSubtotals.length > 0 && (
            <div className="mcost-totals mcost-subtotals">
              {typeSubtotals.map((row) => (
                <div className="mcost-subtotal" key={row.type}>
                  <span>{row.label}</span>
                  <b>{row.entries.map(([, tot]) => `${moneyExact(tot.planned / 100, tot.sym)} (${tf(t("payé {paid}"), { paid: moneyExact(tot.paid / 100, tot.sym) })})`).join(" + ")}</b>
                </div>
              ))}
            </div>
          )}
          </>)}
        </FormSection>
        {detailCost && (
          <CostDetailModal
            cost={detailCost}
            sym={costSym(detailCost)}
            mode={mode}
            currencyOptions={currencyOptions}
            onClose={() => setDetailId(null)}
            onAddPayment={(cost) => { setDetailId(null); startPayment(cost); }}
            onEditPlanned={(cost) => { setDetailId(null); setPlanEdit({ costId: cost.id, value: cost.plannedAmount, error: "", busy: false }); }}
            onDelete={async (cost) => {
              if (!(await confirm({ title: t("Supprimer le coût"), message: tf(t("Supprimer le coût « {name} » ? Ses écritures comptables seront annulées."), { name: cost.description }), confirmLabel: t("Supprimer"), danger: true }))) return;
              await api.deleteMaintenanceCost(cost.id);
              setDetailId(null);
              await reloadAll();
            }}
            onNotesChange={async (cost, notes) => { await api.updateMaintenanceCost(cost.id, { notes }); await reloadAll(); }}
            onWorkCategoryChange={async (cost, workCategory) => { await api.updateMaintenanceCost(cost.id, { workCategory: workCategory || null }); await reloadAll(); }}
          />
        )}
        {mode !== "view" && (
          <FormSection icon={<Plus size={14} />} title={t("Nouveau cout")}>
            <div className="domus-property-form-grid">
              <DomusPropertySelect label={t("Type")} value={form.type} onChange={(type) => set({ type })} options={COST_TYPES()} />
              <DomusPropertySelect label={t("Poste")} value={form.workCategory} onChange={(workCategory) => set({ workCategory })} options={workCategoryOptions(ticket.defaultWorkCategory ? tf(t("Par défaut ({poste})"), { poste: workCategoryLabel(ticket.defaultWorkCategory) }) : t("Non classé"))} />
              <DomusPropertySelect label={t("Paiement")} value={form.paymentMethod} onChange={(paymentMethod) => set({ paymentMethod })} options={[["cash", t("Cash")], ["bank", t("Banque")], ["mobile_money", t("Mobile money")], ["cheque", t("Cheque")]]} />
              <DomusPropertySelect label={t("Fournisseur")} value={form.supplierId} onChange={(supplierId) => {
                const opt = supplierOptions.find(([id]) => id === supplierId);
                set({ supplierId, vendorName: opt ? opt[1].replace(" (personne)", "") : form.vendorName });
              }} options={[["", t("— Aucun / saisir ci-dessous —")], ...supplierOptions]} />
              <DomusPropertyField label={t("Fournisseur (texte libre)")} value={form.vendorName} onChange={(vendorName) => set({ vendorName })} />
              <DomusPropertyField label={t("Intervenant")} value={form.workerName} onChange={(workerName) => set({ workerName })} list={workerNames} helper={t("Qui a realise ce travail")} />
              <DomusPropertyField label={t("Date paiement")} type="date" value={form.paymentDate} onChange={(paymentDate) => set({ paymentDate })} />
              {isConv ? (
                <>
                  <MoneyField label={t("Montant d'origine")} value={form.originalAmount} currencyId={form.currencyId} currencyOptions={currencyOptions} onAmountChange={(originalAmount) => setConv({ originalAmount })} onCurrencyChange={(currencyId) => setConv({ currencyId, exchangeRateDate: form.exchangeRateDate || todayLocal() })} />
                  <DomusPropertyField label={tf(t("Taux : 1 {ticket} = X {origin}"), { ticket: ticketSym, origin: originSym })} type="number" value={form.exchangeRate} onChange={(exchangeRate) => setConv({ exchangeRate })} helper={tf(t("Ex. 1 {ticket} = 2250 {origin}"), { ticket: ticketSym, origin: originSym })} />
                  <DomusPropertyField label={t("Date du taux")} type="date" value={form.exchangeRateDate || todayLocal()} onChange={(exchangeRateDate) => set({ exchangeRateDate })} />
                  <DomusPropertyField label={tf(t("Montant prévu ({sym})"), { sym: ticketSym })} type="number" value={form.plannedAmount} onChange={(plannedAmount) => set({ plannedAmount, plannedTouched: true })} helper={convCents !== null ? `${moneyExact(form.originalAmount, originSym)} ÷ ${fmtRate(form.exchangeRate)} = ${moneyExact(convCents / 100, ticketSym)}` : t("Calculé : origine / taux, modifiable")} />
                </>
              ) : (
                <MoneyField label={t("Montant prévu")} value={form.plannedAmount} currencyId={form.currencyId} currencyOptions={currencyOptions} onAmountChange={(plannedAmount) => set({ plannedAmount })} onCurrencyChange={(currencyId) => setConv({ currencyId, exchangeRateDate: form.exchangeRateDate || todayLocal() })} />
              )}
              <DomusPropertyField label={tf(t("Payé maintenant ({sym})"), { sym: formSym })} type="number" value={paidValue} onChange={(amount) => set({ amount, paidTouched: true })} helper={t("0 = rien n'est encore payé : rien ne sort de la caisse")} />
              {paidCentsNow > 0 && sourceOptions.length > 0 && (
                <label className="domus-property-field" style={{ gridColumn: "1 / -1" }}>
                  <span>{t("Compte source")}</span>
                  <select value={effectiveSourceKey} style={{ minHeight: 44 }} onChange={(e) => set({ sourceKey: e.target.value, sourceTouched: true, ...(e.target.value.startsWith("treasury:") ? { paymentMethod: e.target.value.slice(9) } : {}) })}>
                    {sourceOptions.map((o) => (
                      <option key={o.key} value={o.key}>{o.label}{sourceBalancesText(o) ? ` (${sourceBalancesText(o)})` : ""}</option>
                    ))}
                  </select>
                  <small className="muted">{t("Seul le compte choisi est débité.")}</small>
                </label>
              )}
            </div>
            <DomusPropertyField label={t("Description")} value={form.description} onChange={(description) => set({ description })} required />
            {duplicate && (
              <div className="mcost-warning" role="alert">
                {tf(t("Attention : un coût similaire existe déjà (« {name} », {amount}). Vous pouvez quand même enregistrer."), { name: duplicate.description, amount: moneyExact(duplicate.plannedAmount, costSym(duplicate)) })}
              </div>
            )}
            {overrun && (
              <div className="mcost-warning" role="alert">
                {tf(t("Ce coût fait dépasser le budget du ticket de {over} (estimé {est})."), { over: moneyExact(overrun.overCents / 100, ticketSym), est: moneyExact(overrun.estimatedCents / 100, ticketSym) })}
              </div>
            )}
            <NotesEditor label={t("Notes")} value={form.notes} onChange={(notes) => set({ notes })} />
          </FormSection>
        )}
      </div>
      {error && <div className="api-error mcost-modal-error" role="alert">{error}</div>}
      {mode === "view" ? (
        <div className="modal-actions"><button type="button" className="btn" onClick={onClose}>{t("Fermer")}</button></div>
      ) : (
        <ModalActions busy={busy} disabled={!form.description || !form.plannedAmount} onClose={onClose} onSave={() => onSave(ticket, { ...form, sourceKey: effectiveSourceKey })} />
      )}
    </Modal>
  );
}

const COST_TYPES = () => [["materiel", t("Matériel")], ["labour", t("Main d'oeuvre")], ["service", t("Service")], ["transport", t("Transport")]];
const costTypeLabel = (type) => COST_TYPES().find(([key]) => key === type)?.[1] || type || "";
const costDate = (cost) => {
  const raw = cost.paymentDate || cost.costDate || cost.createdAt;
  return raw ? compactDate(raw) : "";
};
const fmtRate = (value) => Number(value).toLocaleString("fr-FR", { maximumFractionDigits: 10 });

// "8 000 FC · taux 2 250 → 3,56 $" quand le cout a ete saisi dans une autre devise.
function conversionLine(cost, sym, currencyOptions) {
  if (!(Number(cost.originalAmount) > 0) || !(Number(cost.exchangeRate) > 0)) return "";
  const opt = (currencyOptions || []).find((o) => String(o.value) === String(cost.originalCurrencyId));
  const originSym = cleanCurrencySymbol({ currencySymbol: cost.originalCurrencySymbol }) || opt?.symbol || opt?.label || "";
  return `${moneyExact(cost.originalAmount, originSym)} · ${t("taux")} ${fmtRate(cost.exchangeRate)} → ${moneyExact(cost.plannedAmount, sym)}`;
}

// Edition des notes : Texte / Liste (lignes "- ") / A cocher (lignes "- [ ] ").
function NotesEditor({ label, value, onChange }) {
  const [mode, setMode] = useState(() => detectNotesMode(value));
  const items = parseNotes(value);
  const kind = mode === "check" ? "check" : "bullet";
  const setItems = (list) => onChange(serializeNotes(list));
  const switchMode = (next) => { setMode(next); onChange(convertNotes(value, next)); };
  return (
    <div className="domus-property-field mnotes">
      <span>{label}</span>
      <div className="mnotes-modes" role="group" aria-label={label}>
        {[["text", t("Texte")], ["list", t("Liste")], ["check", t("À cocher")]].map(([key, text]) => (
          <button type="button" key={key} className={`btn${mode === key ? " btn-primary" : ""}`} aria-pressed={mode === key} onClick={() => switchMode(key)}>{text}</button>
        ))}
      </div>
      {mode === "text" ? (
        <textarea aria-label={label} value={value || ""} rows={3} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <div className="mnotes-lines">
          {items.map((item, index) => (
            <div className="mnotes-line" key={index}>
              {kind === "check" && (
                <input type="checkbox" aria-label={tf(t("Fait : ligne {n}"), { n: index + 1 })} checked={Boolean(item.checked)} onChange={(e) => setItems(items.map((it, i) => (i === index ? { ...it, checked: e.target.checked } : it)))} />
              )}
              <input type="text" aria-label={tf(t("Ligne {n}"), { n: index + 1 })} value={item.text} onChange={(e) => setItems(items.map((it, i) => (i === index ? { ...it, text: e.target.value } : it)))} />
              <button type="button" className="btn" aria-label={t("Retirer la ligne")} onClick={() => setItems(items.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
            </div>
          ))}
          <button type="button" className="btn" onClick={() => setItems([...items, kind === "check" ? { kind, checked: false, text: "" } : { kind, text: "" }])}><Plus size={14} /> {t("Ajouter une ligne")}</button>
        </div>
      )}
    </div>
  );
}

// Fiche detail d'un cout (plein ecran sur mobile). Les cases a cocher s'enregistrent immediatement.
function CostDetailModal({ cost, sym, mode, currencyOptions, onClose, onAddPayment, onEditPlanned, onDelete, onNotesChange, onWorkCategoryChange }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const payments = Array.isArray(cost.payments) ? cost.payments : [];
  const status = cost.paymentStatus || "paid";
  const readOnly = mode === "view";
  const notes = parseNotes(cost.notes);
  const stats = checkStats(cost.notes);
  const methodLabel = cost.paymentMethod ? costMethodLabel(cost.paymentMethod) : "";
  const conversion = conversionLine(cost, sym, currencyOptions);
  const run = async (fn) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (err) { setError(err.message || String(err)); } finally { setBusy(false); }
  };
  const rows = [
    [t("Type"), costTypeLabel(cost.type)],
    [t("Poste"), workCategoryLabel(cost.workCategory)],
    [t("Date"), costDate(cost)],
    [t("Fournisseur"), cost.vendorName],
    [t("Intervenant"), cost.workerName],
    [t("Paiement"), methodLabel],
  ].filter(([, v]) => v);
  return createPortal(
    <Modal title={cost.description} subtitle={costTypeLabel(cost.type)} icon={<CircleDollarSign size={20} />} className="mcost-detail-modal" onClose={onClose}>
      <div className="domus-property-form mcost-detail">
        <div className="mcost-head">
          <span className={`mcost-badge mcost-${status}`}>{t(PAY_STATUS_LABEL[status] || status)}</span>
          {cost.hasReceipt && (
            <span className="mcost-payment-btns">
            <button type="button" className="btn" onClick={() => run(() => api.maintenanceCostReceiptUrl(cost.id))}>{t("Voir le reçu")}</button>
            <button type="button" className="btn" onClick={() => run(() => api.maintenanceCostReceiptDownload(cost.id))}><Download size={14} /> {t("Télécharger")}</button>
          </span>
          )}
        </div>
        <div className="mcost-detail-grid">
          {rows.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
          <div><span>{t("Prévu")}</span><b>{moneyExact(cost.plannedAmount, sym)}</b></div>
          <div><span>{t("Payé")}</span><b>{moneyExact(cost.paidAmount, sym)}</b></div>
          <div><span>{t("Reste")}</span><b>{moneyExact(cost.remainingAmount, sym)}</b></div>
        </div>
        {!readOnly && onWorkCategoryChange && (
          <DomusPropertySelect label={t("Changer le poste")} value={cost.workCategory || ""} onChange={(v) => run(() => onWorkCategoryChange(cost, v))} options={workCategoryOptions(t("Non classé"))} />
        )}
        {conversion && <div className="mcost-sub">{conversion}{cost.exchangeRateDate ? ` (${compactDate(cost.exchangeRateDate)})` : ""}</div>}
        <h4 className="mcost-detail-title">{tf(t("Versements ({n})"), { n: payments.length })}</h4>
        {payments.length === 0 && <p className="muted">{t("Aucun versement.")}</p>}
        <div className="mcost-payments">
          {payments.map((payment) => (
            <div className="mcost-payment" key={payment.id}>
              <span>{compactDate(payment.paidDate)} - {costMethodLabel(payment.paymentMethod)}</span>
              <b>{moneyExact(payment.amount, sym)}</b>
              {payment.hasReceipt && (
                <span className="mcost-payment-btns">
                  <button type="button" className="btn" onClick={() => run(() => api.maintenanceCostPaymentReceiptUrl(payment.id))}>{t("Reçu")}</button>
                  <button type="button" className="btn" aria-label={t("Télécharger")} title={t("Télécharger")} onClick={() => run(() => api.maintenanceCostPaymentReceiptDownload(payment.id))}><Download size={14} /></button>
                </span>
              )}
            </div>
          ))}
        </div>
        {notes.length > 0 && (
          <>
            <h4 className="mcost-detail-title">{t("Notes")}{stats.total > 0 ? ` — ${tf(t("{done}/{total} faits"), stats)}` : ""}</h4>
            <div className="mnotes-view">
              {notes.map((item, index) => {
                if (item.kind === "check") {
                  return (
                    <label className="mnotes-check" key={index}>
                      <input type="checkbox" checked={item.checked} disabled={readOnly || busy} onChange={() => run(() => onNotesChange(cost, toggleNoteLine(cost.notes, index)))} />
                      <span className={item.checked ? "mnotes-done" : ""}>{item.text}</span>
                    </label>
                  );
                }
                return <div key={index} className="mnotes-text">{item.kind === "bullet" ? `• ${item.text}` : item.text}</div>;
              })}
            </div>
          </>
        )}
        {error && <div className="api-error" role="alert">{error}</div>}
      </div>
      <div className="modal-actions mcost-detail-actions">
        {!readOnly && toCents(cost.remainingAmount) > 0 && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onAddPayment(cost)}><Plus size={14} /> {t("Ajouter un versement")}</button>}
        {!readOnly && <button type="button" className="btn" disabled={busy} onClick={() => onEditPlanned(cost)}><Pencil size={14} /> {t("Modifier le prévu")}</button>}
        {!readOnly && <button type="button" className="btn" disabled={busy} onClick={() => run(() => onDelete(cost))}><Trash2 size={14} /> {t("Supprimer")}</button>}
        <button type="button" className="btn" onClick={onClose}>{t("Fermer")}</button>
      </div>
    </Modal>,
    document.body,
  );
}

function PhotosModal({ ticket, onClose }) {
  const photosApi = useApi(() => api.maintenancePhotos(ticket.id), [ticket.id]);
  const confirm = useConfirm();
  const [uploadType, setUploadType] = useState(isDone(ticket) ? "after" : "before");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const photos = Array.isArray(photosApi.data) ? photosApi.data : photosApi.data?.data || [];
  const grouped = PHOTO_TYPES.map((type) => ({
    ...type,
    items: photos.filter((photo) => (photo.photoType || "before") === type.key),
  }));

  async function handleUpload(file) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await api.uploadMaintenancePhoto(ticket.id, file, uploadType);
      await photosApi.reload();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(photoId) {
    if (!(await confirm({
      title: t("Supprimer la photo"),
      message: t("Supprimer cette photo ?"),
      confirmLabel: t("Supprimer"),
      danger: true,
    }))) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteMaintenancePhoto(photoId);
      await photosApi.reload();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={tf(t("Photos - {title}"), { title: ticket.title })}
      subtitle={ticket.propertyName || ""}
      icon={<Images size={20} />}
      className="domus-property-modal"
      onClose={onClose}
    >
      <div className="domus-property-form">
        <FormSection icon={<Camera size={14} />} title={t("Type de photo")}>
          <div className="immo-filter-group">
            {PHOTO_TYPES.map((type) => (
              <button
                key={type.key}
                type="button"
                className={uploadType === type.key ? "active" : ""}
                onClick={() => setUploadType(type.key)}
              >
                {type.label}
              </button>
            ))}
          </div>
        </FormSection>

        {photosApi.loading ? <p className="muted">{t("Chargement...")}</p> : (
          grouped.map((group) => (
            <FormSection key={group.key} icon={<Images size={14} />} title={group.label}>
              <div className="domus-photo-strip">
                {group.items.map((photo) => (
                  <div className="domus-photo-thumb" key={photo.id}>
                    <AuthImg path={api.maintenancePhotoPath(photo.id)} alt={photo.originalName || group.label} />
                    <button type="button" onClick={() => handleDelete(photo.id)} disabled={busy} title={t("Supprimer la photo")}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
                {group.key === uploadType && (
                  <label className="domus-photo-add">
                    <Camera size={16} />
                    <span>{t("Ajouter")}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) handleUpload(file);
                      }}
                    />
                  </label>
                )}
                {group.items.length === 0 && group.key !== uploadType && <p className="muted">{t("Aucune photo.")}</p>}
              </div>
            </FormSection>
          ))
        )}

        {error && <div className="api-error">{error}</div>}
      </div>
      <div className="modal-actions"><button className="btn" onClick={onClose}>{t("Fermer")}</button></div>
    </Modal>
  );
}

// Confirmation exigée pour passer un ticket en "Resolu" : au moins une photo "after"
// ou un commentaire de résolution (annexé à la description, pas de colonne dédiée).
function ResolveModal({ ticket, busy, error, onClose, onConfirm }) {
  const photosApi = useApi(() => api.maintenancePhotos(ticket.id), [ticket.id]);
  const [comment, setComment] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");

  const photos = Array.isArray(photosApi.data) ? photosApi.data : photosApi.data?.data || [];
  const afterPhotos = photos.filter((photo) => (photo.photoType || "before") === "after");
  const hasPhoto = afterPhotos.length > 0;
  const hasComment = comment.trim().length > 0;

  async function handleUpload(file) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError("");
    try {
      await api.uploadMaintenancePhoto(ticket.id, file, "after");
      await photosApi.reload();
    } catch (err) {
      setPhotoError(err.message || String(err));
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <Modal
      title={t("Marquer comme resolu")}
      subtitle={ticket.title}
      icon={<CheckCircle2 size={20} />}
      className="domus-property-modal"
      onClose={onClose}
    >
      <div className="domus-property-form">
        <FormSection icon={<Camera size={14} />} title={t("Photo apres travaux")}>
          <div className="domus-photo-strip">
            {afterPhotos.map((photo) => (
              <div className="domus-photo-thumb" key={photo.id}>
                <AuthImg path={api.maintenancePhotoPath(photo.id)} alt={photo.originalName || "after"} />
              </div>
            ))}
            <label className="domus-photo-add">
              <Camera size={16} />
              <span>{t("Ajouter")}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={photoBusy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) handleUpload(file);
                }}
              />
            </label>
          </div>
          {photoError && <div className="api-error">{photoError}</div>}
        </FormSection>
        <FormSection icon={<Pencil size={14} />} title={t("Ou commentaire de resolution")}>
          <DomusPropertyField
            label={t("Commentaire")}
            value={comment}
            onChange={setComment}
            textarea
            placeholder={t("Obligatoire si aucune photo n'est ajoutee")}
          />
        </FormSection>
        {!hasPhoto && !hasComment && (
          <p className="muted" style={{ margin: "0 24px" }}>
            {t("Ajoutez une photo apres travaux ou un commentaire pour confirmer la resolution.")}
          </p>
        )}
        {error && <div className="api-error" style={{ margin: "0 24px" }}>{error}</div>}
      </div>
      <ModalActions
        busy={busy}
        disabled={!hasPhoto && !hasComment}
        onClose={onClose}
        onSave={() => onConfirm({ comment, hasPhoto })}
      />
    </Modal>
  );
}

function MoneyField({ label, value, currencyId, currencyOptions, onAmountChange, onCurrencyChange }) {
  return (
    <label className="domus-property-field">
      <span>{label}</span>
      <div className="domus-money-input">
        <input type="number" value={value ?? ""} onChange={(e) => onAmountChange(e.target.value)} />
        <select value={currencyId ?? ""} onChange={(e) => onCurrencyChange(e.target.value)}>
          {currencyOptions.map((option) => <option key={option.value} value={option.value}>{option.symbol || option.label}</option>)}
        </select>
      </div>
    </label>
  );
}
