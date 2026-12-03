// Encaissement « syndic seul » (guichet) : le locataire ne paie que le syndic, aucune part loyer.
// Pur et testable. Comparaison en centimes entiers (montants a 2 decimales), aucun arrondi metier.
const cents = (v) => Math.round(Number(v) * 100);

// Vrai si la part syndic couvre tout le montant saisi (part loyer = 0).
export function isSyndicOnly(syn, amount) {
  const s = Number(syn?.syndicAmount);
  const a = Number(amount);
  return Number.isFinite(s) && Number.isFinite(a) && s > 0 && cents(s) === cents(a);
}

// Corps de POST /leases/:id/syndic-payments (devise du bail lue en base, jamais en dur).
export function syndicOnlyBody({ amount, paymentDate, method, currencyId, notes }) {
  return {
    amount: Number(amount),
    paymentDate,
    ...(method ? { method } : {}),
    ...(currencyId ? { currencyId: Number(currencyId) } : {}),
    ...(notes ? { notes } : {}),
  };
}

// Reponse API -> forme « paiement » attendue par l'ecran de confirmation (loyer 0, syndic = montant).
export function syndicOnlyAsPayment(res, method) {
  return { amount: "0.00", method, syndic: { amount: res?.amount }, syndicOnly: true };
}
