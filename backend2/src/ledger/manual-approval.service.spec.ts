import { BadRequestException } from "@nestjs/common";
import { ManualApprovalService } from "./manual-approval.service";

/** Faux Drizzle : chaque select() renvoie la reponse suivante de la file ; insert/update traces. */
function setup(opts: { selects?: any[][]; submitError?: Error } = {}) {
  const selects = [...(opts.selects ?? [[{ id: 2, status: "true" }], [{ id: 10 }, { id: 20 }], [], [{ id: 1 }]])];
  const inserts: any[] = [];
  const updates: any[] = [];
  const chain = (result: any) => {
    const p: any = Promise.resolve(result);
    p.from = () => p;
    p.where = () => p;
    p.limit = () => p;
    return p;
  };
  const db: any = {
    select: () => chain(selects.shift() ?? []),
    insert: () => ({ values: (v: any) => { inserts.push(v); return { $returningId: async () => [{ id: 77 }] }; } }),
    update: () => ({ set: (v: any) => ({ where: async () => { updates.push(v); } }) }),
  };
  const submit = jest.fn(async () => {
    if (opts.submitError) throw opts.submitError;
    return { id: 501, status: "pending", currentStep: 0 };
  });
  const approve = jest.fn();
  const moduleRef: any = { get: () => ({ submit, approve }) };
  return { svc: new ManualApprovalService(db, moduleRef), inserts, updates, submit, approve };
}

const body = {
  date: "2026-12-20T00:00:00.000Z",
  particulars: "Carburant groupe",
  currencyId: 2,
  sourceModule: "ignore",
  lines: [
    { accountId: 10, side: "DEBIT" as const, amount: 50.05, projectId: 3 },
    { accountId: 20, side: "CREDIT" as const, amount: 50.05 },
  ],
};

describe("ManualApprovalService.submit", () => {
  it("cree UNE ecriture en attente + UNE instance exp_approval, sans approuver", async () => {
    const { svc, inserts, submit, approve } = setup();
    const res = await svc.submit(body, 1, 9);
    expect(res).toMatchObject({ status: "pending", pendingId: 77, instanceId: 501 });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ organizationId: 1, sourceModule: "comptabilite", status: "pending" });
    expect(inserts[0].payload.currencyId).toBe(2);
    expect(inserts[0].payload.lines[0]).toMatchObject({ accountId: 10, amount: 50.05, projectId: 3 });
    expect(inserts[0].payload.skipApprovalGate).toBeUndefined();
    expect(submit).toHaveBeenCalledWith(
      { workflowKey: "exp_approval", entityType: "comptabilite", entityId: res.relatedId },
      1,
      9,
    );
    expect(inserts[0].relatedId).toBe(res.relatedId);
    expect(approve).not.toHaveBeenCalled();
  });

  it("refuse une ecriture desequilibree ou a plus de 2 decimales (jamais d arrondi)", async () => {
    const a = setup();
    await expect(a.svc.submit({ ...body, lines: [body.lines[0], { ...body.lines[1], amount: 50 }] }, 1)).rejects.toBeInstanceOf(BadRequestException);
    const b = setup();
    await expect(b.svc.submit({ ...body, lines: [{ ...body.lines[0], amount: 1.005 }, { ...body.lines[1], amount: 1.005 }] }, 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(a.inserts.length + b.inserts.length).toBe(0);
  });

  it("refuse sans devise et un compte d une autre organisation", async () => {
    const a = setup();
    await expect(a.svc.submit({ ...body, currencyId: undefined }, 1)).rejects.toThrow(/devise/i);
    const b = setup({ selects: [[{ id: 2, status: "true" }], [{ id: 10 }]] });
    await expect(b.svc.submit(body, 1)).rejects.toThrow(/Compte inconnu/);
    expect(a.inserts.length + b.inserts.length).toBe(0);
  });

  it("refuse sans circuit d approbation actif (jamais de comptabilisation directe)", async () => {
    const { svc, inserts, submit } = setup({ selects: [[{ id: 2, status: "true" }], [{ id: 10 }, { id: 20 }], [], []] });
    await expect(svc.submit(body, 1)).rejects.toThrow(/circuit/);
    expect(inserts).toHaveLength(0);
    expect(submit).not.toHaveBeenCalled();
  });

  it("refuse une date en periode cloturee", async () => {
    const { svc, inserts } = setup({ selects: [[{ id: 2, status: "true" }], [{ id: 10 }, { id: 20 }], [{ name: "2026-Q3" }]] });
    await expect(svc.submit(body, 1)).rejects.toThrow(/cloturee/);
    expect(inserts).toHaveLength(0);
  });

  it("si la soumission echoue, l ecriture en attente passe en cancelled (soft, pas de DELETE)", async () => {
    const { svc, updates } = setup({ submitError: new Error("boom") });
    await expect(svc.submit(body, 1)).rejects.toThrow("boom");
    expect(updates).toEqual([{ status: "cancelled" }]);
  });
});
