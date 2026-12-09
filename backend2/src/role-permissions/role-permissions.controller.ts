import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { CreateRolePermissionDto, DeleteManyRolePermissionDto } from "./dto/role-permission.dto";
import { RolePermissionsService } from "./role-permissions.service";

@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("role-permission")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller("role-permission")
export class RolePermissionsController {
  constructor(private readonly rolePermissionsService: RolePermissionsService) {}

  @ApiOperation({ summary: "Assign permissions to role (syncs: adds missing, removes unlisted)" })
  @ApiQuery({ name: "query", required: false, enum: ["deletemany"] })
  @Permissions("update-rolePermission")
  @Post()
  @HttpCode(201)
  async create(@Body() body: unknown, @CurrentOrg() orgId: number, @Query("query") query?: string) {
    if (query === "deletemany") {
      const dto = await validateBody(DeleteManyRolePermissionDto, { ids: Array.isArray(body) ? body : (body as { ids?: unknown })?.ids });
      return this.rolePermissionsService.deleteMany(dto.ids, orgId);
    }
    return this.rolePermissionsService.upsert(await validateBody(CreateRolePermissionDto, body), orgId);
  }

  @ApiOperation({ summary: "Get permissions by roleId" })
  @ApiQuery({ name: "roleId", required: true, type: Number })
  @Permissions("readAll-rolePermission")
  @Get()
  findByRoleId(@Query("roleId", ParseIntPipe) roleId: number, @CurrentOrg() orgId: number) {
    return this.rolePermissionsService.findByRoleId(roleId, orgId);
  }

  @ApiOperation({ summary: "Get permissions by roleId (frontend alias)" })
  @ApiQuery({ name: "roleId", required: true, type: Number })
  @Get("permission")
  findPermissionByRoleId(@Query("roleId", ParseIntPipe) roleId: number, @CurrentOrg() orgId: number) {
    return this.rolePermissionsService.findByRoleId(roleId, orgId);
  }

  @ApiOperation({ summary: "Delete a single role permission" })
  @Permissions("delete-rolePermission")
  @Delete(":id")
  @HttpCode(200)
  removeOne(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.rolePermissionsService.removeOne(id, orgId);
  }
}

// Body polymorphe (upsert / deletemany) : valide a la main avec class-validator.
async function validateBody<T extends object>(cls: new () => T, plain: unknown): Promise<T> {
  if (plain === null || typeof plain !== "object") throw new BadRequestException("Corps de requête invalide.");
  const inst = plainToInstance(cls, plain);
  const errors = await validate(inst, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})));
  return inst;
}
