import { describe, expect, it, vi } from "vitest";
import {
  currencyFilter, fuzzyEq, ordinalIndex, parsePeriod, parseSaleLines, buildSalePayload,
  answerLowStock, answerSummary, answerTop, answerUnpaid, createCrmResponder, detectIntent,
  findCustomers, findInvoicesByRef, invoiceStatus, money, normalizePhone, parseNewCustomer, sumByCurrency, norm,
} from "./aiCrmSkills.js";

const NOW = new Date(2026, 11, 26);
const T = (r) => (typeof r === "string" ? r : r.text);
const customers = [
  { id: 1, username: "Jean Mukendi", email: "jean@ex.com" },
  { id: 2, username: "Marie Kabila", email: null },
];
const invoices = [
  { id: "SI-AAA111", customerId: 1, date: "2026-12-10", dueDate: "2026-12-20", totalAmount: 1000.5, paidAmount: 0, dueAmount: 1000.5, currencySymbol: "$", createdAt: "2026-12-10T10:00:00" },
  { id: "SI-BBB222", customerId: 2, date: "2026-12-15", dueDate: "2027-01-10", totalAmount: 5000, paidAmount: 1000, dueAmount: 4000, currencySymbol: "FC", createdAt: "2026-12-15T10:00:00" },
  { id: "SI-CCC333", customerId: 1, date: "2026-11-02", dueDate: "2026-11-30", totalAmount: 300, paidAmount: 300, dueAmount: 0, currencySymbol: "$", createdAt: "2026-11-02T10:00:00" },
];
const products = [
  { id: 1, name: "Riz", productQuantity: 2, reorderQuantity: 10, status: "true" },
  { id: 2, name: "Huile", productQuantity: 50, reorderQuantity: 10, status: "true" },
];

