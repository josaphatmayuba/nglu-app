// Syndic mensuel par bail : calculs purs en CENTIMES entiers (aucun flottant, aucun arrondi).
// Le syndic est l argent des locataires tenu pour le batiment : jamais du loyer, jamais un revenu.
import { BadRequestException } from "@nestjs/common";
import { fromCents, toCents } from "../real-estate-funds/fund-money";

export const LEASE_FEE_KINDS = ["syndic", "other"] as const;
export type LeaseFeeKind = (typeof LEASE_FEE_KINDS)[number];

export interface SyndicFeeRow {
  id: number;
  amount: string | number;
  frequency: string;
  startDate: string;
  endDate: string | null;
  fundId: number | null;
  currencyId: number | null;
}

export interface SyndicPaidRow {
  leaseFeeId: number;
  dueDate: string;
  amountPaid: string | number;
}

export interface SyndicDue {
  feeId: number;
  fundId: number | null;
  month: string; // YYYY-MM
  dueDate: string; // YYYY-MM-DD
  dueCents: number;
  paidCents: number;
  remainingCents: number;
}

export interface RentDueInput {
  periodStart: string | null;
  remainingCents: number;
}

export interface SyndicAllocation {
  feeId: number;
  fundId: number | null;
  month: string;
  dueDate: string;
  dueCents: number;
  cents: number;
}

/** Montant -> centimes (Number). Refuse plus de 2 decimales ou un negatif. */
export function cents(v: number | string | null | undefined, label = "Montant"): number {
  let c: bigint;
  try {
    c = toCents(v ?? 0);
  } catch {
    throw new SyndicError("INVALID_AMOUNT", `${label} invalide (2 decimales maximum).`);
  }
  if (c < BigInt(0)) throw new SyndicError("INVALID_AMOUNT", `${label} negatif.`);
  return Number(c);
}

export function money(c: number): string {
  return fromCents(BigInt(c));
}

/** Erreur metier syndic = 400 { code, message } (utilisable telle quelle par les services). */
export class SyndicError extends BadRequestException {
  constructor(readonly code: string, message: string) {
    super({ code, message });
  }
}

const monthOf = (d: string) => String(d).slice(0, 7);

function nextMonth(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
}

function dueDateFor(month: string, day: number): string {
  const [y, mo] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return `${month}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/**
 * Echeances syndic mensuelles : du mois de debut (max frais/bail) au mois de fin (min frais/bail/asOf),
 * un mois est du des que son 1er jour est <= asOf. Jour d echeance = jour de debut du frais.
 */
export function buildSyndicDues(
  fees: SyndicFeeRow[],
  paid: SyndicPaidRow[],
  opts: { asOf: string; leaseStart?: string | null; leaseEnd?: string | null },
): SyndicDue[] {
  const paidMap = new Map<string, number>();
  for (const p of paid) {
    const k = `${Number(p.leaseFeeId)}|${monthOf(p.dueDate)}`;
    paidMap.set(k, (paidMap.get(k) ?? 0) + cents(p.amountPaid));
  }
  const out: SyndicDue[] = [];
  const asOfMonth = monthOf(opts.asOf);
  for (const f of fees) {
    if (f.frequency !== "monthly") continue;
    const start = [String(f.startDate).slice(0, 10), opts.leaseStart ? String(opts.leaseStart).slice(0, 10) : ""].sort().pop()!;
    const ends = [f.endDate, opts.leaseEnd].filter((x): x is string => !!x).map((x) => String(x).slice(0, 10));
    const endMonth = [asOfMonth, ...ends.map(monthOf)].sort()[0];
    const day = Number(String(f.startDate).slice(8, 10)) || 1;
    const dueC = cents(f.amount, "Montant du frais");
    for (let m = monthOf(start); m <= endMonth; m = nextMonth(m)) {
      const paidC = paidMap.get(`${f.id}|${m}`) ?? 0;
      out.push({
        feeId: f.id,
        fundId: f.fundId == null ? null : Number(f.fundId),
        month: m,
        dueDate: dueDateFor(m, day),
        dueCents: dueC,
        paidCents: paidC,
        remainingCents: Math.max(0, dueC - paidC),
      });
    }
  }
  return out.sort((a, b) => (a.month === b.month ? a.feeId - b.feeId : a.month < b.month ? -1 : 1));
}

/** Impute un montant syndic sur les echeances, la plus ancienne d abord. Refus si > syndic restant du. */
export function allocateSyndic(dues: SyndicDue[], amountCents: number, feeId?: number | null): SyndicAllocation[] {
  if (amountCents <= 0) return [];
  const pool = dues.filter((d) => d.remainingCents > 0 && (feeId == null || d.feeId === feeId));
  const total = pool.reduce((s, d) => s + d.remainingCents, 0);
  if (amountCents > total) {
    throw new SyndicError("SYNDIC_EXCEEDS_DUE", `Le montant syndic (${money(amountCents)}) depasse le syndic restant du (${money(total)}).`);
  }
  let left = amountCents;
  const out: SyndicAllocation[] = [];
  for (const d of pool) {
    if (left <= 0) break;
    const take = Math.min(left, d.remainingCents);
    out.push({ feeId: d.feeId, fundId: d.fundId, month: d.month, dueDate: d.dueDate, dueCents: d.dueCents, cents: take });
    left -= take;
  }
  return out;
}

/**
 * Proposition de repartition d un encaissement : mois le plus ancien d abord ; dans un mois,
 * loyer puis syndic. Le surplus au-dela de toutes les echeances reste du loyer (avance).
 */
export function planSyndicSplit(input: { totalCents: number; rentDues: RentDueInput[]; syndicDues: SyndicDue[] }) {
  const months = new Set<string>();
  for (const r of input.rentDues) if (r.remainingCents > 0) months.add(r.periodStart ? monthOf(r.periodStart) : "0000-00");
  for (const s of input.syndicDues) if (s.remainingCents > 0) months.add(s.month);
  let left = input.totalCents;
  let syndicCents = 0;
  for (const m of [...months].sort()) {
    if (left <= 0) break;
    const rentHere = input.rentDues
      .filter((r) => r.remainingCents > 0 && (r.periodStart ? monthOf(r.periodStart) : "0000-00") === m)
      .reduce((s, r) => s + r.remainingCents, 0);
    left -= Math.min(left, rentHere);
    if (left <= 0) break;
    const synHere = input.syndicDues.filter((s) => s.month === m).reduce((s, d) => s + d.remainingCents, 0);
    const take = Math.min(left, synHere);
    syndicCents += take;
    left -= take;
  }
  return {
    syndicCents,
    rentCents: input.totalCents - syndicCents,
    allocations: allocateSyndic(input.syndicDues, syndicCents),
  };
}
