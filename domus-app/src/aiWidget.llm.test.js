import { describe, it, expect, vi } from "vitest";
import { withLlmFallback } from "./aiWidget.js";

const NO = "Je n’ai pas compris la question. aide";

describe("withLlmFallback", () => {
  it("ne consulte pas le LLM si la question est comprise", async () => {
    const rewrite = vi.fn();
    const r = await withLlmFallback(async () => "ok", { app: "domus", rewrite })("retards");
    expect(r).toBe("ok");
    expect(rewrite).not.toHaveBeenCalled();
  });

  it("reformule puis rejoue la commande en local, actions conservées", async () => {
    const acts = [{ label: "Confirmer", run: () => "fait" }];
    const respond = vi.fn(async (q) => (q === "relance Kabamba" ? { text: "Aperçu", actions: acts } : NO));
    const rewrite = vi.fn(async () => ({ command: "relance Kabamba" }));
    const r = await withLlmFallback(respond, { app: "domus", catalog: "C", rewrite })("rappelle kabamba qu il doit payer");
    expect(rewrite).toHaveBeenCalledWith({ app: "domus", question: "rappelle kabamba qu il doit payer", catalog: "C" });
    expect(r.text).toBe("J’ai compris : « relance Kabamba »\n\nAperçu");
    expect(r.actions).toBe(acts);
  });

  it("garde la réponse locale si la commande n'est pas comprise non plus", async () => {
    const r = await withLlmFallback(async () => NO, { app: "domus", rewrite: async () => ({ command: "n importe" }) })("x");
    expect(r).toBe(NO);
  });

  it("quota atteint : message clair, sans erreur", async () => {
    const r = await withLlmFallback(async () => NO, { app: "domus", rewrite: async () => ({ command: null, reason: "quota" }) })("x");
    expect(r).toMatch(/^Le quota gratuit de l’IA est atteint/);
  });

  it("panne réseau : réponse locale", async () => {
    const r = await withLlmFallback(async () => NO, { app: "domus", rewrite: async () => { throw new Error("503"); } })("x");
    expect(r).toBe(NO);
  });
});
