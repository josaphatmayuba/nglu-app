// Composants de détail communs (écriture, dépense en attente d'approbation).
// Règles : devise toujours affichée (depuis la BD), montants exacts (2 décimales, jamais arrondis).
import React from "react";
import { api } from "./api.js";
import { cleanCurrencySymbol, decodeCurrencyText } from "./currency.js";
import { fmtDate } from "./dates.js";

export const SOURCE_LABELS = {
  farmos_expense: "Dépense FarmOS",
  payroll: "Paie (HR)",
  purchase: "Facture d'achat",
  maintenance: "Maintenance (immobilier)",
  property_expense: "Dépense immobilière",
  batipro: "BâtiPro",
  batipro_funding: "Fonds chantier BâtiPro",
  rent: "Loyer (Domus)",
  owner_remittance: "Remise au propriétaire (Domus)",
  mortgage_payment: "Remboursement d'emprunt (Domus)",
  payroll_paid: "Paie versée (HR)",
  hr_payroll_fund: "Fonds de paie (HR)",
  farmos_sale: "Vente FarmOS",
  purchase_payment: "Règlement facture d'achat",
};
// Application d'origine par module : lien relatif à l'hôte courant (pas de lien profond inventé).
const SOURCE_APP = { rent: ["/domus", "Domus"], maintenance: ["/domus", "Domus"], property_expense: ["/domus", "Domus"], owner_remittance: ["/domus", "Domus"], mortgage_payment: ["/domus", "Domus"],
  batipro: ["/batipro", "BâtiPro"], batipro_funding: ["/batipro", "BâtiPro"], payroll: ["/hr", "HR"], payroll_paid: ["/hr", "HR"], hr_payroll_fund: ["/hr", "HR"], farmos_expense: ["/farmos", "FarmOS"], farmos_sale: ["/farmos", "FarmOS"] };
