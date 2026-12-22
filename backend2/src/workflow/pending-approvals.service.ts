import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, inArray } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import { readOrgAppSetting } from "../app-settings/org-app-setting";
import {
  appSettings,
  currencies,
  ledgerPendingEntries,
  purchaseInvoices,
  realEstateMaintenanceCostPayments,
  realEstateMaintenanceCosts,
  realEstateMaintenanceRequests,
  realEstateProperties,
  realEstateUnits,
  subAccounts,
  suppliers,
  users,
  workflowApprovals,
  workflowInstances,
} from "../database/schema";
import type { Database } from "../database/types";

/** Montant exact (2 decimales, sans arrondi metier) a partir de nombres deja a 2 decimales. */
function sumExact(values: number[]): string {
  const cents = values.reduce((s, v) => s + Math.round(Number(v || 0) * 100), 0);
  const neg = cents < 0;
  const abs = Math.abs(cents);
  return `${neg ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function exact(v: unknown): string {
  return sumExact([Number(v ?? 0)]);
}

/**
 * Lecture enrichie de la file d'approbation (gate de comptabilisation).
 * Lecture seule, org-scopee. Source du detail : payload de ledger_pending_entries
 * (libelle, date, devise, lignes) + jointures par module (maintenance, achats).
 * Une source inconnue renvoie ce que le payload fournit.
 */
@Injectable()
export class PendingApprovalsService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async list(orgId: number, status = "pending") {
    const insts = await this.db
      .select()
      .from(workflowInstances)
      .where(and(eq(workflowInstances.organizationId, orgId), eq(workflowInstances.status, status)))
      .orderBy(desc(workflowInstances.id));
    if (!insts.length) return [];

    // Ecritures en attente correspondantes (une par module+entite).
    const modules = [...new Set(insts.map((i) => i.entityType))];
    const entityIds = [...new Set(insts.map((i) => String(i.entityId)))];
    const pendings = await this.db
      .select()
      .from(ledgerPendingEntries)
      .where(
        and(
          eq(ledgerPendingEntries.organizationId, orgId),
          inArray(ledgerPendingEntries.sourceModule, modules),
          inArray(ledgerPendingEntries.relatedId, entityIds),
        ),
      );
    const pendingByKey = new Map<string, (typeof pendings)[number]>();
    for (const p of pendings) {
      const k = `${p.sourceModule}|${p.relatedId}`;
      const prev = pendingByKey.get(k);
      if (!prev || (prev.status !== "pending" && p.status === "pending")) pendingByKey.set(k, p);
    }
    const payloadOf = (p?: (typeof pendings)[number]): any => {
      if (!p) return null;
      const v: any = p.payload;
      if (typeof v === "string") {
        try {
          return JSON.parse(v);
        } catch {
          return null;
        }
      }
      return v;
    };

    // Devises + comptes (lignes d'ecriture).
    // Statut de l ecriture preparee : seule une ecriture "pending" sera comptabilisee a l approbation.
    // Une ecriture annulee (ex. reprise) ne doit pas etre presentee comme prete (BUGS #108).
    const entryStatuses = insts.map((i) => pendingByKey.get(`${i.entityType}|${i.entityId}`)?.status ?? null);
    const payloads = insts.map((i, k) => (entryStatuses[k] === "pending" ? payloadOf(pendingByKey.get(`${i.entityType}|${i.entityId}`)) : null));
    const currencyIds = new Set<number>();
    const accountIds = new Set<number>();
    for (const pl of payloads) {
      if (pl?.currencyId) currencyIds.add(Number(pl.currencyId));
      for (const l of pl?.lines ?? []) if (l?.accountId) accountIds.add(Number(l.accountId));
    }

    // Maintenance : versement mp:<id> ou cout <id>.
    const payIds: number[] = [];
    const costIdsLegacy: number[] = [];
    const purchaseIds: string[] = [];
    for (const i of insts) {
      const id = String(i.entityId);
      if (i.entityType === "maintenance") {
        if (id.startsWith("mp:") && Number(id.slice(3)) > 0) payIds.push(Number(id.slice(3)));
        else if (/^\d+$/.test(id)) costIdsLegacy.push(Number(id));
      } else if (i.entityType === "purchase") purchaseIds.push(id);
    }
    const pays = payIds.length
      ? await this.db
          .select()
          .from(realEstateMaintenanceCostPayments)
          .where(and(eq(realEstateMaintenanceCostPayments.organizationId, orgId), inArray(realEstateMaintenanceCostPayments.id, payIds)))
      : [];
    const costIds = [...new Set([...pays.map((p) => Number(p.costId)), ...costIdsLegacy])];
    const costs = costIds.length
      ? await this.db
          .select()
          .from(realEstateMaintenanceCosts)
          .where(and(eq(realEstateMaintenanceCosts.organizationId, orgId), inArray(realEstateMaintenanceCosts.id, costIds)))
      : [];
    const ticketIds = [...new Set(costs.map((c) => Number(c.ticketId)))];
    const tickets = ticketIds.length
      ? await this.db
          .select()
          .from(realEstateMaintenanceRequests)
          .where(and(eq(realEstateMaintenanceRequests.organizationId, orgId), inArray(realEstateMaintenanceRequests.id, ticketIds)))
      : [];
    const propIds = [...new Set(tickets.map((t) => Number(t.propertyId)))];
    const unitIds = [...new Set(tickets.map((t) => t.unitId).filter((x) => x != null).map(Number))];
    const props = propIds.length
      ? await this.db
          .select({ id: realEstateProperties.id, name: realEstateProperties.name })
          .from(realEstateProperties)
          .where(and(eq(realEstateProperties.organizationId, orgId), inArray(realEstateProperties.id, propIds)))
      : [];
    const units = unitIds.length
      ? await this.db
          .select({ id: realEstateUnits.id, name: realEstateUnits.name, currencyId: realEstateUnits.currencyId })
          .from(realEstateUnits)
          .where(and(eq(realEstateUnits.organizationId, orgId), inArray(realEstateUnits.id, unitIds)))
      : [];
    const invoices = purchaseIds.length
      ? await this.db
          .select()
          .from(purchaseInvoices)
          .where(and(eq(purchaseInvoices.organizationId, orgId), inArray(purchaseInvoices.id, purchaseIds)))
      : [];

    const supplierIds = new Set<number>();
    for (const c of costs) if (c.supplierId) supplierIds.add(Number(c.supplierId));
    for (const v of invoices) if (v.supplierId) supplierIds.add(Number(v.supplierId));
    for (const c of costs) if (c.currencyId) currencyIds.add(Number(c.currencyId));
    for (const p of pays) if (p.currencyId) currencyIds.add(Number(p.currencyId));
    for (const v of invoices) if (v.currencyId) currencyIds.add(Number(v.currencyId));
    // Repli devise (maintenance sans devise sur le cout/versement) : lot du ticket, puis devise par defaut de l'org.
    for (const u of units) if (u.currencyId) currencyIds.add(Number(u.currencyId));
    const orgSetting: any = await readOrgAppSetting(this.db, orgId, { currencyId: appSettings.currencyId });
    const orgCurrencyId: number | null = orgSetting?.currencyId ? Number(orgSetting.currencyId) : null;
    if (orgCurrencyId) currencyIds.add(orgCurrencyId);

    const approvals = await this.db
      .select()
      .from(workflowApprovals)
      .where(and(eq(workflowApprovals.organizationId, orgId), inArray(workflowApprovals.instanceId, insts.map((i) => i.id))))
      .orderBy(workflowApprovals.id);

    const userIds = new Set<number>();
    for (const i of insts) if (i.submittedBy) userIds.add(Number(i.submittedBy));
    for (const a of approvals) if (a.approverId) userIds.add(Number(a.approverId));
    for (const p of pays) if (p.createdBy) userIds.add(Number(p.createdBy));

    const [curRows, accRows, supRows, userRows] = await Promise.all([
      currencyIds.size
        ? this.db.select().from(currencies).where(inArray(currencies.id, [...currencyIds]))
        : Promise.resolve([] as any[]),
      accountIds.size
        ? this.db
            .select({ id: subAccounts.id, name: subAccounts.name })
            .from(subAccounts)
            .where(and(eq(subAccounts.organizationId, orgId), inArray(subAccounts.id, [...accountIds])))
        : Promise.resolve([] as any[]),
      supplierIds.size
        ? this.db
            .select({ id: suppliers.id, name: suppliers.name })
            .from(suppliers)
            .where(and(eq(suppliers.organizationId, orgId), inArray(suppliers.id, [...supplierIds])))
        : Promise.resolve([] as any[]),
      userIds.size
        ? this.db
            .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, username: users.username })
            .from(users)
            .where(and(eq(users.organizationId, orgId), inArray(users.id, [...userIds])))
        : Promise.resolve([] as any[]),
    ]);
    const curMap = new Map<number, any>(curRows.map((c: any) => [Number(c.id), c]));
    const accMap = new Map<number, string>(accRows.map((a: any) => [Number(a.id), a.name]));
    const supMap = new Map<number, string>(supRows.map((s: any) => [Number(s.id), s.name]));
    const userName = (id?: number | null) => {
      if (!id) return null;
      const u: any = userRows.find((x: any) => Number(x.id) === Number(id));
      if (!u) return null;
      return [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username;
    };
    const currencyOf = (id?: number | null) => {
      const c = id ? curMap.get(Number(id)) : null;
      return c
        ? { id: Number(c.id), code: c.currencyCode ?? null, symbol: c.currencySymbol ?? null, decimals: c.decimalPlaces ?? 2 }
        : null;
    };

    return insts.map((inst, idx) => {
      const pl = payloads[idx];
      const eid = String(inst.entityId);
      const lines = ((pl?.lines ?? []) as any[]).map((l) => ({
        accountId: Number(l.accountId),
        accountName: accMap.get(Number(l.accountId)) ?? null,
        side: l.side,
        amount: exact(l.amount),
        description: l.description ?? null,
      }));
      const debits = lines.filter((l) => l.side === "DEBIT").map((l) => Number(l.amount));
      let amount = lines.length ? sumExact(debits) : null;
      let currencyId: number | null = pl?.currencyId ? Number(pl.currencyId) : null;
      let description: string | null = pl?.particulars ?? null;
      let expenseDate: string | null = pl?.date ? String(pl.date).slice(0, 10) : null;
      let vendor: string | null = null;
      let paymentMethod: string | null = null;
      let receiptUrl: string | null = null;
      let paidBy: string | null = null;
      let maintenance: any = null;
      let purchase: any = null;

      if (inst.entityType === "maintenance") {
        const pay = eid.startsWith("mp:") ? pays.find((p) => Number(p.id) === Number(eid.slice(3))) : undefined;
        const cost = pay
          ? costs.find((c) => Number(c.id) === Number(pay.costId))
          : /^\d+$/.test(eid)
            ? costs.find((c) => Number(c.id) === Number(eid))
            : undefined;
        const ticket = cost ? tickets.find((t) => Number(t.id) === Number(cost.ticketId)) : undefined;
        if (cost) {
          const prop = ticket ? props.find((p) => Number(p.id) === Number(ticket.propertyId)) : undefined;
          const unit = ticket?.unitId != null ? units.find((u) => Number(u.id) === Number(ticket.unitId)) : undefined;
          maintenance = {
            costId: Number(cost.id),
            paymentId: pay ? Number(pay.id) : null,
            costType: cost.type,
            costDescription: cost.description,
            ticketId: Number(cost.ticketId),
            ticketTitle: ticket?.title ?? null,
            propertyId: ticket ? Number(ticket.propertyId) : null,
            propertyName: prop?.name ?? null,
            unitId: ticket?.unitId != null ? Number(ticket.unitId) : null,
            unitName: unit?.name ?? null,
            paidByMode: cost.paidBy,
          };
          description = description ?? cost.description;
          vendor = (cost.supplierId ? supMap.get(Number(cost.supplierId)) : null) ?? cost.vendorName ?? cost.workerName ?? null;
          paymentMethod = pay?.paymentMethod ?? cost.paymentMethod;
          receiptUrl = pay?.receiptUrl ?? cost.receiptUrl ?? null;
          expenseDate = expenseDate ?? pay?.paidDate ?? cost.paymentDate ?? null;
          currencyId = currencyId ?? (pay?.currencyId ?? cost.currencyId ?? unit?.currencyId ?? null);
          if (amount == null) amount = exact(pay ? pay.amount : cost.amount);
          paidBy = userName(pay?.createdBy);
        }
      } else if (inst.entityType === "purchase") {
        const inv = invoices.find((v) => String(v.id) === eid);
        if (inv) {
          purchase = { invoiceId: inv.id, memoNo: inv.invoiceMemoNo ?? null, supplierMemoNo: inv.supplierMemoNo ?? null, dueAmount: exact(inv.dueAmount) };
          vendor = inv.supplierId ? supMap.get(Number(inv.supplierId)) ?? null : null;
          description = description ?? inv.note ?? `Facture d'achat ${inv.invoiceMemoNo ?? inv.id}`;
          expenseDate = expenseDate ?? (inv.date ? new Date(inv.date as any).toISOString().slice(0, 10) : null);
          currencyId = currencyId ?? (inv.currencyId ?? null);
          if (amount == null) amount = exact(inv.totalAmount);
        }
      }

      return {
        instanceId: Number(inst.id),
        entityType: inst.entityType,
        entityId: eid,
        currentStep: inst.currentStep,
        status: inst.status,
        submittedAt: inst.createdAt,
        submittedBy: inst.submittedBy ? { id: Number(inst.submittedBy), name: userName(inst.submittedBy) } : null,
        description,
        reference: pl?.reference ?? null,
        amount,
        currency: currencyOf(currencyId ?? orgCurrencyId),
        expenseDate,
        vendor,
        paymentMethod,
        receiptUrl,
        recordedBy: paidBy,
        maintenance,
        purchase,
        hasEntry: !!pl,
        entryStatus: entryStatuses[idx],
        lines,
        history: approvals
          .filter((a) => Number(a.instanceId) === Number(inst.id))
          .map((a) => ({
            step: a.step,
            decision: a.decision,
            comment: a.comment,
            approverId: a.approverId ? Number(a.approverId) : null,
            approverName: userName(a.approverId),
            at: a.createdAt,
          })),
      };
    });
  }
}
