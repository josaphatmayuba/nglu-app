import type { TreasuryMethod } from "./treasury-resolver";

/**
 * Moyen de paiement libre (UI, saisie) -> moyen de tresorerie. null si inconnu / absent
 * (l appelant choisit le repli, en general la caisse "Cash", et doit le signaler).
 * Meme logique que PropertyManagementService.treasuryMethodOf (copie volontaire : pas de dependance Domus).
 */
export function treasuryMethodOf(method: string | null | undefined): TreasuryMethod | null {
  const m = (method || "")
    .toLowerCase()
    .replace(/[éèê]/g, "e");
  const has = (...keys: string[]) => keys.some((k) => m.includes(k));
  if (has("banc", "bank", "carte", "card", "cheque", "virement")) return "bank";
  if (has("pesa", "airtel", "orange", "mobile", "mtn", "momo")) return "mobile_money";
  if (has("espece", "cash", "liquide")) return "cash";
  return null;
}