// Les apps sont servies côte à côte sous /<app> ; en build sous-domaine (base "/") le chemin relatif n'est pas valable.
export const sourceAppLink = (module) => (String(import.meta.env?.BASE_URL || "/").startsWith("/comptabilite") ? SOURCE_APP[module] || null : null);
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
// Justificatif maintenance : ouvrir + télécharger (fetch authentifié, pas la clé brute du fichier).
function ReceiptActions({ ids }) {
  const [err, setErr] = React.useState("");
  const go = (fn) => { setErr(""); fn(ids).catch((e) => setErr(e.message || String(e))); };
  return (
    <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <button type="button" className="btn btn-ghost" style={btnStyle} onClick={() => go(api.openMaintenanceReceipt)}>Ouvrir</button>
      <button type="button" className="btn btn-ghost" style={btnStyle} onClick={() => go(api.downloadMaintenanceReceipt)}>Télécharger</button>
      {err && <span className="tiny" style={{ color: "var(--rose-600)" }}>{err}</span>}
    </span>
  );
}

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
    <div>
      {lines.map((l, i) => (
        <div key={l.id ?? i} style={{ padding: "10px 0", borderBottom: "1px solid var(--ink-100)", fontSize: 13 }}>
          <div style={{ wordBreak: "break-word" }}>{l.accountName || `Compte #${l.accountId}`}{l.accountGroup ? <span className="muted tiny"> · {l.accountGroup}</span> : null}{l.description ? <div className="muted tiny">{l.description}</div> : null}</div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginTop: 4, fontVariantNumeric: "tabular-nums" }}>
            <span className="muted tiny">{l.side === "DEBIT" ? "Débit" : "Crédit"}</span>
            <b>{moneyExact(l.amount, cur)}</b>
          </div>
        </div>
      ))}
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
          <div style={{ fontWeight: 600 }}>{readableParticulars(e.particulars)}{readableParticulars(e.particulars) !== e.particulars ? <div className="muted tiny" style={{ fontWeight: 400 }}>Libellé d'origine : {e.particulars}</div> : null}</div>
          <LinesTable lines={data.lines} cur={e.currency} />
          <div style={{ fontSize: 13 }}>Total débit {moneyExact(data.totalDebit, e.currency)} · Total crédit {moneyExact(data.totalCredit, e.currency)}</div>
          <div style={{ display: "grid", gap: 6 }}>
            {row("Source", `${sourceLabel(src.module)}${src.relatedId ? ` · ${src.relatedId}` : ""}`)}
            {row("Objet d'origine", src.label)}
            {src.ticketId ? row("Ticket maintenance", `#${src.ticketId}`) : null}
            {sourceAppLink(src.module) ? row("Ouvrir l'application", <a href={sourceAppLink(src.module)[0]} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>Ouvrir {sourceAppLink(src.module)[1]}{src.relatedId ? ` (réf. ${src.relatedId})` : ""}</a>) : null}
            {row("Description", src.description)}
            {row("Moyen de paiement", src.paymentMethod)}
            {row("Saisie par", e.createdBy?.name || (e.createdBy ? `Utilisateur #${e.createdBy.id}` : null))}
            {row("Créée le", dateOnly(e.createdAt))}
            {row("Motif", e.reason)}
            {e.exchangeRate && Number(e.exchangeRate) !== 1 ? row("Taux", e.exchangeRate) : null}
            {src.receiptUrl ? row("Justificatif", <ReceiptActions ids={{ paymentId: src.paymentId, costId: src.costId }} />) : null}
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
          {item.receiptUrl && m ? row("Justificatif", <ReceiptActions ids={{ paymentId: m.paymentId, costId: m.costId }} />) : row("Justificatif", "Aucun justificatif")}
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
                  <td style={{ fontVariantNumeric: "normal" }}>{readableParticulars(l.particulars) || `Écriture #${l.entryId}`}<div className="muted tiny">{l.reference || `#${l.entryId}`}</div></td>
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

// Drill-down d'un projet : lignes d'écriture imputées (devise de l'écriture), puis détail d'écriture.
export function ProjectEntriesModal({ project, onClose }) {
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState("");
  const [openId, setOpenId] = React.useState(null);
  React.useEffect(() => {
    let alive = true;
    api.projectEntries(project.id).then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) setError(String(e.message || e)); });
    return () => { alive = false; };
  }, [project.id]);
  const lines = data?.lines || [];
  return (
    <ModalShell title={project.name} subtitle="Écritures imputées au projet — cliquer une ligne pour le détail" onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      {error && <div className="tiny" style={{ color: "var(--rose-600)" }}>{error}</div>}
      {!data && !error && <p className="muted">Chargement…</p>}
      {data && (
        <div className="tbl-scroll">
          <table className="tbl num" style={{ minWidth: 560 }}>
            <thead><tr><th>Date</th><th>Pièce / Libellé</th><th>Compte</th><th className="r">Débit</th><th className="r">Crédit</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.lineId} style={{ cursor: "pointer", minHeight: 44 }} onClick={() => setOpenId(l.entryId)}>
                  <td>{dateOnly(l.date)}</td>
                  <td style={{ fontVariantNumeric: "normal" }}>{readableParticulars(l.particulars) || `Écriture #${l.entryId}`}{l.status === "reversed" ? <span className="chip"> contre-passée</span> : null}<div className="muted tiny">{l.reference || `#${l.entryId}`}</div></td>
                  <td style={{ fontVariantNumeric: "normal" }}>{l.subAccount || `Compte #${l.accountId}`}</td>
                  <td className="r">{l.side === "DEBIT" ? moneyExact(l.amount, { code: l.currencyCode }) : ""}</td>
                  <td className="r">{l.side === "CREDIT" ? moneyExact(l.amount, { code: l.currencyCode }) : ""}</td>
                </tr>
              ))}
              {lines.length === 0 && <tr><td colSpan={5} className="muted">Aucune écriture imputée à ce projet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
    </ModalShell>
  );
}

