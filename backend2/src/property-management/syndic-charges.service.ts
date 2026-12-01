import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { and, desc, eq, isNull } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import { realEstateProperties, realEstatePropertyExpenses, realEstatePropertyFunds } from "../database/schema";
import type { Database } from "../database/types";
import { fromCents, toCents } from "../real-estate-funds/fund-money";
import { FundsService } from "../real-estate-funds/funds.service";
import type { CreatePropertyExpenseDto } from "./dto/property-management.dto";
import { PropertyManagementService } from "./property-management.service";

export interface GenerateChargesResult {
  fundId: number;
  period: string;
  created: number[];
  skipped: number[];
  failed: { templateId: number; error: string }[];
}

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * Charges communes mensuelles payees par un fonds syndic. Une depense modele (is_recurring = 1,
 * recurrence_months = 1, fund_id) produit une charge par mois ; l unicite (template_id, charge_period)
 * rend la generation idempotente (relancer = 0 doublon). Chaque charge passe par
 * createPropertyExpense : meme flux comptable + debit du fonds (solde negatif bloque).
 */
@Injectable()
export class SyndicChargesService {
  private readonly logger = new Logger(SyndicChargesService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly funds: FundsService,
    private readonly properties: PropertyManagementService,
  ) {}

  static currentPeriod(now = new Date()) {
    return now.toISOString().slice(0, 7);
  }

  static chargeDate(period: string, templateDate: string) {
    const [y, m] = period.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const day = Math.min(Number(String(templateDate).slice(8, 10)) || 1, last);
    return `${period}-${String(day).padStart(2, "0")}`;
  }

  async generate(fundId: number, period: string, orgId: number, userId?: number): Promise<GenerateChargesResult> {
    if (!PERIOD_RE.test(period ?? "")) throw new BadRequestException("period doit etre au format YYYY-MM.");
    await this.funds.assertFundUsable(fundId, orgId);

    const templates = await this.db
      .select()
      .from(realEstatePropertyExpenses)
      .where(
        and(
          eq(realEstatePropertyExpenses.organizationId, orgId),
          eq(realEstatePropertyExpenses.fundId, fundId),
          eq(realEstatePropertyExpenses.isActive, 1),
          eq(realEstatePropertyExpenses.isRecurring, 1),
          eq(realEstatePropertyExpenses.recurrenceMonths, 1),
          isNull(realEstatePropertyExpenses.templateId),
        ),
      );

    const out: GenerateChargesResult = { fundId, period, created: [], skipped: [], failed: [] };
    for (const tpl of templates) {
      const templateId = Number(tpl.id);
      const tplMonth = String(tpl.expenseDate).slice(0, 7);
      // Le modele est lui-meme la charge de son mois (deja debitee) ; rien avant son mois de depart.
      if (period <= tplMonth) {
        out.skipped.push(templateId);
        continue;
      }
      try {
        const [existing] = await this.db
          .select({ id: realEstatePropertyExpenses.id })
          .from(realEstatePropertyExpenses)
          .where(and(eq(realEstatePropertyExpenses.templateId, templateId), eq(realEstatePropertyExpenses.chargePeriod, period)))
          .limit(1);
        if (existing) {
          out.skipped.push(templateId);
          continue;
        }
        const dto = {
          propertyId: Number(tpl.propertyId),
          unitId: tpl.unitId ?? undefined,
          category: tpl.category,
          description: `${tpl.description} - ${period}`.slice(0, 500),
          amount: tpl.amount as unknown as number,
          currencyId: tpl.currencyId ?? undefined,
          expenseDate: SyndicChargesService.chargeDate(period, String(tpl.expenseDate)),
          supplierId: tpl.supplierId ?? undefined,
          vendorName: tpl.vendorName ?? undefined,
          paymentMethod: tpl.paymentMethod,
          paymentStatus: "paid",
          fundId,
          isRecurring: false,
          paymentPlan: "single",
          notes: tpl.notes ?? undefined,
        } as unknown as CreatePropertyExpenseDto;
        const created = await this.properties.createPropertyExpense(dto, orgId, userId, { templateId, chargePeriod: period });
        out.created.push(Number((created as { id: number }).id));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // Course avec un autre appel : la cle unique a deja produit la charge.
        const dup = /duplicate|ER_DUP_ENTRY/i.test(msg) || /duplicate|ER_DUP_ENTRY/i.test(String((err as { cause?: { message?: string } })?.cause?.message ?? ""));
        if (dup) out.skipped.push(templateId);
        else out.failed.push({ templateId, error: msg });
      }
    }
    return out;
  }

