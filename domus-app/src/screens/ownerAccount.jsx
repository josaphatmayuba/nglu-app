// « Compte propriétaire » — soldes par devise, remises au propriétaire, réglages (mandat, soldes d'ouverture).
// Contrats : backend2/src/owner-remittance (remittance-balance, remittances, remittance-settings, opening-balances).
// Montants : chaînes à 2 décimales venues de l'API, jamais arrondis ; devise toujours affichée.
import { useEffect, useMemo, useState } from "react";
import { Wallet, HandCoins, Ban, Settings2, Plus } from "lucide-react";
import { api } from "../api.js";
import { t, tf } from "../i18n.js";
import { useApi } from "../data.js";
import { ApiError, Loading } from "./dashboard.jsx";
import { Metric, MetricsGrid, ImmoToolbar } from "./ui.jsx";
import { Modal, FormSection, DomusPropertyField, ModalActions } from "./biens.jsx";
import { useConfirm, usePrompt, useToast } from "../components/Dialog.jsx";
import { fmtDateShort } from "../rentBookUtils.js";
import { MaintenanceSpend } from "./maintenanceSpend.jsx";

const METHODS = [["cash", "Espèces"], ["bank", "Banque"], ["mobile_money", "Mobile money"]];
const AMOUNT_RE = /^\d{1,13}([.,]\d{1,2})?$/;
const SIGNED_AMOUNT_RE = /^-?\d{1,13}([.,]\d{1,2})?$/;

// "12,5" -> 1250 (centimes entiers, sans flottant). null si invalide.
function toCents(v, signed = false) {
  const s = String(v ?? "").trim();
  if (!(signed ? SIGNED_AMOUNT_RE : AMOUNT_RE).test(s)) return null;
  const neg = s.startsWith("-");
  const [i, d = ""] = s.replace("-", "").replace(",", ".").split(".");
  const c = Number(i) * 100 + Number((d + "00").slice(0, 2));
  return neg ? -c : c;
}
const centsToStr = (c) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;
const normAmount = (v) => String(v).trim().replace(",", ".");

