import { BadRequestException, ConflictException, GoneException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { buildMaterialCleanupPreview, detectServiceCategory } from "./material-cleanup.util";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import type { BatiproProjectScope } from "../auth/decorators/batipro-project-scope.decorator";
import {
  batiproBuildingLevels,
  batiproBuildingModels,
  appSettings,
  batiproAttendance,
  batiproChangeOrders,
  batiproCrews,
  batiproDocumentCounters,
  batiproDocumentLines,
  batiproDocumentTotals,
  batiproDocuments,
  batiproMaterials,
  batiproNotifications,
  batiproPhases,
  batiproProjectAssignments,
  batiproProjectFunds,
  batiproProjects,
  batiproSitePhotos,
  batiproSituations,
  batiproStockMovements,
  batiproSubcontractorLinks,
  batiproSubcontractors,
  batiproTasks,
  batiproWorkers,
  currencies,
  currencyExchanges,
  journalEntries,
  journalEntryLines,
  ledgerPendingEntries,
  projects,
  realEstateProperties,
  realEstateUnits,
  accounts,
  subAccounts,
  supplierTags,
  suppliers,
} from "../database/schema";
import type { Database } from "../database/types";
import { readOrgAppSetting } from "../app-settings/org-app-setting";
import { LedgerService } from "../ledger/ledger.service";
import { TreasuryResolver } from "../ledger/treasury-resolver";
import { TreasuryService, decimalToCents } from "../ledger/treasury.service";
import { ADVANCE_SOURCE_MODULES, centsToDecimal, computeAdvancedByCaisse, defaultSourceKey, ensureProjectFundAccount, parsePaymentSource, type AdvanceLine } from "./project-account";
import { ProjectsService } from "../projects/projects.service";
import { ObjectStorageService } from "../property-management/object-storage.service";
import { BatiproOwnerNotifier } from "./batipro-owner-notifier.service";
import { OcrService } from "./ocr.service";
import { buildPhaseDetail, type PhaseDetailRow, type PoPayInfo } from "./phase-detail.util";
import { buildFundsSummary, convertedPaidCents, disbursedCentsByCurrency, fromCents, hasAtMostTwoDecimals, summarizeFx, toCents, type SpendDoc } from "./funds.util";
import { bucketPhaseSpend } from "./phase-spend.util";
import { spentByNature } from "./spent-by-nature.util";
import { computeSubcontractorFees } from "./subcontractor-fees.util";
import { convertDocsToProjectCurrency, type MultiCurrencyResult } from "./multi-currency-total.util";
import { buildStatement, docDescription, dominantNature, type StatementDoc, type StatementFilter } from "./statement.util";
import { convertToProjectCents, decimalRateToScaled, fxRateToNumber, fxRateToString, invertDecimalRate, parseFxRate } from "./fx.util";
import { parseSupplierDocument } from "./ocr-parser.util";
import { RealtimeDataPublisher } from "../realtime/realtime-data-publisher.service";
import type {
  BulkUpsertAttendanceDto,
  CreateBatiproFundDto,
  ConfirmBatiproDocumentDto,
  UpdateBatiproDocumentFxRateDto,
  UpdateBatiproDocumentCurrencyRatesDto,
  CreateBatiproBuildingLevelDto,
  CreateBatiproBuildingModelDto,
  CreateBatiproChangeOrderDto,
  CreateBatiproCrewDto,
  CreateBatiproDocumentDto,
  CreateBatiproExpenseDto,
  UpdateBatiproExpenseDto,
  CreateBatiproMaterialDto,
  CreateBatiproPhaseDto,
  CreateBatiproProjectDto,
  CreateBatiproSituationDto,
  CreateBatiproSituationDocumentDto,
  CreateStockMovementDto,
  CreateBatiproSubcontractorDto,
  CreateBatiproTaskDto,
  CreateBatiproWorkerDto,
  CreateSubcontractorLinkDto,
  ReceiveBatiproDocumentDto,
  RestockMaterialDto,
  ReviewSubmissionDto,
  SubmitSubcontractorDocumentDto,
  UpdateBatiproAttendanceDto,
  UpdateBatiproBuildingLevelDto,
  UpdateBatiproBuildingModelDto,
  UpdateBatiproChangeOrderDto,
  UpdateBatiproCrewDto,
  UpdateBatiproDocumentDto,
  UpdateBatiproMaterialDto,
  UpdateBatiproPhaseDto,
  UpdateBatiproProjectDto,
  UpdateBatiproSituationDto,
  UpdateBatiproSitePhotoDto,
  UpdateBatiproSubcontractorDto,
  UpdateBatiproTaskDto,
  UpdateBatiproWorkerDto,
} from "./dto/batipro.dto";

@Injectable()
export class BatiproService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly realtime: RealtimeDataPublisher,
    private readonly objectStorage: ObjectStorageService,
    private readonly ledger: LedgerService,
    private readonly ocr: OcrService,
    private readonly projectsService: ProjectsService,
    private readonly ownerNotifier: BatiproOwnerNotifier,
    // Sous-caisses par activite (route "batipro:cash"). Optionnels : sans route, comportement inchange.
    @Optional() private readonly treasuryResolver?: TreasuryResolver,
    @Optional() private readonly treasuryService?: TreasuryService,
  ) {}

  private _treasury?: TreasuryResolver;
  private get treasury(): TreasuryResolver {
    return this.treasuryResolver ?? (this._treasury ??= new TreasuryResolver(this.db));
  }

  /** Substitution du role "cash" par la sous-caisse BatiPro si une route existe ; {} sinon (comportement actuel). */
  private async cashRouteOverrides(orgId: number): Promise<{ accountOverrides?: Record<string, number> }> {
    const routed = await this.treasury.findRoute(orgId, "batipro", "cash");
    return routed != null ? { accountOverrides: { cash: routed } } : {};
  }


  // ── Compte reserve par chantier + compte source des paiements ─────────────
  private ensureProjectAccount(projectId: number, orgId: number) {
    return ensureProjectFundAccount(this.db, orgId, projectId);
  }

  /** Solde (debit - credit) d'un compte par devise d'ecriture, en centimes exacts. */
  private async accountBalancesByCurrency(orgId: number, accountId: number) {
    const rows = await this.db
      .select({
        currencyId: journalEntries.currencyId,
        currencyCode: currencies.currencyCode,
        debit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'DEBIT' then ${journalEntryLines.amount} else 0 end), 0)`,
        credit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'CREDIT' then ${journalEntryLines.amount} else 0 end), 0)`,
      })
      .from(journalEntryLines)
      .innerJoin(journalEntries, eq(journalEntries.id, journalEntryLines.entryId))
      .leftJoin(currencies, eq(currencies.id, journalEntries.currencyId))
      .where(and(eq(journalEntryLines.organizationId, orgId), eq(journalEntries.organizationId, orgId), eq(journalEntryLines.accountId, accountId)))
      .groupBy(journalEntries.currencyId, currencies.currencyCode);
    return rows.map((r) => ({
      currencyId: r.currencyId != null ? Number(r.currencyId) : null,
      currencyCode: r.currencyCode ?? null,
      balanceCents: decimalToCents(r.debit) - decimalToCents(r.credit),
    }));
  }

  /**
   * Compte source d'un paiement : absent = comportement historique (caisse BatiPro routee, sinon Cash) ;
   * project_fund = compte reserve du chantier (cree si absent) ; treasury:cash = idem historique ;
   * treasury:bank|mobile_money = compte par defaut ; treasury:<id> = sous-caisse existante (jamais le compte d'un autre chantier).
   * Seul le compte choisi est credite ; le paiement garde la dimension du chantier.
   */
  private async resolvePaymentSourceOverrides(projectId: number, orgId: number, raw?: string | null): Promise<{ accountOverrides?: Record<string, number> }> {
    const choice = parsePaymentSource(raw);
    if (!choice || (choice.kind === "treasury" && choice.method === "cash")) return this.cashRouteOverrides(orgId);
    if (choice.kind === "project_fund") return { accountOverrides: { cash: await this.ensureProjectAccount(projectId, orgId) } };
    if (choice.kind === "treasury") return { accountOverrides: { cash: await this.treasury.resolveByName(orgId, choice.method) } };
    if (!this.treasuryService || !(await this.treasuryService.isTreasuryAccount(orgId, choice.accountId))) {
      throw new BadRequestException("Compte de tresorerie source inconnu pour cette organisation.");
    }
    const [row] = await this.db.select({ name: subAccounts.name }).from(subAccounts).where(and(eq(subAccounts.id, choice.accountId), eq(subAccounts.organizationId, orgId))).limit(1);
    const [proj] = await this.db.select({ fundAccountId: batiproProjects.fundAccountId }).from(batiproProjects).where(and(eq(batiproProjects.id, projectId), eq(batiproProjects.organizationId, orgId))).limit(1);
    if (/^caisse chantier /i.test(String(row?.name ?? "")) && Number(proj?.fundAccountId) !== choice.accountId) {
      throw new BadRequestException("Ce compte est reserve a un autre chantier.");
    }
    return { accountOverrides: { cash: choice.accountId } };
  }

  /** Options de compte source d'un paiement chantier : compte chantier, Caisse (routee BatiPro si elle existe), Banque, Mobile money, sous-caisses. */
  async projectPaymentSources(projectId: number, orgId: number, scope: BatiproProjectScope) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const project = await this.getProject(projectId, orgId);
    const fundAccountId = project.fundAccountId != null ? Number(project.fundAccountId) : null;
    const num = (b: { balance: string; currencyId: number | null; currencyCode: string | null }) => ({ currencyId: b.currencyId, currencyCode: b.currencyCode, balance: Number(b.balance) });
    const fundBalances = fundAccountId != null ? await this.accountBalancesByCurrency(orgId, fundAccountId) : [];
    const treasuryRows = this.treasuryService ? await this.treasuryService.listTreasuryAccounts(orgId) : [];
    const routedId = await this.treasury.findRoute(orgId, "batipro", "cash");
    const balOf = (acc?: { balances: any[] }) => (acc?.balances ?? []).map((b: any) => num({ balance: b.balance, currencyId: b.currencyId, currencyCode: b.currencyCode }));
    const cashAcc = routedId != null ? treasuryRows.find((a) => a.id === routedId) : treasuryRows.find((a) => a.kind === "cash_central");
    const options: any[] = [
      {
        key: "project_fund", type: "project_fund", accountId: fundAccountId,
        label: `Compte chantier - ${project.name}`,
        balances: fundBalances.map((b) => ({ currencyId: b.currencyId, currencyCode: b.currencyCode, balance: Number(centsToDecimal(b.balanceCents)) })),
      },
      { key: "treasury:cash", type: "treasury", method: "cash", accountId: cashAcc?.id ?? null, label: routedId != null && cashAcc ? cashAcc.name : "Caisse (espèces)", balances: balOf(cashAcc) },
      { key: "treasury:bank", type: "treasury", method: "bank", label: "Banque", balances: balOf(treasuryRows.find((a) => a.kind === "bank")) },
      { key: "treasury:mobile_money", type: "treasury", method: "mobile_money", label: "Mobile money", balances: balOf(treasuryRows.find((a) => a.kind === "mobile_money")) },
    ];
    for (const a of treasuryRows) {
      if (a.kind !== "cash_sub" || a.id === routedId || a.id === fundAccountId || /^caisse chantier /i.test(a.name)) continue;
      options.push({ key: `treasury:${a.id}`, type: "treasury", method: "cash", accountId: a.id, label: a.name, balances: balOf(a) });
    }
    return {
      defaultKey: defaultSourceKey(fundAccountId != null, fundBalances, project.currencyId ?? null),
      projectCurrencyId: project.currencyId ?? null,
      options,
    };
  }

  /**
   * Compte chantier : solde par devise (ledger) et "Avance par la Caisse" (sorties nettes des caisses generales
   * pour les ecritures du chantier, extournes et couvertures de reprise comprises). Vide tant que le chantier n'a pas de compte.
   */
  private async projectAccountSummary(projectId: number, orgId: number, fundAccountId: number | null | undefined) {
    if (fundAccountId == null) return { has_account: false, account_id: null, balances: [], advanced_by_caisse: [], advanced_lines: [] };
    const codes = await this.currencyCodeMap();
    const accountId = Number(fundAccountId);
    const balances = (await this.accountBalancesByCurrency(orgId, accountId)).map((b) => ({
      currency_id: b.currencyId, currency_code: b.currencyId != null ? codes.get(b.currencyId) ?? b.currencyCode : null, balance: Number(centsToDecimal(b.balanceCents)),
    }));
    const analyticProjectId = await this.resolveAnalyticProjectId(projectId, orgId);
    let advanced: ReturnType<typeof computeAdvancedByCaisse> = { totals: [], detail: [] };
    if (analyticProjectId != null) {
      const rows = await this.db
        .select({
          entryId: journalEntries.id, date: journalEntries.date, label: journalEntries.particulars, currencyId: journalEntries.currencyId,
          accountId: journalEntryLines.accountId, accountName: subAccounts.name, rootName: accounts.name, side: journalEntryLines.side, amount: journalEntryLines.amount,
        })
        .from(journalEntryLines)
        .innerJoin(journalEntries, eq(journalEntries.id, journalEntryLines.entryId))
        .innerJoin(subAccounts, eq(subAccounts.id, journalEntryLines.accountId))
        .leftJoin(accounts, eq(accounts.id, subAccounts.accountId))
        .where(and(
          eq(journalEntryLines.organizationId, orgId),
          eq(journalEntries.organizationId, orgId),
          eq(journalEntryLines.projectId, analyticProjectId),
          inArray(journalEntries.sourceModule, [...ADVANCE_SOURCE_MODULES]),
        ))
        .orderBy(asc(journalEntries.date), asc(journalEntries.id));
      const lines: AdvanceLine[] = rows.map((r) => ({
        entryId: Number(r.entryId), date: (r.date instanceof Date ? r.date.toISOString() : String(r.date)).slice(0, 10), label: String(r.label ?? ""),
        currencyId: r.currencyId != null ? Number(r.currencyId) : null, accountId: Number(r.accountId), accountName: String(r.accountName ?? ""),
        rootName: r.rootName ?? null, side: String(r.side), amount: r.amount,
      }));
      advanced = computeAdvancedByCaisse(lines, accountId);
    }
    const label = (id: number | null) => (id != null ? codes.get(id) ?? null : null);
    return {
      has_account: true,
      account_id: accountId,
      balances,
      advanced_by_caisse: advanced.totals.map((t) => ({ currency_id: t.currencyId, currency_code: label(t.currencyId), amount: Number(centsToDecimal(t.cents)) })),
      advanced_lines: advanced.detail.map((d) => ({ ...d, currency_code: label(d.currency_id), amount: Number(d.amount) })),
    };
  }

  // Resout le project_id du REGISTRE PARTAGE `projects` correspondant a un
  // chantier BatiPro (source_system='batipro', external_ref = id du chantier).
  // Best-effort : jamais bloquant pour la comptabilisation (null => pas de
  // dimension analytique sur les lignes). Sync prealable pour couvrir un
  // chantier tout juste cree (list()/ledgerReport() ne sont pas encore passes).
  private async resolveAnalyticProjectId(batiproProjectId: number | null | undefined, orgId: number) {
    if (!batiproProjectId) return undefined;
    try {
      await this.projectsService.ensureBatiproProjects(orgId);
      const [row] = await this.db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.organizationId, orgId),
            eq(projects.sourceSystem, "batipro"),
            sql`${projects.externalRef} = cast(${batiproProjectId} as char) collate utf8mb4_0900_ai_ci`,
          ),
        )
        .limit(1);
      return row?.id ?? undefined;
    } catch {
      return undefined;
    }
  }

  // ── Helpers RBAC par chantier (BatiPro, Phase 2) ─────────────────────────
  // Filtre DIRECT sur l id du chantier (table batipro_projects). "all" => pas de
  // filtre ; liste vide => aucun resultat.
  private projectDirectFilter(column: any, scope: BatiproProjectScope) {
    if (scope === "all") return undefined;
    return scope.length ? inArray(column, scope) : sql`1 = 0`;
  }

  // Filtre VIA une colonne project_id (taches : project_id direct). Les lignes
  // sans project_id restent visibles (fail-open).
  private projectViaColumnFilter(projectIdColumn: any, scope: BatiproProjectScope) {
    if (scope === "all") return undefined;
    if (!scope.length) return sql`1 = 0`;
    return inArray(projectIdColumn, scope);
  }

  async dashboard(orgId: number, projectScope: BatiproProjectScope = "all") {
    const [projects, tasks, materials, crews] = await Promise.all([
      this.projects(orgId, projectScope),
      this.tasks(orgId, projectScope),
      this.materials(orgId),
      this.crews(orgId),
    ]);
    const totalBudget = projects.reduce((sum, project) => sum + Number(project.budget || 0), 0);
    const totalSpent = projects.reduce((sum, project) => sum + Number(project.spent || 0), 0);
    const averageProgress = projects.length
      ? Math.round(projects.reduce((sum, project) => sum + Number(project.progress || 0), 0) / projects.length)
      : 0;
    return {
      metrics: {
        activeProjects: projects.filter((project) => project.status !== "Livre").length,
        totalBudget,
        totalSpent,
        averageProgress,
        blockedTasks: tasks.filter((task) => task.status === "Bloque").length,
      },
      projects,
      tasks,
      materials,
      crews,
    };
  }

  // Liste des chantiers pour les cartes/dashboard : renvoie les colonnes brutes
  // (budget/spent restent les valeurs saisies a la main, conservees telles quelles)
  // + cost_actual, calcule en batch (pas de N+1) avec la MEME definition que
  // projectBudgetSummary (helper commun projectCostActual : BC payes + factures
  // fournisseur payees, hors annules), pour que la carte liste affiche le meme "decaisse reel"
  // que l'onglet Apercu du detail. reference_budget = contract_amount || budget,
  // meme regle que projectBudgetSummary.
  async projects(orgId: number, projectScope: BatiproProjectScope = "all") {
    const scopeFilter = this.projectDirectFilter(batiproProjects.id, projectScope);
    const rows = await this.db
      .select({
        ...getTableColumns(batiproProjects),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproProjects)
      .leftJoin(currencies, eq(currencies.id, batiproProjects.currencyId))
      .where(and(eq(batiproProjects.organizationId, orgId), eq(batiproProjects.isActive, 1), scopeFilter))
      .orderBy(desc(batiproProjects.id));

    if (!rows.length) return rows.map((r) => ({ ...r, cost_actual: 0, reference_budget: 0 }));

    // Decaisse = definition UNIQUE partagee avec projectBudgetSummary et la
    // synthese des fonds (BC payes + factures fournisseur payees, devise du
    // chantier), en batch : 2 requetes pour tous les chantiers, pas de N+1.
    const spendByProject = await this.loadSpendDocs(orgId, rows.map((r) => r.id));

    return rows.map((r) => {
      const contractAmount = Number(r.contractAmount ?? 0);
      const budget = Number(r.budget ?? 0);
      return {
        ...r,
        cost_actual: this.projectCostActual(spendByProject.get(r.id) ?? [], r.currencyId ?? null),
        reference_budget: contractAmount || budget,
      };
    });
  }

  async getProject(id: number, orgId: number) {
    const [row] = await this.db
      .select({
        ...getTableColumns(batiproProjects),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproProjects)
      .leftJoin(currencies, eq(currencies.id, batiproProjects.currencyId))
      .where(and(eq(batiproProjects.id, id), eq(batiproProjects.organizationId, orgId), eq(batiproProjects.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Chantier introuvable.");
    // Si le marche n'a jamais ete saisi a la main sur le chantier, on retombe
    // sur le total du devis accepte (meme regle que projectBudgetSummary), pour
    // que l'onglet Avenants & sous-traitants n'affiche pas 0 par defaut.
    if (Number(row.contractAmount ?? 0) === 0) {
      const quoteFx = await this.multiCurrencyDocTotals(orgId, id, row.currencyId ?? null, "quote", ["accepted"]);
      const quoteAccepted = fromCents(quoteFx.totalCents);
      if (quoteAccepted > 0) row.contractAmount = String(quoteAccepted);
    }
    return row;
  }

  async createProject(input: CreateBatiproProjectDto, orgId: number) {
    const [result] = await this.db.insert(batiproProjects).values({
      organizationId: orgId,
      code: input.code,
      name: input.name,
      client: input.client ?? null,
      manager: input.manager ?? null,
      status: input.status ?? "Planifie",
      progress: 0,
      budget: String(input.budget ?? 0),
      spent: String(input.spent ?? 0),
      currencyId: input.currency_id ?? null,
      contractAmount: String(input.contract_amount ?? 0),
      billedAmount: String(input.billed_amount ?? 0),
      startDate: input.start_date ?? null,
      dueDate: input.due_date ?? null,
      location: input.location ?? null,
      // Valeur initiale seulement : sans phase ni BC a la creation, le risque EVM
      // est de toute facon "Faible" (aucun signal). Recalcule automatiquement des
      // qu'une phase ou un bon de commande est ajoute (recomputeProjectRisk).
      risk: input.risk ?? "Faible",
      notes: input.notes ?? null,
      ownerName: String(input.owner_name ?? "").trim() || null,
      ownerPhone: this.normalizeOwnerPhone(input.owner_phone),
      ownerSmsEnabled: this.normalizeOwnerPhone(input.owner_phone) ? this.toFlag(input.owner_sms_enabled) : 0,
      domusVisible: this.toFlag(input.domus_visible),
    }).$returningId();
    const id = Number(result.id);
    await this.syncDomusProperty(id, orgId);
    await this.publish("createProject", ["projects"], "created", id, orgId);
    return this.getProject(id, orgId);
  }

  private normalizeOwnerPhone(value: string | null | undefined): string | null {
    const v = String(value ?? "").replace(/\s+/g, "");
    return v || null;
  }

  private toFlag(value: boolean | number | string | null | undefined): number {
    return value === true || value === 1 || value === "1" || value === "true" ? 1 : 0;
  }

  // Chantier coche "Afficher dans Domus" : un bien Domus lui est lie, au statut
  // "under_construction" tant que le chantier n'est pas termine/livre, puis
  // "available". Nom et adresse suivent le chantier tant que le bien est en
  // construction ; une fois livre, Domus en devient maitre (on ne l'ecrase plus).
  // Decoche ou chantier supprime : le bien est masque (soft delete) seulement
  // s'il est encore en construction et sans lot, sinon il vit sa vie dans Domus.
  private async syncDomusProperty(projectId: number, orgId: number) {
    const [project] = await this.db
      .select()
      .from(batiproProjects)
      .where(and(eq(batiproProjects.id, projectId), eq(batiproProjects.organizationId, orgId)))
      .limit(1);
    if (!project) return;
    const wanted = Number(project.domusVisible) === 1 && Number(project.isActive) === 1;
    const finished = ["termine", "terminé", "livre", "livré"].includes(String(project.status ?? "").toLowerCase());
    const [property] = project.domusPropertyId
      ? await this.db
        .select({ id: realEstateProperties.id, status: realEstateProperties.status, isActive: realEstateProperties.isActive })
        .from(realEstateProperties)
        .where(and(eq(realEstateProperties.id, project.domusPropertyId), eq(realEstateProperties.organizationId, orgId)))
        .limit(1)
      : [];
    const underConstruction = property?.status === "under_construction";

    if (!wanted) {
      if (!property || !underConstruction || Number(property.isActive) !== 1) return;
      const [unit] = await this.db
        .select({ id: realEstateUnits.id })
        .from(realEstateUnits)
        .where(and(eq(realEstateUnits.propertyId, property.id), eq(realEstateUnits.isActive, 1)))
        .limit(1);
      if (!unit) {
        await this.db.update(realEstateProperties)
          .set({ isActive: 0, updatedAt: sql`CURRENT_TIMESTAMP` })
          .where(eq(realEstateProperties.id, property.id));
      }
      return;
    }

    const status = finished ? "available" : "under_construction";
    if (property) {
      if (!underConstruction && Number(property.isActive) === 1) return;
      await this.db.update(realEstateProperties)
        .set({
          name: project.name,
          address: project.location ?? null,
          status,
          isActive: 1,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .where(eq(realEstateProperties.id, property.id));
      return;
    }
    const [created] = await this.db.insert(realEstateProperties).values({
      organizationId: orgId,
      name: project.name,
      code: `BP-${project.code}`,
      propertyType: "building",
      status,
      address: project.location ?? null,
      currencyId: project.currencyId ?? null,
      description: `Chantier BatiPro ${project.code}`,
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    }).$returningId();
    await this.db.update(batiproProjects)
      .set({ domusPropertyId: Number(created.id) })
      .where(eq(batiproProjects.id, projectId));
  }

  async updateProject(id: number, input: UpdateBatiproProjectDto, orgId: number) {
    const before = await this.getProject(id, orgId);
    const patch: Partial<typeof batiproProjects.$inferInsert> = {};
    if (input.code !== undefined) patch.code = input.code;
    if (input.name !== undefined) patch.name = input.name;
    if (input.client !== undefined) patch.client = input.client || null;
    if (input.manager !== undefined) patch.manager = input.manager || null;
    if (input.status !== undefined) patch.status = input.status;
    // progress/spent/billed_amount/risk ne sont plus editables a la main : calcules
    // serveur (phases/projectBudgetSummary pour progress/spent, EVM par phase pour risk).
    if (input.budget !== undefined) patch.budget = String(input.budget);
    if (input.currency_id !== undefined) patch.currencyId = input.currency_id ?? null;
    if (input.contract_amount !== undefined) patch.contractAmount = String(input.contract_amount);
    if (input.start_date !== undefined) patch.startDate = input.start_date || null;
    if (input.due_date !== undefined) patch.dueDate = input.due_date || null;
    if (input.location !== undefined) patch.location = input.location || null;
    if (input.notes !== undefined) patch.notes = input.notes || null;
    if (input.owner_name !== undefined) patch.ownerName = String(input.owner_name ?? "").trim() || null;
    if (input.owner_phone !== undefined) patch.ownerPhone = this.normalizeOwnerPhone(input.owner_phone);
    if (input.owner_sms_enabled !== undefined) {
      patch.ownerSmsEnabled = this.toFlag(input.owner_sms_enabled);
      // Activation (0 -> 1) : recale le dernier palier pour eviter une rafale de vieux paliers.
      if (patch.ownerSmsEnabled === 1 && Number(before.ownerSmsEnabled ?? 0) === 0) {
        patch.ownerSmsLastProgressStep = Math.floor(Number(before.progress ?? 0) / 10) * 10;
      }
    }
    // Numero final vide -> SMS force a 0.
    const finalPhone = patch.ownerPhone !== undefined ? patch.ownerPhone : before.ownerPhone;
    if (!String(finalPhone ?? "").trim() && (patch.ownerSmsEnabled === 1 || (patch.ownerSmsEnabled === undefined && Number(before.ownerSmsEnabled ?? 0) === 1))) {
      patch.ownerSmsEnabled = 0;
      delete patch.ownerSmsLastProgressStep;
    }
    if (input.domus_visible !== undefined) patch.domusVisible = this.toFlag(input.domus_visible);
    if (Object.keys(patch).length) await this.db.update(batiproProjects).set(patch).where(eq(batiproProjects.id, id));
    await this.syncDomusProperty(id, orgId);
    await this.publish("updateProject", ["projects"], "updated", id, orgId);
    if (input.status !== undefined && input.status !== before.status) {
      void this.ownerNotifier.notifyStatusChange(orgId, id, before.status ?? null, input.status);
    }
    return this.getProject(id, orgId);
  }

  async deleteProject(id: number, orgId: number) {
    await this.getProject(id, orgId);
    await this.db.update(batiproProjects).set({ isActive: 0 }).where(and(eq(batiproProjects.id, id), eq(batiproProjects.organizationId, orgId)));
    await this.syncDomusProperty(id, orgId);
    await this.publish("deleteProject", ["projects"], "deleted", id, orgId);
    return { message: "Chantier supprime." };
  }

  tasks(orgId: number, projectScope: BatiproProjectScope = "all") {
    const scopeFilter = this.projectViaColumnFilter(batiproTasks.projectId, projectScope);
    return this.db
      .select()
      .from(batiproTasks)
      .where(and(eq(batiproTasks.organizationId, orgId), eq(batiproTasks.isActive, 1), scopeFilter))
      .orderBy(desc(batiproTasks.taskDate), desc(batiproTasks.id));
  }

  async getTask(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproTasks)
      .where(and(eq(batiproTasks.id, id), eq(batiproTasks.organizationId, orgId), eq(batiproTasks.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Tache introuvable.");
    return row;
  }

  async createTask(input: CreateBatiproTaskDto, orgId: number) {
    const [result] = await this.db.insert(batiproTasks).values({
      organizationId: orgId,
      projectId: input.project_id ?? null,
      label: input.label,
      owner: input.owner ?? null,
      status: input.status ?? "Planifie",
      taskDate: input.task_date ?? null,
      priority: input.priority ?? "Normale",
      notes: input.notes ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createTask", ["tasks"], "created", id, orgId);
    return this.getTask(id, orgId);
  }

  async updateTask(id: number, input: UpdateBatiproTaskDto, orgId: number) {
    await this.getTask(id, orgId);
    const patch: Partial<typeof batiproTasks.$inferInsert> = {};
    if (input.project_id !== undefined) patch.projectId = input.project_id || null;
    if (input.label !== undefined) patch.label = input.label;
    if (input.owner !== undefined) patch.owner = input.owner || null;
    if (input.status !== undefined) patch.status = input.status;
    if (input.task_date !== undefined) patch.taskDate = input.task_date || null;
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.notes !== undefined) patch.notes = input.notes || null;
    if (Object.keys(patch).length) await this.db.update(batiproTasks).set(patch).where(eq(batiproTasks.id, id));
    await this.publish("updateTask", ["tasks"], "updated", id, orgId);
    return this.getTask(id, orgId);
  }

  async deleteTask(id: number, orgId: number) {
    await this.getTask(id, orgId);
    await this.db.update(batiproTasks).set({ isActive: 0 }).where(and(eq(batiproTasks.id, id), eq(batiproTasks.organizationId, orgId)));
    await this.publish("deleteTask", ["tasks"], "deleted", id, orgId);
    return { message: "Tache supprimee." };
  }

  materials(orgId: number, projectId?: number) {
    if (projectId == null) {
      return this.db
        .select()
        .from(batiproMaterials)
        .where(and(eq(batiproMaterials.organizationId, orgId), eq(batiproMaterials.isActive, 1)))
        .orderBy(batiproMaterials.name);
    }
    return this.materialsWithProjectStock(orgId, projectId);
  }

  // DRY-RUN LECTURE SEULE : liste les materiaux a desactiver (libelles de
  // service/depense) et les doublons a fusionner. N'ecrit rien en base.
  async materialsCleanupPreview(orgId: number) {
    const mats = await this.db
      .select()
      .from(batiproMaterials)
      .where(and(eq(batiproMaterials.organizationId, orgId), eq(batiproMaterials.isActive, 1)))
      .orderBy(batiproMaterials.name);
    const moves = await this.db
      .select({ materialId: batiproStockMovements.materialId, c: sql<string>`COUNT(*)` })
      .from(batiproStockMovements)
      .where(and(eq(batiproStockMovements.organizationId, orgId), eq(batiproStockMovements.isActive, 1)))
      .groupBy(batiproStockMovements.materialId);
    const lns = await this.db
      .select({ materialId: batiproDocumentLines.materialId, c: sql<string>`COUNT(*)` })
      .from(batiproDocumentLines)
      .where(and(eq(batiproDocumentLines.organizationId, orgId), eq(batiproDocumentLines.isActive, 1)))
      .groupBy(batiproDocumentLines.materialId);
    const moveBy = new Map(moves.map((r) => [Number(r.materialId), Number(r.c)]));
    const lineBy = new Map(lns.map((r) => [Number(r.materialId), Number(r.c)]));
    return buildMaterialCleanupPreview(mats.map((m) => ({
      id: m.id,
      name: m.name,
      unit: m.unit,
      stock: Number(m.stock),
      minStock: Number(m.minStock),
      reserved: Number(m.reserved),
      movementCount: moveBy.get(m.id) ?? 0,
      lineCount: lineBy.get(m.id) ?? 0,
    })));
  }

  // Lignes de service/depense (aucun stock) des BC ET des depenses directes
  // (type=expense). Totaux par categorie ET par devise (jamais de devises
  // additionnees), sommes exactes calculees en SQL decimal. Scope chantier applique.
  async serviceExpenses(
    orgId: number,
    opts: { projectId?: number; category?: string; source?: string; status?: string } = {},
    scope: BatiproProjectScope = "all",
  ) {
    if (opts.source && !["bc", "expense"].includes(opts.source)) throw new BadRequestException("source invalide (bc|expense).");
    if (scope !== "all" && !scope.length) return { rows: [] as any[], totalsByCategoryAndCurrency: [] as any[] };
    const effCur = sql<number | null>`COALESCE(${batiproDocumentLines.currencyId}, ${batiproDocuments.currencyId})`;
    const cat = sql<string>`COALESCE(${batiproDocumentLines.serviceCategory}, 'other')`;
    const types = opts.source === "bc" ? ["purchase_order"] : opts.source === "expense" ? ["expense"] : ["purchase_order", "expense"];
    const where = and(
      eq(batiproDocumentLines.organizationId, orgId),
      eq(batiproDocumentLines.isActive, 1),
      eq(batiproDocumentLines.lineType, "service"),
      inArray(batiproDocuments.type, types),
      eq(batiproDocuments.isActive, 1),
      ne(batiproDocuments.status, "cancelled"),
      opts.status ? eq(batiproDocuments.status, opts.status) : undefined,
      scope !== "all" ? inArray(batiproDocuments.projectId, scope) : undefined,
      opts.projectId ? eq(batiproDocuments.projectId, opts.projectId) : undefined,
      opts.category ? sql`${cat} = ${opts.category}` : undefined,
    );
    const rows = await this.db
      .select({
        id: batiproDocumentLines.id,
        category: cat,
        designation: batiproDocumentLines.designation,
        quantity: batiproDocumentLines.quantity,
        unitPrice: batiproDocumentLines.unitPrice,
        lineHt: batiproDocumentLines.lineHt,
        lineTtc: batiproDocumentLines.lineTtc,
        currencyId: effCur,
        currencyCode: currencies.currencyCode,
        projectId: batiproDocuments.projectId,
        projectName: batiproProjects.name,
        documentId: batiproDocuments.id,
        documentNumber: batiproDocuments.number,
        documentType: batiproDocuments.type,
        documentStatus: batiproDocuments.status,
        docPaidAmount: batiproDocuments.paidAmount,
        docTotalTtc: batiproDocuments.totalTtc,
        lineNote: batiproDocumentLines.lineNote,
        phaseId: batiproDocumentLines.phaseId,
        attachedFileKey: batiproDocuments.attachedFileKey,
        supplierId: batiproDocuments.supplierId,
        supplierName: suppliers.name,
        subcontractorId: batiproDocuments.subcontractorId,
        subcontractorName: batiproSubcontractors.name,
        workerId: batiproDocuments.beneficiaryWorkerId,
        workerName: batiproWorkers.fullName,
        beneficiaryName: batiproDocuments.beneficiaryName,
        date: sql<string>`COALESCE(${batiproDocuments.issueDate}, DATE(${batiproDocuments.createdAt}))`,
      })
      .from(batiproDocumentLines)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
      .leftJoin(currencies, sql`${currencies.id} = ${effCur}`)
      .leftJoin(batiproProjects, eq(batiproProjects.id, batiproDocuments.projectId))
      .leftJoin(suppliers, eq(suppliers.id, batiproDocuments.supplierId))
      .leftJoin(batiproSubcontractors, eq(batiproSubcontractors.id, batiproDocuments.subcontractorId))
      .leftJoin(batiproWorkers, eq(batiproWorkers.id, batiproDocuments.beneficiaryWorkerId))
      .where(where)
      .orderBy(desc(batiproDocuments.id), batiproDocumentLines.position);
    const totals = await this.db
      .select({
        category: cat,
        currencyId: effCur,
        currencyCode: currencies.currencyCode,
        count: sql<string>`COUNT(*)`,
        totalHt: sql<string>`SUM(${batiproDocumentLines.lineHt})`,
        totalTtc: sql<string>`SUM(${batiproDocumentLines.lineTtc})`,
      })
      .from(batiproDocumentLines)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
      .leftJoin(currencies, sql`${currencies.id} = ${effCur}`)
      .where(where)
      .groupBy(cat, effCur, currencies.currencyCode);
    return {
      rows: rows.map(({ attachedFileKey, supplierId, supplierName, subcontractorId, subcontractorName, workerId, workerName, beneficiaryName, ...r }) => ({
        ...r,
        hasAttachment: !!attachedFileKey,
        beneficiary: BatiproService.beneficiaryOf({ supplierId, supplierName, subcontractorId, subcontractorName, workerId, workerName, beneficiaryName }),
      })),
      totalsByCategoryAndCurrency: totals.map((t) => ({ ...t, count: Number(t.count) })),
    };
  }

  // EXECUTION du nettoyage (jamais lancee automatiquement). Exige confirm:true ;
  // les ids/fusions doivent correspondre au dry-run courant. Soft delete uniquement
  // (is_active=0). Les lignes de BC gardent leurs montants : une ligne dont le
  // materiau desactive n a aucun mouvement devient une ligne "service" (material_id
  // NULL), les autres gardent leur lien. Fusion : mouvements et lignes reportes vers
  // le materiau conserve, stock/reserve cumules, doublon desactive. Transaction.
  async materialsCleanupExecute(
    input: { confirm: boolean; ids?: number[]; merges?: Array<{ keep_id: number; merge_ids: number[] }> },
    orgId: number,
    userId?: number,
  ) {
    if (input.confirm !== true) throw new BadRequestException("Confirmation explicite requise (confirm: true).");
    const ids = [...new Set(input.ids ?? [])];
    const merges = input.merges ?? [];
    if (!ids.length && !merges.length) throw new BadRequestException("Rien a nettoyer : fournissez ids et/ou merges.");

    const preview = await this.materialsCleanupPreview(orgId);
    const allowedDeactivate = new Set(preview.toDeactivate.map((x) => x.id));
    for (const id of ids) if (!allowedDeactivate.has(id)) throw new BadRequestException(`Materiau ${id} absent de la liste a desactiver du dry-run.`);
    const allowedMerge = new Map(preview.duplicatesToMerge.map((g) => [g.keep.id, new Set(g.merge.map((m) => m.id))]));
    for (const m of merges) {
      const ok = allowedMerge.get(m.keep_id);
      if (!ok || m.merge_ids.some((x) => !ok.has(x))) throw new BadRequestException(`Fusion non conforme au dry-run pour le materiau ${m.keep_id}.`);
      if (ids.includes(m.keep_id)) throw new BadRequestException(`Le materiau conserve ${m.keep_id} ne peut pas etre desactive.`);
    }

    const report = { deactivated: [] as number[], linesConvertedToService: 0, merged: [] as Array<{ keepId: number; mergedIds: number[] }> };
    await this.db.transaction(async (tx) => {
      for (const id of ids) {
        const [mv] = await tx.select({ id: batiproStockMovements.id }).from(batiproStockMovements)
          .where(and(eq(batiproStockMovements.materialId, id), eq(batiproStockMovements.organizationId, orgId), eq(batiproStockMovements.isActive, 1))).limit(1);
        if (!mv) {
          const [mat] = await tx.select({ name: batiproMaterials.name }).from(batiproMaterials).where(and(eq(batiproMaterials.id, id), eq(batiproMaterials.organizationId, orgId)));
          const res: any = await tx.update(batiproDocumentLines)
            .set({ materialId: null, lineType: "service", serviceCategory: detectServiceCategory(mat?.name ?? "") ?? "other" })
            .where(and(eq(batiproDocumentLines.materialId, id), eq(batiproDocumentLines.organizationId, orgId)));
          report.linesConvertedToService += Number(res?.[0]?.affectedRows ?? 0);
        }
        await tx.update(batiproMaterials).set({ isActive: 0 }).where(and(eq(batiproMaterials.id, id), eq(batiproMaterials.organizationId, orgId)));
        report.deactivated.push(id);
      }
      for (const m of merges) {
        const mergedIds = [...new Set(m.merge_ids)].filter((x) => x !== m.keep_id);
        for (const oldId of mergedIds) {
          const [old] = await tx.select().from(batiproMaterials).where(and(eq(batiproMaterials.id, oldId), eq(batiproMaterials.organizationId, orgId), eq(batiproMaterials.isActive, 1)));
          if (!old) continue;
          const tag = ` [Fusion: ancien materiau #${oldId}]`;
          await tx.update(batiproStockMovements)
            .set({ materialId: m.keep_id, note: sql`CONCAT(COALESCE(${batiproStockMovements.note}, ''), ${tag})` })
            .where(and(eq(batiproStockMovements.materialId, oldId), eq(batiproStockMovements.organizationId, orgId)));
          await tx.update(batiproDocumentLines).set({ materialId: m.keep_id })
            .where(and(eq(batiproDocumentLines.materialId, oldId), eq(batiproDocumentLines.organizationId, orgId)));
          await tx.update(batiproMaterials)
            .set({ stock: sql`${batiproMaterials.stock} + ${old.stock}`, reserved: sql`${batiproMaterials.reserved} + ${old.reserved}` })
            .where(and(eq(batiproMaterials.id, m.keep_id), eq(batiproMaterials.organizationId, orgId)));
          await tx.update(batiproMaterials).set({ isActive: 0, stock: "0", reserved: "0" })
            .where(and(eq(batiproMaterials.id, oldId), eq(batiproMaterials.organizationId, orgId)));
        }
        report.merged.push({ keepId: m.keep_id, mergedIds });
      }
    });
    // Journal : trace applicative (pas de table d historique BatiPro existante).
    console.log(`[batipro] materials cleanup org=${orgId} user=${userId ?? "?"} ${JSON.stringify(report)}`);
    await this.publish("materialsCleanup", ["materials", "document_lines", "stock_movements"], "updated", 0, orgId);
    return report;
  }

  // Catalogue enrichi scope-projet : ne renvoie que les materiaux ayant au moins
  // un mouvement de stock sur ce chantier, avec recu/consomme/restant calcules
  // (SUM par movement_type ; adjustment inclus dans le restant).
  private async materialsWithProjectStock(orgId: number, projectId: number) {
    const rows = await this.db
      .select({
        ...getTableColumns(batiproMaterials),
        received: sql<string>`COALESCE(SUM(CASE WHEN ${batiproStockMovements.movementType} = 'reception' THEN ${batiproStockMovements.quantity} ELSE 0 END), 0)`,
        consumed: sql<string>`COALESCE(SUM(CASE WHEN ${batiproStockMovements.movementType} = 'consumption' THEN ${batiproStockMovements.quantity} ELSE 0 END), 0)`,
        adjusted: sql<string>`COALESCE(SUM(CASE WHEN ${batiproStockMovements.movementType} = 'adjustment' THEN ${batiproStockMovements.quantity} ELSE 0 END), 0)`,
      })
      .from(batiproMaterials)
      .innerJoin(batiproStockMovements, and(
        eq(batiproStockMovements.materialId, batiproMaterials.id),
        eq(batiproStockMovements.organizationId, orgId),
        eq(batiproStockMovements.projectId, projectId),
        eq(batiproStockMovements.isActive, 1),
      ))
      .where(and(eq(batiproMaterials.organizationId, orgId), eq(batiproMaterials.isActive, 1)))
      .groupBy(batiproMaterials.id)
      .orderBy(batiproMaterials.name);

    return rows.map((row) => {
      const received = Number(row.received);
      const consumed = Number(row.consumed);
      const adjusted = Number(row.adjusted);
      return {
        ...row,
        received,
        consumed,
        remaining: Math.round((received - consumed + adjusted) * 1000) / 1000,
      };
    });
  }

  async getMaterial(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproMaterials)
      .where(and(eq(batiproMaterials.id, id), eq(batiproMaterials.organizationId, orgId), eq(batiproMaterials.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Materiau introuvable.");
    return row;
  }

  private async findDuplicateMaterial(name: string, orgId: number, excludeId?: number) {
    const wanted = (name || "").trim().toLowerCase();
    const [duplicate] = await this.db
      .select({ id: batiproMaterials.id, name: batiproMaterials.name, unit: batiproMaterials.unit })
      .from(batiproMaterials)
      .where(and(
        eq(batiproMaterials.organizationId, orgId),
        eq(batiproMaterials.isActive, 1),
        sql`lower(trim(${batiproMaterials.name})) = ${wanted}`,
        ...(excludeId != null ? [ne(batiproMaterials.id, excludeId)] : []),
      ))
      .limit(1);
    return duplicate;
  }

  private throwDuplicateMaterial(duplicate: { id: number; name: string; unit: string }): never {
    throw new ConflictException({
      statusCode: 409,
      error: "Conflict",
      message: `Le matériau « ${duplicate.name} » existe déjà : modifiez son stock au lieu d'en créer un second.`,
      existingId: Number(duplicate.id),
      unit: duplicate.unit,
    });
  }

  // materials.stock = cache du stock TOTAL de l'organisation pour ce materiau.
  // Toujours modifie en SQL (stock + delta), dans la transaction du mouvement.
  // delta < 0 : refus clair si le stock deviendrait negatif, sauf { floorAtZero }
  // (consommation : le stock existant servait de solde d'ouverture, on ne bloque pas).
  private async applyStockDelta(tx: any, materialId: number, orgId: number, delta: number, opts: { floorAtZero?: boolean } = {}) {
    const abs = Math.abs(delta);
    if (!(abs > 0)) return;
    const where = and(eq(batiproMaterials.id, materialId), eq(batiproMaterials.organizationId, orgId));
    if (delta > 0) {
      await tx.update(batiproMaterials).set({ stock: sql`${batiproMaterials.stock} + ${abs}` }).where(where);
      return;
    }
    if (opts.floorAtZero) {
      await tx.update(batiproMaterials).set({ stock: sql`GREATEST(${batiproMaterials.stock} - ${abs}, 0)` }).where(where);
      return;
    }
    const res: any = await tx.update(batiproMaterials)
      .set({ stock: sql`${batiproMaterials.stock} - ${abs}` })
      .where(and(where, sql`${batiproMaterials.stock} >= ${abs}`));
    const affected = Number((Array.isArray(res) ? res[0]?.affectedRows : res?.affectedRows) ?? 0);
    if (affected < 1) throw new BadRequestException("Stock général insuffisant pour retirer cette quantité.");
  }

  async createMaterial(input: CreateBatiproMaterialDto, orgId: number) {
    const duplicate = await this.findDuplicateMaterial(input.name, orgId);
    if (duplicate) this.throwDuplicateMaterial(duplicate);
    const [result] = await this.db.insert(batiproMaterials).values({
      organizationId: orgId,
      name: input.name,
      unit: input.unit ?? "unite",
      stock: String(input.stock ?? 0),
      minStock: String(input.min_stock ?? 0),
      reserved: String(input.reserved ?? 0),
      supplier: input.supplier ?? null,
      supplierId: input.supplier_id ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createMaterial", ["materials"], "created", id, orgId);
    return this.getMaterial(id, orgId);
  }

  async updateMaterial(id: number, input: UpdateBatiproMaterialDto, orgId: number, userId?: number) {
    const current = await this.getMaterial(id, orgId);
    if (input.name !== undefined) {
      const duplicate = await this.findDuplicateMaterial(input.name, orgId, id);
      if (duplicate) this.throwDuplicateMaterial(duplicate);
    }
    const patch: Partial<typeof batiproMaterials.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.unit !== undefined) patch.unit = input.unit;
    // Le stock n'est plus ecrit directement : un changement devient un
    // mouvement 'adjustment' (Inventaire) applique via applyStockDelta.
    if (input.min_stock !== undefined) patch.minStock = String(input.min_stock);
    if (input.reserved !== undefined) patch.reserved = String(input.reserved);
    if (input.supplier !== undefined) patch.supplier = input.supplier || null;
    if (input.supplier_id !== undefined) patch.supplierId = input.supplier_id || null;
    const delta = input.stock !== undefined ? Math.round((Number(input.stock) - Number(current.stock ?? 0)) * 1000) / 1000 : 0;
    await this.db.transaction(async (tx) => {
      if (Object.keys(patch).length) await tx.update(batiproMaterials).set(patch).where(eq(batiproMaterials.id, id));
      if (delta !== 0) {
        await tx.insert(batiproStockMovements).values({
          organizationId: orgId,
          projectId: null,
          materialId: id,
          documentId: null,
          movementType: "adjustment",
          quantity: String(delta),
          note: "Inventaire",
          createdBy: userId ?? null,
        });
        await this.applyStockDelta(tx, id, orgId, delta);
      }
    });
    await this.publish("updateMaterial", ["materials", ...(delta !== 0 ? ["stock_movements"] : [])], "updated", id, orgId);
    return this.getMaterial(id, orgId);
  }

  async deleteMaterial(id: number, orgId: number) {
    await this.getMaterial(id, orgId);
    await this.db.update(batiproMaterials).set({ isActive: 0 }).where(and(eq(batiproMaterials.id, id), eq(batiproMaterials.organizationId, orgId)));
    await this.publish("deleteMaterial", ["materials"], "deleted", id, orgId);
    return { message: "Materiau supprime." };
  }

  // Reapprovisionnement manuel : entree de stock (mouvement 'adjustment' positif).
  // project_id absent = stock general ; present = entree rattachee au chantier
  // (comptee dans son recu/restant). materials.stock += quantite, meme transaction.
  async restockMaterial(id: number, input: RestockMaterialDto, orgId: number, userId?: number) {
    await this.getMaterial(id, orgId);
    if (input.project_id != null) await this.getProject(input.project_id, orgId);
    const movementId = await this.db.transaction(async (tx) => {
      const [result] = await tx.insert(batiproStockMovements).values({
        organizationId: orgId,
        projectId: input.project_id ?? null,
        materialId: id,
        documentId: null,
        movementType: "adjustment",
        quantity: String(input.quantity),
        note: input.note ?? null,
        createdBy: userId ?? null,
      }).$returningId();
      await this.applyStockDelta(tx, id, orgId, input.quantity);
      return Number(result.id);
    });
    await this.publish("restockMaterial", ["materials", "stock_movements"], "updated", id, orgId);
    return { material: await this.getMaterial(id, orgId), movement: await this.getStockMovement(movementId, orgId) };
  }

  // Stock par materiau et par chantier : UNE requete agregee (mouvements actifs
  // x chantiers), quantites decimales exactes renvoyees en chaine (3 decimales).
  // project_id null = « Stock general » (mouvements sans chantier). Les totaux
  // org (materials.stock) sont lus avec une 2e requete (pas de N+1).
  async materialsStockByProject(orgId: number, materialId?: number) {
    const movementWhere = and(
      eq(batiproStockMovements.organizationId, orgId),
      eq(batiproStockMovements.isActive, 1),
      eq(batiproMaterials.isActive, 1),
      ...(materialId != null ? [eq(batiproStockMovements.materialId, materialId)] : []),
    );
    const qty = batiproStockMovements.quantity;
    const type = batiproStockMovements.movementType;
    const rows = await this.db
      .select({
        material_id: batiproMaterials.id,
        material_name: batiproMaterials.name,
        unit: batiproMaterials.unit,
        project_id: batiproStockMovements.projectId,
        project_name: batiproProjects.name,
        project_location: batiproProjects.location,
        project_client: batiproProjects.client,
        project_manager: batiproProjects.manager,
        received: sql<string>`CAST(COALESCE(SUM(CASE WHEN ${type} = 'reception' THEN ${qty} ELSE 0 END), 0) AS DECIMAL(14,3))`,
        consumed: sql<string>`CAST(COALESCE(SUM(CASE WHEN ${type} = 'consumption' THEN ${qty} ELSE 0 END), 0) AS DECIMAL(14,3))`,
        adjusted: sql<string>`CAST(COALESCE(SUM(CASE WHEN ${type} = 'adjustment' THEN ${qty} ELSE 0 END), 0) AS DECIMAL(14,3))`,
        remaining: sql<string>`CAST(COALESCE(SUM(CASE WHEN ${type} = 'consumption' THEN -${qty} ELSE ${qty} END), 0) AS DECIMAL(14,3))`,
      })
      .from(batiproStockMovements)
      .innerJoin(batiproMaterials, and(eq(batiproMaterials.id, batiproStockMovements.materialId), eq(batiproMaterials.organizationId, orgId)))
      .leftJoin(batiproProjects, eq(batiproProjects.id, batiproStockMovements.projectId))
      .where(movementWhere)
      .groupBy(batiproMaterials.id, batiproMaterials.name, batiproMaterials.unit, batiproStockMovements.projectId, batiproProjects.name, batiproProjects.location, batiproProjects.client, batiproProjects.manager)
      .orderBy(batiproMaterials.name, batiproProjects.name);

    const totals = await this.db
      .select({ material_id: batiproMaterials.id, material_name: batiproMaterials.name, unit: batiproMaterials.unit, stock: batiproMaterials.stock })
      .from(batiproMaterials)
      .where(and(
        eq(batiproMaterials.organizationId, orgId),
        eq(batiproMaterials.isActive, 1),
        ...(materialId != null ? [eq(batiproMaterials.id, materialId)] : []),
      ))
      .orderBy(batiproMaterials.name);

    return {
      items: rows.map((r) => ({
        ...r,
        material_id: Number(r.material_id),
        project_id: r.project_id == null ? null : Number(r.project_id),
        project_name: r.project_id == null ? "Stock général" : r.project_name,
        project_location: r.project_id == null ? null : r.project_location,
        project_client: r.project_id == null ? null : r.project_client,
        project_manager: r.project_id == null ? null : r.project_manager,
      })),
      totals: totals.map((t) => ({ ...t, material_id: Number(t.material_id) })),
    };
  }

  // ── Mouvements de stock materiaux par chantier ──────────────────────────
  // Consommation manuelle uniquement (movement_type force serveur) : la
  // reception ne se cree QUE via receivePurchaseOrder (reception du BC).
  async createStockMovement(input: CreateStockMovementDto, orgId: number) {
    await this.getProject(input.project_id, orgId);
    await this.getMaterial(input.material_id, orgId);
    if (input.phase_id != null) await this.getPhase(input.phase_id, orgId);
    // Une sortie ne peut pas depasser le restant (recu - consomme) du chantier.
    const stock = (await this.materialsWithProjectStock(orgId, input.project_id))
      .find((m) => Number(m.id) === Number(input.material_id));
    const remaining = stock ? stock.remaining : 0;
    if (input.quantity > remaining) {
      throw new BadRequestException(`Stock insuffisant : ${remaining} ${stock?.unit ?? ""} restant(s)`.replace("  ", " "));
    }
    const id = await this.db.transaction(async (tx) => {
      const [result] = await tx.insert(batiproStockMovements).values({
        organizationId: orgId,
        projectId: input.project_id,
        materialId: input.material_id,
        phaseId: input.phase_id ?? null,
        movementType: "consumption",
        quantity: String(input.quantity),
        note: input.note ?? null,
      }).$returningId();
      await this.applyStockDelta(tx, input.material_id, orgId, -input.quantity, { floorAtZero: true });
      return Number(result.id);
    });
    await this.publish("createStockMovement", ["stock_movements", "materials"], "created", id, orgId);
    return this.getStockMovement(id, orgId);
  }

  private async getStockMovement(id: number, orgId: number) {
    const [row] = await this.stockMovementsQuery(orgId).where(and(eq(batiproStockMovements.id, id), eq(batiproStockMovements.organizationId, orgId))).limit(1);
    if (!row) throw new NotFoundException("Mouvement de stock introuvable.");
    return row;
  }

  private stockMovementsQuery(orgId: number) {
    return this.db
      .select({
        ...getTableColumns(batiproStockMovements),
        materialName: batiproMaterials.name,
        materialUnit: batiproMaterials.unit,
        phaseLabel: batiproPhases.label,
      })
      .from(batiproStockMovements)
      .leftJoin(batiproMaterials, eq(batiproMaterials.id, batiproStockMovements.materialId))
      .leftJoin(batiproPhases, eq(batiproPhases.id, batiproStockMovements.phaseId));
  }

  // Historique des mouvements de stock d'un chantier, enrichi materiau/phase.
  stockMovements(orgId: number, projectId: number) {
    return this.stockMovementsQuery(orgId)
      .where(and(
        eq(batiproStockMovements.organizationId, orgId),
        eq(batiproStockMovements.projectId, projectId),
        eq(batiproStockMovements.isActive, 1),
      ))
      .orderBy(desc(batiproStockMovements.id));
  }

  crews(orgId: number) {
    return this.db
      .select()
      .from(batiproCrews)
      .where(and(eq(batiproCrews.organizationId, orgId), eq(batiproCrews.isActive, 1)))
      .orderBy(batiproCrews.name);
  }

  async getCrew(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproCrews)
      .where(and(eq(batiproCrews.id, id), eq(batiproCrews.organizationId, orgId), eq(batiproCrews.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Equipe introuvable.");
    return row;
  }

  async createCrew(input: CreateBatiproCrewDto, orgId: number) {
    const [result] = await this.db.insert(batiproCrews).values({
      organizationId: orgId,
      name: input.name,
      people: input.people ?? 0,
      site: input.site ?? null,
      status: input.status ?? "Disponible",
      lead: input.lead ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createCrew", ["crews"], "created", id, orgId);
    return this.getCrew(id, orgId);
  }

  async updateCrew(id: number, input: UpdateBatiproCrewDto, orgId: number) {
    await this.getCrew(id, orgId);
    const patch: Partial<typeof batiproCrews.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.people !== undefined) patch.people = input.people;
    if (input.site !== undefined) patch.site = input.site || null;
    if (input.status !== undefined) patch.status = input.status;
    if (input.lead !== undefined) patch.lead = input.lead || null;
    if (Object.keys(patch).length) await this.db.update(batiproCrews).set(patch).where(eq(batiproCrews.id, id));
    await this.publish("updateCrew", ["crews"], "updated", id, orgId);
    return this.getCrew(id, orgId);
  }

  async deleteCrew(id: number, orgId: number) {
    await this.getCrew(id, orgId);
    await this.db.update(batiproCrews).set({ isActive: 0 }).where(and(eq(batiproCrews.id, id), eq(batiproCrews.organizationId, orgId)));
    await this.publish("deleteCrew", ["crews"], "deleted", id, orgId);
    return { message: "Equipe supprimee." };
  }

  // ── Affectations chantier <-> utilisateur (RBAC par chantier, Phase 2) ────
  async listAllProjectAssignments(orgId: number) {
    const rows = await this.db
      .select({ userId: batiproProjectAssignments.userId, projectId: batiproProjectAssignments.projectId })
      .from(batiproProjectAssignments)
      .where(and(eq(batiproProjectAssignments.organizationId, orgId), eq(batiproProjectAssignments.isActive, 1)));
    const byUser: Record<number, number[]> = {};
    for (const r of rows) (byUser[r.userId] ??= []).push(r.projectId);
    return byUser;
  }

  async listProjectAssignments(userId: number, orgId: number) {
    return this.db
      .select({ id: batiproProjectAssignments.id, projectId: batiproProjectAssignments.projectId })
      .from(batiproProjectAssignments)
      .where(and(
        eq(batiproProjectAssignments.userId, userId),
        eq(batiproProjectAssignments.organizationId, orgId),
        eq(batiproProjectAssignments.isActive, 1),
      ));
  }

  // Remplace l ensemble des chantiers d un user (set complet). Soft-delete des
  // retires, reactivation/insert des nouveaux (idempotent).
  async setProjectAssignments(userId: number, projectIds: number[], orgId: number) {
    const wanted = Array.from(new Set(projectIds.filter((id) => Number.isInteger(id) && id > 0)));

    const existing = await this.db
      .select({ id: batiproProjectAssignments.id, projectId: batiproProjectAssignments.projectId, isActive: batiproProjectAssignments.isActive })
      .from(batiproProjectAssignments)
      .where(and(eq(batiproProjectAssignments.userId, userId), eq(batiproProjectAssignments.organizationId, orgId)));
    const byProject = new Map(existing.map((row) => [row.projectId, row]));

    for (const row of existing) {
      if (row.isActive === 1 && !wanted.includes(row.projectId)) {
        await this.db.update(batiproProjectAssignments).set({ isActive: 0 }).where(eq(batiproProjectAssignments.id, row.id));
      }
    }
    for (const pid of wanted) {
      const row = byProject.get(pid);
      if (row) {
        if (row.isActive !== 1) {
          await this.db.update(batiproProjectAssignments).set({ isActive: 1 }).where(eq(batiproProjectAssignments.id, row.id));
        }
      } else {
        await this.db.insert(batiproProjectAssignments).values({ userId, projectId: pid, organizationId: orgId, isActive: 1 });
      }
    }
    return this.listProjectAssignments(userId, orgId);
  }

  // ── Phases de chantier ─────────────────────────────────────────────────
  phases(orgId: number, projectId?: number) {
    return this.db
      .select()
      .from(batiproPhases)
      .where(and(eq(batiproPhases.organizationId, orgId), eq(batiproPhases.isActive, 1), projectId ? eq(batiproPhases.projectId, projectId) : undefined))
      .orderBy(batiproPhases.projectId, batiproPhases.position);
  }

  // Liste Planning : phases + montant engage (BC, devise de la phase, meme regle
  // que l'EVM) pour afficher prevu / utilise sur chaque carte.
  async phasesWithAmounts(orgId: number, projectId?: number) {
    const phases = await this.phases(orgId, projectId);
    if (!projectId || !phases.length) return phases;
    const { byPhase } = await this.phaseCommittedAmounts(orgId, projectId);
    const currencyRows = await this.db.select({ id: currencies.id, code: currencies.currencyCode }).from(currencies);
    const codeById = new Map<number, string>(currencyRows.filter((c) => c.code).map((c) => [c.id, c.code as string]));
    return phases.map((p) => ({
      ...p,
      spentAmount: Math.round(this.phaseAmountInCurrency(byPhase, p.id, p.currencyId ?? null) * 100) / 100,
      currencyCode: p.currencyId != null ? codeById.get(p.currencyId) ?? null : null,
    }));
  }

  // Avancement du chantier = moyenne des % des phases actives, ponderee par
  // plannedBudget UNIQUEMENT SI TOUTES les phases ont un budget planifie
  // renseigne (sinon une phase sans budget aurait un poids de 0 et son
  // progress serait totalement ignore). Sinon, moyenne simple. Sans phase,
  // avancement = 0.
  private async recomputeProjectProgress(orgId: number, projectId: number) {
    const phases = await this.phases(orgId, projectId);
    if (!phases.length) {
      await this.db.update(batiproProjects).set({ progress: 0 }).where(eq(batiproProjects.id, projectId));
      await this.notifyProgressStep(orgId, projectId, 0);
      return;
    }
    const allHaveBudget = phases.every((p) => Number(p.plannedBudget || 0) > 0);
    const totalBudget = phases.reduce((sum, p) => sum + Number(p.plannedBudget || 0), 0);
    const progress = allHaveBudget && totalBudget > 0
      ? phases.reduce((sum, p) => sum + Number(p.progress || 0) * Number(p.plannedBudget || 0), 0) / totalBudget
      : phases.reduce((sum, p) => sum + Number(p.progress || 0), 0) / phases.length;
    await this.db.update(batiproProjects).set({ progress: Math.round(progress) }).where(eq(batiproProjects.id, projectId));
    await this.notifyProgressStep(orgId, projectId, Math.round(progress));
  }

  // SMS proprietaire a chaque palier de 10 % franchi. Claim atomique du palier
  // (anti-doublon) ; une baisse n'envoie rien et ne rearme pas le palier.
  private async notifyProgressStep(orgId: number, projectId: number, progress: number) {
    try {
      const step = Math.floor(progress / 10) * 10;
      if (step <= 0) return;
      const res = await this.db.update(batiproProjects).set({ ownerSmsLastProgressStep: step }).where(and(
        eq(batiproProjects.id, projectId),
        eq(batiproProjects.organizationId, orgId),
        lt(batiproProjects.ownerSmsLastProgressStep, step),
        eq(batiproProjects.ownerSmsEnabled, 1),
      ));
      const header = (Array.isArray(res) ? res[0] : res) as { affectedRows?: number } | undefined;
      if (Number(header?.affectedRows ?? 0) > 0) void this.ownerNotifier.notifyProgress(orgId, projectId, step);
    } catch {
      // jamais bloquant
    }
  }

  // Devis recu via lien public : nom du tiers resolu cote serveur, jamais bloquant.
  private async notifyOwnerQuoteFromLink(
    orgId: number,
    projectId: number,
    subcontractorId: number | null,
    q: { fallbackName: string | null; totalTtc: number; currencyId: number | null },
  ) {
    try {
      // Nom libre (lien public) = contenu tiers non fiable : utilise seulement si le lien est rattache a un sous-traitant reference.
      let tiers: string | null = null;
      if (subcontractorId != null) {
        const [sub] = await this.db
          .select({ name: batiproSubcontractors.name })
          .from(batiproSubcontractors)
          .where(and(eq(batiproSubcontractors.id, subcontractorId), eq(batiproSubcontractors.organizationId, orgId)))
          .limit(1);
        tiers = sub?.name ?? null;
      }
      await this.ownerNotifier.notifyQuoteReceived(orgId, projectId, { tiers, totalTtc: q.totalTtc, currencyId: q.currencyId });
    } catch {
      // jamais bloquant
    }
  }

  // Montant ENGAGE en bons de commande par phase, VENTILE PAR DEVISE (meme
  // gabarit que priorPaidAmountByPhase, mais filtre sur les BC actifs non
  // annules plutot que les situations). Renvoie aussi le taux de couverture
  // (part des lignes de BC qui portent un phase_id), pour ne pas halluciner
  // un risque "Eleve" quand la majorite des achats ne sont pas ventiles par
  // phase (BC recus en vrac, import OCR, etc. forcent souvent phase_id=null).
  private async phaseCommittedAmounts(orgId: number, projectId: number) {
    const rows = await this.db
      .select({
        phaseId: batiproDocumentLines.phaseId,
        lineHt: batiproDocumentLines.lineHt,
        lineCurrencyId: batiproDocumentLines.currencyId,
        phaseCurrencyId: batiproPhases.currencyId,
        documentId: batiproDocuments.id,
        docCurrencyId: batiproDocuments.currencyId,
        docFxRate: batiproDocuments.fxRate,
      })
      .from(batiproDocumentLines)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
      .leftJoin(batiproPhases, eq(batiproPhases.id, batiproDocumentLines.phaseId))
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.direction, "outbound"),
        inArray(batiproDocuments.type, ["purchase_order", "expense"]),
        sql`${batiproDocuments.status} <> 'cancelled'`,
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocumentLines.isActive, 1),
      ));
    let withPhase = 0;
    for (const r of rows) if (r.phaseId != null) withPhase += 1;
    // Lignes en autre devise : converties avec le taux fige du document (sans taux :
    // exclues, signalees par po_without_fx_rate_count).
    const project = await this.getProject(projectId, orgId);
    const { byPhase } = bucketPhaseSpend(rows, project.currencyId ?? null);
    const coveragePct = rows.length > 0 ? Math.round((withPhase / rows.length) * 10000) / 100 : 100;
    return { byPhase, coveragePct };
  }

  // Risque EVM (Earned Value Management simplifie) d'une phase :
  //  - EV (valeur acquise) = plannedBudget * progress/100.
  //  - AC (cout reel engage) = montant BC engage sur la phase (phaseCommittedAmounts).
  //  - CPI (Cost Performance Index) = EV / AC. CPI >= 1 = depense conforme ou
  //    inferieure a la valeur produite ; CPI < 1 = on depense plus qu'on avance.
  //  - Sans AC engage (rien achete sur la phase) : pas de signal de derive
  //    possible, phase consideree saine (Faible), meme si progress = 0.
  //  - Sans plannedBudget renseigne : phase ignoree (aucun signal fiable).
  private phaseEvmRisk(ev: number, ac: number): { cpi: number | null; risk: "Faible" | "Moyen" | "Eleve" } {
    if (ac <= 0) return { cpi: null, risk: "Faible" };
    const cpi = ev / ac;
    if (cpi >= 0.9) return { cpi, risk: "Faible" };
    if (cpi >= 0.75) return { cpi, risk: "Moyen" };
    return { cpi, risk: "Eleve" };
  }

  // Calcule le detail EVM par phase (utilise par projectBudgetSummary pour le
  // tooltip front) + le risque global du chantier (utilise par
  // recomputeProjectRisk pour persister batipro_projects.risk).
  // Risque global = pire cas parmi les phases avec un signal valide (budget
  // planifie renseigne, et progress>0 OU montant engage>0 : une phase a 0%/0
  // engage est du bruit, pas un signal). Plafonne a "Moyen" si la couverture
  // des BC par phase est < 60% (achats mal ventiles = pas de motif fiable
  // d'afficher "Eleve").
  private async projectEvmRisk(orgId: number, projectId: number) {
    const phases = await this.phases(orgId, projectId);
    const { byPhase: committed, coveragePct } = await this.phaseCommittedAmounts(orgId, projectId);
    const rank = { Faible: 0, Moyen: 1, Eleve: 2 } as const;

    const phasesEvm = phases
      .map((p) => {
        const plannedBudget = p.plannedBudget != null ? Number(p.plannedBudget) : null;
        const progress = Number(p.progress ?? 0);
        const ac = this.phaseAmountInCurrency(committed, p.id, p.currencyId ?? null);
        if (plannedBudget == null || plannedBudget <= 0) return null; // pas de budget = pas de signal
        if (progress <= 0 && ac <= 0) return null; // bruit : rien avance, rien depense
        const ev = plannedBudget * (progress / 100);
        const { cpi, risk } = this.phaseEvmRisk(ev, ac);
        return {
          phase_id: p.id,
          label: p.label,
          planned_budget: plannedBudget,
          progress,
          spent_amount: Math.round(ac * 100) / 100,
          cpi: cpi != null ? Math.round(cpi * 100) / 100 : null,
          risk,
          currency_id: p.currencyId ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x != null);

    let projectRisk: "Faible" | "Moyen" | "Eleve" = "Faible";
    for (const p of phasesEvm) {
      if (rank[p.risk] > rank[projectRisk]) projectRisk = p.risk;
    }
    // Couverture faible (BC pas ventiles par phase) : on ne fait pas confiance
    // a un signal "Eleve" issu d'une minorite de lignes rattachees.
    if (coveragePct < 60 && rank[projectRisk] > rank.Moyen) projectRisk = "Moyen";

    return { phasesEvm, projectRisk, coveragePct };
  }

  // Recalcule et persiste batipro_projects.risk (SCRUM EVM) : plus editable a
  // la main (meme principe que recomputeProjectProgress pour progress). A
  // appeler aux memes points de declenchement que progress : creation/maj
  // d'une phase, et creation/maj/annulation d'un bon de commande.
  private async recomputeProjectRisk(orgId: number, projectId: number) {
    const { projectRisk } = await this.projectEvmRisk(orgId, projectId);
    await this.db.update(batiproProjects).set({ risk: projectRisk }).where(eq(batiproProjects.id, projectId));
  }

  async getPhase(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproPhases)
      .where(and(eq(batiproPhases.id, id), eq(batiproPhases.organizationId, orgId), eq(batiproPhases.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Phase introuvable.");
    return row;
  }

  // Detail d'une phase (lecture seule) : prevu (devis clients acceptes) vs devis
  // de l'artisan (documents inbound du lien public) vs depense (BC). Voir
  // phase-detail.util.ts pour les regles de calcul.
  async phaseDetail(id: number, orgId: number, scope: BatiproProjectScope) {
    const phase = await this.getPhase(id, orgId);
    await this.assertProjectInScope(phase.projectId, orgId, scope);

    const rows = await this.db
      .select({
        lineId: batiproDocumentLines.id,
        documentId: batiproDocuments.id,
        designation: batiproDocumentLines.designation,
        quantity: batiproDocumentLines.quantity,
        unitPrice: batiproDocumentLines.unitPrice,
        lineHt: batiproDocumentLines.lineHt,
        lineActive: batiproDocumentLines.isActive,
        lineCurrencyId: batiproDocumentLines.currencyId,
        docType: batiproDocuments.type,
        docDirection: batiproDocuments.direction,
        docStatus: batiproDocuments.status,
        docActive: batiproDocuments.isActive,
        docNumber: batiproDocuments.number,
        docCurrencyId: batiproDocuments.currencyId,
        docPaidAmount: batiproDocuments.paidAmount,
        docDate: sql<string | null>`COALESCE(${batiproDocuments.issueDate}, DATE(${batiproDocuments.createdAt}))`,
        submittedBy: sql<string | null>`COALESCE(${batiproSubcontractors.name}, ${batiproDocuments.submittedByCompany}, ${batiproDocuments.submittedByName})`,
        lineType: batiproDocumentLines.lineType,
        materialId: batiproDocumentLines.materialId,
        receivedQuantity: batiproDocumentLines.receivedQuantity,
      })
      .from(batiproDocumentLines)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
      .leftJoin(batiproSubcontractors, eq(batiproSubcontractors.id, batiproDocuments.subcontractorId))
      .where(and(
        eq(batiproDocumentLines.phaseId, id),
        eq(batiproDocumentLines.isActive, 1),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.projectId, phase.projectId),
        eq(batiproDocuments.isActive, 1),
      ));

    // Base du paye (TTC) : totaux par devise de batipro_document_totals quand ils
    // existent, sinon total TTC / paye du document (devise du document seule).
    const poIds = Array.from(new Set(rows.filter((r) => (r.docType === "purchase_order" || r.docType === "expense") && r.docDirection === "outbound").map((r) => r.documentId)));
    const poPayByDoc = new Map<number, PoPayInfo>();
    if (poIds.length) {
      const docs = await this.db
        .select({ id: batiproDocuments.id, totalTtc: batiproDocuments.totalTtc, paid: batiproDocuments.paidAmount })
        .from(batiproDocuments)
        .where(and(inArray(batiproDocuments.id, poIds), eq(batiproDocuments.organizationId, orgId)));
      for (const d of docs) poPayByDoc.set(d.id, { docTotalTtc: Number(d.totalTtc), docPaidAmount: Number(d.paid), totals: [], htSums: [] });
      // Sommes HT sur TOUTES les lignes actives du BC (sans filtre de phase) : une
      // remise hors phase doit rester dans le net. Devise effective = ligne ?? document.
      const effCur = sql<number | null>`COALESCE(${batiproDocumentLines.currencyId}, ${batiproDocuments.currencyId})`;
      const htSums = await this.db
        .select({
          documentId: batiproDocumentLines.documentId,
          currencyId: effCur,
          pos: sql<string>`COALESCE(SUM(CASE WHEN ${batiproDocumentLines.lineHt} > 0 THEN ${batiproDocumentLines.lineHt} ELSE 0 END), 0)`,
          net: sql<string>`COALESCE(SUM(${batiproDocumentLines.lineHt}), 0)`,
        })
        .from(batiproDocumentLines)
        .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
        .where(and(
          inArray(batiproDocumentLines.documentId, poIds),
          eq(batiproDocumentLines.isActive, 1),
          eq(batiproDocuments.organizationId, orgId),
          eq(batiproDocuments.isActive, 1),
        ))
        .groupBy(batiproDocumentLines.documentId, effCur);
      for (const s of htSums) {
        poPayByDoc.get(s.documentId)?.htSums?.push({ currencyId: s.currencyId != null ? Number(s.currencyId) : null, pos: Number(s.pos), net: Number(s.net) });
      }
      const totals = await this.db
        .select({
          documentId: batiproDocumentTotals.documentId,
          currencyId: batiproDocumentTotals.currencyId,
          totalTtc: batiproDocumentTotals.totalTtc,
          paid: batiproDocumentTotals.paidAmount,
        })
        .from(batiproDocumentTotals)
        .where(and(inArray(batiproDocumentTotals.documentId, poIds), eq(batiproDocumentTotals.organizationId, orgId), eq(batiproDocumentTotals.isActive, 1)));
      for (const t of totals) {
        poPayByDoc.get(t.documentId)?.totals.push({ currencyId: t.currencyId, totalTtc: Number(t.totalTtc), paid: Number(t.paid) });
      }
    }

    const currencyRows = await this.db.select({ id: currencies.id, code: currencies.currencyCode }).from(currencies);
    const currencyCodeById = new Map<number, string>(currencyRows.filter((c) => c.code).map((c) => [c.id, c.code as string]));

    return buildPhaseDetail(phase, rows as PhaseDetailRow[], poPayByDoc, currencyCodeById);
  }

  // Le budget d'une phase ne peut pas depasser le budget restant du chantier
  // (budget projet - engage sur BC), dans la meme devise. Une phase dans une
  // autre devise que le projet n'est pas comparable sans taux de change : pas
  // de blocage dans ce cas (voir front PhaseModal, meme regle).
  private async assertPhaseBudgetWithinProject(
    orgId: number,
    projectId: number,
    plannedBudget: number | null,
    phaseCurrencyId: number | null,
  ) {
    if (plannedBudget == null || plannedBudget <= 0) return;
    const project = await this.getProject(projectId, orgId);
    if (phaseCurrencyId != null && project.currencyId != null && phaseCurrencyId !== project.currencyId) return;
    const summary = await this.projectBudgetSummary(projectId, orgId);
    if (!summary.budget) return;
    // cost_committed = bons de commande engages sur le chantier, independamment
    // du planned_budget des phases (pas de lien direct BC <-> planned_budget).
    // Donc pas de reintegration de l'ancien planned_budget de la phase editee :
    // le plafond est toujours budget - cost_committed, en create comme en update.
    const remaining = summary.budget - summary.cost_committed;
    if (plannedBudget > remaining) {
      throw new BadRequestException(
        `Le budget planifie de la phase (${plannedBudget}) depasse le budget restant du chantier (${Math.round(remaining * 100) / 100}).`,
      );
    }
  }

  async createPhase(input: CreateBatiproPhaseDto, orgId: number) {
    await this.assertPhaseBudgetWithinProject(
      orgId, input.project_id,
      input.planned_budget != null ? Number(input.planned_budget) : null,
      input.currency_id ?? null,
    );
    const [result] = await this.db.insert(batiproPhases).values({
      organizationId: orgId,
      projectId: input.project_id,
      label: input.label,
      position: input.position ?? 0,
      status: input.status ?? "A_venir",
      progress: input.progress ?? 0,
      startDate: input.start_date ?? null,
      endDate: input.end_date ?? null,
      plannedBudget: input.planned_budget != null ? String(input.planned_budget) : null,
      currencyId: input.currency_id ?? null,
      plannedDurationDays: input.planned_duration_days ?? null,
      capMode: input.cap_mode ?? "planning",
    }).$returningId();
    const id = Number(result.id);
    await this.recomputeProjectProgress(orgId, input.project_id);
    await this.recomputeProjectRisk(orgId, input.project_id);
    await this.publish("createPhase", ["phases"], "created", id, orgId);
    return this.getPhase(id, orgId);
  }

  async updatePhase(id: number, input: UpdateBatiproPhaseDto, orgId: number) {
    const existing = await this.getPhase(id, orgId);
    if (input.planned_budget !== undefined) {
      await this.assertPhaseBudgetWithinProject(
        orgId, input.project_id ?? existing.projectId,
        input.planned_budget != null ? Number(input.planned_budget) : null,
        input.currency_id !== undefined ? (input.currency_id ?? null) : existing.currencyId,
      );
    }
    const patch: Partial<typeof batiproPhases.$inferInsert> = {};
    if (input.project_id !== undefined) patch.projectId = input.project_id;
    if (input.label !== undefined) patch.label = input.label;
    if (input.position !== undefined) patch.position = input.position;
    if (input.status !== undefined) patch.status = input.status;
    if (input.progress !== undefined) patch.progress = input.progress;
    if (input.start_date !== undefined) patch.startDate = input.start_date || null;
    if (input.end_date !== undefined) patch.endDate = input.end_date || null;
    if (input.planned_budget !== undefined) patch.plannedBudget = input.planned_budget != null ? String(input.planned_budget) : null;
    if (input.currency_id !== undefined) patch.currencyId = input.currency_id ?? null;
    if (input.planned_duration_days !== undefined) patch.plannedDurationDays = input.planned_duration_days ?? null;
    if (input.cap_mode !== undefined) patch.capMode = input.cap_mode;
    if (Object.keys(patch).length) await this.db.update(batiproPhases).set(patch).where(eq(batiproPhases.id, id));
    await this.recomputeProjectProgress(orgId, input.project_id ?? existing.projectId);
    await this.recomputeProjectRisk(orgId, input.project_id ?? existing.projectId);
    await this.publish("updatePhase", ["phases"], "updated", id, orgId);
    return this.getPhase(id, orgId);
  }

  async deletePhase(id: number, orgId: number) {
    const existing = await this.getPhase(id, orgId);
    await this.db.update(batiproPhases).set({ isActive: 0 }).where(and(eq(batiproPhases.id, id), eq(batiproPhases.organizationId, orgId)));
    await this.recomputeProjectProgress(orgId, existing.projectId);
    await this.recomputeProjectRisk(orgId, existing.projectId);
    await this.publish("deletePhase", ["phases"], "deleted", id, orgId);
    return { message: "Phase supprimee." };
  }

  // ── Situations de facturation (LEGACY) ─────────────────────────────────
  // @deprecated Fusionne vers le socle documentaire (batipro_documents type=situation)
  // par la migration 0228. Les enregistrements legacy sont soft-deleted (is_active=0)
  // donc ces methodes renvoient vide en pratique. Conservees pour retro-compat mobile.
  situations(orgId: number, projectId?: number) {
    return this.db
      .select({
        ...getTableColumns(batiproSituations),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproSituations)
      .leftJoin(currencies, eq(currencies.id, batiproSituations.currencyId))
      .where(and(eq(batiproSituations.organizationId, orgId), eq(batiproSituations.isActive, 1), projectId ? eq(batiproSituations.projectId, projectId) : undefined))
      .orderBy(desc(batiproSituations.projectId), desc(batiproSituations.number));
  }

  async getSituation(id: number, orgId: number) {
    const [row] = await this.db
      .select({
        ...getTableColumns(batiproSituations),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproSituations)
      .leftJoin(currencies, eq(currencies.id, batiproSituations.currencyId))
      .where(and(eq(batiproSituations.id, id), eq(batiproSituations.organizationId, orgId), eq(batiproSituations.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Situation introuvable.");
    return row;
  }

  async createSituation(input: CreateBatiproSituationDto, orgId: number) {
    const [result] = await this.db.insert(batiproSituations).values({
      organizationId: orgId,
      projectId: input.project_id,
      number: input.number,
      period: input.period ?? null,
      progress: input.progress ?? 0,
      amount: String(input.amount ?? 0),
      currencyId: input.currency_id ?? null,
      status: input.status ?? "En_validation",
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createSituation", ["situations"], "created", id, orgId);
    return this.getSituation(id, orgId);
  }

  async updateSituation(id: number, input: UpdateBatiproSituationDto, orgId: number) {
    await this.getSituation(id, orgId);
    const patch: Partial<typeof batiproSituations.$inferInsert> = {};
    if (input.project_id !== undefined) patch.projectId = input.project_id;
    if (input.number !== undefined) patch.number = input.number;
    if (input.period !== undefined) patch.period = input.period || null;
    if (input.progress !== undefined) patch.progress = input.progress;
    if (input.amount !== undefined) patch.amount = String(input.amount);
    if (input.currency_id !== undefined) patch.currencyId = input.currency_id ?? null;
    if (input.status !== undefined) patch.status = input.status;
    if (Object.keys(patch).length) await this.db.update(batiproSituations).set(patch).where(eq(batiproSituations.id, id));
    await this.publish("updateSituation", ["situations"], "updated", id, orgId);
    return this.getSituation(id, orgId);
  }

  async deleteSituation(id: number, orgId: number) {
    await this.getSituation(id, orgId);
    await this.db.update(batiproSituations).set({ isActive: 0 }).where(and(eq(batiproSituations.id, id), eq(batiproSituations.organizationId, orgId)));
    await this.publish("deleteSituation", ["situations"], "deleted", id, orgId);
    return { message: "Situation supprimee." };
  }

  // ── Avenants / ordres de changement ────────────────────────────────────
  changeOrders(orgId: number, projectId?: number) {
    return this.db
      .select({
        ...getTableColumns(batiproChangeOrders),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproChangeOrders)
      .leftJoin(currencies, eq(currencies.id, batiproChangeOrders.currencyId))
      .where(and(eq(batiproChangeOrders.organizationId, orgId), eq(batiproChangeOrders.isActive, 1), projectId ? eq(batiproChangeOrders.projectId, projectId) : undefined))
      .orderBy(desc(batiproChangeOrders.id));
  }

  async getChangeOrder(id: number, orgId: number) {
    const [row] = await this.db
      .select({
        ...getTableColumns(batiproChangeOrders),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproChangeOrders)
      .leftJoin(currencies, eq(currencies.id, batiproChangeOrders.currencyId))
      .where(and(eq(batiproChangeOrders.id, id), eq(batiproChangeOrders.organizationId, orgId), eq(batiproChangeOrders.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Avenant introuvable.");
    return row;
  }

  async createChangeOrder(input: CreateBatiproChangeOrderDto, orgId: number) {
    const [result] = await this.db.insert(batiproChangeOrders).values({
      organizationId: orgId,
      projectId: input.project_id,
      reference: input.reference ?? null,
      title: input.title,
      amount: String(input.amount ?? 0),
      currencyId: input.currency_id ?? null,
      delayDays: input.delay_days ?? 0,
      status: input.status ?? "En_attente",
      notes: input.notes ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createChangeOrder", ["change_orders"], "created", id, orgId);
    return this.getChangeOrder(id, orgId);
  }

  async updateChangeOrder(id: number, input: UpdateBatiproChangeOrderDto, orgId: number) {
    await this.getChangeOrder(id, orgId);
    const patch: Partial<typeof batiproChangeOrders.$inferInsert> = {};
    if (input.project_id !== undefined) patch.projectId = input.project_id;
    if (input.title !== undefined) patch.title = input.title;
    if (input.reference !== undefined) patch.reference = input.reference || null;
    if (input.amount !== undefined) patch.amount = String(input.amount);
    if (input.currency_id !== undefined) patch.currencyId = input.currency_id ?? null;
    if (input.delay_days !== undefined) patch.delayDays = input.delay_days;
    if (input.status !== undefined) patch.status = input.status;
    if (input.notes !== undefined) patch.notes = input.notes || null;
    if (Object.keys(patch).length) await this.db.update(batiproChangeOrders).set(patch).where(eq(batiproChangeOrders.id, id));
    await this.publish("updateChangeOrder", ["change_orders"], "updated", id, orgId);
    return this.getChangeOrder(id, orgId);
  }

  async deleteChangeOrder(id: number, orgId: number) {
    await this.getChangeOrder(id, orgId);
    await this.db.update(batiproChangeOrders).set({ isActive: 0 }).where(and(eq(batiproChangeOrders.id, id), eq(batiproChangeOrders.organizationId, orgId)));
    await this.publish("deleteChangeOrder", ["change_orders"], "deleted", id, orgId);
    return { message: "Avenant supprime." };
  }

  // ── Sous-traitants ──────────────────────────────────────────────────────
  subcontractors(orgId: number) {
    return this.db
      .select({
        ...getTableColumns(batiproSubcontractors),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproSubcontractors)
      .leftJoin(currencies, eq(currencies.id, batiproSubcontractors.currencyId))
      .where(and(eq(batiproSubcontractors.organizationId, orgId), eq(batiproSubcontractors.isActive, 1)))
      .orderBy(batiproSubcontractors.name);
  }

  async getSubcontractor(id: number, orgId: number) {
    const [row] = await this.db
      .select({
        ...getTableColumns(batiproSubcontractors),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproSubcontractors)
      .leftJoin(currencies, eq(currencies.id, batiproSubcontractors.currencyId))
      .where(and(eq(batiproSubcontractors.id, id), eq(batiproSubcontractors.organizationId, orgId), eq(batiproSubcontractors.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Sous-traitant introuvable.");
    return row;
  }

  // Un sous-traitant saisi ici sans supplier_id restait connu de BatiPro SEUL :
  // il n'apparaissait pas dans le registre central, donc ni dans Domus ni dans la
  // compta, et son historique de facturation repartait de zero a chaque re-saisie.
  // On l'inscrit donc au registre a la volee. Le tiers est cree avec la nature
  // "subcontractor" et les domaines construction + immobilier, puisque le meme
  // sous-traitant intervient couramment sur un chantier et sur un bien en gestion.
  // Si un tiers actif porte deja ce nom, on le reutilise au lieu d'en creer un
  // double : le rapprochement se fait sur le nom, seule donnee dont on dispose ici.
  private async registerSubcontractor(
    input: CreateBatiproSubcontractorDto,
    orgId: number,
  ): Promise<number | null> {
    const name = input.name?.trim();
    if (!name) {
      return null;
    }
    const [existing] = await this.db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.organizationId, orgId), eq(suppliers.name, name), eq(suppliers.status, "true")))
      .limit(1);
    if (existing) {
      await this.tagSupplier(Number(existing.id), orgId);
      return Number(existing.id);
    }
    // `phone` est NOT NULL sans valeur par defaut : le formulaire BatiPro ne
    // demande pas de telephone, d'ou la chaine vide plutot qu'un echec de creation
    // du sous-traitant pour un champ que l'utilisateur n'a pas eu a saisir.
    const [created] = await this.db
      .insert(suppliers)
      .values({
        organizationId: orgId,
        name,
        phone: "",
        supplierType: "construction",
        partyType: "company",
        notes: input.trade ? `Sous-traitant BatiPro — ${input.trade}` : "Sous-traitant BatiPro",
        status: "true",
        createdAt: sql`CURRENT_TIMESTAMP`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .$returningId();
    const supplierId = Number(created.id);
    await this.tagSupplier(supplierId, orgId);
    return supplierId;
  }

  private async tagSupplier(supplierId: number, orgId: number) {
    // INSERT IGNORE via onDuplicateKeyUpdate : l'index unique de supplier_tags
    // rend l'operation rejouable, un meme tiers pouvant etre re-saisi plusieurs fois.
    await this.db
      .insert(supplierTags)
      .values([
        { organizationId: orgId, supplierId, axis: "nature", code: "subcontractor", createdAt: sql`CURRENT_TIMESTAMP` },
        { organizationId: orgId, supplierId, axis: "domain", code: "construction", createdAt: sql`CURRENT_TIMESTAMP` },
        { organizationId: orgId, supplierId, axis: "domain", code: "real_estate", createdAt: sql`CURRENT_TIMESTAMP` },
      ])
      .onDuplicateKeyUpdate({ set: { code: sql`code` } });
  }

  async createSubcontractor(input: CreateBatiproSubcontractorDto, orgId: number) {
    const supplierId = input.supplier_id ?? (await this.registerSubcontractor(input, orgId));
    const [result] = await this.db.insert(batiproSubcontractors).values({
      organizationId: orgId,
      projectId: input.project_id ?? null,
      supplierId,
      name: input.name,
      trade: input.trade ?? null,
      contractAmount: String(input.contract_amount ?? 0),
      feeMode: input.fee_mode ?? null,
      feePercent: input.fee_percent != null ? String(input.fee_percent) : null,
      feeBases: input.fee_bases?.length ? input.fee_bases.join(",") : null,
      currencyId: input.currency_id ?? null,
      status: input.status ?? "En_cours",
      rating: input.rating != null ? String(input.rating) : null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createSubcontractor", ["subcontractors"], "created", id, orgId);
    return this.getSubcontractor(id, orgId);
  }

  async updateSubcontractor(id: number, input: UpdateBatiproSubcontractorDto, orgId: number) {
    await this.getSubcontractor(id, orgId);
    const patch: Partial<typeof batiproSubcontractors.$inferInsert> = {};
    if (input.project_id !== undefined) patch.projectId = input.project_id ?? null;
    if (input.supplier_id !== undefined) patch.supplierId = input.supplier_id ?? null;
    if (input.name !== undefined) patch.name = input.name;
    if (input.trade !== undefined) patch.trade = input.trade || null;
    if (input.contract_amount !== undefined) patch.contractAmount = String(input.contract_amount);
    if (input.fee_mode !== undefined) patch.feeMode = input.fee_mode ?? null;
    if (input.fee_percent !== undefined) patch.feePercent = input.fee_percent != null ? String(input.fee_percent) : null;
    if (input.fee_bases !== undefined) patch.feeBases = input.fee_bases?.length ? input.fee_bases.join(",") : null;
    if (input.currency_id !== undefined) patch.currencyId = input.currency_id ?? null;
    if (input.status !== undefined) patch.status = input.status;
    if (input.rating !== undefined) patch.rating = input.rating != null ? String(input.rating) : null;
    if (Object.keys(patch).length) await this.db.update(batiproSubcontractors).set(patch).where(eq(batiproSubcontractors.id, id));
    await this.publish("updateSubcontractor", ["subcontractors"], "updated", id, orgId);
    return this.getSubcontractor(id, orgId);
  }

  async deleteSubcontractor(id: number, orgId: number) {
    await this.getSubcontractor(id, orgId);
    await this.db.update(batiproSubcontractors).set({ isActive: 0 }).where(and(eq(batiproSubcontractors.id, id), eq(batiproSubcontractors.organizationId, orgId)));
    await this.publish("deleteSubcontractor", ["subcontractors"], "deleted", id, orgId);
    return { message: "Sous-traitant supprime." };
  }

  // ── Modele architectural 3D (Plan 3D par chantier) ──────────────────────
  // Renvoie le modele du chantier + ses niveaux actifs (ou null si aucun).
  async buildingModel(orgId: number, projectId: number) {
    const [model] = await this.db
      .select()
      .from(batiproBuildingModels)
      .where(and(eq(batiproBuildingModels.projectId, projectId), eq(batiproBuildingModels.organizationId, orgId), eq(batiproBuildingModels.isActive, 1)))
      .limit(1);
    if (!model) return null;
    const levels = await this.db
      .select()
      .from(batiproBuildingLevels)
      .where(and(eq(batiproBuildingLevels.modelId, model.id), eq(batiproBuildingLevels.organizationId, orgId), eq(batiproBuildingLevels.isActive, 1)))
      .orderBy(batiproBuildingLevels.levelIndex);
    return { ...model, levels };
  }

  private async getBuildingModel(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproBuildingModels)
      .where(and(eq(batiproBuildingModels.id, id), eq(batiproBuildingModels.organizationId, orgId), eq(batiproBuildingModels.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Modele 3D introuvable.");
    return row;
  }

  async createBuildingModel(input: CreateBatiproBuildingModelDto, orgId: number) {
    // Garde-fou : un seul modele actif par chantier.
    const existing = await this.buildingModel(orgId, input.project_id);
    if (existing) return existing;
    const [result] = await this.db.insert(batiproBuildingModels).values({
      organizationId: orgId,
      projectId: input.project_id,
      sourceType: input.source_type ?? "parametric",
      name: input.name ?? null,
      unit: input.unit ?? "m",
      storeyHeight: String(input.storey_height ?? 2.8),
      roofType: input.roof_type ?? "flat",
      notes: input.notes ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createBuildingModel", ["building_model"], "created", id, orgId);
    return this.buildingModel(orgId, input.project_id);
  }

  async updateBuildingModel(id: number, input: UpdateBatiproBuildingModelDto, orgId: number) {
    const model = await this.getBuildingModel(id, orgId);
    const patch: Partial<typeof batiproBuildingModels.$inferInsert> = {};
    if (input.source_type !== undefined) patch.sourceType = input.source_type;
    if (input.name !== undefined) patch.name = input.name || null;
    if (input.unit !== undefined) patch.unit = input.unit;
    if (input.storey_height !== undefined) patch.storeyHeight = String(input.storey_height);
    if (input.roof_type !== undefined) patch.roofType = input.roof_type;
    if (input.notes !== undefined) patch.notes = input.notes || null;
    if (Object.keys(patch).length) await this.db.update(batiproBuildingModels).set(patch).where(eq(batiproBuildingModels.id, id));
    await this.publish("updateBuildingModel", ["building_model"], "updated", id, orgId);
    return this.buildingModel(orgId, model.projectId);
  }

  async deleteBuildingModel(id: number, orgId: number) {
    await this.getBuildingModel(id, orgId);
    await this.db.update(batiproBuildingModels).set({ isActive: 0 }).where(and(eq(batiproBuildingModels.id, id), eq(batiproBuildingModels.organizationId, orgId)));
    // Soft-delete en cascade des niveaux.
    await this.db.update(batiproBuildingLevels).set({ isActive: 0 }).where(and(eq(batiproBuildingLevels.modelId, id), eq(batiproBuildingLevels.organizationId, orgId)));
    await this.publish("deleteBuildingModel", ["building_model", "building_levels"], "deleted", id, orgId);
    return { message: "Modele 3D supprime." };
  }

  // Import du plan de l'architecte (image/PDF) sur le modele du chantier.
  // Stocke le fichier tel quel dans MinIO ; le modele bascule source_type='imported'.
  async uploadModelPlan(id: number, file: any, orgId: number) {
    const model = await this.getBuildingModel(id, orgId);
    const stored = await this.objectStorage.putDocument(file, `batipro/plans/${orgId}/${model.projectId}`);
    // Remplace un ancien fichier eventuel.
    if (model.importedFileKey) {
      try { await this.objectStorage.deleteObject(model.importedFileKey); } catch { /* best-effort */ }
    }
    await this.db.update(batiproBuildingModels).set({
      sourceType: "imported",
      importedFileKey: stored.objectKey,
      importedFileFormat: stored.mimeType === "application/pdf" ? "pdf" : (stored.mimeType.split("/")[1] || null),
      importedFileSize: stored.sizeBytes,
    }).where(eq(batiproBuildingModels.id, id));
    await this.publish("uploadModelPlan", ["building_model"], "updated", id, orgId);
    return this.buildingModel(orgId, model.projectId);
  }

  async modelPlanFile(id: number, orgId: number) {
    const model = await this.getBuildingModel(id, orgId);
    if (!model.importedFileKey) throw new NotFoundException("Aucun plan importe.");
    const object = await this.objectStorage.getObject(model.importedFileKey);
    return { ...object, mimeType: object.contentType };
  }

  async deleteModelPlan(id: number, orgId: number) {
    const model = await this.getBuildingModel(id, orgId);
    if (model.importedFileKey) {
      try { await this.objectStorage.deleteObject(model.importedFileKey); } catch { /* best-effort */ }
    }
    await this.db.update(batiproBuildingModels).set({
      sourceType: "parametric",
      importedFileKey: null,
      importedFileFormat: null,
      importedFileSize: null,
    }).where(eq(batiproBuildingModels.id, id));
    await this.publish("deleteModelPlan", ["building_model"], "updated", id, orgId);
    return this.buildingModel(orgId, model.projectId);
  }

  // Import du plan de l'architecte (image/PDF) PROPRE A UN ETAGE. Le PDF du RDC
  // n'est pas celui du R+1 : chaque niveau a son propre fichier (contrairement a
  // uploadModelPlan ci-dessus, garde en fallback legacy pour les modeles migres).
  async uploadLevelPlan(levelId: number, file: any, orgId: number) {
    const level = await this.getBuildingLevel(levelId, orgId);
    const stored = await this.objectStorage.putDocument(file, `batipro/plans/${orgId}/${level.projectId}/levels/${levelId}`);
    if (level.importedFileKey) {
      try { await this.objectStorage.deleteObject(level.importedFileKey); } catch { /* best-effort */ }
    }
    await this.db.update(batiproBuildingLevels).set({
      importedFileKey: stored.objectKey,
      importedFileFormat: stored.mimeType === "application/pdf" ? "pdf" : (stored.mimeType.split("/")[1] || null),
      importedFileSize: stored.sizeBytes,
    }).where(eq(batiproBuildingLevels.id, levelId));
    await this.publish("uploadLevelPlan", ["building_levels"], "updated", levelId, orgId);
    return this.getBuildingLevel(levelId, orgId);
  }

  async levelPlanFile(levelId: number, orgId: number) {
    const level = await this.getBuildingLevel(levelId, orgId);
    if (!level.importedFileKey) throw new NotFoundException("Aucun plan importe pour cet etage.");
    const object = await this.objectStorage.getObject(level.importedFileKey);
    return { ...object, mimeType: object.contentType };
  }

  async deleteLevelPlan(levelId: number, orgId: number) {
    const level = await this.getBuildingLevel(levelId, orgId);
    if (level.importedFileKey) {
      try { await this.objectStorage.deleteObject(level.importedFileKey); } catch { /* best-effort */ }
    }
    await this.db.update(batiproBuildingLevels).set({
      importedFileKey: null,
      importedFileFormat: null,
      importedFileSize: null,
    }).where(eq(batiproBuildingLevels.id, levelId));
    await this.publish("deleteLevelPlan", ["building_levels"], "updated", levelId, orgId);
    return this.getBuildingLevel(levelId, orgId);
  }

  private async getBuildingLevel(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproBuildingLevels)
      .where(and(eq(batiproBuildingLevels.id, id), eq(batiproBuildingLevels.organizationId, orgId), eq(batiproBuildingLevels.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Niveau introuvable.");
    return row;
  }

  async createBuildingLevel(input: CreateBatiproBuildingLevelDto, orgId: number) {
    // Verifie que le modele parent appartient bien a l'org.
    await this.getBuildingModel(input.model_id, orgId);
    const [result] = await this.db.insert(batiproBuildingLevels).values({
      organizationId: orgId,
      modelId: input.model_id,
      projectId: input.project_id,
      levelIndex: input.level_index ?? 0,
      label: input.label ?? null,
      elevation: String(input.elevation ?? 0),
      height: input.height != null ? String(input.height) : null,
      geometry: input.geometry ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createBuildingLevel", ["building_levels"], "created", id, orgId);
    return this.getBuildingLevel(id, orgId);
  }

  async updateBuildingLevel(id: number, input: UpdateBatiproBuildingLevelDto, orgId: number) {
    await this.getBuildingLevel(id, orgId);
    const patch: Partial<typeof batiproBuildingLevels.$inferInsert> = {};
    if (input.level_index !== undefined) patch.levelIndex = input.level_index;
    if (input.label !== undefined) patch.label = input.label || null;
    if (input.elevation !== undefined) patch.elevation = String(input.elevation);
    if (input.height !== undefined) patch.height = input.height != null ? String(input.height) : null;
    if (input.geometry !== undefined) patch.geometry = input.geometry ?? null;
    if (Object.keys(patch).length) await this.db.update(batiproBuildingLevels).set(patch).where(eq(batiproBuildingLevels.id, id));
    await this.publish("updateBuildingLevel", ["building_levels"], "updated", id, orgId);
    return this.getBuildingLevel(id, orgId);
  }

  async deleteBuildingLevel(id: number, orgId: number) {
    await this.getBuildingLevel(id, orgId);
    await this.db.update(batiproBuildingLevels).set({ isActive: 0 }).where(and(eq(batiproBuildingLevels.id, id), eq(batiproBuildingLevels.organizationId, orgId)));
    await this.publish("deleteBuildingLevel", ["building_levels"], "deleted", id, orgId);
    return { message: "Niveau supprime." };
  }

  // ── Portail sous-traitant : liens a token opaque (Phase 0) ───────────────
  // Cree un lien partageable (token opaque multi-usage jusqu'a expiration).
  // subcontractor_id present = lien nominatif, sinon lien generique par chantier.
  async createSubcontractorLink(input: CreateSubcontractorLinkDto, orgId: number) {
    // Verifie que le chantier appartient bien a l'org (anti-fuite inter-org).
    await this.getProject(input.project_id, orgId);
    if (input.subcontractor_id != null) await this.getSubcontractor(input.subcontractor_id, orgId);
    const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "").slice(0, 8);
    const days = input.expiry_days ?? 7;
    const [result] = await this.db.insert(batiproSubcontractorLinks).values({
      organizationId: orgId,
      projectId: input.project_id,
      subcontractorId: input.subcontractor_id ?? null,
      token,
      expiry: sql`DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ${days} DAY)` as any,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createSubcontractorLink", ["subcontractor_links"], "created", id, orgId);
    return { id, token, projectId: input.project_id, subcontractorId: input.subcontractor_id ?? null };
  }

  // Resout un token public : lien actif + non expire. Ne renvoie QUE le contexte
  // strict necessaire au formulaire (aucune fuite de donnees chantier/org).
  private async resolveLink(token: string) {
    const [link] = await this.db
      .select()
      .from(batiproSubcontractorLinks)
      .where(and(eq(batiproSubcontractorLinks.token, token), eq(batiproSubcontractorLinks.isActive, 1)))
      .limit(1);
    if (!link) throw new NotFoundException("Lien introuvable ou revoque.");
    if (link.expiry && new Date(link.expiry).getTime() < Date.now()) {
      throw new GoneException("Ce lien a expire.");
    }
    return link;
  }

  async getSubcontractorLinkContext(token: string) {
    const link = await this.resolveLink(token);
    const [project] = await this.db
      .select({ id: batiproProjects.id, name: batiproProjects.name, currencyId: batiproProjects.currencyId, currencyCode: currencies.currencyCode, currencySymbol: currencies.currencySymbol })
      .from(batiproProjects)
      .leftJoin(currencies, eq(currencies.id, batiproProjects.currencyId))
      .where(and(eq(batiproProjects.id, link.projectId), eq(batiproProjects.organizationId, link.organizationId), eq(batiproProjects.isActive, 1)))
      .limit(1);
    if (!project) throw new NotFoundException("Chantier indisponible.");

    let subcontractor: { id: number; name: string } | null = null;
    if (link.subcontractorId != null) {
      const [sub] = await this.db
        .select({ id: batiproSubcontractors.id, name: batiproSubcontractors.name })
        .from(batiproSubcontractors)
        .where(and(eq(batiproSubcontractors.id, link.subcontractorId), eq(batiproSubcontractors.organizationId, link.organizationId), eq(batiproSubcontractors.isActive, 1)))
        .limit(1);
      subcontractor = sub ?? null;
    }

    const phases = await this.db
      .select({ id: batiproPhases.id, label: batiproPhases.label })
      .from(batiproPhases)
      .where(and(eq(batiproPhases.projectId, link.projectId), eq(batiproPhases.organizationId, link.organizationId), eq(batiproPhases.isActive, 1)))
      .orderBy(batiproPhases.position);

    return {
      project: { name: project.name, currencyId: project.currencyId, currencyCode: project.currencyCode, currencySymbol: project.currencySymbol },
      nominative: link.subcontractorId != null,
      subcontractor,
      phases,
    };
  }

  // Soumission d'un document par un sous-traitant (inbound). Cree le document +
  // ses lignes ; totaux calcules cote serveur (jamais de confiance au client).
  async submitSubcontractorDocument(token: string, payload: SubmitSubcontractorDocumentDto) {
    const link = await this.resolveLink(token);
    const orgId = link.organizationId;
    const hasLines = Array.isArray(payload.lines) && payload.lines.length > 0;
    const totalAmount = Number(payload.total_amount ?? 0);
    if (!hasLines && !(totalAmount > 0)) {
      throw new BadRequestException("Ajoutez le détail des prestations ou indiquez un montant total.");
    }
    if (link.subcontractorId == null && !payload.submitted_by_name && !payload.submitted_by_company) {
      throw new BadRequestException("Identifiez-vous (nom ou entreprise).");
    }

    const phaseIds = new Set(
      (await this.db
        .select({ id: batiproPhases.id })
        .from(batiproPhases)
        .where(and(eq(batiproPhases.projectId, link.projectId), eq(batiproPhases.organizationId, orgId), eq(batiproPhases.isActive, 1))))
        .map((p) => p.id),
    );

    const defaultCurrencyId = payload.currency_id ?? null;
    let totalHt = 0, totalVat = 0;
    const totalsByCurrencyMap = new Map<number, { totalHt: number; totalVat: number; totalTtc: number }>();
    const lines = (hasLines ? payload.lines! : []).map((line, index) => {
      const qty = Number(line.quantity ?? 0);
      const pu = Number(line.unit_price ?? 0);
      const vatRate = Number(line.vat_rate ?? 0);
      const lineHt = Math.round(qty * pu * 100) / 100;
      const lineVat = Math.round(lineHt * (vatRate / 100) * 100) / 100;
      totalHt += lineHt;
      totalVat += lineVat;
      const phaseId = line.phase_id != null && phaseIds.has(line.phase_id) ? line.phase_id : null;
      const effectiveCurrencyId = line.currency_id ?? defaultCurrencyId ?? null;
      if (effectiveCurrencyId != null) {
        const entry = totalsByCurrencyMap.get(effectiveCurrencyId) ?? { totalHt: 0, totalVat: 0, totalTtc: 0 };
        entry.totalHt += lineHt;
        entry.totalVat += lineVat;
        entry.totalTtc += lineHt + lineVat;
        totalsByCurrencyMap.set(effectiveCurrencyId, entry);
      }
      return {
        organizationId: orgId,
        documentId: 0,
        position: index,
        designation: line.designation,
        quantity: String(qty),
        unitPrice: String(pu),
        vatRate: String(vatRate),
        lineHt: String(lineHt),
        lineTtc: String(Math.round((lineHt + lineVat) * 100) / 100),
        phaseId,
        currencyId: line.currency_id ?? null,
      };
    });
    // Sans detail de lignes, le montant total saisi fait foi (pas de ventilation TVA).
    if (!hasLines) totalHt = Math.round(totalAmount * 100) / 100;
    const totalTtc = hasLines ? Math.round((totalHt + totalVat) * 100) / 100 : totalHt;

    const documentId = await this.db.transaction(async (tx) => {
      const [result] = await tx.insert(batiproDocuments).values({
        organizationId: orgId,
        projectId: link.projectId,
        type: payload.type ?? "quote",
        direction: "inbound",
        status: "submitted",
        currencyId: payload.currency_id ?? null,
        totalHt: String(Math.round(totalHt * 100) / 100),
        totalVat: String(Math.round(totalVat * 100) / 100),
        totalTtc: String(totalTtc),
        subcontractorId: link.subcontractorId ?? null,
        submittedByName: link.subcontractorId == null ? (payload.submitted_by_name ?? null) : null,
        submittedByCompany: link.subcontractorId == null ? (payload.submitted_by_company ?? null) : null,
        notes: payload.notes ?? null,
      }).$returningId();
      const id = Number(result.id);
      for (const line of lines) line.documentId = id;
      if (lines.length) await tx.insert(batiproDocumentLines).values(lines);
      if (hasLines && totalsByCurrencyMap.size) {
        const totalsByCurrency = Array.from(totalsByCurrencyMap.entries()).map(([currencyId, t]) => ({
          currencyId,
          totalHt: Math.round(t.totalHt * 100) / 100,
          totalVat: Math.round(t.totalVat * 100) / 100,
          totalTtc: Math.round(t.totalTtc * 100) / 100,
        }));
        await this.replaceDocumentTotals(tx, id, orgId, totalsByCurrency);
      }
      return id;
    });

    await this.publish("submitSubcontractorDocument", ["documents", "document_lines"], "created", documentId, orgId);
    if ((payload.type ?? "quote") === "quote") {
      void this.notifyOwnerQuoteFromLink(orgId, link.projectId, link.subcontractorId ?? null, {
        fallbackName: payload.submitted_by_company || payload.submitted_by_name || null,
        totalTtc,
        currencyId: payload.currency_id ?? null,
      });
    }
    return { id: documentId, message: "Soumission enregistree." };
  }

  // Attache le fichier (PDF/image) d'une soumission via le token public.
  async attachSubcontractorFile(token: string, documentId: number, file: any) {
    const link = await this.resolveLink(token);
    const orgId = link.organizationId;
    const [doc] = await this.db
      .select()
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.id, documentId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.projectId, link.projectId),
        eq(batiproDocuments.direction, "inbound"),
        eq(batiproDocuments.isActive, 1),
      ))
      .limit(1);
    if (!doc) throw new NotFoundException("Soumission introuvable.");
    const stored = await this.objectStorage.putDocument(file, `batipro/submissions/${orgId}/${link.projectId}`);
    if (doc.attachedFileKey) {
      try { await this.objectStorage.deleteObject(doc.attachedFileKey); } catch { /* best-effort */ }
    }
    await this.db.update(batiproDocuments).set({
      attachedFileKey: stored.objectKey,
      attachedFileFormat: stored.mimeType === "application/pdf" ? "pdf" : (stored.mimeType.split("/")[1] || null),
      attachedFileSize: stored.sizeBytes,
    }).where(eq(batiproDocuments.id, documentId));
    await this.publish("attachSubcontractorFile", ["documents"], "updated", documentId, orgId);
    return { id: documentId, message: "Fichier attache." };
  }

  // ── Revue des soumissions (cote gestionnaire, authentifie) ───────────────
  listInboundSubmissions(orgId: number, projectId?: number) {
    return this.db
      .select({
        ...getTableColumns(batiproDocuments),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
        subcontractorName: batiproSubcontractors.name,
      })
      .from(batiproDocuments)
      .leftJoin(currencies, eq(currencies.id, batiproDocuments.currencyId))
      .leftJoin(batiproSubcontractors, eq(batiproSubcontractors.id, batiproDocuments.subcontractorId))
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.direction, "inbound"),
        eq(batiproDocuments.isActive, 1),
        projectId ? eq(batiproDocuments.projectId, projectId) : undefined,
      ))
      .orderBy(desc(batiproDocuments.id));
  }

  private async getInboundDocument(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.id, id),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.direction, "inbound"),
        eq(batiproDocuments.isActive, 1),
      ))
      .limit(1);
    if (!row) throw new NotFoundException("Soumission introuvable.");
    return row;
  }

  async submissionLines(documentId: number, orgId: number) {
    const doc = await this.getInboundDocument(documentId, orgId);
    let docCurrencyCode: string | null = null, docCurrencySymbol: string | null = null;
    if (doc.currencyId != null) {
      const [docCurrency] = await this.db
        .select({ currencyCode: currencies.currencyCode, currencySymbol: currencies.currencySymbol })
        .from(currencies)
        .where(eq(currencies.id, doc.currencyId))
        .limit(1);
      docCurrencyCode = docCurrency?.currencyCode ?? null;
      docCurrencySymbol = docCurrency?.currencySymbol ?? null;
    }
    const lineRows = await this.db
      .select({
        ...getTableColumns(batiproDocumentLines),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproDocumentLines)
      .leftJoin(currencies, eq(currencies.id, batiproDocumentLines.currencyId))
      .where(and(eq(batiproDocumentLines.documentId, documentId), eq(batiproDocumentLines.organizationId, orgId), eq(batiproDocumentLines.isActive, 1)))
      .orderBy(batiproDocumentLines.position);
    return lineRows.map((l) => ({
      ...l,
      currencyCode: l.currencyCode ?? docCurrencyCode,
      currencySymbol: l.currencySymbol ?? docCurrencySymbol,
    }));
  }

  async reviewSubmission(documentId: number, input: ReviewSubmissionDto, orgId: number) {
    const doc = await this.getInboundDocument(documentId, orgId);
    if (doc.status === "validated") throw new GoneException("Cette soumission est deja validee.");
    const nextStatus = input.action === "validate" ? "validated" : "returned";
    const patch: Partial<typeof batiproDocuments.$inferInsert> = { status: nextStatus };
    if (input.action === "return" && input.motif) {
      patch.notes = doc.notes ? `${doc.notes}\n[Renvoi] ${input.motif}` : `[Renvoi] ${input.motif}`;
    }
    await this.db.update(batiproDocuments).set(patch).where(eq(batiproDocuments.id, documentId));
    await this.publish("reviewSubmission", ["documents"], "updated", documentId, orgId);
    return { id: documentId, status: nextStatus, message: input.action === "validate" ? "Soumission validee." : "Soumission renvoyee." };
  }

  async submissionFile(documentId: number, orgId: number) {
    const doc = await this.getInboundDocument(documentId, orgId);
    if (!doc.attachedFileKey) throw new NotFoundException("Aucun fichier attache.");
    const object = await this.objectStorage.getObject(doc.attachedFileKey);
    return { ...object, mimeType: object.contentType };
  }

  // ── Documents sortants : devis (Phase 1) ─────────────────────────────────

  // Prefixe legal par type de document.
  private static readonly DOC_PREFIX: Record<string, string> = {
    quote: "DEV",
    purchase_order: "BC",
    situation: "SIT",
    invoice: "FAC",
    expense: "DEP",
  };

  // Numerotation sequentielle par (org, type, annee), sans trou ni doublon.
  // Choix : table compteur dediee incrementee sous verrou (SELECT ... FOR UPDATE)
  // dans une transaction — plus robuste qu'un MAX+1 (pas de scan, pas de course).
  // Format : DEV-2026-0001. Renvoie { number, sequence }.
  private async nextDocumentNumber(tx: any, orgId: number, type: string, year: number) {
    const prefix = BatiproService.DOC_PREFIX[type] ?? "DOC";
    // Cree la ligne compteur si absente (idempotent), puis verrouille-la.
    await tx
      .insert(batiproDocumentCounters)
      .values({ organizationId: orgId, type, year, lastNumber: 0 })
      .onDuplicateKeyUpdate({ set: { organizationId: sql`organization_id` } });
    const [counter] = await tx
      .select({ id: batiproDocumentCounters.id, lastNumber: batiproDocumentCounters.lastNumber })
      .from(batiproDocumentCounters)
      .where(and(
        eq(batiproDocumentCounters.organizationId, orgId),
        eq(batiproDocumentCounters.type, type),
        eq(batiproDocumentCounters.year, year),
      ))
      .for("update")
      .limit(1);
    const sequence = Number(counter.lastNumber) + 1;
    await tx
      .update(batiproDocumentCounters)
      .set({ lastNumber: sequence })
      .where(eq(batiproDocumentCounters.id, counter.id));
    return { number: `${prefix}-${year}-${String(sequence).padStart(4, "0")}`, sequence };
  }

  // Recalcule les totaux HT/TVA/TTC depuis les lignes (jamais de confiance au
  // front). Renvoie les lignes normalisees + les totaux arrondis au centime.
  //
  // Multi-devise par ligne (migration 0232) : chaque ligne peut porter sa
  // propre currency_id (sinon elle herite de `defaultCurrencyId`, la devise du
  // document). Les totaux sont ventiles par devise dans `totalsByCurrency`.
  // IMPORTANT (retro-compatibilite) : les scalaires `totalHt/totalVat/totalTtc`
  // retournes restent le total de la SEULE `defaultCurrencyId` (pas la somme
  // toutes devises), car ils alimentent batipro_documents.total_ht/vat/ttc qui
  // n'a jamais ete pense pour agreger plusieurs devises. Pour un document
  // mono-devise (cas d'aujourd'hui, toutes lignes currency_id=NULL), ce sont
  // exactement les memes valeurs qu'avant ce changement.
  private computeDocumentTotals(
    rawLines: Array<{ designation: string; quantity?: number; unit_price?: number; is_adjustment?: boolean; vat_rate?: number; phase_id?: number; material_id?: number; line_type?: string; service_category?: string; line_note?: string; currency_id?: number }>,
    orgId: number,
    validPhaseIds: Set<number>,
    defaultCurrencyId: number | null = null,
  ) {
    // Prix negatif = ligne de remise/ajustement explicite uniquement (quantite jamais negative).
    for (const line of rawLines) {
      if (Number(line.quantity ?? 0) < 0) throw new BadRequestException("La quantite ne peut pas etre negative.");
      if (Number(line.unit_price ?? 0) < 0 && !line.is_adjustment) {
        throw new BadRequestException(`Prix unitaire negatif refuse pour « ${line.designation} » : cochez « Remise / ajustement ».`);
      }
    }
    const totalsByCurrencyMap = new Map<number | null, { totalHt: number; totalVat: number; totalTtc: number }>();
    const addToCurrency = (currencyId: number | null, lineHt: number, lineVat: number) => {
      const entry = totalsByCurrencyMap.get(currencyId) ?? { totalHt: 0, totalVat: 0, totalTtc: 0 };
      entry.totalHt += lineHt;
      entry.totalVat += lineVat;
      entry.totalTtc += lineHt + lineVat;
      totalsByCurrencyMap.set(currencyId, entry);
    };

    const lines = rawLines.map((line, index) => {
      const qty = Number(line.quantity ?? 0);
      const pu = Number(line.unit_price ?? 0);
      const vatRate = Number(line.vat_rate ?? 0);
      const lineHt = Math.round(qty * pu * 100) / 100;
      const lineVat = Math.round(lineHt * (vatRate / 100) * 100) / 100;
      const phaseId = line.phase_id != null && validPhaseIds.has(line.phase_id) ? line.phase_id : null;
      const effectiveCurrencyId = line.currency_id ?? defaultCurrencyId ?? null;
      addToCurrency(effectiveCurrencyId, lineHt, lineVat);
      return {
        organizationId: orgId,
        documentId: 0,
        position: index,
        designation: line.designation,
        quantity: String(qty),
        unitPrice: String(pu),
        vatRate: String(vatRate),
        lineHt: String(lineHt),
        lineTtc: String(Math.round((lineHt + lineVat) * 100) / 100),
        phaseId,
        materialId: line.line_type === "service" ? null : (line.material_id ?? null),
        lineType: line.line_type === "service" ? "service" : "material",
        serviceCategory: line.line_type === "service" ? (line.service_category || null) : null,
        lineNote: line.line_note?.trim() || null,
        currencyId: line.currency_id ?? null,
      };
    });

    const totalsByCurrency = Array.from(totalsByCurrencyMap.entries())
      .filter(([currencyId]) => currencyId != null)
      .map(([currencyId, t]) => ({
        currencyId: currencyId as number,
        totalHt: Math.round(t.totalHt * 100) / 100,
        totalVat: Math.round(t.totalVat * 100) / 100,
        totalTtc: Math.round(t.totalTtc * 100) / 100,
      }));

    // Les remises ne doivent jamais rendre le total d'une devise negatif.
    for (const t of totalsByCurrencyMap.values()) {
      if (Math.round(t.totalHt * 100) < 0 || Math.round(t.totalTtc * 100) < 0) {
        throw new BadRequestException("Le total du document ne peut pas etre negatif : les remises depassent le montant des lignes.");
      }
    }

    // Scalaires retro-compatibles : uniquement le total de la devise par defaut
    // du document (jamais une somme toutes devises confondues).
    const defaultTotals = totalsByCurrencyMap.get(defaultCurrencyId ?? null) ?? { totalHt: 0, totalVat: 0, totalTtc: 0 };

    return {
      lines,
      totalsByCurrency,
      totalHt: Math.round(defaultTotals.totalHt * 100) / 100,
      totalVat: Math.round(defaultTotals.totalVat * 100) / 100,
      totalTtc: Math.round(defaultTotals.totalTtc * 100) / 100,
    };
  }

  // Pour un bon de commande : seule une ligne de type "material" cree/rattache un
  // article de stock (materiau existant du meme nom, insensible a la casse, sinon
  // creation a la volee). Une ligne "service" (main d oeuvre, manutention,
  // honoraires, transport, facture) ne cree JAMAIS de materiau et perd tout
  // material_id. Sans line_type : material_id fourni => materiau, sinon service.
  private async resolveMaterialIdsForPurchaseOrder(
    lines: Array<{ designation: string; material_id?: number; line_type?: string }>,
    orgId: number,
  ) {
    for (const line of lines) {
      line.line_type = line.line_type ?? (line.material_id ? "material" : "service");
      if (line.line_type === "service") line.material_id = undefined;
    }
    if (!lines.some((l) => l.line_type === "material" && !l.material_id && (l.designation || "").trim())) return;

    const existing = await this.db
      .select({ id: batiproMaterials.id, name: batiproMaterials.name })
      .from(batiproMaterials)
      .where(and(eq(batiproMaterials.organizationId, orgId), eq(batiproMaterials.isActive, 1)));
    const byName = new Map(existing.map((m) => [m.name.trim().toLowerCase(), m.id]));

    for (const line of lines) {
      if (line.line_type !== "material" || line.material_id) continue;
      const name = (line.designation || "").trim();
      if (!name) continue;
      const key = name.toLowerCase();
      let materialId = byName.get(key);
      if (!materialId) {
        const created = await this.createMaterial({ name, unit: "unite" } as CreateBatiproMaterialDto, orgId);
        materialId = created.id;
        byName.set(key, materialId);
      }
      line.material_id = materialId;
    }
  }

  private async validPhaseIds(orgId: number, projectId: number) {
    const rows = await this.db
      .select({ id: batiproPhases.id })
      .from(batiproPhases)
      .where(and(eq(batiproPhases.projectId, projectId), eq(batiproPhases.organizationId, orgId), eq(batiproPhases.isActive, 1)));
    return new Set(rows.map((p) => p.id));
  }

  // Liste les documents sortants (devis par defaut) d'un chantier.
  listDocuments(orgId: number, opts: { projectId?: number; type?: string; direction?: string } = {}) {
    return this.db
      .select({
        ...getTableColumns(batiproDocuments),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
        supplierName: suppliers.name,
        subcontractorName: batiproSubcontractors.name,
        projectName: batiproProjects.name,
      })
      .from(batiproDocuments)
      .leftJoin(currencies, eq(currencies.id, batiproDocuments.currencyId))
      .leftJoin(suppliers, eq(suppliers.id, batiproDocuments.supplierId))
      .leftJoin(batiproSubcontractors, eq(batiproSubcontractors.id, batiproDocuments.subcontractorId))
      .leftJoin(batiproProjects, eq(batiproProjects.id, batiproDocuments.projectId))
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocuments.direction, opts.direction ?? "outbound"),
        opts.type ? eq(batiproDocuments.type, opts.type) : undefined,
        opts.projectId ? eq(batiproDocuments.projectId, opts.projectId) : undefined,
      ))
      .orderBy(desc(batiproDocuments.id));
  }

  // Remplace (soft-delete + insert) les lignes de totaux ventiles par devise
  // d'un document (batipro_document_totals), dans la transaction fournie. Suit
  // exactement le meme pattern que le remplacement des lignes de document
  // (soft-delete des actives puis insert des nouvelles, jamais de DELETE).
  private async replaceDocumentTotals(
    tx: any,
    documentId: number,
    orgId: number,
    totalsByCurrency: Array<{ currencyId: number; totalHt: number; totalVat: number; totalTtc: number }>,
  ) {
    await tx.update(batiproDocumentTotals).set({ isActive: 0 })
      .where(and(eq(batiproDocumentTotals.documentId, documentId), eq(batiproDocumentTotals.organizationId, orgId)));
    if (!totalsByCurrency.length) return;
    // L'index unique (document_id, currency_id) n'inclut pas is_active : le
    // soft-delete ci-dessus laisse la ligne en place, donc un ré-insert du meme
    // couple doit passer par ON DUPLICATE KEY UPDATE (memes reactive isActive=1),
    // jamais un insert nu qui violerait l'unicite.
    await tx.insert(batiproDocumentTotals).values(
      totalsByCurrency.map((t) => ({
        organizationId: orgId,
        documentId,
        currencyId: t.currencyId,
        totalHt: String(t.totalHt),
        totalVat: String(t.totalVat),
        totalTtc: String(t.totalTtc),
        isActive: 1,
      })),
    ).onDuplicateKeyUpdate({
      set: {
        totalHt: sql`VALUES(total_ht)`,
        totalVat: sql`VALUES(total_vat)`,
        totalTtc: sql`VALUES(total_ttc)`,
        isActive: 1,
      },
    });
  }

  // Garde-fou comptabilisation : une ecriture ledger SIFA est mono-devise par
  // construction. Un document dont les lignes utilisent reellement PLUSIEURS
  // devises (batipro_document_totals.length > 1) ne peut pas encore etre
  // comptabilise automatiquement — bloque explicitement plutot que de
  // comptabiliser un montant errone. Documents mono-devise (cas normal
  // aujourd'hui) : aucun changement, ce garde-fou ne se declenche jamais.
  private assertSingleCurrencyForLedger(doc: { totalsByCurrency?: Array<{ currencyId: number }> }) {
    if ((doc.totalsByCurrency?.length ?? 0) > 1) {
      throw new BadRequestException(
        "Ce document contient plusieurs devises : la comptabilisation multi-devise n'est pas encore disponible, veuillez séparer les lignes par devise sur des documents distincts.",
      );
    }
  }

  async getDocument(id: number, orgId: number) {
    const [row] = await this.db
      .select({
        ...getTableColumns(batiproDocuments),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
        supplierName: suppliers.name,
        subcontractorName: batiproSubcontractors.name,
      })
      .from(batiproDocuments)
      .leftJoin(currencies, eq(currencies.id, batiproDocuments.currencyId))
      .leftJoin(suppliers, eq(suppliers.id, batiproDocuments.supplierId))
      .leftJoin(batiproSubcontractors, eq(batiproSubcontractors.id, batiproDocuments.subcontractorId))
      .where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId), eq(batiproDocuments.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Document introuvable.");
    const lineRows = await this.db
      .select({
        ...getTableColumns(batiproDocumentLines),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproDocumentLines)
      .leftJoin(currencies, eq(currencies.id, batiproDocumentLines.currencyId))
      .where(and(eq(batiproDocumentLines.documentId, id), eq(batiproDocumentLines.organizationId, orgId), eq(batiproDocumentLines.isActive, 1)))
      .orderBy(batiproDocumentLines.position);
    // Ligne sans devise propre = herite de la devise du document (jamais de
    // NULL affiche cote front).
    const lines = lineRows.map((l) => ({
      ...l,
      currencyCode: l.currencyCode ?? row.currencyCode ?? null,
      currencySymbol: l.currencySymbol ?? row.currencySymbol ?? null,
    }));
    const totalsByCurrencyRows = await this.db
      .select({
        currencyId: batiproDocumentTotals.currencyId,
        totalHt: batiproDocumentTotals.totalHt,
        totalVat: batiproDocumentTotals.totalVat,
        totalTtc: batiproDocumentTotals.totalTtc,
        paidAmount: batiproDocumentTotals.paidAmount,
        fxRate: batiproDocumentTotals.fxRate,
        fxRateDate: batiproDocumentTotals.fxRateDate,
        fxRateSource: batiproDocumentTotals.fxRateSource,
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproDocumentTotals)
      .leftJoin(currencies, eq(currencies.id, batiproDocumentTotals.currencyId))
      .where(and(eq(batiproDocumentTotals.documentId, id), eq(batiproDocumentTotals.organizationId, orgId), eq(batiproDocumentTotals.isActive, 1)))
      .orderBy(batiproDocumentTotals.currencyId);
    return { ...row, lines, totalsByCurrency: totalsByCurrencyRows };
  }

  // Charge un document sortant (BC/facture/devis...) par id+org, sans les
  // lignes/totaux — reutilise pour l'attachement de fichier (photo/scan facture
  // papier). Generique a tout type de batipro_documents (pas restreint a inbound).
  private async getDocumentRow(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproDocuments)
      .where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId), eq(batiproDocuments.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Document introuvable.");
    return row;
  }

  // Attache/remplace le fichier (photo/scan) d'un document — ex. photo de la
  // facture papier recue en magasin, rattachee a une facture fournisseur.
  async attachDocumentFile(documentId: number, file: any, orgId: number, userId?: number) {
    const doc = await this.getDocumentRow(documentId, orgId);
    const stored = await this.objectStorage.putDocument(file, `batipro/documents/${orgId}/${documentId}`);
    if (doc.attachedFileKey) {
      try { await this.objectStorage.deleteObject(doc.attachedFileKey); } catch { /* best-effort */ }
    }
    await this.db.update(batiproDocuments).set({
      attachedFileKey: stored.objectKey,
      attachedFileFormat: stored.mimeType === "application/pdf" ? "pdf" : (stored.mimeType.split("/")[1] || null),
      attachedFileSize: stored.sizeBytes,
    }).where(eq(batiproDocuments.id, documentId));
    await this.publish("attachDocumentFile", ["documents"], "updated", documentId, orgId);
    return { id: documentId, message: "Fichier attache." };
  }

  async documentAttachmentFile(documentId: number, orgId: number) {
    const doc = await this.getDocumentRow(documentId, orgId);
    if (!doc.attachedFileKey) throw new NotFoundException("Aucun fichier attache.");
    const object = await this.objectStorage.getObject(doc.attachedFileKey);
    return { ...object, mimeType: object.contentType };
  }

  async createDocument(input: CreateBatiproDocumentDto, orgId: number) {
    const project = await this.getProject(input.project_id, orgId);
    if (!Array.isArray(input.lines) || !input.lines.length) throw new BadRequestException("Au moins une ligne est requise.");
    const type = input.type ?? "quote";
    if (type === "purchase_order") await this.resolveMaterialIdsForPurchaseOrder(input.lines, orgId);
    const phaseIds = await this.validPhaseIds(orgId, input.project_id);
    const defaultCurrencyId = input.currency_id ?? null;
    const { lines, totalHt, totalVat, totalTtc, totalsByCurrency } = this.computeDocumentTotals(input.lines, orgId, phaseIds, defaultCurrencyId);
    const year = input.issue_date ? new Date(input.issue_date).getFullYear() : new Date().getFullYear();
    // Taux fige optionnel : un BC peut etre cree sans taux ("taux a fixer").
    const fxPatch = this.buildFxPatch(defaultCurrencyId, project.currencyId ?? null, totalTtc, input);

    const documentId = await this.db.transaction(async (tx) => {
      const { number } = await this.nextDocumentNumber(tx, orgId, type, year);
      const [result] = await tx.insert(batiproDocuments).values({
        organizationId: orgId,
        projectId: input.project_id,
        type,
        direction: "outbound",
        number,
        status: "draft",
        currencyId: input.currency_id ?? null,
        supplierId: input.supplier_id ?? null,
        subcontractorId: input.subcontractor_id ?? null,
        totalHt: String(totalHt),
        totalVat: String(totalVat),
        totalTtc: String(totalTtc),
        ...fxPatch,
        notes: input.notes ?? null,
        issueDate: input.issue_date ?? null,
        dueDate: input.due_date ?? null,
      }).$returningId();
      const id = Number(result.id);
      for (const line of lines) line.documentId = id;
      if (lines.length) await tx.insert(batiproDocumentLines).values(lines);
      await this.replaceDocumentTotals(tx, id, orgId, totalsByCurrency);
      return id;
    });

    // Lie le document cree a sa photo/scan source (OCR), si fournie et appartenant a la meme org.
    if (input.sourcePhotoId != null) {
      await this.db
        .update(batiproSitePhotos)
        .set({ linkedDocumentId: documentId })
        .where(and(
          eq(batiproSitePhotos.id, input.sourcePhotoId),
          eq(batiproSitePhotos.organizationId, orgId),
        ));
    }

    if (type === "purchase_order") await this.recomputeProjectRisk(orgId, input.project_id);
    await this.publish("createDocument", ["documents", "document_lines"], "created", documentId, orgId);
    return this.getDocument(documentId, orgId);
  }

  async updateDocument(id: number, input: UpdateBatiproDocumentDto, orgId: number) {
    const doc = await this.getDocument(id, orgId);
    this.assertNotExpense(doc, "modifier");

    // Garde-fou : un BC dont du stock a deja ete receptionne ne peut plus etre
    // annule (le stock est physiquement entre, l'annulation le laisserait
    // fantome). Il faut d'abord contre-passer les receptions (endpoint /cancel
    // sur chaque mouvement) avant de pouvoir annuler le document.
    if (doc.type === "purchase_order" && input.status === "cancelled" && doc.status !== "cancelled") {
      const [movement] = await this.db
        .select({ id: batiproStockMovements.id })
        .from(batiproStockMovements)
        .where(and(
          eq(batiproStockMovements.documentId, id),
          eq(batiproStockMovements.organizationId, orgId),
          eq(batiproStockMovements.movementType, "reception"),
          eq(batiproStockMovements.isActive, 1),
        ))
        .limit(1);
      if (movement) {
        throw new BadRequestException("Impossible d'annuler ce bon de commande : du stock a deja ete receptionne. Annulez d'abord les receptions.");
      }
    }

    // Garde-fou : les lignes d'un BC (partiellement) recu ne sont plus modifiables,
    // sinon quantites/materiaux divergeraient des mouvements de stock existants.
    if (doc.type === "purchase_order" && input.lines !== undefined) {
      let locked = doc.status === "received" || doc.status === "partially_received";
      if (!locked) {
        const [movement] = await this.db
          .select({ id: batiproStockMovements.id })
          .from(batiproStockMovements)
          .where(and(
            eq(batiproStockMovements.documentId, id),
            eq(batiproStockMovements.organizationId, orgId),
            eq(batiproStockMovements.movementType, "reception"),
            eq(batiproStockMovements.isActive, 1),
          ))
          .limit(1);
        locked = !!movement;
      }
      if (locked) {
        throw new BadRequestException("Ce bon de commande a déjà été réceptionné (totalement ou en partie) : ses lignes ne peuvent plus être modifiées. Annulez d'abord les réceptions.");
      }
    }

    const patch: Partial<typeof batiproDocuments.$inferInsert> = {};
    if (input.currency_id !== undefined) patch.currencyId = input.currency_id ?? null;
    if (input.supplier_id !== undefined) patch.supplierId = input.supplier_id ?? null;
    if (input.subcontractor_id !== undefined) patch.subcontractorId = input.subcontractor_id ?? null;
    if (input.issue_date !== undefined) patch.issueDate = input.issue_date || null;
    if (input.due_date !== undefined) patch.dueDate = input.due_date || null;
    if (input.status !== undefined) patch.status = input.status;
    if (input.notes !== undefined) patch.notes = input.notes || null;

    if (input.lines === undefined) await this.applyFxToUpdatePatch(patch, doc, input, undefined, orgId);

    if (input.lines !== undefined) {
      if (doc.type === "purchase_order") await this.resolveMaterialIdsForPurchaseOrder(input.lines, orgId);
      const phaseIds = await this.validPhaseIds(orgId, doc.projectId);
      // Devise par defaut = celle du patch si fournie, sinon celle deja sur le document.
      const defaultCurrencyId = input.currency_id !== undefined ? (input.currency_id ?? null) : (doc.currencyId ?? null);
      const { lines, totalHt, totalVat, totalTtc, totalsByCurrency } = this.computeDocumentTotals(input.lines, orgId, phaseIds, defaultCurrencyId);
      patch.totalHt = String(totalHt);
      patch.totalVat = String(totalVat);
      patch.totalTtc = String(totalTtc);
      await this.applyFxToUpdatePatch(patch, doc, input, totalTtc, orgId);
      await this.db.transaction(async (tx) => {
        // Remplace l'ensemble des lignes (soft-delete des anciennes, insert des nouvelles).
        await tx.update(batiproDocumentLines).set({ isActive: 0 })
          .where(and(eq(batiproDocumentLines.documentId, id), eq(batiproDocumentLines.organizationId, orgId)));
        for (const line of lines) line.documentId = id;
        if (lines.length) await tx.insert(batiproDocumentLines).values(lines);
        await this.replaceDocumentTotals(tx, id, orgId, totalsByCurrency);
        if (Object.keys(patch).length) await tx.update(batiproDocuments).set(patch).where(eq(batiproDocuments.id, id));
      });
    } else if (Object.keys(patch).length) {
      await this.db.update(batiproDocuments).set(patch).where(eq(batiproDocuments.id, id));
    }

    // Lignes ou statut (dont annulation) d'un BC modifies : le montant engage
    // par phase a pu changer, le risque EVM du chantier doit etre recalcule.
    if (doc.type === "purchase_order" && (input.lines !== undefined || input.status !== undefined)) {
      await this.recomputeProjectRisk(orgId, doc.projectId);
    }
    await this.publish("updateDocument", ["documents", "document_lines"], "updated", id, orgId);
    return this.getDocument(id, orgId);
  }

  // ── Bon de commande : confirmation fournisseur (migration 0231) ─────────
  // Accuse de reception du BC par le fournisseur : sent -> confirmed. Refuse
  // pour un devis/facture, un BC encore en brouillon (emettre d'abord) ou annule.
  async confirmPurchaseOrder(id: number, input: ConfirmBatiproDocumentDto, orgId: number, userId?: number) {
    const doc = await this.getDocument(id, orgId);
    if (doc.type !== "purchase_order") throw new BadRequestException("Seul un bon de commande peut etre confirme.");
    if (doc.status === "draft") throw new BadRequestException("Emettez d'abord le bon de commande avant de le confirmer.");
    if (doc.status === "cancelled") throw new BadRequestException("Bon de commande annule : confirmation impossible.");
    if (doc.status !== "sent") throw new BadRequestException(`Ce bon de commande est deja au statut "${doc.status}".`);

    // Taux fige optionnel a la confirmation (fixe la contre-valeur engagee).
    const fxPatch = input.fx_rate != null
      ? this.buildFxPatch(doc.currencyId ?? null, await this.projectCurrencyId(doc.projectId, orgId), Number(doc.totalTtc ?? 0), input)
      : {};

    await this.db.update(batiproDocuments).set({
      ...fxPatch,
      status: "confirmed",
      confirmedAt: sql`CURRENT_TIMESTAMP`,
      confirmedBy: userId ?? null,
      supplierReference: input.supplier_reference ?? null,
      expectedDeliveryDate: input.expected_delivery_date ?? null,
    }).where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));

    // Livraison deja effectuee a l'emission : receptionne toutes les lignes Materiau.
    if (input.already_delivered === true) {
      const lines = doc.lines
        .filter((l) => l.isActive === 1 && l.materialId != null)
        .map((l) => ({ line_id: l.id, quantity: Math.round((Number(l.quantity ?? 0) - Number(l.receivedQuantity ?? 0)) * 100000) / 100000 }))
        .filter((l) => l.quantity > 0);
      if (lines.length) await this.receivePurchaseOrder(id, { lines, note: "Livré à l'émission" } as ReceiveBatiproDocumentDto, orgId, userId);
    }

    await this.publish("confirmPurchaseOrder", ["documents"], "updated", id, orgId);
    return this.getDocument(id, orgId);
  }

  // Montant d'avance fournisseur DEJA VERSE et PAS ENCORE SOLDE pour ce BC :
  // somme des DEBIT sur le sous-compte "Supplier Advance" pour les ecritures
  // liees a ce document (sourceModule=batipro, relatedId=id, type=avance),
  // moins les CREDIT deja poses dessus (solde partiel eventuel a une reception
  // precedente). Une seule reception peut soit tout solder soit rien si aucune
  // avance n'a ete versee -> le calcul reste correct dans les deux cas.
  private async outstandingSupplierAdvance(documentId: number, orgId: number): Promise<number> {
    const [subAccount] = await this.db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.organizationId, orgId), eq(subAccounts.name, "Supplier Advance")))
      .limit(1);
    if (!subAccount) return 0;

    const rows = await this.db
      .select({ side: journalEntryLines.side, amount: journalEntryLines.amount })
      .from(journalEntryLines)
      .innerJoin(journalEntries, eq(journalEntries.id, journalEntryLines.entryId))
      .where(and(
        eq(journalEntryLines.organizationId, orgId),
        eq(journalEntryLines.accountId, subAccount.id),
        eq(journalEntries.sourceModule, "batipro"),
        eq(journalEntries.relatedId, String(documentId)),
        sql`${journalEntries.status} <> 'reversed'`,
      ));
    let outstanding = 0;
    for (const r of rows) {
      const amt = Number(r.amount ?? 0);
      outstanding += r.side === "DEBIT" ? amt : -amt;
    }
    return Math.round(outstanding * 100) / 100;
  }

  // ── Bon de commande : reception physique par ligne (migration 0231) ─────
  // Decouplee de l'emission. Cree un mouvement 'reception' par ligne receptionnee,
  // met a jour received_quantity (cache) et recalcule le statut du document.
  // Refuse : draft/cancelled, sur-reception (cumul > quantite commandee), ligne
  // hors document/org. Solde l'avance fournisseur deja versee si applicable.
  async receivePurchaseOrder(documentId: number, input: ReceiveBatiproDocumentDto, orgId: number, userId?: number) {
    const doc = await this.getDocument(documentId, orgId);
    if (doc.type !== "purchase_order") throw new BadRequestException("Seul un bon de commande peut etre receptionne.");
    if (doc.status === "draft") throw new BadRequestException("Emettez d'abord le bon de commande avant de le receptionner.");
    if (doc.status === "cancelled") throw new BadRequestException("Bon de commande annule : reception impossible.");
    if (doc.status === "received") throw new BadRequestException("Ce bon de commande est deja entierement receptionne.");
    if (!Array.isArray(input.lines) || !input.lines.length) throw new BadRequestException("Au moins une ligne receptionnee est requise.");

    const lineById = new Map(doc.lines.filter((l) => l.isActive === 1).map((l) => [l.id, l]));
    for (const entry of input.lines) {
      const line = lineById.get(entry.line_id);
      if (!line) throw new BadRequestException(`Ligne ${entry.line_id} introuvable sur ce document.`);
      if (line.materialId == null) throw new BadRequestException(`La ligne "${line.designation}" est un service : seule une ligne Matériau peut être réceptionnée.`);
      const ordered = Number(line.quantity ?? 0);
      const alreadyReceived = Number(line.receivedQuantity ?? 0);
      const cumulative = Math.round((alreadyReceived + entry.quantity) * 100000) / 100000;
      if (cumulative > ordered + 0.0005) {
        throw new BadRequestException(`Quantite recue (${cumulative}) superieure a la quantite commandee (${ordered}) pour la ligne "${line.designation}".`);
      }
    }

    const receivedAt = input.received_date ? new Date(input.received_date) : undefined;
    const materialLines = doc.lines.filter((l) => l.isActive === 1 && l.materialId != null);

    await this.db.transaction(async (tx) => {
      for (const entry of input.lines) {
        const line = lineById.get(entry.line_id)!;
        await tx.insert(batiproStockMovements).values({
          organizationId: orgId,
          projectId: doc.projectId,
          materialId: line.materialId as number,
          documentId,
          movementType: "reception",
          quantity: String(entry.quantity),
          note: input.note ?? null,
          createdBy: userId ?? null,
          ...(receivedAt ? { createdAt: receivedAt as any } : {}),
        });
        await this.applyStockDelta(tx, line.materialId as number, orgId, entry.quantity);
        await tx.update(batiproDocumentLines)
          .set({ receivedQuantity: sql`${batiproDocumentLines.receivedQuantity} + ${entry.quantity}` })
          .where(and(eq(batiproDocumentLines.id, entry.line_id), eq(batiproDocumentLines.organizationId, orgId)));
      }

      // Recalcule le statut a partir des quantites a jour (lignes sans materialId
      // = main d'oeuvre/prestations, exclues du calcul et considerees satisfaites).
      const refreshed = await tx
        .select({ id: batiproDocumentLines.id, quantity: batiproDocumentLines.quantity, receivedQuantity: batiproDocumentLines.receivedQuantity })
        .from(batiproDocumentLines)
        .where(and(eq(batiproDocumentLines.documentId, documentId), eq(batiproDocumentLines.organizationId, orgId), eq(batiproDocumentLines.isActive, 1)));
      const trackedLines = refreshed.filter((l) => materialLines.some((m) => m.id === l.id));
      const anyReceived = trackedLines.some((l) => Number(l.receivedQuantity ?? 0) > 0.0005);
      const allReceived = trackedLines.length > 0 && trackedLines.every((l) => Number(l.receivedQuantity ?? 0) >= Number(l.quantity ?? 0) - 0.0005);
      const nextStatus = allReceived ? "received" : anyReceived ? "partially_received" : doc.status;

      const patch: Partial<typeof batiproDocuments.$inferInsert> = { status: nextStatus };
      if (nextStatus === "received") {
        patch.receivedAt = sql`CURRENT_TIMESTAMP` as any;
        patch.receivedBy = userId ?? null;
      }
      await tx.update(batiproDocuments).set(patch).where(eq(batiproDocuments.id, documentId));
    });

    // Solde de l'avance fournisseur eventuellement versee AVANT reception,
    // uniquement lorsque le BC devient entierement receptionne (une avance
    // partielle ne se solde pas au fil des receptions partielles : v1, simple).
    const refreshedDoc = await this.getDocument(documentId, orgId);
    let advanceOffsetLedgerEntryId: number | null = null;
    if (refreshedDoc.status === "received") {
      const outstanding = await this.outstandingSupplierAdvance(documentId, orgId);
      if (outstanding > 0.005) {
        const analyticProjectId = await this.resolveAnalyticProjectId(doc.projectId, orgId);
        const result = await this.ledger.postByRules(
          {
            type: "batipro_advance_offset",
            reference: doc.number ?? `BC-${documentId}`,
            particulars: `Solde avance fournisseur BC ${doc.number ?? documentId}`,
            sourceModule: "batipro",
            relatedId: String(documentId),
            idempotencyKey: `batipro:advance_offset:${documentId}:${Math.round(outstanding * 100)}`,
            currencyId: doc.currencyId ?? undefined,
            amountsByRole: {
              payable: outstanding,
              supplier_advance: outstanding,
            },
            dimensions: { projectId: analyticProjectId },
          },
          orgId,
          userId,
        );
        advanceOffsetLedgerEntryId = result.id > 0 ? result.id : null;
      }
    }

    await this.publish("receivePurchaseOrder", ["documents", "document_lines", "stock_movements"], "updated", documentId, orgId);
    return { ...refreshedDoc, advance_offset_ledger_entry_id: advanceOffsetLedgerEntryId };
  }

  // Annule (soft delete) un mouvement de reception errone et recalcule le statut
  // du document (peut redescendre de received/partially_received vers un statut
  // anterieur). N'annule PAS le solde d'avance deja comptabilise (contre-passation
  // manuelle via l'ecran ledger si necessaire : hors scope v1).
  async cancelReceipt(documentId: number, movementId: number, orgId: number) {
    const doc = await this.getDocument(documentId, orgId);
    if (doc.type !== "purchase_order") throw new BadRequestException("Seul un bon de commande peut avoir des receptions.");

    const [movement] = await this.db
      .select()
      .from(batiproStockMovements)
      .where(and(
        eq(batiproStockMovements.id, movementId),
        eq(batiproStockMovements.documentId, documentId),
        eq(batiproStockMovements.organizationId, orgId),
        eq(batiproStockMovements.movementType, "reception"),
        eq(batiproStockMovements.isActive, 1),
      ))
      .limit(1);
    if (!movement) throw new NotFoundException("Mouvement de reception introuvable.");

    await this.db.transaction(async (tx) => {
      // Refus si le stock recu a deja ete consomme sur le chantier.
      if (movement.projectId != null && movement.materialId) {
        const [agg] = await tx
          .select({
            remaining: sql<string>`COALESCE(SUM(CASE WHEN ${batiproStockMovements.movementType} = 'consumption' THEN -${batiproStockMovements.quantity} ELSE ${batiproStockMovements.quantity} END), 0)`,
          })
          .from(batiproStockMovements)
          .where(and(
            eq(batiproStockMovements.organizationId, orgId),
            eq(batiproStockMovements.projectId, movement.projectId),
            eq(batiproStockMovements.materialId, movement.materialId),
            eq(batiproStockMovements.isActive, 1),
          ));
        if (Number(agg?.remaining ?? 0) - Number(movement.quantity) < -0.0005) {
          throw new BadRequestException("Stock déjà consommé : annulez d'abord la consommation.");
        }
      }
      await tx.update(batiproStockMovements).set({ isActive: 0 }).where(eq(batiproStockMovements.id, movementId));
      if (movement.materialId) await this.applyStockDelta(tx, movement.materialId, orgId, -Number(movement.quantity));

      if (movement.materialId) {
        const [line] = await tx
          .select({ id: batiproDocumentLines.id })
          .from(batiproDocumentLines)
          .where(and(
            eq(batiproDocumentLines.documentId, documentId),
            eq(batiproDocumentLines.organizationId, orgId),
            eq(batiproDocumentLines.materialId, movement.materialId),
            eq(batiproDocumentLines.isActive, 1),
          ))
          .limit(1);
        if (line) {
          await tx.update(batiproDocumentLines)
            .set({ receivedQuantity: sql`GREATEST(${batiproDocumentLines.receivedQuantity} - ${movement.quantity}, 0)` })
            .where(eq(batiproDocumentLines.id, line.id));
        }
      }

      const refreshed = await tx
        .select({ id: batiproDocumentLines.id, quantity: batiproDocumentLines.quantity, receivedQuantity: batiproDocumentLines.receivedQuantity, materialId: batiproDocumentLines.materialId })
        .from(batiproDocumentLines)
        .where(and(eq(batiproDocumentLines.documentId, documentId), eq(batiproDocumentLines.organizationId, orgId), eq(batiproDocumentLines.isActive, 1)));
      const trackedLines = refreshed.filter((l) => l.materialId != null);
      const anyReceived = trackedLines.some((l) => Number(l.receivedQuantity ?? 0) > 0.0005);
      const allReceived = trackedLines.length > 0 && trackedLines.every((l) => Number(l.receivedQuantity ?? 0) >= Number(l.quantity ?? 0) - 0.0005);
      const nextStatus = allReceived ? "received" : anyReceived ? "partially_received" : "confirmed";

      const patch: Partial<typeof batiproDocuments.$inferInsert> = { status: nextStatus };
      if (nextStatus !== "received") {
        patch.receivedAt = null;
        patch.receivedBy = null;
      }
      await tx.update(batiproDocuments).set(patch).where(eq(batiproDocuments.id, documentId));
    });

    await this.publish("cancelReceipt", ["documents", "document_lines", "stock_movements"], "updated", documentId, orgId);
    return this.getDocument(documentId, orgId);
  }

  async deleteDocument(id: number, orgId: number) {
    const doc = await this.getDocument(id, orgId);
    this.assertNotExpense(doc, "supprimer");
    await this.db.update(batiproDocuments).set({ isActive: 0 }).where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));
    if (doc.type === "purchase_order") await this.recomputeProjectRisk(orgId, doc.projectId);
    await this.publish("deleteDocument", ["documents"], "deleted", id, orgId);
    return { message: "Document supprime." };
  }

  // ── Depense chantier (lot 2) : type=expense / direction=outbound ───────────
  // Une depense = une ligne de batipro_documents + UNE ligne de service. Aucun
  // stock, aucune reception, fournisseur facultatif. Montants EXACTS en centimes
  // (jamais d arrondi : plus de 2 decimales = 400). Statuts : recorded | paid |
  // cancelled. Lot 3 : reglement via recordPayment (recordExpensePayment) et
  // comptabilisation via postPurchaseToLedger (batipro_purchase / batipro_supplier_payment).

  private static readonly EXPENSE_CATEGORIES = ["labor", "handling", "fees", "transport", "hardware_invoice", "other"];

  // Verrou des endpoints generiques (update/delete/share/html) : une depense passe par /expenses.
  private assertNotExpense(doc: { type: string }, action: string) {
    if (doc.type === "expense") throw new BadRequestException(`Impossible de ${action} une depense via /documents : utilisez /expenses.`);
  }

  // Beneficiaire affiche : ouvrier > sous-traitant > fournisseur > texte libre.
  static beneficiaryOf(b: {
    supplierId?: number | null; supplierName?: string | null;
    subcontractorId?: number | null; subcontractorName?: string | null;
    workerId?: number | null; workerName?: string | null;
    beneficiaryName?: string | null;
  }): { kind: "worker" | "subcontractor" | "supplier" | "text" | null; id: number | null; name: string | null } {
    if (b.workerId != null) return { kind: "worker", id: Number(b.workerId), name: b.workerName ?? b.beneficiaryName ?? null };
    if (b.subcontractorId != null) return { kind: "subcontractor", id: Number(b.subcontractorId), name: b.subcontractorName ?? b.beneficiaryName ?? null };
    if (b.supplierId != null) return { kind: "supplier", id: Number(b.supplierId), name: b.supplierName ?? b.beneficiaryName ?? null };
    if (b.beneficiaryName) return { kind: "text", id: null, name: b.beneficiaryName };
    return { kind: null, id: null, name: null };
  }

  private centsStr(c: number) {
    return (c / 100).toFixed(2);
  }

  // Valide les montants (2 decimales max, > 0, HT <= TTC) et renvoie les centimes.
  private expenseAmounts(ttc: number, ht: number | undefined) {
    const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
    if (!isAmount(ttc) || !(ttc > 0)) throw new BadRequestException("Le montant TTC doit etre strictement positif.");
    if (!hasAtMostTwoDecimals(ttc)) throw new BadRequestException("Le montant TTC admet 2 decimales maximum.");
    if (ht !== undefined) {
      if (!isAmount(ht) || !(ht > 0)) throw new BadRequestException("Le montant HT doit etre strictement positif.");
      if (!hasAtMostTwoDecimals(ht)) throw new BadRequestException("Le montant HT admet 2 decimales maximum.");
    }
    const ttcC = toCents(ttc);
    const htC = ht === undefined ? ttcC : toCents(ht);
    if (htC > ttcC) throw new BadRequestException("Le montant HT ne peut pas depasser le TTC.");
    return { ttcC, htC, vatC: ttcC - htC };
  }

  // Beneficiaire valide : un seul des supplier_id / subcontractor_id / worker_id selon kind.
  private async resolveExpenseBeneficiary(
    orgId: number,
    input: { beneficiary_kind?: string; beneficiary_name?: string; supplier_id?: number; subcontractor_id?: number; worker_id?: number },
  ) {
    const ids = [input.supplier_id, input.subcontractor_id, input.worker_id].filter((v) => v != null);
    if (ids.length > 1) throw new BadRequestException("Un seul beneficiaire : supplier_id, subcontractor_id ou worker_id.");
    const kind = input.beneficiary_kind
      ?? (input.worker_id != null ? "worker" : input.subcontractor_id != null ? "subcontractor" : input.supplier_id != null ? "supplier" : input.beneficiary_name ? "text" : undefined);
    const out = { supplierId: null as number | null, subcontractorId: null as number | null, beneficiaryWorkerId: null as number | null, beneficiaryName: null as string | null };
    if (!kind) return out;
    const idOf = { supplier: input.supplier_id, subcontractor: input.subcontractor_id, worker: input.worker_id } as Record<string, number | undefined>;
    // Un identifiant fourni qui ne correspond pas au kind choisi = incoherent.
    const mismatch = (k: string) => ids.length > 0 && idOf[k] == null;
    if (kind === "text") {
      const name = (input.beneficiary_name ?? "").trim();
      if (!name) throw new BadRequestException("Le nom du beneficiaire est obligatoire.");
      if (ids.length) throw new BadRequestException("Beneficiaire texte : aucun identifiant a fournir.");
      out.beneficiaryName = name;
    } else if (kind === "supplier") {
      if (input.supplier_id == null || mismatch("supplier")) throw new BadRequestException("supplier_id requis pour un beneficiaire fournisseur.");
      const [r] = await this.db.select({ id: suppliers.id }).from(suppliers)
        .where(and(eq(suppliers.id, input.supplier_id), eq(suppliers.organizationId, orgId))).limit(1);
      if (!r) throw new BadRequestException("Fournisseur introuvable.");
      out.supplierId = r.id;
    } else if (kind === "subcontractor") {
      if (input.subcontractor_id == null || mismatch("subcontractor")) throw new BadRequestException("subcontractor_id requis pour un beneficiaire sous-traitant.");
      const [r] = await this.db.select({ id: batiproSubcontractors.id }).from(batiproSubcontractors)
        .where(and(eq(batiproSubcontractors.id, input.subcontractor_id), eq(batiproSubcontractors.organizationId, orgId), eq(batiproSubcontractors.isActive, 1))).limit(1);
      if (!r) throw new BadRequestException("Sous-traitant introuvable.");
      out.subcontractorId = r.id;
    } else if (kind === "worker") {
      if (input.worker_id == null || mismatch("worker")) throw new BadRequestException("worker_id requis pour un beneficiaire ouvrier.");
      const [r] = await this.db.select({ id: batiproWorkers.id }).from(batiproWorkers)
        .where(and(eq(batiproWorkers.id, input.worker_id), eq(batiproWorkers.organizationId, orgId), eq(batiproWorkers.isActive, 1))).limit(1);
      if (!r) throw new BadRequestException("Ouvrier introuvable.");
      out.beneficiaryWorkerId = r.id;
    } else {
      throw new BadRequestException("beneficiary_kind invalide.");
    }
    return out;
  }

  // Document + ligne + libelles pour la reponse JSON d une depense.
  private async loadExpenseBundle(id: number, orgId: number) {
    const [doc] = await this.db
      .select()
      .from(batiproDocuments)
      .where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId), eq(batiproDocuments.type, "expense"), eq(batiproDocuments.isActive, 1)))
      .limit(1);
    if (!doc) throw new NotFoundException("Depense introuvable.");
    const [line] = await this.db
      .select()
      .from(batiproDocumentLines)
      .where(and(eq(batiproDocumentLines.documentId, id), eq(batiproDocumentLines.isActive, 1)))
      .orderBy(batiproDocumentLines.position, batiproDocumentLines.id)
      .limit(1);
    const [project] = await this.db.select({ name: batiproProjects.name }).from(batiproProjects).where(eq(batiproProjects.id, doc.projectId)).limit(1);
    let currencyCode: string | null = null;
    if (doc.currencyId != null) {
      const [c] = await this.db.select({ code: currencies.currencyCode }).from(currencies).where(eq(currencies.id, doc.currencyId)).limit(1);
      currencyCode = c?.code ?? null;
    }
    let supplierName: string | null = null;
    let subcontractorName: string | null = null;
    let workerName: string | null = null;
    if (doc.supplierId != null) {
      const [r] = await this.db.select({ n: suppliers.name }).from(suppliers).where(eq(suppliers.id, doc.supplierId)).limit(1);
      supplierName = r?.n ?? null;
    }
    if (doc.subcontractorId != null) {
      const [r] = await this.db.select({ n: batiproSubcontractors.name }).from(batiproSubcontractors).where(eq(batiproSubcontractors.id, doc.subcontractorId)).limit(1);
      subcontractorName = r?.n ?? null;
    }
    if (doc.beneficiaryWorkerId != null) {
      const [r] = await this.db.select({ n: batiproWorkers.fullName }).from(batiproWorkers).where(eq(batiproWorkers.id, doc.beneficiaryWorkerId)).limit(1);
      workerName = r?.n ?? null;
    }
    return { doc, line: line ?? null, projectName: project?.name ?? null, currencyCode, supplierName, subcontractorName, workerName };
  }

  // Contrat JSON d une depense (montants en chaines decimales exactes).
  static toExpenseJson(b: {
    doc: any; line: any | null; projectName: string | null; currencyCode: string | null;
    supplierName?: string | null; subcontractorName?: string | null; workerName?: string | null;
  }) {
    const { doc, line } = b;
    const cents = (v: unknown) => toCents(v as any);
    const ttc = cents(doc.totalTtc);
    const paid = cents(doc.paidAmount);
    const str = (c: number) => (c / 100).toFixed(2);
    const cancelled = doc.status === "cancelled";
    const iso = (d: unknown) => (d ? new Date(d as any).toISOString() : null);
    return {
      id: Number(doc.id),
      type: "expense" as const,
      number: doc.number ?? null,
      status: doc.status as string,
      projectId: Number(doc.projectId),
      projectName: b.projectName,
      category: (line?.serviceCategory ?? "other") as string,
      designation: (line?.designation ?? "") as string,
      expenseDate: (doc.issueDate ?? null) as string | null,
      currencyId: (doc.currencyId ?? null) as number | null,
      currencyCode: b.currencyCode,
      amountHt: str(cents(doc.totalHt)),
      amountVat: str(cents(doc.totalVat)),
      amountTtc: str(ttc),
      vatRate: (line?.vatRate != null ? String(line.vatRate) : null) as string | null,
      paidAmount: str(paid),
      balance: cancelled ? "0.00" : str(Math.max(ttc - paid, 0)),
      fxRate: (doc.fxRate ?? null) as string | null,
      totalTtcProjectCcy: (doc.totalTtcProjectCcy ?? null) as string | null,
      paidAmountProjectCcy: doc.paidAmountProjectCcy != null ? String(doc.paidAmountProjectCcy) : "0.00",
      beneficiary: BatiproService.beneficiaryOf({
        supplierId: doc.supplierId, supplierName: b.supplierName,
        subcontractorId: doc.subcontractorId, subcontractorName: b.subcontractorName,
        workerId: doc.beneficiaryWorkerId, workerName: b.workerName,
        beneficiaryName: doc.beneficiaryName,
      }),
      phaseId: (line?.phaseId ?? null) as number | null,
      lineNote: (line?.lineNote ?? null) as string | null,
      notes: (doc.notes ?? null) as string | null,
      hasAttachment: !!doc.attachedFileKey,
      ledgerEntryId: (doc.ledgerEntryId ?? null) as number | null,
      paymentLedgerEntryId: (doc.paymentLedgerEntryId ?? null) as number | null,
      createdBy: (doc.createdBy ?? null) as number | null,
      cancelledAt: iso(doc.cancelledAt),
      cancelledBy: (doc.cancelledBy ?? null) as number | null,
      cancelReason: (doc.cancelReason ?? null) as string | null,
    };
  }

  async getExpense(id: number, orgId: number, scope: BatiproProjectScope = "all") {
    const bundle = await this.loadExpenseBundle(id, orgId);
    await this.assertProjectInScope(bundle.doc.projectId, orgId, scope);
    return BatiproService.toExpenseJson(bundle);
  }

  async createExpense(input: CreateBatiproExpenseDto, orgId: number, userId: number | undefined, scope: BatiproProjectScope = "all") {
    await this.assertProjectInScope(input.project_id, orgId, scope);
    const project = await this.getProject(input.project_id, orgId);
    if (input.currency_id == null) throw new BadRequestException("La devise est obligatoire.");
    if (!BatiproService.EXPENSE_CATEGORIES.includes(input.category)) throw new BadRequestException("Categorie de depense invalide.");
    const designation = (input.designation ?? "").trim();
    if (!designation || designation.length > 500) throw new BadRequestException("Designation obligatoire (500 caracteres maximum).");
    if (!input.expense_date) throw new BadRequestException("La date de la depense est obligatoire.");
    const currency = await this.findActiveCurrency(Number(input.currency_id));
    if (!currency) throw new BadRequestException("Devise inconnue ou inactive.");
    const { ttcC, htC, vatC } = this.expenseAmounts(input.amount_ttc, input.amount_ht);
    if (input.phase_id != null && !(await this.validPhaseIds(orgId, input.project_id)).has(input.phase_id)) {
      throw new BadRequestException("Cette phase n'appartient pas a ce chantier.");
    }
    const beneficiary = await this.resolveExpenseBeneficiary(orgId, input);
    const fxPatch = this.buildFxPatch(input.currency_id, project.currencyId ?? null, this.centsStr(ttcC), input);
    const issueDate = String(input.expense_date).slice(0, 10);
    const year = Number(issueDate.slice(0, 4)) || new Date().getFullYear();

    const documentId = await this.db.transaction(async (tx) => {
      const { number } = await this.nextDocumentNumber(tx, orgId, "expense", year);
      const [result] = await tx.insert(batiproDocuments).values({
        organizationId: orgId,
        projectId: input.project_id,
        type: "expense",
        direction: "outbound",
        number,
        status: "recorded",
        currencyId: input.currency_id,
        supplierId: beneficiary.supplierId,
        subcontractorId: beneficiary.subcontractorId,
        beneficiaryWorkerId: beneficiary.beneficiaryWorkerId,
        beneficiaryName: beneficiary.beneficiaryName,
        totalHt: this.centsStr(htC),
        totalVat: this.centsStr(vatC),
        totalTtc: this.centsStr(ttcC),
        ...fxPatch,
        notes: input.notes ?? null,
        issueDate,
        createdBy: userId ?? null,
      }).$returningId();
      const id = Number(result.id);
      await tx.insert(batiproDocumentLines).values({
        organizationId: orgId,
        documentId: id,
        position: 0,
        designation,
        quantity: "1",
        unitPrice: this.centsStr(htC),
        vatRate: input.vat_rate != null ? String(input.vat_rate) : "0",
        lineHt: this.centsStr(htC),
        lineTtc: this.centsStr(ttcC),
        phaseId: input.phase_id ?? null,
        materialId: null,
        lineType: "service",
        serviceCategory: input.category,
        lineNote: input.line_note ?? null,
        currencyId: null,
      });
      return id;
    });

    if (input.phase_id != null) await this.recomputeProjectRisk(orgId, input.project_id);
    await this.publish("createExpense", ["documents", "document_lines"], "created", documentId, orgId);
    // SMS proprietaire + ingenieurs (lien actif avec telephone) ; ne throw jamais.
    void this.ownerNotifier?.notifyExpense(orgId, input.project_id, {
      designation,
      amount: fromCents(ttcC),
      currencyId: Number(input.currency_id),
      loadBudgetSummary: async () => {
        const s = await this.projectBudgetSummary(input.project_id, orgId);
        return { spent: s.spent, budget: s.budget };
      },
    });
    return BatiproService.toExpenseJson(await this.loadExpenseBundle(documentId, orgId));
  }

  async updateExpense(id: number, input: UpdateBatiproExpenseDto, orgId: number, scope: BatiproProjectScope = "all") {
    const cur = await this.loadExpenseBundle(id, orgId);
    const doc = cur.doc;
    await this.assertProjectInScope(doc.projectId, orgId, scope);
    if (doc.status === "cancelled") throw new BadRequestException("Depense annulee : modification impossible.");
    const line = cur.line;
    const locked = doc.ledgerEntryId != null || toCents(doc.paidAmount) > 0;

    const newTtc = input.amount_ttc ?? Number(doc.totalTtc);
    // TTC change sans HT = HT aligne sur le TTC (defaut de la creation).
    const newHt = input.amount_ht ?? (input.amount_ttc !== undefined ? undefined : Number(doc.totalHt));
    const amountsTouched = input.amount_ttc !== undefined || input.amount_ht !== undefined;
    const currencyTouched = input.currency_id !== undefined && input.currency_id !== doc.currencyId;
    if (locked) {
      const amountChanged = (input.amount_ttc !== undefined && toCents(input.amount_ttc) !== toCents(doc.totalTtc))
        || (input.amount_ht !== undefined && toCents(input.amount_ht) !== toCents(doc.totalHt));
      if (amountChanged || currencyTouched) {
        throw new BadRequestException("Montant et devise non modifiables : la depense est deja comptabilisee ou payee.");
      }
      if (input.fx_rate != null) throw new BadRequestException("Depense payee/comptabilisee : utilisez PATCH /documents/:id/fx-rate.");
    }

    const docPatch: Partial<typeof batiproDocuments.$inferInsert> = {};
    const linePatch: Partial<typeof batiproDocumentLines.$inferInsert> = {};
    if (input.category !== undefined) {
      if (!BatiproService.EXPENSE_CATEGORIES.includes(input.category)) throw new BadRequestException("Categorie de depense invalide.");
      linePatch.serviceCategory = input.category;
    }
    if (input.designation !== undefined) {
      const d = input.designation.trim();
      if (!d || d.length > 500) throw new BadRequestException("Designation obligatoire (500 caracteres maximum).");
      linePatch.designation = d;
    }
    if (input.expense_date !== undefined) docPatch.issueDate = String(input.expense_date).slice(0, 10);
    if (input.line_note !== undefined) linePatch.lineNote = input.line_note;
    if (input.vat_rate !== undefined) linePatch.vatRate = String(input.vat_rate);
    if (input.notes !== undefined) docPatch.notes = input.notes;
    if (currencyTouched) {
      if (input.currency_id == null) throw new BadRequestException("La devise est obligatoire.");
      if (!(await this.findActiveCurrency(Number(input.currency_id)))) throw new BadRequestException("Devise inconnue ou inactive.");
      docPatch.currencyId = input.currency_id;
    }
    let newTotalForFx: number | undefined;
    if (amountsTouched && !locked) {
      const { ttcC, htC, vatC } = this.expenseAmounts(newTtc, newHt);
      docPatch.totalHt = this.centsStr(htC);
      docPatch.totalVat = this.centsStr(vatC);
      docPatch.totalTtc = this.centsStr(ttcC);
      linePatch.unitPrice = this.centsStr(htC);
      linePatch.lineHt = this.centsStr(htC);
      linePatch.lineTtc = this.centsStr(ttcC);
      newTotalForFx = ttcC / 100;
    }
    let phaseTouched = false;
    if (input.phase_id !== undefined) {
      if (input.phase_id !== null && !(await this.validPhaseIds(orgId, doc.projectId)).has(input.phase_id)) {
        throw new BadRequestException("Cette phase n'appartient pas a ce chantier.");
      }
      linePatch.phaseId = input.phase_id;
      phaseTouched = true;
    }
    if (["beneficiary_kind", "beneficiary_name", "supplier_id", "subcontractor_id", "worker_id"].some((k) => (input as any)[k] !== undefined)) {
      Object.assign(docPatch, await this.resolveExpenseBeneficiary(orgId, input));
    }
    // Taux fige : recalcule la contre-valeur si le total/devise/taux change.
    await this.applyFxToUpdatePatch(
      docPatch,
      { projectId: doc.projectId, currencyId: doc.currencyId ?? null, totalTtc: doc.totalTtc, fxRate: doc.fxRate ?? null },
      input as any,
      newTotalForFx,
      orgId,
    );

    if (Object.keys(docPatch).length || Object.keys(linePatch).length) {
      await this.db.transaction(async (tx) => {
        if (Object.keys(docPatch).length) await tx.update(batiproDocuments).set(docPatch).where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));
        if (line && Object.keys(linePatch).length) await tx.update(batiproDocumentLines).set(linePatch).where(eq(batiproDocumentLines.id, line.id));
      });
    }
    if ((phaseTouched || amountsTouched || currencyTouched) && ((line?.phaseId ?? null) != null || (linePatch.phaseId ?? null) != null)) {
      await this.recomputeProjectRisk(orgId, doc.projectId);
    }
    await this.publish("updateExpense", ["documents", "document_lines"], "updated", id, orgId);
    return BatiproService.toExpenseJson(await this.loadExpenseBundle(id, orgId));
  }

  // Annulation (soft, historique conserve). Refusee si un reglement existe.
  async cancelExpense(id: number, reason: string, orgId: number, userId: number | undefined, scope: BatiproProjectScope = "all") {
    const { doc, line } = await this.loadExpenseBundle(id, orgId);
    await this.assertProjectInScope(doc.projectId, orgId, scope);
    const why = (reason ?? "").trim();
    if (why.length < 3) throw new BadRequestException("Motif d'annulation obligatoire (3 caracteres minimum).");
    if (doc.status === "cancelled") throw new BadRequestException("Depense deja annulee.");
    if (toCents(doc.paidAmount) > 0) throw new BadRequestException("Depense deja payee : annulation impossible (annulez d'abord le reglement).");
    if (doc.cancelledAt) throw new ConflictException("Annulation deja en cours ou effectuee.");

    // Reserve la ligne (cancelled_at) AVANT de contre-passer : pas de double
    // contre-passation, et recordPayment refuse une depense en cours d annulation.
    const claimedAt = new Date();
    const claim = await this.db.update(batiproDocuments)
      .set({ cancelledAt: claimedAt })
      .where(and(
        eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId), eq(batiproDocuments.isActive, 1),
        eq(batiproDocuments.status, "recorded"), isNull(batiproDocuments.cancelledAt), sql`${batiproDocuments.paidAmount} = 0`,
      ));
    const claimHeader = (Array.isArray(claim) ? claim[0] : claim) as { affectedRows?: number } | undefined;
    if (Number(claimHeader?.affectedRows ?? 0) === 0) throw new ConflictException("Depense modifiee entre-temps (reglement ou annulation) : rechargez puis reessayez.");
    const release = () => this.db.update(batiproDocuments).set({ cancelledAt: null })
      .where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId), eq(batiproDocuments.status, "recorded")));

    // Depense comptabilisee (non payee) : contre-passation de l ecriture d achat.
    // Ecriture encore en attente d approbation : annulee pour ne jamais etre postee.
    try {
      let entryId = doc.ledgerEntryId != null ? Number(doc.ledgerEntryId) : null;
      let alreadyReversed = false;
      if (entryId == null) {
        const found = await this.findExpenseEntry(id, orgId);
        if (found) {
          entryId = Number(found.id);
          alreadyReversed = found.status === "reversed" || found.reversedById != null;
        }
      }
      if (entryId != null && !alreadyReversed) {
        try {
          await this.ledger.reverse(entryId, `Annulation depense ${doc.number ?? `DEP-${id}`} : ${why}`.slice(0, 200), orgId, userId);
        } catch (err) {
          // Seul "deja contre-passee" est tolere (une periode cloturee bloque l annulation).
          if (!(err instanceof ConflictException && /contre-pass/i.test(err.message))) throw err;
        }
      } else if (entryId == null) {
        await this.db.update(ledgerPendingEntries)
          .set({ status: "cancelled" })
          .where(and(
            eq(ledgerPendingEntries.organizationId, orgId),
            eq(ledgerPendingEntries.sourceModule, "batipro"),
            eq(ledgerPendingEntries.relatedId, String(id)),
            eq(ledgerPendingEntries.status, "pending"),
          ));
        // Approuvee entre-temps : ne pas annuler a l aveugle.
        if (await this.findExpenseEntry(id, orgId)) {
          throw new ConflictException("L'ecriture comptable vient d'etre approuvee : reessayez l'annulation.");
        }
      }
    } catch (err) {
      await release();
      throw err;
    }

    await this.db.update(batiproDocuments).set({
      status: "cancelled",
      cancelledAt: claimedAt,
      cancelledBy: userId ?? null,
      cancelReason: why.slice(0, 500),
    }).where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));
    if (line?.phaseId != null) await this.recomputeProjectRisk(orgId, doc.projectId);
    await this.publish("cancelExpense", ["documents"], "updated", id, orgId);
    return BatiproService.toExpenseJson(await this.loadExpenseBundle(id, orgId));
  }

  // Suppression = soft delete (is_active=0), seulement si la depense est vierge.
  async deleteExpense(id: number, orgId: number, scope: BatiproProjectScope = "all") {
    const { doc, line } = await this.loadExpenseBundle(id, orgId);
    await this.assertProjectInScope(doc.projectId, orgId, scope);
    if (doc.status !== "recorded" || toCents(doc.paidAmount) > 0 || doc.ledgerEntryId != null || doc.cancelledAt) {
      throw new BadRequestException("Suppression impossible : annulez la depense.");
    }
    // Ecriture d achat postee (ledger_entry_id non relie) ou en attente d approbation : annuler, pas supprimer.
    if ((await this.findExpenseEntry(id, orgId)) || (await this.expensePendingRows(id, orgId)).some((r) => r.status === "pending")) {
      throw new BadRequestException("Suppression impossible : la depense a une ecriture comptable, annulez la depense.");
    }
    await this.db.transaction(async (tx) => {
      await tx.update(batiproDocuments).set({ isActive: 0 }).where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));
      await tx.update(batiproDocumentLines).set({ isActive: 0 }).where(eq(batiproDocumentLines.documentId, id));
    });
    if (line?.phaseId != null) await this.recomputeProjectRisk(orgId, doc.projectId);
    await this.publish("deleteExpense", ["documents", "document_lines"], "deleted", id, orgId);
    return { message: "Depense supprimee." };
  }

  // ── Phase 3 : situations de travaux (type=situation, direction=outbound) ──
  //
  // HYPOTHESES DE CALCUL (logique BTP standard, documentees) :
  //  - Une situation = decompte periodique. Chaque ligne reference une PHASE +
  //    un % d'avancement CUMULE (progress_pct) atteint a cette situation.
  //  - Montant de marche d'une phase : (1) si `contract_amount` est saisi sur la
  //    ligne, on l'utilise ; sinon (2) somme des line_ht des DEVIS sortants du
  //    chantier (parent si fourni, sinon tous devis actifs) dont les lignes sont
  //    rattachees a cette phase. Si aucune reference : montant de marche = 0.
  //  - Montant de la periode pour la ligne =
  //      montant_marche_phase * (progress_pct_courant - progress_pct_precedent) / 100
  //    ou progress_pct_precedent = max des progress_pct des situations ANTERIEURES
  //    actives du chantier sur la meme phase (0 si premiere situation).
  //  - Les totaux HT/TVA/TTC sont recalcules serveur. Chaque ligne stocke le
  //    montant de periode dans line_ht (quantity=1, unit_price=montant periode)
  //    pour rester compatible avec le rendu HTML/totaux generiques.

  // Montant de marche par phase, deduit des devis sortants du chantier, VENTILE
  // PAR DEVISE (une ligne peut porter sa propre devise, migration 0232 ; sinon
  // elle herite de la devise du document). Renvoie Map<phaseId, Map<currencyId
  // (0 = sans devise), montant_ht>>. parentDocumentId : si fourni, ne considere
  // que ce devis ; sinon tous les devis actifs du chantier.
  // IMPORTANT : ne JAMAIS sommer aveuglement toutes devises confondues — les
  // appelants doivent comparer un plafond dans la devise de la phase.
  private async phaseContractAmounts(orgId: number, projectId: number, parentDocumentId?: number | null) {
    const rows = await this.db
      .select({ phaseId: batiproDocumentLines.phaseId, lineHt: batiproDocumentLines.lineHt, lineCurrencyId: batiproDocumentLines.currencyId, phaseCurrencyId: batiproPhases.currencyId })
      .from(batiproDocumentLines)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
      .leftJoin(batiproPhases, eq(batiproPhases.id, batiproDocumentLines.phaseId))
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.direction, "outbound"),
        eq(batiproDocuments.type, "quote"),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocumentLines.isActive, 1),
        parentDocumentId ? eq(batiproDocuments.id, parentDocumentId) : undefined,
      ));
    const byPhase = new Map<number, Map<number, number>>();
    for (const r of rows) {
      if (r.phaseId == null) continue;
      // Meme regle de fallback que phaseAmountInCurrency : la ligne herite de la
      // devise de la phase (jamais du document), pour que les deux cotes
      // (ecriture ici, lecture dans phaseAmountInCurrency) bucketisent pareil.
      const currencyId = r.lineCurrencyId ?? r.phaseCurrencyId ?? 0;
      const byCurrency = byPhase.get(r.phaseId) ?? new Map<number, number>();
      byCurrency.set(currencyId, (byCurrency.get(currencyId) ?? 0) + Number(r.lineHt ?? 0));
      byPhase.set(r.phaseId, byCurrency);
    }
    return byPhase;
  }

  // Avancement CUMULE deja acte par phase (situations ANTERIEURES actives du
  // chantier). Renvoie Map<phaseId, max_progress_pct>. Permet de pre-remplir une
  // nouvelle situation et de calculer le delta de la periode.
  private async priorProgressByPhase(orgId: number, projectId: number, excludeDocumentId?: number) {
    const rows = await this.db
      .select({ phaseId: batiproDocumentLines.phaseId, progressPct: batiproDocumentLines.progressPct })
      .from(batiproDocumentLines)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.direction, "outbound"),
        eq(batiproDocuments.type, "situation"),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocumentLines.isActive, 1),
        excludeDocumentId ? sql`${batiproDocuments.id} <> ${excludeDocumentId}` : undefined,
      ));
    const byPhase = new Map<number, number>();
    for (const r of rows) {
      if (r.phaseId == null || r.progressPct == null) continue;
      const v = Number(r.progressPct);
      if (v > (byPhase.get(r.phaseId) ?? 0)) byPhase.set(r.phaseId, v);
    }
    return byPhase;
  }

  // Montant deja facture (cumul des situations ANTERIEURES actives) par phase,
  // VENTILE PAR DEVISE (meme logique que phaseContractAmounts, voir plus haut).
  // Renvoie Map<phaseId, Map<currencyId (0 = sans devise), montant_ht_cumule>>.
  // Sert au plafond de paiement (cap - deja_paye) pour ne jamais depasser le
  // budget planifie d'une phase, comparaison faite dans la devise de la phase.
  private async priorPaidAmountByPhase(orgId: number, projectId: number, excludeDocumentId?: number) {
    const rows = await this.db
      .select({ phaseId: batiproDocumentLines.phaseId, lineHt: batiproDocumentLines.lineHt, lineCurrencyId: batiproDocumentLines.currencyId, phaseCurrencyId: batiproPhases.currencyId })
      .from(batiproDocumentLines)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentLines.documentId))
      .leftJoin(batiproPhases, eq(batiproPhases.id, batiproDocumentLines.phaseId))
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.direction, "outbound"),
        eq(batiproDocuments.type, "situation"),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocumentLines.isActive, 1),
        excludeDocumentId ? sql`${batiproDocuments.id} <> ${excludeDocumentId}` : undefined,
      ));
    const byPhase = new Map<number, Map<number, number>>();
    for (const r of rows) {
      if (r.phaseId == null) continue;
      // Meme regle de fallback que phaseAmountInCurrency (ligne -> phase, jamais document).
      const currencyId = r.lineCurrencyId ?? r.phaseCurrencyId ?? 0;
      const byCurrency = byPhase.get(r.phaseId) ?? new Map<number, number>();
      byCurrency.set(currencyId, (byCurrency.get(currencyId) ?? 0) + Number(r.lineHt ?? 0));
      byPhase.set(r.phaseId, byCurrency);
    }
    return byPhase;
  }

  // Plafond de paiement d'une phase a la date T (SCRUM-267).
  //  - cap_mode = 'off', ou plannedBudget absent → pas de plafond (null).
  //  - cap_mode = 'manual' → plafond = plannedBudget plein (pas de prorata).
  //  - cap_mode = 'planning' (defaut) → plafond = plannedBudget * ratio temps
  //    ecoule, ratio borne [0..1]. Duree = plannedDurationDays si renseignee,
  //    sinon (endDate - startDate) en jours. Sans aucune duree disponible en
  //    mode planning : pas de plafond (comportement 'off', pas de crash).
  private phasePaymentCap(
    phase: Pick<typeof batiproPhases.$inferSelect, "plannedBudget" | "plannedDurationDays" | "capMode" | "startDate" | "endDate">,
    dateT: Date = new Date(),
  ): number | null {
    const plannedBudget = phase.plannedBudget != null ? Number(phase.plannedBudget) : null;
    const capMode = phase.capMode ?? "planning";
    if (capMode === "off" || plannedBudget == null) return null;
    if (capMode === "manual") return plannedBudget;

    // capMode === "planning"
    let durationDays = phase.plannedDurationDays ?? null;
    if (durationDays == null && phase.startDate && phase.endDate) {
      const start = new Date(phase.startDate);
      const end = new Date(phase.endDate);
      const diffMs = end.getTime() - start.getTime();
      durationDays = Math.round(diffMs / 86400000);
    }
    if (!phase.startDate || !durationDays || durationDays <= 0) return null;

    const start = new Date(phase.startDate);
    const elapsedDays = (dateT.getTime() - start.getTime()) / 86400000;
    const ratio = Math.min(1, Math.max(0, elapsedDays / durationDays));
    return Math.round(plannedBudget * ratio * 100) / 100;
  }

  // Extrait, depuis une Map<phaseId, Map<currencyId, montant>> (voir
  // phaseContractAmounts/priorPaidAmountByPhase), le montant DANS LA DEVISE DE
  // LA PHASE uniquement (0 = sans devise). Ne mélange jamais plusieurs devises :
  // un montant dans une autre devise que celle de la phase est ignoré ici (le
  // plafond de paiement compare toujours des montants de meme devise).
  private phaseAmountInCurrency(
    byPhase: Map<number, Map<number, number>>,
    phaseId: number,
    phaseCurrencyId: number | null,
  ): number {
    const byCurrency = byPhase.get(phaseId);
    if (!byCurrency) return 0;
    return byCurrency.get(phaseCurrencyId ?? 0) ?? 0;
  }

  // Etat d'avancement cumule par phase (pour pre-remplir une nouvelle situation).
  // Renvoie, pour chaque phase active du chantier : montant de marche, %
  // deja acte (cumul precedent), et progression physique de la phase.
  async situationsAdvancement(projectId: number, orgId: number) {
    const project = await this.getProject(projectId, orgId);
    const phases = await this.phases(orgId, projectId);
    const contract = await this.phaseContractAmounts(orgId, projectId);
    const prior = await this.priorProgressByPhase(orgId, projectId);
    const priorPaid = await this.priorPaidAmountByPhase(orgId, projectId);
    const currencyRows = await this.db.select().from(currencies);
    const currencyById = new Map(currencyRows.map((c) => [c.id, c] as const));
    const now = new Date();
    return {
      project_id: projectId,
      currency_id: project.currencyId ?? null,
      currency_code: project.currencyCode ?? null,
      currency_symbol: project.currencySymbol ?? null,
      phases: phases.map((p) => {
        const contractAmount = Math.round(this.phaseAmountInCurrency(contract, p.id, p.currencyId ?? null) * 100) / 100;
        const previousProgressPct = prior.get(p.id) ?? 0;
        const alreadyPaid = this.phaseAmountInCurrency(priorPaid, p.id, p.currencyId ?? null);
        const cap = this.phasePaymentCap(p, now);
        // Montant que produirait l'avancement physique actuel de la phase,
        // avant plafonnement (pour signaler un depassement de plafond).
        const uncappedRemaining = Math.round((contractAmount * (Number(p.progress ?? 0) / 100) - alreadyPaid) * 100) / 100;
        const overCap = cap != null && uncappedRemaining > (cap - alreadyPaid);
        // Devise de la phase (migration 0230) : si absente, herite de la devise du chantier.
        const phaseCurrency = p.currencyId != null ? currencyById.get(p.currencyId) : null;
        return {
          phase_id: p.id,
          label: p.label,
          physical_progress: Number(p.progress ?? 0),
          contract_amount: contractAmount,
          previous_progress_pct: previousProgressPct,
          planned_budget: p.plannedBudget != null ? Number(p.plannedBudget) : null,
          planned_duration_days: p.plannedDurationDays ?? null,
          cap_mode: p.capMode,
          payment_cap: cap,
          over_cap: overCap,
          currency_id: p.currencyId ?? null,
          currency_code: phaseCurrency?.currencyCode ?? project.currencyCode ?? null,
        };
      }),
    };
  }

  // Cree une situation de travaux (type=situation). Calcule le montant de la
  // periode par phase a partir du delta d'avancement. Numerotation SIT-YYYY-XXXX.
  async createSituationDocument(input: CreateBatiproSituationDocumentDto, orgId: number) {
    await this.getProject(input.project_id, orgId);
    if (!Array.isArray(input.lines) || !input.lines.length) throw new BadRequestException("Au moins une phase est requise.");
    if (input.parent_document_id != null) {
      // Anti-fuite : le devis parent doit appartenir a l'org et au chantier.
      const parent = await this.getDocument(input.parent_document_id, orgId);
      if (parent.projectId !== input.project_id) throw new BadRequestException("Le devis de reference n'appartient pas a ce chantier.");
    }

    const validPhases = await this.validPhaseIds(orgId, input.project_id);
    const contract = await this.phaseContractAmounts(orgId, input.project_id, input.parent_document_id ?? null);
    const prior = await this.priorProgressByPhase(orgId, input.project_id);
    const priorPaid = await this.priorPaidAmountByPhase(orgId, input.project_id);
    const phasesById = new Map((await this.phases(orgId, input.project_id)).map((p) => [p.id, p] as const));
    const situationDate = input.issue_date ? new Date(input.issue_date) : new Date();

    const defaultCurrencyId = input.currency_id ?? null;
    let totalHt = 0, totalVat = 0;
    const totalsByCurrencyMap = new Map<number | null, { totalHt: number; totalVat: number; totalTtc: number }>();
    const lines = input.lines
      .filter((l) => validPhases.has(l.phase_id))
      .map((l, index) => {
        const phase = phasesById.get(l.phase_id);
        const phaseCurrencyId = phase?.currencyId ?? null;
        const contractAmount = l.contract_amount != null ? Number(l.contract_amount) : this.phaseAmountInCurrency(contract, l.phase_id, phaseCurrencyId);
        const current = Number(l.progress_pct);
        const previous = prior.get(l.phase_id) ?? 0;
        // Delta borne >= 0 (on ne facture jamais un avancement negatif).
        const deltaPct = Math.max(0, current - previous);
        const computedPeriodHt = Math.round(contractAmount * (deltaPct / 100) * 100) / 100;

        // Plafond de paiement par phase (SCRUM-267) : jamais depasser le
        // budget planifie de la phase (dans la devise de la phase), prorata
        // temps si cap_mode=planning.
        const alreadyPaid = this.phaseAmountInCurrency(priorPaid, l.phase_id, phaseCurrencyId);
        const cap = phase ? this.phasePaymentCap(phase, situationDate) : null;
        const remainingUnderCap = cap != null ? Math.max(0, cap - alreadyPaid) : null;
        const periodHt = remainingUnderCap != null ? Math.min(computedPeriodHt, remainingUnderCap) : computedPeriodHt;

        const vatRate = Number(l.vat_rate ?? 0);
        const lineVat = Math.round(periodHt * (vatRate / 100) * 100) / 100;
        totalHt += periodHt;
        totalVat += lineVat;
        const label = l.designation || phase?.label || `Phase ${l.phase_id}`;
        // Devise de la ligne : celle saisie sur la ligne, sinon celle de la phase, sinon celle du document.
        const effectiveCurrencyId = l.currency_id ?? phase?.currencyId ?? defaultCurrencyId ?? null;
        const entry = totalsByCurrencyMap.get(effectiveCurrencyId) ?? { totalHt: 0, totalVat: 0, totalTtc: 0 };
        entry.totalHt += periodHt;
        entry.totalVat += lineVat;
        entry.totalTtc += periodHt + lineVat;
        totalsByCurrencyMap.set(effectiveCurrencyId, entry);
        return {
          organizationId: orgId,
          documentId: 0,
          position: index,
          designation: `${label} — avancement ${current.toFixed(2)}% (période ${previous.toFixed(2)}% → ${current.toFixed(2)}%)`,
          quantity: "1",
          unitPrice: String(periodHt),
          vatRate: String(vatRate),
          lineHt: String(periodHt),
          lineTtc: String(Math.round((periodHt + lineVat) * 100) / 100),
          phaseId: l.phase_id,
          progressPct: String(current),
          currencyId: l.currency_id ?? null,
        };
      });
    if (!lines.length) throw new BadRequestException("Aucune phase valide pour ce chantier.");
    const totalTtc = Math.round((totalHt + totalVat) * 100) / 100;
    const year = input.issue_date ? new Date(input.issue_date).getFullYear() : new Date().getFullYear();
    const totalsByCurrency = Array.from(totalsByCurrencyMap.entries())
      .filter(([currencyId]) => currencyId != null)
      .map(([currencyId, t]) => ({
        currencyId: currencyId as number,
        totalHt: Math.round(t.totalHt * 100) / 100,
        totalVat: Math.round(t.totalVat * 100) / 100,
        totalTtc: Math.round(t.totalTtc * 100) / 100,
      }));

    const documentId = await this.db.transaction(async (tx) => {
      const { number } = await this.nextDocumentNumber(tx, orgId, "situation", year);
      const [result] = await tx.insert(batiproDocuments).values({
        organizationId: orgId,
        projectId: input.project_id,
        type: "situation",
        direction: "outbound",
        number,
        status: "draft",
        currencyId: input.currency_id ?? null,
        parentDocumentId: input.parent_document_id ?? null,
        totalHt: String(Math.round(totalHt * 100) / 100),
        totalVat: String(Math.round(totalVat * 100) / 100),
        totalTtc: String(totalTtc),
        notes: input.period ? `Période : ${input.period}${input.notes ? `\n${input.notes}` : ""}` : (input.notes ?? null),
        issueDate: input.issue_date ?? null,
        dueDate: input.due_date ?? null,
      }).$returningId();
      const id = Number(result.id);
      for (const line of lines) line.documentId = id;
      await tx.insert(batiproDocumentLines).values(lines);
      await this.replaceDocumentTotals(tx, id, orgId, totalsByCurrency);
      return id;
    });

    await this.publish("createSituationDocument", ["documents", "document_lines"], "created", documentId, orgId);
    return this.getDocument(documentId, orgId);
  }

  // ── Phase 2 : suivi budgetaire chantier (devis vs BC engages vs budget) ──
  // Montant devis = somme des devis outbound acceptes. BC engages = somme des
  // bons de commande outbound actifs (hors annules). Compare au budget/contrat
  // du chantier. Aucun montant en dur : totaux recalcules cote serveur/DB.
  // Total en devise chantier des documents outbound d'un type/statuts, toutes
  // devises (parts converties au taux de chaque devise). Voir multi-currency-total.util.
  private async multiCurrencyDocTotals(orgId: number, projectId: number, projectCurrencyId: number | null, type: string, statuses: string[]) {
    const docs = await this.db
      .select({ id: batiproDocuments.id, currencyId: batiproDocuments.currencyId, totalTtc: batiproDocuments.totalTtc, fxRate: batiproDocuments.fxRate })
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocuments.direction, "outbound"),
        eq(batiproDocuments.type, type),
        inArray(batiproDocuments.status, statuses),
      ));
    const totals = docs.length
      ? await this.db
        .select({ documentId: batiproDocumentTotals.documentId, currencyId: batiproDocumentTotals.currencyId, totalTtc: batiproDocumentTotals.totalTtc, fxRate: batiproDocumentTotals.fxRate })
        .from(batiproDocumentTotals)
        .where(and(
          eq(batiproDocumentTotals.organizationId, orgId),
          eq(batiproDocumentTotals.isActive, 1),
          inArray(batiproDocumentTotals.documentId, docs.map((d) => d.id)),
        ))
      : [];
    return convertDocsToProjectCurrency(docs, totals, projectCurrencyId);
  }

  private fxBreakdown(r: MultiCurrencyResult, codeById: Map<number, string | null>) {
    return Array.from(r.convertedOriginCents.entries()).map(([currencyId, origin]) => ({
      currency_id: currencyId,
      currency_code: codeById.get(currencyId) ?? null,
      origin_amount: fromCents(origin),
      converted_amount: fromCents(r.convertedProjectCents.get(currencyId) ?? 0),
    }));
  }

  private fxUnconverted(r: MultiCurrencyResult, codeById: Map<number, string | null>) {
    return Array.from(r.unconvertedCents.entries()).map(([currencyId, cents]) => ({
      currency_id: currencyId,
      currency_code: codeById.get(currencyId) ?? null,
      amount: fromCents(cents),
    }));
  }

  async projectBudgetSummary(projectId: number, orgId: number) {
    const project = await this.getProject(projectId, orgId);
    const projectCurrencyId = project.currencyId ?? null;
    // Filtre devise Phase D : ne totalise que les documents dans la devise du
    // chantier (ou sans devise renseignee). Pas de conversion inter-devises.
    const sameCurrency = projectCurrencyId != null
      ? sql`(${batiproDocuments.currencyId} = ${projectCurrencyId} OR ${batiproDocuments.currencyId} IS NULL)`
      : sql`${batiproDocuments.currencyId} IS NULL`;

    // Devis acceptes / factures emises : toutes devises, converties en devise
    // chantier au taux de chaque devise (parts sans taux = "a convertir").
    const quoteFx = await this.multiCurrencyDocTotals(orgId, projectId, projectCurrencyId, "quote", ["accepted"]);
    const invoiceFx = await this.multiCurrencyDocTotals(orgId, projectId, projectCurrencyId, "invoice", ["issued", "paid"]);

    const [poAgg] = await this.db
      .select({
        total: sql<string>`COALESCE(SUM(${batiproDocuments.totalTtc}), 0)`,
        paid: sql<string>`COALESCE(SUM(${batiproDocuments.paidAmount}), 0)`,
      })
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocuments.direction, "outbound"),
        eq(batiproDocuments.type, "purchase_order"),
        sql`${batiproDocuments.status} <> 'cancelled'`,
        sameCurrency,
      ));

    // Depenses directes de chantier (type=expense, lot 2) : engage en devise chantier.
    const [expenseAgg] = await this.db
      .select({ total: sql<string>`COALESCE(SUM(${batiproDocuments.totalTtc}), 0)` })
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocuments.direction, "outbound"),
        eq(batiproDocuments.type, "expense"),
        sql`${batiproDocuments.status} <> 'cancelled'`,
        sameCurrency,
      ));

    // Encaisse : part devise chantier uniquement (inchange). Emis : invoiceFx.
    const [invoiceAgg] = await this.db
      .select({
        cashed: sql<string>`COALESCE(SUM(${batiproDocuments.paidAmount}), 0)`,
      })
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocuments.direction, "outbound"),
        eq(batiproDocuments.type, "invoice"),
        sql`${batiproDocuments.status} IN ('issued', 'paid')`,
        sameCurrency,
      ));

    // Statut "valide" d'un avenant : le formulaire front (ChangeOrderModal) n'ecrit
    // que "Valide", mais des donnees existantes portent l'accent "Validé" -> les deux acceptes.
    const [changeOrderAgg] = await this.db
      .select({ total: sql<string>`COALESCE(SUM(${batiproChangeOrders.amount}), 0)` })
      .from(batiproChangeOrders)
      .where(and(
        eq(batiproChangeOrders.projectId, projectId),
        eq(batiproChangeOrders.organizationId, orgId),
        eq(batiproChangeOrders.isActive, 1),
        sql`${batiproChangeOrders.status} IN ('Valide', 'Validé')`,
      ));

    // Montants ignores (autre devise que celle du chantier) : regroupes par
    // devise pour affichage, pas de conversion. Reste un simple SELECT groupe,
    // pas de sur-ingenierie (le nombre de devises differentes par chantier est faible).
    //
    // Deux sources combinees :
    //  (a) documents SANS aucune ligne batipro_document_totals (crees avant la
    //      migration 0232, ou entierement mono-devise NULL) : comportement
    //      HISTORIQUE inchange, lu depuis batipro_documents.currency_id/total_ttc.
    //  (b) documents AVEC des lignes batipro_document_totals (migration 0232) :
    //      ventilation reelle par devise, y compris un document dont les LIGNES
    //      melangent plusieurs devises differentes de celle du chantier.
    // Documents en autre devise AVEC taux fige : comptes dans l'engage (contre-valeur),
    // donc exclus des montants "autre devise" (qui ne gardent que les docs SANS taux).
    const spendDocs = (await this.loadSpendDocs(orgId, [projectId])).get(projectId) ?? [];
    const fx = summarizeFx(spendDocs, projectCurrencyId);
    const convertedIds = fx.convertedPoIds;

    const docsWithTotalsRows = (await this.db
      .select({ documentId: batiproDocumentTotals.documentId })
      .from(batiproDocumentTotals)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentTotals.documentId))
      .where(and(
        eq(batiproDocumentTotals.organizationId, orgId),
        eq(batiproDocumentTotals.isActive, 1),
        eq(batiproDocuments.projectId, projectId),
      )))
      .map((r) => r.documentId);

    const otherCurrencyAggLegacy = await this.db
      .select({
        currencyCode: currencies.currencyCode,
        total: sql<string>`COALESCE(SUM(${batiproDocuments.totalTtc}), 0)`,
      })
      .from(batiproDocuments)
      .leftJoin(currencies, eq(currencies.id, batiproDocuments.currencyId))
      .where(and(
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        sql`NOT ${sameCurrency}`,
        sql`NOT (${batiproDocuments.type} = 'expense' AND ${batiproDocuments.status} = 'cancelled')`,
        sql`${batiproDocuments.type} NOT IN ('quote', 'invoice')`,
        docsWithTotalsRows.length ? notInArray(batiproDocuments.id, docsWithTotalsRows) : undefined,
        convertedIds.length ? notInArray(batiproDocuments.id, convertedIds) : undefined,
      ))
      .groupBy(currencies.currencyCode);

    const sameCurrencyTotals = projectCurrencyId != null
      ? eq(batiproDocumentTotals.currencyId, projectCurrencyId)
      : sql`1 = 0`;
    const otherCurrencyAggFromTotals = await this.db
      .select({
        currencyCode: currencies.currencyCode,
        total: sql<string>`COALESCE(SUM(${batiproDocumentTotals.totalTtc}), 0)`,
      })
      .from(batiproDocumentTotals)
      .innerJoin(batiproDocuments, eq(batiproDocuments.id, batiproDocumentTotals.documentId))
      .leftJoin(currencies, eq(currencies.id, batiproDocumentTotals.currencyId))
      .where(and(
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocumentTotals.organizationId, orgId),
        eq(batiproDocumentTotals.isActive, 1),
        sql`NOT (${sameCurrencyTotals})`,
        sql`NOT (${batiproDocuments.type} = 'expense' AND ${batiproDocuments.status} = 'cancelled')`,
        // Devis/factures : ventiles a part (quote_unconverted / invoice_unconverted).
        sql`${batiproDocuments.type} NOT IN ('quote', 'invoice')`,
        convertedIds.length ? notInArray(batiproDocuments.id, convertedIds) : undefined,
      ))
      .groupBy(currencies.currencyCode);

    // Fusion JS des deux sources (par code devise) : pas de sur-ingenierie SQL,
    // le nombre de devises differentes par chantier reste faible.
    const otherCurrencyMerged = new Map<string | null, number>();
    for (const row of [...otherCurrencyAggLegacy, ...otherCurrencyAggFromTotals]) {
      const key = row.currencyCode ?? null;
      otherCurrencyMerged.set(key, (otherCurrencyMerged.get(key) ?? 0) + Number(row.total ?? 0));
    }
    const otherCurrencyAgg = Array.from(otherCurrencyMerged.entries()).map(([currencyCode, total]) => ({ currencyCode, total }));

    const quoteAccepted = fromCents(quoteFx.totalCents);
    // Engage = BC en devise chantier + contre-valeur figee des BC en autre devise AVEC taux (centimes).
    const purchaseOrdersEngaged = fromCents(toCents(poAgg?.total) + fx.engagedConvertedCents);
    // Depenses directes engagees (devise chantier + contre-valeur figee des depenses en autre devise AVEC taux).
    const directExpensesEngaged = fromCents(toCents(expenseAgg?.total) + fx.expenseEngagedConvertedCents);
    // Engage total du chantier = BC + depenses directes (purchase_orders_engaged reste BC seuls).
    const costCommitted = fromCents(toCents(purchaseOrdersEngaged) + toCents(directExpensesEngaged));
    // Decaisse reel + fonds recus : definition UNIQUE (funds.util), partagee avec
    // la liste des chantiers et la synthese des fonds.
    const codeById = await this.currencyCodeMap();
    const fundsSummary = buildFundsSummary(await this.loadFundRows(orgId, projectId), spendDocs, projectCurrencyId, codeById);
    const fundsProjectCurrency = fundsSummary.find((r) => r.currency_id === projectCurrencyId);
    const costActual = this.projectCostActual(spendDocs, projectCurrencyId);
    // Depense par nature : ventilation du decaisse (total == cost_actual).
    const natureDocIds = spendDocs.map((d) => d.id);
    const natureLines = natureDocIds.length
      ? await this.db
          .select({
            documentId: batiproDocumentLines.documentId,
            lineTtc: batiproDocumentLines.lineTtc,
            lineType: batiproDocumentLines.lineType,
            serviceCategory: batiproDocumentLines.serviceCategory,
          })
          .from(batiproDocumentLines)
          .where(and(
            eq(batiproDocumentLines.organizationId, orgId),
            eq(batiproDocumentLines.isActive, 1),
            inArray(batiproDocumentLines.documentId, natureDocIds),
          ))
      : [];
    const spentByNatureRows = spentByNature(spendDocs, natureLines, projectCurrencyId);
    // Honoraires par sous-traitant du chantier (fixe / % d'une base / aucun).
    const feeSubs = await this.db
      .select({
        id: batiproSubcontractors.id,
        name: batiproSubcontractors.name,
        trade: batiproSubcontractors.trade,
        currencyId: batiproSubcontractors.currencyId,
        contractAmount: batiproSubcontractors.contractAmount,
        feeMode: batiproSubcontractors.feeMode,
        feePercent: batiproSubcontractors.feePercent,
        feeBases: batiproSubcontractors.feeBases,
      })
      .from(batiproSubcontractors)
      .where(and(eq(batiproSubcontractors.projectId, projectId), eq(batiproSubcontractors.organizationId, orgId), eq(batiproSubcontractors.isActive, 1)))
      .orderBy(asc(batiproSubcontractors.name));
    const feePaidDocs = feeSubs.length
      ? await this.db
          .select({ subcontractorId: batiproDocuments.subcontractorId, currencyId: batiproDocuments.currencyId, paidAmount: batiproDocuments.paidAmount })
          .from(batiproDocuments)
          .where(and(
            eq(batiproDocuments.projectId, projectId),
            eq(batiproDocuments.organizationId, orgId),
            eq(batiproDocuments.isActive, 1),
            eq(batiproDocuments.direction, "outbound"),
            inArray(batiproDocuments.type, ["purchase_order", "expense"]),
            ne(batiproDocuments.status, "cancelled"),
          ))
      : [];
    const natureAmt = (n: string) => spentByNatureRows.find((r) => r.nature === n)?.amount ?? 0;
    const feesRows = computeSubcontractorFees(feeSubs, feePaidDocs, {
      materials: natureAmt("materials"),
      labor: natureAmt("labor"),
      handling: natureAmt("handling"),
      other: natureAmt("other"),
      accepted_quote: fromCents(quoteFx.totalCents),
    }, projectCurrencyId);
    const billedIssued = fromCents(invoiceFx.totalCents);
    const billedCashed = Number(invoiceAgg?.cashed ?? 0);
    const changeOrdersValidated = Number(changeOrderAgg?.total ?? 0);
    const budget = Number(project.budget ?? 0);
    const contractAmount = Number(project.contractAmount ?? 0);
    // "spent" reflete le decaisse reel (paye sur BC actifs), pas la colonne figee
    // batipro_projects.spent (saisie manuelle historique, jamais recalculee).
    const spent = costActual;
    const referenceBudget = contractAmount || budget;
    const otherCurrencyAmounts = otherCurrencyAgg
      .map((row) => ({ currency_code: row.currencyCode ?? null, amount: Number(row.total ?? 0) }))
      .filter((row) => row.amount > 0);

    // Detail EVM par phase (risque automatique) pour le tooltip front sur le
    // badge de risque : phase la plus a risque + taux de couverture des BC.
    const { phasesEvm, coveragePct } = await this.projectEvmRisk(orgId, projectId);
    const currencyRowsForEvm = await this.db.select().from(currencies);
    const currencyByIdForEvm = new Map(currencyRowsForEvm.map((c) => [c.id, c] as const));
    const phasesEvmOut = phasesEvm.map((p) => ({
      ...p,
      currency_code: (p.currency_id != null ? currencyByIdForEvm.get(p.currency_id)?.currencyCode : null) ?? project.currencyCode ?? null,
    }));

    return {
      project_id: projectId,
      currency_id: project.currencyId ?? null,
      currency_code: project.currencyCode ?? null,
      currency_symbol: project.currencySymbol ?? null,
      budget,
      contract_amount: contractAmount,
      spent,
      quote_accepted: quoteAccepted,
      purchase_orders_engaged: purchaseOrdersEngaged,
      direct_expenses_engaged: directExpensesEngaged,
      cost_committed: costCommitted,
      cost_actual: costActual,
      spent_by_nature: spentByNatureRows,
      fees: feesRows,
      billed_issued: billedIssued,
      billed_cashed: billedCashed,
      contract_with_change_orders: Math.round((contractAmount + changeOrdersValidated) * 100) / 100,
      // Multi-devise a taux fige : par devise, montant d'origine et contre-valeur
      // (engage = BC avec taux ; paye = reglements, a leur taux de reglement).
      converted_amounts: fx.rows.map((r) => ({ ...r, currency_code: codeById.get(r.currency_id) ?? null })),
      // Ecart de change analytique (devise chantier, signe : > 0 gain, < 0 perte) =
      // contre-valeur, au taux du BC, de ce qui a ete regle - contre-valeur
      // reellement payee. Informatif, sans ecriture comptable.
      fx_gain_loss: fromCents(fx.gainLossCents),
      fx_gain_loss_by_currency: fx.gainLossByCurrency.map((g) => ({ ...g, currency_code: codeById.get(g.currency_id) ?? null })),
      // BC en autre devise sans taux : exclus de l'engage ("taux a fixer").
      po_without_fx_rate_count: fx.poWithoutRateCount,
      // Devis/factures multi-devises : parts converties (taux par devise) et
      // parts encore sans taux, en montant d'origine.
      quote_converted_amounts: this.fxBreakdown(quoteFx, codeById),
      quote_unconverted_amounts: this.fxUnconverted(quoteFx, codeById),
      invoice_converted_amounts: this.fxBreakdown(invoiceFx, codeById),
      invoice_unconverted_amounts: this.fxUnconverted(invoiceFx, codeById),
      has_other_currency: otherCurrencyAmounts.length > 0,
      // Montants non comptes ci-dessus car dans une autre devise que le chantier
      // (pas de taux de change invente, affichage separe uniquement).
      other_currency_amounts: otherCurrencyAmounts,
      other_currency_amount: otherCurrencyAmounts[0]?.amount ?? 0,
      other_currency_code: otherCurrencyAmounts[0]?.currency_code ?? null,
      remaining_vs_budget: Math.round((referenceBudget - costCommitted) * 100) / 100,
      engagement_rate: referenceBudget > 0 ? Math.round((costCommitted / referenceBudget) * 10000) / 100 : null,
      // Detail risque EVM par phase (badge risque du chantier + tooltip front).
      phases_evm: phasesEvmOut,
      coverage_pct: coveragePct,
      // Fonds du chantier, DANS LA DEVISE DU CHANTIER (currency_id ci-dessus) :
      // funds_received = apports actifs recus ; funds_available = recu - decaisse
      // (cost_actual), negatif si decaisse > recu. Autres devises : GET
      // /batipro/projects/:id/funds (summary_by_currency).
      funds_received: fundsProjectCurrency?.received ?? 0,
      funds_available: fundsProjectCurrency?.available ?? 0,
      funds_shortfall: fundsProjectCurrency?.shortfall ?? 0,
      // Compte reserve du chantier : solde par devise (ledger) + avance par la Caisse generale.
      funds_account: await this.projectAccountSummary(projectId, orgId, project.fundAccountId),
    };
  }

  // Genere/renouvelle le token client d'un document et renvoie le token (le lien
  // partageable est construit cote front). Reutilise le pattern token opaque.
  async shareDocument(id: number, orgId: number, expiryDays = 30) {
    const doc = await this.getDocument(id, orgId);
    this.assertNotExpense(doc, "partager");
    const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "").slice(0, 8);
    await this.db.update(batiproDocuments).set({
      clientToken: token,
      clientTokenExpiry: sql`DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ${expiryDays} DAY)` as any,
      status: doc.status === "draft" ? "sent" : doc.status,
    }).where(eq(batiproDocuments.id, id));
    await this.publish("shareDocument", ["documents"], "updated", id, orgId);
    return { id, token };
  }

  // ── Phase 4 : factures (type=invoice) + comptabilisation ledger ──────────

  // Genere une facture depuis une situation VALIDEE : reprend les lignes/montants
  // de la situation, chaine parent_document_id, numerotation FAC-YYYY-XXXX, draft.
  async createInvoiceFromSituation(situationDocumentId: number, orgId: number) {
    const situation = await this.getDocument(situationDocumentId, orgId);
    if (situation.type !== "situation") throw new BadRequestException("Le document source n'est pas une situation.");
    if (situation.direction !== "outbound") throw new BadRequestException("Seule une situation sortante peut etre facturee.");
    if (situation.status !== "validated") {
      throw new BadRequestException("La situation doit etre validee avant d'etre facturee.");
    }
    if (!situation.lines.length) throw new BadRequestException("La situation ne contient aucune ligne a facturer.");

    const year = new Date().getFullYear();
    const documentId = await this.db.transaction(async (tx) => {
      const { number } = await this.nextDocumentNumber(tx, orgId, "invoice", year);
      const [result] = await tx.insert(batiproDocuments).values({
        organizationId: orgId,
        projectId: situation.projectId,
        type: "invoice",
        direction: "outbound",
        number,
        status: "draft",
        currencyId: situation.currencyId ?? null,
        parentDocumentId: situation.id,
        totalHt: String(situation.totalHt),
        totalVat: String(situation.totalVat),
        totalTtc: String(situation.totalTtc),
        notes: situation.notes ?? null,
        issueDate: sql`CURRENT_DATE` as any,
      }).$returningId();
      const id = Number(result.id);
      // Recopie les lignes de la situation (sans progressPct : c'est une facture).
      const lines = situation.lines.map((l, index) => ({
        organizationId: orgId,
        documentId: id,
        position: index,
        designation: l.designation,
        quantity: String(l.quantity),
        unitPrice: String(l.unitPrice),
        vatRate: String(l.vatRate),
        lineHt: String(l.lineHt),
        lineTtc: String(l.lineTtc),
        phaseId: l.phaseId ?? null,
      }));
      if (lines.length) await tx.insert(batiproDocumentLines).values(lines);
      // La situation passe a "invoiced" (fin de son cycle).
      await tx.update(batiproDocuments).set({ status: "invoiced" }).where(eq(batiproDocuments.id, situation.id));
      return id;
    });

    await this.publish("createInvoiceFromSituation", ["documents", "document_lines"], "created", documentId, orgId);
    return this.getDocument(documentId, orgId);
  }

  // Genere une facture FOURNISSEUR (type=invoice, direction=inbound) depuis un
  // bon de commande, chainee par parent_document_id. Un BC peut recevoir
  // PLUSIEURS factures fournisseur (livraisons/facturation partielles) : le
  // montant facturable restant = total_ttc du BC - somme(total_ttc des factures
  // inbound actives deja rattachees). Deux modes :
  //  - `lines` fourni : recopie des lignes choisies (permet une facturation
  //    ligne par ligne, ex. une partie des materiaux commandes).
  //  - sinon `amount_ht`/`amount_ttc` : une ligne unique "Facture partielle/totale
  //    BC <numero>" du montant demande (facturation echelonnee sans repartition
  //    par ligne, cas le plus courant fournisseur).
  // IMPORTANT (choix de design) : cette facture ne repasse PAS par
  // postPurchaseToLedger — la DEPENSE (charge + TVA deductible + dette
  // fournisseur) est deja comptabilisee UNE SEULE FOIS au niveau du BC
  // (postPurchaseToLedger). La facture fournisseur ne sert qu'au SUIVI
  // (rapprochement livraison/facturation, cumul facture) et au REGLEMENT
  // (recordPayment sur la facture elle-meme, cf. plus bas). Si le BC n'a pas
  // encore ete comptabilise, aucune ecriture n'est posee par cette methode.
  async createInvoiceFromPurchaseOrder(
    purchaseOrderId: number,
    orgId: number,
    input: { amount_ht?: number; amount_ttc?: number; lines?: Array<{ designation: string; quantity?: number; unit_price?: number; vat_rate?: number; phase_id?: number; material_id?: number; currency_id?: number }> } = {},
  ) {
    const po = await this.getDocument(purchaseOrderId, orgId);
    if (po.type !== "purchase_order") throw new BadRequestException("Le document source n'est pas un bon de commande.");
    if (po.direction !== "outbound") throw new BadRequestException("Bon de commande invalide : direction inattendue.");
    if (po.status === "draft") throw new BadRequestException("Emettez le bon de commande avant de le facturer.");
    if (po.status === "cancelled") throw new BadRequestException("Bon de commande annule : facturation impossible.");

    // Cumul deja facture par les factures fournisseur (inbound) rattachees.
    const existingInvoices = await this.db
      .select({ totalTtc: batiproDocuments.totalTtc })
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.parentDocumentId, purchaseOrderId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.type, "invoice"),
        eq(batiproDocuments.direction, "inbound"),
        eq(batiproDocuments.isActive, 1),
        sql`${batiproDocuments.status} <> 'cancelled'`,
      ));
    const alreadyInvoiced = existingInvoices.reduce((sum, r) => sum + Number(r.totalTtc ?? 0), 0);
    const poTotalTtc = Number(po.totalTtc ?? 0);
    const remainingTtc = Math.round((poTotalTtc - alreadyInvoiced) * 100) / 100;
    if (remainingTtc <= 0.001) {
      throw new BadRequestException("Ce bon de commande est deja entierement facture.");
    }

    const year = new Date().getFullYear();
    let lines: Array<Record<string, unknown>>;
    let totalHt: number;
    let totalVat: number;
    let totalTtc: number;

    if (Array.isArray(input.lines) && input.lines.length) {
      const phaseIds = await this.validPhaseIds(orgId, po.projectId);
      const computed = this.computeDocumentTotals(input.lines, orgId, phaseIds, po.currencyId ?? null);
      lines = computed.lines;
      totalHt = computed.totalHt;
      totalVat = computed.totalVat;
      totalTtc = computed.totalTtc;
    } else {
      // Facturation par montant global (pas de repartition par ligne). Si aucun
      // montant fourni, facture le solde restant (facturation totale en une fois).
      const requestedTtc = input.amount_ttc != null ? Number(input.amount_ttc) : (input.amount_ht != null ? null : remainingTtc);
      const poVatRate = poTotalTtc > 0 ? (Number(po.totalVat ?? 0) / (Number(po.totalHt ?? 0) || 1)) * 100 : 0;
      let lineHt: number;
      let lineVat: number;
      if (input.amount_ht != null) {
        lineHt = Math.round(Number(input.amount_ht) * 100) / 100;
        lineVat = Math.round(lineHt * (poVatRate / 100) * 100) / 100;
      } else {
        const ttc = requestedTtc ?? remainingTtc;
        lineHt = Math.round((ttc / (1 + poVatRate / 100)) * 100) / 100;
        lineVat = Math.round((ttc - lineHt) * 100) / 100;
      }
      totalHt = lineHt;
      totalVat = lineVat;
      totalTtc = Math.round((lineHt + lineVat) * 100) / 100;
      if (totalTtc > remainingTtc + 0.01) {
        throw new BadRequestException(`Le montant facture (${totalTtc}) depasse le solde restant a facturer (${remainingTtc}).`);
      }
      lines = [{
        organizationId: orgId,
        documentId: 0,
        position: 0,
        designation: `Facture fournisseur BC ${po.number ?? purchaseOrderId}`,
        quantity: "1",
        unitPrice: String(lineHt),
        vatRate: String(Math.round(poVatRate * 100) / 100),
        lineHt: String(lineHt),
        lineTtc: String(totalTtc),
        phaseId: null,
        materialId: null,
        currencyId: null,
      }];
    }

    if (totalTtc <= 0) throw new BadRequestException("Le montant de la facture doit etre strictement positif.");
    if (Math.round((alreadyInvoiced + totalTtc) * 100) / 100 > poTotalTtc + 0.01) {
      throw new BadRequestException(`Le total facture depasserait le montant du bon de commande (${poTotalTtc}).`);
    }

    const documentId = await this.db.transaction(async (tx) => {
      const { number } = await this.nextDocumentNumber(tx, orgId, "invoice", year);
      const [result] = await tx.insert(batiproDocuments).values({
        organizationId: orgId,
        projectId: po.projectId,
        type: "invoice",
        direction: "inbound",
        number,
        status: "issued",
        currencyId: po.currencyId ?? null,
        supplierId: po.supplierId ?? null,
        parentDocumentId: po.id,
        totalHt: String(totalHt),
        totalVat: String(totalVat),
        totalTtc: String(totalTtc),
        notes: po.notes ?? null,
        issueDate: sql`CURRENT_DATE` as any,
      }).$returningId();
      const id = Number(result.id);
      for (const line of lines) line.documentId = id;
      if (lines.length) await tx.insert(batiproDocumentLines).values(lines as any);
      return id;
    });

    await this.publish("createInvoiceFromPurchaseOrder", ["documents", "document_lines"], "created", documentId, orgId);
    return this.getDocument(documentId, orgId);
  }

  // Liste les factures fournisseur (type=invoice, direction=inbound) rattachees
  // a un bon de commande + le cumul facture/paye vs le total du BC, pour
  // affichage du solde restant a facturer/payer sur la fiche BC. Retro-
  // compatible : un BC sans facture rattachee renvoie une liste vide et son
  // propre paidAmount reste la seule source de suivi (paiement direct historique).
  async listPurchaseOrderInvoices(purchaseOrderId: number, orgId: number) {
    const po = await this.getDocument(purchaseOrderId, orgId);
    if (po.type !== "purchase_order") throw new BadRequestException("Le document n'est pas un bon de commande.");

    const invoices = await this.db
      .select({
        ...getTableColumns(batiproDocuments),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproDocuments)
      .leftJoin(currencies, eq(currencies.id, batiproDocuments.currencyId))
      .where(and(
        eq(batiproDocuments.parentDocumentId, purchaseOrderId),
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.type, "invoice"),
        eq(batiproDocuments.direction, "inbound"),
        eq(batiproDocuments.isActive, 1),
      ))
      .orderBy(desc(batiproDocuments.id));

    const activeInvoices = invoices.filter((i) => i.status !== "cancelled");
    const invoicedTtc = Math.round(activeInvoices.reduce((sum, i) => sum + Number(i.totalTtc ?? 0), 0) * 100) / 100;
    const paidTtc = Math.round(activeInvoices.reduce((sum, i) => sum + Number(i.paidAmount ?? 0), 0) * 100) / 100;
    const poTotalTtc = Number(po.totalTtc ?? 0);

    return {
      purchase_order_id: purchaseOrderId,
      po_total_ttc: poTotalTtc,
      invoiced_ttc: invoicedTtc,
      remaining_to_invoice_ttc: Math.round((poTotalTtc - invoicedTtc) * 100) / 100,
      paid_ttc: paidTtc,
      invoices,
    };
  }

  // ── Taux de change fige par document (migration 0329) ──────────────────
  // Sens : fxRate = nb d'unites de la devise du DOCUMENT pour 1 unite de la
  // devise du CHANTIER. Contre-valeur = montant document / fxRate (centimes,
  // half-up, cf. fx.util). Un document sans devise suit celle du chantier.

  private async projectCurrencyId(projectId: number, orgId: number): Promise<number | null> {
    const [row] = await this.db
      .select({ currencyId: batiproProjects.currencyId })
      .from(batiproProjects)
      .where(and(eq(batiproProjects.id, projectId), eq(batiproProjects.organizationId, orgId)))
      .limit(1);
    return row?.currencyId ?? null;
  }

  // true si le document est dans une AUTRE devise que le chantier (les deux connues).
  private isForeignCurrency(docCurrencyId: number | null, projectCurrencyId: number | null) {
    return docCurrencyId != null && projectCurrencyId != null && docCurrencyId !== projectCurrencyId;
  }

  // Champs fx a ecrire pour un taux fourni. Retourne {} si pas de taux fourni ou
  // si le document est dans la devise du chantier (taux sans objet). 400 si taux invalide.
  private buildFxPatch(
    docCurrencyId: number | null,
    projectCurrencyId: number | null,
    totalTtc: number | string,
    fx: { fx_rate?: number; fx_rate_date?: string; fx_rate_source?: string },
  ): Partial<typeof batiproDocuments.$inferInsert> {
    if (fx.fx_rate == null) return {};
    if (!this.isForeignCurrency(docCurrencyId, projectCurrencyId)) return {};
    const rate = parseFxRate(fx.fx_rate);
    if (rate == null) throw new BadRequestException("Taux de change invalide : nombre strictement positif, 6 decimales maximum.");
    return {
      fxRate: fxRateToString(rate),
      fxRateDate: fx.fx_rate_date ?? new Date().toISOString().slice(0, 10),
      fxRateSource: fx.fx_rate_source ?? "manual",
      totalTtcProjectCcy: fromCents(convertToProjectCents(toCents(totalTtc), rate)).toFixed(2),
    };
  }

  // updateDocument : recalcule la contre-valeur quand le total change, purge le
  // taux si la devise du document change ou rejoint celle du chantier.
  private async applyFxToUpdatePatch(
    patch: Partial<typeof batiproDocuments.$inferInsert>,
    doc: { projectId: number; currencyId: number | null; totalTtc: string | null; fxRate: string | null },
    input: UpdateBatiproDocumentDto,
    newTotalTtc: number | undefined,
    orgId: number,
  ) {
    const wantsFx = input.fx_rate != null;
    const currencyChanged = input.currency_id !== undefined && (input.currency_id ?? null) !== (doc.currencyId ?? null);
    if (!wantsFx && !currencyChanged && (doc.fxRate == null || newTotalTtc === undefined)) return;
    const projectCcy = await this.projectCurrencyId(doc.projectId, orgId);
    const newCurrency = input.currency_id !== undefined ? (input.currency_id ?? null) : (doc.currencyId ?? null);
    const total = newTotalTtc ?? Number(doc.totalTtc ?? 0);
    const foreign = this.isForeignCurrency(newCurrency, projectCcy);
    if (wantsFx && foreign) {
      Object.assign(patch, this.buildFxPatch(newCurrency, projectCcy, total, input));
    } else if (doc.fxRate != null && (!foreign || currencyChanged)) {
      Object.assign(patch, { fxRate: null, fxRateDate: null, fxRateSource: null, totalTtcProjectCcy: null });
    } else if (doc.fxRate != null && newTotalTtc !== undefined) {
      const rate = decimalRateToScaled(doc.fxRate);
      if (rate != null) patch.totalTtcProjectCcy = fromCents(convertToProjectCents(toCents(total), rate)).toFixed(2);
    }
  }

  // PATCH /batipro/documents/:id/fx-rate : fixe/corrige le taux d'un document en
  // autre devise que son chantier. paid_fx_rate = reprise d'un document deja
  // regle (renseigne paidAmountProjectCcy depuis paidAmount), refusee si une
  // contre-valeur de reglement existe deja.
  async setDocumentFxRate(id: number, input: UpdateBatiproDocumentFxRateDto, orgId: number) {
    const doc = await this.getDocument(id, orgId);
    const projectCcy = await this.projectCurrencyId(doc.projectId, orgId);
    if (!this.isForeignCurrency(doc.currencyId ?? null, projectCcy)) {
      throw new BadRequestException("Ce document est dans la devise du chantier : aucun taux de change n'est necessaire.");
    }
    if ((doc.totalsByCurrency?.length ?? 0) > 1) {
      throw new BadRequestException("Ce document contient plusieurs devises : un taux unique n'est pas applicable.");
    }
    const rate = parseFxRate(input.fx_rate);
    if (rate == null) throw new BadRequestException("Taux de change invalide : nombre strictement positif, 6 decimales maximum.");

    const patch: Partial<typeof batiproDocuments.$inferInsert> = {
      fxRate: fxRateToString(rate),
      fxRateDate: input.fx_rate_date ?? new Date().toISOString().slice(0, 10),
      fxRateSource: input.fx_rate_source ?? "manual",
      totalTtcProjectCcy: fromCents(convertToProjectCents(toCents(doc.totalTtc), rate)).toFixed(2),
    };
    if (input.paid_fx_rate != null) {
      const paidRate = parseFxRate(input.paid_fx_rate);
      if (paidRate == null) throw new BadRequestException("Taux de reglement invalide : nombre strictement positif, 6 decimales maximum.");
      if (!(toCents(doc.paidAmount) > 0)) throw new BadRequestException("Aucun reglement enregistre sur ce document : taux de reglement sans objet.");
      if (toCents(doc.paidAmountProjectCcy) > 0) {
        throw new BadRequestException("La contre-valeur des reglements est deja renseignee pour ce document.");
      }
      patch.paidAmountProjectCcy = fromCents(convertToProjectCents(toCents(doc.paidAmount), paidRate)).toFixed(2);
    }
    await this.db.update(batiproDocuments).set(patch)
      .where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));
    await this.publish("setDocumentFxRate", ["documents", "projects"], "updated", id, orgId);
    const updated = await this.getDocument(id, orgId);
    return {
      ...updated,
      paid_fx_rate_missing: toCents(updated.paidAmount) > 0 && toCents(updated.paidAmountProjectCcy) === 0,
    };
  }

  // PATCH /batipro/documents/:id/currency-rates : taux PAR DEVISE d'un devis ou
  // d'une facture (y compris multi-devises). Modifiable a tout moment : la
  // contre-valeur est recalculee a la lecture (aucun montant converti stocke).
  // fx_rate null = retire le taux (la part redevient "a convertir"). Indicateur
  // de suivi budgetaire uniquement : aucune ecriture comptable modifiee.
  async setDocumentCurrencyRates(id: number, input: UpdateBatiproDocumentCurrencyRatesDto, orgId: number) {
    const doc = await this.getDocument(id, orgId);
    if (doc.type !== "quote" && doc.type !== "invoice") {
      throw new BadRequestException("Taux par devise : reserve aux devis et factures (BC/depenses : PATCH /documents/:id/fx-rate).");
    }
    const projectCcy = await this.projectCurrencyId(doc.projectId, orgId);
    const docCurrencies = new Set((doc.totalsByCurrency ?? []).map((t) => t.currencyId));
    const seen = new Set<number>();
    const updates: Array<{ currencyId: number; patch: Partial<typeof batiproDocumentTotals.$inferInsert> }> = [];
    for (const r of input.rates) {
      if (seen.has(r.currency_id)) throw new BadRequestException("Une devise est saisie deux fois.");
      seen.add(r.currency_id);
      if (!docCurrencies.has(r.currency_id)) throw new BadRequestException("Cette devise n'apparait pas dans le document.");
      if (r.currency_id === projectCcy) throw new BadRequestException("La devise du chantier n'a pas besoin de taux.");
      if (r.fx_rate == null) {
        updates.push({ currencyId: r.currency_id, patch: { fxRate: null, fxRateDate: null, fxRateSource: null } });
        continue;
      }
      const rate = parseFxRate(r.fx_rate);
      if (rate == null) throw new BadRequestException("Taux de change invalide : nombre strictement positif, 6 decimales maximum.");
      updates.push({
        currencyId: r.currency_id,
        patch: {
          fxRate: fxRateToString(rate),
          fxRateDate: r.fx_rate_date ?? new Date().toISOString().slice(0, 10),
          fxRateSource: r.fx_rate_source ?? "manual",
        },
      });
    }
    await this.db.transaction(async (tx) => {
      for (const u of updates) {
        await tx.update(batiproDocumentTotals).set(u.patch).where(and(
          eq(batiproDocumentTotals.documentId, id),
          eq(batiproDocumentTotals.organizationId, orgId),
          eq(batiproDocumentTotals.currencyId, u.currencyId),
          eq(batiproDocumentTotals.isActive, 1),
        ));
      }
    });
    await this.publish("setDocumentCurrencyRates", ["documents", "projects"], "updated", id, orgId);
    return this.getDocument(id, orgId);
  }

  // GET /batipro/fx-rate-suggestion : taux propose pour (from = devise chantier,
  // to = devise document), sens "1 from = rate to". Source 1 : dernier echange
  // de devise comptabilise de l'org (direct, ou inverse calcule sur la valeur
  // exacte stockee). Source 2 : dernier taux fige d'un document BatiPro de l'org.
  // Aucun taux en dur : rate = null si rien.
  async fxRateSuggestion(from: number, to: number, orgId: number) {
    if (from === to) throw new BadRequestException("Les devises source et cible doivent etre differentes.");
    const [ex] = await this.db
      .select({ from: currencyExchanges.fromCurrencyId, rate: currencyExchanges.rate, date: currencyExchanges.date })
      .from(currencyExchanges)
      .where(and(
        eq(currencyExchanges.organizationId, orgId),
        eq(currencyExchanges.status, "posted"),
        or(
          and(eq(currencyExchanges.fromCurrencyId, from), eq(currencyExchanges.toCurrencyId, to)),
          and(eq(currencyExchanges.fromCurrencyId, to), eq(currencyExchanges.toCurrencyId, from)),
        ),
      ))
      .orderBy(desc(currencyExchanges.date), desc(currencyExchanges.id))
      .limit(1);
    if (ex) {
      const inverted = ex.from !== from;
      const scaled = inverted ? invertDecimalRate(ex.rate) : decimalRateToScaled(ex.rate);
      if (scaled != null) {
        return {
          from_currency_id: from,
          to_currency_id: to,
          rate: fxRateToNumber(scaled),
          source: "last_exchange" as const,
          inverted,
          date: ex.date ? new Date(ex.date).toISOString().slice(0, 10) : null,
        };
      }
    }
    const [docRow] = await this.db
      .select({ rate: batiproDocuments.fxRate, date: batiproDocuments.fxRateDate })
      .from(batiproDocuments)
      .innerJoin(batiproProjects, eq(batiproProjects.id, batiproDocuments.projectId))
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.isActive, 1),
        eq(batiproDocuments.currencyId, to),
        eq(batiproProjects.currencyId, from),
        sql`${batiproDocuments.fxRate} IS NOT NULL`,
      ))
      .orderBy(desc(batiproDocuments.id))
      .limit(1);
    const docScaled = decimalRateToScaled(docRow?.rate);
    if (docRow && docScaled != null) {
      return {
        from_currency_id: from,
        to_currency_id: to,
        rate: fxRateToNumber(docScaled),
        source: "last_document" as const,
        inverted: false,
        date: docRow.date ?? null,
      };
    }
    return { from_currency_id: from, to_currency_id: to, rate: null, source: null, inverted: false, date: null };
  }

  // Comptabilise une facture via le ledger (postByRules, ROLES metier — JAMAIS de
  // compte en dur). Idempotent par idempotencyKey (re-appel ne double pas
  // l'ecriture). Respecte gate d'approbation + periodes cloturees (gere par le
  // ledger). Stocke ledger_entry_id + incremente batipro_projects.billed_amount.
  async postInvoiceToLedger(invoiceDocumentId: number, orgId: number, userId?: number) {
    const invoice = await this.getDocument(invoiceDocumentId, orgId);
    if (invoice.type !== "invoice") throw new BadRequestException("Seule une facture peut etre comptabilisee.");
    if (invoice.direction !== "outbound") throw new BadRequestException("Seule une facture sortante peut etre comptabilisee.");
    if (invoice.status === "cancelled") throw new BadRequestException("Facture annulee : comptabilisation impossible.");
    this.assertSingleCurrencyForLedger(invoice);

    const totalHt = Number(invoice.totalHt ?? 0);
    const totalVat = Number(invoice.totalVat ?? 0);
    const totalTtc = Number(invoice.totalTtc ?? 0);
    if (!(totalTtc > 0)) throw new BadRequestException("Montant de facture nul : rien a comptabiliser.");

    // Roles metier (resolus en comptes via transaction_type_rules, type=batipro_invoice) :
    //  - receivable  = creance client        (DEBIT, TTC)
    //  - revenue     = produit / vente        (CREDIT, HT)
    //  - vat_output  = TVA collectee          (CREDIT, TVA)
    // Dimension analytique : projet du registre partage lie au chantier BatiPro.
    const analyticProjectId = await this.resolveAnalyticProjectId(invoice.projectId, orgId);
    const result = await this.ledger.postByRules(
      {
        type: "batipro_invoice",
        reference: invoice.number ?? `FAC-${invoiceDocumentId}`,
        particulars: `Facture BatiPro ${invoice.number ?? invoiceDocumentId}`,
        sourceModule: "batipro",
        relatedId: String(invoiceDocumentId),
        idempotencyKey: `batipro:invoice:${invoiceDocumentId}`,
        currencyId: invoice.currencyId ?? undefined,
        amountsByRole: {
          receivable: totalTtc,
          revenue: totalHt,
          vat_output: totalVat,
        },
        dimensions: { projectId: analyticProjectId },
      },
      orgId,
      userId,
    );

    // Ecriture differee (gate d'approbation) : on ne fige rien tant qu'elle n'est
    // pas comptabilisee. La facture reste emise, l'ecriture sera rejouee a l'approbation.
    const deferred = (result as { deferred?: boolean }).deferred === true;
    const ledgerEntryId = result.id > 0 ? result.id : null;

    await this.db.transaction(async (tx) => {
      const patch: Partial<typeof batiproDocuments.$inferInsert> = {
        status: invoice.status === "draft" ? "issued" : invoice.status,
      };
      if (ledgerEntryId) patch.ledgerEntryId = ledgerEntryId;
      await tx.update(batiproDocuments).set(patch).where(eq(batiproDocuments.id, invoiceDocumentId));

      // Suivi budgetaire : incremente billed_amount du chantier UNE SEULE FOIS
      // (seulement lors de la 1re comptabilisation, ledgerEntryId absent avant).
      if (ledgerEntryId && invoice.ledgerEntryId == null) {
        await tx.update(batiproProjects)
          .set({ billedAmount: sql`${batiproProjects.billedAmount} + ${totalTtc}` })
          .where(and(eq(batiproProjects.id, invoice.projectId), eq(batiproProjects.organizationId, orgId)));
      }
    });

    await this.publish("postInvoiceToLedger", ["documents", "projects"], "updated", invoiceDocumentId, orgId);
    return { id: invoiceDocumentId, ledger_entry_id: ledgerEntryId, deferred };
  }

  // Comptabilise un bon de commande fournisseur OU une depense chantier (type=expense,
  // lot 3) via le ledger (postByRules, ROLES metier — JAMAIS de compte en dur).
  // Idempotent par idempotencyKey (batipro:purchase:<id> / batipro:expense:<id>).
  // Ne touche PAS billedAmount (c'est une depense, pas une facturation de vente).
  async postPurchaseToLedger(purchaseOrderId: number, orgId: number, userId?: number) {
    const purchase = await this.getDocument(purchaseOrderId, orgId);
    const isExpense = purchase.type === "expense";
    if (purchase.type !== "purchase_order" && !isExpense) {
      throw new BadRequestException("Seul un bon de commande ou une depense chantier peut etre comptabilise en depense.");
    }
    const label = isExpense ? "Depense" : "Bon de commande";
    if (purchase.direction !== "outbound") throw new BadRequestException(`${label} invalide : direction inattendue.`);
    if (purchase.status === "cancelled" || (isExpense && purchase.cancelledAt)) {
      throw new BadRequestException(`${label} annule(e) : comptabilisation impossible.`);
    }
    this.assertSingleCurrencyForLedger(purchase);

    // Depense : montants exacts relus en centimes (jamais d arrondi au-dela).
    const totalHt = isExpense ? fromCents(toCents(purchase.totalHt)) : Number(purchase.totalHt ?? 0);
    const totalVat = isExpense ? fromCents(toCents(purchase.totalVat)) : Number(purchase.totalVat ?? 0);
    const totalTtc = isExpense ? fromCents(toCents(purchase.totalTtc)) : Number(purchase.totalTtc ?? 0);
    if (!(totalTtc > 0)) throw new BadRequestException(`Montant ${isExpense ? "de la depense" : "du bon de commande"} nul : rien a comptabiliser.`);

    // Roles metier (resolus en comptes via transaction_type_rules, type=batipro_purchase) :
    //  - expense    = charge / achat           (DEBIT, HT)
    //  - vat_input  = TVA deductible            (DEBIT, TVA)
    //  - payable    = dette fournisseur         (CREDIT, TTC)
    // Dimension analytique : projet du registre partage lie au chantier BatiPro.
    const analyticProjectId = await this.resolveAnalyticProjectId(purchase.projectId, orgId);
    const result = await this.ledger.postByRules(
      {
        type: "batipro_purchase",
        reference: purchase.number ?? (isExpense ? `DEP-${purchaseOrderId}` : `BC-${purchaseOrderId}`),
        particulars: isExpense
          ? `Dépense chantier ${purchase.number ?? `DEP-${purchaseOrderId}`}`
          : `Bon de commande BatiPro ${purchase.number ?? purchaseOrderId}`,
        sourceModule: "batipro",
        relatedId: String(purchaseOrderId),
        idempotencyKey: isExpense ? `batipro:expense:${purchaseOrderId}` : `batipro:purchase:${purchaseOrderId}`,
        currencyId: purchase.currencyId ?? undefined,
        amountsByRole: {
          expense: totalHt,
          vat_input: totalVat,
          payable: totalTtc,
        },
        dimensions: { projectId: analyticProjectId },
      },
      orgId,
      userId,
    );

    const deferred = (result as { deferred?: boolean }).deferred === true;
    const ledgerEntryId = result.id > 0 ? result.id : null;

    if (ledgerEntryId) {
      await this.db.update(batiproDocuments)
        .set({ ledgerEntryId })
        .where(and(eq(batiproDocuments.id, purchaseOrderId), eq(batiproDocuments.organizationId, orgId)));
    }

    await this.publish("postPurchaseToLedger", ["documents"], "updated", purchaseOrderId, orgId);
    return { id: purchaseOrderId, ledger_entry_id: ledgerEntryId, deferred };
  }

  // Enregistre un reglement (partiel/total) d'une facture, d'un bon de commande
  // ou d'une facture FOURNISSEUR (type=invoice, direction=inbound, rattachee a
  // un BC via parent_document_id). Met a jour paid_amount et le statut
  // (issued -> paid). Pour une facture de VENTE (direction=outbound), la
  // comptabilisation de l'ENCAISSEMENT reste REPORTEE (moyen de paiement non
  // fixe). Pour un reglement fournisseur (achat) — BC direct (retro-
  // compatibilite, BC sans facture separee) OU facture fournisseur rattachee —
  // le DECAISSEMENT est comptabilise ici (v1 : Cash par defaut, pas de choix
  // banque/caisse) :
  //   - Si le BC associe n'est PAS encore entierement receptionne
  //     (status <> 'received') : le reglement est une AVANCE (acompte verse
  //     avant livraison) -> role batipro_supplier_advance (DEBIT supplier_advance
  //     / CREDIT cash). L'avance est une CREANCE sur le fournisseur (actif), pas
  //     encore une dette apuree.
  //   - Sinon (BC deja receptionne) : reglement classique batipro_supplier_payment
  //     (DEBIT payable / CREDIT cash), comme avant. Le solde de l'avance deja
  //     versee (le cas echeant) est gere a part, a la reception (receivePurchaseOrder).
  // NB design : une facture fournisseur ne comptabilise PAS sa propre charge/TVA
  // (deja fait une fois par postPurchaseToLedger sur le BC parent) — seul le
  // REGLEMENT (avance/paiement) passe par le ledger ici, exactement comme pour
  // un paiement direct sur BC.
  async recordPayment(invoiceDocumentId: number, amount: number, orgId: number, userId?: number, fxRate?: number, source?: string, paidAt?: string) {
    const invoice = await this.getDocument(invoiceDocumentId, orgId);
    // Depense directe : branche dediee, JAMAIS la branche "avance fournisseur".
    const isExpense = invoice.type === "expense";
    if (isExpense) return this.recordExpensePayment(invoice, amount, orgId, userId, fxRate, source, paidAt);
    const isPurchaseOrder = invoice.type === "purchase_order";
    const isSupplierInvoice = invoice.type === "invoice" && invoice.direction === "inbound";
    if (!isPurchaseOrder && !isSupplierInvoice && invoice.type !== "invoice") {
      throw new BadRequestException("Seule une facture ou un bon de commande peut recevoir un paiement.");
    }
    // Le reglement suit la comptabilisation "achat" (avance/paiement fournisseur)
    // pour un BC direct OU une facture fournisseur inbound rattachee a un BC.
    const isSupplierSettlement = isPurchaseOrder || isSupplierInvoice;
    const docLabel = isPurchaseOrder ? "Bon de commande" : isSupplierInvoice ? "Facture fournisseur" : "Facture";
    if (invoice.status === "cancelled") throw new BadRequestException(`${docLabel} annule(e) : aucun paiement possible.`);
    if (invoice.status === "draft") throw new BadRequestException(`Emettez ${isPurchaseOrder ? "le bon de commande" : "la facture"} avant d'enregistrer un paiement.`);
    if (!(amount > 0)) throw new BadRequestException("Le montant du paiement doit etre strictement positif.");
    // Compte source valide AVANT toute ecriture (absent = comportement historique : caisse BatiPro / Cash).
    const sourceOverrides = isSupplierSettlement ? await this.resolvePaymentSourceOverrides(invoice.projectId, orgId, source) : {};

    const totalTtc = Number(invoice.totalTtc ?? 0);
    const alreadyPaid = Number(invoice.paidAmount ?? 0);
    const newPaid = Math.round((alreadyPaid + amount) * 100) / 100;
    if (newPaid > totalTtc + 0.001) {
      throw new BadRequestException(`Le total regle (${newPaid}) depasse le montant du document (${totalTtc}).`);
    }
    const fullyPaid = newPaid >= totalTtc - 0.001;
    // Un BC n'a pas de statut "paid" dans son cycle (draft/sent/confirmed/
    // partially_received/received/cancelled) : paidAmount suit seul le reglement.
    // Une facture fournisseur (comme une facture de vente) suit issued -> paid.
    const nextStatus = fullyPaid && !isPurchaseOrder ? "paid" : invoice.status;

    // Garde-fou mono-devise AVANT toute ecriture : un document multi-devise ne
    // doit jamais etre marque paye sans ecriture comptable en face.
    if (isSupplierSettlement) this.assertSingleCurrencyForLedger(invoice);

    // Document dans une autre devise que le chantier : taux de reglement
    // OBLIGATOIRE. La contre-valeur (centimes, half-up, a CE taux) est cumulee
    // dans paidAmountProjectCcy ; le taux est transmis a l'ecriture ledger.
    const projectForFx = await this.getProject(invoice.projectId, orgId);
    let paymentRate: bigint | null = null;
    let newPaidProjectCcy = invoice.paidAmountProjectCcy;
    if (this.isForeignCurrency(invoice.currencyId ?? null, projectForFx.currencyId ?? null)) {
      if (fxRate == null) {
        throw new BadRequestException(
          `Un taux de change est obligatoire : ce document est en ${invoice.currencyCode ?? "autre devise"} et le chantier en ${projectForFx.currencyCode ?? "une autre devise"}. Indiquez le taux du jour (1 ${projectForFx.currencyCode ?? "unite chantier"} = X ${invoice.currencyCode ?? "unites document"}).`,
        );
      }
      paymentRate = parseFxRate(fxRate);
      if (paymentRate == null) throw new BadRequestException("Taux de change invalide : nombre strictement positif, 6 decimales maximum.");
      newPaidProjectCcy = fromCents(toCents(invoice.paidAmountProjectCcy) + convertToProjectCents(toCents(amount), paymentRate)).toFixed(2);
    }

    // Pour une facture fournisseur, l'etat "receptionne" se lit sur le BC PARENT
    // (parent_document_id), pas sur la facture elle-meme (qui n'a pas de cycle
    // de reception propre).
    let referenceDocumentStatus = invoice.status;
    if (isSupplierInvoice && invoice.parentDocumentId) {
      const [parentPo] = await this.db
        .select({ status: batiproDocuments.status })
        .from(batiproDocuments)
        .where(and(eq(batiproDocuments.id, invoice.parentDocumentId), eq(batiproDocuments.organizationId, orgId)))
        .limit(1);
      referenceDocumentStatus = parentPo?.status ?? invoice.status;
    }

    await this.db.update(batiproDocuments)
      .set({ paidAmount: String(newPaid), status: nextStatus, ...(paymentRate != null ? { paidAmountProjectCcy: newPaidProjectCcy } : {}) })
      .where(and(eq(batiproDocuments.id, invoiceDocumentId), eq(batiproDocuments.organizationId, orgId)));

    let paymentLedgerEntryId: number | null = null;
    let paymentDeferred = false;
    if (isSupplierSettlement) {
      const isAdvance = referenceDocumentStatus !== "received";
      // Idempotence sur le CUMUL paye (centimes) pour ne pas avaler les reglements
      // partiels successifs (un idempotencyKey base sur l'id seul avalerait le 2e reglement).
      // Dimension analytique : projet du registre partage lie au chantier BatiPro.
      const analyticProjectId = await this.resolveAnalyticProjectId(invoice.projectId, orgId);
      const refLabel = isSupplierInvoice ? "Facture fournisseur" : "BC";
      const result = await this.ledger.postByRules(
        isAdvance
          ? {
              type: "batipro_supplier_advance",
              reference: invoice.number ?? `${refLabel}-${invoiceDocumentId}`,
              particulars: `Avance fournisseur ${refLabel} ${invoice.number ?? invoiceDocumentId}`,
              sourceModule: "batipro",
              relatedId: String(invoiceDocumentId),
              idempotencyKey: `batipro:supplier_advance:${invoiceDocumentId}:${Math.round(newPaid * 100)}`,
              currencyId: invoice.currencyId ?? undefined,
              ...(paymentRate != null ? { exchangeRate: fxRateToNumber(paymentRate) } : {}),
              amountsByRole: {
                supplier_advance: amount,
                cash: amount,
              },
              dimensions: { projectId: analyticProjectId },
              ...sourceOverrides,
            }
          : {
              type: "batipro_supplier_payment",
              reference: invoice.number ?? `${refLabel}-${invoiceDocumentId}`,
              particulars: `Reglement fournisseur ${refLabel} ${invoice.number ?? invoiceDocumentId}`,
              sourceModule: "batipro",
              relatedId: String(invoiceDocumentId),
              idempotencyKey: `batipro:supplier_payment:${invoiceDocumentId}:${Math.round(newPaid * 100)}`,
              currencyId: invoice.currencyId ?? undefined,
              ...(paymentRate != null ? { exchangeRate: fxRateToNumber(paymentRate) } : {}),
              amountsByRole: {
                payable: amount,
                cash: amount,
              },
              dimensions: { projectId: analyticProjectId },
              ...sourceOverrides,
            },
        orgId,
        userId,
      );
      paymentDeferred = (result as { deferred?: boolean }).deferred === true;
      paymentLedgerEntryId = result.id > 0 ? result.id : null;
      if (paymentLedgerEntryId) {
        await this.db.update(batiproDocuments)
          .set({ paymentLedgerEntryId })
          .where(and(eq(batiproDocuments.id, invoiceDocumentId), eq(batiproDocuments.organizationId, orgId)));
      }
    }

    await this.publish("recordPayment", ["documents"], "updated", invoiceDocumentId, orgId);
    if (isSupplierSettlement) {
      void this.ownerNotifier.notifyPayment(orgId, invoice.projectId, {
        amount,
        currencyId: invoice.currencyId ?? null,
        supplierName: invoice.supplierName || invoice.subcontractorName || null,
        loadBudgetSummary: async () => {
          const s = await this.projectBudgetSummary(invoice.projectId, orgId);
          return { spent: s.spent, budget: s.budget };
        },
      });
    }
    return {
      id: invoiceDocumentId,
      paid_amount: newPaid,
      ...(paymentRate != null ? { paid_amount_project_ccy: Number(newPaidProjectCcy) } : {}),
      balance: Math.round((totalTtc - newPaid) * 100) / 100,
      status: nextStatus,
      ...(isSupplierSettlement ? { payment_ledger_entry_id: paymentLedgerEntryId, payment_deferred: paymentDeferred } : {}),
    };
  }

  // ── Annulation du DERNIER reglement d un BC / facture fournisseur ─────────
  // Le modele ne garde que payment_ledger_entry_id (= dernier reglement) : le
  // montant a defaire est lu sur cette ecriture (total_debit, devise du document)
  // ou sur la ligne d attente. Contre-passe l ecriture (ou annule la ligne
  // d attente), remet paid_amount / paid_amount_project_ccy / statut.
  private async loadPaymentEntry(entryId: number, orgId: number) {
    const [row] = await this.db
      .select({
        id: journalEntries.id, status: journalEntries.status, reversedById: journalEntries.reversedById,
        totalDebit: journalEntries.totalDebit, exchangeRate: journalEntries.exchangeRate, idempotencyKey: journalEntries.idempotencyKey,
      })
      .from(journalEntries)
      .where(and(eq(journalEntries.id, entryId), eq(journalEntries.organizationId, orgId)))
      .limit(1);
    return row ?? null;
  }

  private async paymentPendingRows(docId: number, orgId: number) {
    const rows = await this.db
      .select({ id: ledgerPendingEntries.id, payload: ledgerPendingEntries.payload })
      .from(ledgerPendingEntries)
      .where(and(
        eq(ledgerPendingEntries.organizationId, orgId),
        eq(ledgerPendingEntries.sourceModule, "batipro"),
        eq(ledgerPendingEntries.relatedId, String(docId)),
        eq(ledgerPendingEntries.status, "pending"),
      ));
    return rows.filter((r) => /^batipro_supplier_(advance|payment)$/.test(String((r.payload as any)?.type ?? "")));
  }

  async cancelDocumentPayment(documentId: number, reason: string, orgId: number, userId: number | undefined, scope: BatiproProjectScope = "all") {
    const doc = await this.getDocument(documentId, orgId);
    await this.assertProjectInScope(doc.projectId, orgId, scope);
    const isPurchaseOrder = doc.type === "purchase_order";
    const isSupplierInvoice = doc.type === "invoice" && doc.direction === "inbound";
    const isExpense = doc.type === "expense";
    if (!isPurchaseOrder && !isSupplierInvoice && !isExpense) {
      throw new BadRequestException("Seuls un bon de commande, une facture fournisseur ou une depense permettent d'annuler un reglement.");
    }
    const why = (reason ?? "").trim();
    if (why.length < 3) throw new BadRequestException("Motif d'annulation du reglement obligatoire (3 caracteres minimum).");
    const oldPaidC = toCents(doc.paidAmount);
    if (oldPaidC <= 0) throw new BadRequestException("Aucun reglement a annuler : ce document n'est pas paye.");

    const entryId = doc.paymentLedgerEntryId != null ? Number(doc.paymentLedgerEntryId) : null;
    const label = doc.number ?? `${isPurchaseOrder ? "BC" : isExpense ? "DEP" : "FAC"}-${documentId}`;
    let amountC: number;
    let rate: bigint | null = null;
    let entry: Awaited<ReturnType<BatiproService["loadPaymentEntry"]>> | null = null;
    let pendingIds: number[] = [];
    if (entryId != null) {
      entry = await this.loadPaymentEntry(entryId, orgId);
      if (!entry) throw new ConflictException("Ecriture du dernier reglement introuvable : annulation impossible.");
      amountC = toCents(entry.totalDebit);
      if (entry.exchangeRate != null) rate = parseFxRate(Number(entry.exchangeRate));
    } else {
      const pending = await this.paymentPendingRows(documentId, orgId);
      if (pending.length !== 1) {
        throw new ConflictException("Dernier reglement non identifiable (aucune ecriture liee) : annulation impossible, contactez la comptabilite.");
      }
      const p = pending[0].payload as any;
      amountC = toCents(Number(p?.amountsByRole?.cash ?? 0));
      if (p?.exchangeRate != null) rate = parseFxRate(Number(p.exchangeRate));
      pendingIds = pending.map((r) => Number(r.id));
    }
    if (!(amountC > 0) || amountC > oldPaidC) {
      throw new ConflictException(
        `Le dernier reglement (${this.centsStr(amountC)}) ne correspond pas au total paye (${this.centsStr(oldPaidC)}) : annulation impossible, plusieurs reglements non identifiables.`,
      );
    }
    const newPaidC = oldPaidC - amountC;

    // Contre-valeur chantier a defaire (devise etrangere uniquement).
    const project = await this.getProject(doc.projectId, orgId);
    const foreign = this.isForeignCurrency(doc.currencyId ?? null, project.currencyId ?? null);
    const oldPaidPccC = toCents(doc.paidAmountProjectCcy);
    let newPaidPccC = oldPaidPccC;
    if (foreign) {
      if (rate == null) throw new ConflictException("Taux du dernier reglement introuvable : annulation impossible.");
      newPaidPccC = Math.max(0, oldPaidPccC - convertToProjectCents(amountC, rate));
    }
    // Une depense redevient "recorded" : elle peut alors etre annulee ou reglee a nouveau.
    const nextStatus = isExpense ? "recorded" : doc.status === "paid" && !isPurchaseOrder ? "issued" : doc.status;

    // Reserve (compare-and-set) AVANT contre-passation : un 2e appel concurrent
    // ne retrouve plus ni le paye ni l ecriture et echoue en 409.
    const idCond = entryId != null ? eq(batiproDocuments.paymentLedgerEntryId, entryId) : isNull(batiproDocuments.paymentLedgerEntryId);
    const claim = await this.db.update(batiproDocuments)
      .set({
        paidAmount: this.centsStr(newPaidC), status: nextStatus, paymentLedgerEntryId: null,
        ...(foreign ? { paidAmountProjectCcy: this.centsStr(newPaidPccC) } : {}),
      })
      .where(and(
        eq(batiproDocuments.id, documentId), eq(batiproDocuments.organizationId, orgId), eq(batiproDocuments.isActive, 1),
        sql`${batiproDocuments.paidAmount} = ${this.centsStr(oldPaidC)}`, idCond,
      ));
    const claimHeader = (Array.isArray(claim) ? claim[0] : claim) as { affectedRows?: number } | undefined;
    if (Number(claimHeader?.affectedRows ?? 0) === 0) throw new ConflictException("Document modifie entre-temps (reglement ou annulation) : rechargez puis reessayez.");
    const restore = () => this.db.update(batiproDocuments)
      .set({
        paidAmount: this.centsStr(oldPaidC), status: doc.status, paymentLedgerEntryId: entryId,
        ...(foreign ? { paidAmountProjectCcy: this.centsStr(oldPaidPccC) } : {}),
      })
      .where(and(eq(batiproDocuments.id, documentId), eq(batiproDocuments.organizationId, orgId)));

    try {
      if (entryId != null && entry) {
        if (entry.status !== "reversed" && entry.reversedById == null) {
          try {
            await this.ledger.reverse(entryId, `Annulation reglement ${label} : ${why}`.slice(0, 200), orgId, userId);
          } catch (err) {
            // Seul "deja contre-passee" est tolere (une periode cloturee bloque l annulation).
            if (!(err instanceof ConflictException && /contre-pass/i.test(err.message))) throw err;
          }
        }
        // Libere la cle d idempotence : un nouveau reglement du meme cumul doit
        // creer une vraie ecriture, pas retrouver celle annulee.
        if (entry.idempotencyKey) {
          await this.db.update(journalEntries)
            .set({ idempotencyKey: `${entry.idempotencyKey}:rev${entryId}`.slice(0, 128) })
            .where(and(eq(journalEntries.id, entryId), eq(journalEntries.organizationId, orgId)));
        }
      } else {
        for (const pid of pendingIds) {
          await this.db.update(ledgerPendingEntries)
            .set({ status: "cancelled" })
            .where(and(eq(ledgerPendingEntries.id, pid), eq(ledgerPendingEntries.organizationId, orgId), eq(ledgerPendingEntries.status, "pending")));
        }
      }
    } catch (err) {
      await restore();
      throw err;
    }

    await this.recomputeProjectRisk(orgId, doc.projectId);
    await this.publish("cancelDocumentPayment", ["documents"], "updated", documentId, orgId);
    return {
      id: documentId,
      paid_amount: fromCents(newPaidC),
      ...(foreign ? { paid_amount_project_ccy: fromCents(newPaidPccC) } : {}),
      balance: fromCents(toCents(doc.totalTtc) - newPaidC),
      status: nextStatus,
      cancelled_payment_entry_id: entryId,
      cancelled_amount: fromCents(amountC),
    };
  }

  // ── Reglement d une depense chantier (lot 3) ─────────────────────────────
  // Jamais d avance fournisseur : une depense est une charge constatee.
  //  1. L achat (charge HT + TVA / dette TTC) est comptabilise s il ne l est pas
  //     encore (postPurchaseToLedger, idempotent batipro:expense:<id>). Ecriture
  //     d achat en attente d approbation -> reglement refuse (409), rien n est paye.
  //  2. Sous verrou de ligne (SELECT ... FOR UPDATE) : relecture du paye, controle
  //     du solde, puis ecriture de DECAISSEMENT batipro_supplier_payment (DEBIT
  //     payable / CREDIT cash), cle batipro:expense_payment:<id>:<cumul centimes>,
  //     et SEULEMENT ENSUITE mise a jour paid_amount / statut. Si le ledger leve
  //     (pas de regle pour l org, periode cloturee...), la transaction est annulee
  //     et la depense reste inchangee. Rejouer apres un echec de la mise a jour
  //     retrouve la meme ecriture (cle de cumul idempotente).
  private async recordExpensePayment(
    doc: Awaited<ReturnType<BatiproService["getDocument"]>>,
    amount: number,
    orgId: number,
    userId?: number,
    fxRate?: number,
    source?: string,
    paidAt?: string,
  ) {
    const id = Number(doc.id);
    // Date reelle du reglement (absente = aujourd'hui) ; jamais dans le futur (marge +2 h : RDC).
    const paidDay = paidAt ? paidAt.slice(0, 10) : undefined;
    if (paidDay && paidDay > new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10)) {
      throw new BadRequestException("La date du reglement ne peut pas etre dans le futur.");
    }
    if (typeof amount !== "number" || !Number.isFinite(amount) || !(amount > 0)) {
      throw new BadRequestException("Le montant du paiement doit etre strictement positif.");
    }
    if (!hasAtMostTwoDecimals(amount)) throw new BadRequestException("Le montant du paiement admet 2 decimales maximum.");
    if (doc.direction !== "outbound") throw new BadRequestException("Depense invalide : direction inattendue.");
    if (doc.status === "cancelled" || doc.cancelledAt) throw new BadRequestException("Depense annulee : aucun paiement possible.");
    this.assertSingleCurrencyForLedger(doc);
    const sourceOverrides = await this.resolvePaymentSourceOverrides(doc.projectId, orgId, source);
    const amountC = toCents(amount);
    if (amountC > toCents(doc.totalTtc) - toCents(doc.paidAmount)) {
      throw new BadRequestException(`Le reglement (${this.centsStr(amountC)}) depasse le solde de la depense (${this.centsStr(toCents(doc.totalTtc) - toCents(doc.paidAmount))}).`);
    }

    // Devise etrangere : taux de reglement obligatoire (contre-valeur cumulee).
    const project = await this.getProject(doc.projectId, orgId);
    let paymentRate: bigint | null = null;
    if (this.isForeignCurrency(doc.currencyId ?? null, project.currencyId ?? null)) {
      if (fxRate == null) {
        throw new BadRequestException(
          `Un taux de change est obligatoire : cette depense est en ${doc.currencyCode ?? "autre devise"} et le chantier en ${project.currencyCode ?? "une autre devise"}. Indiquez le taux du jour (1 ${project.currencyCode ?? "unite chantier"} = X ${doc.currencyCode ?? "unites document"}).`,
        );
      }
      paymentRate = parseFxRate(fxRate);
      if (paymentRate == null) throw new BadRequestException("Taux de change invalide : nombre strictement positif, 6 decimales maximum.");
    }

    // Une ecriture de cette depense deja en attente d approbation : le ledger
    // n en conserverait pas une 2e (savePending idempotent par entite).
    const pendingRows = await this.expensePendingRows(id, orgId);
    if (pendingRows.some((r) => r.status === "pending")) {
      throw new ConflictException("Une ecriture comptable de cette depense est en attente d'approbation : reglement impossible avant approbation.");
    }

    // 1. Achat comptabilise d abord (idempotent).
    let ledgerEntryId: number | null = doc.ledgerEntryId != null ? Number(doc.ledgerEntryId) : null;
    if (ledgerEntryId == null) {
      const posted = await this.postPurchaseToLedger(id, orgId, userId);
      if (posted.deferred || posted.ledger_entry_id == null) {
        throw new ConflictException("Ecriture d'achat de la depense en attente d'approbation comptable : reglement impossible avant approbation.");
      }
      ledgerEntryId = posted.ledger_entry_id;
    }

    const analyticProjectId = await this.resolveAnalyticProjectId(doc.projectId, orgId);
    const outcome = await this.db.transaction(async (tx) => {
      const [fresh] = await tx
        .select({
          status: batiproDocuments.status,
          cancelledAt: batiproDocuments.cancelledAt,
          totalTtc: batiproDocuments.totalTtc,
          paidAmount: batiproDocuments.paidAmount,
          paidAmountProjectCcy: batiproDocuments.paidAmountProjectCcy,
          ledgerEntryId: batiproDocuments.ledgerEntryId,
        })
        .from(batiproDocuments)
        .where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId), eq(batiproDocuments.type, "expense"), eq(batiproDocuments.isActive, 1)))
        .for("update")
        .limit(1);
      if (!fresh) throw new NotFoundException("Depense introuvable.");
      if (fresh.status === "cancelled" || fresh.cancelledAt) throw new BadRequestException("Depense annulee : aucun paiement possible.");
      const ttcC = toCents(fresh.totalTtc);
      const newPaidC = toCents(fresh.paidAmount) + amountC;
      if (newPaidC > ttcC) {
        throw new BadRequestException(`Le reglement (${this.centsStr(amountC)}) depasse le solde de la depense (${this.centsStr(ttcC - toCents(fresh.paidAmount))}).`);
      }
      const newPaidProjectCcy = paymentRate != null
        ? fromCents(toCents(fresh.paidAmountProjectCcy) + convertToProjectCents(amountC, paymentRate)).toFixed(2)
        : null;

      // 2. Decaissement au ledger AVANT toute mise a jour du document.
      const result = await this.ledger.postByRules(
        {
          type: "batipro_supplier_payment",
          reference: doc.number ?? `DEP-${id}`,
          particulars: `Règlement dépense chantier ${doc.number ?? `DEP-${id}`}`,
          sourceModule: "batipro",
          relatedId: String(id),
          idempotencyKey: `batipro:expense_payment:${id}:${newPaidC}`,
          ...(paidDay ? { date: paidDay } : {}),
          currencyId: doc.currencyId ?? undefined,
          ...(paymentRate != null ? { exchangeRate: fxRateToNumber(paymentRate) } : {}),
          amountsByRole: { payable: fromCents(amountC), cash: fromCents(amountC) },
          dimensions: { projectId: analyticProjectId },
          ...sourceOverrides,
        },
        orgId,
        userId,
      );
      const paymentDeferred = (result as { deferred?: boolean }).deferred === true;
      // Ligne d attente deja presente (statut non pending) : le ledger n a rien garde.
      if (paymentDeferred && pendingRows.length > 0) {
        throw new ConflictException("Ecriture de reglement non conservee par le ledger (attente d'approbation) : reglement non enregistre.");
      }
      const paymentLedgerEntryId = result.id > 0 ? Number(result.id) : null;
      const status = newPaidC === ttcC ? "paid" : "recorded";

      // 3. Mise a jour du document (meme transaction, ligne verrouillee).
      await tx.update(batiproDocuments)
        .set({
          paidAmount: this.centsStr(newPaidC),
          status,
          ...(fresh.ledgerEntryId == null && ledgerEntryId != null ? { ledgerEntryId } : {}),
          ...(newPaidProjectCcy != null ? { paidAmountProjectCcy: newPaidProjectCcy } : {}),
          ...(paymentLedgerEntryId ? { paymentLedgerEntryId } : {}),
        })
        .where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));
      return { newPaidC, ttcC, status, paymentLedgerEntryId, paymentDeferred, newPaidProjectCcy };
    });

    await this.publish("recordPayment", ["documents"], "updated", id, orgId);
    void this.ownerNotifier?.notifyPayment(orgId, doc.projectId, {
      amount: fromCents(amountC),
      currencyId: doc.currencyId ?? null,
      supplierName: doc.supplierName || doc.subcontractorName || doc.beneficiaryName || null,
      loadBudgetSummary: async () => {
        const s = await this.projectBudgetSummary(doc.projectId, orgId);
        return { spent: s.spent, budget: s.budget };
      },
    });
    return {
      id,
      type: "expense" as const,
      paid_amount: fromCents(outcome.newPaidC),
      ...(outcome.newPaidProjectCcy != null ? { paid_amount_project_ccy: Number(outcome.newPaidProjectCcy) } : {}),
      balance: fromCents(outcome.ttcC - outcome.newPaidC),
      status: outcome.status,
      ledger_entry_id: ledgerEntryId,
      payment_ledger_entry_id: outcome.paymentLedgerEntryId,
      payment_deferred: outcome.paymentDeferred,
    };
  }

  // Lignes d attente (gate d approbation) du ledger pour une depense, tout statut.
  private async expensePendingRows(expenseId: number, orgId: number) {
    return this.db
      .select({ id: ledgerPendingEntries.id, status: ledgerPendingEntries.status })
      .from(ledgerPendingEntries)
      .where(and(
        eq(ledgerPendingEntries.organizationId, orgId),
        eq(ledgerPendingEntries.sourceModule, "batipro"),
        eq(ledgerPendingEntries.relatedId, String(expenseId)),
      ));
  }

  // Ecriture d achat d une depense retrouvee par sa cle (ledger_entry_id peut etre
  // NULL si l ecriture a ete approuvee apres une mise en attente).
  private async findExpenseEntry(expenseId: number, orgId: number) {
    const [row] = await this.db
      .select({ id: journalEntries.id, status: journalEntries.status, reversedById: journalEntries.reversedById })
      .from(journalEntries)
      .where(and(eq(journalEntries.organizationId, orgId), eq(journalEntries.idempotencyKey, `batipro:expense:${expenseId}`)))
      .limit(1);
    return row ?? null;
  }

  // ── Rendu HTML imprimable (calque hr.service.ts payrollPdfHtml) ──────────
  // Sert l'apercu gestionnaire ET la page client publique. Devise via join DB.
  async documentHtml(id: number, orgId: number): Promise<string> {
    const doc = await this.getDocument(id, orgId);
    this.assertNotExpense(doc, "imprimer");
    const [project] = await this.db
      .select({ name: batiproProjects.name, code: batiproProjects.code, client: batiproProjects.client, location: batiproProjects.location })
      .from(batiproProjects)
      .where(and(eq(batiproProjects.id, doc.projectId), eq(batiproProjects.organizationId, orgId)))
      .limit(1);
    const setting = await readOrgAppSetting(this.db, orgId, { companyName: appSettings.companyName });
    return this.renderDocumentHtml(doc, project ?? null, (setting?.companyName as string | null) || "Mon Organisation");
  }

  private renderDocumentHtml(doc: any, project: { name?: string | null; code?: string | null; client?: string | null; location?: string | null } | null, orgName: string): string {
    const cur = doc.currencyCode || "USD";
    const fmt = (v: any) => Number(v || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = (s: any) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
    const typeLabels: Record<string, string> = { quote: "Devis", purchase_order: "Bon de commande", situation: "Situation de travaux", invoice: "Facture" };
    const statusLabels: Record<string, string> = {
      draft: "Brouillon", sent: "Envoyé", viewed: "Consulté", accepted: "Accepté", refused: "Refusé", expired: "Expiré",
      confirmed: "Confirmé", received: "Réceptionné", cancelled: "Annulé",
      submitted: "Soumise", validated: "Validée", invoiced: "Facturée",
    };
    const statusColors: Record<string, string> = {
      draft: "#f59e0b", sent: "#3b82f6", viewed: "#3b82f6", accepted: "#10b981", refused: "#ef4444", expired: "#6b7280",
      confirmed: "#10b981", received: "#0d9488", cancelled: "#ef4444",
      submitted: "#3b82f6", validated: "#10b981", invoiced: "#0d9488",
    };
    const isSituation = doc.type === "situation";
    const status = String(doc.status || "draft");
    const dateFr = (d: any) => d ? new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }) : "—";
    const issued = dateFr(doc.issueDate || doc.createdAt);
    const docLines = doc.lines || [];
    // Multi-devise par ligne (migration 0232) : n'affiche une colonne/mention
    // devise par ligne QUE si le document en compte reellement plusieurs
    // (sinon rendu strictement identique a avant, pas de regression visuelle).
    const totalsByCurrency: Array<{ currencyId: number; totalHt: any; totalVat: any; totalTtc: any; currencyCode?: string | null }> = doc.totalsByCurrency || [];
    const isMultiCurrency = totalsByCurrency.length > 1;
    const lineCurrency = (l: any) => (l.currencyCode || cur);
    // Situation : colonnes metier (phase, % avancement cumule, montant periode).
    const situationRows = docLines.map((l: any) => `<tr>
        <td>${esc(l.designation)}</td>
        <td class="amount">${l.progressPct != null ? `${fmt(l.progressPct)} %` : "—"}</td>
        <td class="amount">${fmt(l.lineHt)}${isMultiCurrency ? ` ${esc(lineCurrency(l))}` : ""}</td>
      </tr>`).join("");
    const rows = docLines.map((l: any) => {
      const vat = Number(l.vatRate || 0);
      return `<tr>
        <td>${esc(l.designation)}</td>
        <td class="amount">${fmt(l.quantity)}</td>
        <td class="amount">${fmt(l.unitPrice)}${isMultiCurrency ? ` ${esc(lineCurrency(l))}` : ""}</td>
        <td class="amount">${vat ? `${fmt(vat)} %` : "—"}</td>
        <td class="amount">${fmt(l.lineHt)}${isMultiCurrency ? ` ${esc(lineCurrency(l))}` : ""}</td>
      </tr>`;
    }).join("");

    return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(typeLabels[doc.type] || "Document")} ${esc(doc.number || "")} — ${esc(project?.name || "")}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#111;background:#fff;padding:40px 48px;max-width:820px;margin:0 auto}
@media print{body{padding:20px 24px}@page{margin:1cm}}
.header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #d97706;padding-bottom:16px;margin-bottom:24px}
.org-name{font-size:18px;font-weight:700;color:#d97706;letter-spacing:1px}
.org-sub{font-size:11px;color:#666;margin-top:2px}
.doc-title{text-align:right}
.doc-title h1{font-size:15px;font-weight:700;text-transform:uppercase;letter-spacing:1px}
.doc-title .num{font-size:13px;color:#444;margin-top:2px}
.status-badge{display:inline-block;padding:3px 10px;border-radius:12px;font-size:11px;font-weight:700;color:#fff;background:${statusColors[status] || "#999"};margin-top:4px}
.info-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:24px}
.info-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px 16px}
.info-box label{font-size:10px;text-transform:uppercase;color:#666;letter-spacing:.5px;display:block;margin-bottom:2px}
.info-box .v{font-size:13px;font-weight:600}
table{width:100%;border-collapse:collapse;margin-bottom:20px}
th{background:#f1f5f9;font-size:11px;text-transform:uppercase;color:#64748b;letter-spacing:.4px;padding:8px 12px;text-align:left;border-bottom:1px solid #e2e8f0}
td{padding:8px 12px;border-bottom:1px solid #f1f5f9;font-size:13px}
.amount{text-align:right;font-variant-numeric:tabular-nums}
.totals{width:280px;margin-left:auto}
.totals td{padding:6px 12px}
.total-row td{font-weight:700;background:#f8fafc;border-top:2px solid #e2e8f0}
.ttc-row td{font-weight:700;font-size:15px;background:#d97706;color:#fff}
.notes{font-size:11px;color:#666;font-style:italic;margin-top:8px}
.mentions{font-size:11px;color:#666;margin-top:24px;border-top:1px solid #e2e8f0;padding-top:12px}
.footer{display:flex;justify-content:space-between;margin-top:40px;padding-top:20px;border-top:1px solid #e2e8f0;font-size:11px;color:#999}
.sig-line{margin-top:40px;border-top:1px solid #999;min-width:180px;padding-top:4px;font-size:11px;color:#666}
</style></head><body>
<div class="header">
  <div><div class="org-name">${esc(orgName)}</div><div class="org-sub">BâtiPro — Gestion de chantier</div></div>
  <div class="doc-title">
    <h1>${esc(typeLabels[doc.type] || "Document")}</h1>
    <div class="num">${esc(doc.number || "")}</div>
    <span class="status-badge">${esc(statusLabels[status] || status)}</span>
  </div>
</div>

<div class="info-grid">
  <div class="info-box"><label>Chantier</label><div class="v">${esc(project?.name || "—")}${project?.code ? ` (${esc(project.code)})` : ""}</div></div>
  <div class="info-box"><label>${doc.type === "purchase_order" ? "Fournisseur / sous-traitant" : "Client"}</label><div class="v">${esc(doc.type === "purchase_order" ? (doc.supplierName || doc.subcontractorName || "—") : (project?.client || "—"))}</div></div>
  <div class="info-box"><label>Date d'émission</label><div class="v">${issued}</div></div>
  <div class="info-box"><label>Échéance / validité</label><div class="v">${dateFr(doc.dueDate)}</div></div>
</div>

${isSituation
  ? `<table>
  <thead><tr><th>Phase / avancement</th><th class="amount">Avancement cumulé</th><th class="amount">Montant période (${esc(cur)})</th></tr></thead>
  <tbody>${situationRows || `<tr><td colspan="3" style="color:#999;text-align:center;font-style:italic">Aucune phase</td></tr>`}</tbody>
</table>`
  : `<table>
  <thead><tr><th>Désignation</th><th class="amount">Qté</th><th class="amount">P.U. (${esc(cur)})</th><th class="amount">TVA</th><th class="amount">Total HT (${esc(cur)})</th></tr></thead>
  <tbody>${rows || `<tr><td colspan="5" style="color:#999;text-align:center;font-style:italic">Aucune ligne</td></tr>`}</tbody>
</table>`}

${isMultiCurrency
  ? totalsByCurrency.map((t) => `<table class="totals">
  <tbody>
    <tr><td>Total HT (${esc(t.currencyCode || "")})</td><td class="amount">${fmt(t.totalHt)} ${esc(t.currencyCode || "")}</td></tr>
    <tr class="total-row"><td>TVA</td><td class="amount">${fmt(t.totalVat)} ${esc(t.currencyCode || "")}</td></tr>
    <tr class="ttc-row"><td>Total TTC</td><td class="amount">${fmt(t.totalTtc)} ${esc(t.currencyCode || "")}</td></tr>
  </tbody>
</table>`).join("")
  : `<table class="totals">
  <tbody>
    <tr><td>Total HT</td><td class="amount">${fmt(doc.totalHt)} ${esc(cur)}</td></tr>
    <tr class="total-row"><td>TVA</td><td class="amount">${fmt(doc.totalVat)} ${esc(cur)}</td></tr>
    <tr class="ttc-row"><td>Total TTC</td><td class="amount">${fmt(doc.totalTtc)} ${esc(cur)}</td></tr>
  </tbody>
</table>`}

${doc.notes ? `<div class="notes">Note : ${esc(doc.notes)}</div>` : ""}

<div class="mentions">
  ${doc.type === "purchase_order"
    ? `Bon de commande adressé au fournisseur/sous-traitant. Les prix sont exprimés en ${esc(cur)}. Merci de confirmer réception et délai de livraison.`
    : isSituation
    ? `Situation de travaux : décompte de l'avancement du chantier sur la période. Le montant à facturer correspond au delta d'avancement des phases par rapport à la situation précédente. Montants exprimés en ${esc(cur)}.`
    : `Devis valable jusqu'à la date d'échéance indiquée. Les prix sont exprimés en ${esc(cur)}. Bon pour accord : signature du client valant acceptation.`}
</div>

<div class="footer">
  <div>Réf. ${esc(doc.number || `#${doc.id}`)} · Émis le ${issued}</div>
  <div style="text-align:right"><div>Bon pour accord</div><div class="sig-line">Date et signature</div></div>
</div>
</body></html>`;
  }

  // ── Acces client public par token (devis) ────────────────────────────────
  private async resolveDocumentToken(token: string) {
    const [doc] = await this.db
      .select({
        ...getTableColumns(batiproDocuments),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproDocuments)
      .leftJoin(currencies, eq(currencies.id, batiproDocuments.currencyId))
      .where(and(eq(batiproDocuments.clientToken, token), eq(batiproDocuments.direction, "outbound"), eq(batiproDocuments.isActive, 1)))
      .limit(1);
    if (!doc) throw new NotFoundException("Document introuvable ou lien revoque.");
    if (doc.clientTokenExpiry && new Date(doc.clientTokenExpiry).getTime() < Date.now()) {
      throw new GoneException("Ce lien a expire.");
    }
    return doc;
  }

  // Rend le HTML du devis pour le client (public). Log "viewed" best-effort.
  async publicDocumentHtml(token: string): Promise<string> {
    const doc = await this.resolveDocumentToken(token);
    const orgId = doc.organizationId;
    const lineRows = await this.db
      .select({
        ...getTableColumns(batiproDocumentLines),
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
      })
      .from(batiproDocumentLines)
      .leftJoin(currencies, eq(currencies.id, batiproDocumentLines.currencyId))
      .where(and(eq(batiproDocumentLines.documentId, doc.id), eq(batiproDocumentLines.organizationId, orgId), eq(batiproDocumentLines.isActive, 1)))
      .orderBy(batiproDocumentLines.position);
    const lines = lineRows.map((l) => ({
      ...l,
      currencyCode: l.currencyCode ?? doc.currencyCode ?? null,
      currencySymbol: l.currencySymbol ?? doc.currencySymbol ?? null,
    }));
    const totalsByCurrency = await this.db
      .select({
        currencyId: batiproDocumentTotals.currencyId,
        totalHt: batiproDocumentTotals.totalHt,
        totalVat: batiproDocumentTotals.totalVat,
        totalTtc: batiproDocumentTotals.totalTtc,
        currencyCode: currencies.currencyCode,
      })
      .from(batiproDocumentTotals)
      .leftJoin(currencies, eq(currencies.id, batiproDocumentTotals.currencyId))
      .where(and(eq(batiproDocumentTotals.documentId, doc.id), eq(batiproDocumentTotals.organizationId, orgId), eq(batiproDocumentTotals.isActive, 1)))
      .orderBy(batiproDocumentTotals.currencyId);
    const [project] = await this.db
      .select({ name: batiproProjects.name, code: batiproProjects.code, client: batiproProjects.client, location: batiproProjects.location })
      .from(batiproProjects)
      .where(and(eq(batiproProjects.id, doc.projectId), eq(batiproProjects.organizationId, orgId)))
      .limit(1);
    const setting = await readOrgAppSetting(this.db, orgId, { companyName: appSettings.companyName });
    if (doc.status === "sent") {
      try { await this.db.update(batiproDocuments).set({ status: "viewed" as any }).where(eq(batiproDocuments.id, doc.id)); } catch { /* best-effort */ }
    }
    return this.renderDocumentHtml({ ...doc, lines, totalsByCurrency }, project ?? null, (setting?.companyName as string | null) || "Mon Organisation");
  }

  // Le client accepte le devis (public). Un devis accepte une fois suffit.
  async acceptDocument(token: string, audit?: { ip?: string; ua?: string }) {
    const doc = await this.resolveDocumentToken(token);
    if (doc.status === "accepted") return { id: doc.id, status: "accepted", message: "Ce devis est deja accepte." };
    if (doc.type !== "quote") throw new BadRequestException("Seuls les devis peuvent etre acceptes.");
    const auditNote = audit ? `\n[Accepté] ${new Date().toISOString()} ip=${audit.ip ?? "?"} ua=${(audit.ua ?? "?").slice(0, 120)}` : "";
    await this.db.update(batiproDocuments).set({
      status: "accepted",
      notes: doc.notes ? `${doc.notes}${auditNote}` : (auditNote.trim() || null),
    }).where(eq(batiproDocuments.id, doc.id));
    await this.publish("acceptDocument", ["documents"], "updated", doc.id, doc.organizationId);
    return { id: doc.id, status: "accepted", message: "Devis accepte. Merci." };
  }

  // Decision hors ligne (devis negocie/accepte ou refuse hors du lien client), par un
  // utilisateur authentifie. Meme effet que l'acceptation publique (status "accepted"
  // alimente le budget prevu) + trace d'audit dans les notes. Aucun SMS.
  async decideQuote(id: number, decision: "accepted" | "refused", orgId: number, userId: number | undefined, scope: BatiproProjectScope) {
    const doc = await this.getDocument(id, orgId);
    await this.assertProjectInScope(doc.projectId, orgId, scope);
    if (doc.type !== "quote") throw new BadRequestException("Seuls les devis peuvent etre acceptes ou refuses.");
    if (doc.status === decision) return this.getDocument(id, orgId);
    if (!["draft", "sent", "viewed"].includes(doc.status as string)) {
      throw new BadRequestException("Seul un devis brouillon ou envoye peut etre marque accepte ou refuse.");
    }
    const auditNote = `\n[${decision === "accepted" ? "Accepté" : "Refusé"} hors ligne] ${new Date().toISOString()} user=${userId ?? "?"}`;
    await this.db.update(batiproDocuments).set({
      status: decision,
      notes: doc.notes ? `${doc.notes}${auditNote}` : auditNote.trim(),
    }).where(and(eq(batiproDocuments.id, id), eq(batiproDocuments.organizationId, orgId)));
    await this.publish("decideQuote", ["documents"], "updated", id, orgId);
    return this.getDocument(id, orgId);
  }

  // ── Galerie photo de chantier (site + documents sources) ────────────────
  // Verifie que le chantier appartient a l'org et reste dans le scope RBAC
  // courant (memes regles que projectDirectFilter : "all" = pas de filtre).
  private async assertProjectInScope(projectId: number, orgId: number, scope: BatiproProjectScope) {
    await this.getProject(projectId, orgId);
    if (scope !== "all" && !scope.includes(projectId)) {
      throw new NotFoundException("Chantier introuvable.");
    }
  }

  async uploadSitePhoto(projectId: number, file: any, orgId: number, userId: number | undefined, scope: BatiproProjectScope, opts?: { kind?: string; linkedDocumentId?: number }) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const stored = await this.objectStorage.putDocument(file, `batipro/site-photos/${orgId}/${projectId}`);
    const [result] = await this.db.insert(batiproSitePhotos).values({
      organizationId: orgId,
      projectId,
      fileKey: stored.objectKey,
      fileFormat: stored.mimeType.split("/")[1] || null,
      fileSize: stored.sizeBytes,
      uploadedBy: userId ?? null,
      kind: opts?.kind || "site",
      linkedDocumentId: opts?.linkedDocumentId ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createSitePhoto", ["photos"], "created", id, orgId);
    return this.getSitePhoto(id, orgId);
  }

  async sitePhotos(projectId: number, orgId: number, scope: BatiproProjectScope, filters: { from?: string; to?: string; taskId?: number; linkedDocumentId?: number }) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const conditions = [
      eq(batiproSitePhotos.projectId, projectId),
      eq(batiproSitePhotos.organizationId, orgId),
      eq(batiproSitePhotos.isActive, 1),
    ];
    if (filters.from) conditions.push(gte(batiproSitePhotos.takenAt, new Date(filters.from)));
    if (filters.to) conditions.push(lte(batiproSitePhotos.takenAt, new Date(filters.to)));
    if (filters.taskId) conditions.push(eq(batiproSitePhotos.taskId, filters.taskId));
    if (filters.linkedDocumentId) conditions.push(eq(batiproSitePhotos.linkedDocumentId, filters.linkedDocumentId));
    return this.db
      .select()
      .from(batiproSitePhotos)
      .where(and(...conditions))
      .orderBy(desc(batiproSitePhotos.takenAt));
  }

  private async getSitePhoto(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproSitePhotos)
      .where(and(eq(batiproSitePhotos.id, id), eq(batiproSitePhotos.organizationId, orgId), eq(batiproSitePhotos.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Photo introuvable.");
    return row;
  }

  async sitePhotoFile(id: number, orgId: number) {
    const photo = await this.getSitePhoto(id, orgId);
    const object = await this.objectStorage.getObject(photo.fileKey);
    return { ...object, mimeType: object.contentType };
  }

  async updateSitePhoto(id: number, input: UpdateBatiproSitePhotoDto, orgId: number) {
    await this.getSitePhoto(id, orgId);
    const patch: Partial<typeof batiproSitePhotos.$inferInsert> = {};
    if (input.caption !== undefined) patch.caption = input.caption || null;
    // Date seule = midi UTC, pour que le jour reste le même dans tous les fuseaux.
    if (input.taken_at !== undefined) patch.takenAt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(input.taken_at) ? `${input.taken_at}T12:00:00Z` : input.taken_at);
    if (input.task_id !== undefined) patch.taskId = input.task_id ?? null;
    if (Object.keys(patch).length) await this.db.update(batiproSitePhotos).set(patch).where(eq(batiproSitePhotos.id, id));
    await this.publish("updateSitePhoto", ["photos"], "updated", id, orgId);
    return this.getSitePhoto(id, orgId);
  }

  async deleteSitePhoto(id: number, orgId: number) {
    await this.getSitePhoto(id, orgId);
    // Soft delete uniquement : l'objet MinIO n'est jamais supprime ici.
    await this.db.update(batiproSitePhotos).set({ isActive: 0 }).where(and(eq(batiproSitePhotos.id, id), eq(batiproSitePhotos.organizationId, orgId)));
    await this.publish("deleteSitePhoto", ["photos"], "deleted", id, orgId);
    return { message: "Photo supprimee." };
  }

  // Rapport chronologique : liste des photos actives du chantier sur la
  // periode, avec l'URL de streaming du fichier. Pas de PDF cote backend,
  // le frontend genere la vue imprimable.
  async siteReport(projectId: number, orgId: number, scope: BatiproProjectScope, filters: { from?: string; to?: string }) {
    const project = await this.getProject(projectId, orgId);
    if (scope !== "all" && !scope.includes(projectId)) throw new NotFoundException("Chantier introuvable.");
    const photos = await this.sitePhotos(projectId, orgId, scope, filters);
    return {
      project: { id: project.id, code: project.code, name: project.name, client: project.client, location: project.location },
      from: filters.from ?? null,
      to: filters.to ?? null,
      photos: photos.map((p) => ({
        id: p.id,
        caption: p.caption,
        takenAt: p.takenAt,
        taskId: p.taskId,
        kind: p.kind,
        fileUrl: `/batipro/photos/${p.id}/file`,
      })),
    };
  }

  // ── Ouvriers nominatifs (pointage/presence) ──────────────────────────────
  async listWorkers(orgId: number, crewId?: number) {
    const conditions = [eq(batiproWorkers.organizationId, orgId), eq(batiproWorkers.isActive, 1)];
    if (crewId) conditions.push(eq(batiproWorkers.crewId, crewId));
    return this.db
      .select()
      .from(batiproWorkers)
      .where(and(...conditions))
      .orderBy(batiproWorkers.fullName);
  }

  async getWorker(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproWorkers)
      .where(and(eq(batiproWorkers.id, id), eq(batiproWorkers.organizationId, orgId), eq(batiproWorkers.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Ouvrier introuvable.");
    return row;
  }

  async createWorker(input: CreateBatiproWorkerDto, orgId: number) {
    const [result] = await this.db.insert(batiproWorkers).values({
      organizationId: orgId,
      crewId: input.crew_id ?? null,
      fullName: input.full_name,
      role: input.role ?? null,
      phone: input.phone ?? null,
      dailyRate: input.daily_rate !== undefined ? String(input.daily_rate) : null,
      currencyId: input.currency_id ?? null,
    }).$returningId();
    const id = Number(result.id);
    await this.publish("createWorker", ["workers"], "created", id, orgId);
    return this.getWorker(id, orgId);
  }

  async updateWorker(id: number, input: UpdateBatiproWorkerDto, orgId: number) {
    await this.getWorker(id, orgId);
    const patch: Partial<typeof batiproWorkers.$inferInsert> = {};
    if (input.full_name !== undefined) patch.fullName = input.full_name;
    if (input.crew_id !== undefined) patch.crewId = input.crew_id ?? null;
    if (input.role !== undefined) patch.role = input.role || null;
    if (input.phone !== undefined) patch.phone = input.phone || null;
    if (input.daily_rate !== undefined) patch.dailyRate = input.daily_rate !== null ? String(input.daily_rate) : null;
    if (input.currency_id !== undefined) patch.currencyId = input.currency_id ?? null;
    if (Object.keys(patch).length) await this.db.update(batiproWorkers).set(patch).where(eq(batiproWorkers.id, id));
    await this.publish("updateWorker", ["workers"], "updated", id, orgId);
    return this.getWorker(id, orgId);
  }

  async deleteWorker(id: number, orgId: number) {
    await this.getWorker(id, orgId);
    await this.db.update(batiproWorkers).set({ isActive: 0 }).where(and(eq(batiproWorkers.id, id), eq(batiproWorkers.organizationId, orgId)));
    await this.publish("deleteWorker", ["workers"], "deleted", id, orgId);
    return { message: "Ouvrier supprime." };
  }

  // ── Pointage/presence journaliere sur chantier ───────────────────────────
  async listAttendance(projectId: number, orgId: number, scope: BatiproProjectScope, filters: { date?: string; from?: string; to?: string }) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const conditions = [
      eq(batiproAttendance.projectId, projectId),
      eq(batiproAttendance.organizationId, orgId),
      eq(batiproAttendance.isActive, 1),
    ];
    if (filters.date) conditions.push(eq(batiproAttendance.attendanceDate, filters.date));
    if (filters.from) conditions.push(gte(batiproAttendance.attendanceDate, filters.from));
    if (filters.to) conditions.push(lte(batiproAttendance.attendanceDate, filters.to));
    return this.db
      .select()
      .from(batiproAttendance)
      .where(and(...conditions))
      .orderBy(desc(batiproAttendance.attendanceDate));
  }

  async getAttendance(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproAttendance)
      .where(and(eq(batiproAttendance.id, id), eq(batiproAttendance.organizationId, orgId), eq(batiproAttendance.isActive, 1)))
      .limit(1);
    if (!row) throw new NotFoundException("Pointage introuvable.");
    return row;
  }

  // Upsert applicatif en lot : une ligne par ouvrier+date+chantier. Si une
  // ligne active existe deja pour ce triplet, on la met a jour plutot que
  // d'en creer une nouvelle (pas de contrainte unique DB stricte).
  async bulkUpsertAttendance(projectId: number, input: BulkUpsertAttendanceDto, orgId: number, userId: number | undefined, scope: BatiproProjectScope) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const results: number[] = [];
    for (const entry of input.entries ?? []) {
      const [existing] = await this.db
        .select({ id: batiproAttendance.id })
        .from(batiproAttendance)
        .where(and(
          eq(batiproAttendance.projectId, projectId),
          eq(batiproAttendance.workerId, entry.worker_id),
          eq(batiproAttendance.attendanceDate, input.attendance_date),
          eq(batiproAttendance.organizationId, orgId),
          eq(batiproAttendance.isActive, 1),
        ))
        .limit(1);
      if (existing) {
        const patch: Partial<typeof batiproAttendance.$inferInsert> = {};
        if (entry.status !== undefined) patch.status = entry.status;
        if (entry.hours !== undefined) patch.hours = entry.hours !== null ? String(entry.hours) : null;
        if (entry.notes !== undefined) patch.notes = entry.notes || null;
        patch.recordedBy = userId ?? null;
        if (Object.keys(patch).length) await this.db.update(batiproAttendance).set(patch).where(eq(batiproAttendance.id, existing.id));
        results.push(existing.id);
        await this.publish("updateAttendance", ["attendance"], "updated", existing.id, orgId);
      } else {
        const [result] = await this.db.insert(batiproAttendance).values({
          organizationId: orgId,
          projectId,
          workerId: entry.worker_id,
          crewId: input.crew_id ?? null,
          attendanceDate: input.attendance_date,
          status: entry.status ?? "present",
          hours: entry.hours !== undefined && entry.hours !== null ? String(entry.hours) : null,
          notes: entry.notes ?? null,
          recordedBy: userId ?? null,
        }).$returningId();
        const id = Number(result.id);
        results.push(id);
        await this.publish("createAttendance", ["attendance"], "created", id, orgId);
      }
    }
    return this.listAttendance(projectId, orgId, scope, { date: input.attendance_date });
  }

  async updateAttendance(id: number, input: UpdateBatiproAttendanceDto, orgId: number) {
    await this.getAttendance(id, orgId);
    const patch: Partial<typeof batiproAttendance.$inferInsert> = {};
    if (input.status !== undefined) patch.status = input.status;
    if (input.hours !== undefined) patch.hours = input.hours !== null ? String(input.hours) : null;
    if (input.notes !== undefined) patch.notes = input.notes || null;
    if (Object.keys(patch).length) await this.db.update(batiproAttendance).set(patch).where(eq(batiproAttendance.id, id));
    await this.publish("updateAttendance", ["attendance"], "updated", id, orgId);
    return this.getAttendance(id, orgId);
  }

  async deleteAttendance(id: number, orgId: number) {
    await this.getAttendance(id, orgId);
    await this.db.update(batiproAttendance).set({ isActive: 0 }).where(and(eq(batiproAttendance.id, id), eq(batiproAttendance.organizationId, orgId)));
    await this.publish("deleteAttendance", ["attendance"], "deleted", id, orgId);
    return { message: "Pointage supprime." };
  }

  // ── Scan OCR devis/BC fournisseur (pre-remplissage du formulaire de creation) ──
  // Upload le fichier (image ou PDF) comme photo source_document, tente l'OCR
  // si c'est une image, puis parse le texte en best-effort. N'ecrit JAMAIS dans
  // batipro_documents : c'est une simple extraction, la creation reste un appel
  // separe (POST documents) avec sourcePhotoId optionnel pour relier les deux.
  async scanSupplierDocument(projectId: number, file: any, orgId: number, userId: number | undefined, scope: BatiproProjectScope) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const stored = await this.objectStorage.putDocument(file, `batipro/ocr-scans/${orgId}/${projectId}`);
    const [result] = await this.db.insert(batiproSitePhotos).values({
      organizationId: orgId,
      projectId,
      fileKey: stored.objectKey,
      fileFormat: stored.mimeType.split("/")[1] || null,
      fileSize: stored.sizeBytes,
      uploadedBy: userId ?? null,
      kind: "source_document",
      isActive: 1,
    }).$returningId();
    const photoId = Number(result.id);
    await this.publish("createSitePhoto", ["photos"], "created", photoId, orgId);

    const isImage = ["image/jpeg", "image/png", "image/webp"].includes(stored.mimeType);
    if (!isImage) {
      return {
        photoId,
        rawText: "",
        message: "PDF non supporté en v1, utilisez une image",
        parsed: { supplierName: undefined, documentNumber: undefined, date: undefined, totalHt: undefined, totalTtc: undefined, lines: [] },
      };
    }

    const rawText = await this.ocr.extractText(file.buffer, stored.mimeType);
    const parsed = parseSupplierDocument(rawText);
    return { photoId, rawText, parsed };
  }

  // ── Notifications in-app (recalculees a la lecture, pas de cron) ─────────
  // evaluateNotifications recalcule 3 conditions a partir des donnees existantes
  // (lecture seule metier) et synchronise la table batipro_notifications :
  //   - condition vraie sans notif active du meme (type, entityType, entityId) => cree
  //   - condition vraie avec notif active existante => laisse telle quelle (pas de doublon)
  //   - condition plus vraie mais notif active existante => soft dismiss (isActive=0)
  async evaluateNotifications(orgId: number) {
    const today = sql`CURDATE()`;

    // 1) Taches en retard : date prevue < aujourd hui ET statut != termine.
    const overdueTasks = await this.db
      .select()
      .from(batiproTasks)
      .where(
        and(
          eq(batiproTasks.organizationId, orgId),
          eq(batiproTasks.isActive, 1),
          sql`${batiproTasks.taskDate} IS NOT NULL`,
          sql`${batiproTasks.taskDate} < ${today}`,
          ne(batiproTasks.status, "Termine"),
          ne(batiproTasks.status, "Terminé"),
        ),
      );

    // 2) Factures en attente : type=invoice, statut=sent (emise, non reglee/validee).
    const pendingInvoices = await this.db
      .select()
      .from(batiproDocuments)
      .where(
        and(
          eq(batiproDocuments.organizationId, orgId),
          eq(batiproDocuments.isActive, 1),
          eq(batiproDocuments.type, "invoice"),
          eq(batiproDocuments.status, "sent"),
        ),
      );

    // 3) Depassement budget chantier : spent > budget (montants > 0).
    const overspentProjects = await this.db
      .select()
      .from(batiproProjects)
      .where(
        and(
          eq(batiproProjects.organizationId, orgId),
          eq(batiproProjects.isActive, 1),
          sql`${batiproProjects.budget} > 0`,
          sql`${batiproProjects.spent} > ${batiproProjects.budget}`,
        ),
      );

    type Desired = {
      type: string;
      severity: string;
      title: string;
      message: string;
      entityType: string;
      entityId: number;
      projectId: number | null;
    };
    const desired: Desired[] = [];

    for (const task of overdueTasks) {
      desired.push({
        type: "task_overdue",
        severity: "warning",
        title: "Tache en retard",
        message: `La tache "${task.label}" a depasse sa date prevue.`.slice(0, 500),
        entityType: "task",
        entityId: Number(task.id),
        projectId: task.projectId != null ? Number(task.projectId) : null,
      });
    }
    for (const doc of pendingInvoices) {
      desired.push({
        type: "invoice_pending",
        severity: "info",
        title: "Facture en attente",
        message: `La facture ${doc.number ?? doc.id} est en attente de validation.`.slice(0, 500),
        entityType: "document",
        entityId: Number(doc.id),
        projectId: doc.projectId != null ? Number(doc.projectId) : null,
      });
    }
    for (const project of overspentProjects) {
      desired.push({
        type: "budget_exceeded",
        severity: "critical",
        title: "Budget depasse",
        message: `Le chantier "${project.name}" a depasse son budget.`.slice(0, 500),
        entityType: "project",
        entityId: Number(project.id),
        projectId: Number(project.id),
      });
    }

    // Notifications actuellement actives pour l org (toutes des 3 types geres).
    const existing = await this.db
      .select()
      .from(batiproNotifications)
      .where(
        and(
          eq(batiproNotifications.organizationId, orgId),
          eq(batiproNotifications.isActive, 1),
          inArray(batiproNotifications.type, ["task_overdue", "invoice_pending", "budget_exceeded"]),
        ),
      );

    const keyOf = (type: string, entityType: string | null, entityId: number | null) =>
      `${type}::${entityType ?? ""}::${entityId ?? ""}`;
    const desiredKeys = new Set(desired.map((d) => keyOf(d.type, d.entityType, d.entityId)));
    const existingKeys = new Set(
      existing.map((e) => keyOf(e.type, e.entityType, e.entityId != null ? Number(e.entityId) : null)),
    );

    // Creations : condition vraie sans notif active existante.
    const toCreate = desired.filter((d) => !existingKeys.has(keyOf(d.type, d.entityType, d.entityId)));
    if (toCreate.length) {
      await this.db.insert(batiproNotifications).values(
        toCreate.map((d) => ({
          organizationId: orgId,
          projectId: d.projectId,
          type: d.type,
          severity: d.severity,
          title: d.title,
          message: d.message,
          entityType: d.entityType,
          entityId: d.entityId,
        })),
      );
    }

    // Soft dismiss auto : notif active dont la condition n est plus vraie.
    const toDismiss = existing.filter(
      (e) => !desiredKeys.has(keyOf(e.type, e.entityType, e.entityId != null ? Number(e.entityId) : null)),
    );
    if (toDismiss.length) {
      await this.db
        .update(batiproNotifications)
        .set({ isActive: 0 })
        .where(
          and(
            eq(batiproNotifications.organizationId, orgId),
            inArray(
              batiproNotifications.id,
              toDismiss.map((e) => Number(e.id)),
            ),
          ),
        );
    }
  }

  async listNotifications(orgId: number, unreadOnly = false) {
    await this.evaluateNotifications(orgId);
    const filters = [eq(batiproNotifications.organizationId, orgId), eq(batiproNotifications.isActive, 1)];
    if (unreadOnly) filters.push(eq(batiproNotifications.isRead, 0));
    return this.db
      .select()
      .from(batiproNotifications)
      .where(and(...filters))
      .orderBy(desc(batiproNotifications.createdAt), desc(batiproNotifications.id));
  }

  private async getNotification(id: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproNotifications)
      .where(
        and(
          eq(batiproNotifications.id, id),
          eq(batiproNotifications.organizationId, orgId),
          eq(batiproNotifications.isActive, 1),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundException("Notification introuvable.");
    return row;
  }

  async markNotificationRead(id: number, orgId: number) {
    await this.getNotification(id, orgId);
    await this.db
      .update(batiproNotifications)
      .set({ isRead: 1, readAt: new Date() })
      .where(and(eq(batiproNotifications.id, id), eq(batiproNotifications.organizationId, orgId)));
    await this.publish("notification", ["notifications"], "updated", id, orgId);
    return this.getNotification(id, orgId);
  }

  async markAllNotificationsRead(orgId: number) {
    await this.db
      .update(batiproNotifications)
      .set({ isRead: 1, readAt: new Date() })
      .where(
        and(
          eq(batiproNotifications.organizationId, orgId),
          eq(batiproNotifications.isActive, 1),
          eq(batiproNotifications.isRead, 0),
        ),
      );
    await this.publish("notification", ["notifications"], "updated", "all", orgId);
    return { message: "Notifications marquees comme lues." };
  }

  async dismissNotification(id: number, orgId: number) {
    await this.getNotification(id, orgId);
    await this.db
      .update(batiproNotifications)
      .set({ isActive: 0 })
      .where(and(eq(batiproNotifications.id, id), eq(batiproNotifications.organizationId, orgId)));
    await this.publish("notification", ["notifications"], "deleted", id, orgId);
    return { message: "Notification supprimee." };
  }

  // ── Fonds du chantier (apports proprietaire/associe) ─────────────────────
  // Chaque versement est comptabilise (DEBIT tresorerie selon payment_method /
  // CREDIT contrepartie selon funding_nature) via les regles du type
  // batipro_project_funding (migration 0323). sourceModule DEDIE
  // "batipro_funding" : le gate d'approbation est indexe sourceModule+relatedId,
  // "batipro" entrerait en collision avec les ids des documents.

  // Documents de depense (BC sortants + factures fournisseur) de plusieurs
  // chantiers, avec leur ventilation par devise. 2 requetes au total.
  private async loadSpendDocs(orgId: number, projectIds: number[]): Promise<Map<number, SpendDoc[]>> {
    const out = new Map<number, SpendDoc[]>();
    if (!projectIds.length) return out;
    const docs = await this.db
      .select({
        id: batiproDocuments.id,
        projectId: batiproDocuments.projectId,
        type: batiproDocuments.type,
        direction: batiproDocuments.direction,
        status: batiproDocuments.status,
        isActive: batiproDocuments.isActive,
        currencyId: batiproDocuments.currencyId,
        parentDocumentId: batiproDocuments.parentDocumentId,
        totalTtc: batiproDocuments.totalTtc,
        paidAmount: batiproDocuments.paidAmount,
        fxRate: batiproDocuments.fxRate,
        totalTtcProjectCcy: batiproDocuments.totalTtcProjectCcy,
        paidAmountProjectCcy: batiproDocuments.paidAmountProjectCcy,
      })
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        inArray(batiproDocuments.projectId, projectIds),
        eq(batiproDocuments.isActive, 1),
        or(
          and(inArray(batiproDocuments.type, ["purchase_order", "expense"]), eq(batiproDocuments.direction, "outbound")),
          and(eq(batiproDocuments.type, "invoice"), eq(batiproDocuments.direction, "inbound")),
        ),
      ));
    if (!docs.length) return out;
    const totals = await this.db
      .select({ documentId: batiproDocumentTotals.documentId, currencyId: batiproDocumentTotals.currencyId, totalTtc: batiproDocumentTotals.totalTtc })
      .from(batiproDocumentTotals)
      .where(and(
        eq(batiproDocumentTotals.organizationId, orgId),
        eq(batiproDocumentTotals.isActive, 1),
        inArray(batiproDocumentTotals.documentId, docs.map((d) => d.id)),
      ));
    const totalsByDoc = new Map<number, { currencyId: number; totalTtc: string }[]>();
    for (const t of totals) {
      const list = totalsByDoc.get(t.documentId) ?? [];
      list.push({ currencyId: t.currencyId, totalTtc: t.totalTtc });
      totalsByDoc.set(t.documentId, list);
    }
    for (const d of docs) {
      const list = out.get(d.projectId) ?? [];
      list.push({ ...d, status: d.status ?? null, parentDocumentId: d.parentDocumentId ?? null, totals: totalsByDoc.get(d.id) ?? [] });
      out.set(d.projectId, list);
    }
    return out;
  }

  // Decaisse reel d'un chantier DANS SA DEVISE : definition unique (cf.
  // funds.util disbursedCentsByCurrency), utilisee par projects(),
  // projectBudgetSummary() et la synthese des fonds.
  private projectCostActual(docs: SpendDoc[], projectCurrencyId: number | null) {
    // Decaisse en devise chantier + contre-valeur (taux de reglement) des
    // reglements faits en autre devise.
    return fromCents((disbursedCentsByCurrency(docs, projectCurrencyId).get(projectCurrencyId) ?? 0) + convertedPaidCents(docs, projectCurrencyId));
  }

  private async loadFundRows(orgId: number, projectId: number) {
    return this.db
      .select({ amount: batiproProjectFunds.amount, currencyId: batiproProjectFunds.currencyId, isActive: batiproProjectFunds.isActive })
      .from(batiproProjectFunds)
      .where(and(
        eq(batiproProjectFunds.organizationId, orgId),
        eq(batiproProjectFunds.projectId, projectId),
        eq(batiproProjectFunds.isActive, 1),
      ));
  }

  private async currencyCodeMap() {
    const rows = await this.db.select({ id: currencies.id, code: currencies.currencyCode }).from(currencies);
    return new Map<number, string | null>(rows.map((c) => [c.id, c.code ?? null] as const));
  }

  // Devise existante ET exploitable (pas de devise fantome a code NULL/vide ni soft-deletee).
  private async findActiveCurrency(currencyId: number) {
    const [row] = await this.db
      .select({ id: currencies.id, currencyCode: currencies.currencyCode })
      .from(currencies)
      .where(and(eq(currencies.id, currencyId), eq(currencies.status, "true")))
      .limit(1);
    return row && row.currencyCode && row.currencyCode.trim() ? row : null;
  }

  private async getFundRow(fundId: number, orgId: number) {
    const [row] = await this.db
      .select()
      .from(batiproProjectFunds)
      .where(and(eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId)))
      .limit(1);
    return row ?? null;
  }

  // Ecriture comptabilisee APRES approbation (gate) : son id n'est pas reporte
  // sur le versement, on la retrouve par la cle d'idempotence.
  private async findPostedFundingEntryId(fundId: number, orgId: number) {
    const [row] = await this.db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(eq(journalEntries.organizationId, orgId), eq(journalEntries.idempotencyKey, `batipro:funding:${fundId}`)))
      .limit(1);
    return row?.id ? Number(row.id) : null;
  }

  // Le ledger ne previent pas BatiPro quand une ecriture en attente est approuvee :
  // on rattrape ici (1 requete) les versements "pending" dont l'ecriture existe
  // desormais, en base et dans les lignes renvoyees.
  private async syncApprovedFundingEntries(rows: Array<typeof batiproProjectFunds.$inferSelect>, orgId: number) {
    const pending = rows.filter((r) => r.isActive === 1 && r.ledgerStatus === "pending" && !r.ledgerEntryId);
    if (!pending.length) return;
    const entries = await this.db
      .select({ id: journalEntries.id, key: journalEntries.idempotencyKey })
      .from(journalEntries)
      .where(and(
        eq(journalEntries.organizationId, orgId),
        inArray(journalEntries.idempotencyKey, pending.map((r) => `batipro:funding:${r.id}`)),
      ));
    const byKey = new Map(entries.map((e) => [e.key, Number(e.id)]));
    for (const row of pending) {
      const entryId = byKey.get(`batipro:funding:${row.id}`);
      if (!entryId) continue;
      await this.db.update(batiproProjectFunds)
        .set({ ledgerEntryId: entryId, ledgerStatus: "posted" })
        .where(and(eq(batiproProjectFunds.id, row.id), eq(batiproProjectFunds.organizationId, orgId)));
      row.ledgerEntryId = entryId;
      row.ledgerStatus = "posted";
    }
  }

  private mapFund(row: typeof batiproProjectFunds.$inferSelect & { currencyCode?: string | null }) {
    return {
      id: row.id,
      project_id: row.projectId,
      received_at: row.receivedAt,
      amount: Number(row.amount),
      currency_id: row.currencyId,
      currency_code: row.currencyCode ?? null,
      contributor_kind: row.contributorKind,
      contributor_name: row.contributorName ?? null,
      contributor_phone: row.contributorPhone ?? null,
      funding_nature: row.fundingNature,
      payment_method: row.paymentMethod,
      reference: row.reference ?? null,
      notes: row.notes ?? null,
      has_attachment: !!row.attachedFileKey,
      attached_file_format: row.attachedFileFormat ?? null,
      attached_file_size: row.attachedFileSize ?? null,
      ledger_entry_id: row.ledgerEntryId ?? null,
      ledger_status: row.ledgerStatus,
      reversal_entry_id: row.reversalEntryId ?? null,
      is_active: row.isActive,
      status: row.isActive === 1 ? "active" : "cancelled",
      cancelled_at: row.cancelledAt ?? null,
      cancelled_by: row.cancelledBy ?? null,
      cancel_reason: row.cancelReason ?? null,
      created_by: row.createdBy ?? null,
      created_at: row.createdAt,
    };
  }

  private async getProjectFund(fundId: number, orgId: number) {
    const [row] = await this.db
      .select({ ...getTableColumns(batiproProjectFunds), currencyCode: currencies.currencyCode })
      .from(batiproProjectFunds)
      .leftJoin(currencies, eq(currencies.id, batiproProjectFunds.currencyId))
      .where(and(eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId)))
      .limit(1);
    if (!row) throw new NotFoundException("Versement introuvable.");
    return this.mapFund(row);
  }

  // Liste des versements (actifs ET annules, pour l'historique) + synthese par
  // devise (actifs seulement). Jamais d'addition inter-devises.
  async listProjectFunds(projectId: number, orgId: number, scope: BatiproProjectScope) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const project = await this.getProject(projectId, orgId);
    const rows = await this.db
      .select({ ...getTableColumns(batiproProjectFunds), currencyCode: currencies.currencyCode })
      .from(batiproProjectFunds)
      .leftJoin(currencies, eq(currencies.id, batiproProjectFunds.currencyId))
      .where(and(eq(batiproProjectFunds.organizationId, orgId), eq(batiproProjectFunds.projectId, projectId)))
      .orderBy(desc(batiproProjectFunds.receivedAt), desc(batiproProjectFunds.id));
    await this.syncApprovedFundingEntries(rows, orgId);
    const spendDocs = (await this.loadSpendDocs(orgId, [projectId])).get(projectId) ?? [];
    const summary = buildFundsSummary(rows, spendDocs, project.currencyId ?? null, await this.currencyCodeMap());
    const account = await this.projectAccountSummary(projectId, orgId, project.fundAccountId);
    return { funds: rows.map((r) => this.mapFund(r)), summary_by_currency: summary, account };
  }

  // Releve des transactions du chantier (lecture seule). Solde final == funds_available
  // (meme definition recu/decaisse, cf. statement.util).
  async buildProjectStatement(projectId: number, orgId: number, filter: StatementFilter, scope: BatiproProjectScope = "all") {
    await this.assertProjectInScope(projectId, orgId, scope);
    const project = await this.getProject(projectId, orgId);
    const day = (v: unknown) => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : "");
    const fundRows = await this.db
      .select()
      .from(batiproProjectFunds)
      .where(and(eq(batiproProjectFunds.organizationId, orgId), eq(batiproProjectFunds.projectId, projectId)));
    const docs = await this.db
      .select({
        id: batiproDocuments.id, type: batiproDocuments.type, direction: batiproDocuments.direction, number: batiproDocuments.number,
        status: batiproDocuments.status, currencyId: batiproDocuments.currencyId, paidAmount: batiproDocuments.paidAmount,
        fxRate: batiproDocuments.fxRate, paidAmountProjectCcy: batiproDocuments.paidAmountProjectCcy,
        issueDate: batiproDocuments.issueDate, updatedAt: batiproDocuments.updatedAt, paymentEntryId: batiproDocuments.paymentLedgerEntryId,
        subcontractorId: batiproDocuments.subcontractorId,
      })
      .from(batiproDocuments)
      .where(and(
        eq(batiproDocuments.organizationId, orgId),
        eq(batiproDocuments.projectId, projectId),
        eq(batiproDocuments.isActive, 1),
        ne(batiproDocuments.status, "cancelled"),
        or(
          and(inArray(batiproDocuments.type, ["purchase_order", "expense"]), eq(batiproDocuments.direction, "outbound")),
          and(eq(batiproDocuments.type, "invoice"), inArray(batiproDocuments.direction, ["inbound", "outbound"])),
        ),
      ));
    const paidDocs = docs.filter((d) => toCents(d.paidAmount) > 0);
    const ids = paidDocs.map((d) => d.id);
    const lines = ids.length
      ? await this.db
          .select({ documentId: batiproDocumentLines.documentId, lineTtc: batiproDocumentLines.lineTtc, lineType: batiproDocumentLines.lineType, serviceCategory: batiproDocumentLines.serviceCategory, designation: batiproDocumentLines.designation })
          .from(batiproDocumentLines)
          .where(and(eq(batiproDocumentLines.organizationId, orgId), eq(batiproDocumentLines.isActive, 1), inArray(batiproDocumentLines.documentId, ids)))
      : [];
    const entryIds = paidDocs.map((d) => d.paymentEntryId).filter((v): v is number => v != null);
    const entries = entryIds.length
      ? await this.db
          .select({ id: journalEntries.id, date: journalEntries.date })
          .from(journalEntries)
          .where(and(eq(journalEntries.organizationId, orgId), inArray(journalEntries.id, entryIds)))
      : [];
    const entryDate = new Map(entries.map((e) => [Number(e.id), day(e.date)] as const));
    const pendingRows = ids.length
      ? await this.db
          .select({ relatedId: ledgerPendingEntries.relatedId, payload: ledgerPendingEntries.payload })
          .from(ledgerPendingEntries)
          .where(and(
            eq(ledgerPendingEntries.organizationId, orgId),
            eq(ledgerPendingEntries.sourceModule, "batipro"),
            eq(ledgerPendingEntries.status, "pending"),
            inArray(ledgerPendingEntries.relatedId, ids.map(String)),
          ))
      : [];
    const pendingByDoc = new Map<number, number>();
    for (const r of pendingRows) {
      const p = r.payload as any;
      if (!/^batipro_supplier_(advance|payment)$/.test(String(p?.type ?? ""))) continue;
      pendingByDoc.set(Number(r.relatedId), (pendingByDoc.get(Number(r.relatedId)) ?? 0) + toCents(Number(p?.amountsByRole?.cash ?? 0)));
    }
    const linesByDoc = new Map<number, typeof lines>();
    for (const l of lines) linesByDoc.set(l.documentId, [...(linesByDoc.get(l.documentId) ?? []), l]);

    // Honoraires dus (somme des blocs actifs, devise chantier) : sert au « solde honoraires » apres chaque ligne.
    const budgetSummary: any = await this.projectBudgetSummary(projectId, orgId);
    const feeList = ((budgetSummary?.fees ?? []) as any[]).filter((f) => f.mode && f.mode !== "none");
    const feesDue = feeList.length ? feeList.reduce((t, f) => t + Number(f.due || 0), 0) : null;
    const feeSubCurrency = new Map(feeList.map((f) => [Number(f.subcontractor_id), f.currency_id ?? project.currencyId ?? null] as const));
    const statementDocs: StatementDoc[] = paidDocs.map((d) => ({
      feePayment: !(d.type === "invoice") && d.subcontractorId != null && feeSubCurrency.has(Number(d.subcontractorId))
        && feeSubCurrency.get(Number(d.subcontractorId)) === (d.currencyId ?? project.currencyId ?? null),
      id: d.id,
      kind: d.type === "invoice" && d.direction === "outbound" ? "client_invoice" : "expense_doc",
      number: d.number,
      type: d.type,
      status: d.status,
      currencyId: d.currencyId,
      paidAmount: d.paidAmount,
      fxRate: d.fxRate,
      paidAmountProjectCcy: d.paidAmountProjectCcy,
      paidDate: (d.paymentEntryId != null ? entryDate.get(Number(d.paymentEntryId)) : "") || day(d.issueDate) || day(d.updatedAt),
      nature: dominantNature(linesByDoc.get(d.id) ?? []),
      description: docDescription(linesByDoc.get(d.id) ?? []),
      pendingCents: pendingByDoc.get(d.id) ?? 0,
    }));

    const result = buildStatement({
      projectCurrencyId: project.currencyId ?? null,
      currencyCodeById: await this.currencyCodeMap(),
      funds: fundRows.map((f) => ({
        id: f.id, receivedAt: day(f.receivedAt), amount: f.amount, currencyId: f.currencyId, isActive: f.isActive,
        cancelledAt: day(f.cancelledAt) || null, contributorName: f.contributorName, reference: f.reference,
      })),
      docs: statementDocs,
      feesDue,
    }, filter);
    const account = await this.projectAccountSummary(projectId, orgId, project.fundAccountId);
    return { project_id: projectId, ...result, account, fees_due: feesDue };
  }

  async createProjectFund(projectId: number, input: CreateBatiproFundDto, orgId: number, userId: number | undefined, scope: BatiproProjectScope) {
    await this.assertProjectInScope(projectId, orgId, scope);
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || !(amount > 0)) throw new BadRequestException("Le montant doit etre strictement positif.");
    if (!hasAtMostTwoDecimals(amount)) throw new BadRequestException("Le montant doit avoir au plus 2 decimales.");
    const currency = await this.findActiveCurrency(Number(input.currency_id));
    if (!currency) throw new BadRequestException("Devise inconnue.");
    const fundingNature = input.funding_nature ?? "client_advance";
    const receivedAt = String(input.received_at).slice(0, 10);
    // Pas de versement date dans le futur (marge +2 h : RDC en UTC+1 / UTC+2).
    const todayRdc = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
    if (receivedAt > todayRdc) throw new BadRequestException("La date de reception ne peut pas etre dans le futur.");
    const amountStr = amount.toFixed(2);
    const project = await this.getProject(projectId, orgId);

    const [inserted] = await this.db.insert(batiproProjectFunds).values({
      organizationId: orgId,
      projectId,
      receivedAt,
      amount: amountStr,
      currencyId: currency.id,
      contributorKind: input.contributor_kind,
      contributorName: input.contributor_name?.trim() || null,
      contributorPhone: input.contributor_phone?.trim() || null,
      fundingNature,
      paymentMethod: input.payment_method,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      ledgerStatus: "posted",
      createdBy: userId ?? null,
    }).$returningId();
    const fundId = Number(inserted.id);

    let result: { id: number; deferred?: boolean };
    try {
      const analyticProjectId = await this.resolveAnalyticProjectId(projectId, orgId);
      // Compte reserve du chantier : l'apport y est credite a la place de la caisse generale (Debit compte
      // chantier / Credit Avances clients ou Compte courant associe). Un transfert depuis une caisse existante
      // remplace la contrepartie (apport) par ce compte de tresorerie.
      const accountOverrides: Record<string, number> = {};
      const fundAccountId = await this.ensureProjectAccount(projectId, orgId);
      accountOverrides[input.payment_method] = fundAccountId;
      if (input.source_treasury_account_id != null) {
        const sourceId = Number(input.source_treasury_account_id);
        if (!this.treasuryService || !(await this.treasuryService.isTreasuryAccount(orgId, sourceId))) {
          throw new BadRequestException("Compte de tresorerie source inconnu pour cette organisation.");
        }
        if (fundAccountId === sourceId) throw new BadRequestException("La caisse source et la caisse de destination doivent etre differentes.");
        accountOverrides[fundingNature] = sourceId;
      }
      result = await this.ledger.postByRules(
        {
          type: "batipro_project_funding",
          date: receivedAt,
          reference: (input.reference?.trim() || `FONDS-${fundId}`).slice(0, 64),
          particulars: `Apport fonds chantier ${project.code || project.name || projectId}`.slice(0, 255),
          sourceModule: "batipro_funding",
          relatedId: String(fundId),
          idempotencyKey: `batipro:funding:${fundId}`,
          currencyId: currency.id,
          amountsByRole: { [input.payment_method]: Number(amountStr), [fundingNature]: Number(amountStr) },
          dimensions: { projectId: analyticProjectId },
          accountOverrides,
        },
        orgId,
        userId,
      );
    } catch (err) {
      // Compensation : pas de versement actif sans ecriture comptable en face.
      try {
        await this.db.update(batiproProjectFunds)
          .set({ isActive: 0, cancelledAt: new Date(), cancelReason: "Echec de comptabilisation" })
          .where(and(eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId)));
      } catch (compensationError) {
        console.error("[BatiPro] compensation versement echouee:", fundId, compensationError instanceof Error ? compensationError.message : String(compensationError));
      }
      throw err;
    }

    const deferred = (result as { deferred?: boolean }).deferred === true;
    await this.db.update(batiproProjectFunds)
      .set({ ledgerEntryId: !deferred && result.id > 0 ? result.id : null, ledgerStatus: deferred ? "pending" : "posted" })
      .where(and(eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId)));

    await this.publish("createProjectFund", ["funds"], "created", fundId, orgId);
    return this.getProjectFund(fundId, orgId);
  }

  async cancelProjectFund(fundId: number, reason: string, orgId: number, userId: number | undefined, scope: BatiproProjectScope) {
    const fund = await this.getFundRow(fundId, orgId);
    if (!fund) throw new NotFoundException("Versement introuvable.");
    await this.assertProjectInScope(fund.projectId, orgId, scope);
    if (fund.isActive !== 1 || fund.cancelledAt) throw new BadRequestException("Ce versement est deja annule.");
    const motif = String(reason ?? "").trim();
    if (motif.length < 3) throw new BadRequestException("Un motif d'annulation (3 caracteres minimum) est obligatoire.");

    // Reserve la ligne AVANT de contre-passer : deux annulations simultanees ne
    // doivent jamais produire deux contre-passations (reverse n'est pas atomique).
    const claim = await this.db.update(batiproProjectFunds)
      .set({ cancelledAt: new Date() })
      .where(and(
        eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId),
        eq(batiproProjectFunds.isActive, 1), isNull(batiproProjectFunds.cancelledAt),
      ));
    const claimHeader = (Array.isArray(claim) ? claim[0] : claim) as { affectedRows?: number } | undefined;
    if (Number(claimHeader?.affectedRows ?? 0) === 0) throw new ConflictException("Annulation deja en cours ou effectuee.");
    const release = () => this.db.update(batiproProjectFunds).set({ cancelledAt: null })
      .where(and(eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId), eq(batiproProjectFunds.isActive, 1)));

    let reversalEntryId: number | null = null;
    try {
      let entryId = fund.ledgerEntryId ? Number(fund.ledgerEntryId) : null;
      if (!entryId) entryId = await this.findPostedFundingEntryId(fundId, orgId);
      if (entryId) {
        try {
          // particulars de la contre-passation = "Contre-passation de #id - <motif>" (255 max).
          const res = await this.ledger.reverse(entryId, `Annulation fonds chantier #${fundId} : ${motif}`.slice(0, 200), orgId, userId);
          reversalEntryId = res.reversalEntryId ?? null;
        } catch (err) {
          // Seul "deja contre-passee" est tolere. Une periode cloturee leve AUSSI une
          // ConflictException : elle doit bloquer l'annulation (pas de fonds fantome).
          const alreadyReversed = err instanceof ConflictException && /contre-pass/i.test(err.message);
          if (!alreadyReversed) throw err;
          // Garde la trace de la contre-passation existante.
          const [orig] = await this.db.select({ reversedById: journalEntries.reversedById }).from(journalEntries)
            .where(and(eq(journalEntries.id, entryId), eq(journalEntries.organizationId, orgId))).limit(1);
          reversalEntryId = orig?.reversedById ? Number(orig.reversedById) : null;
        }
      } else {
        // Ecriture encore en attente d'approbation : on l'annule pour qu'elle ne soit jamais comptabilisee.
        const res = await this.db.update(ledgerPendingEntries)
          .set({ status: "cancelled" })
          .where(and(
            eq(ledgerPendingEntries.organizationId, orgId),
            eq(ledgerPendingEntries.sourceModule, "batipro_funding"),
            eq(ledgerPendingEntries.relatedId, String(fundId)),
            eq(ledgerPendingEntries.status, "pending"),
          ));
        const header = (Array.isArray(res) ? res[0] : res) as { affectedRows?: number } | undefined;
        // 0 ligne en attente : l'ecriture a pu etre approuvee entre-temps -> ne pas annuler a l'aveugle.
        if (fund.ledgerStatus === "pending" && Number(header?.affectedRows ?? 0) === 0) {
          throw new ConflictException("L'ecriture comptable vient d'etre approuvee : reessayez l'annulation.");
        }
      }
    } catch (err) {
      await release();
      throw err;
    }

    await this.db.update(batiproProjectFunds)
      .set({ isActive: 0, cancelledBy: userId ?? null, cancelReason: motif.slice(0, 255), reversalEntryId })
      .where(and(eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId), eq(batiproProjectFunds.isActive, 1)));
    await this.publish("cancelProjectFund", ["funds"], "updated", fundId, orgId);
    return this.getProjectFund(fundId, orgId);
  }

  async attachFundFile(fundId: number, file: any, orgId: number, scope: BatiproProjectScope) {
    const fund = await this.getFundRow(fundId, orgId);
    if (!fund) throw new NotFoundException("Versement introuvable.");
    await this.assertProjectInScope(fund.projectId, orgId, scope);
    if (fund.isActive !== 1) throw new BadRequestException("Versement annule : piece jointe non modifiable.");
    const stored = await this.objectStorage.putDocument(file, `batipro/funds/${orgId}/${fundId}`);
    await this.db.update(batiproProjectFunds).set({
      attachedFileKey: stored.objectKey,
      attachedFileFormat: stored.mimeType === "application/pdf" ? "pdf" : (stored.mimeType.split("/")[1] || null),
      attachedFileSize: stored.sizeBytes,
    }).where(and(eq(batiproProjectFunds.id, fundId), eq(batiproProjectFunds.organizationId, orgId)));
    // Ancien fichier supprime APRES la mise a jour (jamais de lien vers un fichier efface).
    if (fund.attachedFileKey && fund.attachedFileKey !== stored.objectKey) {
      try { await this.objectStorage.deleteObject(fund.attachedFileKey); } catch { /* best-effort */ }
    }
    await this.publish("attachFundFile", ["funds"], "updated", fundId, orgId);
    return this.getProjectFund(fundId, orgId);
  }

  async fundAttachmentFile(fundId: number, orgId: number, scope: BatiproProjectScope) {
    const fund = await this.getFundRow(fundId, orgId);
    if (!fund) throw new NotFoundException("Versement introuvable.");
    await this.assertProjectInScope(fund.projectId, orgId, scope);
    if (!fund.attachedFileKey) throw new NotFoundException("Aucun fichier attache.");
    const object = await this.objectStorage.getObject(fund.attachedFileKey);
    return { ...object, mimeType: object.contentType };
  }

  private async publish(kind: string, tables: string[], action: "created" | "updated" | "deleted", entityId: number | string, orgId: number) {
    try {
      await this.realtime.publishDataUpdated({
        entity: "batipro",
        action,
        entityId,
        scope: { module: "batipro", tenantId: orgId },
        permissions: ["readAll-batipro"],
        tags: ["batipro", kind, ...tables],
      });
    } catch (error) {
      console.warn("[BatiPro] realtime publish failed:", error instanceof Error ? error.message : String(error));
    }
  }
}
