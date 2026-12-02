import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { PurchaseInvoicesService } from "./purchase-invoices.service";

// Achats : plus aucun id de compte en dur, paiement fournisseur poste au grand livre.
// Mocks sans base : chaque `await db.select()...` consomme le resultat suivant de la file.
function selectQueue(results: any[][]) {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "limit", "leftJoin", "innerJoin"]) chain[m] = jest.fn(() => chain);
  chain.then = (res: any, rej: any) => Promise.resolve(results.shift() ?? []).then(res, rej);
  return chain;
}

function build(opts: { selects?: any[][]; ledgerPost?: jest.Mock; treasury?: any; affected?: number } = {}) {
  const inserts: Array<{ values: any }> = [];
  let nextId = 11;
  const insert = jest.fn(() => ({
    values: jest.fn((v: any) => {
      inserts.push({ values: v });
      return Promise.resolve([{ insertId: nextId++ }]);
    }),
  }));
  const update = jest.fn(() => ({ set: jest.fn(() => ({ where: jest.fn().mockResolvedValue([{ affectedRows: opts.affected ?? 1 }]) })) }));
  const tx = { insert, update };
  // Une seule file partagee par tous les select.
  const chain = selectQueue(opts.selects ?? []);
  const db: any = {
    select: jest.fn(() => chain),
    insert,
    update,
    transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  const ledger: any = { post: opts.ledgerPost ?? jest.fn().mockResolvedValue({ id: 900 }), approveAndPost: jest.fn(), reverse: jest.fn().mockResolvedValue({}) };
  const workflow: any = { submit: jest.fn().mockResolvedValue({}) };
  const treasury = opts.treasury ?? {
    resolve: jest.fn(async (_o: number, _m: string, method: string) => ({ cash: 801, bank: 802, mobile_money: 803 } as any)[method]),
    resolveByName: jest.fn().mockResolvedValue(801),
  };
  const svc = new PurchaseInvoicesService(db, ledger, workflow, treasury);
  return { svc, db, ledger, treasury, inserts, tx };
}

const LEGACY_IDS = [1, 3, 5, 15];

describe("Paiement de facture d'achat -> grand livre", () => {
  it("poste debit dette fournisseur / credit tresorerie, devise de la facture, cle par paiement", async () => {
    const { svc, ledger, inserts } = build({ selects: [[{ id: "P_1", dueAmount: 500, currencyId: 7 }], []] });
    jest.spyOn(svc as any, "resolveOrgSubAccount").mockResolvedValue(205);
    jest.spyOn(svc, "resolvePaymentAccount").mockResolvedValue({ id: 802, method: "bank", defaulted: false });
    const res = await svc.createPayment({ date: "2026-12-01", amount: 123.45, purchaseInvoiceId: "P_1", paymentMethod: "bank" }, 2);

    const entry = ledger.post.mock.calls[0][0];
    expect(ledger.post.mock.calls[0][1]).toBe(2);
    expect(entry).toEqual(expect.objectContaining({
      sourceModule: "purchase_payment",
      relatedId: "P_1",
      currencyId: 7,
      idempotencyKey: "purchase_payment:11",
    }));
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 205, side: "DEBIT", amount: 123.45 }),
      expect.objectContaining({ accountId: 802, side: "CREDIT", amount: 123.45 }),
    ]);
    // Legacy conservee, avec les comptes de l'org (plus de 5 / 1 en dur) et la devise.
    const legacy = inserts.find((i) => i.values.type === "purchase_payment")!.values;
    expect(legacy).toEqual(expect.objectContaining({ debitId: 205, creditId: 802, amount: 123.45, currencyId: 7, organizationId: 2 }));
    expect(res).toEqual(expect.objectContaining({ paymentId: 11, treasuryAccountId: 802, treasuryDefaultedToCash: false }));
  });

  it("deux paiements = deux cles distinctes ; multi-devises : chaque ecriture garde la devise de SA facture", async () => {
    const { svc, ledger } = build({
      selects: [[{ id: "P_USD", dueAmount: 500, currencyId: 1 }], [], [{ id: "P_CDF", dueAmount: 900000, currencyId: 3 }], []],
    });
    jest.spyOn(svc as any, "resolveOrgSubAccount").mockResolvedValue(5);
    jest.spyOn(svc, "resolvePaymentAccount").mockResolvedValue({ id: 1, method: "cash", defaulted: true });
    await svc.createPayment({ date: "2026-12-01", amount: 10.1, purchaseInvoiceId: "P_USD" }, 1);
    await svc.createPayment({ date: "2026-12-01", amount: 25000.75, purchaseInvoiceId: "P_CDF" }, 1);
    const [a, b] = ledger.post.mock.calls.map((c: any[]) => c[0]);
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey);
    expect([a.currencyId, b.currencyId]).toEqual([1, 3]);
    expect(b.lines[0].amount).toBe(25000.75); // jamais arrondi
  });

  it("facture sans devise : devise par defaut de l'org (lue en base)", async () => {
    const { svc, ledger } = build({ selects: [[{ id: "P_1", dueAmount: 50, currencyId: null }], [], [{ currencyId: 16 }]] });
    jest.spyOn(svc as any, "resolveOrgSubAccount").mockResolvedValue(205);
    jest.spyOn(svc, "resolvePaymentAccount").mockResolvedValue({ id: 801, method: "cash", defaulted: true });
    await svc.createPayment({ date: "2026-12-01", amount: 5, purchaseInvoiceId: "P_1" }, 2);
    expect(ledger.post.mock.calls[0][0].currencyId).toBe(16);
  });

  it("grand livre refuse (periode cloturee) : erreur propagee depuis la transaction (rollback)", async () => {
    const ledgerPost = jest.fn().mockRejectedValue(new BadRequestException("Periode cloturee"));
    const { svc, db } = build({ selects: [[{ id: "P_1", dueAmount: 50, currencyId: 7 }], []], ledgerPost });
    jest.spyOn(svc as any, "resolveOrgSubAccount").mockResolvedValue(205);
    jest.spyOn(svc, "resolvePaymentAccount").mockResolvedValue({ id: 801, method: "cash", defaulted: true });
    await expect(svc.createPayment({ date: "2026-12-01", amount: 5, purchaseInvoiceId: "P_1" }, 2)).rejects.toThrow(/cloturee/);
    expect(db.transaction).toHaveBeenCalledTimes(1);
  });

  it("isolation : facture d'une autre org -> 404, aucune ecriture", async () => {
    const { svc, db, ledger } = build({ selects: [[]] });
    await expect(svc.createPayment({ date: "2026-12-01", amount: 5, purchaseInvoiceId: "P_X" }, 2)).rejects.toThrow(NotFoundException);
    expect(db.insert).not.toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
  });
});

