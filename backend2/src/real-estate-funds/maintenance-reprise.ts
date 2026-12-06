/**
 * Reprise historique du compte maintenance d un proprietaire (Domus).
 *
 * 1. Versements owner_kept SANS source (source_fund_id/source_kind NULL) du proprietaire : passes DIRECTEMENT
 *    (hors approbation) au compte maintenance : mouvement de fonds (Debit Apport maintenance / Credit Caisse
 *    maintenance) + source renseignee (fund), montant/devise = ceux du versement (les ecritures en attente
 *    perimees ne sont jamais rejouees). Ecriture en attente annulee, demande d approbation rejetee avec motif.
 * 2. Couverture caisse : pour CHAQUE mouvement debit actif du compte maintenance (reprise + anciens versements
 *    deja payes depuis le fonds), ecriture Debit Caisse maintenance / Credit caisse reelle (Cash / route domus).
 *    Effet net : Debit Apport maintenance / Credit caisse reelle. Mouvement annule depuis : couverture contre-passee.
 *
 * Idempotent (cles fund-movement:<mv>, fund-movement-cash-cover:<mv>, source sur le versement), aucun DELETE.
 * Table plate (transaction) laissee intacte.
 *
 * Usage (backend2/, ou dist/ en conteneur) :
 *   node dist/src/real-estate-funds/maintenance-reprise.js --org=1 --owner=1            (dry-run, defaut)
 *   node dist/src/real-estate-funds/maintenance-reprise.js --org=1 --owner=1 --apply
 * Options : --cash-account=<id> (force la caisse reelle), --user=<id> (auteur des ecritures).
 */
import "reflect-metadata";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  accounts,
  currencies,
  journalEntries,
  journalEntryLines,
  ledgerPendingEntries,
  realEstateFundMovements,
  realEstateMaintenanceCostPayments,
  realEstateMaintenanceCosts,
  realEstateMaintenanceRequests,
  realEstateOwners,
  realEstateProperties,
  subAccounts,
  transactions,
  workflowInstances,
} from "../database/schema";
import type { Database } from "../database/types";
import { fromCents, toCents } from "./fund-money";
import { FUND_SOURCE_MODULE } from "./funds.service";

export const REPRISE_MOTIF = "Reprise historique maintenance";
export const coverKey = (movementId: number) => `fund-movement-cash-cover:${movementId}`;
const ZERO = BigInt(0);

export type TreasuryMethod = "cash" | "bank" | "mobile_money";
/** Meme mapping que PropertyManagementService.treasuryMethodOf, repli caisse. */
export function treasuryMethod(method: string | null | undefined): TreasuryMethod {
  const m = (method || "").toLowerCase().replace(/[éèê]/g, "e");
  const has = (...k: string[]) => k.some((x) => m.includes(x));
  if (has("banc", "bank", "carte", "card", "cheque", "virement")) return "bank";
  if (has("pesa", "airtel", "orange", "mobile", "mtn", "momo")) return "mobile_money";
  return "cash";
}

export interface LegacyPayment {
  paymentId: number;
  costId: number;
  ticketId: number;
  propertyId: number;
  amount: string;
  currencyId: number | null;
  paymentMethod: string;
  date: string | null;
  dateSource: "paid_date" | "table_plate" | "cost_payment_date" | "created_at" | null;
  costType: string;
  description: string;
  vendorName: string | null;
  relatedId: string;
  idempotencyKey: string;
  pendingIds: number[];
  pendingAmount: string | null;
  pendingCurrencyId: number | null;
  pendingCreditAccountId: number | null;
  postedEntryId: number | null;
  workflowInstanceIds: number[];
}

export interface FundDebitMovement {
  movementId: number;
  paymentId: number | null;
  sourceType: string;
  amount: string;
  currencyId: number;
  movementDate: string;
  paymentMethod: string | null;
  active: boolean;
  journalEntryId: number | null;
  coverEntryId: number | null;
  coverReversed: boolean;
}

/** Nettoyage d approbation restant pour un versement deja reclasse (rejeu apres interruption). */
export interface ApprovalCleanup {
  paymentId: number;
  relatedId: string;
  idempotencyKey: string;
  pendingIds: number[];
  postedEntryId: number | null;
  workflowInstanceIds: number[];
}

export interface RepriseData {
  orgId: number;
  ownerId: number;
  ownerName: string;
  fund: { id: number; name: string; treasuryId: number | null; counterpartId: number | null } | null;
  cashByMethod: Partial<Record<TreasuryMethod, number>>;
  maintenanceExpenseIds: number[];
  legacy: LegacyPayment[];
  movements: FundDebitMovement[];
  cleanups: ApprovalCleanup[];
  creditMovementCount: number;
  balances: { accountId: number; currencyId: number; debit: string; credit: string }[];
  currencyCodes: Record<number, string>;
}

