import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import { accounts, subAccounts, transactionTypeRules } from "../database/schema";
import type { Database } from "../database/types";

export type TreasuryMethod = "cash" | "bank" | "mobile_money";
export type TreasuryDb = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Type de regle (transaction_type_rules) portant les routes de sous-caisse par activite. */
export const TREASURY_ROUTE_TYPE = "treasury_route";

/** Noms canoniques des sous-comptes de tresorerie (cf. provisioning/chart-of-accounts.ts). */
export const TREASURY_ACCOUNT_NAMES = {
  cash: "Cash",
  bank: "Bank",
  mobile_money: "Mobile Money",
} as const;

/** Role de la route pour un module : "<module>:cash" (ex: "domus:cash"). */
export function treasuryRouteRole(module: string): string {
  return `${module}:cash`;
}

/**
 * Resolveur UNIQUE de tresorerie. Sous-caisses par activite : uniquement pour les ESPECES.
 * Une regle active type='treasury_route', role='<module>:cash' designe le sous-compte de
 * l'org a utiliser a la place de la caisse centrale "Cash". Sans regle (ou regle pointant vers
 * un compte inactif / d'une autre org) : comportement historique exact (Cash/Bank/Mobile Money par nom).
 */
@Injectable()
export class TreasuryResolver {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Route configuree pour (org, module) ; null si aucune. Espèces seulement. */
  async findRoute(
    orgId: number,
    module: string,
    method: TreasuryMethod,
    db: TreasuryDb = this.db,
  ): Promise<number | null> {
    if (method !== "cash") return null;
    const rules = await db
      .select({ accountId: transactionTypeRules.accountId })
      .from(transactionTypeRules)
      .where(
        and(
          eq(transactionTypeRules.organizationId, orgId),
          eq(transactionTypeRules.type, TREASURY_ROUTE_TYPE),
          eq(transactionTypeRules.role, treasuryRouteRole(module)),
          eq(transactionTypeRules.isActive, 1),
        ),
      )
      .limit(1);
    const target = Number(rules[0]?.accountId);
    if (!rules.length || !Number.isFinite(target) || target <= 0) return null;
    // Isolation : le sous-compte cible doit appartenir a la meme org et etre actif (sinon route ignoree).
    const owned = await db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.id, target), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .limit(1);
    return owned.length ? target : null;
  }

  /** Route sinon compte par nom (cree si absent). */
  async resolve(orgId: number, module: string, method: TreasuryMethod, db: TreasuryDb = this.db): Promise<number> {
    const routed = await this.findRoute(orgId, module, method, db);
    if (routed != null) return routed;
    return this.resolveByName(orgId, method, db);
  }

  /** Comportement historique : sous-compte Cash/Bank/Mobile Money actif de l'org, cree si absent. */
  async resolveByName(orgId: number, method: TreasuryMethod, db: TreasuryDb = this.db): Promise<number> {
    const name = TREASURY_ACCOUNT_NAMES[method];
    const rows = await db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.name, name), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id))
      .limit(1);
    if (rows.length) return Number(rows[0].id);
    const roots = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.name, "Asset"), eq(accounts.organizationId, orgId)))
      .orderBy(asc(accounts.id))
      .limit(1);
    const assetRootId = roots[0]?.id ?? (orgId === 1 ? 1 : null);
    if (!assetRootId) {
      throw new BadRequestException(`Compte racine Asset introuvable pour l'organisation ${orgId}.`);
    }
    const [result] = await db.insert(subAccounts).values({
      organizationId: orgId,
      name,
      accountId: assetRootId,
      status: "true",
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    } as any);
    return Number((result as any).insertId);
  }
}
