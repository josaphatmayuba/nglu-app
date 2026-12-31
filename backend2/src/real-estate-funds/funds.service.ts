import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import {
  accounts,
  currencies,
  realEstateFundMovements,
  realEstateFundProperties,
  realEstateProperties,
  realEstatePropertyFunds,
  realEstatePropertyExpenses,
  realEstateMaintenanceCosts,
  realEstateMaintenanceCostPayments,
  realEstateRentPayments,
  realEstateLeases,
  realEstateUnits,
  suppliers,
  permissions,
  rolePermissions,
  roles,
  subAccounts,
  users,
} from "../database/schema";
import type { Database } from "../database/types";
import { LedgerService } from "../ledger/ledger.service";
import type {
  CreateFundDto,
  CreateFundMovementDto,
  FundMovementsQueryDto,
  UpdateFundDto,
} from "./dto/fund.dto";
import { fromCents, toCents } from "./fund-money";
import { cleanFundNote, fundMovementParticulars } from "./fund-movement-label";

export type FundDb = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export const FUND_SOURCE_MODULE = "real_estate_fund";
const MANUAL_SOURCE_TYPES = ["opening", "owner_deposit", "adjustment"];
const ZERO = BigInt(0);

export interface RecordMovementInput {
  fundId: number;
  orgId: number;
  direction: "credit" | "debit";
  amount: number | string;
  currencyId: number;
  movementDate: string;
  sourceType: string;
  sourceId?: number | null;
  propertyId?: number | null;
  paymentMethod?: string | null;
  note?: string | null;
  /**
   * Libelle metier de l ecriture (optionnel), ex. "Achat compresseur pour reparation climatiseur".
   * Repli : note nettoyee, puis libelle par defaut du type (cf. fundMovementParticulars).
   */
  label?: string | null;
  userId?: number | null;
  /**
   * Origine NON caisse de l argent verse au fonds (credit seulement) : lignes ajoutees a la MEME ecriture
   * (debit debitAccountId / credit creditAccountId). Ex. caution affectee au syndic : debit Tenant Deposits /
   * credit Caisse principale (l argent passe de la caisse de l org a la caisse du fonds).
   */
  fundingLines?: { debitAccountId: number; creditAccountId: number; debitLabel?: string; creditLabel?: string } | null;
}

/** Types de source des mouvements alimentes par les locataires (part syndic d un paiement ou d une caution). */
export const TENANT_SYNDIC_SOURCE_TYPES = ["tenant_syndic", "deposit_syndic", "declaration_syndic", "counter_syndic"] as const;

