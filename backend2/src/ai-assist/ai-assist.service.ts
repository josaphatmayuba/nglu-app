import { Injectable, Logger } from "@nestjs/common";
import { env } from "../config/env";

/** Apps qui ont un assistant (aiWidget). */
export const AI_APPS = ["domus", "hr", "farmos", "comptabilite", "crm", "batipro"] as const;
export type AiApp = (typeof AI_APPS)[number];

export type RewriteResult = { command: string | null; reason?: "disabled" | "quota" | "error" | "none" };

const MAX_QUESTION = 500;
const MAX_CATALOG = 6000;
const MAX_COMMAND = 300;

/**
 * Reformulation par LLM (Groq, offre gratuite) : transforme une phrase libre en UNE
 * commande que l'assistant local de l'app sait executer. Le LLM ne voit QUE la phrase
 * et la liste d'exemples de l'app : aucune donnee metier, aucun acces API, aucune
 * ecriture. L'execution (lecture API, recapitulatif, Confirmer) reste dans l'assistant
 * local, cote navigateur, avec la session de l'utilisateur.
 */
@Injectable()
export class AiAssistService {
  private readonly logger = new Logger(AiAssistService.name);

  buildMessages(app: AiApp, question: string, catalog: string) {
    const system = [
      `Tu traduis la demande d'un utilisateur de l'application ${app} en UNE commande courte en francais, `,
      "dans le style des exemples ci-dessous, pour un assistant qui ne comprend que ces formulations.\n",
      "Regles :\n",
      "- Garde exactement les noms, montants, devises, dates, numeros et lieux cites ; n'en invente aucun.\n",
      "- Ne change jamais un montant ni une devise ; n'ajoute aucune action que l'utilisateur n'a pas demandee.\n",
      "- Si la demande ne correspond a aucun exemple, reponds exactement : AUCUNE\n",
      "- Reponds avec la commande seule, sur une ligne, sans guillemets ni explication.\n\n",
      "Exemples de l'application :\n",
      catalog,
    ].join("");
    return [
      { role: "system", content: system },
      { role: "user", content: question },
    ];
  }

  /** Nettoie la sortie du LLM : une ligne, sans guillemets, bornee ; AUCUNE => null. */
  cleanCommand(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    let s = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";
    s = s.replace(/^(commande\s*:\s*)/i, "").replace(/^[«"'`\s]+|[»"'`\s]+$/g, "").trim();
    if (!s || /^aucune\.?$/i.test(s)) return null;
    return s.slice(0, MAX_COMMAND);
  }

  async rewrite(app: AiApp, question: string, catalog: string): Promise<RewriteResult> {
    const key = env.groq.apiKey;
    if (!key) return { command: null, reason: "disabled" };
    const q = String(question || "").trim().slice(0, MAX_QUESTION);
    if (!q) return { command: null, reason: "none" };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), env.groq.timeoutMs);
    try {
      const res = await fetch(env.groq.baseUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: env.groq.model,
          temperature: 0,
          // Les modeles gpt-oss raisonnent avant de repondre : raisonnement court et
          // masque, sinon la reponse est vide (finish_reason "length").
          max_tokens: 400,
          ...(/gpt-oss/.test(env.groq.model) ? { reasoning_effort: "low", include_reasoning: false } : {}),
          messages: this.buildMessages(app, q, String(catalog || "").slice(0, MAX_CATALOG)),
        }),
        signal: ctrl.signal,
      });
      if (res.status === 429) return { command: null, reason: "quota" };
      if (!res.ok) {
        // Pas de contenu de la question dans les logs (donnees de l'utilisateur).
        this.logger.warn(`Groq HTTP ${res.status} (app=${app})`);
        return { command: null, reason: "error" };
      }
      const data: any = await res.json();
      const command = this.cleanCommand(data?.choices?.[0]?.message?.content);
      return command ? { command } : { command: null, reason: "none" };
    } catch (e: any) {
      this.logger.warn(`Groq indisponible (app=${app}): ${e?.name || "erreur"}`);
      return { command: null, reason: "error" };
    } finally {
      clearTimeout(timer);
    }
  }
}