// Affichage : toujours 2 décimales exactes + symbole de la devise de l'API.
function fmtMoney(amount, symbol) {
  const c = toCents(String(amount ?? "0"), true);
  const n = c == null ? Number(amount || 0) : c / 100;
  const txt = n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${symbol || ""} ${txt}`.trim();
}
const cur = (row) => row?.currencySymbol || row?.currencyCode || "";
const today = () => new Date().toISOString().slice(0, 10);

export function OwnerAccountModal({ owner, properties = [], onClose, onChanged }) {
  const confirm = useConfirm();
  const prompt = usePrompt();
  const toast = useToast();
  const { data, loading, error, reload } = useApi(
    () => Promise.all([api.ownerRemittanceBalance(owner.id), api.ownerRemittances(owner.id)])
      .then(([balance, remittances]) => ({ balance, remittances })),
    [owner.id],
  );
  const [sub, setSub] = useState(null); // "remit" | "settings" | "deposit"

  const balances = Array.isArray(data?.balance?.balances) ? data.balance.balances : [];
  const maintAccount = Array.isArray(data?.balance?.maintenanceAccount) ? data.balance.maintenanceAccount : [];
  const remittances = Array.isArray(data?.remittances) ? data.remittances : [];
  const propName = useMemo(() => new Map(properties.map((p) => [Number(p.id), p.name || p.title || `#${p.id}`])), [properties]);

  async function afterChange() {
    await reload();
    onChanged?.();
  }

  async function voidRemittance(r) {
    if (!(await confirm({
      title: t("Annuler la remise"),
      message: tf(t("Annuler la remise de {amount} ? L'écriture comptable sera contre-passée."), { amount: fmtMoney(r.amount, cur(r)) }),
      confirmLabel: t("Continuer"),
      danger: true,
    }))) return;
    const reason = await prompt({ title: t("Motif d'annulation"), label: t("Motif (obligatoire)"), defaultValue: "" });
    if (reason == null) return;
    if (!String(reason).trim()) { toast.error(t("Un motif d'annulation est obligatoire.")); return; }
    try {
      await api.voidOwnerRemittance(owner.id, r.id, String(reason).trim());
      toast.success(t("Remise annulée."));
      await afterChange();
    } catch (e) {
      toast.error(e.message || String(e));
    }
  }

  return (
    <>
      <Modal
        title={tf(t("Compte propriétaire — {name}"), { name: owner._name })}
        subtitle={t("Loyers encaissés, compte maintenance et remises")}
        icon={<Wallet size={20} />}
        className="domus-property-modal"
        onClose={onClose}
      >
        <div className="domus-property-form">
          {loading && !data ? <Loading /> : error && !data ? <ApiError error={error} /> : (
            <>
              {data?.balance?.isSelfOwned && (
                <div className="immo-mini-badge success" style={{ alignSelf: "flex-start" }}>{t("Biens du gestionnaire (pas de remise)")}</div>
              )}
              {balances.length === 0 ? (
                <div className="immo-empty">
                  <Wallet size={26} />
                  <h3>{t("Aucun mouvement")}</h3>
                  <p>{t("Aucun loyer encaissé ni solde d'ouverture pour ce propriétaire.")}</p>
                </div>
              ) : balances.map((b) => (
                <div key={b.currencyId}>
                  <h4 style={{ margin: "4px 0 8px" }}>{b.currencyCode || cur(b)}</h4>
                  <MetricsGrid>
                    <Metric tone="brand" icon={<Wallet size={20} />} label={t("Solde d'ouverture")} value={fmtMoney(b.openingBalance, cur(b))} />
                    <Metric tone="green" icon={<Wallet size={20} />} label={t("Loyers encaissés")} value={fmtMoney(b.rentCollected, cur(b))} />
                    <Metric tone="brand" icon={<HandCoins size={20} />} label={t("Déjà remis")} value={fmtMoney(b.remitted, cur(b))} />
                    <Metric tone="green" icon={<HandCoins size={20} />} label={t("Reste à remettre")} value={fmtMoney(b.remaining, cur(b))}
                      valueColor={toCents(b.remaining, true) < 0 ? "#be123c" : undefined} />
                  </MetricsGrid>
                </div>
              ))}

              <FormSection icon={<Wallet size={14} />} title={t("Compte maintenance")}>
                <p style={{ color: "#71717a", margin: "0 0 8px", fontSize: 13 }}>
                  {t("Apports du propriétaire − maintenances payées depuis ce compte. Le solde peut être négatif tant que l'apport n'est pas saisi.")}
                </p>
                {maintAccount.length === 0 ? (
                  <p style={{ color: "#71717a" }}>{t("Aucun apport enregistré.")}</p>
                ) : maintAccount.map((m) => (
                  <div key={m.currencyId}>
                    <h4 style={{ margin: "4px 0 8px" }}>{m.currencyCode || cur(m)}</h4>
                    <MetricsGrid>
                      <Metric tone="green" icon={<Wallet size={20} />} label={t("Apports")} value={fmtMoney(m.deposits, cur(m))} />
                      <Metric tone="amber" icon={<Wallet size={20} />} label={t("Maintenances payées")} value={fmtMoney(m.paid, cur(m))} />
                      <Metric tone="brand" icon={<Wallet size={20} />} label={t("Solde du compte maintenance")} value={fmtMoney(m.balance, cur(m))}
                        valueColor={toCents(m.balance, true) < 0 ? "#be123c" : undefined} />
                    </MetricsGrid>
                  </div>
                ))}
              </FormSection>

              <ImmoToolbar>
                <button type="button" className="immo-btn primary" style={{ minHeight: 44 }} onClick={() => setSub("remit")}>
                  <HandCoins size={16} /> {t("Remettre au propriétaire")}
                </button>
                <button type="button" className="immo-btn" style={{ minHeight: 44 }} onClick={() => setSub("deposit")}>
                  <Plus size={16} /> {t("Apport maintenance")}
                </button>
                <button type="button" className="immo-btn" style={{ minHeight: 44 }} onClick={() => setSub("spend")}>
                  <Wallet size={16} /> {t("Dépenses par poste")}
                </button>
                <button type="button" className="immo-btn" style={{ minHeight: 44 }} onClick={() => setSub("settings")}>
                  <Settings2 size={16} /> {t("Réglages")}
                </button>
              </ImmoToolbar>

              <FormSection icon={<HandCoins size={14} />} title={t("Remises")}>
                {remittances.length === 0 ? (
                  <p style={{ color: "#71717a" }}>{t("Aucune remise enregistrée.")}</p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {remittances.map((r) => {
                      const voided = r.status === false || r.status === 0 || r.status === "false";
                      return (
                        <div key={r.id} style={{ border: "1px solid #e4e4e7", borderRadius: 10, padding: 10, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", opacity: voided ? 0.55 : 1 }}>
                          <div style={{ minWidth: 0 }}>
                            <strong style={voided ? { textDecoration: "line-through" } : undefined}>{fmtMoney(r.amount, cur(r))}</strong>
                            {voided && <span className="immo-mini-badge" style={{ marginLeft: 8 }}>{t("Annulée")}</span>}
                            <div style={{ fontSize: 13, color: "#52525b" }}>
                              {fmtDateShort(r.remittanceDate)} · {t((METHODS.find(([k]) => k === r.paymentMethod) || [0, r.paymentMethod])[1])}
                              {toCents(r.keptAmount) > 0 && ` · ${t("Gardé")} ${fmtMoney(r.keptAmount, cur(r))}`}
                            </div>
                            {r.note && <div style={{ fontSize: 13, color: "#71717a" }}>{r.note}</div>}
                            {(r.properties || []).length > 0 && (
                              <div style={{ fontSize: 12, color: "#71717a" }}>
                                {r.properties.map((p) => `${propName.get(Number(p.propertyId)) || `#${p.propertyId}`}: ${fmtMoney(p.amount, cur(r))}`).join(" · ")}
                              </div>
                            )}
                          </div>
                          {!voided && (
                            <button type="button" className="btn btn-sm" style={{ minHeight: 44, color: "#be123c" }} onClick={() => voidRemittance(r)}>
                              <Ban size={14} /> {t("Annuler")}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </FormSection>
            </>
          )}
        </div>
        <div className="modal-actions"><button className="btn" style={{ minHeight: 44 }} onClick={onClose}>{t("Fermer")}</button></div>
      </Modal>

      {sub === "remit" && (
        <RemitModal owner={owner} balances={balances} properties={properties} onClose={() => setSub(null)}
          onDone={async () => { setSub(null); await afterChange(); }} />
      )}
      {sub === "spend" && (
        <Modal title={t("Dépenses par poste")} icon={<Wallet size={20} />} onClose={() => setSub(null)}>
          <div style={{ padding: "0 16px 16px" }}>
            <MaintenanceSpend fundId={data?.balance?.maintenanceFundId || ""} />
          </div>
          <div className="modal-actions"><button className="btn" style={{ minHeight: 44 }} onClick={() => setSub(null)}>{t("Fermer")}</button></div>
        </Modal>
      )}
      {sub === "deposit" && (
        <DepositModal owner={owner} onClose={() => setSub(null)}
          onDone={async () => { setSub(null); await afterChange(); }} />
      )}
      {sub === "settings" && (
        <SettingsModal owner={owner} balance={data?.balance} onClose={() => setSub(null)}
          onDone={async () => { setSub(null); await afterChange(); }} />
      )}
    </>
  );
}

function RemitModal({ owner, balances, properties, onClose, onDone }) {
  const toast = useToast();
  const [currencyId, setCurrencyId] = useState(balances[0]?.currencyId ?? "");
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [kept, setKept] = useState("");
  const [method, setMethod] = useState("cash");
  const [note, setNote] = useState("");
  const [split, setSplit] = useState(false);
  const [shares, setShares] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const bal = balances.find((b) => String(b.currencyId) === String(currencyId));
  const remainingC = bal ? toCents(bal.remaining, true) : 0;
  const amountC = toCents(amount);
  const keptC = kept.trim() === "" ? 0 : toCents(kept);
  const sharesC = properties.map((p) => [p.id, toCents(shares[p.id] ?? "")]).filter(([, c]) => c);
  const sharesSum = sharesC.reduce((s, [, c]) => s + c, 0);

  let problem = "";
  if (!bal) problem = t("Aucune devise disponible.");
  else if (amount.trim() && amountC == null) problem = t("Montant invalide (2 décimales maximum).");
  else if (amountC != null && amountC > remainingC)
    problem = tf(t("Montant supérieur au reste à remettre ({rest})."), { rest: fmtMoney(bal.remaining, cur(bal)) });
  else if (keptC == null) problem = t("Part gardée invalide.");
  else if (split && amountC && sharesSum !== amountC)
    problem = tf(t("La répartition ({sum}) doit égaler le montant."), { sum: fmtMoney(centsToStr(sharesSum), cur(bal)) });
  const valid = !!bal && !!amountC && amountC > 0 && !problem && !!date;

  async function save() {
    setBusy(true); setErr("");
    try {
      const body = {
        date,
        currency_id: Number(currencyId),
        amount: Number(centsToStr(amountC)),
        payment_method: method,
      };
      if (keptC) body.kept_amount = Number(centsToStr(keptC));
      if (note.trim()) body.note = note.trim();
      if (split) body.properties = sharesC.map(([propertyId, c]) => ({ propertyId: Number(propertyId), amount: Number(centsToStr(c)) }));
      await api.createOwnerRemittance(owner.id, body);
      toast.success(t("Remise enregistrée."));
      await onDone();
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("Remettre au propriétaire")} subtitle={owner._name} icon={<HandCoins size={20} />} className="domus-property-modal" onClose={onClose}>
      <div className="domus-property-form">
        <FormSection icon={<HandCoins size={14} />} title={t("Remise")}>
          <div className="domus-property-form-grid">
            <DomusPropertyField label={t("Date")} type="date" value={date} onChange={setDate} required />
            <label className="domus-property-field">
              <span>{t("Devise")}<b> *</b></span>
              <select value={currencyId} onChange={(e) => setCurrencyId(e.target.value)} style={{ minHeight: 44 }}>
                {balances.map((b) => <option key={b.currencyId} value={b.currencyId}>{b.currencyCode} ({cur(b)})</option>)}
              </select>
            </label>
          </div>
          {bal && <p style={{ color: "#52525b", margin: "4px 0" }}>{t("Reste à remettre")} : <strong>{fmtMoney(bal.remaining, cur(bal))}</strong></p>}
          <div className="domus-property-form-grid">
            <DomusPropertyField label={`${t("Montant remis")}${bal ? ` (${cur(bal)})` : ""}`} value={amount} onChange={setAmount} required placeholder="0.00" />
            <DomusPropertyField label={`${t("Part gardée (maintenances)")}${bal ? ` (${cur(bal)})` : ""}`} value={kept} onChange={setKept} placeholder="0.00" helper={t("Information : ne change pas le reste à remettre")} />
          </div>
          <label className="domus-property-field">
            <span>{t("Moyen de paiement")}<b> *</b></span>
            <select value={method} onChange={(e) => setMethod(e.target.value)} style={{ minHeight: 44 }}>
              {METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
            </select>
          </label>
          <DomusPropertyField label={t("Note")} value={note} onChange={setNote} placeholder={t("Optionnel")} textarea />
        </FormSection>

        {properties.length > 0 && (
          <FormSection icon={<Plus size={14} />} title={t("Répartition par maison (optionnel)")}>
            <label className="mnotes-check">
              <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
              {t("Répartir le montant par maison")}
            </label>
            {split && properties.map((p) => (
              <DomusPropertyField key={p.id} label={`${p.name || p.title || `#${p.id}`}${bal ? ` (${cur(bal)})` : ""}`}
                value={shares[p.id] ?? ""} onChange={(v) => setShares((s) => ({ ...s, [p.id]: v }))} placeholder="0.00" />
            ))}
          </FormSection>
        )}
        {problem && <div className="api-error">{problem}</div>}
      </div>
      {err && <div className="api-error" style={{ margin: "0 24px" }}>{err}</div>}
      <ModalActions busy={busy} disabled={!valid} onClose={onClose} onSave={save} />
    </Modal>
  );
}

// Apport du propriétaire au compte maintenance (crédit du compte, jamais un revenu).
function DepositModal({ owner, onClose, onDone }) {
  const toast = useToast();
  const { data: currencies } = useApi(() => api.currencies().catch(() => []), []);
  const list = Array.isArray(currencies) ? currencies : [];
  const [currencyId, setCurrencyId] = useState("");
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const curId = currencyId || (list[0]?.id ?? "");
  const curRow = list.find((c) => String(c.id) === String(curId));
  const amountC = toCents(amount);
  const problem = amount.trim() && amountC == null ? t("Montant invalide (2 décimales maximum).") : "";
  const valid = !!curId && !!amountC && amountC > 0 && !problem && !!date;

  async function save() {
    setBusy(true); setErr("");
    try {
      await api.ownerMaintenanceDeposit(owner.id, {
        date, currency_id: Number(curId), amount: Number(centsToStr(amountC)), payment_method: method,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(t("Apport enregistré."));
      await onDone();
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("Apport maintenance")} subtitle={owner._name} icon={<Wallet size={20} />} className="domus-property-modal" onClose={onClose}>
      <div className="domus-property-form">
        <FormSection icon={<Wallet size={14} />} title={t("Apport du propriétaire")}>
          <div className="domus-property-form-grid">
            <DomusPropertyField label={t("Date")} type="date" value={date} onChange={setDate} required />
            <label className="domus-property-field">
              <span>{t("Devise")}<b> *</b></span>
              <select value={curId} onChange={(e) => setCurrencyId(e.target.value)} style={{ minHeight: 44 }}>
                {list.map((c) => <option key={c.id} value={c.id}>{c.currencyCode} ({c.currencySymbol || c.currencyCode})</option>)}
              </select>
            </label>
          </div>
          <DomusPropertyField label={`${t("Montant")}${curRow ? ` (${curRow.currencySymbol || curRow.currencyCode})` : ""}`} value={amount} onChange={setAmount} required placeholder="0.00" />
          <label className="domus-property-field">
            <span>{t("Moyen de paiement")}<b> *</b></span>
            <select value={method} onChange={(e) => setMethod(e.target.value)} style={{ minHeight: 44 }}>
              {METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
            </select>
          </label>
          <DomusPropertyField label={t("Note")} value={note} onChange={setNote} placeholder={t("Optionnel")} textarea />
        </FormSection>
        {problem && <div className="api-error">{problem}</div>}
      </div>
      {err && <div className="api-error" style={{ margin: "0 24px" }}>{err}</div>}
      <ModalActions busy={busy} disabled={!valid} onClose={onClose} onSave={save} />
    </Modal>
  );
}

function SettingsModal({ owner, balance, onClose, onDone }) {
  const toast = useToast();
  const { data: currencies } = useApi(() => api.currencies().catch(() => []), []);
  const [selfOwned, setSelfOwned] = useState(!!balance?.isSelfOwned);
  const [start, setStart] = useState(String(balance?.startDate || "").slice(0, 10));
  const [rows, setRows] = useState(null); // { [currencyId]: amount }
  const [asOf, setAsOf] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    api.ownerOpeningBalances(owner.id)
      .then((res) => {
        if (!alive) return;
        const list = Array.isArray(res) ? res : (res?.balances || []);
        const m = {};
        list.forEach((b) => { m[b.currencyId ?? b.currency_id] = String(b.amount ?? b.openingBalance ?? ""); });
        const d = list.find((b) => b.asOfDate || b.as_of_date);
        if (d) setAsOf(String(d.asOfDate || d.as_of_date).slice(0, 10));
        setRows(m);
      })
      .catch((e) => { if (alive) { setRows({}); setErr(e.message || String(e)); } });
    return () => { alive = false; };
  }, [owner.id]);

  const list = Array.isArray(currencies) ? currencies : [];
  const invalid = rows && Object.values(rows).some((v) => String(v).trim() !== "" && toCents(v, true) == null);

  async function save() {
    setBusy(true); setErr("");
    try {
      await api.updateOwnerRemittanceSettings(owner.id, { is_self_owned: selfOwned, mandate_start_date: start || null });
      const balances = Object.entries(rows || {})
        .filter(([, v]) => String(v).trim() !== "")
        .map(([id, v]) => ({ currency_id: Number(id), amount: Number(normAmount(v)), ...(asOf ? { as_of_date: asOf } : {}) }));
      await api.saveOwnerOpeningBalances(owner.id, { balances });
      toast.success(t("Réglages enregistrés."));
      await onDone();
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("Réglages du compte propriétaire")} subtitle={owner._name} icon={<Settings2 size={20} />} className="domus-property-modal" onClose={onClose}>
      <div className="domus-property-form">
        <FormSection icon={<Settings2 size={14} />} title={t("Type de propriétaire")}>
          <div className="domus-radio-cards">
            <button type="button" className={!selfOwned ? "active" : ""} style={{ minHeight: 44 }} onClick={() => setSelfOwned(false)}><i /> {t("Propriétaire tiers (mandat)")}</button>
            <button type="button" className={selfOwned ? "active" : ""} style={{ minHeight: 44 }} onClick={() => setSelfOwned(true)}><i /> {t("Moi-même")}</button>
          </div>
          <DomusPropertyField label={t("Début du mandat")} type="date" value={start} onChange={setStart} helper={t("Le calcul démarre à cette date")} />
        </FormSection>
        <FormSection icon={<Wallet size={14} />} title={t("Soldes d'ouverture")}>
          {rows == null ? <Loading /> : (
            <>
              <DomusPropertyField label={t("Au (date)")} type="date" value={asOf} onChange={setAsOf} />
              {list.map((c) => (
                <DomusPropertyField key={c.id} label={`${c.currencyCode} (${c.currencySymbol || c.currencyCode})`}
                  value={rows[c.id] ?? ""} onChange={(v) => setRows((m) => ({ ...m, [c.id]: v }))} placeholder="0.00" />
              ))}
              {invalid && <div className="api-error">{t("Montant invalide (2 décimales maximum).")}</div>}
            </>
          )}
        </FormSection>
      </div>
      {err && <div className="api-error" style={{ margin: "0 24px" }}>{err}</div>}
      <ModalActions busy={busy} disabled={rows == null || invalid} onClose={onClose} onSave={save} />
    </Modal>
  );
}
