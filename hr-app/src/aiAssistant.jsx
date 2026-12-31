import { useEffect } from "react";
import { api } from "./api.js";
import { mountAiWidget, withLlmFallback } from "./aiWidget.js";
import { createHrResponder, HELP } from "./aiHrSkills.js";
import { defaultSymbol, symbolFor, money } from "./currency.js";

// Assistant RH : sans LLM ni abonnement. Il passe UNIQUEMENT par les API RH existantes
// (session de l'utilisateur) ; toute écriture attend un clic « Confirmer » — voir aiHrSkills.js.
// Devises : symboles lus depuis la base (/setting + /currency), jamais en dur.
let currencyState = { list: [], fallback: "" };
let currencyLoaded = null;
function ensureCurrencies() {
  if (!currencyLoaded) {
    currencyLoaded = Promise.all([api.setting().catch(() => null), api.currencies().catch(() => null)]).then(([setting, cur]) => {
      const list = cur?.getAllCurrency || (Array.isArray(cur) ? cur : []);
      currencyState = { list, fallback: defaultSymbol(setting, list, "") };
    });
  }
  return currencyLoaded;
}

const responder = createHrResponder(api, {
  symbolOf: (currencyId) => symbolFor(currencyId, currencyState.list, currencyState.fallback),
  money,
});

const HR_AI = {
  app: "RH · NgoluApp",
  accent: "#14b8a6",
  accent2: "#0d9488",
  greeting:
    "Bonjour 👋 Je suis l’assistant des RH. Je lis tes données en direct (effectif, congés, absences, paie, contrats, documents, alertes), je comprends les fautes de frappe et la dictée vocale (micro), et je retiens la conversation (« et lui ? », « son contrat », « le 2e », « tous »). Je peux aussi générer, soumettre ou envoyer par e-mail un document ou un bulletin, enregistrer un congé ou une absence, toujours après ta confirmation. Écris « aide » pour des exemples.",
  prompts: [
    "Quels contrats expirent bientôt ?",
    "Quelles demandes de congé sont en attente ?",
    "Qui est absent aujourd’hui ?",
    "Alertes RH",
    "Qu’est-ce qui est prévu cette semaine ?",
    "Compare la paie avec le mois dernier",
  ],
  // Navigation : app.jsx écoute `aiw:navigate` (clé d’écran : conges, paie, contrats…).
  navigate: (key) => window.dispatchEvent(new CustomEvent("aiw:navigate", { detail: key })),
  reco: [],
  footer: "Tes données RH via l’API · rien n’est envoyé ni enregistré sans ta confirmation",
  respond: withLlmFallback(async (q) => { await ensureCurrencies(); return responder.respond(q); }, { app: "hr", catalog: HELP, rewrite: api.aiRewrite }),
  loadReco: async () => { await ensureCurrencies(); return responder.recommendations(); },
};

export function AiAssistant({ config = HR_AI }) {
  useEffect(() => {
    const unmount = mountAiWidget(config);
    return unmount;
  }, [config]);
  return null;
}

export default AiAssistant;