export type PlannedAction =
  | { kind: "reclass"; payment: LegacyPayment; cashAccountId: number; note: string }
  | { kind: "cover"; movement: FundDebitMovement; cashAccountId: number }
  | { kind: "uncover"; movement: FundDebitMovement }
  | { kind: "cleanup"; cleanup: ApprovalCleanup };

export interface ReprisePlan {
  actions: PlannedAction[];
  warnings: string[];
  totals: { currencyId: number; code: string; reclass: string; cover: string; uncover: string; reclassCount: number; coverCount: number }[];
  balances: { accountId: number; label: string; currencyId: number; code: string; before: string; after: string }[];
}

// --------------------------------------------------------------------------- lecture (aucune ecriture)

const dayOf = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

async function cashAccountsReadOnly(db: Database, orgId: number, forced: number | null): Promise<Partial<Record<TreasuryMethod, number>>> {
  if (forced) {
    const [row] = await db
      .select({ id: subAccounts.id, root: accounts.name })
      .from(subAccounts)
      .innerJoin(accounts, eq(accounts.id, subAccounts.accountId))
      .where(and(eq(subAccounts.id, forced), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .limit(1);
    if (!row || row.root !== "Asset") throw new Error(`--cash-account=${forced} : sous-compte d actif actif introuvable dans l org ${orgId}.`);
    return { cash: forced, bank: forced, mobile_money: forced };
  }
  const names: Record<TreasuryMethod, string> = { cash: "Cash", bank: "Bank", mobile_money: "Mobile Money" };
  const out: Partial<Record<TreasuryMethod, number>> = {};
  // Route domus:cash (sous-caisse par activite) prioritaire, comme resolveRoutedTreasuryAccount.
  const { TreasuryResolver } = await import("../ledger/treasury-resolver");
  const routed = await new TreasuryResolver(db).findRoute(orgId, "domus", "cash");
  for (const m of Object.keys(names) as TreasuryMethod[]) {
    if (m === "cash" && routed != null) { out.cash = routed; continue; }
    const [row] = await db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.name, names[m]), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id))
      .limit(1);
    if (row) out[m] = Number(row.id);
  }
  return out;
}