describe("assistant CRM", () => {
  it("détecte les intentions", () => {
    expect(detectIntent("Quelles factures sont en retard ?")).toBe("unpaid");
    expect(detectIntent("Quels clients relancer en priorité ?")).toBe("unpaid");
    expect(detectIntent("Envoie la facture SI-AAA111")).toBe("sendInvoice");
    expect(detectIntent("Crée le client Jean, email a@b.co")).toBe("createCustomer");
    expect(detectIntent("Quels produits sont en stock bas ?")).toBe("lowStock");
    expect(detectIntent("Résume l'activité du mois")).toBe("summary");
    expect(detectIntent("Dernières ventes")).toBe("recent");
    expect(detectIntent("Mes meilleurs clients")).toBe("top");
    expect(detectIntent("aide")).toBe("help");
    expect(detectIntent("Mukendi")).toBe(null);
    expect(norm("Résumé")).toBe("resume");
  });

  it("statut de facture comme l'écran Factures", () => {
    expect(invoiceStatus(invoices[0], NOW)).toBe("late");
    expect(invoiceStatus(invoices[1], NOW)).toBe("pending");
    expect(invoiceStatus(invoices[2], NOW)).toBe("paid");
  });

  it("impayés par devise : jamais additionnés, jamais arrondis", () => {
    const txt = answerUnpaid(invoices, customers, NOW);
    expect(txt).toContain("2 factures impayées dont 1 en retard");
    expect(txt).toContain("$ 1 000,50");
    expect(txt).toContain("FC 4 000,00");
    expect(sumByCurrency(invoices, "dueAmount")).toHaveLength(2);
    expect(money(12.5, "$")).toBe("$ 12,50");
    expect(money(5, "")).toContain("devise ?");
  });

  it("stock bas, top clients et résumé", () => {
    const low = answerLowStock(products);
    expect(low).toContain("Riz");
    expect(low).not.toContain("Huile");
    const top = answerTop(invoices, customers);
    expect(top).toContain("En $");
    expect(top).toContain("En FC");
    expect(answerSummary(invoices, customers, products, NOW)).toContain("Produits à réapprovisionner : 1");
  });

  it("retrouve clients et factures", () => {
    expect(findCustomers(customers, "situation de Mukendi").map((c) => c.id)).toEqual([1]);
    expect(findInvoicesByRef(invoices, "envoie la facture SI-BBB222 stp").map((i) => i.id)).toEqual(["SI-BBB222"]);
  });

  it("téléphone international, défaut RDC +243", () => {
    expect(normalizePhone("0812345678")).toBe("+243812345678");
    expect(normalizePhone("812345678")).toBe("+243812345678");
    expect(normalizePhone("+32 470 12 34 56")).toBe("+32470123456");
    expect(normalizePhone("12")).toBe(null);
  });

  it("parse la création de client", () => {
    const p = parseNewCustomer("Crée le client Paul Ilunga, email paul@ex.com, tél 0812345678, adresse 12 av. du Lac");
    expect(p).toMatchObject({ name: "Paul Ilunga", email: "paul@ex.com", phone: "+243812345678", address: "12 av. du Lac" });
  });

  it("actions : rien n'est écrit avant le clic de confirmation", async () => {
    const api = {
      invoices: vi.fn(async () => ({ getAllSaleInvoice: invoices })),
      invoice: vi.fn(async (id) => ({ singleSaleInvoice: { id, customer: id === "SI-AAA111" ? { username: "Jean Mukendi", email: "jean@ex.com" } : { username: "Marie Kabila", email: null } } })),
      customers: vi.fn(async () => customers),
      products: vi.fn(async () => products),
      setting: vi.fn(async () => ({ currency: { currencySymbol: "$" } })),
      createCustomer: vi.fn(async () => ({ id: 9 })),
      sendInvoice: vi.fn(async () => ({ message: "ok" })),
    };
    const bot = createCrmResponder(api, { now: () => NOW });

    const send = await bot.respond("envoie la facture SI-AAA111");
    expect(send.text).toContain("jean@ex.com");
    expect(send.text).toContain("$ 1 000,50");
    expect(send.actions).toHaveLength(2);
    expect(api.sendInvoice).not.toHaveBeenCalled();
    expect(await send.actions[0].run()).toContain("Facture SI-AAA111 envoyée");
    expect(api.sendInvoice).toHaveBeenCalledTimes(1);
    expect(api.sendInvoice.mock.calls[0][1]).toMatchObject({ receiverEmail: "jean@ex.com", subject: "Votre facture #SI-AAA111" });
    expect(await send.actions[1].run()).toContain("Annulé");

    const byName = await bot.respond("envoie la facture à Marie Kabila");
    expect(typeof byName).toBe("string"); // pas d'e-mail connu : pas d'envoi, on demande
    expect(byName).toContain("n’a pas d’adresse e-mail");

    const cc = await bot.respond("crée le client Paul Ilunga, email paul@ex.com, tél 0812345678");
    expect(api.createCustomer).not.toHaveBeenCalled();
    await cc.actions[0].run();
    expect(api.createCustomer).toHaveBeenCalledWith({ username: "Paul Ilunga", email: "paul@ex.com", phone: "+243812345678" });

    // Précisions demandées au lieu de deviner
    expect(await bot.respond("crée le client Paul Ilunga")).toContain("e-mail");
    expect(await bot.respond("crée le client Paul, email p@ex.com")).toContain("téléphone");
    expect(await bot.respond("crée le client Jean, email jean@ex.com, tél 0812345678")).toContain("existe déjà");
    expect(api.createCustomer).toHaveBeenCalledTimes(1);
    expect(api.sendInvoice).toHaveBeenCalledTimes(1);
  });

  it("lectures et recommandations passent par l'api, cache 60 s", async () => {
    const api = { invoices: vi.fn(async () => invoices), customers: vi.fn(async () => customers), products: vi.fn(async () => products), setting: vi.fn(async () => ({})) };
    const bot = createCrmResponder(api, { now: () => NOW });
    expect(T(await bot.respond("factures impayées"))).toContain("impayées");
    expect(T(await bot.respond("stock bas"))).toContain("Riz");
    expect(T(await bot.respond("Mukendi"))).toContain("Jean Mukendi");
    expect(api.invoices).toHaveBeenCalledTimes(1);
    const reco = await bot.recommendations();
    expect(reco.map((r) => r.tag)).toEqual(["Facturation", "Stock", "Ventes"]);
    expect(await bot.respond("blabla")).toContain("aide".slice(0, 0) + "Je n’ai pas compris");
  });

  /* ---------------- V2 ---------------- */
  const prods2 = [
    { id: 1, name: "Riz", productQuantity: 2, reorderQuantity: 10, status: "true", productSalePrice: 12.5, productVat: { percentage: 16 } },
    { id: 2, name: "Huile", productQuantity: 50, reorderQuantity: 10, status: "true", productSalePrice: 30, productVat: null },
  ];
  const mkApi = (over = {}) => ({
    invoices: vi.fn(async () => ({ getAllSaleInvoice: invoices })),
    invoice: vi.fn(async (id) => ({ singleSaleInvoice: { id, customer: { username: "Jean Mukendi", email: "jean@ex.com" } } })),
    customers: vi.fn(async () => customers),
    products: vi.fn(async () => prods2),
    setting: vi.fn(async () => ({ currency: { currencySymbol: "$" } })),
    createCustomer: vi.fn(), sendInvoice: vi.fn(async () => ({ message: "ok" })), createSale: vi.fn(async () => ({ createdInvoice: { id: "S-NEW1" } })),
    ...over,
  });

  it("fautes de frappe, intentions élargies, périodes et devises", () => {
    expect(fuzzyEq("impayees", "impayee")).toBe(true);
    expect(fuzzyEq("stok", "stock")).toBe(false); // < 5 lettres
    expect(detectIntent("quelles factures impayr")).toBe("unpaid");
    expect(detectIntent("qui me doit le plus ?")).toBe("debtors");
    expect(detectIntent("compare avec le mois dernier")).toBe("compare");
    expect(detectIntent("quelles factures arrivent a echeance")).toBe("dueSoon");
    expect(detectIntent("chiffre d affaires de novembre")).toBe("totals");
    expect(detectIntent("qu est ce qui est urgent")).toBe("alerts");
    expect(detectIntent("relance tous")).toBe("remind");
    expect(detectIntent("enregistre le paiement de la facture SI-AAA111")).toBe("pay");
    expect(detectIntent("vends 3 riz a Mukendi")).toBe("createSale");
    expect(detectIntent("cree une vente pour le client Mukendi")).toBe("createSale");
    expect(detectIntent("fais moi la liste des factures")).toBe("recent");
    const p = parsePeriod("ventes en novembre", NOW);
    expect(fmtIso(p.from)).toBe("2026-11-01");
    expect(fmtIso(p.to)).toBe("2026-11-30");
    expect(fmtIso(parsePeriod("depuis le 01/12", NOW).from)).toBe("2026-12-01");
    expect(parsePeriod("le mois dernier", NOW).label).toBe("le mois dernier");
    expect(parsePeriod("cette semaine", NOW).label).toBe("cette semaine");
    expect(parsePeriod("bonjour", NOW)).toBe(null);
    expect(currencyFilter("impayés en dollars")).toBe("USD");
    expect(currencyFilter("en francs")).toBe("CDF");
    expect(ordinalIndex("le 2e")).toBe(1);
  });

  it("lectures V2 filtrées par période, devise et client", async () => {
    const bot = createCrmResponder(mkApi(), { now: () => NOW });
    const unpaidUsd = T(await bot.respond("impayés en dollars"));
    expect(unpaidUsd).toContain("$ 1 000,50");
    expect(unpaidUsd).not.toContain("FC 4 000,00");
    const nov = T(await bot.respond("chiffre d affaires en novembre"));
    expect(nov).toContain("$ 300,00");
    expect(nov).not.toContain("5 000");
    expect(T(await bot.respond("compare avec le mois dernier"))).toContain("en hausse de");
    expect(T(await bot.respond("qui me doit le plus"))).toContain("FC 4 000,00");
    expect(T(await bot.respond("alertes"))).toContain("retard");
    expect(T(await bot.respond("factures a echeance cette semaine"))).toContain("Aucune facture");
    expect(T(await bot.respond("historique de Mukendi"))).toContain("SI-CCC333");
    const r = await bot.respond("factures impayées");
    expect(r.actions[0]).toMatchObject({ go: "/admin/sale" }); // bouton de navigation
    // oui/non : « Marie a-t-elle payé ? »
    expect(T(await bot.respond("est ce que Marie Kabila a paye ?"))).toContain("Non, il reste");
  });

  it("suite de conversation : « et en novembre ? », « le premier », « relance-le »", async () => {
    const api = mkApi();
    const bot = createCrmResponder(api, { now: () => NOW });
    await bot.respond("ventes de Mukendi");
    expect(T(await bot.respond("et en novembre ?"))).toContain("SI-CCC333");
    await bot.respond("factures impayées");
    const detail = T(await bot.respond("et le premier ?"));
    expect(detail).toContain("SI-AAA111");
    const rem = await bot.respond("relance le");
    expect(rem.text).toContain("SI-AAA111");
    expect(rem.text).toContain("Objet : Relance — facture #SI-AAA111");
    expect(api.sendInvoice).not.toHaveBeenCalled();
    await bot.respond("Mukendi");
    const lui = await bot.respond("relance lui");
    expect(lui.text).toContain("jean@ex.com");
  });

  it("relance : confirmation avant envoi, objet « Relance », rien si déjà payée", async () => {
    const api = mkApi();
    const bot = createCrmResponder(api, { now: () => NOW });
    const rem = await bot.respond("relance la facture SI-AAA111");
    expect(api.sendInvoice).not.toHaveBeenCalled();
    expect(rem.actions).toHaveLength(2);
    expect(await rem.actions[0].run()).toContain("Relance SI-AAA111 envoyée à jean@ex.com");
    expect(api.sendInvoice.mock.calls[0][1].subject).toBe("Relance — facture #SI-AAA111");
    expect(api.sendInvoice.mock.calls[0][1].body).toContain("$ 1 000,50");
    expect(T(await bot.respond("relance la facture SI-CCC333"))).toContain("déjà payée");
    expect(api.sendInvoice).toHaveBeenCalledTimes(1);
  });

  it("lot : « relance tous » = une confirmation par facture, la suivante après la décision", async () => {
    const invs = [...invoices, { id: "SI-DDD444", customerId: 1, date: "2026-12-01", dueDate: "2026-12-05", totalAmount: 50, paidAmount: 0, dueAmount: 50, currencySymbol: "$", createdAt: "2026-12-01T10:00:00" }];
    const api = mkApi({ invoices: vi.fn(async () => invs) });
    const bot = createCrmResponder(api, { now: () => NOW });
    const first = await bot.respond("relance tous");
    expect(first.text).toContain("Relance 1/");
    expect(api.sendInvoice).not.toHaveBeenCalled();
    const second = await first.actions[0].run(); // confirme la 1re
    expect(api.sendInvoice).toHaveBeenCalledTimes(1);
    expect(second.text).toContain("Relance 2/");
    expect(api.sendInvoice).toHaveBeenCalledTimes(1); // la 2e n'est pas envoyée sans clic
    const third = await second.actions[1].run(); // « Passer »
    expect(api.sendInvoice).toHaveBeenCalledTimes(1);
    expect(typeof third === "string" ? third : third.text).toBeTruthy();
    const stopped = await second.actions[2].run();
    expect(stopped).toContain("j’arrête");
  });

  it("paiement : jamais écrit par l'assistant, bouton de navigation vers la facture", async () => {
    const api = mkApi();
    const bot = createCrmResponder(api, { now: () => NOW });
    const r = await bot.respond("enregistre le paiement de la facture SI-AAA111");
    expect(r.text).toContain("Make a payment");
    expect(r.actions[0]).toMatchObject({ go: "/admin/sale/SI-AAA111" });
    expect(api.sendInvoice).not.toHaveBeenCalled();
    expect(T(await bot.respond("enregistre le paiement de la facture SI-CCC333"))).toContain("déjà payée");
  });

  it("vente simple : payload identique à l'écran, rien avant confirmation", async () => {
    const lines = parseSaleLines(prods2, "vends 3 Riz et 2,5 huile à Mukendi");
    expect(lines.map((l) => [l.product.name, l.qty])).toEqual([["Riz", 3], ["Huile", 2.5]]);
    const payload = buildSalePayload(1, lines, NOW);
    expect(payload).toEqual({
      date: "2026-12-26", customerId: 1, paidAmount: [], dueDate: "2027-01-09",
      saleInvoiceProduct: [
        { productId: 1, productQuantity: 3, productUnitSalePrice: 12.5, tax: 16, productDiscount: 0 },
        { productId: 2, productQuantity: 2.5, productUnitSalePrice: 30, tax: 0, productDiscount: 0 },
      ],
    });
    const api = mkApi();
    const bot = createCrmResponder(api, { now: () => NOW });
    expect(T(await bot.respond("vends du riz à Mukendi"))).toContain("quantité");
    expect(T(await bot.respond("vends 3 riz"))).toContain("Pour quel client");
    const r = await bot.respond("vends 3 riz et 2 huille à Mukendi"); // faute de frappe
    expect(r.text).toContain("3 × Riz");
    expect(r.text).toContain("⚠ stock 2");
    expect(api.createSale).not.toHaveBeenCalled();
    const done = await r.actions[0].run();
    expect(api.createSale).toHaveBeenCalledWith(expect.objectContaining({ customerId: 1, paidAmount: [] }));
    expect(done.text).toContain("S-NEW1");
    expect(done.actions[0]).toMatchObject({ go: "/admin/sale/S-NEW1" });
  });
});

function fmtIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
