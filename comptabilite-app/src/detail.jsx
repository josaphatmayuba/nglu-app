// Composants de détail communs (écriture, dépense en attente d'approbation).
// Règles : devise toujours affichée (depuis la BD), montants exacts (2 décimales, jamais arrondis).
import React from "react";
import { api } from "./api.js";
import { cleanCurrencySymbol } from "./currency.js";
import { fmtDate } from "./dates.js";

export const SOURCE_LABELS = {
  farmos_expense: "Dépense FarmOS",
  payroll: "Paie (HR)",
  purchase: "Facture d'achat",
  maintenance: "Maintenance (immobilier)",
  property_expense: "Dépense immobilière",
  batipro: "BâtiPro",
  batipro_funding: "Fonds chantier BâtiPro",
};
export const sourceLabel = (m) => SOURCE_LABELS[m] || m || "Saisie manuelle";

// "1234.50" -> "1 234,50" (texte exact, sans passer par un arrondi).
export function fmtExactAmount(s) {
  if (s == null || s === "") return "—";
  const str = String(s);
  const neg = str.startsWith("-");
  const [int, dec = ""] = str.replace("-", "").split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${neg ? "-" : ""}${grouped},${(dec + "00").slice(0, Math.max(2, dec.length))}`;
}
export const curLabel = (cur) => (cur ? cleanCurrencySymbol({ currencyCode: cur.code, currencySymbol: cur.symbol }) : "");
export const moneyExact = (amount, cur) => (amount == null ? "—" : `${fmtExactAmount(amount)} ${curLabel(cur) || "(devise non précisée)"}`.trim());

const btnStyle = { minHeight: 44, minWidth: 44 };
const dateOnly = (d) => fmtDate(d);
const row = (label, value) => value ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 13 }}><span className="muted" style={{ minWidth: 120 }}>{label}</span><span style={{ flex: 1, wordBreak: "break-word" }}>{value}</span></div> : null;

export function ModalShell({ title, subtitle, onClose, children, actions }) {
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card" style={{ maxWidth: 720 }}>
        <div className="modal-head">
          <div><h2 className="font-display">{title}</h2><p>{subtitle}</p></div>
          <button type="button" className="icon-btn" style={btnStyle} aria-label="Fermer" onClick={onClose}>×</button>
        </div>
        {children}
        {actions && <div className="modal-actions" style={{ flexWrap: "wrap" }}>{actions}</div>}
      </div>
    </div>
  );
}

// Tableau des lignes d'écriture (compte, débit, crédit) — scroll horizontal tactile.
export function LinesTable({ lines = [], cur }) {
  if (!lines.length) return <p className="muted tiny">Aucune ligne d'écriture disponible.</p>;
  return (
    <div className="tbl-scroll">
      <table className="tbl num" style={{ minWidth: 420 }}>
        <thead><tr><th>Compte</th><th className="r">Débit</th><th className="r">Crédit</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id ?? i}>
              <td style={{ fontVariantNumeric: "normal" }}>{l.accountName || `Compte #${l.accountId}`}{l.accountGroup ? <span className="muted tiny"> · {l.accountGroup}</span> : null}{l.description ? <div className="muted tiny">{l.description}</div> : null}</td>
              <td className="r">{l.side === "DEBIT" ? moneyExact(l.amount, cur) : ""}</td>
              <td className="r">{l.side === "CREDIT" ? moneyExact(l.amount, cur) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ApprovalHistory({ history = [] }) {
  if (!history.length) return <p className="muted tiny">Aucune décision enregistrée pour le moment.</p>;
  return (
    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
      {history.map((h, i) => (
        <li key={i}>{dateOnly(h.at)} — étape {Number(h.step) + 1} : <b>{h.decision === "approved" ? "approuvé" : h.decision === "rejected" ? "rejeté" : h.decision}</b>{h.approverName ? ` par ${h.approverName}` : ""}{h.comment ? ` — « ${h.comment} »` : ""}</li>
      ))}
    </ul>
  );
}

const STATUS = { posted: "Validée", pending: "En attente", reversed: "Contre-passée" };

// Détail complet d'une écriture comptable (accès par id). onOpenEntry : ouvrir l'écriture liée.
export function EntryDetailModal({ entryId, onClose }) {
  const [id, setId] = React.useState(entryId);
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let alive = true;
    setData(null); setError("");
    api.ledgerEntryDetail(id).then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) setError(String(e.message || e)); });
    return () => { alive = false; };
  }, [id]);

  const e = data?.entry;
  const src = data?.source;
  return (
    <ModalShell title={e ? `Écriture ${e.reference || `#${e.id}`}` : "Détail de l'écriture"} subtitle={e ? `${dateOnly(e.date)} · ${STATUS[e.status] || e.status}` : ""} onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      {error && <div className="tiny" style={{ color: "var(--rose-600)" }}>{error}</div>}
      {!data && !error && <p className="muted">Chargement…</p>}
      {data && (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ fontWeight: 600 }}>{e.particulars}</div>
          <LinesTable lines={data.lines} cur={e.currency} />
          <div style={{ fontSize: 13 }}>Total débit {moneyExact(data.totalDebit, e.currency)} · Total crédit {moneyExact(data.totalCredit, e.currency)}</div>
          <div style={{ display: "grid", gap: 6 }}>
            {row("Source", `${sourceLabel(src.module)}${src.relatedId ? ` · ${src.relatedId}` : ""}`)}
            {row("Objet d'origine", src.label)}
            {row("Description", src.description)}
            {row("Moyen de paiement", src.paymentMethod)}
            {row("Saisie par", e.createdBy?.name || (e.createdBy ? `Utilisateur #${e.createdBy.id}` : null))}
            {row("Créée le", dateOnly(e.createdAt))}
            {row("Motif", e.reason)}
            {e.exchangeRate && Number(e.exchangeRate) !== 1 ? row("Taux", e.exchangeRate) : null}
            {src.receiptUrl ? row("Justificatif", <a href={src.receiptUrl} target="_blank" rel="noreferrer">Ouvrir le justificatif</a>) : null}
            {data.reverses ? row("Contre-passe", <button type="button" className="link" style={btnStyle} onClick={() => setId(data.reverses.id)}>{data.reverses.reference || `#${data.reverses.id}`} — {data.reverses.particulars || ""}</button>) : null}
            {data.reversedBy ? row("Contre-passée par", <button type="button" className="link" style={btnStyle} onClick={() => setId(data.reversedBy.id)}>{data.reversedBy.reference || `#${data.reversedBy.id}`}</button>) : null}
          </div>
          {data.approval && <div><div className="tiny muted" style={{ marginBottom: 4 }}>Approbation ({data.approval.status})</div><ApprovalHistory history={data.approval.history} /></div>}
        </div>
      )}
    </ModalShell>
  );
}

