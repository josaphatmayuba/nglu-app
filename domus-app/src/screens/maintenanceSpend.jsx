// « Dépenses par poste » : arbre repliable Bien > Poste > lignes, par devise.
// Contrat : GET /property-management/maintenance/spend-by-category (versements actifs, montants a 2 decimales exactes).
import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, CircleDollarSign, Search, ArrowLeft, RotateCcw } from "lucide-react";
import { api } from "../api.js";
import { t, tf } from "../i18n.js";
import { moneyExact, useApi } from "../data.js";
import { fmtDateShort } from "../rentBookUtils.js";
import { ApiError, Loading } from "./dashboard.jsx";
import { Metric, ImmoToolbar } from "./ui.jsx";
import { DomusPropertySelect } from "./biens.jsx";
import { filterSpendTree } from "../maintenanceWorkCategories.js";

const TYPE_LABEL = () => ({ materiel: t("Matériel"), labour: t("Main d'oeuvre"), service: t("Service"), transport: t("Transport") });
const rowBtn = {
  display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, padding: "8px 12px",
  background: "#fff", border: "1px solid #e4e4e7", borderRadius: 9, cursor: "pointer", textAlign: "left", font: "inherit",
};

function Row({ open, onToggle, label, total, sym, level }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} style={{ ...rowBtn, marginLeft: level * 14, width: `calc(100% - ${level * 14}px)`, fontWeight: level === 2 ? 500 : 600 }}>
      {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{label}</span>
      <b style={{ whiteSpace: "nowrap" }}>{moneyExact(total, sym)}</b>
    </button>
  );
}

// fundId : filtre de depart (ex. compte maintenance d un proprietaire) ; onBack : bouton retour optionnel.
export function MaintenanceSpend({ fundId = "", onBack }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [fund, setFund] = useState(fundId ? String(fundId) : "");
  const [query, setQuery] = useState("");
  const [openKeys, setOpenKeys] = useState({});
  const spendApi = useApi(() => api.maintenanceSpendByCategory({ from, to, propertyId, fundId: fund }), [from, to, propertyId, fund]);
  const propertiesApi = useApi(() => api.properties(), []);
  const properties = useMemo(() => (Array.isArray(propertiesApi.data) ? propertiesApi.data : propertiesApi.data?.data || []), [propertiesApi.data]);
  const data = spendApi.data;
  const tree = useMemo(() => filterSpendTree(data?.currencies, query), [data, query]);
  const toggle = (k) => setOpenKeys((o) => ({ ...o, [k]: !o[k] }));
  const types = TYPE_LABEL();
  const reset = () => { setFrom(""); setTo(""); setPropertyId(""); setFund(fundId ? String(fundId) : ""); setQuery(""); };
  const setAll = (open) => {
    const keys = {};
    tree.forEach((c) => c.properties.forEach((p) => {
      keys[`${c.currencyId}|${p.propertyId}`] = open;
      p.categories.forEach((k) => { keys[`${c.currencyId}|${p.propertyId}|${k.key}`] = open; });
    }));
    setOpenKeys(keys);
  };

  return (
    <>
      <div className="immo-header">
        <div>
          <h1>{t("Dépenses par poste")}</h1>
          <p>{t("Maintenances payées, par bien et par poste de travaux")}</p>
        </div>
        {onBack && <button type="button" className="immo-btn" style={{ minHeight: 44 }} onClick={onBack}><ArrowLeft size={16} /> {t("Retour")}</button>}
      </div>

      {spendApi.loading && !data ? <Loading /> : spendApi.error && !data ? <ApiError error={spendApi.error} onRetry={spendApi.reload} /> : (
        <>
          <div className="immo-metrics-grid">
            {tree.length === 0 && <Metric icon={<CircleDollarSign size={20} />} tone="brand" label={t("Total dépensé")} value="0,00" />}
            {tree.map((c) => {
              const sym = c.currencySymbol || c.currencyCode || "";
              const nc = c.properties.flatMap((p) => p.categories).filter((k) => k.key === "unclassified").reduce((s, k) => s + k.lines.length, 0);
              return (
                <Metric key={String(c.currencyId)} icon={<CircleDollarSign size={20} />} tone="brand"
                  label={`${t("Total dépensé")} (${c.currencyCode || sym})`} value={moneyExact(c.total, sym)}
                  helper={nc ? tf(t("{n} ligne(s) non classée(s)"), { n: nc }) : undefined} />
              );
            })}
          </div>

          <ImmoToolbar>
            <label className="immo-search">
              <Search size={16} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Description, ticket, bien, poste...")} />
            </label>
            <label className="domus-property-field" style={{ minWidth: 140 }}><span>{t("Du")}</span>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ minHeight: 44 }} /></label>
            <label className="domus-property-field" style={{ minWidth: 140 }}><span>{t("Au")}</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ minHeight: 44 }} /></label>
            <DomusPropertySelect label={t("Bien")} value={propertyId} onChange={setPropertyId}
              options={[["", t("Tous les biens")], ...properties.map((p) => [String(p.id), p.name])]} />
            <DomusPropertySelect label={t("Compte")} value={fund} onChange={setFund}
              options={[["", t("Tous les comptes")], ...(data?.funds || []).map((f) => [String(f.id), f.name])]} />
            <button type="button" className="immo-btn" style={{ minHeight: 44 }} onClick={() => setAll(true)}>{t("Tout déplier")}</button>
            <button type="button" className="immo-btn" style={{ minHeight: 44 }} onClick={() => setAll(false)}>{t("Tout replier")}</button>
            <button type="button" className="immo-btn" style={{ minHeight: 44 }} onClick={reset}><RotateCcw size={16} /> {t("Réinitialiser")}</button>
          </ImmoToolbar>

          {tree.length === 0 ? (
            <div className="immo-empty">
              <CircleDollarSign size={26} />
              <h3>{t("Aucune dépense")}</h3>
              <p>{t("Aucun versement de maintenance pour ces filtres.")}</p>
            </div>
          ) : tree.map((c) => {
            const sym = c.currencySymbol || c.currencyCode || "";
            return (
              <section key={String(c.currencyId)} style={{ marginBottom: 18 }}>
                <h3 style={{ margin: "8px 0" }}>{c.currencyCode || sym} — {moneyExact(c.total, sym)}</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {c.properties.map((p) => {
                    const pk = `${c.currencyId}|${p.propertyId}`;
                    return (
                      <div key={pk} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <Row level={0} open={!!openKeys[pk]} onToggle={() => toggle(pk)} label={p.propertyName} total={p.total} sym={sym} />
                        {openKeys[pk] && p.categories.map((k) => {
                          const kk = `${pk}|${k.key}`;
                          return (
                            <div key={kk} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              <Row level={1} open={!!openKeys[kk]} onToggle={() => toggle(kk)} label={`${k.label} (${k.lines.length})`} total={k.total} sym={sym} />
                              {openKeys[kk] && k.lines.map((l) => (
                                <div key={l.paymentId} style={{ marginLeft: 28, padding: "8px 12px", border: "1px solid #f0f0f2", borderRadius: 9, background: "#fafafa" }}>
                                  <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
                                    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{l.description}</span>
                                    <b style={{ whiteSpace: "nowrap" }}>{moneyExact(l.amount, sym)}</b>
                                  </div>
                                  <div style={{ color: "#71717a", fontSize: 12, marginTop: 2, overflowWrap: "anywhere" }}>
                                    {[fmtDateShort(l.date), l.ticketTitle, types[l.type] || l.type, l.sourceLabel].filter(Boolean).join(" · ")}
                                  </div>
                                </div>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
