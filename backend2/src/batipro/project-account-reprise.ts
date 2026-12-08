/**
 * Reprise historique du compte reserve des chantiers BatiPro.
 *
 * Regle (par chantier, par devise, jamais de melange de devises) :
 *  1. Cree (sans doublon) le compte "Caisse chantier <code> - <nom>".
 *  2. Les apports ACTIFS et comptabilises (credites a l'origine dans la caisse generale) sont deplaces vers le
 *     compte chantier : Debit compte chantier / Credit caisse d'origine (module batipro_account_funding).
 *  3. Les paiements passes (Credit caisse generale, non extournes) sont re-sources dans l'ordre chronologique
 *     (apports avant paiements a date egale) JUSQU'A CONCURRENCE du solde courant du compte chantier dans la devise :
 *     Debit caisse d'origine / Credit compte chantier (module batipro_account_cover), partiellement si besoin.
 *     Le reste de chaque paiement n'est pas touche : il reste "Avance par la Caisse".
 *  Effet : le compte chantier ne devient jamais negatif ; le depassement (Depense > Recu) apparait en avance Caisse.
 *  Apports/paiements deja passes par le compte chantier (nouveau flux) comptent dans le solde sans nouvelle ecriture.
 *
 * Idempotent (cles batipro-account:fund:<fondsId> / batipro-account:cover:<ecritureId>), aucun DELETE, passe par
 * LedgerService.post et ensureProjectFundAccount.
 *
 * Usage (backend2/, ou dist/ en conteneur) :
 *   node dist/src/batipro/project-account-reprise.js --org=1 --project=4            (dry-run, defaut)
 *   node dist/src/batipro/project-account-reprise.js --org=1 --project=4 --apply
 * Options : --user=<id> (auteur des ecritures). Sans --project : tous les chantiers actifs de l'org.
 */
import "reflect-metadata";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  accounts,
  batiproProjectFunds,
  batiproProjects,
  currencies,
  journalEntries,
  journalEntryLines,
  projects,
  subAccounts,
} from "../database/schema";
import type { Database } from "../database/types";
import {
  ACCOUNT_COVER_MODULE,
  ACCOUNT_FUNDING_MODULE,
  centsToDecimal,
  decimalStringToCents,
  ensureProjectFundAccount,
  isGeneralTreasuryLine,
} from "./project-account";

const ZERO = BigInt(0);

export type RepriseFund = { fundId: number; date: string; currencyId: number; cents: bigint; fromAccountId: number | null; onProjectAccount: boolean };
export type ReprisePayment = { entryId: number; date: string; currencyId: number; cents: bigint; accountId: number; reference: string; fromProjectAccount: boolean };

export type RepriseAction =
  | { kind: "transfer_fund"; key: string; fundId: number; date: string; currencyId: number; cents: bigint; fromAccountId: number }
  | { kind: "cover_payment"; key: string; entryId: number; date: string; currencyId: number; cents: bigint; toAccountId: number; reference: string };

export type RepriseTotals = { currencyId: number; received: bigint; coveredByAccount: bigint; advancedByCaisse: bigint; accountBalance: bigint };

