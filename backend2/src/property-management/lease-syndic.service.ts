import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import {
  currencies,
  realEstateFundMovements,
  realEstateLeaseFeePayments,
  realEstateLeaseFees,
  realEstateLeases,
} from "../database/schema";
import type { Database } from "../database/types";
import { FundsService, type FundDb } from "../real-estate-funds/funds.service";
import {
  allocateSyndic,
  buildSyndicDues,
  cents,
  money,
  type SyndicAllocation,
  type SyndicDue,
} from "./lease-syndic";

export interface CreateLeaseFeeInput {
  kind?: "syndic" | "other";
  name?: string;
  amount: number | string;
  currencyId?: number | null;
  frequency?: string;
  startDate?: string | null;
  endDate?: string | null;
  fundId?: number | null;
}

export interface UpdateLeaseFeeInput {
  name?: string;
  amount?: number | string;
  startDate?: string;
  endDate?: string | null;
  isActive?: boolean;
}

export interface RecordSyndicInput {
  lease: { id: number; propertyId: number; currencyId?: number | null };
  orgId: number;
  allocations: SyndicAllocation[];
  currencyId: number;
  date: string;
  method?: string | null;
  /** Paiement de loyer porteur (part loyer) : cle d idempotence tenant_syndic:<id>. */
  rentPaymentId?: number | null;
  /** Declaration du gestionnaire syndic approuvee : cle d idempotence declaration_syndic:<id> (sans paiement de loyer). */
  declarationId?: number | null;
  userId?: number | null;
  note?: string | null;
  /** Encaissement syndic seul au guichet (sans paiement de loyer) : sourceType counter_syndic:<1re ligne>. */
  counter?: boolean;
  /** Argent ne venant pas directement du locataire (caution, retenue) : voir RecordMovementInput.fundingLines. */
  fundingLines?: { debitAccountId: number; creditAccountId: number; debitLabel?: string; creditLabel?: string } | null;
}

const FEE_FREQUENCIES = ["monthly", "quarterly", "semiannual", "annual", "one_time"];

/**
 * Frais de bail (dont le syndic mensuel) et part syndic des encaissements.
 * Le syndic n est jamais du loyer : il ne va ni dans real_estate_rent_payments, ni en revenu de l org,
 * mais dans real_estate_lease_fee_payments + un mouvement credit du fonds syndic du batiment
 * (ecriture debit caisse du fonds / credit passif Fonds syndic).
 */
