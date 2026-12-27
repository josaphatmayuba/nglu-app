import { useEffect } from "react";
import { mountAiWidget, withLlmFallback } from "./aiWidget.js";
import { api } from "./api.js";
import { createDomusResponder, HELP } from "./aiDomusSkills.js";

// Assistant Domus : sans LLM ni abonnement. Il passe UNIQUEMENT par les API Domus
// existantes (session de l'utilisateur) ; toute écriture attend un clic « Confirmer » — voir aiDomusSkills.js.
const responder = createDomusResponder(api);

const DOMUS_AI = {
  app: "Domus · NgoluApp",
  accent: "#6366f1",
  accent2: "#4f46e5",
  greeting:
    "Bonjour 👋 Je suis l’assistant de Domus. Je lis tes données en direct : retards et montants dus par devise, encaissements d’une période, échéances de la semaine, baux, vacants, maintenance, dépenses, situation d’un locataire. Je peux aussi relancer par SMS (un par un), enregistrer un paiement ou une dépense, créer un ticket et ouvrir l’écran voulu, toujours après ta confirmation. Tu peux me parler au micro. Écris « aide » pour des exemples.",
  prompts: [
    "Quels loyers sont en retard ?",
    "Quels baux expirent bientôt ?",
    "Quels logements sont vacants ?",
    "Résumé de ma gestion",
    "Combien doivent les locataires en retard ?",
    "Paiements encaissés ce mois",
    "Relance tous les retards",
    "Alertes",
  ],
  reco: [],
  // Navigation (boutons « Ouvrir l’écran … ») : app.jsx écoute cet événement et appelle go(clé).
  navigate: (key) => window.dispatchEvent(new CustomEvent("aiw:navigate", { detail: key })),
  footer: "Tes données Domus via l’API · rien n’est envoyé ni enregistré sans ta confirmation",
  respond: withLlmFallback((q) => responder.respond(q), { app: "domus", catalog: HELP, rewrite: api.aiRewrite }),
  loadReco: () => responder.recommendations(),
};

export function AiAssistant({ config = DOMUS_AI }) {
  useEffect(() => {
    const unmount = mountAiWidget(config);
    return unmount;
  }, [config]);
  return null;
}

export default AiAssistant;
