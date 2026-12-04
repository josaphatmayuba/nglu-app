import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import {
  accounts,
  currencies,
  realEstateLeases,
  realEstateMaintenanceCostPayments,
  realEstateMaintenanceCosts,
  realEstateMaintenanceRequests,
  realEstateOwnerOpeningBalances,
  realEstateOwnerRemittanceProperties,
  realEstateOwnerRemittances,
  realEstateOwners,
  realEstatePropertyFunds,
  realEstateProperties,
  realEstateRentPayments,
  subAccounts,
} from "../database/schema";
import type { Database } from "../database/types";
import { LedgerService } from "../ledger/ledger.service";
import { TreasuryResolver } from "../ledger/treasury-resolver";
import { PropertyManagementService } from "../property-management/property-management.service";
import { FundsService } from "../real-estate-funds/funds.service";
import type { CreateOwnerRemittanceDto, CreateMaintenanceDepositDto, PutOpeningBalancesDto, UpdateRemittanceSettingsDto } from "./dto/owner-remittance.dto";

type Db = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export const OWNER_REMITTANCE_SOURCE_MODULE = "owner_remittance";
export const REMITTANCE_ACCOUNT_NAME = "Loyers reverses aux proprietaires";
const ZERO = BigInt(0);
const HUNDRED = BigInt(100);

/** "123.4" | 123.4 -> centimes exacts (BigInt), sans arrondi flottant. */
export function toCents(value: string | number | null | undefined): bigint {
  if (value == null || value === "") return ZERO;
  const s = typeof value === "number" ? value.toFixed(2) : String(value).trim();
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) return ZERO;
  const frac = ((m[3] ?? "") + "00").slice(0, 2);
  const cents = BigInt(m[2] || "0") * HUNDRED + BigInt(frac);
  return m[1] === "-" ? -cents : cents;
}

