import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { DRIZZLE } from "../database/database.constants";
import { accountingPeriods, currencies, ledgerPendingEntries, subAccounts, workflows } from "../database/schema";
import type { Database } from "../database/types";
import { WorkflowService } from "../workflow/workflow.service";
import type { PostEntryInput } from "./ledger.service";

/** Module source des ecritures saisies dans l app Comptabilite (meme valeur que l ecran Projets > Depense). */
export const MANUAL_SOURCE_MODULE = "comptabilite";
/** Circuit d approbation des pieces de charge (meme cle que purchase / farmos_expense / payroll / maintenance). */
export const MANUAL_WORKFLOW_KEY = "exp_approval";

/**
 * Saisie d une ecriture SOUMISE A APPROBATION (jamais comptabilisee directement).
 * Une piece = une ecriture en attente (ledger_pending_entries) + une instance workflow.
 * A l approbation finale, WorkflowService.decide -> LedgerService.approveAndPost la comptabilise
 * (meme mecanique que les pieces deja gatees). Ce service n approuve jamais.
 */
@Injectable()
export class ManualApprovalService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** WorkflowService resolu a l execution (WorkflowModule importe LedgerModule : pas d import circulaire). */
  private workflow(): WorkflowService {
    return this.moduleRef.get(WorkflowService, { strict: false });
  }

  async submit(input: PostEntryInput, orgId: number, userId?: number) {
    const lines = input.lines ?? [];
    if (lines.length < 2) throw new BadRequestException("Une ecriture exige au moins 2 lignes.");
    if (!input.particulars || !String(input.particulars).trim()) throw new BadRequestException("Libelle obligatoire.");

    // Montants exacts : 2 decimales max, jamais arrondis ; equilibre en centimes entiers.
    let debit = 0;
    let credit = 0;
    for (const l of lines) {
      if (l.side !== "DEBIT" && l.side !== "CREDIT") throw new BadRequestException(`Sens invalide: ${l.side}.`);
      if (!(typeof l.amount === "number" && l.amount > 0) || !/^\d+(\.\d{1,2})?$/.test(String(l.amount))) {
        throw new BadRequestException("Chaque montant doit etre positif avec 2 decimales au plus.");
      }
      const [int, dec = ""] = String(l.amount).split(".");
      const cents = Number(int) * 100 + Number((dec + "00").slice(0, 2));
      if (l.side === "DEBIT") debit += cents;
      else credit += cents;
    }
    if (debit !== credit) throw new BadRequestException("Ecriture desequilibree (debit != credit).");

    // Bug #109 : jamais d ecriture en attente sans devise.
    if (input.currencyId == null) throw new BadRequestException("La devise est obligatoire.");
    const [cur] = await this.db
      .select({ id: currencies.id, status: currencies.status })
      .from(currencies)
      .where(eq(currencies.id, Number(input.currencyId)))
      .limit(1);
    if (!cur || cur.status !== "true") throw new BadRequestException("Devise inconnue ou inactive.");

    // Comptes : tous actifs et DE L ORG (jamais un compte d une autre organisation).
    const ids = [...new Set(lines.map((l) => Number(l.accountId)))];
    const own = await this.db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true"), inArray(subAccounts.id, ids)));
    if (own.length !== ids.length) throw new BadRequestException("Compte inconnu pour cette organisation.");

    // Periode : refuse tout de suite si la date tombe dans une periode cloturee.
    const date = input.date ? new Date(input.date) : new Date();
    if (Number.isNaN(date.getTime())) throw new BadRequestException("Date invalide.");
    const day = date.toISOString().slice(0, 10);
    const [closed] = await this.db
      .select({ name: accountingPeriods.name })
      .from(accountingPeriods)
      .where(
        and(
          eq(accountingPeriods.organizationId, orgId),
          eq(accountingPeriods.status, "closed"),
          sql`${accountingPeriods.startDate} <= ${day}`,
          sql`${accountingPeriods.endDate} >= ${day}`,
        ),
      )
      .limit(1);
    if (closed) throw new ConflictException(`Periode comptable "${closed.name}" cloturee au ${day}.`);

    // Circuit d approbation obligatoire : sans circuit actif, on refuse (jamais de comptabilisation directe).
    const [wf] = await this.db
      .select({ id: workflows.id })
      .from(workflows)
      .where(and(eq(workflows.organizationId, orgId), eq(workflows.key, MANUAL_WORKFLOW_KEY), eq(workflows.isActive, 1)))
      .limit(1);
    if (!wf) throw new BadRequestException(`Aucun circuit d'approbation "${MANUAL_WORKFLOW_KEY}" actif pour cette organisation.`);

    const relatedId = `manual:${randomUUID()}`;
    const payload: PostEntryInput = {
      date: date.toISOString(),
      reference: input.reference,
      particulars: String(input.particulars).trim(),
      sourceModule: MANUAL_SOURCE_MODULE,
      relatedId,
      currencyId: Number(input.currencyId),
      lines: lines.map((l) => ({
        accountId: Number(l.accountId),
        side: l.side,
        amount: l.amount,
        description: l.description,
        siteId: l.siteId,
        departmentId: l.departmentId,
        projectId: l.projectId,
        activityId: l.activityId,
      })),
    };

    const [pending] = await this.db
      .insert(ledgerPendingEntries)
      .values({ organizationId: orgId, sourceModule: MANUAL_SOURCE_MODULE, relatedId, payload: payload as any, status: "pending" })
      .$returningId();

    try {
      const inst = await this.workflow().submit(
        { workflowKey: MANUAL_WORKFLOW_KEY, entityType: MANUAL_SOURCE_MODULE, entityId: relatedId },
        orgId,
        userId,
      );
      return { status: "pending", pendingId: pending.id, instanceId: inst.id, relatedId };
    } catch (err) {
      // Pas d ecriture en attente orpheline (soft : statut, jamais de DELETE).
      await this.db
        .update(ledgerPendingEntries)
        .set({ status: "cancelled" })
        .where(and(eq(ledgerPendingEntries.id, pending.id), eq(ledgerPendingEntries.organizationId, orgId)));
      throw err;
    }
  }
}
