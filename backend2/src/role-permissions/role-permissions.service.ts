import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, inArray, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import { permissions, rolePermissions, roles } from "../database/schema";
import type { Database } from "../database/types";
import { RealtimePermissionsPublisher } from "../realtime/realtime-permissions-publisher.service";
import { CreateRolePermissionDto } from "./dto/role-permission.dto";

@Injectable()
export class RolePermissionsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly realtimePermissions: RealtimePermissionsPublisher,
  ) {}

  // Le role cible doit appartenir a l organisation de l appelant et ne pas etre un role systeme.
  private async assertEditableRole(roleId: number, orgId: number) {
    const [role] = await this.db
      .select({ id: roles.id, isSystem: roles.isSystem })
      .from(roles)
      .where(and(eq(roles.id, roleId), eq(roles.organizationId, orgId)))
      .limit(1);
    if (!role) throw new NotFoundException("Role not found");
    if (role.isSystem) throw new BadRequestException("System roles cannot be modified.");
  }

  async upsert(dto: CreateRolePermissionDto, orgId: number) {
    const { roleId, permissionId: incoming } = dto;

    await this.assertEditableRole(roleId, orgId);

    // Toutes les permissions demandees doivent exister.
    const known = await this.db.select({ id: permissions.id }).from(permissions).where(inArray(permissions.id, incoming));
    if (known.length !== new Set(incoming).size) throw new BadRequestException("Unknown permission id.");

    // Add missing
    for (const permId of incoming) {
      const found = await this.db
        .select({ id: rolePermissions.id })
        .from(rolePermissions)
        .where(and(eq(rolePermissions.roleId, roleId), eq(rolePermissions.permissionId, permId)))
        .limit(1);

      if (!found.length) {
        await this.db.insert(rolePermissions).values({
          organizationId: orgId,
          roleId,
          permissionId: permId,
          createdAt: sql`CURRENT_TIMESTAMP`,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        });
      }
    }

    // Remove permissions no longer in the list
    const current = await this.db
      .select({ id: rolePermissions.id, permissionId: rolePermissions.permissionId })
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, roleId));

    for (const row of current) {
      if (!incoming.includes(row.permissionId)) {
        await this.db.delete(rolePermissions).where(eq(rolePermissions.id, row.id));
      }
    }

    await this.realtimePermissions.publishPermissionsUpdated({
      roleId,
      reason: "role-permission-updated",
    });

    return { count: incoming.length };
  }

  async findByRoleId(roleId: number, orgId: number) {
    const [role] = await this.db
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.id, roleId), eq(roles.organizationId, orgId)))
      .limit(1);
    if (!role) throw new NotFoundException("Role not found");

    const rows = await this.db
      .select({ rolePermission: rolePermissions, permission: permissions })
      .from(rolePermissions)
      .leftJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(rolePermissions.roleId, roleId));

    const permissionNames = rows.map((r) => r.permission?.name).filter(Boolean);

    return { permissions: permissionNames, totalPermissions: rows.length };
  }

  // NB : la table rolePermission n a pas de colonne status (table de liaison pure) : la
  // suppression reste physique, comme avant. Seules les lignes des roles non systeme de
  // l organisation appelante sont supprimees.
  async deleteMany(ids: number[], orgId: number) {
    const targets = ids.length
      ? await this.db
          .select({ id: rolePermissions.id, roleId: rolePermissions.roleId })
          .from(rolePermissions)
          .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
          .where(and(inArray(rolePermissions.id, ids), eq(roles.organizationId, orgId), eq(roles.isSystem, 0)))
      : [];
    const deletable = targets.map((t) => t.id);

    if (deletable.length) {
      await this.db.delete(rolePermissions).where(inArray(rolePermissions.id, deletable));
    }

    for (const roleId of Array.from(new Set(targets.map((row) => row.roleId)))) {
      await this.realtimePermissions.publishPermissionsUpdated({
        roleId,
        reason: "role-permission-updated",
      });
    }

    return { count: deletable.length };
  }

  async removeOne(id: number, orgId: number) {
    const [row] = await this.db
      .select({ id: rolePermissions.id, roleId: rolePermissions.roleId })
      .from(rolePermissions)
      .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
      .where(and(eq(rolePermissions.id, id), eq(roles.organizationId, orgId), eq(roles.isSystem, 0)))
      .limit(1);

    if (!row) throw new NotFoundException("RolePermission not found");

    await this.db.delete(rolePermissions).where(eq(rolePermissions.id, id));

    await this.realtimePermissions.publishPermissionsUpdated({
      roleId: row.roleId,
      reason: "role-permission-updated",
    });

    return { message: "RolePermission Deleted Successfully" };
  }
}
