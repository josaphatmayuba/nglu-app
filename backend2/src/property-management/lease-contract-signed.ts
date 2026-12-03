import { and, desc, inArray, ne } from "drizzle-orm";
import { realEstateContracts } from "../database/schema";
import type { Database } from "../database/types";

/**
 * Regle metier : tant que le contrat d un bail n est pas SIGNE (dernier contrat non supprime du bail different de
 * 'signed', ou aucun contrat), le bail n exige RIEN au locataire : aucune echeance due / en retard, aucun rappel.
 * Les baux termines (dettes d anciens locataires) ne sont pas concernes.
 * Source unique ; version batch (une seule requete, pas de N+1).
 */
export function isContractGated(lease: { status?: string | null }): boolean {
  return String(lease.status ?? "") !== "ended";
}

/** Ids (parmi leaseIds) dont le dernier contrat non supprime est signe. */
export async function loadSignedLeaseIds(db: Database | any, leaseIds: number[]): Promise<Set<number>> {
  const ids = [...new Set(leaseIds.map(Number).filter((n) => Number.isFinite(n) && n > 0))];
  const signed = new Set<number>();
  if (!ids.length) return signed;
  const rows = await db
    .select({ id: realEstateContracts.id, leaseId: realEstateContracts.leaseId, status: realEstateContracts.status })
    .from(realEstateContracts)
    .where(and(inArray(realEstateContracts.leaseId, ids), ne(realEstateContracts.status, "deleted")))
    .orderBy(desc(realEstateContracts.id));
  const seen = new Set<number>();
  for (const r of rows as Array<{ leaseId: number; status: string }>) {
    const k = Number(r.leaseId);
    if (seen.has(k)) continue; // la ligne la plus recente (id desc) fait foi
    seen.add(k);
    if (r.status === "signed") signed.add(k);
  }
  return signed;
}

export async function isLeaseContractSigned(db: Database | any, leaseId: number): Promise<boolean> {
  return (await loadSignedLeaseIds(db, [leaseId])).has(Number(leaseId));
}

/** Ids des baux soumis a la regle ET sans contrat signe (a traiter comme « en attente de signature »). */
export async function loadUnsignedLeaseIds(db: Database | any, leases: Array<{ id: number; status?: string | null }>): Promise<Set<number>> {
  const gated = leases.filter(isContractGated);
  if (!gated.length) return new Set();
  const signed = await loadSignedLeaseIds(db, gated.map((l) => Number(l.id)));
  return new Set(gated.map((l) => Number(l.id)).filter((id) => !signed.has(id)));
}
