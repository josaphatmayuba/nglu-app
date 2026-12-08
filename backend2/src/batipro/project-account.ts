import { BadRequestException } from "@nestjs/common";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { accounts, batiproProjects, subAccounts } from "../database/schema";
import type { Database } from "../database/types";

// Compte reserve par chantier BatiPro : sous-compte Asset "Caisse chantier <code> - <nom>".
// Logique pure (cle de source, defaut, "avance par la Caisse") + creation paresseuse idempotente.
// Tout en CENTIMES entiers (BigInt), jamais d'arrondi, jamais d'addition inter-devises.

/** Modules d'ecriture comptes dans "Avance par la Caisse" : paiements BatiPro + couvertures de reprise. */
export const ADVANCE_SOURCE_MODULES = ["batipro", "batipro_account_cover"] as const;
/** Modules de la reprise : apports deplaces vers le compte chantier / couverture des paiements passes. */
export const ACCOUNT_FUNDING_MODULE = "batipro_account_funding";
export const ACCOUNT_COVER_MODULE = "batipro_account_cover";

export function projectAccountName(project: { code?: string | null; name?: string | null; id: number }): string {
  const code = String(project.code ?? "").trim() || `#${project.id}`;
  const name = String(project.name ?? "").trim();
  return (name ? `Caisse chantier ${code} - ${name}` : `Caisse chantier ${code}`).slice(0, 255);
}

export type PaymentSourceChoice =
  | { kind: "project_fund" }
  | { kind: "treasury"; method: "cash" | "bank" | "mobile_money" }
  | { kind: "account"; accountId: number };

/** "project_fund" | "treasury:cash|bank|mobile_money" | "treasury:<id sous-caisse>" ; absent = null (comportement historique). */
export function parsePaymentSource(raw: unknown): PaymentSourceChoice | null {
  if (raw == null || raw === "") return null;
  const s = String(raw).trim();
  if (s === "project_fund") return { kind: "project_fund" };
  const m = /^treasury:(cash|bank|mobile_money|\d+)$/.exec(s);
  if (!m) throw new BadRequestException("Compte source invalide (attendu : project_fund, treasury:cash|bank|mobile_money ou treasury:<id>).");
  if (/^\d+$/.test(m[1])) {
    const id = Number(m[1]);
    if (!(id > 0)) throw new BadRequestException("Compte source invalide.");
    return { kind: "account", accountId: id };
  }
  return { kind: "treasury", method: m[1] as "cash" | "bank" | "mobile_money" };
}

export type SourceBalance = { currencyId: number | null; balanceCents: bigint };

/**
 * Cle par defaut : le compte chantier s'il existe ET que son solde dans la devise du paiement couvre le montant
 * (sans montant : solde strictement positif dans la devise), sinon la Caisse.
 */
export function defaultSourceKey(
  hasAccount: boolean,
  balances: SourceBalance[],
  currencyId: number | null,
  amountCents?: bigint | null,
): "project_fund" | "treasury:cash" {
  if (!hasAccount) return "treasury:cash";
  const bal = balances.find((b) => b.currencyId === currencyId)?.balanceCents ?? BigInt(0);
  const need = amountCents != null && amountCents > BigInt(0) ? amountCents : BigInt(1);
  return bal >= need ? "project_fund" : "treasury:cash";
}

export type AdvanceLine = {
  entryId: number;
  date: string;
  label: string;
  currencyId: number | null;
  accountId: number;
  accountName: string;
  rootName: string | null;
  side: string;
  amount: string | number;
};

const TREASURY_NAME = /^(caisse|cash|bank|mobile money)\b/i;

/** Compte de tresorerie (Asset : Cash / Bank / Mobile Money / Caisse ...) autre que le compte chantier. */
export function isGeneralTreasuryLine(l: { rootName: string | null; accountName: string; accountId: number }, projectAccountId: number | null): boolean {
  if (l.rootName !== "Asset") return false;
  if (projectAccountId != null && l.accountId === projectAccountId) return false;
  return TREASURY_NAME.test(String(l.accountName ?? "").trim());
}