export async function loadRepriseData(db: Database, orgId: number, ownerId: number, forcedCash: number | null = null): Promise<RepriseData> {
  const [owner] = await db
    .select({ id: realEstateOwners.id, displayName: realEstateOwners.displayName })
    .from(realEstateOwners)
    .where(and(eq(realEstateOwners.id, ownerId), eq(realEstateOwners.organizationId, orgId)))
    .limit(1);
  if (!owner) throw new Error(`Proprietaire ${ownerId} introuvable dans l org ${orgId}.`);
  const ownerName = String(owner.displayName || `Proprietaire ${ownerId}`).trim();

  const { realEstatePropertyFunds } = await import("../database/schema");
  const [f] = await db
    .select()
    .from(realEstatePropertyFunds)
    .where(and(eq(realEstatePropertyFunds.organizationId, orgId), eq(realEstatePropertyFunds.type, "maintenance"), eq(realEstatePropertyFunds.ownerId, ownerId)))
    .orderBy(asc(realEstatePropertyFunds.id))
    .limit(1);
  const fund = f
    ? { id: Number(f.id), name: String(f.name), treasuryId: f.treasurySubAccountId == null ? null : Number(f.treasurySubAccountId), counterpartId: f.counterpartSubAccountId == null ? null : Number(f.counterpartSubAccountId), isActive: Number(f.isActive) }
    : null;
  if (fund && fund.isActive !== 1) throw new Error(`Compte maintenance #${fund.id} desactive.`);

  const cashByMethod = await cashAccountsReadOnly(db, orgId, forcedCash);
  const expRows = await db
    .select({ id: subAccounts.id })
    .from(subAccounts)
    .where(and(eq(subAccounts.name, "Maintenance"), eq(subAccounts.organizationId, orgId)));
  const maintenanceExpenseIds = expRows.map((r) => Number(r.id));

  // Versements owner_kept sans source (meme filtre que OwnerRemittanceService.legacyMaintenanceDebits).
  const rows = await db
    .select({
      paymentId: realEstateMaintenanceCostPayments.id,
      costId: realEstateMaintenanceCostPayments.costId,
      ticketId: realEstateMaintenanceCostPayments.ticketId,
      propertyId: realEstateMaintenanceRequests.propertyId,
      amount: realEstateMaintenanceCostPayments.amount,
      payCurrencyId: realEstateMaintenanceCostPayments.currencyId,
      costCurrencyId: realEstateMaintenanceCosts.currencyId,
      paymentMethod: realEstateMaintenanceCostPayments.paymentMethod,
      paidDate: realEstateMaintenanceCostPayments.paidDate,
      costPaymentDate: realEstateMaintenanceCosts.paymentDate,
      createdAt: realEstateMaintenanceCostPayments.createdAt,
      costType: realEstateMaintenanceCosts.type,
      description: realEstateMaintenanceCosts.description,
      vendorName: realEstateMaintenanceCosts.vendorName,
      ledgerRelatedId: realEstateMaintenanceCostPayments.ledgerRelatedId,
      idempotencyKey: realEstateMaintenanceCostPayments.idempotencyKey,
    })
    .from(realEstateMaintenanceCostPayments)
    .innerJoin(realEstateMaintenanceCosts, and(
      eq(realEstateMaintenanceCosts.id, realEstateMaintenanceCostPayments.costId),
      eq(realEstateMaintenanceCosts.organizationId, orgId),
      eq(realEstateMaintenanceCosts.paidBy, "owner_kept"),
      eq(realEstateMaintenanceCosts.isActive, 1),
    ))
    .innerJoin(realEstateMaintenanceRequests, and(eq(realEstateMaintenanceRequests.id, realEstateMaintenanceCosts.ticketId), eq(realEstateMaintenanceRequests.organizationId, orgId)))
    .innerJoin(realEstateProperties, and(
      eq(realEstateProperties.id, realEstateMaintenanceRequests.propertyId),
      eq(realEstateProperties.organizationId, orgId),
      eq(realEstateProperties.ownerId, ownerId),
    ))
    .where(and(
      eq(realEstateMaintenanceCostPayments.organizationId, orgId),
      eq(realEstateMaintenanceCostPayments.isActive, 1),
      sql`${realEstateMaintenanceCostPayments.sourceFundId} IS NULL`,
      sql`${realEstateMaintenanceCostPayments.sourceKind} IS NULL`,
    ))
    .orderBy(asc(realEstateMaintenanceCostPayments.id));

  const approvalState = async (paymentId: number, relatedId: string, key: string) => {
    const pend = await db
      .select({ id: ledgerPendingEntries.id, payload: ledgerPendingEntries.payload })
      .from(ledgerPendingEntries)
      .where(and(eq(ledgerPendingEntries.organizationId, orgId), eq(ledgerPendingEntries.sourceModule, "maintenance"), eq(ledgerPendingEntries.relatedId, relatedId), eq(ledgerPendingEntries.status, "pending")));
    const [posted] = await db
      .select({ id: journalEntries.id, status: journalEntries.status, reversedById: journalEntries.reversedById })
      .from(journalEntries)
      .where(and(eq(journalEntries.organizationId, orgId), eq(journalEntries.idempotencyKey, key)))
      .limit(1);
    const wf = await db
      .select({ id: workflowInstances.id })
      .from(workflowInstances)
      .where(and(eq(workflowInstances.organizationId, orgId), eq(workflowInstances.entityType, "maintenance"), eq(workflowInstances.entityId, relatedId), eq(workflowInstances.status, "pending")));
    return {
      pend,
      postedEntryId: posted && !posted.reversedById && posted.status !== "reversed" ? Number(posted.id) : null,
      workflowInstanceIds: wf.map((w) => Number(w.id)),
      paymentId,
    };
  };

  const legacy: LegacyPayment[] = [];
  for (const r of rows) {
    const paymentId = Number(r.paymentId);
    const relatedId = String(r.ledgerRelatedId || `mp:${paymentId}`);
    const key = String(r.idempotencyKey || `maintenance-cost-payment:${paymentId}`);
    const st = await approvalState(paymentId, relatedId, key);
    const payload = (st.pend[0]?.payload ?? null) as any;
    const pl = typeof payload === "string" ? JSON.parse(payload) : payload;
    const [flat] = await db
      .select({ date: transactions.date })
      .from(transactions)
      .where(and(eq(transactions.organizationId, orgId), eq(transactions.type, "BNQM - Maintenance Journal"), eq(transactions.relatedId, relatedId), eq(transactions.status, "true")))
      .orderBy(asc(transactions.id))
      .limit(1);
    const candidates: [LegacyPayment["dateSource"], string | null][] = [
      ["paid_date", dayOf(r.paidDate)],
      ["table_plate", dayOf(flat?.date)],
      ["cost_payment_date", dayOf(r.costPaymentDate)],
      ["created_at", dayOf(r.createdAt)],
    ];
    const picked = candidates.find(([, d]) => d != null);
    const creditLine = Array.isArray(pl?.lines) ? pl.lines.find((l: any) => l?.side === "CREDIT") : null;
    legacy.push({
      paymentId,
      costId: Number(r.costId),
      ticketId: Number(r.ticketId),
      propertyId: Number(r.propertyId),
      amount: fromCents(toCents(r.amount)),
      currencyId: r.payCurrencyId != null ? Number(r.payCurrencyId) : r.costCurrencyId != null ? Number(r.costCurrencyId) : null,
      paymentMethod: String(r.paymentMethod || "cash"),
      date: picked?.[1] ?? null,
      dateSource: picked?.[0] ?? null,
      costType: String(r.costType ?? ""),
      description: String(r.description ?? ""),
      vendorName: r.vendorName ?? null,
      relatedId,
      idempotencyKey: key,
      pendingIds: st.pend.map((p) => Number(p.id)),
      pendingAmount: Array.isArray(pl?.lines) && pl.lines[0]?.amount != null ? fromCents(toCents(pl.lines[0].amount)) : null,
      pendingCurrencyId: pl?.currencyId != null ? Number(pl.currencyId) : null,
      pendingCreditAccountId: creditLine?.accountId != null ? Number(creditLine.accountId) : null,
      postedEntryId: st.postedEntryId,
      workflowInstanceIds: st.workflowInstanceIds,
    });
  }

  const movements: FundDebitMovement[] = [];
  const cleanups: ApprovalCleanup[] = [];
  let creditMovementCount = 0;
  if (fund) {
    const mvs = await db
      .select()
      .from(realEstateFundMovements)
      .where(and(eq(realEstateFundMovements.organizationId, orgId), eq(realEstateFundMovements.fundId, fund.id)))
      .orderBy(asc(realEstateFundMovements.id));
    for (const mv of mvs) {
      if (mv.direction !== "debit") {
        if (mv.status === "true") creditMovementCount++;
        continue;
      }
      const [cover] = await db
        .select({ id: journalEntries.id, status: journalEntries.status, reversedById: journalEntries.reversedById })
        .from(journalEntries)
        .where(and(eq(journalEntries.organizationId, orgId), eq(journalEntries.idempotencyKey, coverKey(Number(mv.id)))))
        .limit(1);
      movements.push({
        movementId: Number(mv.id),
        paymentId: mv.sourceType === "maintenance_payment" && mv.sourceId != null ? Number(mv.sourceId) : null,
        sourceType: String(mv.sourceType),
        amount: fromCents(toCents(mv.amount)),
        currencyId: Number(mv.currencyId),
        movementDate: dayOf(mv.movementDate) ?? "",
        paymentMethod: mv.paymentMethod ?? null,
        active: mv.status === "true",
        journalEntryId: mv.journalEntryId == null ? null : Number(mv.journalEntryId),
        coverEntryId: cover ? Number(cover.id) : null,
        coverReversed: !!cover && (!!cover.reversedById || cover.status === "reversed"),
      });
    }
    // Rejeu apres interruption : versement deja reclasse dont l ecriture en attente n a pas ete annulee.
    const paidFromFund = movements.filter((m) => m.active && m.paymentId != null);
    if (paidFromFund.length) {
      const pays = await db
        .select({ id: realEstateMaintenanceCostPayments.id, ledgerRelatedId: realEstateMaintenanceCostPayments.ledgerRelatedId, idempotencyKey: realEstateMaintenanceCostPayments.idempotencyKey })
        .from(realEstateMaintenanceCostPayments)
        .where(and(eq(realEstateMaintenanceCostPayments.organizationId, orgId), inArray(realEstateMaintenanceCostPayments.id, paidFromFund.map((m) => m.paymentId as number))));
      for (const p of pays) {
        const relatedId = String(p.ledgerRelatedId || `mp:${p.id}`);
        const key = String(p.idempotencyKey || `maintenance-cost-payment:${p.id}`);
        const st = await approvalState(Number(p.id), relatedId, key);
        // Seuls les versements avec une ecriture maintenance en attente/postee (ex-historique) ; les versements payes
        // depuis le fonds par l application n en ont pas et gardent leur circuit tel quel.
        if (!st.pend.length && st.postedEntryId == null) continue;
        cleanups.push({ paymentId: Number(p.id), relatedId, idempotencyKey: key, pendingIds: st.pend.map((x) => Number(x.id)), postedEntryId: st.postedEntryId, workflowInstanceIds: st.workflowInstanceIds });
      }
    }
  }

  // Soldes grand livre (toutes lignes, comme LedgerService.subAccountBalances) des comptes concernes.
  const ids = [...new Set([fund?.treasuryId, fund?.counterpartId, ...Object.values(cashByMethod), ...maintenanceExpenseIds].filter((x): x is number => x != null))];
  const bal = ids.length
    ? await db
        .select({
          accountId: journalEntryLines.accountId,
          currencyId: journalEntries.currencyId,
          debit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'DEBIT' then ${journalEntryLines.amount} else 0 end), 0)`,
          credit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'CREDIT' then ${journalEntryLines.amount} else 0 end), 0)`,
        })
        .from(journalEntryLines)
        .innerJoin(journalEntries, eq(journalEntries.id, journalEntryLines.entryId))
        .where(and(eq(journalEntryLines.organizationId, orgId), inArray(journalEntryLines.accountId, ids)))
        .groupBy(journalEntryLines.accountId, journalEntries.currencyId)
    : [];
  const cur = await db.select({ id: currencies.id, code: currencies.currencyCode }).from(currencies);
  const currencyCodes: Record<number, string> = {};
  for (const c of cur) currencyCodes[Number(c.id)] = String(c.code ?? `#${c.id}`);

  return {
    orgId,
    ownerId,
    ownerName,
    fund: fund ? { id: fund.id, name: fund.name, treasuryId: fund.treasuryId, counterpartId: fund.counterpartId } : null,
    cashByMethod,
    maintenanceExpenseIds,
    legacy,
    movements,
    cleanups,
    creditMovementCount,
    balances: bal
      .filter((b) => b.currencyId != null)
      .map((b) => ({ accountId: Number(b.accountId), currencyId: Number(b.currencyId), debit: fromCents(toCents(b.debit)), credit: fromCents(toCents(b.credit)) })),
    currencyCodes,
  };
}