/** centimes -> "1234.50" (toujours 2 decimales). */
export function fromCents(cents: bigint): string {
  const neg = cents < ZERO;
  const abs = neg ? -cents : cents;
  const whole = abs / HUNDRED;
  const frac = (abs % HUNDRED).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

export interface MaintenanceAccountBalance {
  currencyId: number;
  currencyCode: string | null;
  currencySymbol: string | null;
  deposits: string;
  paid: string;
  balance: string;
}

export interface CurrencyBalance {
  currencyId: number;
  currencyCode: string | null;
  currencySymbol: string | null;
  openingBalance: string;
  rentCollected: string;
  maintenanceKept: string;
  remitted: string;
  remaining: string;
}

@Injectable()
export class OwnerRemittanceService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: LedgerService,
    // Sous-caisses par activite (route "domus:cash"). Optionnel : repli sur un resolveur local.
    @Optional() private readonly treasuryResolver?: TreasuryResolver,
    // Compte maintenance du proprietaire (fonds de type maintenance).
    @Optional() private readonly funds?: FundsService,
  ) {}

  private _treasury?: TreasuryResolver;
  private get treasury(): TreasuryResolver {
    return this.treasuryResolver ?? (this._treasury ??= new TreasuryResolver(this.db));
  }

  // ---------------------------------------------------------------- calcul

  private async getOwner(db: Db, ownerId: number, orgId: number, lock = false) {
    const q = db
      .select()
      .from(realEstateOwners)
      .where(and(eq(realEstateOwners.id, ownerId), eq(realEstateOwners.organizationId, orgId)))
      .limit(1);
    const rows = lock ? await q.for("update") : await q;
    if (!rows.length) throw new NotFoundException("Proprietaire introuvable.");
    return rows[0];
  }

  /** Debut du calcul : date de debut de mandat, sinon date d activation (creation) du proprietaire. */
  static startDateOf(owner: { mandateStartDate?: string | null; createdAt?: Date | string | null }): string | null {
    if (owner.mandateStartDate) return String(owner.mandateStartDate).slice(0, 10);
    if (!owner.createdAt) return null;
    const d = owner.createdAt instanceof Date ? owner.createdAt : new Date(owner.createdAt);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }

  /**
   * Reste a remettre par devise =
   *   soldes d ouverture + loyers encaisses (biens du proprietaire, depuis le debut du mandat)
   *   - remises deja faites (status 'true').
   * Les maintenances payees (paid_by = owner_kept) ne sont PAS deduites du loyer (decision du proprietaire) :
   * maintenanceKept = maintenances payees depuis le compte maintenance du proprietaire (information).
   */
  async computeBalances(db: Db, owner: typeof realEstateOwners.$inferSelect, orgId: number): Promise<CurrencyBalance[]> {
    const start = OwnerRemittanceService.startDateOf(owner);
    const bucket = new Map<number, { opening: bigint; rent: bigint; maint: bigint; remitted: bigint }>();
    const slot = (cur: number) => {
      let b = bucket.get(cur);
      if (!b) {
        b = { opening: ZERO, rent: ZERO, maint: ZERO, remitted: ZERO };
        bucket.set(cur, b);
      }
      return b;
    };

    const openings = await db
      .select({ currencyId: realEstateOwnerOpeningBalances.currencyId, amount: realEstateOwnerOpeningBalances.amount })
      .from(realEstateOwnerOpeningBalances)
      .where(and(eq(realEstateOwnerOpeningBalances.organizationId, orgId), eq(realEstateOwnerOpeningBalances.ownerId, owner.id)));
    for (const r of openings) slot(Number(r.currencyId)).opening += toCents(r.amount);

    const rentCur = sql<number>`COALESCE(${realEstateRentPayments.currencyId}, ${realEstateLeases.currencyId})`;
    const rentRows = await db
      .select({ currencyId: rentCur, total: sql<string>`SUM(${realEstateRentPayments.amount})` })
      .from(realEstateRentPayments)
      .innerJoin(
        realEstateLeases,
        and(eq(realEstateLeases.id, realEstateRentPayments.leaseId), eq(realEstateLeases.organizationId, orgId)),
      )
      .innerJoin(
        realEstateProperties,
        and(
          eq(realEstateProperties.id, realEstateLeases.propertyId),
          eq(realEstateProperties.organizationId, orgId),
          eq(realEstateProperties.ownerId, owner.id),
        ),
      )
      .where(
        and(
          eq(realEstateRentPayments.organizationId, orgId),
          eq(realEstateRentPayments.status, "paid"),
          sql`(${realEstateRentPayments.rowKind} IS NULL OR ${realEstateRentPayments.rowKind} <> 'due')`,
          ...(start ? [sql`${realEstateRentPayments.paymentDate} >= ${start}`] : []),
        ),
      )
      .groupBy(rentCur);
    for (const r of rentRows) if (r.currencyId != null) slot(Number(r.currencyId)).rent += toCents(r.total);

    const costCur = sql<number>`COALESCE(${realEstateMaintenanceCostPayments.currencyId}, ${realEstateMaintenanceCosts.currencyId})`;
    const maintRows = await db
      .select({ currencyId: costCur, total: sql<string>`SUM(${realEstateMaintenanceCostPayments.amount})` })
      .from(realEstateMaintenanceCostPayments)
      .innerJoin(
        realEstateMaintenanceCosts,
        and(
          eq(realEstateMaintenanceCosts.id, realEstateMaintenanceCostPayments.costId),
          eq(realEstateMaintenanceCosts.organizationId, orgId),
          eq(realEstateMaintenanceCosts.isActive, 1),
        ),
      )
      // Seuls les versements debites du compte maintenance de CE proprietaire comptent.
      .innerJoin(
        realEstatePropertyFunds,
        and(
          eq(realEstatePropertyFunds.id, realEstateMaintenanceCostPayments.sourceFundId),
          eq(realEstatePropertyFunds.organizationId, orgId),
          eq(realEstatePropertyFunds.type, "maintenance"),
          eq(realEstatePropertyFunds.ownerId, owner.id),
        ),
      )
      .where(
        and(
          eq(realEstateMaintenanceCostPayments.organizationId, orgId),
          eq(realEstateMaintenanceCostPayments.isActive, 1),
          ...(start
            ? [sql`(${realEstateMaintenanceCostPayments.paidDate} IS NULL OR ${realEstateMaintenanceCostPayments.paidDate} >= ${start})`]
            : []),
        ),
      )
      .groupBy(costCur);
    for (const r of maintRows) if (r.currencyId != null) slot(Number(r.currencyId)).maint += toCents(r.total);
    // Historique sans source (NULL) : compte comme debit du compte maintenance (regle par defaut).
    for (const [cur, cents] of await this.legacyMaintenanceDebits(db, owner.id, orgId)) slot(cur).maint += cents;

    const remRows = await db
      .select({ currencyId: realEstateOwnerRemittances.currencyId, total: sql<string>`SUM(${realEstateOwnerRemittances.amount})` })
      .from(realEstateOwnerRemittances)
      .where(
        and(
          eq(realEstateOwnerRemittances.organizationId, orgId),
          eq(realEstateOwnerRemittances.ownerId, owner.id),
          eq(realEstateOwnerRemittances.status, "true"),
        ),
      )
      .groupBy(realEstateOwnerRemittances.currencyId);
    for (const r of remRows) if (r.currencyId != null) slot(Number(r.currencyId)).remitted += toCents(r.total);

    const ids = [...bucket.keys()];
    const curRows = ids.length
      ? await db
          .select({ id: currencies.id, code: currencies.currencyCode, symbol: currencies.currencySymbol })
          .from(currencies)
          .where(inArray(currencies.id, ids))
      : [];
    const curMap = new Map(curRows.map((c) => [Number(c.id), c]));

    return ids
      .sort((a, b) => a - b)
      .map((id) => {
        const b = bucket.get(id)!;
        const c = curMap.get(id);
        return {
          currencyId: id,
          currencyCode: c?.code ?? null,
          currencySymbol: c?.symbol ?? null,
          openingBalance: fromCents(b.opening),
          rentCollected: fromCents(b.rent),
          maintenanceKept: fromCents(b.maint),
          remitted: fromCents(b.remitted),
          remaining: fromCents(b.opening + b.rent - b.remitted),
        };
      });
  }

  private ownerLabel(owner: typeof realEstateOwners.$inferSelect) {
    return String(owner.displayName || `Proprietaire ${owner.id}`).trim();
  }

  /**
   * Versements owner_kept SANS source (source_fund_id et source_kind NULL = historique, jamais choisis explicitement
   * depuis la tresorerie) : debit par defaut du compte maintenance du proprietaire du bien. Centimes par devise.
   */
  async legacyMaintenanceDebits(db: Db, ownerId: number, orgId: number): Promise<Map<number, bigint>> {
    const cur = sql<number>`COALESCE(${realEstateMaintenanceCostPayments.currencyId}, ${realEstateMaintenanceCosts.currencyId})`;
    const rows = await db
      .select({ currencyId: cur, total: sql<string>`SUM(${realEstateMaintenanceCostPayments.amount})` })
      .from(realEstateMaintenanceCostPayments)
      .innerJoin(
        realEstateMaintenanceCosts,
        and(
          eq(realEstateMaintenanceCosts.id, realEstateMaintenanceCostPayments.costId),
          eq(realEstateMaintenanceCosts.organizationId, orgId),
          eq(realEstateMaintenanceCosts.paidBy, "owner_kept"),
          eq(realEstateMaintenanceCosts.isActive, 1),
        ),
      )
      .innerJoin(
        realEstateMaintenanceRequests,
        and(eq(realEstateMaintenanceRequests.id, realEstateMaintenanceCosts.ticketId), eq(realEstateMaintenanceRequests.organizationId, orgId)),
      )
      .innerJoin(
        realEstateProperties,
        and(
          eq(realEstateProperties.id, realEstateMaintenanceRequests.propertyId),
          eq(realEstateProperties.organizationId, orgId),
          eq(realEstateProperties.ownerId, ownerId),
        ),
      )
      .where(
        and(
          eq(realEstateMaintenanceCostPayments.organizationId, orgId),
          eq(realEstateMaintenanceCostPayments.isActive, 1),
          sql`${realEstateMaintenanceCostPayments.sourceFundId} IS NULL`,
          sql`${realEstateMaintenanceCostPayments.sourceKind} IS NULL`,
        ),
      )
      .groupBy(cur);
    const out = new Map<number, bigint>();
    for (const r of rows) if (r.currencyId != null) out.set(Number(r.currencyId), toCents(r.total));
    return out;
  }

  /** Compte maintenance : apports (credits) - maintenances payees depuis ce compte (debits), par devise. */
  async getMaintenanceAccount(db: Db, ownerId: number, orgId: number) {
    const fund = this.funds ? await this.funds.findOwnerMaintenanceFund(db as any, ownerId, orgId) : undefined;
    const fundTotals = fund && this.funds ? await this.funds.currencyTotals(db as any, Number(fund.id), orgId) : [];
    // Historique sans source : debit du compte (donc solde negatif tant que l apport n est pas saisi).
    const legacy = await this.legacyMaintenanceDebits(db, ownerId, orgId);
    const merged = new Map<number, { credit: bigint; debit: bigint }>();
    for (const t of fundTotals) merged.set(t.currencyId, { credit: t.credit, debit: t.debit });
    for (const [cur, cents] of legacy) {
      const m = merged.get(cur) ?? { credit: ZERO, debit: ZERO };
      merged.set(cur, { credit: m.credit, debit: m.debit + cents });
    }
    const totals = [...merged.entries()].map(([currencyId, v]) => ({ currencyId, ...v }));
    if (!fund && !totals.length) return { fundId: null as number | null, balances: [] as MaintenanceAccountBalance[] };
    const ids = totals.map((t) => t.currencyId);
    const curRows = ids.length
      ? await db.select({ id: currencies.id, code: currencies.currencyCode, symbol: currencies.currencySymbol }).from(currencies).where(inArray(currencies.id, ids))
      : [];
    return {
      fundId: fund ? Number(fund.id) : null,
      balances: totals
        .sort((a, b) => a.currencyId - b.currencyId)
        .map((t) => {
          const c = curRows.find((x) => Number(x.id) === t.currencyId);
          return {
            currencyId: t.currencyId,
            currencyCode: c?.code ?? null,
            currencySymbol: c?.symbol ?? null,
            deposits: fromCents(t.credit),
            paid: fromCents(t.debit),
            balance: fromCents(t.credit - t.debit),
          };
        }),
    };
  }

  /** Apport du proprietaire au compte maintenance : credit du fonds (Debit caisse / Credit Apport maintenance), jamais un revenu. */
  async addMaintenanceDeposit(ownerId: number, dto: CreateMaintenanceDepositDto, orgId: number, userId: number) {
    if (!this.funds) throw new BadRequestException("Fonds indisponibles.");
    const funds = this.funds;
    const result = await this.db.transaction(async (tx) => {
      const owner = await this.getOwner(tx, ownerId, orgId, true);
      const fund = await funds.ensureOwnerMaintenanceFund(tx, ownerId, this.ownerLabel(owner), orgId);
      return funds.recordMovement(tx, {
        fundId: Number(fund.id),
        orgId,
        direction: "credit",
        amount: dto.amount,
        currencyId: dto.currency_id,
        movementDate: dto.date,
        sourceType: "owner_deposit",
        sourceId: null,
        paymentMethod: dto.payment_method,
        note: dto.note ?? null,
        userId,
      });
    });
    return { movement: result.movement, account: await this.getMaintenanceAccount(this.db, ownerId, orgId) };
  }

  async getBalance(ownerId: number, orgId: number) {
    const owner = await this.getOwner(this.db, ownerId, orgId);
    const maintenanceAccount = await this.getMaintenanceAccount(this.db, ownerId, orgId);
    return {
      maintenanceFundId: maintenanceAccount.fundId,
      maintenanceAccount: maintenanceAccount.balances,
      ownerId: owner.id,
      isSelfOwned: Number(owner.isSelfOwned) === 1,
      is_self_owned: Number(owner.isSelfOwned) === 1,
      mandate_start_date: owner.mandateStartDate ? String(owner.mandateStartDate).slice(0, 10) : null,
      startDate: OwnerRemittanceService.startDateOf(owner),
      balances: await this.computeBalances(this.db, owner, orgId),
    };
  }

  // ---------------------------------------------------------------- reglages

  async updateSettings(ownerId: number, input: UpdateRemittanceSettingsDto, orgId: number) {
    const owner = await this.getOwner(this.db, ownerId, orgId);
    const set: Record<string, unknown> = {};
    if (input.is_self_owned !== undefined) set.isSelfOwned = input.is_self_owned ? 1 : 0;
    if (input.mandate_start_date !== undefined) set.mandateStartDate = input.mandate_start_date;
    if (Object.keys(set).length) {
      await this.db
        .update(realEstateOwners)
        .set(set as any)
        .where(and(eq(realEstateOwners.id, ownerId), eq(realEstateOwners.organizationId, orgId)));
    }
    const merged = {
      isSelfOwned: "isSelfOwned" in set ? (set.isSelfOwned as number) : Number(owner.isSelfOwned),
      mandateStartDate: "mandateStartDate" in set ? (set.mandateStartDate as string | null) : owner.mandateStartDate,
    };
    return {
      ownerId,
      is_self_owned: Number(merged.isSelfOwned) === 1,
      mandate_start_date: merged.mandateStartDate ? String(merged.mandateStartDate).slice(0, 10) : null,
    };
  }

  async listOpeningBalances(ownerId: number, orgId: number) {
    await this.getOwner(this.db, ownerId, orgId);
    const rows = await this.db
      .select({
        currencyId: realEstateOwnerOpeningBalances.currencyId,
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
        amount: realEstateOwnerOpeningBalances.amount,
        asOfDate: realEstateOwnerOpeningBalances.asOfDate,
      })
      .from(realEstateOwnerOpeningBalances)
      .leftJoin(currencies, eq(currencies.id, realEstateOwnerOpeningBalances.currencyId))
      .where(and(eq(realEstateOwnerOpeningBalances.organizationId, orgId), eq(realEstateOwnerOpeningBalances.ownerId, ownerId)))
      .orderBy(asc(realEstateOwnerOpeningBalances.currencyId));
    return {
      ownerId,
      balances: rows.map((r) => ({
        currencyId: Number(r.currencyId),
        currencyCode: r.currencyCode ?? null,
        currencySymbol: r.currencySymbol ?? null,
        amount: fromCents(toCents(r.amount)),
        asOfDate: r.asOfDate ? String(r.asOfDate).slice(0, 10) : null,
      })),
    };
  }

  async putOpeningBalances(ownerId: number, input: PutOpeningBalancesDto, orgId: number) {
    const lines = input.balances ?? [];
    const ids = lines.map((l) => l.currency_id);
    if (new Set(ids).size !== ids.length) throw new BadRequestException("Une devise apparait plusieurs fois.");

    await this.db.transaction(async (tx) => {
      await this.getOwner(tx, ownerId, orgId, true);
      if (ids.length) {
        const found = await tx.select({ id: currencies.id }).from(currencies).where(inArray(currencies.id, ids));
        const foundIds = new Set(found.map((f) => Number(f.id)));
        if (ids.some((i) => !foundIds.has(i))) throw new BadRequestException("Devise inconnue.");
      }

      const existing = await tx
        .select({ currencyId: realEstateOwnerOpeningBalances.currencyId, amount: realEstateOwnerOpeningBalances.amount })
        .from(realEstateOwnerOpeningBalances)
        .where(and(eq(realEstateOwnerOpeningBalances.organizationId, orgId), eq(realEstateOwnerOpeningBalances.ownerId, ownerId)));
      const before = new Map(existing.map((e) => [Number(e.currencyId), toCents(e.amount)]));

      // Devises dont le solde change alors que des remises actives existent deja : confirmation requise.
      const changed = lines.filter((l) => before.get(l.currency_id) !== toCents(l.amount)).map((l) => l.currency_id);
      if (changed.length && input.confirm !== true) {
        const rem = await tx
          .select({ currencyId: realEstateOwnerRemittances.currencyId })
          .from(realEstateOwnerRemittances)
          .where(
            and(
              eq(realEstateOwnerRemittances.organizationId, orgId),
              eq(realEstateOwnerRemittances.ownerId, ownerId),
              eq(realEstateOwnerRemittances.status, "true"),
              inArray(realEstateOwnerRemittances.currencyId, changed),
            ),
          )
          .groupBy(realEstateOwnerRemittances.currencyId);
        if (rem.length) {
          throw new ConflictException(
            `Des remises existent deja pour la devise ${rem.map((r) => r.currencyId).join(", ")} : confirmer avec confirm=true pour modifier le solde d ouverture.`,
          );
        }
      }

      for (const l of lines) {
        const amount = fromCents(toCents(l.amount));
        const asOf = l.as_of_date ?? null;
        await tx
          .insert(realEstateOwnerOpeningBalances)
          .values({ organizationId: orgId, ownerId, currencyId: l.currency_id, amount, asOfDate: asOf } as any)
          .onDuplicateKeyUpdate({ set: { amount, asOfDate: asOf } as any });
      }
    });
    return this.listOpeningBalances(ownerId, orgId);
  }

  // ---------------------------------------------------------------- comptabilite

  private async resolveTreasuryAccount(db: Db, orgId: number, method: "cash" | "bank" | "mobile_money"): Promise<number> {
    // Sous-caisse Domus si une route "domus:cash" existe (especes seulement).
    const routed = await this.treasury.findRoute(orgId, "domus", method, db);
    if (routed != null) return routed;
    const name = PropertyManagementService.TREASURY_ACCOUNT_NAMES[method];
    const rows = await db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.name, name), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id))
      .limit(1);
    if (rows.length) return rows[0].id;
    return this.createSubAccount(db, orgId, name, "Asset", "Asset");
  }

  private async resolveRemittanceAccount(db: Db, orgId: number): Promise<number> {
    const rows = await db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.name, REMITTANCE_ACCOUNT_NAME), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id))
      .limit(1);
    if (rows.length) return rows[0].id;
    // Compte en diminution du revenu : sous la racine Revenue de l org (type Revenue, jamais Equity).
    return this.createSubAccount(db, orgId, REMITTANCE_ACCOUNT_NAME, "Revenue", "Revenue");
  }

  private async createSubAccount(db: Db, orgId: number, name: string, rootName: string, rootType: string): Promise<number> {
    const roots = await db
      .select({ id: accounts.id, type: accounts.type })
      .from(accounts)
      .where(and(eq(accounts.name, rootName), eq(accounts.organizationId, orgId)))
      .orderBy(asc(accounts.id))
      .limit(1);
    if (!roots.length) throw new BadRequestException(`Compte racine ${rootName} introuvable pour l'organisation ${orgId}.`);
    if (roots[0].type !== rootType) {
      throw new BadRequestException(`Le compte racine ${rootName} a un type inattendu (${roots[0].type}).`);
    }
    const [res] = await db.insert(subAccounts).values({
      organizationId: orgId,
      name,
      accountId: roots[0].id,
      status: "true",
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    } as any);
    return Number((res as any).insertId);
  }

  // ---------------------------------------------------------------- remises

  async createRemittance(ownerId: number, input: CreateOwnerRemittanceDto, orgId: number, userId?: number) {
    const amountCents = toCents(input.amount);
    if (amountCents <= ZERO) throw new BadRequestException("Le montant remis doit etre strictement positif.");
    const keptCents = toCents(input.kept_amount ?? 0);
    if (keptCents < ZERO) throw new BadRequestException("La part gardee ne peut pas etre negative.");
    const date = input.date.slice(0, 10);

    const [cur] = await this.db.select({ id: currencies.id }).from(currencies).where(eq(currencies.id, input.currency_id)).limit(1);
    if (!cur) throw new BadRequestException("Devise inconnue.");

    return this.db.transaction(async (tx) => {
      // Verrou sur le proprietaire : deux remises simultanees ne peuvent pas depasser le reste.
      const owner = await this.getOwner(tx, ownerId, orgId, true);
      if (Number(owner.isSelfOwned) === 1) {
        throw new BadRequestException("Ce proprietaire est le gestionnaire lui-meme : aucune remise possible.");
      }
      const balances = await this.computeBalances(tx, owner, orgId);
      const row = balances.find((b) => b.currencyId === input.currency_id);
      const remainingCents = row ? toCents(row.remaining) : ZERO;
      if (amountCents > remainingCents) {
        throw new BadRequestException(
          `Remise superieure au reste a remettre : reste ${fromCents(remainingCents)} ${row?.currencyCode ?? ""}, demande ${fromCents(amountCents)}.`,
        );
      }

      // Repartition par maison (optionnelle) : biens du proprietaire, somme = montant.
      const shares = input.properties ?? [];
      if (shares.length) {
        const ids = [...new Set(shares.map((s) => s.propertyId))];
        if (ids.length !== shares.length) throw new BadRequestException("Une maison apparait plusieurs fois dans la repartition.");
        const props = await tx
          .select({ id: realEstateProperties.id })
          .from(realEstateProperties)
          .where(
            and(
              inArray(realEstateProperties.id, ids),
              eq(realEstateProperties.organizationId, orgId),
              eq(realEstateProperties.ownerId, ownerId),
            ),
          );
        if (props.length !== ids.length) throw new BadRequestException("Un bien de la repartition n'appartient pas a ce proprietaire.");
        const sum = shares.reduce((acc, s) => acc + toCents(s.amount), ZERO);
        if (sum !== amountCents) {
          throw new BadRequestException(`La repartition (${fromCents(sum)}) doit egaler le montant remis (${fromCents(amountCents)}).`);
        }
      }

      const methodKind = PropertyManagementService.treasuryMethodOf(input.payment_method) ?? "cash";
      const treasuryId = await this.resolveTreasuryAccount(tx, orgId, methodKind);
      const debitId = await this.resolveRemittanceAccount(tx, orgId);
      const amountStr = fromCents(amountCents);

      const [ins] = await tx.insert(realEstateOwnerRemittances).values({
        organizationId: orgId,
        ownerId,
        remittanceDate: date,
        currencyId: input.currency_id,
        amount: amountStr,
        keptAmount: fromCents(keptCents),
        paymentMethod: input.payment_method,
        treasurySubAccountId: treasuryId,
        note: input.note ?? null,
        status: "true",
        createdBy: userId ?? null,
      } as any);
      const remittanceId = Number((ins as any).insertId);

      for (const s of shares) {
        await tx.insert(realEstateOwnerRemittanceProperties).values({
          remittanceId,
          propertyId: s.propertyId,
          amount: fromCents(toCents(s.amount)),
        } as any);
      }

      const posted = await this.ledger.post(
        {
          date,
          reference: `OWNREM-${remittanceId}`,
          particulars: `Remise au proprietaire ${owner.displayName}${input.note ? ` : ${input.note}` : ""}`.slice(0, 250),
          sourceModule: OWNER_REMITTANCE_SOURCE_MODULE,
          relatedId: String(remittanceId),
          currencyId: input.currency_id,
          idempotencyKey: `owner-remittance:${remittanceId}`,
          lines: [
            { accountId: debitId, side: "DEBIT", amount: Number(amountStr), description: "Loyers reverses aux proprietaires" },
            {
              accountId: treasuryId,
              side: "CREDIT",
              amount: Number(amountStr),
              description: PropertyManagementService.TREASURY_ACCOUNT_NAMES[methodKind],
            },
          ],
        },
        orgId,
        userId,
      );
      const journalEntryId = posted?.id ? Number(posted.id) : null;
      if (journalEntryId) {
        await tx.update(realEstateOwnerRemittances).set({ journalEntryId }).where(eq(realEstateOwnerRemittances.id, remittanceId));
      }

      return {
        id: remittanceId,
        ownerId,
        remittanceDate: date,
        currencyId: input.currency_id,
        currencyCode: row?.currencyCode ?? null,
        amount: amountStr,
        keptAmount: fromCents(keptCents),
        paymentMethod: input.payment_method,
        journalEntryId,
        remainingAfter: fromCents(remainingCents - amountCents),
        status: "true",
      };
    });
  }

  async listRemittances(ownerId: number, orgId: number) {
    await this.getOwner(this.db, ownerId, orgId);
    const rows = await this.db
      .select({
        id: realEstateOwnerRemittances.id,
        remittanceDate: realEstateOwnerRemittances.remittanceDate,
        currencyId: realEstateOwnerRemittances.currencyId,
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
        amount: realEstateOwnerRemittances.amount,
        keptAmount: realEstateOwnerRemittances.keptAmount,
        paymentMethod: realEstateOwnerRemittances.paymentMethod,
        journalEntryId: realEstateOwnerRemittances.journalEntryId,
        note: realEstateOwnerRemittances.note,
        status: realEstateOwnerRemittances.status,
        createdAt: realEstateOwnerRemittances.createdAt,
      })
      .from(realEstateOwnerRemittances)
      .leftJoin(currencies, eq(currencies.id, realEstateOwnerRemittances.currencyId))
      .where(and(eq(realEstateOwnerRemittances.organizationId, orgId), eq(realEstateOwnerRemittances.ownerId, ownerId)))
      .orderBy(desc(realEstateOwnerRemittances.remittanceDate), desc(realEstateOwnerRemittances.id));
    const ids = rows.map((r) => r.id);
    const props = ids.length
      ? await this.db
          .select()
          .from(realEstateOwnerRemittanceProperties)
          .where(inArray(realEstateOwnerRemittanceProperties.remittanceId, ids))
      : [];
    return rows.map((r) => ({
      ...r,
      properties: props
        .filter((p) => Number(p.remittanceId) === Number(r.id))
        .map((p) => ({ propertyId: Number(p.propertyId), amount: p.amount })),
    }));
  }

  async voidRemittance(ownerId: number, remittanceId: number, reason: string, orgId: number, userId?: number) {
    const why = (reason ?? "").trim().slice(0, 200);
    if (!why) throw new BadRequestException("Un motif d'annulation est obligatoire.");
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(realEstateOwnerRemittances)
        .where(
          and(
            eq(realEstateOwnerRemittances.id, remittanceId),
            eq(realEstateOwnerRemittances.ownerId, ownerId),
            eq(realEstateOwnerRemittances.organizationId, orgId),
          ),
        )
        .limit(1)
        .for("update");
      if (!rows.length) throw new NotFoundException("Remise introuvable.");
      const rem = rows[0];
      if (rem.status === "false") throw new ConflictException("Cette remise est deja annulee.");
      await tx.update(realEstateOwnerRemittances).set({ status: "false" }).where(eq(realEstateOwnerRemittances.id, remittanceId));
      let reversalEntryId: number | null = null;
      if (rem.journalEntryId) {
        const rev = await this.ledger.reverse(
          Number(rem.journalEntryId),
          `Annulation remise proprietaire #${remittanceId} : ${why}`.slice(0, 200),
          orgId,
          userId,
        );
        reversalEntryId = (rev as any)?.reversalEntryId ?? null;
      }
      return { id: remittanceId, status: "false", reversalEntryId };
    });
  }
}