/** Plan pur : evenements tries (date, apports d'abord, id), couverture des paiements dans la limite du solde. */
export function buildRepricePlan(funds: RepriseFund[], payments: ReprisePayment[]) {
  type Ev = { t: "fund"; f: RepriseFund } | { t: "pay"; p: ReprisePayment };
  const events: { date: string; order: number; id: number; ev: Ev }[] = [
    ...funds.map((f) => ({ date: f.date, order: 0, id: f.fundId, ev: { t: "fund", f } as Ev })),
    ...payments.map((p) => ({ date: p.date, order: 1, id: p.entryId, ev: { t: "pay", p } as Ev })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order || a.id - b.id));

  const balance = new Map<number, bigint>();
  const tot = new Map<number, RepriseTotals>();
  const t = (cur: number) => {
    let r = tot.get(cur);
    if (!r) { r = { currencyId: cur, received: ZERO, coveredByAccount: ZERO, advancedByCaisse: ZERO, accountBalance: ZERO }; tot.set(cur, r); }
    return r;
  };
  const actions: RepriseAction[] = [];
  const warnings: string[] = [];
  for (const { ev } of events) {
    if (ev.t === "fund") {
      const f = ev.f;
      balance.set(f.currencyId, (balance.get(f.currencyId) ?? ZERO) + f.cents);
      t(f.currencyId).received += f.cents;
      if (!f.onProjectAccount) {
        if (f.fromAccountId == null) { warnings.push(`Apport #${f.fundId} : compte d'origine introuvable, ignore.`); balance.set(f.currencyId, (balance.get(f.currencyId) ?? ZERO) - f.cents); t(f.currencyId).received -= f.cents; continue; }
        actions.push({ kind: "transfer_fund", key: `batipro-account:fund:${f.fundId}`, fundId: f.fundId, date: f.date, currencyId: f.currencyId, cents: f.cents, fromAccountId: f.fromAccountId });
      }
    } else {
      const p = ev.p;
      const bal = balance.get(p.currencyId) ?? ZERO;
      if (p.fromProjectAccount) {
        balance.set(p.currencyId, bal - p.cents);
        t(p.currencyId).coveredByAccount += p.cents;
        continue;
      }
      const cover = bal > ZERO ? (bal < p.cents ? bal : p.cents) : ZERO;
      if (cover > ZERO) {
        actions.push({ kind: "cover_payment", key: `batipro-account:cover:${p.entryId}`, entryId: p.entryId, date: p.date, currencyId: p.currencyId, cents: cover, toAccountId: p.accountId, reference: p.reference });
        balance.set(p.currencyId, bal - cover);
        t(p.currencyId).coveredByAccount += cover;
      }
      t(p.currencyId).advancedByCaisse += p.cents - cover;
    }
  }
  for (const [cur, b] of balance) t(cur).accountBalance = b;
  return { actions, warnings, totals: [...tot.values()].sort((a, b) => a.currencyId - b.currencyId) };
}

// --------------------------------------------------------------------------- lecture

const day = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? "")).slice(0, 10);