// Fiche fournisseur : coordonnées + ses factures d'achat (totaux PAR devise), puis détail de facture.
export function SupplierDetailModal({ supplier: sp, onClose }) {
  const [rows, setRows] = React.useState(null);
  const [error, setError] = React.useState("");
  const [openInv, setOpenInv] = React.useState(null);
  React.useEffect(() => {
    let alive = true;
    api.purchaseInvoices().then((list) => {
      const arr = Array.isArray(list) ? list : (list?.data || list?.rows || []);
      if (alive) setRows((Array.isArray(arr) ? arr : []).filter((r) => Number(r.supplierId) === Number(sp.id)));
    }).catch((e) => { if (alive) { setError(String(e.message || e)); setRows([]); } });
    return () => { alive = false; };
  }, [sp.id]);
  // Totaux par devise, en centimes entiers (aucun arrondi, aucune addition inter-devises).
  const totals = React.useMemo(() => {
    const map = new Map();
    (rows || []).forEach((r) => {
      const k = r.currencyCode || "";
      const t = map.get(k) || { total: 0, due: 0 };
      t.total += Math.round(Number(r.totalAmount || 0) * 100);
      t.due += Math.round(Number(r.dueAmount || 0) * 100);
      map.set(k, t);
    });
    return [...map.entries()].map(([code, t]) => ({ code, total: (t.total / 100).toFixed(2), due: (t.due / 100).toFixed(2) }));
  }, [rows]);
  return (
    <ModalShell title={sp.name} subtitle="Fiche fournisseur — cliquer une facture pour le détail" onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "grid", gap: 6 }}>
          {row("Contact", sp.contactPerson)}
          {row("Téléphone", sp.phone)}
          {row("E-mail", sp.email)}
          {row("Adresse", sp.address)}
          {row("RCCM", sp.rccm)}
          {row("ID national", sp.nationalId)}
          {row("NIF", sp.taxId)}
          {row("Statut", String(sp.status) === "true" ? "Actif" : "Inactif")}
        </div>
        {error && <div className="tiny" style={{ color: "var(--rose-600)" }}>{error}</div>}
        {rows === null && !error && <p className="muted">Chargement des factures…</p>}
        {rows && totals.length > 0 && (
          <div style={{ display: "grid", gap: 4, fontSize: 13 }}>
            {totals.map((t) => <div key={t.code || "none"}>Facturé <b>{fmtExactAmount(t.total)} {t.code || "(devise non précisée)"}</b> · Reste dû <b>{fmtExactAmount(t.due)} {t.code || "(devise non précisée)"}</b></div>)}
          </div>
        )}
        {rows && (
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 460 }}>
              <thead><tr><th>Date</th><th>Pièce</th><th className="r">Total</th><th className="r">Reste dû</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => setOpenInv(r.id)}>
                    <td>{dateOnly(r.date)}</td>
                    <td className="muted">{r.invoiceMemoNo || `#${r.id}`}</td>
                    <td className="r">{moneyExact(Number(r.totalAmount || 0).toFixed(2), { code: r.currencyCode })}</td>
                    <td className="r">{moneyExact(Number(r.dueAmount || 0).toFixed(2), { code: r.currencyCode })}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={4} className="muted">Aucune facture d'achat pour ce fournisseur.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {openInv != null && <PurchaseInvoiceModal invoiceId={openInv} onClose={() => setOpenInv(null)} />}
    </ModalShell>
  );
}

// Détail d'un bon de commande (lignes, reçu / commandé). code = devise du BC lue en base.
export function PurchaseOrderModal({ orderId, code, onClose }) {
  const [d, setD] = React.useState(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let alive = true;
    api.purchaseOrder(orderId).then((x) => { if (alive) setD(x); }).catch((e) => { if (alive) setError(String(e.message || e)); });
    return () => { alive = false; };
  }, [orderId]);
  const o = d?.order || {};
  const cur = code ? { code } : null;
  const m = (v) => moneyExact(v == null ? null : Number(v).toFixed(2), cur);
  return (
    <ModalShell title={d ? `Bon de commande ${o.reference || `PO-${o.id}`}` : "Bon de commande"} subtitle={d ? `${o.status || ""}${o.expectedDate ? ` · attendu le ${dateOnly(o.expectedDate)}` : ""}` : ""} onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      {error && <div className="tiny" style={{ color: "var(--rose-600)" }}>{error}</div>}
      {!d && !error && <p className="muted">Chargement…</p>}
      {d && (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gap: 6 }}>
            {row("Fournisseur", o.supplierId ? `#${o.supplierId}` : null)}
            {row("Total", m(o.totalAmount))}
            {row("Note", o.note)}
            {row("Créé le", dateOnly(o.createdAt))}
          </div>
          <div className="tbl-scroll">
            <table className="tbl num" style={{ minWidth: 460 }}>
              <thead><tr><th>Produit</th><th className="r">Commandé</th><th className="r">Reçu</th><th className="r">Prix unitaire</th></tr></thead>
              <tbody>
                {(d.lines || []).map((l) => (
                  <tr key={l.id}><td style={{ fontVariantNumeric: "normal" }}>{l.productName || `Produit #${l.productId}`}</td><td className="r">{l.quantity}</td><td className="r">{l.receivedQuantity}</td><td className="r">{m(l.unitPrice)}</td></tr>
                ))}
                {!(d.lines || []).length && <tr><td colSpan={4} className="muted">Aucune ligne.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ModalShell>
  );
}

