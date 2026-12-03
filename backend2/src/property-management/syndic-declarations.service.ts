import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { readStoredDocument } from "../common/stored-document";
import { DRIZZLE } from "../database/database.constants";
import {
  currencies,
  permissions,
  realEstateFundDeclarations,
  realEstateFundMovements,
  realEstateLeases,
  realEstateProperties,
  realEstatePropertyExpenses,
  realEstateUnits,
  rolePermissions,
  roles,
  users,
} from "../database/schema";
import type { Database } from "../database/types";
import { toCents } from "../real-estate-funds/fund-money";
import { FundsService } from "../real-estate-funds/funds.service";
import type { CreatePropertyExpenseDto } from "./dto/property-management.dto";
import type { CreateSyndicDeclarationDto, SyndicDeclarationKind } from "./dto/syndic-declaration.dto";
import { LeaseSyndicService } from "./lease-syndic.service";
import { ObjectStorageService } from "./object-storage.service";
import { PropertyManagementService } from "./property-management.service";
import { assertFundAccess, type SyndicFundAccess } from "./syndic-fund.guard";

const PROCESSING = "processing";
const todayStr = () => new Date().toISOString().slice(0, 10);
const nowStr = () => new Date().toISOString().slice(0, 19).replace("T", " ");

/**
 * Declarations du gestionnaire syndic. Une declaration "pending" n a AUCUN effet (ni compta, ni solde).
 * A l approbation (ou directement si le fonds a require_approval = 0) on appelle les vrais chemins :
 * - tenant_syndic  : lignes real_estate_lease_fee_payments + mouvement credit du fonds (recordSyndicPart) ;
 * - expense / staff_payment : createPropertyExpense avec fundId force (debit du fonds, aucune charge de l org).
 * Idempotence : prise de verrou pending -> processing (UPDATE conditionnel) ; un rejeu renvoie la declaration deja approuvee.
 * Le gestionnaire ne recoit JAMAIS de montant de loyer.
 */