export async function loadRepriseInput(db: Database, orgId: number, projectId: number, fundAccountId: number | null) {
  const [analytic] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.organizationId, orgId), eq(projects.sourceSystem, "batipro"), eq(projects.externalRef, String(projectId))))
    .limit(1);
  if (!analytic) return { funds: [] as RepriseFund[], payments: [] as ReprisePayment[], analyticProjectId: null as number | null };
  const analyticProjectId = Number(analytic.id);

  const lines = await db
    .select({
      entryId: journalEntries.id, date: journalEntries.date, reference: journalEntries.reference, module: journalEntries.sourceModule,
      relatedId: journalEntries.relatedId, status: journalEntries.status, reversalOfId: journalEntries.reversalOfId, currencyId: journalEntries.currencyId,
      accountId: journalEntryLines.accountId, accountName: subAccounts.name, rootName: accounts.name, side: journalEntryLines.side,
      amount: journalEntryLines.amount, description: journalEntryLines.description,
    })
    .from(journalEntryLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalEntryLines.entryId))
    .innerJoin(subAccounts, eq(subAccounts.id, journalEntryLines.accountId))
    .leftJoin(accounts, eq(accounts.id, subAccounts.accountId))
    .where(and(
      eq(journalEntryLines.organizationId, orgId),
      eq(journalEntries.organizationId, orgId),
      eq(journalEntryLines.projectId, analyticProjectId),
      inArray(journalEntries.sourceModule, ["batipro", "batipro_funding"]),
    ))
    .orderBy(asc(journalEntries.date), asc(journalEntries.id));

  const fundRows = await db
    .select()
    .from(batiproProjectFunds)
    .where(and(eq(batiproProjectFunds.organizationId, orgId), eq(batiproProjectFunds.projectId, projectId), eq(batiproProjectFunds.isActive, 1)));
  const funds: RepriseFund[] = [];
  for (const f of fundRows) {
    if (f.ledgerEntryId == null || f.ledgerStatus !== "posted") continue;
    const debit = lines.find((l) => l.entryId === Number(f.ledgerEntryId) && l.side === "DEBIT");
    if (!debit) continue;
    const onAccount = fundAccountId != null && Number(debit.accountId) === fundAccountId;
    funds.push({
      fundId: Number(f.id), date: day(f.receivedAt), currencyId: Number(f.currencyId), cents: decimalStringToCents(f.amount),
      fromAccountId: !onAccount && isGeneralTreasuryLine({ rootName: debit.rootName ?? null, accountName: debit.accountName, accountId: Number(debit.accountId) }, fundAccountId) ? Number(debit.accountId) : null,
      onProjectAccount: onAccount,
    });
  }

  const payments: ReprisePayment[] = [];
  for (const l of lines) {
    if (l.module !== "batipro" || l.side !== "CREDIT" || l.reversalOfId != null || l.status !== "posted") continue;
    if (!/^batipro_supplier_(payment|advance):/.test(String(l.description ?? ""))) continue;
    const fromProject = fundAccountId != null && Number(l.accountId) === fundAccountId;
    if (!fromProject && !isGeneralTreasuryLine({ rootName: l.rootName ?? null, accountName: l.accountName, accountId: Number(l.accountId) }, fundAccountId)) continue;
    payments.push({
      entryId: Number(l.entryId), date: day(l.date), currencyId: Number(l.currencyId), cents: decimalStringToCents(l.amount),
      accountId: Number(l.accountId), reference: String(l.reference ?? ""), fromProjectAccount: fromProject,
    });
  }
  return { funds, payments, analyticProjectId };
}

// --------------------------------------------------------------------------- application

export interface RepriseDeps {
  db: Database;
  ledger: { post(input: any, orgId: number, userId?: number): Promise<{ id: number; deferred?: boolean; idempotent?: boolean }> };
  log?: (m: string) => void;
}

