import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from "@nestjs/swagger";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { CurrentRoleId } from "../auth/decorators/current-role-id.decorator";
import { CurrentUserId } from "../auth/decorators/current-user-id.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import {
  ApprovalRequirementDto,
  CreateExchangeDto,
  CreateJournalEntryDto,
  CreatePeriodDto,
  PostByRulesDto,
  ReverseEntryDto,
  SetTreasuryRouteDto,
  TreasuryContributionDto,
  TreasuryTransferDto,
} from "./dto/ledger.dto";
import { EntryDetailService } from "./entry-detail.service";
import { ExchangeService } from "./exchange.service";
import { LedgerService } from "./ledger.service";
import { ManualApprovalService } from "./manual-approval.service";
import { TreasuryService } from "./treasury.service";

@ApiTags("ledger")
@Controller("ledger")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class LedgerController {
  constructor(
    private readonly ledger: LedgerService,
    private readonly exchange: ExchangeService,
    private readonly treasury: TreasuryService,
    private readonly entryDetail: EntryDetailService,
    private readonly manualApproval: ManualApprovalService,
  ) {}

  @ApiOperation({ summary: "Comptabilise une ecriture en partie double" })
  @ApiCreatedResponse({ description: "Ecriture creee" })
  @Permissions("create-transaction")
  @Post()
  create(
    @Body() body: CreateJournalEntryDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.ledger.post(body, orgId, userId);
  }

  @ApiOperation({ summary: "Saisit une ecriture SOUMISE A APPROBATION (en attente, comptabilisee a l'approbation finale)" })
  @ApiCreatedResponse({ description: "Ecriture en attente + instance d'approbation" })
  @Permissions("create-transaction")
  @Post("submit-for-approval")
  submitForApproval(
    @Body() body: CreateJournalEntryDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.manualApproval.submit(body, orgId, userId);
  }

  @ApiOperation({ summary: "Comptabilise via regles parametrables (transaction_type_rules)" })
  @ApiCreatedResponse({ description: "Ecriture creee" })
  @Permissions("create-transaction")
  @Post("by-rules")
  createByRules(
    @Body() body: PostByRulesDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.ledger.postByRules(body, orgId, userId);
  }

  @ApiOperation({ summary: "Liste les types de transaction (regles SIFA multi-lignes), groupes" })
  @Permissions("readAll-transaction")
  @Get("type-rules")
  listTypeRules(@CurrentOrg() orgId: number) {
    return this.ledger.listTypeRules(orgId);
  }

  @ApiOperation({ summary: "Cree ou remplace un type de transaction (lignes-regles)" })
  @Permissions("create-transaction")
  @Post("type-rules")
  saveType(
    @Body() body: { type: string; lines: Array<{ role: string; accountId: number; side: string; formula?: string }> },
    @CurrentOrg() orgId: number,
  ) {
    return this.ledger.saveType(body, orgId);
  }

  @ApiOperation({ summary: "Desactive un type de transaction" })
  @ApiParam({ name: "type", type: String })
  @Permissions("delete-transaction")
  @Post("type-rules/:type/delete")
  deleteType(@Param("type") type: string, @CurrentOrg() orgId: number) {
    return this.ledger.deleteType(type, orgId);
  }

  @ApiOperation({ summary: "Reprise des transactions plates vers le grand livre (dry-run par defaut)" })
  @Permissions("create-transaction")
  @Post("migrate-legacy")
  migrateLegacy(
    @Body() body: { dryRun?: boolean; limit?: number },
    @CurrentOrg() orgId: number,
  ) {
    // dryRun par defaut = true ; il faut explicitement { dryRun: false } pour ecrire.
    return this.ledger.migrateLegacyTransactions(orgId, {
      dryRun: body?.dryRun !== false,
      limit: body?.limit,
    });
  }

  @ApiOperation({ summary: "Liste des ecritures" })
  @ApiOkResponse({ description: "Ecritures" })
  @Permissions("readAll-transaction")
  @Get()
  findAll(
    @CurrentOrg() orgId: number,
    @CurrentRoleId() roleId: number,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
    @Query("q") q?: string,
    @Query("currencyCode") currencyCode?: string,
    @Query("sourceModule") sourceModule?: string,
    @Query("status") status?: string,
    @Query("minAmount") minAmount?: string,
    @Query("maxAmount") maxAmount?: string,
    @Query("paged") paged?: string,
  ) {
    const filter = {
      startDate,
      endDate,
      q: q || undefined,
      currencyCode: currencyCode || undefined,
      sourceModule: sourceModule || undefined,
      status: status || undefined,
      minAmount: minAmount != null && minAmount !== "" ? Number(minAmount) : undefined,
      maxAmount: maxAmount != null && maxAmount !== "" ? Number(maxAmount) : undefined,
    };
    return this.ledger.findAll(
      orgId,
      limit ? Number(limit) : 50,
      offset ? Number(offset) : 0,
      roleId,
      filter,
      paged === "1" || paged === "true",
    );
  }

  @ApiOperation({ summary: "Soldes par sous-compte (grand livre moderne)" })
  @ApiOkResponse({ description: "Soldes" })
  @Permissions("readAll-transaction")
  @Get("balances")
  balances(
    @CurrentOrg() orgId: number,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
  ) {
    return this.ledger.subAccountBalances(orgId, { startDate, endDate });
  }

  @ApiOperation({ summary: "Balance generale (trial balance) moderne" })
  @ApiOkResponse({ description: "Trial balance" })
  @Permissions("readAll-transaction")
  @Get("trial-balance")
  trialBalance(
    @CurrentOrg() orgId: number,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
  ) {
    return this.ledger.trialBalance(orgId, { startDate, endDate });
  }

  @ApiOperation({ summary: "Compte de resultat moderne (produits - charges)" })
  @ApiOkResponse({ description: "Income statement" })
  @Permissions("readAll-transaction")
  @Get("income-statement")
  incomeStatement(
    @CurrentOrg() orgId: number,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
  ) {
    return this.ledger.incomeStatement(orgId, { startDate, endDate });
  }

  @ApiOperation({ summary: "Bilan moderne (actif = passif + capitaux propres)" })
  @ApiOkResponse({ description: "Balance sheet" })
  @Permissions("readAll-transaction")
  @Get("balance-sheet")
  balanceSheet(
    @CurrentOrg() orgId: number,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
  ) {
    return this.ledger.balanceSheet(orgId, { startDate, endDate });
  }

  @ApiOperation({ summary: "Liste des modules exigeant une approbation avant comptabilisation" })
  @ApiOkResponse({ description: "Exigences d'approbation" })
  @Permissions("readAll-transaction")
  @Get("approval-requirements")
  listApprovalRequirements(@CurrentOrg() orgId: number) {
    return this.ledger.listApprovalRequirements(orgId);
  }

  @ApiOperation({ summary: "Active/configure l'exigence d'approbation d'un module" })
  @ApiCreatedResponse({ description: "Exigence configuree" })
  @Permissions("update-transaction")
  @Post("approval-requirements")
  setApprovalRequirement(@Body() body: ApprovalRequirementDto, @CurrentOrg() orgId: number) {
    return this.ledger.setApprovalRequirement(body, orgId);
  }

  @ApiOperation({ summary: "Liste des periodes comptables" })
  @ApiOkResponse({ description: "Periodes" })
  @Permissions("readAll-transaction")
  @Get("periods")
  listPeriods(@CurrentOrg() orgId: number) {
    return this.ledger.listPeriods(orgId);
  }

  @ApiOperation({ summary: "Cree une periode comptable" })
  @ApiCreatedResponse({ description: "Periode creee" })
  @Permissions("create-transaction")
  @Post("periods")
  createPeriod(@Body() body: CreatePeriodDto, @CurrentOrg() orgId: number) {
    return this.ledger.createPeriod(body, orgId);
  }

  @ApiOperation({ summary: "Cloture une periode comptable" })
  @ApiCreatedResponse({ description: "Periode cloturee" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("update-transaction")
  @Post("periods/:id/close")
  closePeriod(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.ledger.closePeriod(id, orgId);
  }

  @ApiOperation({ summary: "Rouvre une periode comptable" })
  @ApiCreatedResponse({ description: "Periode rouverte" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("update-transaction")
  @Post("periods/:id/reopen")
  reopenPeriod(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.ledger.reopenPeriod(id, orgId);
  }

  @ApiOperation({ summary: "Grand livre d'un compte (lignes + solde)" })
  @ApiOkResponse({ description: "Grand livre" })
  @ApiParam({ name: "accountId", type: Number })
  @Permissions("readAll-transaction")
  @Get("account/:accountId")
  ledgerForAccount(
    @Param("accountId", ParseIntPipe) accountId: number,
    @CurrentOrg() orgId: number,
    @CurrentRoleId() roleId: number,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
  ) {
    return this.ledger.ledgerForAccount(accountId, orgId, roleId, { startDate, endDate });
  }

  // ─── Tresorerie (sous-caisses par activite) ─────────────────────────────────
  // Place AVANT @Get(":id") sinon "/ledger/treasury-accounts" matcherait la route :id.

  @ApiOperation({ summary: "Comptes de tresorerie de l'org avec solde par devise" })
  @ApiOkResponse({ description: "Comptes de tresorerie" })
  @Permissions("readAll-transaction")
  @Get("treasury-accounts")
  treasuryAccounts(@CurrentOrg() orgId: number) {
    return this.treasury.listTreasuryAccounts(orgId);
  }

  @ApiOperation({ summary: "Routes de sous-caisse par module (actives et inactives)" })
  @ApiOkResponse({ description: "Routes" })
  @Permissions("readAll-transaction")
  @Get("treasury-routes")
  treasuryRoutes(@CurrentOrg() orgId: number) {
    return this.treasury.listRoutes(orgId);
  }

  @ApiOperation({ summary: "Definit (upsert) la sous-caisse especes d'un module" })
  @ApiOkResponse({ description: "Route enregistree" })
  @ApiParam({ name: "module", type: String })
  @Permissions("update-transaction")
  @Put("treasury-routes/:module")
  setTreasuryRoute(@Param("module") module: string, @Body() body: SetTreasuryRouteDto, @CurrentOrg() orgId: number) {
    return this.treasury.setRoute(module, body.accountId, orgId);
  }

  @ApiOperation({ summary: "Desactive (soft) la sous-caisse d'un module" })
  @ApiOkResponse({ description: "Route desactivee" })
  @ApiParam({ name: "module", type: String })
  @Permissions("update-transaction")
  @Delete("treasury-routes/:module")
  clearTreasuryRoute(@Param("module") module: string, @CurrentOrg() orgId: number) {
    return this.treasury.clearRoute(module, orgId);
  }

  @ApiOperation({ summary: "Transfert entre deux comptes de tresorerie (une devise par operation)" })
  @ApiCreatedResponse({ description: "Transfert comptabilise" })
  @Permissions("create-transaction")
  @Post("treasury-transfer")
  treasuryTransfer(@Body() body: TreasuryTransferDto, @CurrentOrg() orgId: number, @CurrentUserId() userId: number) {
    return this.treasury.transfer(body, orgId, userId);
  }

  @ApiOperation({ summary: "Annule un transfert ou un apport de tresorerie (contre-passation)" })
  @ApiCreatedResponse({ description: "Contre-passation creee" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("update-transaction")
  @Post("treasury-transfer/:id/cancel")
  treasuryTransferCancel(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: ReverseEntryDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.treasury.cancel(id, body.reason, orgId, userId);
  }

  @ApiOperation({ summary: "Apport en compte courant associe : debit tresorerie / credit Compte courant associe" })
  @ApiCreatedResponse({ description: "Apport comptabilise" })
  @Permissions("create-transaction")
  @Post("treasury-contribution")
  treasuryContribution(@Body() body: TreasuryContributionDto, @CurrentOrg() orgId: number, @CurrentUserId() userId: number) {
    return this.treasury.contribute(body, orgId, userId);
  }

  // ─── Echange de devise (modele bancaire) ────────────────────────────────────
  // Place AVANT @Get(":id") sinon "/ledger/exchanges" matcherait la route :id.

  @ApiOperation({ summary: "Enregistre un echange de devise (vrais montants des deux cotes + taux reel)" })
  @ApiCreatedResponse({ description: "Echange enregistre" })
  @Permissions("create-transaction")
  @Post("exchanges")
  createExchange(
    @Body() body: CreateExchangeDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.exchange.create(body, orgId, userId);
  }

  @ApiOperation({ summary: "Liste des echanges de devise" })
  @ApiOkResponse({ description: "Echanges" })
  @Permissions("readAll-transaction")
  @Get("exchanges")
  findAllExchanges(
    @CurrentOrg() orgId: number,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.exchange.findAll(orgId, limit ? Number(limit) : 50, offset ? Number(offset) : 0);
  }

  @ApiOperation({ summary: "Compte de passage des changes : changes rapproches + solde valorise (lecture seule)" })
  @ApiOkResponse({ description: "Synthese du compte de change" })
  @Permissions("readAll-transaction")
  @Get("exchange-clearing")
  exchangeClearing(@CurrentOrg() orgId: number) {
    return this.exchange.clearingSummary(orgId);
  }

  @ApiOperation({ summary: "Detail d'un echange de devise" })
  @ApiOkResponse({ description: "Echange" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("read-transaction")
  @Get("exchanges/:id")
  findOneExchange(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.exchange.findOne(id, orgId);
  }

  @ApiOperation({ summary: "Annule un echange (contre-passe les ecritures liees)" })
  @ApiCreatedResponse({ description: "Echange annule" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("update-transaction")
  @Post("exchanges/:id/reverse")
  reverseExchange(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: ReverseEntryDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.exchange.reverse(id, body.reason, orgId, userId);
  }

  @ApiOperation({ summary: "Detail enrichi d'une ecriture (comptes, devise, source, liens, approbation)" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("read-transaction")
  @Get(":id/detail")
  entryDetailView(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentRoleId() roleId: number) {
    return this.entryDetail.detail(id, orgId, roleId);
  }

  @ApiOperation({ summary: "Detail d'une ecriture (header + lignes)" })
  @ApiOkResponse({ description: "Ecriture" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("read-transaction")
  @Get(":id")
  findOne(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentRoleId() roleId: number) {
    return this.ledger.findOne(id, orgId, roleId);
  }

  @ApiOperation({ summary: "Contre-passe une ecriture (extourne)" })
  @ApiCreatedResponse({ description: "Contre-passation creee" })
  @ApiParam({ name: "id", type: Number })
  @Permissions("update-transaction")
  @Post(":id/reverse")
  reverse(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: ReverseEntryDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
  ) {
    return this.ledger.reverse(id, body.reason, orgId, userId);
  }
}