@Injectable()
export class SyndicDeclarationsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly funds: FundsService,
    private readonly leaseSyndic: LeaseSyndicService,
    private readonly pm: PropertyManagementService,
    private readonly storage: ObjectStorageService,
  ) {}

  // ------------------------------------------------------------ lecture

  /** Devises actives (id, code, symbole) : choix de la devise d une depense declaree. */
  async activeCurrencies() {
    const rows = await this.db
      .select({ id: currencies.id, code: currencies.currencyCode, symbol: currencies.currencySymbol })
      .from(currencies)
      .where(eq(currencies.status, "true"));
    return rows.map((c) => ({ id: Number(c.id), code: c.code, symbol: c.symbol }));
  }

  /** Mes fonds (ou tous pour un approbateur) avec solde par devise. */
  async myFunds(orgId: number, access: SyndicFundAccess) {
    const all = await this.funds.list(orgId);
    const mine = all.filter((f: any) => access.all || access.fundIds.includes(Number(f.id)));
    const propIds = [...new Set(mine.flatMap((f: any) => f.propertyIds as number[]))];
    const props = propIds.length
      ? await this.db
          .select({ id: realEstateProperties.id, name: realEstateProperties.name })
          .from(realEstateProperties)
          .where(and(inArray(realEstateProperties.id, propIds), eq(realEstateProperties.organizationId, orgId)))
      : [];
    const pending = await this.db
      .select({ fundId: realEstateFundDeclarations.fundId })
      .from(realEstateFundDeclarations)
      .where(and(eq(realEstateFundDeclarations.organizationId, orgId), eq(realEstateFundDeclarations.status, "pending")));
    const out: any[] = [];
    for (const f of mine as any[]) {
      const bal = await this.funds.balance(Number(f.id), orgId);
      out.push({
        id: Number(f.id),
        name: f.name,
        scope: f.scope,
        isActive: f.isActive,
        requireApproval: f.requireApproval,
        managerUserId: f.managerUserId ?? null,
        managerName: f.managerName ?? null,
        treasurySubAccountId: access.all ? f.treasurySubAccountId ?? null : undefined,
        properties: (f.propertyIds as number[]).map((id) => ({ id, name: props.find((p) => Number(p.id) === id)?.name ?? null })),
        balances: bal.currencies.map((c) => ({
          currencyId: c.currencyId,
          currencyCode: c.currencyCode,
          currencySymbol: c.currencySymbol,
          balance: c.balance,
        })),
        pendingCount: pending.filter((p) => Number(p.fundId) === Number(f.id)).length,
      });
    }
    return out;
  }

  /** Locataires du fonds avec le syndic du / paye / restant. Jamais de loyer. */
  async tenants(fundId: number, orgId: number) {
    const all = await this.funds.list(orgId);
    const fund: any = all.find((f: any) => Number(f.id) === fundId);
    if (!fund) throw new NotFoundException("Fonds introuvable.");
    const propertyIds: number[] = fund.propertyIds ?? [];
    if (!propertyIds.length) return [];
    const leases = await this.db
      .select({
        id: realEstateLeases.id,
        propertyId: realEstateLeases.propertyId,
        unitId: realEstateLeases.unitId,
        tenantId: realEstateLeases.tenantId,
        startDate: realEstateLeases.startDate,
        endDate: realEstateLeases.endDate,
        terminationDate: realEstateLeases.terminationDate,
        status: realEstateLeases.status,
        currencyId: realEstateLeases.currencyId,
        unitName: realEstateUnits.name,
        tenantFirstName: users.firstName,
        tenantLastName: users.lastName,
        tenantUsername: users.username,
      })
      .from(realEstateLeases)
      .leftJoin(realEstateUnits, eq(realEstateUnits.id, realEstateLeases.unitId))
      .leftJoin(users, eq(users.id, realEstateLeases.tenantId))
      .where(and(
        eq(realEstateLeases.organizationId, orgId),
        inArray(realEstateLeases.propertyId, propertyIds),
        eq(realEstateLeases.status, "active"),
      ));
    const day = todayStr();
    const out: any[] = [];
    for (const l of leases) {
      const ctx = await this.leaseSyndic.syndicContext(l, orgId, day);
      if (!ctx) continue;
      const dues = ctx.dues.filter((d) => d.fundId === fundId);
      if (!dues.length) continue;
      const cur = await this.currency(ctx.currencyId);
      const sum = (k: "dueCents" | "paidCents" | "remainingCents") => dues.reduce((s, d) => s + d[k], 0);
      out.push({
        leaseId: Number(l.id),
        propertyId: Number(l.propertyId),
        unitName: l.unitName,
        tenantName: [l.tenantFirstName, l.tenantLastName].filter(Boolean).join(" ") || l.tenantUsername || "Locataire",
        currency: cur,
        syndic: {
          totalDue: fmt(sum("dueCents")),
          totalPaid: fmt(sum("paidCents")),
          totalRemaining: fmt(sum("remainingCents")),
          months: dues.slice(-12).map((d) => ({
            month: d.month,
            amountDue: fmt(d.dueCents),
            amountPaid: fmt(d.paidCents),
            remaining: fmt(d.remainingCents),
          })),
        },
      });
    }
    return out;
  }

  private async currency(currencyId: number | null | undefined) {
    if (!currencyId) return null;
    const [c] = await this.db
      .select({ id: currencies.id, code: currencies.currencyCode, symbol: currencies.currencySymbol })
      .from(currencies)
      .where(eq(currencies.id, currencyId))
      .limit(1);
    return c ? { id: Number(c.id), code: c.code, symbol: c.symbol } : null;
  }

  async list(orgId: number, access: SyndicFundAccess, filters: { status?: string; fundId?: number } = {}) {
    if (filters.fundId != null) assertFundAccess(access, filters.fundId);
    if (!access.all && !access.fundIds.length) return [];
    const conds = [eq(realEstateFundDeclarations.organizationId, orgId)];
    if (!access.all) conds.push(inArray(realEstateFundDeclarations.fundId, access.fundIds));
    if (filters.fundId != null) conds.push(eq(realEstateFundDeclarations.fundId, filters.fundId));
    if (filters.status) conds.push(eq(realEstateFundDeclarations.status, filters.status));
    const rows = await this.db
      .select()
      .from(realEstateFundDeclarations)
      .where(and(...conds))
      .orderBy(desc(realEstateFundDeclarations.id))
      .limit(500);
    if (!rows.length) return [];
    const fundList = await this.funds.list(orgId);
    const curIds = [...new Set(rows.map((r) => Number(r.currencyId)))];
    const curRows = await this.db
      .select({ id: currencies.id, code: currencies.currencyCode, symbol: currencies.currencySymbol })
      .from(currencies)
      .where(inArray(currencies.id, curIds));
    const userIds = [...new Set(rows.flatMap((r) => [r.createdBy, r.reviewedBy]).filter((x): x is number => x != null).map(Number))];
    const userRows = userIds.length
      ? await this.db
          .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, username: users.username })
          .from(users)
          .where(and(inArray(users.id, userIds), eq(users.organizationId, orgId)))
      : [];
    const uname = (id: number | null) => {
      const u = userRows.find((x) => Number(x.id) === Number(id));
      return u ? [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username : null;
    };
    const leaseIds = [...new Set(rows.map((r) => Number((r.payloadJson as any)?.leaseId)).filter((x) => x > 0))];
    const leaseRows = leaseIds.length
      ? await this.db
          .select({
            id: realEstateLeases.id,
            unitName: realEstateUnits.name,
            tenantFirstName: users.firstName,
            tenantLastName: users.lastName,
          })
          .from(realEstateLeases)
          .leftJoin(realEstateUnits, eq(realEstateUnits.id, realEstateLeases.unitId))
          .leftJoin(users, eq(users.id, realEstateLeases.tenantId))
          .where(and(inArray(realEstateLeases.id, leaseIds), eq(realEstateLeases.organizationId, orgId)))
      : [];
    return rows.map((r) => {
      const payload = (r.payloadJson ?? {}) as any;
      const lease = leaseRows.find((l) => Number(l.id) === Number(payload.leaseId));
      const c = curRows.find((x) => Number(x.id) === Number(r.currencyId));
      return {
        id: Number(r.id),
        fundId: Number(r.fundId),
        fundName: (fundList as any[]).find((f) => Number(f.id) === Number(r.fundId))?.name ?? null,
        kind: r.kind,
        status: r.status,
        amount: r.amount,
        currencyId: Number(r.currencyId),
        currencyCode: c?.code ?? null,
        currencySymbol: c?.symbol ?? null,
        declaredDate: r.declaredDate,
        description: payload.description ?? null,
        paymentMethod: payload.paymentMethod ?? null,
        category: payload.category ?? null,
        vendorName: payload.vendorName ?? null,
        leaseId: payload.leaseId ?? null,
        unitName: lease?.unitName ?? null,
        tenantName: lease ? [lease.tenantFirstName, lease.tenantLastName].filter(Boolean).join(" ") || null : null,
        hasProof: !!r.proofUrl,
        createdBy: r.createdBy,
        createdByName: uname(r.createdBy),
        reviewedBy: r.reviewedBy,
        reviewedByName: uname(r.reviewedBy),
        reviewedAt: r.reviewedAt,
        reviewReason: r.reviewReason,
        createdAt: r.createdAt,
      };
    });
  }

  async proofFile(id: number, orgId: number, access: SyndicFundAccess) {
    const decl = await this.load(id, orgId);
    assertFundAccess(access, Number(decl.fundId));
    if (!decl.proofUrl) throw new NotFoundException("Justificatif introuvable.");
    return readStoredDocument(this.storage, decl.proofUrl);
  }

  /** Comptes pouvant etre gestionnaire : role avec create-syndicFund (ou role systeme), meme organisation. */
  async managers(orgId: number) {
    const rows = await this.db
      .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, username: users.username, isSystem: roles.isSystem, perm: permissions.name })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .leftJoin(rolePermissions, eq(rolePermissions.roleId, users.roleId))
      .leftJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(users.organizationId, orgId));
    const seen = new Map<number, { id: number; name: string; username: string }>();
    for (const r of rows) {
      if (r.isSystem !== 1 && r.perm !== "create-syndicFund") continue;
      seen.set(Number(r.id), { id: Number(r.id), name: [r.firstName, r.lastName].filter(Boolean).join(" ") || r.username, username: r.username });
    }
    return [...seen.values()];
  }

  // ------------------------------------------------------------ creation

  async create(fundId: number, dto: CreateSyndicDeclarationDto, orgId: number, userId: number, file?: any) {
    const fund: any = await this.funds.assertFundUsable(fundId, orgId);
    let amountCents: bigint;
    try {
      amountCents = toCents(dto.amount);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (amountCents <= BigInt(0)) throw new BadRequestException("Le montant doit etre strictement positif.");
    const cur = await this.currency(dto.currencyId);
    if (!cur) throw new BadRequestException("Devise inconnue.");
    const kind = dto.kind as SyndicDeclarationKind;
    const payload: Record<string, unknown> = {
      description: dto.description.trim(),
      paymentMethod: dto.paymentMethod ?? "cash",
      category: dto.category ?? null,
      vendorName: dto.vendorName?.trim() || null,
    };
    let propertyId: number | null = null;

    if (kind === "tenant_syndic") {
      if (!dto.leaseId) throw new BadRequestException("leaseId est obligatoire pour un syndic recu d un locataire.");
      const lease = await this.loadLease(dto.leaseId, orgId);
      await this.funds.fundForProperty(Number(lease.propertyId), orgId, fundId);
      const plan = await this.planTenantSyndic(lease, fundId, orgId, dto.declaredDate, Number(amountCents), dto.currencyId);
      propertyId = Number(lease.propertyId);
      payload.leaseId = Number(lease.id);
      payload.months = plan.map((p) => p.month);
    } else {
      propertyId = await this.resolveProperty(fund, orgId, dto.propertyId);
      if (kind === "staff_payment" && dto.templateId) {
        const tpl = await this.loadTemplate(dto.templateId, fundId, orgId);
        propertyId = Number(tpl.propertyId);
        payload.templateId = Number(tpl.id);
        payload.category = tpl.category;
      }
      if (!payload.category) payload.category = kind === "staff_payment" ? "guarding" : "other";
    }

    let proofUrl: string | null = null;
    if (file?.buffer) {
      const stored = await this.storage.putDocument(file, `domus/syndic/${orgId}/${fundId}/proofs`);
      proofUrl = stored.objectKey;
    }
    const [ins] = await this.db.insert(realEstateFundDeclarations).values({
      organizationId: orgId,
      fundId,
      propertyId,
      kind,
      payloadJson: payload,
      amount: dto.amount,
      currencyId: dto.currencyId,
      declaredDate: dto.declaredDate.slice(0, 10),
      proofUrl,
      status: "pending",
      createdBy: userId,
    } as any);
    const id = Number((ins as any).insertId);
    if (fund.requireApproval === 0) {
      return this.approveInternal(id, orgId, null, "Validation non requise pour ce fonds (automatique).");
    }
    return this.get(id, orgId);
  }

  private async planTenantSyndic(lease: any, fundId: number, orgId: number, asOf: string, amountCents: number, currencyId: number, executor: any = this.db) {
    const ctx = await this.leaseSyndic.syndicContext(lease, orgId, String(asOf).slice(0, 10), executor);
    if (!ctx) throw new BadRequestException("Ce bail n a pas de syndic actif.");
    const dues = ctx.dues.filter((d) => d.fundId === fundId);
    if (!dues.length) throw new BadRequestException("Le syndic de ce bail n est pas rattache a ce fonds.");
    if (Number(ctx.currencyId) !== Number(currencyId)) throw new BadRequestException("La devise doit etre celle du syndic du bail.");
    if (dues.reduce((s, d) => s + d.remainingCents, 0) <= 0) {
      throw new BadRequestException("Le syndic de ce locataire est deja solde pour les mois echus.");
    }
    return this.leaseSyndic.planAllocation(dues, amountCents, null);
  }

  private async loadLease(leaseId: number, orgId: number) {
    const [lease] = await this.db
      .select({
        id: realEstateLeases.id,
        propertyId: realEstateLeases.propertyId,
        startDate: realEstateLeases.startDate,
        endDate: realEstateLeases.endDate,
        terminationDate: realEstateLeases.terminationDate,
        status: realEstateLeases.status,
        currencyId: realEstateLeases.currencyId,
      })
      .from(realEstateLeases)
      .where(and(eq(realEstateLeases.id, leaseId), eq(realEstateLeases.organizationId, orgId)))
      .limit(1);
    if (!lease) throw new NotFoundException("Bail introuvable.");
    return lease;
  }

  private async loadTemplate(templateId: number, fundId: number, orgId: number) {
    const [tpl] = await this.db
      .select()
      .from(realEstatePropertyExpenses)
      .where(and(
        eq(realEstatePropertyExpenses.id, templateId),
        eq(realEstatePropertyExpenses.organizationId, orgId),
        eq(realEstatePropertyExpenses.fundId, fundId),
        eq(realEstatePropertyExpenses.isActive, 1),
        eq(realEstatePropertyExpenses.isRecurring, 1),
      ))
      .limit(1);
    if (!tpl) throw new BadRequestException("Depense modele introuvable pour ce fonds.");
    return tpl;
  }

  /** Bien de la depense : celui du fonds de bien, ou un bien couvert (obligatoire si plusieurs). */
  private async resolveProperty(fund: any, orgId: number, propertyId?: number) {
    const all = await this.funds.list(orgId);
    const f: any = (all as any[]).find((x) => Number(x.id) === Number(fund.id));
    const covered: number[] = f?.propertyIds ?? [];
    if (propertyId) {
      if (!covered.includes(Number(propertyId))) throw new BadRequestException("Ce bien n est pas couvert par ce fonds.");
      return Number(propertyId);
    }
    if (covered.length === 1) return covered[0];
    throw new BadRequestException("Precisez le bien (propertyId) : ce fonds couvre plusieurs biens.");
  }

  // ------------------------------------------------------------ revue

  private async load(id: number, orgId: number) {
    const [d] = await this.db
      .select()
      .from(realEstateFundDeclarations)
      .where(and(eq(realEstateFundDeclarations.id, id), eq(realEstateFundDeclarations.organizationId, orgId)))
      .limit(1);
    if (!d) throw new NotFoundException("Declaration introuvable.");
    return d;
  }

  async get(id: number, orgId: number) {
    const d = await this.load(id, orgId);
    return { id: Number(d.id), fundId: Number(d.fundId), kind: d.kind, status: d.status, amount: d.amount, currencyId: Number(d.currencyId), declaredDate: d.declaredDate, reviewedBy: d.reviewedBy, reviewedAt: d.reviewedAt, reviewReason: d.reviewReason, resultSourceType: d.resultSourceType, resultSourceId: d.resultSourceId };
  }

  private async claim(id: number, orgId: number, to: string, extra: Record<string, unknown> = {}) {
    const [res] = await this.db
      .update(realEstateFundDeclarations)
      .set({ status: to, ...extra } as any)
      .where(and(
        eq(realEstateFundDeclarations.id, id),
        eq(realEstateFundDeclarations.organizationId, orgId),
        eq(realEstateFundDeclarations.status, "pending"),
      ));
    return Number((res as any)?.affectedRows ?? 0) === 1;
  }

  async approve(id: number, orgId: number, reviewerId: number) {
    return this.approveInternal(id, orgId, reviewerId, null);
  }

  /** reviewerId null = approbation automatique (fonds sans validation requise). Rejeu = renvoie l etat approuve. */
  private async approveInternal(id: number, orgId: number, reviewerId: number | null, autoReason: string | null) {
    const decl = await this.load(id, orgId);
    if (decl.status === "approved") return { ...(await this.get(id, orgId)), idempotent: true };
    if (decl.status !== "pending") throw new ConflictException(`Declaration deja ${decl.status === PROCESSING ? "en cours de traitement" : decl.status}.`);
    if (!(await this.claim(id, orgId, PROCESSING))) {
      const again = await this.load(id, orgId);
      if (again.status === "approved") return { ...(await this.get(id, orgId)), idempotent: true };
      throw new ConflictException("Declaration en cours de traitement ou deja traitee.");
    }
    let result: { sourceType: string; sourceId: number; movementId: number | null };
    try {
      result = await this.applyEffect(decl, orgId);
    } catch (err) {
      // Rien n a ete ecrit (chaque chemin est transactionnel) : on rend la declaration a la revue.
      await this.db
        .update(realEstateFundDeclarations)
        .set({ status: "pending" } as any)
        .where(and(eq(realEstateFundDeclarations.id, id), eq(realEstateFundDeclarations.organizationId, orgId), eq(realEstateFundDeclarations.status, PROCESSING)));
      throw err;
    }
    const at = nowStr();
    await this.db
      .update(realEstateFundDeclarations)
      .set({
        status: "approved",
        reviewedBy: reviewerId,
        reviewedAt: at,
        reviewReason: autoReason,
        resultSourceType: result.sourceType,
        resultSourceId: result.sourceId,
      } as any)
      .where(and(eq(realEstateFundDeclarations.id, id), eq(realEstateFundDeclarations.organizationId, orgId)));
    if (result.movementId) {
      await this.db
        .update(realEstateFundMovements)
        .set({ approvedBy: reviewerId, approvedAt: at } as any)
        .where(and(eq(realEstateFundMovements.id, result.movementId), eq(realEstateFundMovements.organizationId, orgId)));
    }
    return { ...(await this.get(id, orgId)), idempotent: false };
  }

  async reject(id: number, reason: string, orgId: number, reviewerId: number) {
    const motif = String(reason ?? "").trim();
    if (motif.length < 3) throw new BadRequestException("Motif de rejet obligatoire.");
    const decl = await this.load(id, orgId);
    if (decl.status === "rejected") return { ...(await this.get(id, orgId)), idempotent: true };
    if (decl.status !== "pending") throw new ConflictException(`Declaration deja ${decl.status}.`);
    const ok = await this.claim(id, orgId, "rejected", { reviewedBy: reviewerId, reviewedAt: nowStr(), reviewReason: motif });
    if (!ok) throw new ConflictException("Declaration deja traitee.");
    return { ...(await this.get(id, orgId)), idempotent: false };
  }

  // ------------------------------------------------------------ effets reels

  private async movementOf(sourceType: string, sourceId: number, orgId: number): Promise<number | null> {
    const [m] = await this.db
      .select({ id: realEstateFundMovements.id })
      .from(realEstateFundMovements)
      .where(and(
        eq(realEstateFundMovements.organizationId, orgId),
        eq(realEstateFundMovements.sourceType, sourceType),
        eq(realEstateFundMovements.sourceId, sourceId),
        eq(realEstateFundMovements.status, "true"),
      ))
      .limit(1);
    return m ? Number(m.id) : null;
  }

  private async applyEffect(decl: any, orgId: number): Promise<{ sourceType: string; sourceId: number; movementId: number | null }> {
    const payload = (decl.payloadJson ?? {}) as any;
    const fundId = Number(decl.fundId);
    const createdBy = decl.createdBy == null ? null : Number(decl.createdBy);
    const day = String(decl.declaredDate).slice(0, 10);

    if (decl.kind === "tenant_syndic") {
      const lease = await this.loadLease(Number(payload.leaseId), orgId);
      const cents = Number(toCents(decl.amount));
      const rec = await this.db.transaction(async (tx) => {
        const plan = await this.planTenantSyndic(lease, fundId, orgId, day, cents, Number(decl.currencyId), tx);
        return this.leaseSyndic.recordSyndicPart(tx, {
          lease: { id: Number(lease.id), propertyId: Number(lease.propertyId), currencyId: lease.currencyId },
          orgId,
          allocations: plan,
          currencyId: Number(decl.currencyId),
          date: day,
          method: payload.paymentMethod ?? null,
          declarationId: Number(decl.id),
          userId: createdBy,
          note: `Syndic declare par le gestionnaire (declaration ${decl.id}) : ${payload.description ?? ""}`.slice(0, 500),
        });
      });
      if (!rec) throw new BadRequestException("Aucune part syndic a enregistrer.");
      return { sourceType: rec.sourceType, sourceId: rec.sourceId, movementId: rec.movementId };
    }

    if (decl.kind !== "expense" && decl.kind !== "staff_payment") throw new BadRequestException("Type de declaration inconnu.");
    // Reprise apres incident : une depense deja creee pour cette declaration est reutilisee (jamais de doublon).
    const marker = `[syndic-declaration:${decl.id}]`;
    const [existing] = await this.db
      .select({ id: realEstatePropertyExpenses.id })
      .from(realEstatePropertyExpenses)
      .where(and(
        eq(realEstatePropertyExpenses.organizationId, orgId),
        eq(realEstatePropertyExpenses.fundId, fundId),
        eq(realEstatePropertyExpenses.isActive, 1),
        like(realEstatePropertyExpenses.notes, `%${marker}%`),
      ))
      .limit(1);
    let expenseId = existing ? Number(existing.id) : 0;
    if (!expenseId) {
      const prefix = decl.kind === "staff_payment" ? "Paiement personnel" : "Depense";
      const dto = {
        propertyId: Number(decl.propertyId),
        category: payload.category ?? "other",
        description: `${prefix} : ${payload.description ?? ""}`.slice(0, 500),
        amount: decl.amount as unknown as number,
        currencyId: Number(decl.currencyId),
        expenseDate: day,
        vendorName: payload.vendorName ?? undefined,
        paymentMethod: payload.paymentMethod ?? "cash",
        paymentStatus: "paid",
        receiptUrl: decl.proofUrl ?? undefined,
        fundId, // force : jamais la caisse de l organisation
        isRecurring: false,
        paymentPlan: "single",
        notes: `Declare par le gestionnaire ${marker}`,
      } as unknown as CreatePropertyExpenseDto;
      const generated = payload.templateId ? { templateId: Number(payload.templateId), chargePeriod: day.slice(0, 7) } : undefined;
      try {
        const created = await this.pm.createPropertyExpense(dto, orgId, createdBy ?? undefined, generated);
        expenseId = Number((created as { id: number }).id);
      } catch (err) {
        const msg = `${err instanceof Error ? err.message : ""} ${(err as { cause?: { message?: string } })?.cause?.message ?? ""}`;
        if (generated && /duplicate|ER_DUP_ENTRY/i.test(msg)) {
          throw new ConflictException("La charge de ce mois existe deja pour cette depense modele.");
        }
        throw err;
      }
    }
    return { sourceType: "property_expense", sourceId: expenseId, movementId: await this.movementOf("property_expense", expenseId, orgId) };
  }
}

function fmt(cents: number) {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  return `${neg ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
