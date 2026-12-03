import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { CurrentUserId } from "../auth/decorators/current-user-id.decorator";
import { CurrentDomusProperty, type DomusPropertyScope } from "../auth/decorators/domus-property-scope.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { DomusPropertyGuard } from "../auth/guards/domus-property.guard";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { CreateLeaseFeeDto, SplitSyndicDto, SyndicPaymentDto, UpdateLeaseFeeDto, VoidSyndicPaymentDto } from "./dto/lease-fee.dto";
import { LeaseSyndicService } from "./lease-syndic.service";
import { PropertyManagementService } from "./property-management.service";

// Frais de bail (syndic mensuel) et reprise des paiements contenant du syndic (migration 0348).
@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("property-management")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, DomusPropertyGuard)
@Controller("property-management")
export class LeaseFeesController {
  constructor(
    private readonly syndic: LeaseSyndicService,
    private readonly pm: PropertyManagementService,
  ) {}

  private async inScope(leaseId: number, orgId: number, scope: DomusPropertyScope) {
    await this.pm.assertLeaseInScope(leaseId, orgId, scope);
  }

  @ApiOperation({ summary: "Frais du bail (syndic, autres), actifs et desactives" })
  @Permissions("readAll-propertyManagement")
  @Get("leases/:id/fees")
  async list(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentDomusProperty() scope: DomusPropertyScope) {
    await this.inScope(id, orgId, scope);
    return this.syndic.listFees(id, orgId);
  }

  @ApiOperation({ summary: "Ajouter un frais au bail (syndic : fonds du batiment du bail, mensuel, devise du bail)" })
  @Permissions("update-propertyManagement")
  @Post("leases/:id/fees")
  async create(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: CreateLeaseFeeDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    await this.inScope(id, orgId, scope);
    return this.syndic.createFee(id, body, orgId, userId);
  }

  @ApiOperation({ summary: "Modifier / desactiver (isActive=false) un frais du bail ; jamais de suppression" })
  @Permissions("update-propertyManagement")
  @Patch("leases/:id/fees/:feeId")
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Param("feeId", ParseIntPipe) feeId: number,
    @Body() body: UpdateLeaseFeeDto,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    await this.inScope(id, orgId, scope);
    return this.syndic.updateFee(id, feeId, body, orgId);
  }

  @ApiOperation({ summary: "Syndic du par mois (du, paye, reste) jusqu a asOf (defaut : aujourd hui)" })
  @Permissions("readAll-propertyManagement")
  @Get("leases/:id/fee-dues")
  async dues(
    @Param("id", ParseIntPipe) id: number,
    @Query("asOf") asOf: string | undefined,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    await this.inScope(id, orgId, scope);
    return this.syndic.feeDues(id, orgId, asOf);
  }

  @ApiOperation({ summary: "Reprise : scinder un paiement encaisse en loyer + syndic (dryRun par defaut, idempotent)" })
  @Permissions("update-propertyManagement")
  @Post("leases/:id/payments/:paymentId/split-syndic")
  @HttpCode(200)
  splitSyndic(
    @Param("id", ParseIntPipe) id: number,
    @Param("paymentId", ParseIntPipe) paymentId: number,
    @Body() body: SplitSyndicDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    return this.pm.splitPaymentSyndic(id, paymentId, body, orgId, userId, scope);
  }

  @ApiOperation({ summary: "Encaisser le syndic SEUL (guichet) : part syndic -> fonds, rien en loyer ; idempotent, plafonne au syndic du" })
  @Permissions("create-propertyManagement")
  @Post("leases/:id/syndic-payments")
  @HttpCode(201)
  createSyndicPayment(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: SyndicPaymentDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    return this.pm.createSyndicPayment(id, body, orgId, userId, scope);
  }

  @ApiOperation({ summary: "Annuler (soft) un encaissement syndic seul : contre-passe le fonds, lignes en voided" })
  @Permissions("update-propertyManagement")
  @Post("leases/:id/syndic-payments/:feePaymentId/void")
  @HttpCode(200)
  voidSyndicPayment(
    @Param("id", ParseIntPipe) id: number,
    @Param("feePaymentId", ParseIntPipe) feePaymentId: number,
    @Body() body: VoidSyndicPaymentDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    return this.pm.voidSyndicPayment(id, feePaymentId, body.reason, orgId, userId, scope);
  }
}
