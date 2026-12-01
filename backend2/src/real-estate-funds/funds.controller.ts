import { Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { CurrentDomusProperty, type DomusPropertyScope } from "../auth/decorators/domus-property-scope.decorator";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { CurrentRoleId } from "../auth/decorators/current-role-id.decorator";
import { CurrentUserId } from "../auth/decorators/current-user-id.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { DomusPropertyGuard } from "../auth/guards/domus-property.guard";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import {
  CreateFundDto,
  CreateFundMovementDto,
  FundMovementsQueryDto,
  SetFundPropertiesDto,
  UpdateFundDto,
  VoidFundMovementDto,
} from "./dto/fund.dto";
import { FundsService } from "./funds.service";

// Fonds syndic Domus (compte commun multi-biens, multi-devises). Un utilisateur dont la portee
// est restreinte a certains biens n a pas acces aux fonds (ils peuvent couvrir plusieurs biens).
function assertFullScope(scope: DomusPropertyScope) {
  if (scope !== "all") throw new ForbiddenException("Acces aux fonds reserve aux utilisateurs sans restriction de biens.");
}

@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("property-management-funds")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, DomusPropertyGuard)
@Controller("property-management/funds")
export class FundsController {
  constructor(private readonly funds: FundsService) {}

  @Get()
  @Permissions("readAll-propertyManagement")
  list(@CurrentOrg() orgId: number, @CurrentDomusProperty() scope: DomusPropertyScope) {
    assertFullScope(scope);
    return this.funds.list(orgId);
  }

  @Post()
  @Permissions("create-propertyManagement")
  create(@Body() body: CreateFundDto, @CurrentOrg() orgId: number, @CurrentDomusProperty() scope: DomusPropertyScope) {
    assertFullScope(scope);
    return this.funds.create(body, orgId);
  }

  @Patch(":id")
  @Permissions("update-propertyManagement")
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: UpdateFundDto,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.funds.update(id, body, orgId);
  }

  @Put(":id/properties")
  @Permissions("update-propertyManagement")
  setProperties(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: SetFundPropertiesDto,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.funds.setProperties(id, body.propertyIds, orgId);
  }

  @Get(":id/balance")
  @Permissions("readAll-propertyManagement")
  balance(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number, @CurrentDomusProperty() scope: DomusPropertyScope) {
    assertFullScope(scope);
    return this.funds.balance(id, orgId);
  }

  @Get(":id/movements")
  @Permissions("readAll-propertyManagement")
  movements(
    @Param("id", ParseIntPipe) id: number,
    @Query() query: FundMovementsQueryDto,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.funds.movements(id, query, orgId);
  }

  @Post(":id/movements")
  @Permissions("create-propertyManagement")
  createMovement(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: CreateFundMovementDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.funds.createManualMovement(id, body, orgId, userId);
  }

  @Post(":id/movements/:mid/void")
  @Permissions("update-propertyManagement")
  voidMovement(
    @Param("id", ParseIntPipe) id: number,
    @Param("mid", ParseIntPipe) mid: number,
    @Body() body: VoidFundMovementDto,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentRoleId() roleId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.funds.voidMovement(id, mid, body.reason, orgId, userId, roleId);
  }
}
