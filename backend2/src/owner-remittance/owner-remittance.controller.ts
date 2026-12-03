import { Body, Controller, Delete, ForbiddenException, Get, Param, ParseIntPipe, Patch, Post, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { CurrentDomusProperty, type DomusPropertyScope } from "../auth/decorators/domus-property-scope.decorator";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { CurrentUserId } from "../auth/decorators/current-user-id.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { DomusPropertyGuard } from "../auth/guards/domus-property.guard";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { CreateMaintenanceDepositDto, CreateOwnerRemittanceDto, PutOpeningBalancesDto, UpdateRemittanceSettingsDto, VoidOwnerRemittanceDto } from "./dto/owner-remittance.dto";
import { OwnerRemittanceService } from "./owner-remittance.service";

// Un utilisateur limite a certains biens ne voit pas le compte proprietaire (il couvre tous les biens du proprietaire).
function assertFullScope(scope: DomusPropertyScope) {
  if (scope !== "all") throw new ForbiddenException("Acces reserve aux utilisateurs sans restriction de biens.");
}

@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("property-management-owner-remittance")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, DomusPropertyGuard)
@Controller("property-management/owners")
export class OwnerRemittanceController {
  constructor(private readonly service: OwnerRemittanceService) {}

  @Get(":id/remittance-balance")
  @Permissions("readAll-propertyManagement")
  balance(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentDomusProperty() scope: DomusPropertyScope) {
    assertFullScope(scope);
    return this.service.getBalance(id, orgId);
  }

  @Patch(":id/remittance-settings")
  @Permissions("update-propertyManagement")
  settings(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: UpdateRemittanceSettingsDto,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.service.updateSettings(id, body, orgId);
  }

  // Apport au compte maintenance du proprietaire (cree le compte a la premiere utilisation).
  @Post(":id/maintenance-deposits")
  @Permissions("create-propertyManagement")
  maintenanceDeposit(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: CreateMaintenanceDepositDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.service.addMaintenanceDeposit(id, body, orgId, userId);
  }

  @Get(":id/opening-balances")
  @Permissions("readAll-propertyManagement")
  openingBalances(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentDomusProperty() scope: DomusPropertyScope) {
    assertFullScope(scope);
    return this.service.listOpeningBalances(id, orgId);
  }

  @Put(":id/opening-balances")
  @Permissions("update-propertyManagement")
  putOpeningBalances(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: PutOpeningBalancesDto,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.service.putOpeningBalances(id, body, orgId);
  }

  @Get(":id/remittances")
  @Permissions("readAll-propertyManagement")
  list(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentDomusProperty() scope: DomusPropertyScope) {
    assertFullScope(scope);
    return this.service.listRemittances(id, orgId);
  }

  @Post(":id/remittances")
  @Permissions("create-propertyManagement")
  create(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: CreateOwnerRemittanceDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.service.createRemittance(id, body, orgId, userId);
  }

  // Annulation = suppression logique (status 'false') + contre-passation comptable.
  @Delete(":id/remittances/:remittanceId")
  @Permissions("delete-propertyManagement")
  void(
    @Param("id", ParseIntPipe) id: number,
    @Param("remittanceId", ParseIntPipe) remittanceId: number,
    @Body() body: VoidOwnerRemittanceDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.service.voidRemittance(id, remittanceId, body.reason, orgId, userId);
  }
}
