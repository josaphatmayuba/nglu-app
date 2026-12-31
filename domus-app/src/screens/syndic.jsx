// Domus — fonds syndic : ecran admin (fonds, caisse, gestionnaire, file « A valider ») et espace gestionnaire.
// Regles : montants = chaines exactes du serveur + devise lue en base ; aucune donnee de loyer cote gestionnaire ;
// zones tactiles >= 44 px ; defilement horizontal des tableaux (mobile 360 px).
import { useEffect, useMemo, useState } from "react";
import { Check, Coins, LogOut, Plus, RefreshCw, Search, X } from "lucide-react";
import { api } from "../api.js";
import { clearToken, useAuthUser } from "../auth.jsx";
import { moneyExact, useApi } from "../data.js";
import { t, tf } from "../i18n.js";
import { ProofButton } from "../components/ProofModal.jsx";
import { ApiError, Loading } from "./dashboard.jsx";
import { Modal } from "./biens.jsx";
import { ImmoToolbar, Metric, MetricsGrid } from "./ui.jsx";

const TAP = { minHeight: 44 };
const today = () => new Date().toISOString().slice(0, 10);
const normAmount = (v) => String(v ?? "").trim().replace(/\s/g, "").replace(",", ".");
const amountOk = (v) => /^\d{1,13}(\.\d{1,2})?$/.test(normAmount(v)) && Number(normAmount(v)) > 0;
const cents = (v) => Math.round(Number(v) * 100); // chaines serveur a 2 decimales : conversion exacte, pas d'arrondi metier
const fromCents = (c) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;

const KIND_LABEL = { tenant_syndic: "Syndic reçu", expense: "Dépense", staff_payment: "Paiement personnel" };
const STATUS_LABEL = { pending: "À valider", approved: "Approuvée", rejected: "Rejetée", processing: "En cours", voided: "Annulée" };
const STATUS_COLOR = { pending: "#b45309", approved: "#15803d", rejected: "#b91c1c", processing: "#475569", voided: "#475569" };
const SOURCE_LABEL = {
  tenant_syndic: "Syndic locataire", deposit_syndic: "Syndic (caution)", declaration_syndic: "Syndic locataire", counter_syndic: "Syndic encaissé (guichet)",
  property_expense: "Dépense", maintenance_payment: "Maintenance", payroll: "Paie", opening: "Solde d'ouverture",
  owner_deposit: "Versement propriétaire", adjustment: "Ajustement", lease_fee_payment: "Frais de bail",
};
const METHODS = [["cash", "Espèces"], ["bank", "Banque"], ["mobile_money", "Mobile money"], ["other", "Autre"]];

function StatusPill({ status }) {
  return (
    <span className="immo-pill" style={{ color: STATUS_COLOR[status] || "#475569", borderColor: STATUS_COLOR[status] || "#cbd5e1", background: "#fff", border: "1px solid" }}>
      {t(STATUS_LABEL[status] || status)}
    </span>
  );
}

function Balances({ balances, fallbackSymbol = "" }) {
  if (!balances?.length) return <span className="muted">{moneyExact(0, fallbackSymbol)}</span>;
  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "2px 12px", fontWeight: 700 }}>
      {balances.map((b) => <span key={b.currencyId}>{moneyExact(b.balance, b.currencySymbol || b.currencyCode || "")}</span>)}
    </span>
  );
}

// Defilement horizontal tactile pour les tableaux (jamais de flexWrap qui casse les colonnes).
const Scroll = ({ children }) => <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>{children}</div>;

const CATEGORY_LABEL = {
  insurance: "Assurance", property_tax: "Taxe foncière", hoa: "Copropriété", maintenance_general: "Entretien", management_fee: "Frais de gestion",
  security: "Gardiennage / sécurité", cleaning: "Nettoyage", legal_fees: "Frais juridiques", other: "Autre",
};

// Libelle lisible d'un mouvement : serveur (displayLabel), sinon note sans prefixe technique « [..] ».
const movementLabel = (m) => m.displayLabel || String(m.note || "").replace(/^\s*\[[^\]]*\]\s*/, "").trim() || t(SOURCE_LABEL[m.sourceType] || m.sourceType);
const fmtStamp = (v) => String(v || "").replace("T", " ").slice(0, 16);

