import { Controller, ForbiddenException, Get, Param, ParseIntPipe, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { CurrentUserId } from "../auth/decorators/current-user-id.decorator";
import { CurrentDomusProperty, type DomusPropertyScope } from "../auth/decorators/domus-property-scope.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { DomusPropertyGuard } from "../auth/guards/domus-property.guard";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { SyndicChargesService } from "./syndic-charges.service";

// Charges communes d un fonds syndic (meme portee que FundsController : fonds = multi-biens).
function assertFullScope(scope: DomusPropertyScope) {
  if (scope !== "all") throw new ForbiddenException("Acces aux fonds reserve aux utilisateurs sans restriction de biens.");
}

@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("property-management-funds")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, DomusPropertyGuard)
@Controller("property-management/funds")
export class SyndicChargesController {
  constructor(private readonly charges: SyndicChargesService) {}

  @Post(":id/charges/generate")
  @Permissions("create-propertyManagement")
  generate(
    @Param("id", ParseIntPipe) id: number,
    @Query("period") period: string,
    @CurrentOrg() orgId: number,
    @CurrentUserId() userId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.charges.generate(id, period, orgId, userId);
  }

  @Get(":id/charges")
  @Permissions("readAll-propertyManagement")
  list(
    @Param("id", ParseIntPipe) id: number,
    @Query("propertyId") propertyId: string | undefined,
    @Query("category") category: string | undefined,
    @Query("period") period: string | undefined,
    @CurrentOrg() orgId: number,
    @CurrentDomusProperty() scope: DomusPropertyScope,
  ) {
    assertFullScope(scope);
    return this.charges.list(id, orgId, {
      propertyId: propertyId ? Number(propertyId) : undefined,
      category: category || undefined,
      period: period || undefined,
    });
  }
}