describe("resolvePaymentAccount (tresorerie de l'org)", () => {
  it("aucun moyen : Cash par defaut, signale", async () => {
    const { svc, treasury } = build();
    await expect(svc.resolvePaymentAccount(2)).resolves.toEqual({ id: 801, method: "cash", defaulted: true });
    expect(treasury.resolve).toHaveBeenCalledWith(2, "purchase", "cash");
  });

  it("moyen libelle UI : M-Pesa -> Mobile Money, virement -> Bank", async () => {
    const { svc } = build();
    await expect(svc.resolvePaymentAccount(2, null, "M-Pesa")).resolves.toEqual(expect.objectContaining({ id: 803, defaulted: false }));
    await expect(svc.resolvePaymentAccount(2, null, "Virement")).resolves.toEqual(expect.objectContaining({ id: 802 }));
  });

  it("sous-compte de l'org : utilise tel quel ; Cash central -> resolveur (route eventuelle)", async () => {
    const { svc, treasury } = build({ selects: [[{ id: 650 }], [{ id: 801 }]] });
    await expect(svc.resolvePaymentAccount(2, 650)).resolves.toEqual({ id: 650, method: null, defaulted: false });
    await expect(svc.resolvePaymentAccount(2, 801)).resolves.toEqual(expect.objectContaining({ id: 801, method: "cash" }));
    expect(treasury.resolve).toHaveBeenCalledWith(2, "purchase", "cash");
  });

  it("isolation : id d'une autre org -> 400 ; codes historiques 1/2 -> Cash/Bank DE L'ORG", async () => {
    const { svc } = build({ selects: [[], [], []] });
    await expect(svc.resolvePaymentAccount(2, 99)).rejects.toThrow(BadRequestException);
    await expect(svc.resolvePaymentAccount(2, 1)).resolves.toEqual(expect.objectContaining({ id: 801 }));
    await expect(svc.resolvePaymentAccount(2, 2)).resolves.toEqual(expect.objectContaining({ id: 802 }));
  });
});

