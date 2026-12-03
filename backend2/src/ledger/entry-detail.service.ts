import { Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import {
  accounts,
  currencies,
  journalEntries,
  realEstateMaintenanceCostPayments,
  realEstateMaintenanceCosts,
  realEstateMaintenanceRequests,
  realEstateProperties,
  subAccounts,
  users,
  workflowApprovals,
  workflowInstances,
} from "../database/schema";
import type { Database } from "../database/types";
import { LedgerService } from "./ledger.service";

/** Montant decimal DB (deja a 2 decimales) rendu en texte exact, sans arrondi. */
function exact(v: unknown): string {
  const s = String(v ?? "0");
  const n = Number(s);
  if (!Number.isFinite(n)) return "0.00";
  const cents = Math.round(n * 100);
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Detail enrichi d'une ecriture (lecture seule, org-scopee) : lignes avec nom de compte,
 * devise, auteur, ecritures liees (contre-passation), source metier, justificatif, approbation.
 * Reutilise LedgerService.findOne (meme controle d'acces aux ecritures contre-passees).
 */
@Injectable()
export class EntryDetailService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: LedgerService,
  ) {}

  async detail(entryId: number, orgId: number, roleId?: number) {
    const { entry, lines } = await this.ledger.findOne(entryId, orgId, roleId);

    const accIds = [...new Set(lines.map((l) => Number(l.accountId)))];
    const accRows = accIds.length
      ? await this.db
          .select({ id: subAccounts.id, name: subAccounts.name, parent: accounts.name })
          .from(subAccounts)
          .leftJoin(accounts, eq(accounts.id, subAccounts.accountId))
          .where(and(eq(subAccounts.organizationId, orgId), inArray(subAccounts.id, accIds)))
      : [];
    const accMap = new Map(accRows.map((a) => [Number(a.id), a]));

    const [cur] = entry.currencyId
      ? await this.db.select().from(currencies).where(eq(currencies.id, entry.currencyId)).limit(1)
      : [];

    const linkedIds = [entry.reversalOfId, entry.reversedById].filter((x): x is number => x != null);
    const linked = linkedIds.length
      ? await this.db
          .select({ id: journalEntries.id, reference: journalEntries.reference, particulars: journalEntries.particulars, date: journalEntries.date, status: journalEntries.status })
          .from(journalEntries)
          .where(and(eq(journalEntries.organizationId, orgId), inArray(journalEntries.id, linkedIds)))
      : [];
    const linkedOf = (id?: number | null) => (id != null ? linked.find((l) => Number(l.id) === Number(id)) ?? { id } : null);

    const userId = entry.createdBy;
    const [u] = userId
      ? await this.db
          .select({ firstName: users.firstName, lastName: users.lastName, username: users.username })
          .from(users)
          .where(and(eq(users.id, userId), eq(users.organizationId, orgId)))
          .limit(1)
      : [];
    const nameOf = (x?: { firstName: string | null; lastName: string | null; username: string } | null) =>
      x ? [x.firstName, x.lastName].filter(Boolean).join(" ") || x.username : null;

    // Approbation (gate) liee a la meme entite source.
    let approval: any = null;
    if (entry.sourceModule && entry.relatedId) {
      const [inst] = await this.db
        .select()
        .from(workflowInstances)
        .where(
          and(
            eq(workflowInstances.organizationId, orgId),
            eq(workflowInstances.entityType, entry.sourceModule),
            eq(workflowInstances.entityId, entry.relatedId),
          ),
        )
        .limit(1);
      if (inst) {
        const hist = await this.db
          .select()
          .from(workflowApprovals)
          .where(and(eq(workflowApprovals.organizationId, orgId), eq(workflowApprovals.instanceId, inst.id)))
          .orderBy(workflowApprovals.id);
        const apIds = [...new Set(hist.map((h) => h.approverId).filter((x): x is number => x != null))];
        const aps = apIds.length
          ? await this.db
              .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, username: users.username })
              .from(users)
              .where(and(eq(users.organizationId, orgId), inArray(users.id, apIds)))
          : [];
        approval = {
          instanceId: Number(inst.id),
          status: inst.status,
          history: hist.map((h) => ({
            step: h.step,
            decision: h.decision,
            comment: h.comment,
            at: h.createdAt,
            approverName: nameOf(aps.find((a) => Number(a.id) === Number(h.approverId))),
          })),
        };
      }
    }

    // Source metier : module + identifiant ; maintenance (versement mp:<id>) enrichie.
    const source: any = { module: entry.sourceModule ?? null, relatedId: entry.relatedId ?? null, label: null, receiptUrl: null };
    if (entry.sourceModule === "maintenance" && entry.relatedId?.startsWith("mp:")) {
      const payId = Number(entry.relatedId.slice(3));
      const [pay] = payId > 0
        ? await this.db
            .select()
            .from(realEstateMaintenanceCostPayments)
            .where(and(eq(realEstateMaintenanceCostPayments.organizationId, orgId), eq(realEstateMaintenanceCostPayments.id, payId)))
            .limit(1)
        : [];
      if (pay) {
        const [cost] = await this.db
          .select()
          .from(realEstateMaintenanceCosts)
          .where(and(eq(realEstateMaintenanceCosts.organizationId, orgId), eq(realEstateMaintenanceCosts.id, pay.costId)))
          .limit(1);
        const [ticket] = await this.db
          .select({ id: realEstateMaintenanceRequests.id, title: realEstateMaintenanceRequests.title, propertyId: realEstateMaintenanceRequests.propertyId })
          .from(realEstateMaintenanceRequests)
          .where(and(eq(realEstateMaintenanceRequests.organizationId, orgId), eq(realEstateMaintenanceRequests.id, pay.ticketId)))
          .limit(1);
        const [prop] = ticket
          ? await this.db
              .select({ name: realEstateProperties.name })
              .from(realEstateProperties)
              .where(and(eq(realEstateProperties.organizationId, orgId), eq(realEstateProperties.id, ticket.propertyId)))
              .limit(1)
          : [];
        source.label = `Maintenance — ticket #${pay.ticketId}${ticket?.title ? ` ${ticket.title}` : ""}${prop?.name ? ` (${prop.name})` : ""}`;
        source.ticketId = Number(pay.ticketId);
        source.costId = Number(pay.costId);
        source.paymentId = Number(pay.id);
        source.description = cost?.description ?? null;
        source.paymentMethod = pay.paymentMethod;
        source.receiptUrl = pay.receiptUrl ?? cost?.receiptUrl ?? null;
      }
    }

    return {
      entry: {
        id: Number(entry.id),
        date: entry.date,
        reference: entry.reference,
        particulars: entry.particulars,
        status: entry.status,
        reason: entry.reason,
        exchangeRate: entry.exchangeRate,
        createdAt: entry.createdAt,
        createdBy: userId ? { id: Number(userId), name: nameOf(u) } : null,
        currency: cur
          ? { id: Number(cur.id), code: cur.currencyCode ?? null, symbol: cur.currencySymbol ?? null }
          : null,
      },
      lines: lines.map((l) => ({
        id: Number(l.id),
        accountId: Number(l.accountId),
        accountName: accMap.get(Number(l.accountId))?.name ?? null,
        accountGroup: accMap.get(Number(l.accountId))?.parent ?? null,
        side: l.side,
        amount: exact(l.amount),
        description: l.description,
      })),
      totalDebit: exact(lines.filter((l) => l.side === "DEBIT").reduce((s, l) => s + Math.round(Number(l.amount) * 100), 0) / 100),
      totalCredit: exact(lines.filter((l) => l.side === "CREDIT").reduce((s, l) => s + Math.round(Number(l.amount) * 100), 0) / 100),
      reverses: linkedOf(entry.reversalOfId),
      reversedBy: linkedOf(entry.reversedById),
      source,
      approval,
    };
  }
}