const toCentsStr = (v: string | number | null | undefined): bigint => {
  const s = String(v ?? "0").trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return BigInt(0);
  const c = BigInt(m[2]) * BigInt(100) + BigInt(((m[3] ?? "") + "00").slice(0, 2));
  return m[1] === "-" ? -c : c;
};
export const centsToDecimal = (c: bigint): string => {
  const neg = c < BigInt(0);
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}${a / BigInt(100)}.${String(a % BigInt(100)).padStart(2, "0")}`;
};
export { toCentsStr as decimalStringToCents };

/**
 * "Avance par la Caisse" : sorties nettes (credit - debit, extournes et couvertures comprises) des comptes de
 * tresorerie generaux pour les ecritures du chantier. Les ecritures du chantier sont deja filtrees par module
 * (paiements BatiPro + couvertures de reprise) par l'appelant ; aucune ecriture fictive. Par devise, jamais melangees.
 */
export function computeAdvancedByCaisse(lines: AdvanceLine[], projectAccountId: number | null) {
  const byCur = new Map<number | null, bigint>();
  const detail: { entry_id: number; date: string; label: string; currency_id: number | null; amount: string }[] = [];
  for (const l of lines) {
    if (!isGeneralTreasuryLine(l, projectAccountId)) continue;
    const c = toCentsStr(l.amount);
    const signed = l.side === "CREDIT" ? c : -c;
    byCur.set(l.currencyId, (byCur.get(l.currencyId) ?? BigInt(0)) + signed);
    detail.push({ entry_id: l.entryId, date: l.date, label: l.label, currency_id: l.currencyId, amount: centsToDecimal(signed) });
  }
  // Le total par devise est net : une ligne payee puis extournee se compense.
  const totals = [...byCur.entries()].map(([currencyId, cents]) => ({ currencyId, cents }));
  return { totals, detail };
}

/**
 * Compte reserve du chantier : cree a la demande, sans doublon (le lien batipro_projects.fund_account_id fait foi,
 * a defaut un sous-compte actif de meme nom est reutilise). Lien pose seulement s'il est encore vide.
 */
export async function ensureProjectFundAccount(db: Database, orgId: number, projectId: number): Promise<number> {
  const [project] = await db
    .select({ id: batiproProjects.id, code: batiproProjects.code, name: batiproProjects.name, fundAccountId: batiproProjects.fundAccountId })
    .from(batiproProjects)
    .where(and(eq(batiproProjects.id, projectId), eq(batiproProjects.organizationId, orgId)))
    .limit(1);
  if (!project) throw new BadRequestException("Chantier introuvable.");
  if (project.fundAccountId != null) {
    const [ok] = await db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.id, Number(project.fundAccountId)), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .limit(1);
    if (ok) return Number(ok.id);
  }
  const name = projectAccountName(project);
  const [found] = await db
    .select({ id: subAccounts.id })
    .from(subAccounts)
    .where(and(eq(subAccounts.name, name), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
    .orderBy(asc(subAccounts.id))
    .limit(1);
  let accountId: number;
  if (found) {
    accountId = Number(found.id);
  } else {
    const [root] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.name, "Asset"), eq(accounts.organizationId, orgId)))
      .orderBy(asc(accounts.id))
      .limit(1);
    if (!root) throw new BadRequestException(`Compte racine Asset introuvable pour l'organisation ${orgId}.`);
    const [res] = await db.insert(subAccounts).values({
      organizationId: orgId,
      name,
      accountId: Number(root.id),
      status: "true",
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    } as any);
    accountId = Number((res as any).insertId);
  }
  await db
    .update(batiproProjects)
    .set({ fundAccountId: accountId })
    .where(and(eq(batiproProjects.id, projectId), eq(batiproProjects.organizationId, orgId), isNull(batiproProjects.fundAccountId)));
  return accountId;
}