// --------------------------------------------------------------------------- plan (pur, teste)

export function buildReprisePlan(d: RepriseData): ReprisePlan {
  const warnings: string[] = [];
  const actions: PlannedAction[] = [];
  const code = (id: number) => d.currencyCodes[id] ?? `#${id}`;
  const cashOf = (method: string | null) => d.cashByMethod[treasuryMethod(method)] ?? null;
  if (d.creditMovementCount) warnings.push(`${d.creditMovementCount} apport(s) au compte maintenance : non traites par ce script.`);
  if (!d.fund && d.legacy.length) warnings.push("Compte maintenance absent : il sera cree a l apply (ensureOwnerMaintenanceFund).");

  for (const p of d.legacy) {
    const cash = cashOf(p.paymentMethod);
    if (!p.currencyId) { warnings.push(`Versement #${p.paymentId} : devise inconnue, ignore.`); continue; }
    if (!p.date) { warnings.push(`Versement #${p.paymentId} : aucune date, ignore.`); continue; }
    if (!cash) { warnings.push(`Versement #${p.paymentId} : caisse reelle introuvable (${p.paymentMethod}), ignore.`); continue; }
    if (p.pendingIds.length && (p.pendingAmount !== p.amount || p.pendingCurrencyId !== p.currencyId)) {
      warnings.push(`Versement #${p.paymentId} : attente perimee ${p.pendingAmount} ${code(p.pendingCurrencyId ?? 0)} -> montant reel ${p.amount} ${code(p.currencyId)}.`);
    }
    if (p.pendingCreditAccountId != null && p.pendingCreditAccountId !== cash) {
      warnings.push(`Versement #${p.paymentId} : l attente creditait le compte ${p.pendingCreditAccountId}, la reprise credite ${cash}.`);
    }
    if (p.postedEntryId) warnings.push(`Versement #${p.paymentId} : ecriture maintenance #${p.postedEntryId} deja postee, elle sera contre-passee.`);
    const note = `[${REPRISE_MOTIF}] [maintenance/${p.costType}] ${p.description}${p.vendorName ? ` - ${p.vendorName}` : ""}`;
    actions.push({ kind: "reclass", payment: p, cashAccountId: cash, note });
  }
  for (const m of d.movements) {
    if (m.active && m.journalEntryId && !m.coverEntryId) {
      const cash = cashOf(m.paymentMethod);
      if (!cash) { warnings.push(`Mouvement #${m.movementId} : caisse reelle introuvable, ignore.`); continue; }
      actions.push({ kind: "cover", movement: m, cashAccountId: cash });
    } else if (m.active && !m.journalEntryId) {
      warnings.push(`Mouvement #${m.movementId} sans ecriture (en attente ?) : pas de couverture.`);
    } else if (!m.active && m.coverEntryId && !m.coverReversed) {
      actions.push({ kind: "uncover", movement: m });
    }
  }
  for (const c of d.cleanups) actions.push({ kind: "cleanup", cleanup: c });

  // Totaux et soldes projetes (centimes exacts).
  const t = new Map<number, { reclass: bigint; cover: bigint; uncover: bigint; rc: number; cc: number }>();
  const tot = (cur: number) => {
    if (!t.has(cur)) t.set(cur, { reclass: ZERO, cover: ZERO, uncover: ZERO, rc: 0, cc: 0 });
    return t.get(cur)!;
  };
  const delta = new Map<string, bigint>(); // `${account}:${currency}` -> debit - credit
  const add = (acc: number | null | undefined, cur: number, cents: bigint) => {
    if (acc == null) return;
    const k = `${acc}:${cur}`;
    delta.set(k, (delta.get(k) ?? ZERO) + cents);
  };
  const tr = d.fund?.treasuryId ?? null;
  const cp = d.fund?.counterpartId ?? null;
  for (const a of actions) {
    if (a.kind === "reclass") {
      const c = toCents(a.payment.amount);
      const cur = a.payment.currencyId as number;
      tot(cur).reclass += c; tot(cur).rc++;
      add(cp, cur, c); add(tr, cur, -c); // mouvement : D apport / C caisse maintenance
      add(tr, cur, c); add(a.cashAccountId, cur, -c); // couverture : D caisse maintenance / C caisse reelle
    } else if (a.kind === "cover") {
      const c = toCents(a.movement.amount);
      tot(a.movement.currencyId).cover += c; tot(a.movement.currencyId).cc++;
      add(tr, a.movement.currencyId, c); add(cashOf(a.movement.paymentMethod), a.movement.currencyId, -c);
    } else if (a.kind === "uncover") {
      const c = toCents(a.movement.amount);
      tot(a.movement.currencyId).uncover += c;
      add(tr, a.movement.currencyId, -c); add(cashOf(a.movement.paymentMethod), a.movement.currencyId, c);
    }
  }
  const before = new Map<string, bigint>();
  for (const b of d.balances) before.set(`${b.accountId}:${b.currencyId}`, toCents(b.debit) - toCents(b.credit));
  const label = (acc: number) =>
    acc === tr ? "Caisse maintenance" : acc === cp ? "Apport maintenance" : d.maintenanceExpenseIds.includes(acc) ? "Charge Maintenance" : "Caisse reelle";
  const accIds = [...new Set([tr, cp, ...Object.values(d.cashByMethod)].filter((x): x is number => x != null))];
  const curIds = [...new Set([...d.balances.filter((b) => accIds.includes(b.accountId)).map((b) => b.currencyId), ...t.keys()])].sort((a, b) => a - b);
  const balances: ReprisePlan["balances"] = [];
  for (const acc of accIds) {
    for (const cur of curIds) {
      const k = `${acc}:${cur}`;
      if (!before.has(k) && !delta.has(k)) continue;
      const b = before.get(k) ?? ZERO;
      balances.push({ accountId: acc, label: label(acc), currencyId: cur, code: code(cur), before: fromCents(b), after: fromCents(b + (delta.get(k) ?? ZERO)) });
    }
  }
  return {
    actions,
    warnings,
    totals: [...t.entries()].sort(([a], [b]) => a - b).map(([cur, v]) => ({
      currencyId: cur, code: code(cur), reclass: fromCents(v.reclass), cover: fromCents(v.cover), uncover: fromCents(v.uncover), reclassCount: v.rc, coverCount: v.cc,
    })),
    balances,
  };
}

