import { env } from "../config/env";
import { AiAssistService } from "./ai-assist.service";

describe("AiAssistService", () => {
  const service = new AiAssistService();
  const realFetch = global.fetch;
  const saved = { ...env.groq };

  afterEach(() => {
    global.fetch = realFetch;
    Object.assign(env.groq, saved);
  });

  const reply = (status: number, content?: string) =>
    jest.fn().mockResolvedValue({ ok: status < 400, status, json: async () => ({ choices: [{ message: { content } }] }) });

  it("sans cle : desactive, aucun appel reseau", async () => {
    env.groq.apiKey = "";
    global.fetch = jest.fn() as any;
    await expect(service.rewrite("domus", "qui me doit ?", "")).resolves.toEqual({ command: null, reason: "disabled" });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("renvoie la commande nettoyee", async () => {
    env.groq.apiKey = "k";
    global.fetch = reply(200, "« relance Kabamba »\nexplication") as any;
    await expect(service.rewrite("domus", "envoie un rappel a kabamba stp", "• relance SMS")).resolves.toEqual({ command: "relance Kabamba" });
    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.temperature).toBe(0);
    expect(body.messages[1]).toEqual({ role: "user", content: "envoie un rappel a kabamba stp" });
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Authorization).toBe("Bearer k");
  });

  it("AUCUNE => none", async () => {
    env.groq.apiKey = "k";
    global.fetch = reply(200, "AUCUNE") as any;
    await expect(service.rewrite("hr", "quel temps fait-il", "")).resolves.toEqual({ command: null, reason: "none" });
  });

  it("429 => quota", async () => {
    env.groq.apiKey = "k";
    global.fetch = reply(429) as any;
    await expect(service.rewrite("crm", "x", "")).resolves.toEqual({ command: null, reason: "quota" });
  });

  it("erreur reseau => error, sans exception", async () => {
    env.groq.apiKey = "k";
    global.fetch = jest.fn().mockRejectedValue(new Error("boom")) as any;
    await expect(service.rewrite("batipro", "x", "")).resolves.toEqual({ command: null, reason: "error" });
  });

  it("borne la commande et le catalogue", async () => {
    env.groq.apiKey = "k";
    global.fetch = reply(200, "a".repeat(1000)) as any;
    const r = await service.rewrite("farmos", "x", "c".repeat(10000));
    expect(r.command).toHaveLength(300);
    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.messages[0].content.length).toBeLessThan(7000);
  });
});