// ── Libellés lisibles des anciennes écritures de fonds (affichage seul, DB inchangée) ──
// Ancien format backend : "Fonds <nom> - <type> (credit|debit) : <note>". Les nouvelles
// écritures portent déjà un libellé métier ; celles-ci sont traduites à l'affichage.
const FUND_OLD_RE = /^Fonds (.+?) - ([a-z_]+) \((credit|debit)\)(?: : ([\s\S]*))?$/;
const SYNDIC_INCOME = {
  tenant_syndic: "Part syndic du loyer",
  deposit_syndic: "Part syndic prise sur la caution",
  declaration_syndic: "Part syndic déclarée",
  counter_syndic: "Part syndic encaissée au guichet",
};
export function readableParticulars(p) {
  const s = String(p ?? "");
  const m = FUND_OLD_RE.exec(s);
  if (!m) return s;
  const [, fundName, type, dir, rawNote] = m;
  const note = String(rawNote || "").replace(/^\s*\[[^\]]*\]\s*/, "").replace(/\s+/g, " ").trim();
  const isMaint = /^\s*compte\s+maintenance\s*-/i.test(fundName);
  const who = (isMaint ? fundName.replace(/^\s*compte\s+maintenance\s*-\s*/i, "") : fundName.replace(/^\s*(fonds|compte)\s+syndic\s*-?\s*/i, "")).trim() || fundName.trim();
  const fundTxt = isMaint ? "compte maintenance" : "fonds syndic";
  const j = (...a) => a.filter(Boolean).join(" – ");
  switch (type) {
    case "owner_deposit": return j(`Apport ${who}`, fundTxt, note);
    case "opening": return j(`Solde d'ouverture ${who}`, fundTxt, note);
    case "adjustment": return j(`${dir === "credit" ? "Ajustement (ajout)" : "Ajustement (retrait)"} ${who}`, fundTxt, note);
    case "maintenance_payment": return j(`Maintenance ${who}`, note || "Paiement maintenance");
    case "property_expense": return j(`${isMaint ? "Maintenance" : "Syndic"} ${who}`, note || "Dépense du bien");
    default:
      if (SYNDIC_INCOME[type]) return j(`Syndic ${who}`, note || SYNDIC_INCOME[type]);
      return j(`${isMaint ? "Maintenance" : "Syndic"} ${who}`, note || (dir === "credit" ? "Entrée" : "Sortie"));
  }
}

// ── Compte de passage des changes ─────────────────────────────────────────────
// Source : GET /ledger/exchange-clearing. Un change sort une devise et en fait entrer
// une autre : ce compte n'est PAS de l'argent en caisse. Une ligne par change, montants
// réels (from_amount → to_amount), solde valorisé = contre-valeur réelle (0,00 si complet).
const curSym = (symbol, code) => {
  const d = decodeCurrencyText(symbol || "").trim();
  return d && !/[&;Ââà]/.test(d) ? d : (code || "");
};
const toCentsBig = (v) => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v ?? "0").trim());
  if (!m) return 0n;
  const c = BigInt(m[2]) * 100n + BigInt(((m[3] || "") + "00").slice(0, 2));
  return m[1] ? -c : c;
};
// Taux lisible = grand montant ÷ petit montant (ex. 1 820 000 FC → 808,89 $ : 2 250), calculé
// sur les montants réels ; « ≈ » si la division ne tombe pas juste au centime.
export function exchangeRateText(fromAmount, toAmount) {
  const a = toCentsBig(fromAmount), b = toCentsBig(toAmount);
  if (a <= 0n || b <= 0n) return "";
  const [big, small] = a >= b ? [a, b] : [b, a];
  const num = big * 100n;
  const q = (num + small / 2n) / small; // centièmes de taux
  const exact = num % small === 0n;
  const int = String(q / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const dec = String(q % 100n).padStart(2, "0");
  return `${exact ? "" : "≈ "}${int}${dec === "00" ? "" : `,${dec}`}`;
}
function valuedText(list) {
  const arr = (list || []);
  if (!arr.length) return "0,00";
  return arr.map((v) => `${fmtExactAmount(v.balance)} ${curSym(v.currencySymbol, v.currencyCode)}`.trim()).join(" · ");
}

export function useExchangeClearing() {
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let alive = true;
    api.exchangeClearing().then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) setError(String(e.message || e)); });
    return () => { alive = false; };
  }, []);
  return { data, error };
}

