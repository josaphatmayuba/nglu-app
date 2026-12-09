import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { and, eq, gt } from "drizzle-orm";
import { env } from "../../config/env";
import { DRIZZLE } from "../../database/database.constants";
import { organizations, roles, sessions, users } from "../../database/schema";
import type { Database } from "../../database/types";

// P1 multi-tenant : seul ce role peut basculer d organisation via X-Active-Org.
const SUPER_OWNER_ROLE = "super_owner";
const PLATFORM_ORG_ID = 1;

// Roles a portee transverse : voient TOUS les departements de leur organisation
// (pas de filtrage par department_id). Cf. design RBAC par departement, Phase 2.
// "all" = portee transverse ; sinon la portee vaut le departmentId du user.
const ALL_DEPARTMENTS_SCOPE = "all";
const CROSS_DEPARTMENT_ROLES = new Set([
  SUPER_OWNER_ROLE,
  "Directeur General",
  "Directeur",
  "Observateur direction",
  "super-admin",
  "admin",
]);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  // Tracabilite des acces transverses : un super_owner qui agit sur une autre
  // organisation que la sienne via X-Active-Org est journalise (conformite).
  private readonly logger = new Logger("SuperOwnerOrgSwitch");

  constructor(
    private readonly jwtService: JwtService,
    @Inject(DRIZZLE) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader: string | undefined = request.headers["authorization"];

    // Bugs #35/#39 : ?token= tolere UNIQUEMENT sur /events/me (anciens clients
    // EventSource deja installes). Ailleurs : en-tete Authorization obligatoire.
    const requestPath: string = String(request.originalUrl ?? request.url ?? "").split("?")[0];
    const isEventsRoute = /(^|\/)events\/me\/?$/.test(requestPath);
    const rawQueryToken = (request.query as Record<string, unknown> | undefined)?.["token"];
    const queryToken: string | undefined = isEventsRoute && typeof rawQueryToken === "string" ? rawQueryToken : undefined;

    let token: string;
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.slice(7);
    } else if (queryToken) {
      token = queryToken;
    } else {
      throw new UnauthorizedException("Missing or invalid Authorization header");
    }

    let payload: { sub?: number; roleId?: number; role?: string; organizationId?: number; jti?: string };
    try {
      payload = this.jwtService.verify(token, { secret: env.jwtSecret, algorithms: ["HS256"] }) as typeof payload;
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }

    // SCRUM-109: validate JTI session — blocks forged tokens even if JWT_SECRET leaks
    // Un token sans jti (non rattache a une session) est refuse : tous les flux
    // d emission (login, refresh, google, mfa) en posent un.
    if (!payload.jti) {
      throw new UnauthorizedException("Session invalide ou révoquée");
    }
    const [session] = await this.db
      .select({ jti: sessions.jti })
      .from(sessions)
      .where(
        and(
          eq(sessions.jti, payload.jti),
          eq(sessions.revoked, 0),
          gt(sessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!session) {
      throw new UnauthorizedException("Session invalide ou révoquée");
    }

    const current = await this.assertCurrentAuthContext(payload, request);
    payload.organizationId = current.organizationId;
    // Exposes pour les guards/decorateurs en aval (ex: console super-owner).
    (payload as Record<string, unknown>).isSuperOwner = current.isSuperOwner;
    (payload as Record<string, unknown>).departmentScope = current.departmentScope;
    request.user = payload;
    return true;
  }

  private async assertCurrentAuthContext(
    payload: { sub?: number; roleId?: number; organizationId?: number },
    request: {
      headers: Record<string, string | string[] | undefined>;
      ip?: string;
      method?: string;
      originalUrl?: string;
      url?: string;
    },
  ) {
    if (!payload.sub || !payload.roleId) {
      throw new UnauthorizedException("Invalid token payload");
    }

    // Jointure role : recalcule le nom du role en DB (jamais depuis le token)
    // pour determiner isSuperOwner. Le token ne peut donc pas s auto-promouvoir.
    const [user] = await this.db
      .select({
        id: users.id,
        roleId: users.roleId,
        roleName: roles.name,
        roleOrgId: roles.organizationId,
        organizationId: users.organizationId,
        orgStatus: organizations.status,
        departmentId: users.departmentId,
        isLogin: users.isLogin,
        status: users.status,
      })
      .from(users)
      .leftJoin(roles, eq(roles.id, users.roleId))
      .leftJoin(organizations, eq(organizations.id, users.organizationId))
      .where(eq(users.id, payload.sub))
      .limit(1);

    if (!user || user.status !== "true" || user.isLogin !== "true") {
      throw new UnauthorizedException("Invalid auth context");
    }

    if (user.roleId !== payload.roleId) {
      throw new UnauthorizedException("AUTH_CONTEXT_STALE");
    }

    if (payload.organizationId && user.organizationId !== payload.organizationId) {
      throw new UnauthorizedException("AUTH_CONTEXT_STALE");
    }

    // super_owner = role de l org plateforme (1) porte par un user de cette org.
    // Un role copie ailleurs ou un roleId d une autre org ne donne rien.
    const isSuperOwner =
      user.roleName === SUPER_OWNER_ROLE && user.roleOrgId === PLATFORM_ORG_ID && user.organizationId === PLATFORM_ORG_ID;

    // Organisation suspendue (console super_owner) : plus aucun acces API.
    if (user.orgStatus === "suspended" && !isSuperOwner) {
      throw new ForbiddenException("Cette organisation est suspendue. Contactez le support Avelomi.");
    }

    // Portee departement (Phase 2) : les roles transverses voient tous les
    // departements ("all"), les autres sont limites a leur department_id.
    // Un user sans departement assigne ET non transverse ne se voit imposer
    // aucun filtre (null) — fail-open volontaire pour ne pas casser l existant
    // tant que les department_id ne sont pas peuples.
    const departmentScope: number | string | null = CROSS_DEPARTMENT_ROLES.has(user.roleName ?? "")
      ? ALL_DEPARTMENTS_SCOPE
      : (user.departmentId ?? null);

    // Org effective = celle du user en DB. Le super_owner peut la surcharger via
    // X-Active-Org (support / monitoring). Pour tout autre role, l en-tete est
    // IGNORE : un client reste enferme dans son organisation.
    let organizationId = user.organizationId;
    if (isSuperOwner) {
      const raw = request.headers["x-active-org"];
      const headerValue = Array.isArray(raw) ? raw[0] : raw;
      const requestedOrg = headerValue ? Number(headerValue) : NaN;
      if (Number.isInteger(requestedOrg) && requestedOrg > 0 && requestedOrg !== organizationId) {
        const [org] = await this.db
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, requestedOrg))
          .limit(1);
        if (!org) {
          throw new UnauthorizedException("Organisation active inconnue");
        }
        organizationId = org.id;

        // Acces transverse effectif : on trace qui agit sur quelle organisation.
        // Best-effort (log applicatif, jamais bloquant), collecte par l infra.
        const ua = request.headers["user-agent"];
        this.logger.warn(
          JSON.stringify({
            event: "super_owner_org_switch",
            userId: payload.sub,
            homeOrg: user.organizationId,
            activeOrg: organizationId,
            method: request.method ?? null,
            path: request.originalUrl ?? request.url ?? null,
            ip: request.ip ?? null,
            userAgent: (Array.isArray(ua) ? ua[0] : ua)?.slice(0, 256) ?? null,
          }),
        );
      }
    }

    return { organizationId, isSuperOwner, departmentScope };
  }
}