// --------------------------------------------------------------------------- application (--apply)

export interface RepriseDeps {
  db: Database;
  funds: {
    recordMovement(tx: any, input: any): Promise<{ movement: { id: number; movementDate: string; currencyId: number; amount: string; journalEntryId: number | null }; idempotent: boolean }>;
    ensureOwnerMaintenanceFund(tx: any, ownerId: number, ownerName: string, orgId: number): Promise<any>;
    ensureFundAccounts(tx: any, fund: any): Promise<{ treasuryId: number; counterpartId: number }>;
  };
  ledger: {
    post(input: any, orgId: number, userId?: number): Promise<{ id: number; deferred?: boolean; idempotent?: boolean }>;
    reverse(entryId: number, reason: string, orgId: number, userId?: number): Promise<any>;
  };
  workflow: { reject(instanceId: number, comment: string | undefined, orgId: number, userId?: number): Promise<any> };
  log?: (msg: string) => void;
}

async function postCover(deps: RepriseDeps, d: RepriseData, fund: { id: number; name: string }, treasuryId: number, mv: { movementId: number; movementDate: string; currencyId: number; amount: string }, cashId: number, userId?: number) {
  const res = await deps.ledger.post(
    {
      date: mv.movementDate,
      reference: `FUND-${fund.id}-${mv.movementId}-CAISSE`,
      particulars: `Fonds ${fund.name} - couverture caisse reelle du mouvement #${mv.movementId} (${REPRISE_MOTIF})`.slice(0, 250),
      sourceModule: FUND_SOURCE_MODULE,
      relatedId: String(fund.id),
      currencyId: mv.currencyId,
      idempotencyKey: coverKey(mv.movementId),
      skipApprovalGate: true,
      lines: [
        { accountId: treasuryId, side: "DEBIT", amount: Number(mv.amount), description: "Caisse maintenance (couverture)" },
        { accountId: cashId, side: "CREDIT", amount: Number(mv.amount), description: "Sortie caisse reelle - maintenance proprietaire" },
      ],
    },
    d.orgId,
    userId,
  );
  if (!res?.id || res.deferred) throw new Error(`Couverture du mouvement #${mv.movementId} non comptabilisee.`);
  return Number(res.id);
}

