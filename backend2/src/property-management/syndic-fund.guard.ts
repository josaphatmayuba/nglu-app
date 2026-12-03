import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import { permissions, realEstatePropertyFunds, rolePermissions, roles } from "../database/schema";
import type { Database } from "../database/types";

/** Fonds auxquels l utilisateur a acces : tous (approbateur / role systeme) ou seulement ceux qu il gere. */
export interface SyndicFundAccess {
  all: boolean;
  fundIds: number[];
}

export const APPROVE_SYNDIC_PERMISSION = "approve-syndicFund";

/** Pur : regle d acces (refus par defaut). */
export function resolveSyndicAccess(input: { isSystem: boolean; perms: Iterable<string>; managedFundIds: number[] }): SyndicFundAccess {
  const perms = new Set(input.perms);
  if (input.isSystem || perms.has(APPROVE_SYNDIC_PERMISSION)) return { all: true, fundIds: [] };
  return { all: false, fundIds: [...new Set(input.managedFundIds.map(Number))] };
}

export function canAccessFund(access: SyndicFundAccess | undefined, fundId: number): boolean {
  if (!access) return false;
  return access.all || access.fundIds.includes(Number(fundId));
}

export function assertFundAccess(access: SyndicFundAccess | undefined, fundId: number) {
  if (!Number.isInteger(Number(fundId)) || !canAccessFund(access, fundId)) {
    throw new ForbiddenException("Acces refuse a ce fonds syndic.");
  }
}

/** Reserve aux approbateurs (acces a tous les fonds). */
export function assertApprover(access: SyndicFundAccess | undefined) {
  if (!access?.all) throw new ForbiddenException("Reserve aux approbateurs du syndic.");
}

/**
 * Gardien des routes property-management/syndic/* : calcule les fonds autorises (manager_user_id = utilisateur,
 * ou tous avec approve-syndicFund) et refuse tout :fundId hors liste. A placer APRES JwtAuthGuard et PermissionsGuard.
 */
@Injectable()
export class SyndicFundGuard implements CanActivate {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.user as { sub?: number; roleId?: number; organizationId?: number } | undefined;
    if (!user?.sub || !user.roleId || !user.organizationId) throw new ForbiddenException("Acces refuse.");

    const [roleRow] = await this.db.select({ isSystem: roles.isSystem }).from(roles).where(eq(roles.id, Number(user.roleId))).limit(1);
    const permRows = await this.db
      .select({ name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(rolePermissions.roleId, Number(user.roleId)));
    const isSystem = roleRow?.isSystem === 1;
    const perms = permRows.map((p) => p.name);

    let managed: number[] = [];
    if (!isSystem && !perms.includes(APPROVE_SYNDIC_PERMISSION)) {
      const rows = await this.db
        .select({ id: realEstatePropertyFunds.id })
        .from(realEstatePropertyFunds)
        .where(and(
          eq(realEstatePropertyFunds.managerUserId, Number(user.sub)),
          eq(realEstatePropertyFunds.organizationId, Number(user.organizationId)),
          eq(realEstatePropertyFunds.isActive, 1),
        ));
      managed = rows.map((r) => Number(r.id));
    }
    const access = resolveSyndicAccess({ isSystem, perms, managedFundIds: managed });
    req.syndicFundAccess = access;
    req.syndicPermissions = { isSystem, perms };

    const raw = req.params?.fundId;
    if (raw !== undefined) assertFundAccess(access, Number(raw));
    return true;
  }
}

export const CurrentSyndicAccess = createParamDecorator((_d: unknown, ctx: ExecutionContext): SyndicFundAccess => {
  const req = ctx.switchToHttp().getRequest();
  return req.syndicFundAccess ?? { all: false, fundIds: [] };
});

export const CurrentSyndicPermissions = createParamDecorator((_d: unknown, ctx: ExecutionContext): { isSystem: boolean; perms: string[] } => {
  const req = ctx.switchToHttp().getRequest();
  return req.syndicPermissions ?? { isSystem: false, perms: [] };
});