describe("resolveOrgSubAccount (par nom, dans l'org)", () => {
  it("trouve le sous-compte de l'org", async () => {
    const { svc, db } = build({ selects: [[{ id: 205 }]] });
    await expect((svc as any).resolveOrgSubAccount(2, "Accounts Payable", "Liability")).resolves.toBe(205);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("absent : cree sous la racine de l'org", async () => {
    const { svc, inserts } = build({ selects: [[], [{ id: 22 }]] });
    await expect((svc as any).resolveOrgSubAccount(2, "Inventory", "Asset")).resolves.toBe(11);
    expect(inserts[0].values).toEqual(expect.objectContaining({ organizationId: 2, name: "Inventory", accountId: 22 }));
  });

  it("racine absente : 400 explicite, aucun id d'une autre org", async () => {
    const { svc, db } = build({ selects: [[], []] });
    await expect((svc as any).resolveOrgSubAccount(3, "Tax", "Liability")).rejects.toThrow(/racine Liability introuvable/);
    expect(db.insert).not.toHaveBeenCalled();
  });
});

describe("Creation de facture d'achat : comptes resolus dans l'org", () => {
  const input = {
    date: "2026-12-01",
    supplierId: 4,
    currencyId: 3,
    purchaseInvoiceProduct: [{ productId: 9, productQuantity: 2, productUnitPurchasePrice: 10.25, tax: 10 }],
    paidAmount: [{ amount: 5.5 }],
  };

  it("aucun id 1/3/5/15 en dur ; devise de la facture sur l'ecriture", async () => {
    const { svc, ledger, inserts } = build({ selects: [[{ id: 4 }], []] });
    const sub = jest.spyOn(svc as any, "resolveOrgSubAccount").mockImplementation(async (_o: any, name: any) =>
      ({ Inventory: 203, "Accounts Payable": 205, Tax: 215 } as any)[name]);
    jest.spyOn(svc, "resolvePaymentAccount").mockResolvedValue({ id: 201, method: "cash", defaulted: true });
    jest.spyOn(svc, "findOne").mockResolvedValue({} as any);
    await svc.create(input as any, 2);

    expect(sub).toHaveBeenCalledWith(2, "Inventory", "Asset");
    const entry = ledger.post.mock.calls[0][0];
    expect(entry.currencyId).toBe(3);
    const ids = entry.lines.map((l: any) => l.accountId);
    expect(ids.some((id: number) => LEGACY_IDS.includes(id))).toBe(false);
    expect(new Set(ids)).toEqual(new Set([203, 205, 215, 201]));
    const legacy = inserts.filter((i) => i.values.type === "purchase").map((i) => i.values);
    expect(legacy.every((l) => !LEGACY_IDS.includes(l.debitId) && !LEGACY_IDS.includes(l.creditId))).toBe(true);
  });

  it("racine manquante : 400 AVANT toute insertion (pas de facture orpheline)", async () => {
    const { svc, db } = build({ selects: [[{ id: 4 }]] });
    jest.spyOn(svc as any, "resolveOrgSubAccount").mockRejectedValue(new BadRequestException("Compte racine Asset introuvable"));
    await expect(svc.create(input as any, 2)).rejects.toThrow(BadRequestException);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("isolation : fournisseur d'une autre org -> 400", async () => {
    const { svc, db } = build({ selects: [[]] });
    await expect(svc.create(input as any, 2)).rejects.toThrow(/Supplier not found/);
    expect(db.insert).not.toHaveBeenCalled();
  });
});

describe("Revue v3.294.0 : chemin CRM, approbation, concurrence, suppression", () => {
  it("POST /payment-purchase-invoice (CRM) : une ecriture par element de paidAmount, meme facture/org", async () => {
    const { svc } = build({ selects: [[{ id: "P_1", dueAmount: 100 }]] });
    const pay = jest.spyOn(svc, "createPayment").mockResolvedValue({ message: "ok", paymentId: 1 } as any);
    const res: any = await svc.createPaymentsFromLegacy(
      { purchaseInvoiceNo: "P_1", date: "2026-12-01T10:00:00.000Z", paidAmount: [{ amount: 40.25, paymentType: 1 }, { amount: 0 }, { amount: 59.75, paymentType: 2 }] },
      2,
    );
    expect(pay).toHaveBeenCalledTimes(2);
    expect(pay.mock.calls.map((c) => [c[0].purchaseInvoiceId, c[0].amount, c[0].paymentType, c[1]])).toEqual([["P_1", 40.25, 1, 2], ["P_1", 59.75, 2, 2]]);
    expect(res.payments).toHaveLength(2);
  });

  it("CRM : total > reste du -> 400 avant tout paiement ; facture d'une autre org -> 404", async () => {
    const over = build({ selects: [[{ id: "P_1", dueAmount: 50 }]] });
    const pay = jest.spyOn(over.svc, "createPayment");
    await expect(over.svc.createPaymentsFromLegacy({ purchaseInvoiceNo: "P_1", paidAmount: [{ amount: 30 }, { amount: 30 }] }, 2)).rejects.toThrow(BadRequestException);
    expect(pay).not.toHaveBeenCalled();
    const other = build({ selects: [[]] });
    await expect(other.svc.createPaymentsFromLegacy({ purchaseInvoiceNo: "P_X", paidAmount: [{ amount: 1 }] }, 2)).rejects.toThrow(NotFoundException);
  });

  it("facture en attente d'approbation -> 409, aucune ecriture", async () => {
    const { svc, db, ledger } = build({ selects: [[{ id: "P_1", dueAmount: 50, currencyId: 7 }], [{ id: 3 }]] });
    await expect(svc.createPayment({ date: "2026-12-01", amount: 5, purchaseInvoiceId: "P_1" }, 2)).rejects.toThrow(/attente d'approbation/);
    expect(db.transaction).not.toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("concurrence : reste du deja consomme (0 ligne MAJ) -> 409, ni paiement ni ecriture", async () => {
    const { svc, inserts, ledger } = build({ selects: [[{ id: "P_1", dueAmount: 50, currencyId: 7 }], []], affected: 0 });
    jest.spyOn(svc as any, "resolveOrgSubAccount").mockResolvedValue(205);
    jest.spyOn(svc, "resolvePaymentAccount").mockResolvedValue({ id: 801, method: "cash", defaulted: true });
    await expect(svc.createPayment({ date: "2026-12-01", amount: 5, purchaseInvoiceId: "P_1" }, 2)).rejects.toThrow(ConflictException);
    expect(inserts).toHaveLength(0);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("suppression de facture : contre-passe achat + paiements actifs, puis soft delete", async () => {
    const { svc, ledger, db } = build({ selects: [[{ id: "P_1" }], [{ id: 31 }, { id: 30 }]] });
    await svc.updateStatus("P_1", "false", 2);
    expect(ledger.reverse.mock.calls.map((c: any[]) => [c[0], c[2]])).toEqual([[31, 2], [30, 2]]);
    expect(db.update).toHaveBeenCalledTimes(2);
  });

  it("suppression : contre-passation refusee -> facture NON supprimee", async () => {
    const { svc, ledger, db } = build({ selects: [[{ id: "P_1" }], [{ id: 31 }]] });
    ledger.reverse.mockRejectedValue(new BadRequestException("Periode cloturee"));
    await expect(svc.updateStatus("P_1", "false", 2)).rejects.toThrow(/cloturee/);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("restauration (status true) : aucune contre-passation", async () => {
    const { svc, ledger } = build({ selects: [[{ id: "P_1" }]] });
    await svc.updateStatus("P_1", "true", 2);
    expect(ledger.reverse).not.toHaveBeenCalled();
  });
});