async function cleanupApproval(deps: RepriseDeps, d: RepriseData, c: { paymentId: number; relatedId: string; pendingIds: number[]; postedEntryId: number | null; workflowInstanceIds: number[] }, userId?: number) {
  const why = `${REPRISE_MOTIF} : versement #${c.paymentId} comptabilise directement au compte maintenance`.slice(0, 200);
  if (c.postedEntryId) await deps.ledger.reverse(c.postedEntryId, why, d.orgId, userId);
  for (const id of c.workflowInstanceIds) await deps.workflow.reject(id, why, d.orgId, userId);
  if (c.pendingIds.length) {
    await deps.db
      .update(ledgerPendingEntries)
      .set({ status: "cancelled" })
      .where(and(eq(ledgerPendingEntries.organizationId, d.orgId), inArray(ledgerPendingEntries.id, c.pendingIds), eq(ledgerPendingEntries.status, "pending")));
  }
}

export async function applyReprisePlan(deps: RepriseDeps, d: RepriseData, plan: ReprisePlan, userId?: number) {
  const log = deps.log ?? (() => undefined);
  const { realEstatePropertyFunds } = await import("../database/schema");
  let fund = d.fund;
  if (!fund) {
    const created = await deps.db.transaction((tx) => deps.funds.ensureOwnerMaintenanceFund(tx, d.ownerId, d.ownerName, d.orgId));
    fund = { id: Number(created.id), name: String(created.name), treasuryId: Number(created.treasurySubAccountId), counterpartId: Number(created.counterpartSubAccountId) };
  }
  if (!fund.treasuryId || !fund.counterpartId) {
    const [row] = await deps.db.select().from(realEstatePropertyFunds).where(eq(realEstatePropertyFunds.id, fund.id)).limit(1);
    const acc = await deps.db.transaction((tx) => deps.funds.ensureFundAccounts(tx, row));
    fund = { ...fund, treasuryId: acc.treasuryId, counterpartId: acc.counterpartId };
  }
  const f = fund as { id: number; name: string; treasuryId: number; counterpartId: number };
  const done = { reclass: 0, cover: 0, uncover: 0, cleanup: 0 };

  for (const a of plan.actions) {
    if (a.kind === "reclass") {
      const p = a.payment;
      const res = await deps.db.transaction(async (tx) => {
        const r = await deps.funds.recordMovement(tx, {
          fundId: f.id,
          orgId: d.orgId,
          direction: "debit",
          amount: p.amount,
          currencyId: p.currencyId,
          movementDate: p.date,
          sourceType: "maintenance_payment",
          sourceId: p.paymentId,
          propertyId: p.propertyId,
          paymentMethod: p.paymentMethod,
          note: a.note,
          userId: userId ?? null,
        });
        await tx
          .update(realEstateMaintenanceCostPayments)
          .set({ sourceFundId: f.id, sourceKind: "fund", updatedAt: sql`CURRENT_TIMESTAMP` } as any)
          .where(and(
            eq(realEstateMaintenanceCostPayments.id, p.paymentId),
            eq(realEstateMaintenanceCostPayments.organizationId, d.orgId),
            sql`${realEstateMaintenanceCostPayments.sourceFundId} IS NULL`,
          ));
        return r;
      });
      if (!res.movement.journalEntryId) throw new Error(`Mouvement #${res.movement.id} (versement #${p.paymentId}) sans ecriture : arret.`);
      await postCover(deps, d, f, f.treasuryId, { movementId: Number(res.movement.id), movementDate: String(res.movement.movementDate).slice(0, 10), currencyId: Number(res.movement.currencyId), amount: String(res.movement.amount) }, a.cashAccountId, userId);
      await cleanupApproval(deps, d, p, userId);
      done.reclass++;
      log(`reclasse versement #${p.paymentId} -> mouvement #${res.movement.id}`);
    } else if (a.kind === "cover") {
      await postCover(deps, d, f, f.treasuryId, a.movement, a.cashAccountId, userId);
      done.cover++;
      log(`couverture mouvement #${a.movement.movementId}`);
    } else if (a.kind === "uncover") {
      await deps.ledger.reverse(a.movement.coverEntryId as number, `Mouvement fonds #${a.movement.movementId} annule : couverture caisse contre-passee`, d.orgId, userId);
      done.uncover++;
      log(`couverture contre-passee mouvement #${a.movement.movementId}`);
    } else {
      await cleanupApproval(deps, d, a.cleanup, userId);
      done.cleanup++;
      log(`approbation nettoyee versement #${a.cleanup.paymentId}`);
    }
  }
  return done;
}