// Detail d'un mouvement : montant exact + devise, libelle complet, statut, auteur, origine (depense, paiement...).
function MovementModal({ m, symbol, onClose }) {
  const o = m.origin;
  const active = m.status === "true";
  const row = (k, v) => (v == null || v === "" ? null : <div key={k} className="immo-pay-row"><span>{k}</span><strong style={{ textAlign: "right", overflowWrap: "anywhere" }}>{v}</strong></div>);
  const originTitle = !o ? null
    : o.kind === "property_expense" ? `${t("Dépense Domus")} n° ${o.id}`
    : o.kind === "maintenance_payment" ? `${t("Paiement maintenance")} n° ${o.id}`
    : o.kind === "rent_payment" ? `${t("Paiement de loyer")} #${o.id}`
    : `${t(SOURCE_LABEL[o.kind] || o.kind)} n° ${o.id}`;
  return (
    <Modal title={t("Détail du mouvement")} subtitle={active ? null : <span style={{ color: "#475569" }}>{t("Annulé")}</span>} onClose={onClose}>
      <div className="domus-property-form">
        <section className="domus-form-section">
          <p style={{ margin: "0 0 8px", fontWeight: 600, overflowWrap: "anywhere" }}>{movementLabel(m)}</p>
          {row(t("Date"), String(m.movementDate).slice(0, 10))}
          {row(t("Nature"), t(SOURCE_LABEL[m.sourceType] || m.sourceType))}
          {row(t("Montant"), `${m.direction === "credit" ? "+" : "−"} ${moneyExact(m.amount, symbol)}`)}
          {row(t("Bien"), m.propertyName)}
          {row(t("Moyen"), METHODS.find(([k]) => k === m.paymentMethod)?.[1] || m.paymentMethod)}
          {m.cleanNote && m.cleanNote !== movementLabel(m) ? row(t("Note"), m.cleanNote) : null}
          {row(t("Saisi par"), m.createdByName ? `${m.createdByName}${m.createdAt ? ` · ${fmtStamp(m.createdAt)}` : ""}` : fmtStamp(m.createdAt))}
          {!active && row(t("Annulé par"), `${m.voidedByName || "—"}${m.voidedAt ? ` · ${fmtStamp(m.voidedAt)}` : ""}`)}
          {!active && row(t("Motif d'annulation"), m.voidReason)}
        </section>
        {o && (
          <section className="domus-form-section">
            <h3 style={{ margin: "0 0 6px", fontSize: 14 }}>{originTitle}</h3>
            {row(t("Description"), o.description)}
            {row(t("Catégorie"), o.category ? t(CATEGORY_LABEL[o.category] || o.category) : null)}
            {row(t("Date"), o.date ? String(o.date).slice(0, 10) : null)}
            {row(t("Bien"), o.propertyName)}
            {row(t("Fournisseur / bénéficiaire"), o.vendor)}
            {row(t("Locataire"), o.tenantName ? `${o.tenantName}${o.unitName ? ` (${o.unitName})` : ""}` : null)}
            {row(t("Remarques"), o.notes)}
            {o.kind === "property_expense" && o.receiptUrl && (
              <ProofButton className="immo-btn" style={TAP} path={`/property-expenses/${o.id}/receipt-file`} title={t("Justificatif")}>{t("Voir le justificatif")}</ProofButton>
            )}
          </section>
        )}
        <p className="muted" style={{ fontSize: 11, margin: "4px 0 0" }}>{t("Réf.")} #{m.id}{m.sourceId != null ? ` · ${m.sourceType}:${m.sourceId}` : ""}</p>
      </div>
    </Modal>
  );
}

function Movements({ fund, currencySymbolOf }) {
  const { data, loading, error } = useApi(() => api.syndicFundMovements(fund.id, { limit: 50 }), [fund.id]);
  const [sel, setSel] = useState(null);
  if (loading) return <Loading />;
  if (error) return <ApiError error={error} />;
  const rows = data?.data || [];
  if (!rows.length) return <p className="muted">{t("Aucun mouvement.")}</p>;
  const open = (m) => setSel(m);
  return (
    <>
      <Scroll>
        <table className="tbl" style={{ width: "100%", minWidth: 460 }}>
          <thead><tr><th>{t("Date")}</th><th>{t("Nature")}</th><th>{t("Note")}</th><th className="r">{t("Montant")}</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} role="button" tabIndex={0} aria-label={`${t("Voir le détail")} : ${movementLabel(m)}`}
                onClick={() => open(m)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(m); } }}
                style={{ opacity: m.status === "true" ? 1 : 0.5, cursor: "pointer", height: 48 }}>
                <td>{String(m.movementDate).slice(0, 10)}</td>
                <td>{t(SOURCE_LABEL[m.sourceType] || m.sourceType)}{m.status === "true" ? "" : ` (${t("annulé")})`}</td>
                <td style={{ minWidth: 180, maxWidth: 280 }}>
                  <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{movementLabel(m)}</span>
                </td>
                <td className="r" style={{ fontWeight: 700, color: m.direction === "credit" ? "#15803d" : "#b91c1c" }}>
                  {m.direction === "credit" ? "+" : "−"} {moneyExact(m.amount, currencySymbolOf(m.currencyId))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      {sel && <MovementModal m={sel} symbol={currencySymbolOf(sel.currencyId)} onClose={() => setSel(null)} />}
    </>
  );
}

