import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import {
  accounts,
  currencies,
  journalEntries,
  journalEntryLines,
  subAccounts,
  transactionTypeRules,
} from "../database/schema";
import type { Database } from "../database/types";
import { LedgerService } from "./ledger.service";
import { TREASURY_ACCOUNT_NAMES, TREASURY_ROUTE_TYPE, treasuryRouteRole } from "./treasury-resolver";

export const TREASURY_TRANSFER_MODULE = "treasury_transfer";
export const TREASURY_CONTRIBUTION_MODULE = "treasury_contribution";
const PARTNER_ACCOUNT_NAME = "Compte courant associe";
const EXCLUDED_NAMES = new Set(["Ecart de caisse"]);

/** "123.45" / "-0.5" (DECIMAL MySQL) -> centimes entiers, sans flottant. */
export function decimalToCents(v: string | number | null | undefined): bigint {
  const s = String(v ?? "0").trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return 0n;
  const frac = ((m[3] ?? "") + "00").slice(0, 2);
  const cents = BigInt(m[2]) * 100n + BigInt(frac);
  return m[1] === "-" ? -cents : cents;
}

export function centsToString(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`;
}

/** Montant strictement positif a 2 decimales max -> centimes (BigInt). 400 sinon. */
export function parseAmountToCents(amount: unknown): bigint {
  const n = Number(amount);
  if (!Number.isFinite(n) || !(n > 0)) throw new BadRequestException("Le montant doit etre strictement positif.");
  // Decimale exacte sur la representation decimale la plus courte du nombre (pas d'arrondi).
  const s = String(amount).trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new BadRequestException("Montant invalide.");
  if ((m[2] ?? "").length > 2) throw new BadRequestException("Le montant doit avoir au plus 2 decimales.");
  const cents = decimalToCents(s);
  if (cents <= 0n) throw new BadRequestException("Le montant doit etre strictement positif.");
  return cents;
}

/** Modules pouvant avoir une sous-caisse (liste blanche des routes). */
export const TREASURY_ROUTE_MODULES = ["domus", "batipro", "farmos", "hr", "kodatill"] as const;

type Kind = "cash_central" | "cash_sub" | "bank" | "mobile_money";

@Injectable()
export class TreasuryService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: LedgerService,
  ) {}

  /** Comptes de tresorerie ACTIFS de l'org (hors Ecart de caisse). Jamais d'autre org. */
  private async treasuryAccountRows(orgId: number) {
    const rows = await this.db
      .select({ id: subAccounts.id, name: subAccounts.name, root: accounts.name })
      .from(subAccounts)
      .leftJoin(accounts, eq(accounts.id, subAccounts.accountId))
      .where(and(eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id));
    const routeRows = await this.db
      .select({ accountId: transactionTypeRules.accountId, role: transactionTypeRules.role })
      .from(transactionTypeRules)
      .where(
        and(
          eq(transactionTypeRules.organizationId, orgId),
          eq(transactionTypeRules.type, TREASURY_ROUTE_TYPE),
          eq(transactionTypeRules.isActive, 1),
        ),
      );
    const routesByAccount = new Map<number, string[]>();
    for (const r of routeRows) {
      const mod = String(r.role).replace(/:cash$/, "");
      routesByAccount.set(Number(r.accountId), [...(routesByAccount.get(Number(r.accountId)) ?? []), mod]);
    }
    const canonical = new Set<string>(Object.values(TREASURY_ACCOUNT_NAMES));
    const out: Array<{ id: number; name: string; kind: Kind; routes: string[] }> = [];
    for (const r of rows) {
      if (EXCLUDED_NAMES.has(r.name)) continue;
      const id = Number(r.id);
      const routed = routesByAccount.has(id);
      const isAssetCash = r.root === "Asset" && /^(caisse|cash)\b/i.test(r.name);
      if (!canonical.has(r.name) && !routed && !isAssetCash) continue;
      const kind: Kind =
        r.name === TREASURY_ACCOUNT_NAMES.cash ? "cash_central"
        : r.name === TREASURY_ACCOUNT_NAMES.bank ? "bank"
        : r.name === TREASURY_ACCOUNT_NAMES.mobile_money ? "mobile_money"
        : "cash_sub";
      out.push({ id, name: r.name, kind, routes: routesByAccount.get(id) ?? [] });
    }
    return out;
  }

  private assertRouteModule(module: string) {
    if (!(TREASURY_ROUTE_MODULES as readonly string[]).includes(module)) {
      throw new BadRequestException(`Module inconnu "${module}" (attendu : ${TREASURY_ROUTE_MODULES.join(", ")}).`);
    }
  }

  /** Routes de sous-caisse de l'org (actives ET inactives), avec le nom du compte. */
  async listRoutes(orgId: number) {
    const rows = await this.db
      .select({
        role: transactionTypeRules.role,
        accountId: transactionTypeRules.accountId,
        isActive: transactionTypeRules.isActive,
        accountName: subAccounts.name,
      })
      .from(transactionTypeRules)
      .leftJoin(subAccounts, and(eq(subAccounts.id, transactionTypeRules.accountId), eq(subAccounts.organizationId, orgId)))
      .where(and(eq(transactionTypeRules.organizationId, orgId), eq(transactionTypeRules.type, TREASURY_ROUTE_TYPE)))
      .orderBy(asc(transactionTypeRules.role));
    return rows.map((r) => ({
      module: String(r.role).replace(/:cash$/, ""),
      role: r.role,
      accountId: Number(r.accountId),
      accountName: r.accountName ?? null,
      isActive: Number(r.isActive) === 1,
    }));
  }

  /**
   * Upsert d'UNE route (module) : cree la ligne ou reactive/met a jour l'existante (contrainte unique
   * org+type+role), sans toucher aux autres modules. Cible : caisse (Cash central ou sous-caisse) de l'org,
   * jamais Bank / Mobile Money / Ecart de caisse.
   */
  async setRoute(module: string, accountId: number, orgId: number) {
    this.assertRouteModule(module);
    const target = (await this.treasuryAccountRows(orgId)).find((a) => a.id === Number(accountId));
    if (!target) throw new NotFoundException("Compte de tresorerie introuvable pour cette organisation.");
    if (target.kind === "bank" || target.kind === "mobile_money") {
      throw new BadRequestException("Une route ne peut cibler qu'une caisse (especes), pas Bank ni Mobile Money.");
    }
    await this.db
      .insert(transactionTypeRules)
      .values({
        organizationId: orgId,
        type: TREASURY_ROUTE_TYPE,
        role: treasuryRouteRole(module),
        accountId: target.id,
        side: "DEBIT",
        formula: "amount",
        sortOrder: 0,
        isActive: 1,
      })
      .onDuplicateKeyUpdate({ set: { accountId: target.id, side: "DEBIT", isActive: 1 } });
    return { module, role: treasuryRouteRole(module), accountId: target.id, accountName: target.name, isActive: true };
  }

  /** Desactive (soft) la route d'un module ; les autres modules ne sont pas touches. */
  async clearRoute(module: string, orgId: number) {
    this.assertRouteModule(module);
    await this.db
      .update(transactionTypeRules)
      .set({ isActive: 0 })
      .where(
        and(
          eq(transactionTypeRules.organizationId, orgId),
          eq(transactionTypeRules.type, TREASURY_ROUTE_TYPE),
          eq(transactionTypeRules.role, treasuryRouteRole(module)),
        ),
      );
    return { module, isActive: false };
  }

  /** true si l'id est un compte de tresorerie de l'org. */
  async isTreasuryAccount(orgId: number, accountId: number): Promise<boolean> {
    return (await this.treasuryAccountRows(orgId)).some((a) => a.id === Number(accountId));
  }

  async listTreasuryAccounts(orgId: number) {
    const accts = await this.treasuryAccountRows(orgId);
    if (!accts.length) return [];
    const bal = await this.db
      .select({
        accountId: journalEntryLines.accountId,
        currencyId: journalEntries.currencyId,
        currencyCode: currencies.currencyCode,
        currencySymbol: currencies.currencySymbol,
        debit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'DEBIT' then ${journalEntryLines.amount} else 0 end), 0)`,
        credit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'CREDIT' then ${journalEntryLines.amount} else 0 end), 0)`,
      })
      .from(journalEntryLines)
      .innerJoin(journalEntries, eq(journalEntries.id, journalEntryLines.entryId))
      .leftJoin(currencies, eq(currencies.id, journalEntries.currencyId))
      .where(
        and(
          eq(journalEntryLines.organizationId, orgId),
          eq(journalEntries.organizationId, orgId),
          inArray(journalEntryLines.accountId, accts.map((a) => a.id)),
        ),
      )
      .groupBy(journalEntryLines.accountId, journalEntries.currencyId);
    return accts.map((a) => ({
      ...a,
      balances: bal
        .filter((b) => Number(b.accountId) === a.id)
        .map((b) => {
          const d = decimalToCents(b.debit);
          const c = decimalToCents(b.credit);
          return {
            currencyId: b.currencyId ?? null,
            currencyCode: b.currencyCode ?? null,
            code: b.currencyCode ?? null,
            currencySymbol: b.currencySymbol ?? null,
            symbol: b.currencySymbol ?? null,
            totalDebit: centsToString(d),
            totalCredit: centsToString(c),
            balance: centsToString(d - c),
          };
        }),
    }));
  }

  private async assertCurrency(currencyId: number) {
    const [cur] = await this.db
      .select({ id: currencies.id, status: currencies.status })
      .from(currencies)
      .where(eq(currencies.id, Number(currencyId)))
      .limit(1);
    if (!cur || cur.status !== "true") throw new BadRequestException("Devise inconnue ou inactive.");
  }

  private async balanceCents(orgId: number, accountId: number, currencyId: number): Promise<bigint> {
    const [r] = await this.db
      .select({
        debit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'DEBIT' then ${journalEntryLines.amount} else 0 end), 0)`,
        credit: sql<string>`coalesce(sum(case when ${journalEntryLines.side} = 'CREDIT' then ${journalEntryLines.amount} else 0 end), 0)`,
      })
      .from(journalEntryLines)
      .innerJoin(journalEntries, eq(journalEntries.id, journalEntryLines.entryId))
      .where(
        and(
          eq(journalEntryLines.organizationId, orgId),
          eq(journalEntryLines.accountId, accountId),
          eq(journalEntries.currencyId, currencyId),
        ),
      );
    return decimalToCents(r?.debit) - decimalToCents(r?.credit);
  }

  private parseDate(date: unknown): Date {
    const d = date ? new Date(String(date)) : new Date();
    if (Number.isNaN(d.getTime())) throw new BadRequestException("Date invalide.");
    return d;
  }

  async transfer(
    input: {
      fromAccountId: number;
      toAccountId: number;
      amount: number;
      currencyId: number;
      date?: string;
      description?: string;
      idempotencyKey?: string;
    },
    orgId: number,
    userId?: number,
  ) {
    const cents = parseAmountToCents(input.amount);
    const from = Number(input.fromAccountId);
    const to = Number(input.toAccountId);
    if (from === to) throw new BadRequestException("Les comptes source et destination doivent etre differents.");
    await this.assertCurrency(input.currencyId);
    const treasury = await this.treasuryAccountRows(orgId);
    const ids = new Set(treasury.map((a) => a.id));
    if (!ids.has(from) || !ids.has(to)) {
      throw new NotFoundException("Compte de tresorerie introuvable pour cette organisation.");
    }
    const fromName = treasury.find((a) => a.id === from)!.name;
    const toName = treasury.find((a) => a.id === to)!.name;
    const before = await this.balanceCents(orgId, from, Number(input.currencyId));
    const amount = centsToString(cents);
    const particulars = (input.description?.trim() || `Transfert de tresorerie ${fromName} -> ${toName}`).slice(0, 250);
    const key = input.idempotencyKey?.trim()
      ? `treasury_transfer:${input.idempotencyKey.trim()}`
      : `treasury_transfer:${randomUUID()}`;
    const res = await this.ledger.post(
      {
        date: this.parseDate(input.date),
        particulars,
        sourceModule: TREASURY_TRANSFER_MODULE,
        currencyId: Number(input.currencyId),
        idempotencyKey: key,
        lines: [
          { accountId: to, side: "DEBIT", amount: Number(amount), description: `Entree ${toName}` },
          { accountId: from, side: "CREDIT", amount: Number(amount), description: `Sortie ${fromName}` },
        ],
      },
      orgId,
      userId,
    );
    const after = before - cents;
    const idempotent = (res as { idempotent?: boolean }).idempotent === true;
    return {
      id: res.id,
      idempotent,
      amount,
      ...(!idempotent && after < 0n
        ? { warning: `La caisse source "${fromName}" devient negative (${centsToString(after)}).` }
        : {}),
    };
  }

  async cancel(entryId: number, reason: string, orgId: number, userId?: number) {
    if (!reason || !reason.trim()) throw new BadRequestException("Un motif d'annulation est obligatoire.");
    const [entry] = await this.db
      .select({
        id: journalEntries.id,
        sourceModule: journalEntries.sourceModule,
        status: journalEntries.status,
        reversalOfId: journalEntries.reversalOfId,
        reversedById: journalEntries.reversedById,
      })
      .from(journalEntries)
      .where(and(eq(journalEntries.id, Number(entryId)), eq(journalEntries.organizationId, orgId)))
      .limit(1);
    if (!entry || ![TREASURY_TRANSFER_MODULE, TREASURY_CONTRIBUTION_MODULE].includes(String(entry.sourceModule))) {
      throw new NotFoundException("Transfert ou apport de tresorerie introuvable.");
    }
    // Une contre-passation (qui copie le sourceModule de l'originale) ne s'annule pas ; une ecriture deja annulee non plus.
    if (entry.reversalOfId != null) {
      throw new BadRequestException("Cette ecriture est une contre-passation : elle ne peut pas etre annulee.");
    }
    if (entry.reversedById != null || entry.status === "reversed") {
      throw new ConflictException("Cette ecriture est deja annulee.");
    }
    return this.ledger.reverse(Number(entryId), reason.trim(), orgId, userId);
  }

  /** « Compte courant associe » de l'org (passif) ; cree sous la racine Liability si absent. */
  async resolvePartnerAccount(orgId: number): Promise<number> {
    const found = await this.db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.name, PARTNER_ACCOUNT_NAME), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id))
      .limit(1);
    if (found.length) return Number(found[0].id);
    const roots = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.name, "Liability"), eq(accounts.organizationId, orgId)))
      .orderBy(asc(accounts.id))
      .limit(1);
    if (!roots.length) throw new BadRequestException("Compte racine Liability introuvable pour cette organisation.");
    const [res] = await this.db.insert(subAccounts).values({
      organizationId: orgId,
      name: PARTNER_ACCOUNT_NAME,
      accountId: roots[0].id,
      status: "true",
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    } as any);
    return Number((res as any).insertId);
  }

  /** Apport : DEBIT tresorerie / CREDIT Compte courant associe. */
  async contribute(
    input: { toAccountId: number; amount: number; currencyId: number; date?: string; description?: string; idempotencyKey?: string },
    orgId: number,
    userId?: number,
  ) {
    const cents = parseAmountToCents(input.amount);
    await this.assertCurrency(input.currencyId);
    const treasury = await this.treasuryAccountRows(orgId);
    const dest = treasury.find((a) => a.id === Number(input.toAccountId));
    if (!dest) throw new NotFoundException("Compte de tresorerie introuvable pour cette organisation.");
    const partnerId = await this.resolvePartnerAccount(orgId);
    const amount = centsToString(cents);
    const res = await this.ledger.post(
      {
        date: this.parseDate(input.date),
        particulars: (input.description?.trim() || `Apport en compte courant associe -> ${dest.name}`).slice(0, 250),
        sourceModule: TREASURY_CONTRIBUTION_MODULE,
        currencyId: Number(input.currencyId),
        idempotencyKey: input.idempotencyKey?.trim()
          ? `treasury_contribution:${input.idempotencyKey.trim()}`
          : `treasury_contribution:${randomUUID()}`,
        lines: [
          { accountId: dest.id, side: "DEBIT", amount: Number(amount), description: `Apport ${dest.name}` },
          { accountId: partnerId, side: "CREDIT", amount: Number(amount), description: PARTNER_ACCOUNT_NAME },
        ],
      },
      orgId,
      userId,
    );
    return { id: res.id, idempotent: (res as { idempotent?: boolean }).idempotent === true, amount };
  }
}