// --------------------------------------------------------------------------- CLI

export function formatPlan(d: RepriseData, plan: ReprisePlan, apply: boolean): string {
  const out: string[] = [];
  const code = (id: number | null) => (id == null ? "?" : d.currencyCodes[id] ?? `#${id}`);
  out.push(`=== Reprise compte maintenance - org ${d.orgId} - proprietaire ${d.ownerId} (${d.ownerName}) - ${apply ? "APPLY" : "DRY-RUN"} ===`);
  out.push(`Fonds: ${d.fund ? `#${d.fund.id} ${d.fund.name} (caisse maint. ${d.fund.treasuryId}, apport ${d.fund.counterpartId})` : "absent"} ; caisse reelle: ${JSON.stringify(d.cashByMethod)}`);
  for (const a of plan.actions) {
    if (a.kind === "reclass") {
      const p = a.payment;
      out.push(`RECLASSE vers.#${p.paymentId} ${p.date} (${p.dateSource}) ${p.amount} ${code(p.currencyId)} : D ${d.fund?.counterpartId ?? "130?"} Apport / C ${d.fund?.treasuryId ?? "129?"} Caisse maint. + couverture D ${d.fund?.treasuryId ?? "129?"} / C ${a.cashAccountId} ; annule attente ${JSON.stringify(p.pendingIds)} wf ${JSON.stringify(p.workflowInstanceIds)}`);
    } else if (a.kind === "cover") {
      const m = a.movement;
      out.push(`COUVERTURE mvt#${m.movementId} (vers.#${m.paymentId ?? "-"}) ${m.movementDate} ${m.amount} ${code(m.currencyId)} : D ${d.fund?.treasuryId} Caisse maint. / C ${a.cashAccountId}`);
    } else if (a.kind === "uncover") {
      out.push(`CONTRE-PASSE couverture #${a.movement.coverEntryId} (mvt#${a.movement.movementId} annule)`);
    } else {
      out.push(`NETTOYAGE approbation vers.#${a.cleanup.paymentId} attente ${JSON.stringify(a.cleanup.pendingIds)} wf ${JSON.stringify(a.cleanup.workflowInstanceIds)}`);
    }
  }
  out.push("--- Totaux par devise ---");
  for (const t of plan.totals) out.push(`${t.code}: reprise ${t.reclass} (${t.reclassCount} vers.), couverture seule ${t.cover} (${t.coverCount} mvt), contre-passe ${t.uncover}`);
  out.push("--- Soldes grand livre (debit - credit) avant -> apres ---");
  for (const b of plan.balances) out.push(`${b.accountId} ${b.label} ${b.code}: ${b.before} -> ${b.after}`);
  if (plan.warnings.length) {
    out.push("--- Avertissements ---");
    for (const w of plan.warnings) out.push(w);
  }
  return out.join("\n");
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  const orgId = Number(arg("org"));
  const ownerId = Number(arg("owner"));
  const apply = argv.includes("--apply");
  const forcedCash = arg("cash-account") ? Number(arg("cash-account")) : null;
  const userId = arg("user") ? Number(arg("user")) : undefined;
  if (!(orgId > 0) || !(ownerId > 0)) throw new Error("Parametres requis : --org=<id> --owner=<id> [--apply] [--cash-account=<id>] [--user=<id>]");
  const { db, connection } = await import("../database/seed.db");
  try {
    const data = await loadRepriseData(db as Database, orgId, ownerId, forcedCash);
    const plan = buildReprisePlan(data);
    console.log(formatPlan(data, plan, apply));
    if (!apply) {
      console.log("\nDRY-RUN : aucune ecriture. Relancer avec --apply pour appliquer.");
      return;
    }
    const { LedgerService } = await import("../ledger/ledger.service");
    const { FundsService } = await import("./funds.service");
    const { WorkflowService } = await import("../workflow/workflow.service");
    const ledger = new LedgerService(db as Database);
    const funds = new FundsService(db as Database, ledger);
    const workflow = new WorkflowService(db as Database, ledger);
    const done = await applyReprisePlan({ db: db as Database, funds: funds as any, ledger: ledger as any, workflow, log: (m) => console.log(m) }, data, plan, userId);
    console.log(`\nAPPLY termine : ${JSON.stringify(done)}`);
    const after = buildReprisePlan(await loadRepriseData(db as Database, orgId, ownerId, forcedCash));
    console.log(`Actions restantes apres apply : ${after.actions.length}`);
  } finally {
    await connection.end();
  }
}

if ((require.main === module || require.main === undefined) && !process.env.JEST_WORKER_ID) {
  main().catch((e) => {
    console.error(`ERREUR : ${(e as Error).message}`);
    process.exit(1);
  });
}