@Injectable()
export class FundsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: LedgerService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private async lockFund(tx: FundDb, fundId: number, orgId: number) {
    const rows = await tx
      .select()
      .from(realEstatePropertyFunds)
      .where(and(eq(realEstatePropertyFunds.id, fundId), eq(realEstatePropertyFunds.organizationId, orgId)))
      .limit(1)
      .for("update");
    if (!rows.length) throw new NotFoundException("Fonds introuvable.");
    return rows[0];
  }

  private async getFund(fundId: number, orgId: number) {
    const rows = await this.db
      .select()
      .from(realEstatePropertyFunds)
      .where(and(eq(realEstatePropertyFunds.id, fundId), eq(realEstatePropertyFunds.organizationId, orgId)))
      .limit(1);
    if (!rows.length) throw new NotFoundException("Fonds introuvable.");
    return rows[0];
  }

  private async assertPropertiesInOrg(tx: FundDb, propertyIds: number[], orgId: number) {
    const ids = [...new Set(propertyIds)];
    if (!ids.length) return ids;
    const rows = await tx
      .select({ id: realEstateProperties.id })
      .from(realEstateProperties)
      .where(and(inArray(realEstateProperties.id, ids), eq(realEstateProperties.organizationId, orgId)));
    if (rows.length !== ids.length) throw new NotFoundException("Bien introuvable.");
    return ids;
  }

  /** Soldes exacts (centimes) par devise puis par bien (propertyId null = commun). */
  private async balanceRows(tx: FundDb, fundId: number, orgId: number, currencyId?: number) {
    const rows = await tx
      .select({
        currencyId: realEstateFundMovements.currencyId,
        propertyId: realEstateFundMovements.propertyId,
        balance: sql<string>`SUM(CASE WHEN ${realEstateFundMovements.direction} = 'credit' THEN ${realEstateFundMovements.amount} ELSE -${realEstateFundMovements.amount} END)`,
      })
      .from(realEstateFundMovements)
      .where(
        and(
          eq(realEstateFundMovements.fundId, fundId),
          eq(realEstateFundMovements.organizationId, orgId),
          eq(realEstateFundMovements.status, "true"),
          ...(currencyId ? [eq(realEstateFundMovements.currencyId, currencyId)] : []),
        ),
      )
      .groupBy(realEstateFundMovements.currencyId, realEstateFundMovements.propertyId);
    return rows.map((r) => ({
      currencyId: Number(r.currencyId),
      propertyId: r.propertyId == null ? null : Number(r.propertyId),
      cents: toCents(r.balance),
    }));
  }

  private async currencyBalanceCents(tx: FundDb, fundId: number, orgId: number, currencyId: number): Promise<bigint> {
    const rows = await this.balanceRows(tx, fundId, orgId, currencyId);
    return rows.reduce((acc, r) => acc + r.cents, ZERO);
  }

  /** Administrateur de l organisation : role "admin" de l org, ou role systeme (meme bypass que PermissionsGuard). */
  private async assertOrgAdmin(roleId: number, orgId: number) {
    if (roleId) {
      const [row] = await this.db
        .select({ name: roles.name, isSystem: roles.isSystem, organizationId: roles.organizationId })
        .from(roles)
        .where(eq(roles.id, roleId))
        .limit(1);
      if (row && (row.isSystem === 1 || (row.organizationId === orgId && (row.name ?? "").toLowerCase() === "admin"))) {
        return;
      }
    }
    throw new ForbiddenException("Seul un administrateur de l'organisation peut annuler un mouvement de fonds.");
  }

  // ------------------------------------------------------- sous-comptes (runtime)

  private async findOrCreateSubAccount(tx: FundDb, orgId: number, name: string, rootName: "Asset" | "Liability") {
    const found = await tx
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.name, name), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id))
      .limit(1);
    if (found.length) return found[0].id;
    const roots = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.name, rootName), eq(accounts.organizationId, orgId)))
      .orderBy(asc(accounts.id))
      .limit(1);
    if (!roots.length) {
      throw new BadRequestException(`Compte racine ${rootName} introuvable pour l'organisation ${orgId}.`);
    }
    const [res] = await tx.insert(subAccounts).values({
      organizationId: orgId,
      name,
      accountId: roots[0].id,
      status: "true",
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    } as any);
    return Number((res as any).insertId);
  }

  /** Cree (sans doublon) le sous-compte Asset du fonds et sa contrepartie passif ; ids stockes sur le fonds. */
  async ensureFundAccounts(
    tx: FundDb,
    fund: { id: number; organizationId: number; name: string; treasurySubAccountId: number | null; counterpartSubAccountId: number | null; type?: string | null; ownerName?: string | null },
  ): Promise<{ treasuryId: number; counterpartId: number }> {
    let treasuryId = fund.treasurySubAccountId;
    let counterpartId = fund.counterpartSubAccountId;
    if (treasuryId && counterpartId) return { treasuryId, counterpartId };
    if (!treasuryId) {
      // Compte maintenance : sous-caisse (nom Caisse...) + passif Apport maintenance (pas un revenu).
      treasuryId = await this.findOrCreateSubAccount(
        tx, fund.organizationId, fund.type === "maintenance" ? `Caisse maintenance - ${fund.ownerName ?? fund.name}` : `Compte syndic - ${fund.name}`, "Asset");
    }
    if (!counterpartId) {
      counterpartId = await this.findOrCreateSubAccount(
        tx, fund.organizationId, fund.type === "maintenance" ? `Apport maintenance - ${fund.ownerName ?? fund.name}` : `Fonds syndic - ${fund.name}`, "Liability");
    }
    await tx
      .update(realEstatePropertyFunds)
      .set({ treasurySubAccountId: treasuryId, counterpartSubAccountId: counterpartId })
      .where(and(eq(realEstatePropertyFunds.id, fund.id), eq(realEstatePropertyFunds.organizationId, fund.organizationId)));
    return { treasuryId, counterpartId };
  }

  /** Sous-caisse valide pour un fonds : sous-compte actif de l org, racine Asset, nom commencant par Caisse. */
  private async assertCashSubAccount(tx: FundDb, subAccountId: number, orgId: number) {
    const [row] = await tx
      .select({ name: subAccounts.name, rootName: accounts.name })
      .from(subAccounts)
      .innerJoin(accounts, eq(accounts.id, subAccounts.accountId))
      .where(and(eq(subAccounts.id, subAccountId), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .limit(1);
    if (!row) throw new NotFoundException("Sous-caisse introuvable.");
    if (row.rootName !== "Asset") throw new BadRequestException("La caisse du fonds doit etre un compte d actif.");
    if (!/^caisse/i.test(String(row.name ?? "").trim())) {
      throw new BadRequestException("Le nom de la caisse du fonds doit commencer par Caisse (ex. Caisse syndic Montfleury).");
    }
  }

  /** Le gestionnaire doit etre un utilisateur de l organisation dont le role porte create-syndicFund (ou role systeme). */
  private async assertManagerUser(tx: FundDb, userId: number, orgId: number) {
    const [u] = await tx
      .select({ id: users.id, roleId: users.roleId })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.organizationId, orgId)))
      .limit(1);
    if (!u) throw new NotFoundException("Utilisateur introuvable dans cette organisation.");
    const [role] = await tx.select({ isSystem: roles.isSystem }).from(roles).where(eq(roles.id, Number(u.roleId))).limit(1);
    if (role?.isSystem === 1) return;
    const perm = await tx
      .select({ id: rolePermissions.id })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(and(eq(rolePermissions.roleId, Number(u.roleId)), eq(permissions.name, "create-syndicFund")))
      .limit(1);
    if (!perm.length) throw new BadRequestException("Cet utilisateur n a pas le role Gestionnaire syndic.");
  }

  /**
   * Fonds syndic actif couvrant un bien (meme org). fundId fourni : verifie qu il couvre le bien.
   * Sans fundId : le fonds unique du bien ; 0 ou plusieurs = 400 (choix explicite requis).
   */
  async fundForProperty(propertyId: number, orgId: number, fundId?: number | null) {
    const funds = await this.db
      .select()
      .from(realEstatePropertyFunds)
      .where(and(eq(realEstatePropertyFunds.organizationId, orgId), eq(realEstatePropertyFunds.isActive, 1), sql`${realEstatePropertyFunds.type} <> 'maintenance'`));
    const links = await this.db
      .select({ fundId: realEstateFundProperties.fundId })
      .from(realEstateFundProperties)
      .where(and(
        eq(realEstateFundProperties.organizationId, orgId),
        eq(realEstateFundProperties.propertyId, propertyId),
        eq(realEstateFundProperties.isActive, 1),
      ));
    const linked = new Set(links.map((l) => Number(l.fundId)));
    const covering = funds.filter((f) => (f.scope === "shared" ? linked.has(Number(f.id)) : Number(f.propertyId) === propertyId));
    if (fundId != null) {
      const f = covering.find((x) => Number(x.id) === Number(fundId));
      if (!f) throw new BadRequestException("Ce fonds syndic ne couvre pas le bien du bail (ou est desactive / hors organisation).");
      return f;
    }
    if (covering.length === 1) return covering[0];
    if (!covering.length) throw new BadRequestException("Aucun fonds syndic actif pour le bien de ce bail : creez-le d abord.");
    throw new BadRequestException("Plusieurs fonds syndic couvrent ce bien : precisez fundId.");
  }

  // ------------------------------------------------------------------ compte maintenance (par proprietaire)

  /** Fonds maintenance actif d un proprietaire (undefined si jamais utilise). */
  async findOwnerMaintenanceFund(db: FundDb, ownerId: number, orgId: number) {
    const [f] = await db
      .select()
      .from(realEstatePropertyFunds)
      .where(and(
        eq(realEstatePropertyFunds.organizationId, orgId),
        eq(realEstatePropertyFunds.type, "maintenance"),
        eq(realEstatePropertyFunds.ownerId, ownerId),
      ))
      .orderBy(asc(realEstatePropertyFunds.id))
      .limit(1);
    return f;
  }

  /** Cree (sans doublon) le compte maintenance du proprietaire : fonds partage sans bien, solde negatif autorise. */
  async ensureOwnerMaintenanceFund(tx: FundDb, ownerId: number, ownerName: string, orgId: number) {
    const existing = await this.findOwnerMaintenanceFund(tx, ownerId, orgId);
    if (existing) {
      if (existing.isActive !== 1) throw new BadRequestException("Le compte maintenance de ce proprietaire est desactive.");
      return existing;
    }
    const base = `Compte maintenance - ${ownerName}`.slice(0, 200);
    const dup = await tx
      .select({ id: realEstatePropertyFunds.id })
      .from(realEstatePropertyFunds)
      .where(and(eq(realEstatePropertyFunds.organizationId, orgId), eq(realEstatePropertyFunds.name, base)))
      .limit(1);
    const name = dup.length ? `${base} (#${ownerId})` : base;
    const [res] = await tx.insert(realEstatePropertyFunds).values({
      organizationId: orgId,
      propertyId: null,
      name,
      type: "maintenance",
      scope: "shared",
      ownerId,
      allowNegative: 1,
      requireApproval: 0,
      isActive: 1,
    } as any);
    const id = Number((res as any).insertId);
    await this.ensureFundAccounts(tx, {
      id, organizationId: orgId, name, treasurySubAccountId: null, counterpartSubAccountId: null, type: "maintenance", ownerName,
    });
    const [created] = await tx.select().from(realEstatePropertyFunds).where(eq(realEstatePropertyFunds.id, id)).limit(1);
    return created;
  }

  /** Apports / maintenances payees / solde (centimes exacts) par devise d un fonds. */
  async currencyTotals(db: FundDb, fundId: number, orgId: number) {
    const rows = await db
      .select({
        currencyId: realEstateFundMovements.currencyId,
        credit: sql<string>`COALESCE(SUM(CASE WHEN ${realEstateFundMovements.direction} = 'credit' THEN ${realEstateFundMovements.amount} ELSE 0 END), 0)`,
        debit: sql<string>`COALESCE(SUM(CASE WHEN ${realEstateFundMovements.direction} = 'debit' THEN ${realEstateFundMovements.amount} ELSE 0 END), 0)`,
      })
      .from(realEstateFundMovements)
      .where(and(
        eq(realEstateFundMovements.fundId, fundId),
        eq(realEstateFundMovements.organizationId, orgId),
        eq(realEstateFundMovements.status, "true"),
      ))
      .groupBy(realEstateFundMovements.currencyId);
    return rows.map((r) => ({ currencyId: Number(r.currencyId), credit: toCents(r.credit), debit: toCents(r.debit) }));
  }

  // ------------------------------------------------------------------ fonds

  async list(orgId: number) {
    const funds = await this.db
      .select()
      .from(realEstatePropertyFunds)
      // Les comptes maintenance (par proprietaire) ne sont pas des fonds syndic : exclus de cette liste.
      .where(and(eq(realEstatePropertyFunds.organizationId, orgId), sql`${realEstatePropertyFunds.type} <> 'maintenance'`))
      .orderBy(asc(realEstatePropertyFunds.name));
    if (!funds.length) return [];
    const links = await this.db
      .select({ fundId: realEstateFundProperties.fundId, propertyId: realEstateFundProperties.propertyId })
      .from(realEstateFundProperties)
      .where(and(eq(realEstateFundProperties.organizationId, orgId), eq(realEstateFundProperties.isActive, 1)));
    const managerIds = [...new Set(funds.map((f) => f.managerUserId).filter((x): x is number => x != null).map(Number))];
    const mgrRows = managerIds.length
      ? await this.db
          .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, username: users.username })
          .from(users)
          .where(and(inArray(users.id, managerIds), eq(users.organizationId, orgId)))
      : [];
    const mgrName = (id: number | null) => {
      const m = mgrRows.find((x) => Number(x.id) === Number(id));
      return m ? ([m.firstName, m.lastName].filter(Boolean).join(" ") || m.username) : null;
    };
    return funds.map((f) => ({
      ...f,
      managerName: f.managerUserId == null ? null : mgrName(f.managerUserId),
      propertyIds:
        f.scope === "shared"
          ? links.filter((l) => Number(l.fundId) === f.id).map((l) => Number(l.propertyId))
          : f.propertyId
            ? [f.propertyId]
            : [],
    }));
  }

  async create(dto: CreateFundDto, orgId: number) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException("Nom obligatoire.");
    if (dto.scope === "property") {
      if (!dto.propertyId) throw new BadRequestException("propertyId est obligatoire pour un fonds de bien.");
    } else if (!dto.propertyIds?.length) {
      throw new BadRequestException("propertyIds est obligatoire pour un fonds partage.");
    }
    const id = await this.db.transaction(async (tx) => {
      const dup = await tx
        .select({ id: realEstatePropertyFunds.id })
        .from(realEstatePropertyFunds)
        .where(and(eq(realEstatePropertyFunds.organizationId, orgId), eq(realEstatePropertyFunds.name, name)))
        .limit(1);
      if (dup.length) throw new ConflictException("Un fonds porte deja ce nom.");
      const propertyIds = await this.assertPropertiesInOrg(
        tx,
        dto.scope === "property" ? [dto.propertyId as number] : (dto.propertyIds as number[]),
        orgId,
      );
      const [res] = await tx.insert(realEstatePropertyFunds).values({
        organizationId: orgId,
        propertyId: dto.scope === "property" ? (dto.propertyId as number) : null,
        name,
        type: "syndic",
        scope: dto.scope,
        allowNegative: dto.allowNegative ? 1 : 0,
        isActive: 1,
      } as any);
      const fundId = Number((res as any).insertId);
      if (dto.scope === "shared") {
        await tx
          .insert(realEstateFundProperties)
          .values(propertyIds.map((propertyId) => ({ organizationId: orgId, fundId, propertyId, isActive: 1 })));
      }
      await this.ensureFundAccounts(tx, {
        id: fundId,
        organizationId: orgId,
        name,
        treasurySubAccountId: null,
        counterpartSubAccountId: null,
      });
      return fundId;
    });
    return this.getFund(id, orgId);
  }

  async update(fundId: number, dto: UpdateFundDto, orgId: number) {
    await this.db.transaction(async (tx) => {
      const fund = await this.lockFund(tx, fundId, orgId);
      const set: Record<string, unknown> = {};
      if (dto.name !== undefined) {
        const name = dto.name.trim();
        if (!name) throw new BadRequestException("Nom obligatoire.");
        if (name !== fund.name) {
          const dup = await tx
            .select({ id: realEstatePropertyFunds.id })
            .from(realEstatePropertyFunds)
            .where(and(eq(realEstatePropertyFunds.organizationId, orgId), eq(realEstatePropertyFunds.name, name)))
            .limit(1);
          if (dup.length) throw new ConflictException("Un fonds porte deja ce nom.");
        }
        set.name = name;
      }
      if (dto.isActive !== undefined) {
        if (!dto.isActive && fund.isActive === 1) {
          const rows = await this.balanceRows(tx, fundId, orgId);
          const perCurrency = new Map<number, bigint>();
          for (const r of rows) perCurrency.set(r.currencyId, (perCurrency.get(r.currencyId) ?? ZERO) + r.cents);
          for (const [cur, cents] of perCurrency) {
            if (cents !== ZERO) {
              throw new BadRequestException(
                `Desactivation refusee : solde non nul (${fromCents(cents)}, devise ${cur}). Videz le fonds d'abord.`,
              );
            }
          }
        }
        set.isActive = dto.isActive ? 1 : 0;
      }
      if (dto.managerUserId !== undefined) {
        // 0 / null = retirer le gestionnaire ; sinon un seul compte, de la meme organisation, avec le droit de declarer.
        if (!dto.managerUserId) set.managerUserId = null;
        else {
          await this.assertManagerUser(tx, Number(dto.managerUserId), orgId);
          set.managerUserId = Number(dto.managerUserId);
        }
      }
      if (dto.requireApproval !== undefined) set.requireApproval = dto.requireApproval ? 1 : 0;
      if (dto.allowNegative !== undefined) set.allowNegative = dto.allowNegative ? 1 : 0;
      if (dto.treasurySubAccountId !== undefined && Number(dto.treasurySubAccountId) !== Number(fund.treasurySubAccountId)) {
        await this.assertCashSubAccount(tx, Number(dto.treasurySubAccountId), orgId);
        const [used] = await tx
          .select({ id: realEstateFundMovements.id })
          .from(realEstateFundMovements)
          .where(and(eq(realEstateFundMovements.fundId, fundId), eq(realEstateFundMovements.organizationId, orgId), eq(realEstateFundMovements.status, "true")))
          .limit(1);
        if (used) throw new BadRequestException("Le fonds a deja des mouvements : sa caisse ne peut plus changer.");
        set.treasurySubAccountId = Number(dto.treasurySubAccountId);
      }
      if (Object.keys(set).length) {
        await tx
          .update(realEstatePropertyFunds)
          .set(set as any)
          .where(and(eq(realEstatePropertyFunds.id, fundId), eq(realEstatePropertyFunds.organizationId, orgId)));
      }
    });
    return this.getFund(fundId, orgId);
  }

  async setProperties(fundId: number, propertyIds: number[], orgId: number) {
    await this.db.transaction(async (tx) => {
      const fund = await this.lockFund(tx, fundId, orgId);
      if (fund.scope !== "shared") throw new BadRequestException("Seul un fonds partage a une liste de biens.");
      const wanted = await this.assertPropertiesInOrg(tx, propertyIds, orgId);
      if (!wanted.length) throw new BadRequestException("Au moins un bien est requis.");
      const existing = await tx
        .select({
          id: realEstateFundProperties.id,
          propertyId: realEstateFundProperties.propertyId,
          isActive: realEstateFundProperties.isActive,
        })
        .from(realEstateFundProperties)
        .where(and(eq(realEstateFundProperties.fundId, fundId), eq(realEstateFundProperties.organizationId, orgId)));
      const byProp = new Map(existing.map((e) => [Number(e.propertyId), e]));
      for (const pid of wanted) {
        const row = byProp.get(pid);
        if (!row) {
          await tx.insert(realEstateFundProperties).values({ organizationId: orgId, fundId, propertyId: pid, isActive: 1 });
        } else if (row.isActive !== 1) {
          await tx.update(realEstateFundProperties).set({ isActive: 1 }).where(eq(realEstateFundProperties.id, row.id));
        }
      }
      for (const e of existing) {
        if (e.isActive === 1 && !wanted.includes(Number(e.propertyId))) {
          await tx.update(realEstateFundProperties).set({ isActive: 0 }).where(eq(realEstateFundProperties.id, e.id));
        }
      }
    });
    return { fundId, propertyIds: [...new Set(propertyIds)] };
  }

  // ------------------------------------------------------------------ solde

  async balance(fundId: number, orgId: number) {
    await this.getFund(fundId, orgId);
    const rows = await this.balanceRows(this.db, fundId, orgId);
    const curIds = [...new Set(rows.map((r) => r.currencyId))];
    const props = [...new Set(rows.map((r) => r.propertyId).filter((p): p is number => p != null))];
    const curRows = curIds.length
      ? await this.db
          .select({ id: currencies.id, code: currencies.currencyCode, symbol: currencies.currencySymbol })
          .from(currencies)
          .where(inArray(currencies.id, curIds))
      : [];
    const propRows = props.length
      ? await this.db
          .select({ id: realEstateProperties.id, name: realEstateProperties.name })
          .from(realEstateProperties)
          .where(and(inArray(realEstateProperties.id, props), eq(realEstateProperties.organizationId, orgId)))
      : [];
    return {
      fundId,
      currencies: curIds.map((currencyId) => {
        const c = curRows.find((x) => Number(x.id) === currencyId);
        const mine = rows.filter((r) => r.currencyId === currencyId);
        return {
          currencyId,
          currencyCode: c?.code ?? null,
          currencySymbol: c?.symbol ?? null,
          balance: fromCents(mine.reduce((a, r) => a + r.cents, ZERO)),
          byProperty: mine.map((r) => ({
            propertyId: r.propertyId,
            propertyName: r.propertyId == null ? "Commun" : (propRows.find((p) => Number(p.id) === r.propertyId)?.name ?? null),
            balance: fromCents(r.cents),
          })),
        };
      }),
    };
  }

  async movements(fundId: number, q: FundMovementsQueryDto, orgId: number) {
    const fund = await this.getFund(fundId, orgId);
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const where = and(
      eq(realEstateFundMovements.fundId, fundId),
      eq(realEstateFundMovements.organizationId, orgId),
      ...(q.from ? [gte(realEstateFundMovements.movementDate, q.from.slice(0, 10))] : []),
      ...(q.to ? [lte(realEstateFundMovements.movementDate, q.to.slice(0, 10))] : []),
      ...(q.propertyId ? [eq(realEstateFundMovements.propertyId, q.propertyId)] : []),
      ...(q.sourceType ? [eq(realEstateFundMovements.sourceType, q.sourceType)] : []),
    );
    const data = await this.db
      .select()
      .from(realEstateFundMovements)
      .where(where)
      .orderBy(desc(realEstateFundMovements.movementDate), desc(realEstateFundMovements.id))
      .limit(limit)
      .offset((page - 1) * limit);
    const [tot] = await this.db.select({ total: sql<number>`COUNT(*)` }).from(realEstateFundMovements).where(where);
    return { data: await this.enrichMovements(data, orgId, fund), total: Number(tot?.total ?? 0), page, limit };
  }

  /**
   * Lecture seule : ajoute a chaque mouvement un libelle metier (sans code technique), le bien,
   * qui l a saisi / annule et l origine (depense, versement maintenance, paiement de loyer).
   * Aucun montant de loyer n est expose (la liste est aussi lue par le gestionnaire syndic).
   */
  private async enrichMovements(rows: any[], orgId: number, fundRow: { type?: string | null; name?: string | null }) {
    if (!rows.length) return rows;
    const ids = (type: string) => [...new Set(rows.filter((r) => r.sourceType === type && r.sourceId != null).map((r) => Number(r.sourceId)))];
    const nameOf = (u: any) => [u?.firstName, u?.lastName].filter(Boolean).join(" ") || u?.username || null;

    const userIds = [...new Set(rows.flatMap((r) => [r.createdBy, r.voidedBy]).filter((v) => v != null).map(Number))];
    const userRows = userIds.length
      ? await this.db.select({ id: users.id, firstName: users.firstName, lastName: users.lastName, username: users.username }).from(users).where(inArray(users.id, userIds))
      : [];
    const userMap = new Map(userRows.map((u: any) => [Number(u.id), nameOf(u)]));

    const propIds = [...new Set(rows.map((r) => r.propertyId).filter((v) => v != null).map(Number))];
    const propRows = propIds.length
      ? await this.db.select({ id: realEstateProperties.id, name: realEstateProperties.name }).from(realEstateProperties).where(inArray(realEstateProperties.id, propIds))
      : [];
    const propMap = new Map(propRows.map((p: any) => [Number(p.id), p.name as string]));

    const expIds = ids("property_expense");
    const expRows = expIds.length
      ? await this.db
          .select({
            id: realEstatePropertyExpenses.id,
            description: realEstatePropertyExpenses.description,
            category: realEstatePropertyExpenses.category,
            expenseDate: realEstatePropertyExpenses.expenseDate,
            vendorName: realEstatePropertyExpenses.vendorName,
            supplierName: suppliers.name,
            receiptUrl: realEstatePropertyExpenses.receiptUrl,
            notes: realEstatePropertyExpenses.notes,
            propertyId: realEstatePropertyExpenses.propertyId,
          })
          .from(realEstatePropertyExpenses)
          .leftJoin(suppliers, eq(suppliers.id, realEstatePropertyExpenses.supplierId))
          .where(and(inArray(realEstatePropertyExpenses.id, expIds), eq(realEstatePropertyExpenses.organizationId, orgId)))
      : [];
    const expMap = new Map(expRows.map((e: any) => [Number(e.id), e]));

    const mpIds = ids("maintenance_payment");
    const mpRows = mpIds.length
      ? await this.db
          .select({
            id: realEstateMaintenanceCostPayments.id,
            ticketId: realEstateMaintenanceCostPayments.ticketId,
            receiptUrl: realEstateMaintenanceCostPayments.receiptUrl,
            description: realEstateMaintenanceCosts.description,
            vendorName: realEstateMaintenanceCosts.vendorName,
          })
          .from(realEstateMaintenanceCostPayments)
          .leftJoin(realEstateMaintenanceCosts, eq(realEstateMaintenanceCosts.id, realEstateMaintenanceCostPayments.costId))
          .where(and(inArray(realEstateMaintenanceCostPayments.id, mpIds), eq(realEstateMaintenanceCostPayments.organizationId, orgId)))
      : [];
    const mpMap = new Map(mpRows.map((m: any) => [Number(m.id), m]));

    const rentIds = ids("tenant_syndic");
    const rentRows = rentIds.length
      ? await this.db
          .select({
            id: realEstateRentPayments.id,
            paymentDate: realEstateRentPayments.paymentDate,
            leaseId: realEstateRentPayments.leaseId,
            unitName: realEstateUnits.name,
            firstName: users.firstName,
            lastName: users.lastName,
            username: users.username,
          })
          .from(realEstateRentPayments)
          .leftJoin(realEstateLeases, eq(realEstateLeases.id, realEstateRentPayments.leaseId))
          .leftJoin(realEstateUnits, eq(realEstateUnits.id, realEstateLeases.unitId))
          .leftJoin(users, eq(users.id, realEstateLeases.tenantId))
          .where(and(inArray(realEstateRentPayments.id, rentIds), eq(realEstateRentPayments.organizationId, orgId)))
      : [];
    const rentMap = new Map(rentRows.map((r: any) => [Number(r.id), r]));

    return rows.map((r) => {
      const sid = r.sourceId != null ? Number(r.sourceId) : null;
      const propertyName = r.propertyId != null ? propMap.get(Number(r.propertyId)) ?? null : null;
      let origin: Record<string, unknown> | null = null;
      let label: string | null = null;
      if (r.sourceType === "property_expense" && sid != null) {
        const e: any = expMap.get(sid);
        if (e) {
          label = e.description;
          origin = {
            kind: "property_expense", id: sid, description: e.description, category: e.category, date: e.expenseDate,
            vendor: e.supplierName || e.vendorName || null, receiptUrl: e.receiptUrl || null, notes: e.notes || null,
            propertyName: propMap.get(Number(e.propertyId)) ?? propertyName,
          };
        }
      } else if (r.sourceType === "maintenance_payment" && sid != null) {
        const m: any = mpMap.get(sid);
        if (m) {
          label = m.description;
          origin = { kind: "maintenance_payment", id: sid, ticketId: Number(m.ticketId), description: m.description, vendor: m.vendorName || null, receiptUrl: m.receiptUrl || null, propertyName };
        }
      } else if (r.sourceType === "tenant_syndic" && sid != null) {
        const p: any = rentMap.get(sid);
        if (p) origin = { kind: "rent_payment", id: sid, date: p.paymentDate, tenantName: nameOf(p), unitName: p.unitName ?? null, propertyName };
      } else if (sid != null) {
        origin = { kind: r.sourceType, id: sid, propertyName };
      }
      const displayLabel = fundMovementParticulars({
        fundType: fundRow?.type,
        fundName: fundRow?.name ?? "",
        propertyName,
        sourceType: r.sourceType,
        direction: r.direction,
        note: r.note,
        label,
      });
      return {
        ...r,
        displayLabel,
        cleanNote: cleanFundNote(r.note),
        propertyName,
        createdByName: r.createdBy != null ? userMap.get(Number(r.createdBy)) ?? null : null,
        voidedByName: r.voidedBy != null ? userMap.get(Number(r.voidedBy)) ?? null : null,
        origin,
      };
    });
  }

  // -------------------------------------------------------------- mouvements

  /**
   * Point d entree unique des mouvements (manuels ET futures sources : frais de bail, charges,
   * maintenance, paie). A appeler DANS une transaction (tx). Verrouille la ligne du fonds
   * (FOR UPDATE) pour serialiser le controle de solde. Idempotent sur (org, sourceType, sourceId).
   * NB : LedgerService.post ouvre sa propre transaction (connexion distincte) ; une erreur de
   * l ecriture fait echouer et annuler le mouvement, la cle d idempotence protege les rejeux.
   */
  async recordMovement(tx: FundDb, input: RecordMovementInput) {
    const { orgId } = input;
    if (input.direction !== "credit" && input.direction !== "debit") {
      throw new BadRequestException("Sens invalide (credit | debit).");
    }
    let cents: bigint;
    try {
      cents = toCents(input.amount);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (cents <= ZERO) throw new BadRequestException("Le montant doit etre strictement positif.");
    if (!input.currencyId) throw new BadRequestException("La devise est obligatoire.");

    const fund = await this.lockFund(tx, input.fundId, orgId);
    if (fund.isActive !== 1) throw new BadRequestException("Ce fonds est desactive.");

    if (input.sourceId != null) {
      const existing = await tx
        .select()
        .from(realEstateFundMovements)
        .where(
          and(
            eq(realEstateFundMovements.organizationId, orgId),
            eq(realEstateFundMovements.sourceType, input.sourceType),
            eq(realEstateFundMovements.sourceId, input.sourceId),
            eq(realEstateFundMovements.status, "true"),
          ),
        )
        .limit(1);
      if (existing.length) return { movement: existing[0], idempotent: true };
    }

    const [cur] = await tx
      .select({ id: currencies.id })
      .from(currencies)
      .where(and(eq(currencies.id, input.currencyId), eq(currencies.status, "true")))
      .limit(1);
    if (!cur) throw new BadRequestException("Devise inconnue ou inactive.");

    if (input.propertyId != null) {
      await this.assertPropertiesInOrg(tx, [input.propertyId], orgId);
      // Compte maintenance du proprietaire : couvre tous ses biens (pas de liste de biens rattaches).
      if (fund.type === "maintenance") {
        const [pr] = await tx
          .select({ ownerId: realEstateProperties.ownerId })
          .from(realEstateProperties)
          .where(and(eq(realEstateProperties.id, input.propertyId), eq(realEstateProperties.organizationId, orgId)))
          .limit(1);
        if (!pr || Number(pr.ownerId) !== Number(fund.ownerId)) throw new BadRequestException("Ce bien n'appartient pas au proprietaire de ce compte maintenance.");
      } else if (fund.scope === "shared") {
        const link = await tx
          .select({ id: realEstateFundProperties.id })
          .from(realEstateFundProperties)
          .where(
            and(
              eq(realEstateFundProperties.fundId, fund.id),
              eq(realEstateFundProperties.propertyId, input.propertyId),
              eq(realEstateFundProperties.organizationId, orgId),
              eq(realEstateFundProperties.isActive, 1),
            ),
          )
          .limit(1);
        if (!link.length) throw new BadRequestException("Ce bien n'est pas couvert par ce fonds.");
      } else if (Number(fund.propertyId) !== input.propertyId) {
        throw new BadRequestException("Ce bien n'est pas celui de ce fonds.");
      }
    }

    if (input.fundingLines && input.direction !== "credit") {
      throw new BadRequestException("Lignes d origine reservees a un versement au fonds (credit).");
    }
    if (input.direction === "debit" && fund.allowNegative !== 1) {
      const available = await this.currencyBalanceCents(tx, fund.id, orgId, input.currencyId);
      if (available - cents < ZERO) {
        throw new BadRequestException(
          `Solde insuffisant dans le fonds : disponible ${fromCents(available)}, demande ${fromCents(cents)} (devise ${input.currencyId}).`,
        );
      }
    }

    const { treasuryId, counterpartId } = await this.ensureFundAccounts(tx, fund);
    const isMaint = fund.type === "maintenance";
    const amountStr = fromCents(cents);
    // Nom du bien pour le libelle metier de l ecriture (lecture seule, org verifiee plus haut).
    let propertyName: string | null = null;
    if (input.propertyId != null) {
      const [pn] = await tx
        .select({ name: realEstateProperties.name })
        .from(realEstateProperties)
        .where(and(eq(realEstateProperties.id, input.propertyId), eq(realEstateProperties.organizationId, orgId)))
        .limit(1);
      propertyName = pn?.name ?? null;
    }

    const [ins] = await tx.insert(realEstateFundMovements).values({
      organizationId: orgId,
      fundId: fund.id,
      propertyId: input.propertyId ?? null,
      movementDate: input.movementDate.slice(0, 10),
      direction: input.direction,
      amount: amountStr,
      currencyId: input.currencyId,
      paymentMethod: input.paymentMethod ?? null,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      note: input.note ?? null,
      status: "true",
      createdBy: input.userId ?? null,
    } as any);
    const movementId = Number((ins as any).insertId);

    const isCredit = input.direction === "credit";
    const entry = await this.ledger.post(
      {
        date: input.movementDate.slice(0, 10),
        reference: `FUND-${fund.id}-${movementId}`,
        particulars: fundMovementParticulars({
          fundType: fund.type,
          fundName: fund.name,
          propertyName,
          sourceType: input.sourceType,
          direction: input.direction,
          note: input.note,
          label: input.label,
        }),
        sourceModule: FUND_SOURCE_MODULE,
        relatedId: String(fund.id),
        currencyId: input.currencyId,
        idempotencyKey: `fund-movement:${movementId}`,
        lines: [
          {
            accountId: isCredit ? treasuryId : counterpartId,
            side: "DEBIT",
            amount: Number(amountStr),
            description: isCredit ? (isMaint ? "Caisse maintenance" : "Compte syndic") : (isMaint ? "Apport maintenance" : "Fonds syndic"),
          },
          {
            accountId: isCredit ? counterpartId : treasuryId,
            side: "CREDIT",
            amount: Number(amountStr),
            description: isCredit ? (isMaint ? "Apport maintenance" : "Fonds syndic") : (isMaint ? "Caisse maintenance" : "Compte syndic"),
          },
          ...(input.fundingLines
            ? [
                { accountId: input.fundingLines.debitAccountId, side: "DEBIT" as const, amount: Number(amountStr), description: input.fundingLines.debitLabel ?? "Origine des fonds" },
                { accountId: input.fundingLines.creditAccountId, side: "CREDIT" as const, amount: Number(amountStr), description: input.fundingLines.creditLabel ?? "Transfert vers le compte syndic" },
              ]
            : []),
        ],
      },
      orgId,
      input.userId ?? undefined,
    );
    const journalEntryId = entry?.id ? Number(entry.id) : null;
    if (journalEntryId) {
      await tx.update(realEstateFundMovements).set({ journalEntryId }).where(eq(realEstateFundMovements.id, movementId));
    }
    return {
      movement: {
        id: movementId,
        organizationId: orgId,
        fundId: fund.id,
        propertyId: input.propertyId ?? null,
        movementDate: input.movementDate.slice(0, 10),
        direction: input.direction,
        amount: amountStr,
        currencyId: input.currencyId,
        sourceType: input.sourceType,
        sourceId: input.sourceId ?? null,
        journalEntryId,
        status: "true",
      },
      idempotent: false,
    };
  }

  /** Sous-compte de contrepartie (passif Fonds syndic) d un fonds : credite par une charge payee par le fonds. */
  async counterpartAccountId(tx: FundDb, fundId: number, orgId: number): Promise<number> {
    const fund = await this.lockFund(tx, fundId, orgId);
    const { counterpartId } = await this.ensureFundAccounts(tx, fund);
    return counterpartId;
  }

  /** Verifie qu un fonds actif existe dans l organisation (pre-controle avant d enregistrer une charge). */
  async assertFundUsable(fundId: number, orgId: number) {
    const fund = await this.getFund(fundId, orgId);
    if (fund.isActive !== 1) throw new BadRequestException("Ce fonds est desactive.");
    return fund;
  }

  /**
   * Annule le mouvement ACTIF d une source (flux interne : annulation d une charge, d un versement).
   * Pas de controle admin (l appelant a deja ses propres droits) ; contre-passe l ecriture du mouvement.
   * Sans mouvement actif : no-op (retourne null). Un debit annule rend le solde, jamais de blocage.
   */
  async voidBySource(sourceType: string, sourceId: number, reason: string, orgId: number, userId?: number | null) {
    const rows = await this.db
      .select()
      .from(realEstateFundMovements)
      .where(
        and(
          eq(realEstateFundMovements.organizationId, orgId),
          eq(realEstateFundMovements.sourceType, sourceType),
          eq(realEstateFundMovements.sourceId, sourceId),
          eq(realEstateFundMovements.status, "true"),
        ),
      )
      .limit(1);
    const found = rows[0];
    if (!found) return null;
    return this.db.transaction(async (tx) => {
      const fund = await this.lockFund(tx, Number(found.fundId), orgId);
      const [mv] = await tx
        .select()
        .from(realEstateFundMovements)
        .where(and(eq(realEstateFundMovements.id, found.id), eq(realEstateFundMovements.status, "true")))
        .limit(1);
      if (!mv) return null;
      if (mv.direction === "credit" && fund.allowNegative !== 1) {
        const available = await this.currencyBalanceCents(tx, fund.id, orgId, Number(mv.currencyId));
        if (available - toCents(mv.amount) < ZERO) {
          throw new BadRequestException("Annulation impossible : le solde du fonds deviendrait negatif.");
        }
      }
      const why = (reason || "Annulation").trim().slice(0, 255);
      await tx
        .update(realEstateFundMovements)
        .set({ status: "false", voidedAt: sql`CURRENT_TIMESTAMP` as any, voidedBy: userId || null, voidReason: why })
        .where(eq(realEstateFundMovements.id, mv.id));
      let reversalEntryId: number | null = null;
      if (mv.journalEntryId) {
        const rev = await this.ledger.reverse(Number(mv.journalEntryId), `Annulation mouvement fonds #${mv.id} : ${why}`.slice(0, 200), orgId, userId || undefined);
        reversalEntryId = rev?.reversalEntryId ?? null;
      }
      return { id: Number(mv.id), status: "false", reversalEntryId };
    });
  }

  /** Mouvement manuel (opening | owner_deposit | adjustment) saisi depuis l API. */
  async createManualMovement(fundId: number, dto: CreateFundMovementDto, orgId: number, userId: number) {
    if (!MANUAL_SOURCE_TYPES.includes(dto.sourceType)) {
      throw new BadRequestException("Type de mouvement manuel invalide.");
    }
    return this.db.transaction((tx) =>
      this.recordMovement(tx, {
        fundId,
        orgId,
        direction: dto.direction,
        amount: dto.amount,
        currencyId: dto.currencyId,
        movementDate: dto.date,
        sourceType: dto.sourceType,
        sourceId: null,
        propertyId: dto.propertyId ?? null,
        paymentMethod: dto.paymentMethod,
        note: dto.note ?? null,
        userId,
      }),
    );
  }

  /**
   * Annulation logique + contre-passation ledger. Admin de l organisation requis.
   * `manualOnly` (defaut) : l API n annule que les mouvements manuels ; les mouvements issus
   * d une source (frais, charge, maintenance, paie) s annulent via leur propre flux.
   */
  async voidMovement(
    fundId: number,
    movementId: number,
    reason: string,
    orgId: number,
    userId: number,
    roleId: number,
    manualOnly = true,
  ) {
    if (!reason || !reason.trim()) throw new BadRequestException("Un motif est obligatoire.");
    await this.assertOrgAdmin(roleId, orgId);
    return this.db.transaction(async (tx) => {
      const fund = await this.lockFund(tx, fundId, orgId);
      const rows = await tx
        .select()
        .from(realEstateFundMovements)
        .where(
          and(
            eq(realEstateFundMovements.id, movementId),
            eq(realEstateFundMovements.fundId, fundId),
            eq(realEstateFundMovements.organizationId, orgId),
          ),
        )
        .limit(1);
      const mv = rows[0];
      if (!mv) throw new NotFoundException("Mouvement introuvable.");
      if (mv.status !== "true") throw new ConflictException("Mouvement deja annule.");
      if (manualOnly && !MANUAL_SOURCE_TYPES.includes(mv.sourceType)) {
        throw new BadRequestException("Ce mouvement provient d'une autre operation : annulez-la depuis sa source.");
      }
      if (mv.direction === "credit" && fund.allowNegative !== 1) {
        const available = await this.currencyBalanceCents(tx, fundId, orgId, Number(mv.currencyId));
        if (available - toCents(mv.amount) < ZERO) {
          throw new BadRequestException(
            `Annulation impossible : le solde deviendrait negatif (disponible ${fromCents(available)}, mouvement ${mv.amount}).`,
          );
        }
      }
      const why = reason.trim().slice(0, 255);
      await tx
        .update(realEstateFundMovements)
        .set({ status: "false", voidedAt: sql`CURRENT_TIMESTAMP` as any, voidedBy: userId || null, voidReason: why })
        .where(eq(realEstateFundMovements.id, movementId));
      let reversal: { reversalEntryId: number } | null = null;
      if (mv.journalEntryId) {
        reversal = await this.ledger.reverse(
          Number(mv.journalEntryId),
          `Annulation mouvement fonds #${movementId} : ${why}`.slice(0, 200),
          orgId,
          userId || undefined,
        );
      }
      return { id: movementId, status: "false", voidReason: why, reversalEntryId: reversal?.reversalEntryId ?? null };
    });
  }
}
