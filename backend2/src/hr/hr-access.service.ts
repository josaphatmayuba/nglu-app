import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { DRIZZLE } from "../database/database.constants";
import { permissions, rolePermissions, roles } from "../database/schema";
import type { Database } from "../database/types";

type AuthedUser = { sub?: number; roleId?: number; isSuperOwner?: boolean };

/**
 * Aide RH : verifie les permissions de l'appelant dans le code (self-service).
 * Meme semantique que PermissionsGuard : role systeme = tout autorise, sinon
 * au moins UNE des permissions demandees. Les routes self-service (employe
 * qui consulte/depose ses propres donnees) n'exigent pas de permission mais
 * sont limitees a l'utilisateur courant tant que readAll-hr n'est pas accorde.
 */
@Injectable()
export class HrAccessService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  user(req: Request): AuthedUser {
    return ((req as unknown as { user?: AuthedUser }).user ?? {}) as AuthedUser;
  }

  actorId(req: Request): number | null {
    const sub = this.user(req).sub;
    return typeof sub === "number" ? sub : null;
  }

  async can(req: Request, ...perms: string[]): Promise<boolean> {
    const user = this.user(req);
    if (user.isSuperOwner) return true;
    if (!user.roleId) return false;
    const [roleRow] = await this.db.select({ isSystem: roles.isSystem }).from(roles).where(eq(roles.id, user.roleId)).limit(1);
    if (roleRow?.isSystem === 1) return true;
    const rows = await this.db
      .select({ name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(rolePermissions.roleId, user.roleId));
    const granted = new Set(rows.map((r) => r.name));
    return perms.some((p) => granted.has(p));
  }

  /** Liste : sans droit de lecture globale, la requete est forcee sur l'utilisateur courant. */
  async scopeQuery(req: Request, q: Record<string, string>, ...readPerms: string[]): Promise<Record<string, string>> {
    if (await this.can(req, ...readPerms)) return q;
    const me = this.actorId(req);
    if (me == null) throw new NotFoundException("Not found.");
    return { ...(q ?? {}), userId: String(me) };
  }

  /** Fiche : sans droit de lecture globale, seule une ligne appartenant a l'appelant est visible (404 sinon). */
  async assertOwnOrCan(req: Request, ownerUserId: number | null | undefined, ...readPerms: string[]): Promise<void> {
    if (await this.can(req, ...readPerms)) return;
    const me = this.actorId(req);
    if (me == null || ownerUserId == null || Number(ownerUserId) !== me) throw new NotFoundException("Not found.");
  }
}