export async function applyRepricePlan(
  deps: RepriseDeps, orgId: number, projectId: number, accountId: number, analyticProjectId: number | undefined,
  actions: RepriseAction[], userId?: number,
) {
  let posted = 0;
  let idempotent = 0;
  for (const a of actions) {
    const amount = Number(centsToDecimal(a.cents));
    const dim = analyticProjectId != null ? { projectId: analyticProjectId } : {};
    const isFund = a.kind === "transfer_fund";
    const res = await deps.ledger.post(
      {
        date: a.date,
        reference: isFund ? `FONDS-${a.fundId}-COMPTE` : (a.reference || `PAIE-${a.entryId}`).slice(0, 56) + "-COMPTE",
        particulars: isFund
          ? `Apport fonds #${a.fundId} verse au compte chantier (reprise)`
          : `Paiement ecriture #${a.entryId} couvert par le compte chantier (reprise)`,
        sourceModule: isFund ? ACCOUNT_FUNDING_MODULE : ACCOUNT_COVER_MODULE,
        relatedId: String(isFund ? a.fundId : a.entryId),
        currencyId: a.currencyId,
        idempotencyKey: a.key,
        skipApprovalGate: true,
        lines: isFund
          ? [
              { accountId, side: "DEBIT", amount, description: "Compte chantier (apport)", ...dim },
              { accountId: a.fromAccountId, side: "CREDIT", amount, description: "Sortie caisse d'origine - apport chantier", ...dim },
            ]
          : [
              { accountId: a.toAccountId, side: "DEBIT", amount, description: "Caisse d'origine (couverture)", ...dim },
              { accountId, side: "CREDIT", amount, description: "Compte chantier (couverture du paiement)", ...dim },
            ],
      },
      orgId,
      userId,
    );
    if (res.idempotent) idempotent++; else posted++;
    deps.log?.(`${a.key} -> ${res.idempotent ? "deja fait" : `ecriture #${res.id}`}`);
  }
  return { posted, idempotent };
}

export function formatPlan(label: string, plan: ReturnType<typeof buildRepricePlan>, codes: Map<number, string>, apply: boolean) {
  const c = (id: number) => codes.get(id) ?? `devise ${id}`;
  const out = [`=== ${label} (${apply ? "APPLY" : "DRY-RUN"}) ===`];
  for (const a of plan.actions) {
    out.push(a.kind === "transfer_fund"
      ? `  apport #${a.fundId} (${a.date}) : ${centsToDecimal(a.cents)} ${c(a.currencyId)} caisse #${a.fromAccountId} -> compte chantier`
      : `  paiement ecriture #${a.entryId} (${a.date}) : ${centsToDecimal(a.cents)} ${c(a.currencyId)} couvert par le compte chantier`);
  }
  for (const w of plan.warnings) out.push(`  ATTENTION ${w}`);
  for (const t of plan.totals) {
    out.push(`  ${c(t.currencyId)} : recu ${centsToDecimal(t.received)} | couvert par le compte ${centsToDecimal(t.coveredByAccount)} | avance par la Caisse ${centsToDecimal(t.advancedByCaisse)} | solde compte chantier ${centsToDecimal(t.accountBalance)}`);
  }
  if (!plan.actions.length) out.push("  rien a faire.");
  return out.join("\n");
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (n: string) => argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
  const orgId = Number(arg("org"));
  const projectArg = arg("project") ? Number(arg("project")) : null;
  const userId = arg("user") ? Number(arg("user")) : undefined;
  const apply = argv.includes("--apply");
  if (!(orgId > 0)) throw new Error("Parametres requis : --org=<id> [--project=<id>] [--apply] [--user=<id>]");
  const { db, connection } = await import("../database/seed.db");
  try {
    const codeRows = await (db as Database).select({ id: currencies.id, code: currencies.currencyCode }).from(currencies);
    const codes = new Map<number, string>(codeRows.map((r) => [Number(r.id), String(r.code ?? "")]));
    const projs = await (db as Database)
      .select({ id: batiproProjects.id, code: batiproProjects.code, name: batiproProjects.name, fundAccountId: batiproProjects.fundAccountId })
      .from(batiproProjects)
      .where(and(eq(batiproProjects.organizationId, orgId), eq(batiproProjects.isActive, 1), ...(projectArg ? [eq(batiproProjects.id, projectArg)] : [])));
    const { LedgerService } = await import("../ledger/ledger.service");
    const ledger = new LedgerService(db as Database);
    for (const p of projs) {
      let accountId = p.fundAccountId != null ? Number(p.fundAccountId) : null;
      const input = await loadRepriseInput(db as Database, orgId, Number(p.id), accountId);
      const plan = buildRepricePlan(input.funds, input.payments);
      console.log(formatPlan(`${p.code} - ${p.name}${accountId == null ? " (compte a creer)" : ""}`, plan, codes, apply));
      if (!apply || !plan.actions.length) continue;
      accountId = await ensureProjectFundAccount(db as Database, orgId, Number(p.id));
      const done = await applyRepricePlan({ db: db as Database, ledger: ledger as any, log: (m) => console.log(`  ${m}`) }, orgId, Number(p.id), accountId, input.analyticProjectId ?? undefined, plan.actions, userId);
      console.log(`  termine : ${JSON.stringify(done)}`);
    }
    if (!apply) console.log("\nDRY-RUN : aucune ecriture, aucun compte cree. Relancer avec --apply pour appliquer.");
  } finally {
    await connection.end();
  }
}

if ((require.main === module || require.main === undefined) && !process.env.JEST_WORKER_ID) {
  main().catch((e) => {
    console.error(`ERREUR : ${(e as Error).message}`);
    process.exit(1);
  });
}