// Bandeau compact cliquable : « Compte de passage des changes — solde valorisé : 0,00 $ ».
export function ExchangeClearingLine({ style }) {
  const { data, error } = useExchangeClearing();
  const [open, setOpen] = React.useState(false);
  if (error || !data) return null;
  if (!(data.exchanges || []).length && !(data.unlinkedByCurrency || []).length) return null;
  return (
    <>
      <button type="button" className="card pad" onClick={() => setOpen(true)} title="Voir les changes rapprochés"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", width: "100%", textAlign: "left", cursor: "pointer", minHeight: 44, ...style }}>
        <span><b>Compte de passage des changes</b><span className="muted tiny" style={{ display: "block" }}>Pas de l'argent en caisse — les devises changées sont déjà dans la caisse de destination.</span></span>
        <span style={{ fontWeight: 600 }}>Solde valorisé : {valuedText(data.valuedBalances)}{!data.balanced ? <span className="chip" style={{ marginLeft: 6 }}>à vérifier</span> : null}</span>
      </button>
      {open && <ExchangeClearingModal data={data} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ExchangeClearingModal({ data: initial, onClose }) {
  const fetched = useExchangeClearing();
  const data = initial || fetched.data;
  const [openId, setOpenId] = React.useState(null);
  const rows = data?.exchanges || [];
  return (
    <ModalShell title="Compte de passage des changes" subtitle={`Solde valorisé : ${data ? valuedText(data.valuedBalances) : "…"} — compte de passage, pas de l'argent en caisse`} onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" style={btnStyle} onClick={onClose}>Fermer</button>}>
      {fetched.error && !initial && <div className="tiny" style={{ color: "var(--rose-600)" }}>{fetched.error}</div>}
      {!data && !fetched.error && <p className="muted">Chargement…</p>}
      {data && (
        <div style={{ display: "grid", gap: 10 }}>
          <p className="tiny muted" style={{ margin: 0 }}>Chaque change sort une devise d'une caisse et fait entrer l'autre devise dans une caisse. Les deux montants réels se compensent : le solde valorisé est 0,00 quand le change est complet.</p>
          {rows.length === 0 && <p className="muted">Aucun change enregistré.</p>}
          {rows.map((r) => {
            const from = `${fmtExactAmount(r.fromAmount)} ${curSym(r.fromCurrencySymbol, r.fromCurrencyCode)}`.trim();
            const to = `${fmtExactAmount(r.toAmount)} ${curSym(r.toCurrencySymbol, r.toCurrencyCode)}`.trim();
            const rate = exchangeRateText(r.fromAmount, r.toAmount);
            const state = r.status === "reversed" ? "annulé" : r.complete ? "" : "incomplet";
            return (
              <div key={r.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--ink-100)", fontSize: 14, opacity: r.status === "reversed" ? 0.6 : 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{dateOnly(r.date)} · Change {from} → {to}{rate ? ` (taux ${rate})` : ""}</span>
                  <span>{state ? <span className="chip">{state}</span> : <span className="muted tiny">compensé</span>}</span>
                </div>
                <div className="muted tiny" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 2 }}>
                  <span>{r.reference || `Change #${r.id}`}</span>
                  {r.fromEntryId ? <button type="button" className="link" style={btnStyle} onClick={() => setOpenId(r.fromEntryId)}>écriture sortie</button> : null}
                  {r.toEntryId ? <button type="button" className="link" style={btnStyle} onClick={() => setOpenId(r.toEntryId)}>écriture entrée</button> : null}
                  {!r.complete && r.status !== "reversed" ? <span>reste à compenser : {fmtExactAmount(r.valuedBalance)} {curSym(r.toCurrencySymbol, r.toCurrencyCode)}</span> : null}
                </div>
              </div>
            );
          })}
          {(data.unlinkedByCurrency || []).length > 0 && (
            <div className="tiny" style={{ color: "var(--rose-600)" }}>
              Écritures sur ce compte hors change, à régulariser : {data.unlinkedByCurrency.map((u) => `${fmtExactAmount(u.balance)} ${curSym(u.currencySymbol, u.currencyCode)}`).join(" · ")}
            </div>
          )}
        </div>
      )}
      {openId != null && <EntryDetailModal entryId={openId} onClose={() => setOpenId(null)} />}
    </ModalShell>
  );
}
