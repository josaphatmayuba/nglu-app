/* eslint-disable */
import React from "react";
import { mountAiWidget, withLlmFallback } from "./aiWidget.js";
import { api } from "./api.js";
import { createFarmosResponder, HELP } from "./aiFarmosSkills.js";

// Assistant FarmOS : sans LLM ni abonnement. Il passe UNIQUEMENT par les API FarmOS
// existantes (session de l'utilisateur) ; toute écriture attend un clic « Confirmer » — voir aiFarmosSkills.js.
const responder = createFarmosResponder(api);

const FARMOS_AI = {
  app: "FarmOS · NgoluApp",
  accent: "#16a34a",
  accent2: "#15803d",
  greeting:
    "Bonjour 👋 Je suis l’assistant de FarmOS. Je lis tes données en direct : cheptel, santé, mises bas, stocks, ventes, dépenses, production. Je peux aussi enregistrer une pesée, un soin, une mortalité, une mise bas, des chaleurs, une distribution d’aliment, une production de lait ou d’œufs et la vente d’un animal, toujours après ta confirmation (réponds « oui » ou « non »). Tu peux me parler au micro. Écris « aide » pour des exemples.",
  prompts: [
    "Combien d'animaux dans le cheptel ?",
    "Quels animaux sont malades ou en traitement ?",
    "Quelles mises bas sont prévues ?",
    "Quel stock est bas ?",
    "Ventes ce mois",
    "Qu'est-ce qui est prévu cette semaine ?",
    "Alertes du moment",
  ],
  reco: [],
  footer: "Tes données FarmOS via l’API · rien n’est envoyé ni enregistré sans ta confirmation",
  // Navigation : l'app écoute déjà « farmos:nav » (app.jsx) et change d'écran sans recharger.
  navigate: (route) => window.dispatchEvent(new CustomEvent("farmos:nav", { detail: route })),
  respond: withLlmFallback((q) => responder.respond(q), { app: "farmos", catalog: HELP, rewrite: api.aiRewrite }),
  loadReco: () => responder.recommendations(),
};

export function AiAssistant({ config = FARMOS_AI }) {
  React.useEffect(() => {
    const unmount = mountAiWidget(config);
    return unmount;
  }, [config]);
  return null;
}

export default AiAssistant;
