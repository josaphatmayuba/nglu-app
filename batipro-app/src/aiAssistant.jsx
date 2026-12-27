import { useEffect } from "react";
import { mountAiWidget, withLlmFallback } from "./aiWidget.js";
import { api, clientDocumentUrl } from "./api.js";
import { createBatiproResponder, HELP } from "./aiBatiproSkills.js";

// Assistant BâtiPro : sans LLM ni abonnement. Il passe UNIQUEMENT par les API BâtiPro
// existantes (session de l'utilisateur) ; toute écriture attend un clic « Confirmer » — voir aiBatiproSkills.js.
const responder = createBatiproResponder(api, { clientUrl: (token) => clientDocumentUrl(token) });

const BATIPRO_AI = {
  app: "BâtiPro · NgoluApp",
  accent: "#d97706",
  accent2: "#b45309",
  greeting:
    "Bonjour 👋 Je suis l’assistant de BâtiPro. Je lis tes données en direct : chantiers et avancement, budget par nature, fonds disponibles, bons de commande à réceptionner ou à régler, devis, matériaux à acheter, stock. Je peux aussi enregistrer une dépense, déclarer une sortie de stock, réceptionner ou confirmer un bon de commande, générer le lien client d’un devis ou mettre à jour l’avancement d’une phase, toujours après ta confirmation. Écris « aide » pour des exemples.",
  prompts: [
    "Quels chantiers sont en cours ?",
    "Quels bons de commande sont en attente de réception ?",
    "Quels devis sont en cours ?",
    "Matériaux à acheter",
    "Y a-t-il des alertes ?",
    "Résumé de mes chantiers",
  ],
  reco: [],
  footer: "Tes données BâtiPro via l’API · rien n’est envoyé ni enregistré sans ta confirmation",
  respond: withLlmFallback((q) => responder.respond(q), { app: "batipro", catalog: HELP, rewrite: api.aiRewrite }),
  loadReco: () => responder.recommendations(),
};

export function AiAssistant({ config = BATIPRO_AI }) {
  useEffect(() => {
    const unmount = mountAiWidget(config);
    return unmount;
  }, [config]);
  return null;
}

export default AiAssistant;