function TenantsTable({ fund }) {
  const { data, loading, error } = useApi(() => api.syndicFundTenants(fund.id), [fund.id]);
  if (loading) return <Loading />;
  if (error) return <ApiError error={error} />;
  if (!data?.length) return <p className="muted">{t("Aucun locataire avec syndic.")}</p>;
  return (
    <Scroll>
      <table className="tbl" style={{ width: "100%", minWidth: 480 }}>
        <thead><tr><th>{t("Lot")}</th><th>{t("Locataire")}</th><th className="r">{t("Syndic dû")}</th><th className="r">{t("Payé")}</th><th className="r">{t("Reste")}</th></tr></thead>
        <tbody>
          {data.map((r) => (
            <tr key={r.leaseId}>
              <td>{r.unitName || "—"}</td>
              <td>{r.tenantName}</td>
              <td className="r">{moneyExact(r.syndic.totalDue, r.currency?.symbol)}</td>
              <td className="r">{moneyExact(r.syndic.totalPaid, r.currency?.symbol)}</td>
              <td className="r" style={{ fontWeight: 700, color: Number(r.syndic.totalRemaining) > 0 ? "#dc2626" : undefined }}>{moneyExact(r.syndic.totalRemaining, r.currency?.symbol)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}

function DeclarationRows({ rows, onOpen }) {
  if (!rows.length) return <p className="muted">{t("Aucune déclaration.")}</p>;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {rows.map((d) => (
        <button key={d.id} type="button" className="btn" onClick={() => onOpen?.(d)}
          style={{ height: "auto", ...TAP, padding: "10px 12px", justifyContent: "space-between", textAlign: "left", gap: 10, cursor: onOpen ? "pointer" : "default" }}>
          <span style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{t(KIND_LABEL[d.kind] || d.kind)}{d.unitName ? ` · ${d.unitName}` : ""}{d.tenantName ? ` · ${d.tenantName}` : ""}</div>
            <div className="muted" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {String(d.declaredDate).slice(0, 10)} · {d.fundName}{d.description ? ` · ${d.description}` : ""}
            </div>
          </span>
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flex: "none" }}>
            <strong>{moneyExact(d.amount, d.currencySymbol || d.currencyCode)}</strong>
            <StatusPill status={d.status} />
          </span>
        </button>
      ))}
    </div>
  );
}

// Detail d'une declaration : justificatif + Approuver / Rejeter (motif obligatoire) pour un approbateur.
function DeclarationModal({ decl, canReview, onClose, onChanged }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const run = async (fn) => {
    if (busy) return;
    setBusy(true); setErr("");
    try { await fn(); onChanged?.(); onClose(); } catch (e) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  const rows = [
    [t("Fonds"), decl.fundName],
    [t("Type"), t(KIND_LABEL[decl.kind] || decl.kind)],
    [t("Montant"), moneyExact(decl.amount, decl.currencySymbol || decl.currencyCode)],
    [t("Date"), String(decl.declaredDate).slice(0, 10)],
    ...(decl.tenantName ? [[t("Locataire"), `${decl.tenantName}${decl.unitName ? ` (${decl.unitName})` : ""}`]] : []),
    [t("Moyen"), METHODS.find(([k]) => k === decl.paymentMethod)?.[1] || decl.paymentMethod || "—"],
    [t("Libellé"), decl.description || "—"],
    [t("Déclarée par"), decl.createdByName || "—"],
    ...(decl.reviewedAt ? [[t("Traitée par"), `${decl.reviewedByName || t("automatique")} · ${String(decl.reviewedAt).slice(0, 16)}`]] : []),
    ...(decl.reviewReason ? [[t("Motif"), decl.reviewReason]] : []),
  ];
  return (
    <Modal title={t(KIND_LABEL[decl.kind] || "Déclaration")} subtitle={<StatusPill status={decl.status} />} onClose={onClose}>
      <div className="domus-property-form">
        <section className="domus-form-section">
          {rows.map(([k, v]) => <div key={k} className="immo-pay-row"><span>{k}</span><strong style={{ textAlign: "right" }}>{v}</strong></div>)}
          {decl.hasProof
            ? <ProofButton className="immo-btn" style={TAP} path={api.syndicProofPath(decl.id)} title={t("Justificatif")}>{t("Voir le justificatif")}</ProofButton>
            : <p className="muted">{t("Aucun justificatif joint.")}</p>}
          {rejecting && (
            <label className="immo-field"><span>{t("Motif du rejet (obligatoire)")}</span>
              <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} style={{ fontSize: 16 }} /></label>
          )}
          {err && <div className="api-error" role="alert">{err}</div>}
        </section>
      </div>
      {canReview && decl.status === "pending" && (
        <div className="modal-foot" style={{ flexWrap: "wrap", gap: 8 }}>
          {rejecting ? (
            <>
              <button className="immo-btn" style={TAP} disabled={busy} onClick={() => { setRejecting(false); setReason(""); }}>{t("Retour")}</button>
              <button className="immo-btn primary" style={{ ...TAP, background: "#b91c1c", borderColor: "#b91c1c" }} disabled={busy || reason.trim().length < 3}
                onClick={() => run(() => api.syndicReject(decl.id, reason.trim()))}><X size={16} /> {t("Rejeter")}</button>
            </>
          ) : (
            <>
              <button className="immo-btn" style={TAP} disabled={busy} onClick={() => setRejecting(true)}><X size={16} /> {t("Rejeter")}</button>
              <button className="immo-btn primary" style={TAP} disabled={busy} onClick={() => run(() => api.syndicApprove(decl.id))}>
                <Check size={16} /> {busy ? "…" : t("Approuver")}
              </button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

// Declaration du gestionnaire : « Syndic reçu » (locataire), « Dépense », « Paiement personnel ».
function DeclareModal({ fund, kind, currencies, onClose, onDone }) {
  const tenants = useApi(() => (kind === "tenant_syndic" ? api.syndicFundTenants(fund.id) : Promise.resolve([])), [fund.id, kind]);
  const [leaseId, setLeaseId] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyId, setCurrencyId] = useState(String(fund.balances?.[0]?.currencyId || currencies?.[0]?.id || ""));
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState("cash");
  const [description, setDescription] = useState("");
  const [vendor, setVendor] = useState("");
  const [propertyId, setPropertyId] = useState(fund.properties?.length === 1 ? String(fund.properties[0].id) : "");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const tenant = (tenants.data || []).find((x) => String(x.leaseId) === String(leaseId));
  const symbolOf = (id) => (currencies || []).find((c) => String(c.id) === String(id))?.symbol || fund.balances?.find((b) => String(b.currencyId) === String(id))?.currencySymbol || "";
  const effCurrency = kind === "tenant_syndic" ? String(tenant?.currency?.id || "") : currencyId;
  const sym = kind === "tenant_syndic" ? tenant?.currency?.symbol : symbolOf(currencyId);
  const needsProperty = kind !== "tenant_syndic" && (fund.properties?.length || 0) > 1;
  const descr = description.trim() || (kind === "tenant_syndic" && tenant ? `${t("Syndic")} ${tenant.unitName || ""} ${tenant.tenantName}`.trim() : "");
  const canSend = amountOk(amount) && effCurrency && descr && (kind !== "tenant_syndic" || leaseId) && (!needsProperty || propertyId);

  const submit = async () => {
    if (busy || !canSend) return;
    setBusy(true); setErr("");
    try {
      await api.syndicDeclare(fund.id, {
        kind, amount: normAmount(amount), currencyId: Number(effCurrency), declaredDate: date, paymentMethod: method, description: descr,
        ...(kind === "tenant_syndic" ? { leaseId: Number(leaseId) } : {}),
        ...(kind !== "tenant_syndic" && propertyId ? { propertyId: Number(propertyId) } : {}),
        ...(kind !== "tenant_syndic" && vendor.trim() ? { vendorName: vendor.trim() } : {}),
        ...(kind === "staff_payment" ? { category: "guarding" } : {}),
      }, file);
      onDone(fund.requireApproval === 0 ? t("Enregistré.") : t("Envoyé : en attente de validation."));
    } catch (e) {
      setErr(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t(KIND_LABEL[kind])} subtitle={fund.name} onClose={onClose}>
      <div className="domus-property-form">
        <section className="domus-form-section">
          {kind === "tenant_syndic" && (
            <label className="immo-field"><span>{t("Locataire")}</span>
              <select style={{ ...TAP, fontSize: 16 }} value={leaseId} onChange={(e) => setLeaseId(e.target.value)}>
                <option value="">{t("Choisir…")}</option>
                {(tenants.data || []).map((x) => (
                  <option key={x.leaseId} value={x.leaseId}>
                    {[x.unitName, x.tenantName].filter(Boolean).join(" · ")} — {t("reste")} {moneyExact(x.syndic.totalRemaining, x.currency?.symbol)}
                  </option>
                ))}
              </select></label>
          )}
          {tenants.loading && kind === "tenant_syndic" && <Loading />}
          {needsProperty && (
            <label className="immo-field"><span>{t("Bâtiment")}</span>
              <select style={{ ...TAP, fontSize: 16 }} value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
                <option value="">{t("Choisir…")}</option>
                {fund.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></label>
          )}
          <label className="immo-field"><span>{t("Montant")}{sym ? ` (${sym})` : ""}</span>
            <input inputMode="decimal" style={{ ...TAP, fontSize: 16 }} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" aria-invalid={amount !== "" && !amountOk(amount)} /></label>
          {kind === "tenant_syndic" && tenant && Number(tenant.syndic.totalRemaining) > 0 && (
            <button type="button" className="immo-btn" style={TAP} onClick={() => setAmount(tenant.syndic.totalRemaining)}>
              {t("Tout le restant")} · {moneyExact(tenant.syndic.totalRemaining, sym)}
            </button>
          )}
          {kind !== "tenant_syndic" && (
            <label className="immo-field"><span>{t("Devise")}</span>
              <select style={{ ...TAP, fontSize: 16 }} value={currencyId} onChange={(e) => setCurrencyId(e.target.value)}>
                {(currencies || []).map((c) => <option key={c.id} value={c.id}>{c.symbol} {c.code || ""}</option>)}
              </select></label>
          )}
          <label className="immo-field"><span>{t("Date")}</span>
            <input type="date" style={{ ...TAP, fontSize: 16 }} value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="immo-field"><span>{t("Moyen de paiement")}</span>
            <select style={{ ...TAP, fontSize: 16 }} value={method} onChange={(e) => setMethod(e.target.value)}>
              {METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
            </select></label>
          <label className="immo-field"><span>{kind === "staff_payment" ? t("Personne payée / libellé") : t("Libellé")}</span>
            <input style={{ ...TAP, fontSize: 16 }} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)}
              placeholder={kind === "tenant_syndic" ? descr : ""} /></label>
          {kind !== "tenant_syndic" && (
            <label className="immo-field"><span>{t("Fournisseur (optionnel)")}</span>
              <input style={{ ...TAP, fontSize: 16 }} value={vendor} maxLength={255} onChange={(e) => setVendor(e.target.value)} /></label>
          )}
          <label className="immo-field"><span>{t("Photo du justificatif")}</span>
            <input id="syndic-proof" type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => setFile(e.target.files?.[0] || null)} />
            <label htmlFor="syndic-proof" className="btn" style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...TAP }}>
              {file ? file.name : t("Prendre une photo")}
            </label>
          </label>
          {file && <button type="button" className="btn" style={TAP} onClick={() => setFile(null)}><X size={14} /> {t("Retirer la photo")}</button>}
          {err && <div className="api-error" role="alert">{err}</div>}
        </section>
      </div>
      <div className="modal-foot">
        <button className="immo-btn" style={TAP} onClick={onClose} disabled={busy}>{t("Annuler")}</button>
        <button className="immo-btn primary" style={TAP} onClick={submit} disabled={busy || !canSend}>{busy ? "…" : <><Check size={16} /> {t("Envoyer")}</>}</button>
      </div>
    </Modal>
  );
}

function useCurrencySymbols(me) {
  const list = me?.currencies || [];
  // id absent -> devise par defaut de l'org (1re devise lue en base), jamais en dur.
  return (id) => (id == null ? list[0]?.symbol : list.find((c) => Number(c.id) === Number(id))?.symbol) || "";
}

// ------------------------------------------------------------------ admin

function FundSettings({ fund, onSaved }) {
  const subs = useApi(() => api.subAccounts().catch(() => []), []);
  const managers = useApi(() => api.syndicManagers().catch(() => []), []);
  const [treasury, setTreasury] = useState(String(fund.treasurySubAccountId || ""));
  const [manager, setManager] = useState(String(fund.managerUserId || "0"));
  const [needApproval, setNeedApproval] = useState(fund.requireApproval !== 0);
  const [allowNegative, setAllowNegative] = useState(fund.allowNegative === 1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const cashSubs = useMemo(() => (Array.isArray(subs.data) ? subs.data : []).filter((s) => /^caisse/i.test(String(s?.name || "").trim())), [subs.data]);

  const save = async () => {
    setBusy(true); setErr(""); setMsg("");
    try {
      await api.syndicFundSettings(fund.id, { managerUserId: Number(manager) || 0, requireApproval: needApproval });
      if (treasury && Number(treasury) !== Number(fund.treasurySubAccountId)) await api.updateFund(fund.id, { treasurySubAccountId: Number(treasury) });
      if (allowNegative !== (fund.allowNegative === 1)) await api.updateFund(fund.id, { allowNegative });
      setMsg(t("Réglages enregistrés."));
      onSaved?.();
    } catch (e) {
      setErr(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <label className="immo-field"><span>{t("Caisse du fonds")}</span>
        <select style={{ ...TAP, fontSize: 16 }} value={treasury} onChange={(e) => setTreasury(e.target.value)}>
          <option value="">{t("Caisse par défaut")}</option>
          {cashSubs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
      <label className="immo-field"><span>{t("Gestionnaire (une seule personne)")}</span>
        <select style={{ ...TAP, fontSize: 16 }} value={manager} onChange={(e) => setManager(e.target.value)}>
          <option value="0">{t("Aucun gestionnaire")}</option>
          {(managers.data || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
      <label style={{ display: "flex", alignItems: "center", gap: 10, ...TAP }}>
        <input type="checkbox" style={{ width: 22, height: 22 }} checked={needApproval} onChange={(e) => setNeedApproval(e.target.checked)} />
        <span>{t("Validation requise avant écriture des déclarations")}</span>
      </label>
      {!needApproval && <p className="muted" style={{ margin: 0 }}>{t("Sans validation, les déclarations du gestionnaire sont enregistrées immédiatement.")}</p>}
      <label style={{ display: "flex", alignItems: "center", gap: 10, ...TAP }}>
        <input type="checkbox" style={{ width: 22, height: 22 }} checked={allowNegative} onChange={(e) => setAllowNegative(e.target.checked)} />
        <span>{t("Découvert autorisé (le solde peut passer sous zéro)")}</span>
      </label>
      {err && <div className="api-error" role="alert">{err}</div>}
      {msg && <div role="status" style={{ color: "#16a34a" }}>{msg}</div>}
      <button type="button" className="immo-btn primary" style={TAP} disabled={busy} onClick={save}>{busy ? "…" : t("Enregistrer")}</button>
    </div>
  );
}

function FundDetailModal({ fund, me, currencySymbolOf, onClose, onChanged }) {
  const [tab, setTab] = useState("mouvements");
  const tabs = [["mouvements", "Mouvements"], ["locataires", "Locataires"], ...(me?.canManage ? [["reglages", "Réglages"]] : [])];
  return (
    <Modal title={fund.name} subtitle={(fund.properties || []).map((p) => p.name).join(", ")} onClose={onClose}>
      <div className="domus-property-form">
        <section className="domus-form-section">
          <div className="immo-pay-row"><span>{t("Solde")}</span><Balances balances={fund.balances} fallbackSymbol={currencySymbolOf(null)} /></div>
          <div className="immo-pay-row"><span>{t("Gestionnaire")}</span><strong>{fund.managerName || "—"}</strong></div>
          <div role="tablist" style={{ display: "flex", gap: 6, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
            {tabs.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} type="button" className={`immo-btn ${tab === k ? "primary" : ""}`} style={{ ...TAP, flex: "none" }} onClick={() => setTab(k)}>{t(l)}</button>
            ))}
          </div>
          {tab === "mouvements" && <Movements fund={fund} currencySymbolOf={currencySymbolOf} />}
          {tab === "locataires" && <TenantsTable fund={fund} />}
          {tab === "reglages" && <FundSettings fund={fund} onSaved={onChanged} />}
        </section>
      </div>
    </Modal>
  );
}

export function FondsSyndic({ me }) {
  const funds = useApi(() => api.syndicFunds(), []);
  const pending = useApi(() => (me?.canApprove ? api.syndicDeclarations({ status: "pending" }) : Promise.resolve([])), [me?.canApprove]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null);
  const [decl, setDecl] = useState(null);
  const currencySymbolOf = useCurrencySymbols(me);
  const reload = () => { funds.reload(); pending.reload(); };

  const list = (funds.data || []).filter((f) => {
    const s = q.trim().toLowerCase();
    return !s || f.name.toLowerCase().includes(s) || (f.properties || []).some((p) => String(p.name || "").toLowerCase().includes(s));
  });
  // Totaux par devise (centimes entiers, jamais de somme inter-devises).
  const totals = useMemo(() => {
    const m = new Map();
    (funds.data || []).forEach((f) => (f.balances || []).forEach((b) => {
      const cur = m.get(b.currencyId) || { c: 0, symbol: b.currencySymbol || b.currencyCode || "" };
      cur.c += cents(b.balance);
      m.set(b.currencyId, cur);
    }));
    return [...m.values()];
  }, [funds.data]);
  const pendingRows = pending.data || [];

  if (funds.loading && !funds.data) return <Loading />;
  if (funds.error) return <ApiError error={funds.error} />;

  return (
    <div>
      <div style={{ marginBottom: 12 }}><h2 className="title" style={{ margin: 0 }}>{t("Fonds syndic")}</h2></div>
      <MetricsGrid>
        <Metric icon={<Coins size={18} />} label={t("Fonds")} value={String((funds.data || []).length)} />
        <Metric icon={<Coins size={18} />} tone="green" label={t("Solde total")}
          value={totals.length ? totals.map((x, i) => <div key={i}>{moneyExact(fromCents(x.c), x.symbol)}</div>) : "—"} />
        {me?.canApprove && <Metric icon={<Check size={18} />} tone="amber" label={t("À valider")} value={String(pendingRows.length)} />}
      </MetricsGrid>
      <ImmoToolbar>
        <div style={{ position: "relative", flex: "1 1 220px" }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--ink-500)" }} />
          <input className="immo-input" style={{ paddingLeft: 36, width: "100%", ...TAP }} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Rechercher un fonds, un bâtiment…")} aria-label={t("Rechercher")} />
        </div>
        <button type="button" className="immo-btn" style={TAP} onClick={reload}><RefreshCw size={15} /> {t("Actualiser")}</button>
      </ImmoToolbar>

      {me?.canApprove && (
        <div className="card" style={{ padding: 14, marginBottom: 14 }}>
          <div className="panel-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {t("À valider")}
            {pendingRows.length > 0 && <span className="immo-pill warning" aria-label={tf("{n} à valider", { n: pendingRows.length })}>{pendingRows.length}</span>}
          </div>
          {pending.loading && !pending.data ? <Loading /> : <DeclarationRows rows={pendingRows} onOpen={setDecl} />}
        </div>
      )}

      <div style={{ display: "grid", gap: 10 }}>
        {list.length === 0 && <p className="muted">{t("Aucun fonds syndic.")}</p>}
        {list.map((f) => (
          <button key={f.id} type="button" className="card" onClick={() => setOpen(f)}
            style={{ padding: 14, textAlign: "left", cursor: "pointer", ...TAP, display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
              <strong>{f.name}</strong>
              {f.pendingCount > 0 && <span className="immo-pill warning">{f.pendingCount} {t("à valider")}</span>}
            </div>
            <span className="muted" style={{ fontSize: 12 }}>{(f.properties || []).map((p) => p.name).join(", ") || "—"}</span>
            <Balances balances={f.balances} fallbackSymbol={currencySymbolOf(null)} />
            <span className="muted" style={{ fontSize: 12 }}>{t("Gestionnaire")} : {f.managerName || t("aucun")}{f.requireApproval === 0 ? ` · ${t("sans validation")}` : ""}</span>
          </button>
        ))}
      </div>

      {open && <FundDetailModal fund={funds.data?.find((f) => f.id === open.id) || open} me={me} currencySymbolOf={currencySymbolOf} onClose={() => setOpen(null)} onChanged={reload} />}
      {decl && <DeclarationModal decl={decl} canReview={!!me?.canApprove} onClose={() => setDecl(null)} onChanged={reload} />}
    </div>
  );
}

// ------------------------------------------------------------------ gestionnaire

// Espace gestionnaire : seulement l'onglet « Syndic ». Aucune donnee de loyer, aucun autre ecran Domus.
export function SyndicManagerSpace({ me }) {
  const authUser = useAuthUser();
  const funds = useApi(() => api.syndicFunds(), []);
  const decls = useApi(() => api.syndicDeclarations(), []);
  const [fundId, setFundId] = useState(null);
  const [declare, setDeclare] = useState(null); // { kind }
  const [decl, setDecl] = useState(null);
  const [flash, setFlash] = useState("");
  const currencySymbolOf = useCurrencySymbols(me);

  const list = funds.data || [];
  const fund = list.find((f) => f.id === fundId) || list[0] || null;
  const reload = () => { funds.reload(); decls.reload(); };
  const mine = (decls.data || []).filter((d) => !fund || d.fundId === fund.id);

  return (
    <div data-mobile="true" style={{ minHeight: "100vh", background: "var(--ink-50, #f8fafc)" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "#fff", borderBottom: "1px solid #e4e4e7", position: "sticky", top: 0, zIndex: 5 }}>
        <Coins size={20} />
        <strong style={{ flex: 1 }}>{t("Syndic")}</strong>
        <span className="muted" style={{ fontSize: 12, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{authUser.displayName}</span>
        <button type="button" className="immo-btn" style={{ ...TAP, minWidth: 44 }} onClick={clearToken} aria-label={t("Se deconnecter")} title={t("Se deconnecter")}><LogOut size={16} /></button>
      </header>
      <main style={{ maxWidth: 720, margin: "0 auto", padding: 14, display: "grid", gap: 14 }}>
        {funds.loading && !funds.data && <Loading />}
        {funds.error && <ApiError error={funds.error} />}
        {!funds.loading && !funds.error && list.length === 0 && (
          <div className="card" style={{ padding: 16 }}><p className="muted" style={{ margin: 0 }}>{t("Aucun bâtiment ne vous est confié pour le moment.")}</p></div>
        )}
        {list.length > 1 && (
          <div style={{ display: "flex", gap: 8, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
            {list.map((f) => (
              <button key={f.id} type="button" className={`immo-btn ${fund?.id === f.id ? "primary" : ""}`} style={{ ...TAP, flex: "none" }} onClick={() => setFundId(f.id)}>{f.name}</button>
            ))}
          </div>
        )}
        {fund && (
          <>
            <div className="card" style={{ padding: 16, display: "grid", gap: 6 }}>
              <div className="eyebrow">{(fund.properties || []).map((p) => p.name).join(", ")}</div>
              <h2 className="title" style={{ margin: 0 }}>{fund.name}</h2>
              <div className="muted" style={{ fontSize: 12 }}>{t("Solde du fonds")}</div>
              <div style={{ fontSize: 22 }}><Balances balances={fund.balances} fallbackSymbol={currencySymbolOf(null)} /></div>
              {fund.requireApproval !== 0 && <div className="muted" style={{ fontSize: 12 }}>{t("Vos déclarations sont validées par l'administration avant d'être comptabilisées.")}</div>}
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              {["tenant_syndic", "expense", "staff_payment"].map((k) => (
                <button key={k} type="button" className="immo-btn primary" style={{ ...TAP, minHeight: 52, justifyContent: "flex-start", fontSize: 16 }} onClick={() => setDeclare({ kind: k })}>
                  <Plus size={18} /> {t(KIND_LABEL[k])}
                </button>
              ))}
            </div>
            {flash && <div role="status" className="card" style={{ padding: 12, color: "#15803d" }}>{flash}</div>}
            <div className="card" style={{ padding: 14 }}>
              <div className="panel-title">{t("Mes déclarations")}</div>
              {decls.loading && !decls.data ? <Loading /> : <DeclarationRows rows={mine} onOpen={setDecl} />}
            </div>
            <div className="card" style={{ padding: 14 }}>
              <div className="panel-title">{t("Derniers mouvements")}</div>
              <Movements fund={fund} currencySymbolOf={currencySymbolOf} />
            </div>
          </>
        )}
      </main>
      {declare && fund && (
        <DeclareModal fund={fund} kind={declare.kind} currencies={me?.currencies} onClose={() => setDeclare(null)}
          onDone={(m) => { setDeclare(null); setFlash(m); reload(); }} />
      )}
      {decl && <DeclarationModal decl={decl} canReview={false} onClose={() => setDecl(null)} />}
    </div>
  );
}
