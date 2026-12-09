import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { Request } from "express";
import type { AuditContext } from "../audit/audit.service";
import { CurrentOrg } from "../auth/decorators/current-org.decorator";
import { CurrentRoleId } from "../auth/decorators/current-role-id.decorator";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { CreateRoleDto } from "./dto/create-role.dto";
import { DeleteManyRolesDto, UpdateRoleDto, UpdateRoleStatusDto } from "./dto/update-role.dto";
import { RolesService } from "./roles.service";

function auditCtx(req: Request): AuditContext {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const user = (req as any).user as { sub?: number } | undefined;
  return { userId: user?.sub, ip: req.ip, userAgent: req.headers["user-agent"] };
}

@Throttle({ default: { ttl: 60000, limit: 30 } })
@ApiTags("role")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller("role")
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @ApiOperation({ summary: "Get all roles (query=all|search or paginated)" })
  @ApiQuery({ name: "query", required: false, enum: ["all", "search"] })
  @ApiQuery({ name: "key", required: false })
  @ApiQuery({ name: "status", required: false })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "count", required: false, type: Number })
  @Get()
  findAll(@Query() query: Record<string, string>, @CurrentOrg() orgId: number) {
    return this.rolesService.findAll(query, orgId);
  }

  @ApiOperation({ summary: "Get single role by ID" })
  @Get(":id")
  findOne(@Param("id", ParseIntPipe) id: number, @CurrentOrg() orgId: number) {
    return this.rolesService.findOne(id, orgId);
  }

  @ApiOperation({ summary: "Create role (or query=createmany / query=deletemany)" })
  @ApiQuery({ name: "query", required: false, enum: ["createmany", "deletemany"] })
  @Permissions("create-role", "delete-role")
  @Post()
  @HttpCode(201)
  async create(
    @Body() body: unknown,
    @Query("query") query: string | undefined,
    @Req() req: Request,
    @CurrentOrg() orgId: number,
    @CurrentRoleId() callerRoleId: number,
  ) {
    if (query === "deletemany") {
      await this.rolesService.assertCallerPermission(callerRoleId, "delete-role");
      const ids = await validateBody(DeleteManyRolesDto, { ids: body });
      return this.rolesService.deleteMany(ids.ids, orgId, auditCtx(req));
    }
    await this.rolesService.assertCallerPermission(callerRoleId, "create-role");
    if (query === "createmany") {
      if (!Array.isArray(body) || body.length > 200) throw new BadRequestException("Liste de rôles invalide.");
      const items: CreateRoleDto[] = [];
      for (const item of body) items.push(await validateBody(CreateRoleDto, item));
      return this.rolesService.createMany(items, orgId);
    }
    return this.rolesService.create(await validateBody(CreateRoleDto, body), orgId, auditCtx(req));
  }

  @ApiOperation({ summary: "Update role" })
  @Permissions("update-role")
  @Put(":id")
  update(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateRoleDto, @Req() req: Request, @CurrentOrg() orgId: number) {
    return this.rolesService.update(id, body, orgId, auditCtx(req));
  }

  @ApiOperation({ summary: "Soft delete role (update status)" })
  @Permissions("delete-role", "update-role")
  @Patch(":id")
  @HttpCode(200)
  remove(@Param("id", ParseIntPipe) id: number, @Body() body: UpdateRoleStatusDto, @Req() req: Request, @CurrentOrg() orgId: number) {
    return this.rolesService.remove(id, body.status, orgId, auditCtx(req));
  }
}

// Le body de POST /role est polymorphe (un role, une liste, des ids) : il est valide
// a la main avec class-validator (whitelist + forbidNonWhitelisted).
async function validateBody<T extends object>(cls: new () => T, plain: unknown): Promise<T> {
  if (plain === null || typeof plain !== "object") throw new BadRequestException("Corps de requête invalide.");
  const inst = plainToInstance(cls, plain);
  const errors = await validate(inst, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) {
    throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})));
  }
  return inst;
}
