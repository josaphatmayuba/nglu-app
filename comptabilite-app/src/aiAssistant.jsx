import { useEffect } from "react";
import { mountAiWidget, withLlmFallback } from "./aiWidget.js";
import { api } from "./api.js";
import { createComptaResponder, SCREENS, HELP } from "./aiComptaSkills.js";

// Assistant Comptabilité : sans LLM ni abonnement. Il passe UNIQUEMENT par les fonctions
// existantes de api.js (session de l'utilisateur) ; toute écriture attend un clic « Confirmer »
// — voir aiComptaSkills.js. Dépenses/recettes = soumises au circuit d'approbation, jamais
// comptabilisées directement. Il n'approuve, n'annule ni ne transfère jamais.
const responder = createComptaResponder(api);

// Navigation : l'app route par état (go(id)) sans URL → on clique l'entrée de menu existante
// (barre latérale, présente aussi en mobile dans le DOM). Aucun changement de app.jsx.
function navigate(key) {
  const label = SCREENS[key];
  if (!label) return;
  const btn = [...document.querySelectorAll(".sidebar .navlink, .more-panel .navlink")]
    .find((b) => (b.textContent || "").trim() === label);
  if (btn) btn.click();
}

const COMPTA_AI = {
  app: "Comptabilité · NgoluApp",
  accent: "#3b82f6",
  accent2: "#1d4ed8",
  greeting:
    "Bonjour, je suis l’assistant de la Comptabilité. Je lis tes données en direct : caisses, factures fournisseurs, approbations, dépenses et recettes (par période et par devise), comparaisons, grand livre, top fournisseurs. Je peux aussi soumettre une dépense ou une recette au circuit d’approbation, créer un fournisseur ou un projet — toujours après ta confirmation. Écris « aide » pour des exemples.",
  prompts: [
    "Quels sont les soldes des caisses ?",
    "Quelles factures fournisseurs sont à payer ?",
    "Quelles écritures sont en attente d’approbation ?",
    "Compare les dépenses avec le mois dernier",
    "Top fournisseurs cette année",
    "Aide",
  ],
  reco: [],
  footer: "Tes données Comptabilité via l’API · rien n’est envoyé ni enregistré sans ta confirmation",
  respond: withLlmFallback((q) => responder.respond(q), { app: "comptabilite", catalog: HELP, rewrite: api.aiRewrite }),
  loadReco: () => responder.recommendations(),
  navigate,
};

export function AiAssistant({ config = COMPTA_AI }) {
  useEffect(() => {
    const unmount = mountAiWidget(config);
    return unmount;
  }, [config]);
  return null;
}

export default AiAssistant;
