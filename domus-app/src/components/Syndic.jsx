// Domus — syndic mensuel par bail : bloc fiche bail, part syndic d'un paiement, champ caution.
// Le syndic n'est jamais du loyer : il est verse au fonds syndic du batiment (voir screens/syndic.jsx).
// Montants : chaines exactes du serveur (2 decimales), jamais arrondis cote client ; devise lue de l'API.
import { useEffect, useRef, useState } from "react";
import { Plus, Power } from "lucide-react";
import { api } from "../api.js";
import { moneyExact } from "../data.js";
import { t, tf } from "../i18n.js";
import { useConfirm } from "./Dialog.jsx";

const num = (v) => Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
const monthText = (m) => {
  const x = /^(\d{4})-(\d{2})/.exec(String(m || ""));
  if (!x) return String(m || "");
  return new Date(Number(x[1]), Number(x[2]) - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
};
const tap = { minHeight: 44 };

// Syndic restant du d'un bail (null = pas de syndic) : pour afficher le champ optionnel des modales caution.
export function useLeaseSyndic(leaseId) {
  const [state, setState] = useState({ hasSyndic: false, remaining: "0.00", symbol: "" });
  useEffect(() => {
    let live = true;
    if (!leaseId) return undefined;
    api.leaseFeeDues(leaseId)
      .then((r) => { if (live) setState({ hasSyndic: !!r?.hasSyndic, remaining: r?.totalRemaining || "0.00", symbol: r?.currency?.symbol || "" }); })
      .catch(() => { if (live) setState({ hasSyndic: false, remaining: "0.00", symbol: "" }); });
    return () => { live = false; };
  }, [leaseId]);
  return state;
}

// Champ « Syndic (optionnel) » des modales caution (restitution / imputation sur loyers).
export function SyndicOptionalField({ lease, symbol, value, onChange, disabled }) {
  const s = useLeaseSyndic(lease?.id);
  if (!s.hasSyndic) return null;
  const sym = s.symbol || symbol;
  return (
    <label className="immo-field">
      <span>{t("Syndic impayé retenu (optionnel)")}{sym ? ` (${sym})` : ""} — {tf("restant dû : {m}", { m: moneyExact(s.remaining, sym) })}</span>
      <input type="number" inputMode="decimal" min="0" step="0.01" style={tap} value={value} disabled={disabled}
        placeholder="0" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// Part syndic d'un encaissement : prerempli par allocation-preview, total = loyer + syndic.
// onChange({ syndicAmount: number, override: boolean }) ; rien n'est rendu si le bail n'a pas de syndic.
export function SyndicSplit({ lease, amount, paymentDate, symbol, onChange }) {
  const [preview, setPreview] = useState(null);
  const [override, setOverride] = useState(null); // chaine saisie, null = proposition serveur
  const [err, setErr] = useState(null);
  const seq = useRef(0);
  const amountOk = Number.isFinite(amount) && amount > 0;

  useEffect(() => {
    const my = ++seq.current;
    if (!amountOk) { setPreview(null); setErr(null); return undefined; }
    const h = setTimeout(async () => {
      try {
        const body = { amount, paymentDate, ...(lease.currencyId ? { currencyId: Number(lease.currencyId) } : {}) };
        if (override !== null && override !== "") body.syndicAmount = num(override);
        const r = await api.allocationPreview(lease.id, body);
        if (my === seq.current) { setPreview(r?.syndic || null); setErr(null); }
      } catch (e) {
        if (my === seq.current) { setPreview(null); setErr(e.message || String(e)); }
      }
    }, 400);
    return () => clearTimeout(h);
  }, [lease.id, lease.currencyId, amount, amountOk, paymentDate, override]);

  const shown = override !== null ? override : (preview?.syndicAmount ?? "0.00");
  const effective = preview ? (override !== null && override !== "" ? num(override) : Number(preview.syndicAmount)) : 0;
  useEffect(() => {
    onChange?.({ syndicAmount: Number.isFinite(effective) ? effective : 0, override: override !== null && override !== "" });
  }, [effective, override]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!preview && !err) return null;
  const sym = preview?.currency?.symbol || symbol;
  return (
    <fieldset className="immo-alloc" data-testid="syndic-split">
      <legend className="immo-alloc-legend">{t("Syndic")}</legend>
      {preview && (
        <>
          <p className="muted" style={{ margin: "0 0 6px" }}>{tf("Syndic restant dû : {m}", { m: moneyExact(preview.syndicDue, sym) })}</p>
          <label className="immo-field">
            <span>{t("Part syndic incluse dans le montant")}{sym ? ` (${sym})` : ""}</span>
            <input className="immo-input" type="number" inputMode="decimal" min="0" step="0.01" style={tap}
              value={shown} onChange={(e) => setOverride(e.target.value)} aria-label={t("Part syndic")} />
          </label>
          {override !== null && (
            <button type="button" className="immo-btn" style={tap} onClick={() => setOverride(null)}>
              {t("Revenir à la proposition")} · {moneyExact(preview.proposedSyndicAmount, sym)}
            </button>
          )}
          <div className="immo-pay-row"><span>{t("Loyer")}</span><strong>{moneyExact(preview.rentAmount, sym)}</strong></div>
          <div className="immo-pay-row"><span>{t("Syndic")}</span><strong>{moneyExact(preview.syndicAmount, sym)}</strong></div>
          {Number(preview.rentAmount) === 0 && Number(preview.syndicAmount) > 0 && (
            <p className="muted" style={{ margin: "6px 0 0" }}>{t("Syndic seul : rien n'est enregistré en loyer, le montant va au fonds syndic.")}</p>
          )}
          <div className="immo-pay-row"><span>{t("Total encaissé")}</span><strong>{moneyExact(amount, sym)}</strong></div>
          {(preview.allocations || []).length > 0 && (
            <p className="muted" style={{ margin: "6px 0 0" }}>
              {tf("Syndic imputé sur : {s}", { s: preview.allocations.map((a) => `${monthText(a.month)} (${moneyExact(a.amount, sym)})`).join(", ") })}
            </p>
          )}
        </>
      )}
      {err && <div className="api-error" role="alert">{err}</div>}
    </fieldset>
  );
}

// Bloc « Syndic » de la fiche bail : montant mensuel, fonds, ajout / desactivation, syndic du par mois.
export function LeaseSyndicSection({ lease }) {
  const confirm = useConfirm();
  const [fees, setFees] = useState([]);
  const [dues, setDues] = useState(null);
  const [funds, setFunds] = useState([]);
  const [fundsDenied, setFundsDenied] = useState(false);
  const [form, setForm] = useState(null); // { amount, fundId }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const [f, d] = await Promise.all([api.leaseFees(lease.id), api.leaseFeeDues(lease.id)]);
      setFees((Array.isArray(f) ? f : []).filter((x) => x.kind === "syndic"));
      setDues(d);
      setErr("");
    } catch (e) {
      setErr(e?.message || t("Chargement du syndic impossible."));
    }
  };
  useEffect(() => { load(); }, [lease.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api.syndicFunds()
      .then((r) => setFunds((Array.isArray(r) ? r : []).filter((f) => f.isActive === 1 && (f.properties || []).some((p) => Number(p.id) === Number(lease.propertyId)))))
      .catch(() => setFundsDenied(true));
  }, [lease.propertyId]);

  const active = fees.filter((f) => f.isActive === 1);
  const sym = dues?.currency?.symbol || lease.currencySymbol || "";
  const fundName = (id) => funds.find((f) => Number(f.id) === Number(id))?.name;

  const create = async () => {
    if (busy) return;
    const amount = num(form.amount);
    if (!(amount > 0)) { setErr(t("Saisissez un montant supérieur à 0.")); return; }
    setBusy(true); setErr("");
    try {
      await api.createLeaseFee(lease.id, {
        kind: "syndic", name: "Syndic", amount, frequency: "monthly",
        ...(form.fundId ? { fundId: Number(form.fundId) } : {}),
      });
      setForm(null);
      await load();
    } catch (e) {
      setErr(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async (fee) => {
    if (!(await confirm({
      title: t("Désactiver le syndic"),
      message: t("Le syndic ne sera plus dû à partir de maintenant. L'historique et les paiements restent conservés."),
      confirmLabel: t("Désactiver"),
      danger: true,
    }))) return;
    setBusy(true); setErr("");
    try {
      await api.updateLeaseFee(lease.id, fee.id, { isActive: false });
      await load();
    } catch (e) {
      setErr(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="domus-detail-notes" data-testid="lease-syndic">
      <p><strong>{t("Syndic")}</strong></p>
      {err && <div className="api-error" role="alert">{err}</div>}
      {active.length === 0 && !form && <p className="muted">{t("Aucun syndic mensuel sur ce bail.")}</p>}
      {fees.map((f) => (
        <div key={f.id} className="immo-pay-row" style={{ minHeight: 44, opacity: f.isActive === 1 ? 1 : 0.55 }}>
          <span>
            {moneyExact(f.amount, sym)} {t("par mois")}
            {fundName(f.fundId) ? ` · ${fundName(f.fundId)}` : ""}
            {f.isActive === 1 ? "" : ` · ${t("désactivé")}`}
          </span>
          {f.isActive === 1 && (
            <button type="button" className="immo-btn" style={tap} disabled={busy} onClick={() => deactivate(f)}>
              <Power size={14} /> {t("Désactiver")}
            </button>
          )}
        </div>
      ))}
      {form ? (
        <div style={{ display: "grid", gap: 8, margin: "8px 0" }}>
          <label className="immo-field"><span>{t("Montant mensuel")}{lease.currencySymbol ? ` (${lease.currencySymbol})` : ""}</span>
            <input type="number" inputMode="decimal" min="0" step="0.01" style={tap} value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
          {funds.length > 1 && (
            <label className="immo-field"><span>{t("Fonds syndic")}</span>
              <select style={tap} value={form.fundId} onChange={(e) => setForm({ ...form, fundId: e.target.value })}>
                <option value="">{t("Choisir…")}</option>
                {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select></label>
          )}
          {funds.length === 1 && <span className="muted">{tf("Fonds : {n}", { n: funds[0].name })}</span>}
          {fundsDenied && <span className="muted">{t("Le fonds du bâtiment est choisi automatiquement.")}</span>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="immo-btn primary" style={tap} disabled={busy || (funds.length > 1 && !form.fundId)} onClick={create}>{t("Enregistrer")}</button>
            <button type="button" className="immo-btn" style={tap} disabled={busy} onClick={() => { setForm(null); setErr(""); }}>{t("Annuler")}</button>
          </div>
        </div>
      ) : (
        active.length === 0 && (
          <button type="button" className="immo-btn" style={tap} onClick={() => setForm({ amount: "", fundId: funds.length === 1 ? String(funds[0].id) : "" })}>
            <Plus size={15} /> {t("Ajouter un syndic mensuel")}
          </button>
        )
      )}
      {dues?.hasSyndic && (dues.dues || []).length > 0 && (
        <div style={{ overflowX: "auto", marginTop: 8 }}>
          <table className="tbl" style={{ width: "100%", minWidth: 320 }}>
            <thead>
              <tr><th>{t("Mois")}</th><th className="r">{t("Dû")}</th><th className="r">{t("Payé")}</th><th className="r">{t("Reste")}</th></tr>
            </thead>
            <tbody>
              {dues.dues.map((d) => (
                <tr key={`${d.feeId}-${d.month}`}>
                  <td style={{ textTransform: "capitalize" }}>{monthText(d.month)}</td>
                  <td className="r">{moneyExact(d.amountDue, sym)}</td>
                  <td className="r">{moneyExact(d.amountPaid, sym)}</td>
                  <td className="r" style={{ fontWeight: 700, color: Number(d.remaining) > 0 ? "#dc2626" : undefined }}>{moneyExact(d.remaining, sym)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td><strong>{t("Total")}</strong></td><td className="r">{moneyExact(dues.totalDue, sym)}</td><td className="r">{moneyExact(dues.totalPaid, sym)}</td><td className="r"><strong>{moneyExact(dues.totalRemaining, sym)}</strong></td></tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
