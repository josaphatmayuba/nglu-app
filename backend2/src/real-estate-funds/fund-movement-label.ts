/**
 * Libelle metier des ecritures generees par un mouvement de fonds (compte maintenance
 * d un proprietaire ou fonds syndic). Texte lisible, sans code technique (pas de
 * owner_deposit, (credit), FUND-x-y...) : la reference technique reste dans
 * journal_entries.reference. N affecte que les NOUVELLES ecritures.
 *
 * Exemples :
 *  - "Maintenance VILLA MONTFLEURY – Achat compresseur pour reparation climatiseur"
 *  - "Apport ANICET NGOMA NDELE – compte maintenance"
 *  - "Syndic VILLA MONTFLEURY – Gardiennage police"
 */
export interface FundMovementLabelInput {
  fundType?: string | null;
  fundName: string;
  propertyName?: string | null;
  sourceType: string;
  direction: "credit" | "debit";
  note?: string | null;
  /** Libelle metier explicite fourni par l appelant (prioritaire sur la note). */
  label?: string | null;
}

const SEP = " – ";
const MAX = 250;

/** "Compte maintenance - ANICET" -> "ANICET" ; autre nom renvoye tel quel. */
export function maintenanceOwnerName(fundName: string): string {
  return String(fundName || "").replace(/^\s*compte\s+maintenance\s*-\s*/i, "").trim() || String(fundName || "").trim();
}

/** Retire un prefixe technique "[categorie]" ou "[maintenance/type]" d une note. */
export function cleanFundNote(note?: string | null): string {
  return String(note ?? "")
    .replace(/^\s*\[[^\]]*\]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const SYNDIC_INCOME: Record<string, string> = {
  tenant_syndic: "Part syndic du loyer",
  deposit_syndic: "Part syndic prise sur la caution",
  declaration_syndic: "Part syndic déclarée",
  counter_syndic: "Part syndic encaissée au guichet",
};

export function fundMovementParticulars(input: FundMovementLabelInput): string {
  const isMaint = input.fundType === "maintenance";
  const owner = isMaint ? maintenanceOwnerName(input.fundName) : "";
  const detail = cleanFundNote(input.label) || cleanFundNote(input.note);
  const join = (...parts: Array<string | null | undefined>) =>
    parts.map((p) => String(p ?? "").trim()).filter(Boolean).join(SEP);
  const head = (prefix: string, ctx: string) => `${prefix} ${ctx}`.trim();
  const fundCtx = String(input.fundName || "").replace(/^\s*(fonds|compte)\s+syndic\s*-?\s*/i, "").trim() || String(input.fundName || "").trim();
  const ctx = (input.propertyName || "").trim() || (isMaint ? owner : fundCtx);
  const prefix = isMaint ? "Maintenance" : "Syndic";

  let out: string;
  switch (input.sourceType) {
    case "owner_deposit":
      out = isMaint
        ? join(`Apport ${owner}`, "compte maintenance", detail)
        : join(`Apport ${ctx}`, "fonds syndic", detail);
      break;
    case "opening":
      out = join(isMaint ? `Solde d'ouverture ${owner}` : `Solde d'ouverture ${ctx}`, isMaint ? "compte maintenance" : "fonds syndic", detail);
      break;
    case "adjustment":
      out = join(
        `${input.direction === "credit" ? "Ajustement (ajout)" : "Ajustement (retrait)"} ${isMaint ? owner : ctx}`.trim(),
        isMaint ? "compte maintenance" : "fonds syndic",
        detail,
      );
      break;
    case "maintenance_payment":
      out = join(head("Maintenance", ctx), detail || "Paiement maintenance");
      break;
    case "property_expense":
      out = join(head(prefix, ctx), detail || "Dépense du bien");
      break;
    default:
      if (SYNDIC_INCOME[input.sourceType]) {
        out = join(head("Syndic", ctx), detail || SYNDIC_INCOME[input.sourceType]);
      } else {
        out = join(head(prefix, ctx), detail || (input.direction === "credit" ? "Entrée" : "Sortie"));
      }
  }
  return out.slice(0, MAX);
}