@Injectable()
export class LeaseSyndicService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Optional() private readonly funds?: FundsService,
  ) {}

  private wrap<T>(fn: () => T): T {
    return fn(); // SyndicError est deja une 400 { code, message }
  }

  private async loadLease(leaseId: number, orgId: number) {
    const [lease] = await this.db
      .select()
      .from(realEstateLeases)
      .where(and(eq(realEstateLeases.id, leaseId), eq(realEstateLeases.organizationId, orgId)))
      .limit(1);
    if (!lease) throw new NotFoundException("Lease not found.");
    return lease;
  }

  private async currencyOf(currencyId: number | null | undefined) {
    if (!currencyId) return null;
    const [c] = await this.db
      .select({ id: currencies.id, code: currencies.currencyCode, symbol: currencies.currencySymbol })
      .from(currencies)
      .where(eq(currencies.id, currencyId))
      .limit(1);
    return c ?? null;
  }

  private requireFunds(): FundsService {
    if (!this.funds) throw new BadRequestException("Fonds syndic indisponible.");
    return this.funds;
  }

  // ------------------------------------------------------------------ frais

  async listFees(leaseId: number, orgId: number) {
    await this.loadLease(leaseId, orgId);
    return this.db
      .select()
      .from(realEstateLeaseFees)
      .where(and(eq(realEstateLeaseFees.leaseId, leaseId), eq(realEstateLeaseFees.organizationId, orgId)))
      .orderBy(asc(realEstateLeaseFees.id));
  }

  async createFee(leaseId: number, input: CreateLeaseFeeInput, orgId: number, userId?: number | null) {
    const lease = await this.loadLease(leaseId, orgId);
    const kind = input.kind ?? "other";
    const amountC = this.wrap(() => cents(input.amount, "Montant du frais"));
    if (amountC <= 0) throw new BadRequestException("Le montant du frais doit etre strictement positif.");
    const currencyId = input.currencyId ?? lease.currencyId ?? null;
    if (!currencyId) throw new BadRequestException("La devise du frais est obligatoire (aucune devise sur le bail).");
    const frequency = input.frequency ?? "monthly";
    if (!FEE_FREQUENCIES.includes(frequency)) throw new BadRequestException("Frequence invalide.");
    const startDate = String(input.startDate ?? lease.startDate).slice(0, 10);
    const endDate = input.endDate ? String(input.endDate).slice(0, 10) : null;
    if (endDate && endDate < startDate) throw new BadRequestException("La date de fin precede la date de debut.");
    let fundId: number | null = null;
    if (kind === "syndic") {
      if (frequency !== "monthly") throw new BadRequestException("Le syndic est un frais mensuel.");
      if (lease.currencyId && Number(currencyId) !== Number(lease.currencyId)) {
        throw new BadRequestException("Le syndic doit etre dans la devise du bail.");
      }
      const active = await this.db
        .select({ id: realEstateLeaseFees.id })
        .from(realEstateLeaseFees)
        .where(and(
          eq(realEstateLeaseFees.leaseId, leaseId),
          eq(realEstateLeaseFees.organizationId, orgId),
          eq(realEstateLeaseFees.kind, "syndic"),
          eq(realEstateLeaseFees.isActive, 1),
        ))
        .limit(1);
      if (active.length) throw new ConflictException("Ce bail a deja un syndic actif : modifiez-le ou desactivez-le d abord.");
      const fund = await this.requireFunds().fundForProperty(Number(lease.propertyId), orgId, input.fundId ?? null);
      fundId = Number(fund.id);
    } else if (input.fundId != null) {
      const fund = await this.requireFunds().fundForProperty(Number(lease.propertyId), orgId, input.fundId);
      fundId = Number(fund.id);
    }
    const name = (input.name ?? "").trim() || (kind === "syndic" ? "Syndic" : "");
    if (!name) throw new BadRequestException("Nom du frais obligatoire.");
    const [res] = await this.db.insert(realEstateLeaseFees).values({
      organizationId: orgId,
      leaseId,
      name: name.slice(0, 255),
      kind,
      amount: money(amountC),
      currencyId,
      frequency,
      startDate,
      endDate,
      fundId,
      isActive: 1,
      createdBy: userId ?? null,
    } as any);
    const id = Number((res as any).insertId);
    const [row] = await this.db.select().from(realEstateLeaseFees).where(eq(realEstateLeaseFees.id, id)).limit(1);
    return row;
  }

  /** Modification : nom/fin/desactivation libres ; montant/debut figes des qu un paiement actif existe. */
  async updateFee(leaseId: number, feeId: number, input: UpdateLeaseFeeInput, orgId: number) {
    const [fee] = await this.db
      .select()
      .from(realEstateLeaseFees)
      .where(and(eq(realEstateLeaseFees.id, feeId), eq(realEstateLeaseFees.leaseId, leaseId), eq(realEstateLeaseFees.organizationId, orgId)))
      .limit(1);
    if (!fee) throw new NotFoundException("Frais introuvable.");
    const set: Record<string, unknown> = {};
    if (input.name !== undefined) {
      const n = input.name.trim();
      if (!n) throw new BadRequestException("Nom du frais obligatoire.");
      set.name = n.slice(0, 255);
    }
    if (input.amount !== undefined || input.startDate !== undefined) {
      const [paid] = await this.db
        .select({ id: realEstateLeaseFeePayments.id })
        .from(realEstateLeaseFeePayments)
        .where(and(
          eq(realEstateLeaseFeePayments.leaseFeeId, feeId),
          eq(realEstateLeaseFeePayments.organizationId, orgId),
          ne(realEstateLeaseFeePayments.status, "voided"),
        ))
        .limit(1);
      if (paid) {
        throw new BadRequestException("Des paiements existent sur ce frais : fixez une date de fin puis creez un nouveau frais au nouveau montant.");
      }
      if (input.amount !== undefined) {
        const c = this.wrap(() => cents(input.amount, "Montant du frais"));
        if (c <= 0) throw new BadRequestException("Le montant du frais doit etre strictement positif.");
        set.amount = money(c);
      }
      if (input.startDate !== undefined) set.startDate = String(input.startDate).slice(0, 10);
    }
    if (input.endDate !== undefined) set.endDate = input.endDate ? String(input.endDate).slice(0, 10) : null;
    const start = String((set.startDate as string) ?? fee.startDate).slice(0, 10);
    const end = (set.endDate !== undefined ? set.endDate : fee.endDate) as string | null;
    if (end && String(end).slice(0, 10) < start) throw new BadRequestException("La date de fin precede la date de debut.");
    if (input.isActive !== undefined) set.isActive = input.isActive ? 1 : 0;
    if (Object.keys(set).length) {
      await this.db
        .update(realEstateLeaseFees)
        .set(set as any)
        .where(and(eq(realEstateLeaseFees.id, feeId), eq(realEstateLeaseFees.organizationId, orgId)));
    }
    const [row] = await this.db.select().from(realEstateLeaseFees).where(eq(realEstateLeaseFees.id, feeId)).limit(1);
    return row;
  }

  // ------------------------------------------------------------ echeances

  /** Syndic du bail (frais kind=syndic actifs) + echeances mensuelles jusqu a asOf. null = pas de syndic. */
  async syndicContext(lease: any, orgId: number, asOf: string, executor: FundDb = this.db) {
    const fees = await executor
      .select()
      .from(realEstateLeaseFees)
      .where(and(
        eq(realEstateLeaseFees.leaseId, Number(lease.id)),
        eq(realEstateLeaseFees.organizationId, orgId),
        eq(realEstateLeaseFees.kind, "syndic"),
        eq(realEstateLeaseFees.isActive, 1),
      ))
      .orderBy(asc(realEstateLeaseFees.id));
    if (!fees.length) return null;
    const feeIds = fees.map((f) => Number(f.id));
    const paid = await executor
      .select({
        leaseFeeId: realEstateLeaseFeePayments.leaseFeeId,
        dueDate: realEstateLeaseFeePayments.dueDate,
        amountPaid: realEstateLeaseFeePayments.amountPaid,
      })
      .from(realEstateLeaseFeePayments)
      .where(and(
        inArray(realEstateLeaseFeePayments.leaseFeeId, feeIds),
        eq(realEstateLeaseFeePayments.organizationId, orgId),
        ne(realEstateLeaseFeePayments.status, "voided"),
      ));
    const leaseEnd = lease.status === "ended" ? (lease.terminationDate ?? lease.endDate ?? null) : null;
    const dues = this.wrap(() =>
      buildSyndicDues(
        fees.map((f) => ({
          id: Number(f.id),
          amount: f.amount,
          frequency: f.frequency,
          startDate: String(f.startDate),
          endDate: f.endDate ? String(f.endDate) : null,
          fundId: f.fundId == null ? null : Number(f.fundId),
          currencyId: f.currencyId == null ? null : Number(f.currencyId),
        })),
        paid.map((p) => ({ leaseFeeId: Number(p.leaseFeeId), dueDate: String(p.dueDate), amountPaid: p.amountPaid })),
        { asOf: String(asOf).slice(0, 10), leaseStart: lease.startDate ? String(lease.startDate) : null, leaseEnd: leaseEnd ? String(leaseEnd) : null },
      ),
    );
    const currencyId = Number(fees[0].currencyId ?? lease.currencyId ?? 0) || null;
    return { fees, dues, currencyId };
  }

  async feeDues(leaseId: number, orgId: number, asOf?: string) {
    const lease = await this.loadLease(leaseId, orgId);
    if (asOf && !/^\d{4}-\d{2}-\d{2}/.test(String(asOf))) throw new BadRequestException("asOf invalide (AAAA-MM-JJ).");
    const day = (asOf ? String(asOf) : new Date().toISOString()).slice(0, 10);
    const ctx = await this.syndicContext(lease, orgId, day);
    if (!ctx) return { leaseId, hasSyndic: false, asOf: day, currency: null, dues: [], totalDue: "0.00", totalPaid: "0.00", totalRemaining: "0.00" };
    const cur = await this.currencyOf(ctx.currencyId);
    const sum = (k: keyof SyndicDue) => money(ctx.dues.reduce((s, d) => s + (d[k] as number), 0));
    return {
      leaseId,
      hasSyndic: true,
      asOf: day,
      currency: cur ? { id: Number(cur.id), code: cur.code, symbol: cur.symbol } : null,
      dues: ctx.dues.map((d) => ({
        feeId: d.feeId,
        fundId: d.fundId,
        month: d.month,
        dueDate: d.dueDate,
        amountDue: money(d.dueCents),
        amountPaid: money(d.paidCents),
        remaining: money(d.remainingCents),
      })),
      totalDue: sum("dueCents"),
      totalPaid: sum("paidCents"),
      totalRemaining: sum("remainingCents"),
    };
  }

  /** Imputation d un montant syndic (centimes) sur les echeances ; 400 si > syndic restant du. */
  planAllocation(dues: SyndicDue[], amountCents: number, feeId?: number | null) {
    return this.wrap(() => allocateSyndic(dues, amountCents, feeId));
  }

  /**
   * Ecrit la part syndic DANS la transaction tx : lignes real_estate_lease_fee_payments + mouvement credit
   * du fonds (sourceType tenant_syndic:<rentPaymentId> ou deposit_syndic:<1re ligne>). Un rejeu sur la
   * meme cle leve 409 (la transaction est annulee, aucune ligne en double).
   */
  async recordSyndicPart(tx: FundDb, input: RecordSyndicInput) {
    const funds = this.requireFunds();
    const allocs = input.allocations.filter((a) => a.cents > 0);
    if (!allocs.length) return null;
    const fundIds = [...new Set(allocs.map((a) => a.fundId))];
    if (fundIds.length !== 1 || fundIds[0] == null) {
      throw new BadRequestException("Le syndic de ce bail n est pas rattache a un fonds unique.");
    }
    const fundId = Number(fundIds[0]);
    const totalC = allocs.reduce((s, a) => s + a.cents, 0);
    const day = String(input.date).slice(0, 10);
    const ids: number[] = [];
    for (const a of allocs) {
      const [res] = await tx.insert(realEstateLeaseFeePayments).values({
        organizationId: input.orgId,
        leaseFeeId: a.feeId,
        dueDate: a.dueDate,
        periodLabel: a.month,
        amountDue: money(a.dueCents),
        amountPaid: money(a.cents),
        paidAt: day,
        paymentMethod: input.method ?? null,
        rentPaymentId: input.rentPaymentId ?? null,
        status: a.cents >= a.dueCents ? "paid" : "partially_paid",
        createdBy: input.userId ?? null,
      } as any);
      ids.push(Number((res as any).insertId));
    }
    const sourceType = input.rentPaymentId ? "tenant_syndic" : input.declarationId ? "declaration_syndic" : input.counter ? "counter_syndic" : "deposit_syndic";
    const sourceId = input.rentPaymentId ? Number(input.rentPaymentId) : input.declarationId ? Number(input.declarationId) : ids[0];
    const months = [...new Set(allocs.map((a) => a.month))].join(", ");
    const res = await funds.recordMovement(tx, {
      fundId,
      orgId: input.orgId,
      direction: "credit",
      amount: money(totalC),
      currencyId: input.currencyId,
      movementDate: day,
      sourceType,
      sourceId,
      propertyId: Number(input.lease.propertyId),
      paymentMethod: input.method ?? null,
      note: (input.note ?? `Syndic bail ${input.lease.id} (${months})`).slice(0, 500),
      // Libelle metier de l ecriture (sans numero de bail) : "Syndic <bien> – Part syndic <mois>".
      label: input.note ?? (months ? `Part syndic ${months}` : null),
      userId: input.userId ?? null,
      fundingLines: input.fundingLines ?? null,
    });
    if (res.idempotent) throw new ConflictException("Part syndic deja enregistree pour cette operation.");
    const movementId = Number(res.movement.id);
    await tx
      .update(realEstateLeaseFeePayments)
      .set({ fundMovementId: movementId, journalEntryId: res.movement.journalEntryId ?? null } as any)
      .where(and(inArray(realEstateLeaseFeePayments.id, ids), eq(realEstateLeaseFeePayments.organizationId, input.orgId)));
    return { feePaymentIds: ids, fundId, movementId, amount: money(totalC), sourceType, sourceId };
  }

  /**
   * Annule la part syndic liee a un paiement de loyer : mouvement du fonds annule (contre-passe)
   * puis lignes de frais en voided. Retourne le montant syndic annule (centimes).
   */
  async voidForRentPayment(rentPaymentId: number, reason: string, orgId: number, userId?: number | null) {
    const rows = await this.db
      .select()
      .from(realEstateLeaseFeePayments)
      .where(and(
        eq(realEstateLeaseFeePayments.rentPaymentId, rentPaymentId),
        eq(realEstateLeaseFeePayments.organizationId, orgId),
        ne(realEstateLeaseFeePayments.status, "voided"),
      ));
    if (!rows.length) return { voided: 0, cents: 0 };
    const mvIds = [...new Set(rows.map((r) => r.fundMovementId).filter((x): x is number => x != null).map(Number))];
    if (mvIds.length) {
      const mvs = await this.db
        .select({ sourceType: realEstateFundMovements.sourceType, sourceId: realEstateFundMovements.sourceId })
        .from(realEstateFundMovements)
        .where(and(inArray(realEstateFundMovements.id, mvIds), eq(realEstateFundMovements.organizationId, orgId)));
      for (const mv of mvs) {
        if (mv.sourceId != null) await this.requireFunds().voidBySource(mv.sourceType, Number(mv.sourceId), reason, orgId, userId ?? null);
      }
    }
    await this.db
      .update(realEstateLeaseFeePayments)
      .set({ status: "voided" } as any)
      .where(and(
        inArray(realEstateLeaseFeePayments.id, rows.map((r) => Number(r.id))),
        eq(realEstateLeaseFeePayments.organizationId, orgId),
      ));
    return { voided: rows.length, cents: rows.reduce((s, r) => s + cents(r.amountPaid), 0) };
  }

  /**
   * Encaissement « syndic seul » au guichet : part syndic uniquement (aucune ligne de loyer, rien en revenu,
   * rien chez le proprietaire). Idempotent : un rejeu identique (meme bail, date, montant, auteur) dans les
   * 2 minutes renvoie l encaissement deja enregistre au lieu d en creer un second.
   */
  async recordCounterPayment(input: Omit<RecordSyndicInput, "rentPaymentId" | "declarationId" | "counter">) {
    const allocs = input.allocations.filter((a) => a.cents > 0);
    if (!allocs.length) throw new BadRequestException("Montant syndic invalide.");
    const totalC = allocs.reduce((s, a) => s + a.cents, 0);
    const day = String(input.date).slice(0, 10);
    const feeIds = [...new Set(allocs.map((a) => a.feeId))];
    const recent = await this.db
      .select()
      .from(realEstateLeaseFeePayments)
      .where(and(
        inArray(realEstateLeaseFeePayments.leaseFeeId, feeIds),
        eq(realEstateLeaseFeePayments.organizationId, input.orgId),
        isNull(realEstateLeaseFeePayments.rentPaymentId),
        ne(realEstateLeaseFeePayments.status, "voided"),
        eq(realEstateLeaseFeePayments.paidAt, day),
        input.userId != null ? eq(realEstateLeaseFeePayments.createdBy, input.userId) : isNull(realEstateLeaseFeePayments.createdBy),
        sql`${realEstateLeaseFeePayments.createdAt} >= DATE_SUB(NOW(), INTERVAL 2 MINUTE)`,
      ));
    const byMovement = new Map<number, typeof recent>();
    for (const r of recent) {
      if (r.fundMovementId == null) continue;
      const k = Number(r.fundMovementId);
      byMovement.set(k, [...(byMovement.get(k) ?? []), r]);
    }
    for (const [movementId, rows] of byMovement) {
      if (rows.reduce((s, r) => s + cents(r.amountPaid), 0) === totalC) {
        return { feePaymentIds: rows.map((r) => Number(r.id)), fundId: null as number | null, movementId, amount: money(totalC), sourceType: "counter_syndic", sourceId: Number(rows[0].id), idempotent: true };
      }
    }
    const res = await this.db.transaction((tx) => this.recordSyndicPart(tx, { ...input, counter: true }));
    return res ? { ...res, idempotent: false } : null;
  }

  /**
   * Annule (soft) un encaissement syndic seul : mouvement du fonds contre-passe puis lignes de frais voided.
   * Refuse un syndic lie a un paiement de loyer (a annuler via le paiement) ou deja annule.
   */
  async voidCounterPayment(feePaymentId: number, reason: string, orgId: number, userId?: number | null) {
    if (!reason || !reason.trim()) throw new BadRequestException("Un motif d annulation est obligatoire.");
    const [row] = await this.db
      .select()
      .from(realEstateLeaseFeePayments)
      .where(and(eq(realEstateLeaseFeePayments.id, feePaymentId), eq(realEstateLeaseFeePayments.organizationId, orgId)))
      .limit(1);
    if (!row) throw new NotFoundException("Encaissement syndic introuvable.");
    if (row.status === "voided") throw new ConflictException("Encaissement syndic deja annule.");
    if (row.rentPaymentId != null) throw new BadRequestException("Ce syndic est lie a un paiement de loyer : annulez le paiement de loyer.");
    if (row.fundMovementId == null) throw new BadRequestException("Encaissement syndic sans mouvement de fonds.");
    const [mv] = await this.db
      .select({ sourceType: realEstateFundMovements.sourceType, sourceId: realEstateFundMovements.sourceId })
      .from(realEstateFundMovements)
      .where(and(eq(realEstateFundMovements.id, Number(row.fundMovementId)), eq(realEstateFundMovements.organizationId, orgId)))
      .limit(1);
    if (!mv || mv.sourceType !== "counter_syndic" || mv.sourceId == null) {
      throw new BadRequestException("Ce n est pas un encaissement syndic seul.");
    }
    const siblings = await this.db
      .select({ id: realEstateLeaseFeePayments.id, amountPaid: realEstateLeaseFeePayments.amountPaid })
      .from(realEstateLeaseFeePayments)
      .where(and(
        eq(realEstateLeaseFeePayments.fundMovementId, Number(row.fundMovementId)),
        eq(realEstateLeaseFeePayments.organizationId, orgId),
        ne(realEstateLeaseFeePayments.status, "voided"),
      ));
    await this.requireFunds().voidBySource("counter_syndic", Number(mv.sourceId), `Annulation encaissement syndic #${feePaymentId} - ${reason.trim()}`, orgId, userId ?? null);
    await this.db
      .update(realEstateLeaseFeePayments)
      .set({ status: "voided" } as any)
      .where(and(inArray(realEstateLeaseFeePayments.id, siblings.map((r) => Number(r.id))), eq(realEstateLeaseFeePayments.organizationId, orgId)));
    return { voided: siblings.length, amount: money(siblings.reduce((s, r) => s + cents(r.amountPaid), 0)) };
  }
}