// Détail d'une dépense en attente d'approbation + décision (rejet : motif obligatoire).
export function PendingDetailModal({ item, canMutate, busy, onApprove, onReject, onClose }) {
  const [reason, setReason] = React.useState("");
  const [rejecting, setRejecting] = React.useState(false);
  const m = item.maintenance;
  return (
    <ModalShell title={item.description || `${sourceLabel(item.entityType)} #${item.entityId}`}
      subtitle={`${sourceLabel(item.entityType)} · ${item.entityId} · étape ${Number(item.currentStep) + 1}`} onClose={onClose}
      actions={canMutate ? (rejecting ? (
        <>
          <button type="button" className="btn btn-ghost" style={btnStyle} onClick={() => setRejecting(false)}>Retour</button>
          <button type="button" className="btn btn-accent" style={btnStyle} disabled={busy || !reason.trim()} onClick={() => onReject(item, reason.trim())}>Confirmer le rejet</button>
        </>
      ) : (
        <>
          <button type="button" className="btn btn-ghost" style={btnStyle} disabled={busy} onClick={() => setRejecting(true)}>Rejeter</button>
          <button type="button" className="btn btn-accent grad-accent" style={btnStyle} disabled={busy} onClick={() => onApprove(item)}>Approuver</button>
        </>
      )) : <span className="muted tiny">lecture seule</span>}>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{moneyExact(item.amount, item.currency)}</div>
        {!item.hasEntry && <p className="tiny muted">Aucune écriture détaillée en attente pour cet élément : seules les informations d'approbation sont disponibles.</p>}
        <div style={{ display: "grid", gap: 6 }}>
          {row("Date de la dépense", item.expenseDate ? dateOnly(item.expenseDate) : null)}
          {row("Référence", item.reference)}
          {row("Fournisseur / bénéficiaire", item.vendor)}
          {row("Moyen de paiement", item.paymentMethod)}
          {row("Soumis par", item.submittedBy?.name || (item.submittedBy ? `Utilisateur #${item.submittedBy.id}` : null))}
          {row("Soumis le", dateOnly(item.submittedAt))}
          {row("Enregistré par", item.recordedBy)}
          {m && row("Bien", [m.propertyName, m.unitName].filter(Boolean).join(" / ") || null)}
          {m && row("Ticket maintenance", `#${m.ticketId}${m.ticketTitle ? ` — ${m.ticketTitle}` : ""}`)}
          {m && row("Coût", `#${m.costId}${m.paymentId ? ` · versement mp:${m.paymentId}` : ""}${m.costDescription ? ` — ${m.costDescription}` : ""}`)}
          {item.purchase && row("Facture d'achat", `${item.purchase.memoNo || item.purchase.invoiceId}${item.purchase.supplierMemoNo ? ` (fournisseur ${item.purchase.supplierMemoNo})` : ""}`)}
          {item.receiptUrl ? row("Justificatif", <a href={item.receiptUrl} target="_blank" rel="noreferrer">Ouvrir le justificatif</a>) : row("Justificatif", "Aucun justificatif")}
        </div>
        <div><div className="tiny muted" style={{ marginBottom: 4 }}>Écriture prévue</div><LinesTable lines={item.lines} cur={item.currency} /></div>
        <div><div className="tiny muted" style={{ marginBottom: 4 }}>Historique d'approbation</div><ApprovalHistory history={item.history} /></div>
        {rejecting && (
          <label className="field"><span>Motif du rejet (obligatoire)</span>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </label>
        )}
      </div>
    </ModalShell>
  );
}

// Drill-down d'un compte : ses écritures (solde courant PAR devise), puis détail d'écriture.
export function AccountLedgerModal({ accountId, title, currencyCode, dateRange, onClose }) {
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState("");
  const [openId, setOpenId] = React.useState(null);
  React.useEffect(() => {
    let alive = true;
    api.ledgerAccount(accountId, { startDate: dateRange?.from || undefined, endDate: dateRange?.to || undefined })
      .then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) setError(String(e.message || e)); });
    return () => { alive = false; };
  }, [accountId, dateRange?.from, dateRange?.to]);

  // Solde courant recalculé par devise (le solde serveur additionne toutes les devises).
  const rows = React.useMemo(() => {
    const run = new Map();
    return (data?.lines || [])
      .filter((l) => !currencyCode || (l.currencyCode || "") === currencyCode)
      .map((l) => {
        const k = l.currencyCode || "—";
        const cents = Math.round(Number(l.amount) * 100) * (l.side === "DEBIT" ? 1 : -1);
        run.set(k, (run.get(k) || 0) + cents);
        const c = run.get(k);
        return { ...l, cur: k, running: `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}` };
      });
  }, [data, currencyCode]);

  return (
    <ModalShell title={title || `Compte #${accountId}`} subtitle={`Écritures du compte${currencyCode ? ` · ${currencyCode}` : ""} — cliquer une ligne pour le détail`} onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      {error && <div className="tiny" style={{ color: "var(--rose-600)" }}>{error}</div>}
      {!data && !error && <p className="muted">Chargement…</p>}
      {data && (
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 560 }}>
            <thead><tr><th>Date</th><th>Pièce / Libellé</th><th className="r">Débit</th><th className="r">Crédit</th><th className="r">Solde</th></tr></thead>
            <tbody>
              {rows.map((l, i) => (
                <tr key={i} style={{ cursor: "pointer" }} onClick={() => setOpenId(l.entryId)}>
                  <td>{dateOnly(l.date)}</td>
                  <td style={{ fontVariantNumeric: "normal" }}>{l.reference || `#${l.entryId}`}<div className="muted tiny">{l.particulars}</div></td>
                  <td className="r">{l.side === "DEBIT" ? `${fmtExactAmount(Number(l.amount).toFixed(2))} ${l.cur}` : ""}</td>
                  <td className="r">{l.side === "CREDIT" ? `${fmtExactAmount(Number(l.amount).toFixed(2))} ${l.cur}` : ""}</td>
                  <td className="r">{fmtExactAmount(l.running)} {l.cur}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="muted">Aucune écriture pour ce compte.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
    </ModalShell>
  );
}

// Détail d'une facture d'achat (en-tête + produits), via GET /purchase-invoice/:id.
export function PurchaseInvoiceModal({ invoiceId, onClose }) {
  const [d, setD] = React.useState(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let alive = true;
    api.purchaseInvoice(invoiceId).then((x) => { if (alive) setD(x); }).catch((e) => { if (alive) setError(String(e.message || e)); });
    return () => { alive = false; };
  }, [invoiceId]);
  const cur = d?.currency ? { code: d.currency.currencyCode, symbol: d.currency.currencySymbol } : null;
  const m = (v) => moneyExact(v == null ? null : Number(v).toFixed(2), cur);
  return (
    <ModalShell title={d ? `Facture ${d.invoiceMemoNo || `#${d.id}`}` : "Facture d'achat"} subtitle={d ? dateOnly(d.date) : ""} onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      {error && <div className="tiny" style={{ color: "var(--rose-600)" }}>{error}</div>}
      {!d && !error && <p className="muted">Chargement…</p>}
      {d && (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gap: 6 }}>
            {row("Réf. fournisseur", d.supplierMemoNo)}
            {row("Total", m(d.totalAmount))}
            {row("Taxe", m(d.totalTax))}
            {row("Payé", m(d.paidAmount))}
            {row("Reste dû", m(d.dueAmount))}
            {row("Note", d.note)}
            {row("Créée le", dateOnly(d.createdAt))}
          </div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 460 }}>
              <thead><tr><th>Produit</th><th className="r">Qté</th><th className="r">Prix unitaire</th><th className="r">Montant</th></tr></thead>
              <tbody>
                {(d.purchaseInvoiceProduct || []).map((p) => (
                  <tr key={p.id}><td style={{ fontVariantNumeric: "normal" }}>{p.productName || `Produit #${p.productId}`}</td><td className="r">{p.productQuantity}</td><td className="r">{m(p.productUnitPurchasePrice)}</td><td className="r">{m(p.productFinalAmount)}</td></tr>
                ))}
                {!(d.purchaseInvoiceProduct || []).length && <tr><td colSpan={4} className="muted">Aucune ligne produit.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ModalShell>
  );
}

// Détail d'un échange de devise : montants, taux, et accès aux écritures liées.
export function ExchangeDetailModal({ exchange: r, code, onClose }) {
  const [openId, setOpenId] = React.useState(null);
  const amt = (v, cid) => `${fmtExactAmount(Number(v || 0).toFixed(2))} ${code(cid) || ""}`.trim();
  const link = (label, id) => id ? <button type="button" className="btn btn-ghost" style={btnStyle} onClick={() => setOpenId(id)}>{label}</button> : null;
  return (
    <ModalShell title={`Échange ${r.reference || `#${r.id}`}`} subtitle={`${dateOnly(r.date)} · ${r.status === "reversed" ? "annulé" : "comptabilisé"}`} onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      <div style={{ display: "grid", gap: 6 }}>
        {row("Vendu", amt(r.fromAmount, r.fromCurrencyId))}
        {row("Reçu", amt(r.toAmount, r.toCurrencyId))}
        {row("Taux", r.rate != null ? String(r.rate) : null)}
        {Number(r.feeAmount || 0) > 0 && row("Frais", amt(r.feeAmount, r.fromCurrencyId))}
        {row("Note", r.note)}
        {row("Créé par", r.createdBy != null ? `Utilisateur #${r.createdBy}` : null)}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {link("Écriture : sortie (vendu)", r.fromEntryId)}
        {link("Écriture : entrée (reçu)", r.toEntryId)}
        {link("Écriture : frais", r.feeEntryId)}
      </div>
      {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
    </ModalShell>
  );
}