  /** Charges d un fonds, avec totaux exacts par devise ; groupes par bien, categorie et periode. */
  async list(
    fundId: number,
    orgId: number,
    filters: { propertyId?: number; category?: string; period?: string } = {},
  ) {
    await this.funds.assertFundUsable(fundId, orgId).catch(async () => {
      // Un fonds desactive reste consultable : on verifie seulement l existence.
      const [f] = await this.db
        .select({ id: realEstatePropertyFunds.id })
        .from(realEstatePropertyFunds)
        .where(and(eq(realEstatePropertyFunds.id, fundId), eq(realEstatePropertyFunds.organizationId, orgId)))
        .limit(1);
      if (!f) throw new BadRequestException("Fonds introuvable.");
    });
    if (filters.period && !PERIOD_RE.test(filters.period)) throw new BadRequestException("period doit etre au format YYYY-MM.");
    const conds = [
      eq(realEstatePropertyExpenses.organizationId, orgId),
      eq(realEstatePropertyExpenses.fundId, fundId),
      eq(realEstatePropertyExpenses.isActive, 1),
    ];
    if (filters.propertyId) conds.push(eq(realEstatePropertyExpenses.propertyId, filters.propertyId));
    if (filters.category) conds.push(eq(realEstatePropertyExpenses.category, filters.category));
    const rows = await this.db
      .select({
        id: realEstatePropertyExpenses.id,
        propertyId: realEstatePropertyExpenses.propertyId,
        propertyName: realEstateProperties.name,
        category: realEstatePropertyExpenses.category,
        description: realEstatePropertyExpenses.description,
        amount: realEstatePropertyExpenses.amount,
        currencyId: realEstatePropertyExpenses.currencyId,
        expenseDate: realEstatePropertyExpenses.expenseDate,
        chargePeriod: realEstatePropertyExpenses.chargePeriod,
        templateId: realEstatePropertyExpenses.templateId,
      })
      .from(realEstatePropertyExpenses)
      .leftJoin(realEstateProperties, eq(realEstateProperties.id, realEstatePropertyExpenses.propertyId))
      .where(and(...conds))
      .orderBy(desc(realEstatePropertyExpenses.expenseDate), desc(realEstatePropertyExpenses.id));

    const data = rows
      .map((r) => ({ ...r, period: r.chargePeriod ?? String(r.expenseDate).slice(0, 7) }))
      .filter((r) => !filters.period || r.period === filters.period);

    const group = (keyOf: (r: (typeof data)[number]) => string) => {
      const m = new Map<string, bigint>();
      for (const r of data) {
        const k = `${keyOf(r)}|${r.currencyId ?? 0}`;
        m.set(k, (m.get(k) ?? BigInt(0)) + toCents(r.amount));
      }
      return [...m.entries()].map(([k, v]) => {
        const [key, currencyId] = k.split("|");
        return { key, currencyId: Number(currencyId) || null, total: fromCents(v) };
      });
    };
    return {
      data,
      byProperty: group((r) => String(r.propertyId)),
      byCategory: group((r) => r.category),
      byPeriod: group((r) => r.period),
    };
  }

  /** Le 1er de chaque mois (03:00) : charges du mois pour tous les fonds actifs, organisation par organisation. */
  @Cron("0 3 1 * *")
  async scheduledMonthly() {
    try {
      await this.runMonthly();
    } catch (err) {
      this.logger.error(`Charges syndic mensuelles : ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async runMonthly(period = SyndicChargesService.currentPeriod()) {
    const funds = await this.db
      .select({ id: realEstatePropertyFunds.id, organizationId: realEstatePropertyFunds.organizationId })
      .from(realEstatePropertyFunds)
      .where(eq(realEstatePropertyFunds.isActive, 1));
    const summary = { funds: funds.length, created: 0, failed: 0 };
    for (const f of funds) {
      try {
        const res = await this.generate(Number(f.id), period, Number(f.organizationId));
        summary.created += res.created.length;
        summary.failed += res.failed.length;
        if (res.failed.length) {
          this.logger.warn(`Fonds ${f.id} (org ${f.organizationId}) ${period} : ${JSON.stringify(res.failed)}`);
        }
      } catch (err) {
        summary.failed += 1;
        this.logger.error(`Fonds ${f.id} (org ${f.organizationId}) : ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (summary.created || summary.failed) this.logger.log(`Charges syndic ${period} : ${JSON.stringify(summary)}`);
    return summary;
  }
}
