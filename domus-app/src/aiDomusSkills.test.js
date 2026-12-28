import { describe, expect, it, vi } from "vitest";
import {
  fixTypos, fuzzyEq, lev, parsePeriod, sumByCurrency, ordinalIndex, expenseDescription, expenseCategory, expenseDate, answerCompare,
  activeMethods, answerExpiring, answerLate, matchMethod, matchUnit, parseAmount, ticketTitle, answerReminder, answerSummary, answerVacant, createDomusResponder,
  detectIntent, findTenantLeases, lateLeases, monthlyRentByCurrency, norm,
} from "./aiDomusSkills.js";

const NOW = new Date(2026, 11, 26);
const T = (r) => (typeof r === "string" ? r : r.text);
const L = (o) => ({ status: "active", contractSigned: true, isOverdue: false, currencySymbol: "$", ...o });
const leases = [
  L({ id: 1, tenantFirstName: "Bénédicte", tenantLastName: "Kabamba", propertyName: "Villa", unitName: "A1", rentAmount: "450.50", isOverdue: true, lateCount: 2, overdueDays: 40, overdueDueDate: "2026-11-10", endDate: "2027-01-15" }),
  L({ id: 2, tenantFirstName: "Eddy", tenantLastName: "Mutombo", propertyName: "Villa", unitName: "A2", rentAmount: "300", currencySymbol: "FC", endDate: "2027-12-31" }),
  L({ id: 3, tenantFirstName: "Moïse", tenantLastName: "Ilunga", unitName: "B1", rentAmount: "200", isOverdue: true, contractSigned: false }),
  L({ id: 4, tenantFirstName: "Ancien", tenantLastName: "Kabamba", status: "terminated", isOverdue: true }),
];

describe("assistant Domus", () => {
  it("normalise accents et ponctuation", () => {
    expect(norm("Quels loyers sont EN RETARD ?")).toBe("quels loyers sont en retard");
    expect(norm("Résumé")).toBe("resume");
  });

  it("détecte l'intention, relance prioritaire sur retard", () => {
    expect(detectIntent("Quels loyers sont en retard ?")).toBe("late");
    expect(detectIntent("Relance le locataire en retard")).toBe("send");
    expect(detectIntent("Envoie la facture à Kabamba")).toBe("send");
    expect(detectIntent("Enregistre un paiement de 450 $ pour Kabamba")).toBe("pay");
    expect(detectIntent("Kabamba a payé 450 $")).toBe("pay");
    expect(detectIntent("Crée un ticket : fuite d'eau à A1")).toBe("createTicket");
    expect(detectIntent("Quels tickets de maintenance sont ouverts ?")).toBe("maintenance");
    expect(detectIntent("Qui n'a pas payé ?")).toBe("late");
    expect(detectIntent("Quels baux expirent bientôt ?")).toBe("expiring");
    expect(detectIntent("logements vacants")).toBe("vacant");
    expect(detectIntent("Résumé de ma gestion")).toBe("summary");
    expect(detectIntent("Kabamba")).toBe(null);
  });

  it("retards = baux actifs signés en retard seulement", () => {
    expect(lateLeases(leases).map((l) => l.id)).toEqual([1]);
    const txt = answerLate(leases);
    expect(txt).toContain("Bénédicte Kabamba");
    expect(txt).toContain("2 échéances en retard");
    expect(txt).not.toContain("Moïse");
  });

  it("baux qui se terminent dans 60 jours", () => {
    const txt = answerExpiring(leases, NOW);
    expect(txt).toContain("15/01/2027");
    expect(txt).not.toContain("Eddy");
  });

  it("loyers par devise, jamais additionnés entre devises ni arrondis", () => {
    const r = monthlyRentByCurrency(leases);
    expect(r).toHaveLength(2);
    expect(r.join(" ")).toContain("650,50");
    expect(r.join(" ")).toContain("FC 300,00");
    expect(answerSummary({ properties: 2, units: 3 }, leases)).toContain("Baux avec loyer en retard : 1");
  });

  it("vacants", () => {
    expect(answerVacant([{ status: "vacant", name: "C3", propertyName: "Tour", monthlyRent: "120.25", currencySymbol: "$" }, { status: "occupied", name: "C4" }]))
      .toMatch(/1 logement est vacant[\s\S]*Tour · C3[\s\S]*120,25/);
  });

  it("recherche locataire : actif d'abord, accents ignorés", () => {
    expect(findTenantLeases(leases, "situation de kabamba").map((l) => l.id)).toEqual([1, 4]);
    expect(findTenantLeases(leases, "benedicte")[0].id).toBe(1);
  });

  it("brouillon de relance pour le locataire en retard, rien d'envoyé", () => {
    const txt = answerReminder(leases, "relance Kabamba");
    expect(txt).toContain("Bonjour Bénédicte");
    expect(txt).toContain("10/11/2026");
    expect(txt).toContain("$ 450,50");
    expect(txt).toContain("Rien n’est envoyé");
    expect(answerReminder(leases, "relance Eddy")).toContain("est à jour");
  });

  it("ne fait que des lectures via l'api injectée, avec cache", async () => {
    const api = { leases: vi.fn(async () => leases), units: vi.fn(async () => []), maintenance: vi.fn(async () => []), dashboard: vi.fn(async () => ({})) };
    const r = createDomusResponder(api, { now: () => NOW });
    expect(T(await r.respond("loyers en retard"))).toContain("Bénédicte");
    expect(await r.respond("Eddy")).toContain("Eddy Mutombo");
    expect(api.leases).toHaveBeenCalledTimes(1);
    const reco = await r.recommendations();
    expect(reco.map((x) => x.tag)).toEqual(["Loyers", "Baux"]);
  });

  it("montants exacts, sans arrondi", () => {
    expect(parseAmount("paiement de 450,50 $")).toBe(450.5);
    expect(parseAmount("paiement de 1 500,25 FC")).toBe(1500.25);
    expect(parseAmount("paiement de 1.500 FC")).toBe(1500);
    expect(parseAmount("paiement de 450.75")).toBe(450.75);
    expect(parseAmount("pas de montant")).toBe(null);
  });

  it("moyen de paiement parmi les moyens actifs", () => {
    const methods = activeMethods({ getAllPaymentMethod: [
      { id: 1, methodName: "Espèces", status: "true" }, { id: 2, methodName: "M-Pesa", status: "true" }, { id: 3, methodName: "Airtel", status: "false" },
    ] });
    expect(methods.map((m) => m.label)).toEqual(["Espèces", "M-Pesa"]);
    expect(matchMethod("en espèces", methods).label).toBe("Espèces");
    expect(matchMethod("par m-pesa", methods).label).toBe("M-Pesa");
    expect(matchMethod("par airtel", methods)).toBe(null);
  });

  it("ticket : titre et logement", () => {
    expect(ticketTitle("Crée un ticket : fuite d'eau à A1")).toBe("Fuite d'eau à A1");
    expect(ticketTitle("Signale une panne de courant à A2")).toBe("Panne de courant à A2");
    const units = [{ id: 7, propertyId: 3, name: "A1", propertyName: "Villa" }, { id: 8, propertyId: 4, name: "A1", propertyName: "Tour" }];
    expect(matchUnit(units, "fuite à A1")).toHaveLength(2);
    expect(matchUnit(units, "fuite à A1 de la Tour").map((u) => u.id)).toEqual([8]);
  });

  it("actions : rien n'est écrit avant le clic de confirmation", async () => {
    const api = {
      leases: vi.fn(async () => leases),
      units: vi.fn(async () => [{ id: 7, propertyId: 3, name: "A1", propertyName: "Villa" }]),
      maintenance: vi.fn(async () => []),
      dashboard: vi.fn(async () => ({})),
      paymentMethods: vi.fn(async () => ({ getAllPaymentMethod: [{ id: 1, methodName: "Espèces", status: "true" }] })),
      leaseFeeDues: vi.fn(async () => ({ hasSyndic: false })),
      remindLease: vi.fn(async (_id, _t, extra) => (extra.preview ? { hash: "h1", messages: [{ label: "Bénédicte", phone: "+243", text: "Loyer dû", segments: 1 }] } : { smsStatus: "sent" })),
      createPayment: vi.fn(async () => ({ id: 99 })),
      createMaintenance: vi.fn(async () => ({ id: 5 })),
    };
    const r = createDomusResponder(api, { now: () => NOW });

    const sms = await r.respond("Envoie la relance à Kabamba");
    expect(sms.text).toContain("« Loyer dû »");
    expect(api.remindLease).toHaveBeenCalledWith(1, { tenant: true }, { preview: true });
    expect(await sms.actions[0].run()).toContain("Relance envoyée");
    expect(api.remindLease).toHaveBeenLastCalledWith(1, { tenant: true }, { previewHash: "h1" });

    const pay = await r.respond("Enregistre un paiement de 450,50 $ pour Kabamba en espèces");
    expect(pay.text).toContain("$ 450,50");
    expect(api.createPayment).not.toHaveBeenCalled();
    await pay.actions[0].run();
    expect(api.createPayment).toHaveBeenCalledWith({ leaseId: 1, paymentDate: "2026-12-26", amount: 450.5, method: "Espèces", reference: null, receivedBy: null });
    expect(await pay.actions[1].run()).toContain("Annulé");

    expect(T(await r.respond("Enregistre un paiement de 300 $ pour Eddy en espèces"))).toContain("Je ne convertis pas");

    const tk = await r.respond("Crée un ticket : fuite d'eau à A1");
    expect(api.createMaintenance).not.toHaveBeenCalled();
    await tk.actions[0].run();
    expect(api.createMaintenance.mock.calls[0][0]).toMatchObject({ title: "Fuite d'eau à A1", propertyId: 3, unitId: 7, status: "open" });
  });

  it("syndic : renvoie vers l'écran Loyers", async () => {
    const api = { leases: async () => leases, leaseFeeDues: async () => ({ hasSyndic: true }), paymentMethods: async () => [] };
    const r = createDomusResponder(api, { now: () => NOW });
    const res = await r.respond("Enregistre un paiement de 100 $ pour Kabamba en espèces");
    expect(T(res)).toContain("syndic");
    expect(res.actions[0].go).toBe("loyers");
  });

  /* ---------- V2 ---------- */
  const PAY = (o) => ({ id: 1, leaseId: 1, status: "paid", rowKind: "payment", amount: "100.10", currencySymbol: "$", paymentDate: "2026-12-05", method: "Espèces", ...o });

  it("fautes de frappe et dictée", () => {
    expect(lev("retard", "retrad")).toBe(1);
    expect(fuzzyEq("retrad", "retard")).toBe(true);
    expect(fuzzyEq("pay", "paye")).toBe(false);
    expect(fixTypos("quel loyers en retrad")).toContain("retard");
    expect(detectIntent("quels loyers sont en retrad ?")).toBe("late");
    expect(detectIntent("quells batiments sont vacnts")).toBe("vacant");
    expect(detectIntent("enregistre un paiment de 50 $")).toBe("pay");
    expect(detectIntent("relanse tous les retards")).toBe("bulk");
    expect(detectIntent("combien doit Kabamba")).toBe("owed");
    expect(detectIntent("total des impayés")).toBe("owed");
    expect(detectIntent("anciens locataires qui doivent")).toBe("former");
    expect(detectIntent("paiements encaissés ce mois")).toBe("collected");
    expect(detectIntent("compare avec le mois dernier")).toBe("compare");
    expect(detectIntent("échéances de cette semaine")).toBe("upcoming");
    expect(detectIntent("les plus gros retards")).toBe("top");
    expect(detectIntent("alertes")).toBe("alerts");
    expect(detectIntent("dépenses du mois")).toBe("expenses");
    expect(detectIntent("enregistre une dépense de 120 $ pour la Villa : portail")).toBe("createExpense");
    expect(detectIntent("envoie le reçu à Kabamba")).toBe("receipt");
    expect(detectIntent("et lui ?")).toBe("follow");
    expect(detectIntent("ouvre l'écran loyers")).toBe("goto");
    expect(findTenantLeases(leases, "situation de kabambaa").map((l) => l.id)).toContain(1);
  });

  it("périodes", () => {
    expect(parsePeriod("ce mois", NOW)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(parsePeriod("le mois dernier", NOW)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(parsePeriod("en novembre", NOW)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(parsePeriod("en decembre 2025", NOW)).toMatchObject({ from: "2025-12-01", to: "2025-12-31" });
    expect(parsePeriod("depuis le 01/12", NOW)).toMatchObject({ from: "2026-12-01", to: "2026-12-26" });
    expect(parsePeriod("cette semaine", NOW)).toMatchObject({ from: "2026-12-21", to: "2026-12-27" });
    expect(parsePeriod("hier", NOW)).toMatchObject({ from: "2026-12-25", to: "2026-12-25" });
    expect(parsePeriod("bonjour", NOW)).toBe(null);
  });

  it("sommes exactes par devise, sans mélange ni arrondi", () => {
    const r = sumByCurrency([{ symbol: "$", amount: "0.1" }, { symbol: "$", amount: 0.2 }, { symbol: "FC", amount: "1000.05" }]);
    expect(r).toEqual([{ symbol: "$", total: 0.3, count: 2 }, { symbol: "FC", total: 1000.05, count: 1 }]);
  });

  it("encaissements et comparaison mensuelle", () => {
    const pays = [PAY({}), PAY({ id: 2, amount: "50.20", paymentDate: "2026-12-10" }), PAY({ id: 3, amount: "80", paymentDate: "2026-11-10" }), PAY({ id: 4, status: "pending" }), PAY({ id: 5, rowKind: "due" })];
    const cur = parsePeriod("ce mois", NOW);
    const prev = parsePeriod("le mois dernier", NOW);
    const txt = answerCompare(pays, cur, prev);
    expect(txt).toContain("$ 150,30");
    expect(txt).toContain("$ 80,00");
    expect(txt).toContain("en hausse de $ 70,30");
  });

  it("dépense : analyse de la phrase", () => {
    expect(expenseDescription("Enregistre une dépense de 120 $ pour la Villa : réparation du portail", "Villa")).toBe("Réparation du portail");
    expect(expenseCategory("assurance incendie")).toBe("insurance");
    expect(expenseCategory("achat de peinture")).toBe("maintenance_general");
    expect(expenseDate("le 12/11", NOW)).toBe("2026-11-12");
    expect(expenseDate("hier", NOW)).toBe("2026-12-25");
    expect(ordinalIndex("le 2e")).toBe(1);
    expect(ordinalIndex("le premier")).toBe(0);
    expect(ordinalIndex("le dernier")).toBe(-1);
  });

  const v2api = (over = {}) => ({
    leases: vi.fn(async () => leases),
    units: vi.fn(async () => [{ id: 7, propertyId: 3, name: "A1", propertyName: "Villa" }]),
    maintenance: vi.fn(async () => []),
    dashboard: vi.fn(async () => ({})),
    payments: vi.fn(async () => [PAY({}), PAY({ id: 9, amount: "20", paymentDate: "2026-11-02" })]),
    leaseDues: vi.fn(async (id) => (id === 1 ? { flagged: true, totalDue: 901, credit: 0, dues: [{ id: 5, dueDate: "2026-11-10", remaining: 450.5 }, { id: 6, dueDate: "2026-12-10", remaining: 450.5 }] } : { totalDue: 0, dues: [] })),
    formerDebtors: vi.fn(async () => ({ rows: [{ leaseId: 4, reference: "B4", tenants: [{ name: "Ancien K" }], propertyName: "Villa", unitName: "A3", balance: "120.40", currency: { id: 1, symbol: "$" } }], totals: [{ currencyId: 1, amount: "120.40" }] })),
    properties: vi.fn(async () => [{ id: 3, name: "Villa" }, { id: 4, name: "Tour Nord" }]),
    currencies: vi.fn(async () => ({ getAllCurrency: [{ id: 1, currencyCode: "USD", currencyName: "Dollar", currencySymbol: "$", status: true }, { id: 2, currencyCode: "CDF", currencyName: "Franc", currencySymbol: "FC", status: true }] })),
    setting: vi.fn(async () => ({ currencyId: 1 })),
    propertyExpenses: vi.fn(async () => [{ id: 1, amount: "120.50", currencyId: 1, category: "security" }]),
    createPropertyExpense: vi.fn(async () => ({ id: 77 })),
    remindLease: vi.fn(async (id, _t, extra) => (extra.preview ? { hash: `h${id}`, messages: id === 3 ? [] : [{ label: "L", phone: "+243", text: `Loyer ${id}`, segments: 1 }] } : { smsStatus: "sent" })),
    ...over,
  });

  it("montants dus : API leaseDues, jamais recalculés ; total par devise", async () => {
    const api = v2api();
    const r = createDomusResponder(api, { now: () => NOW });
    const one = await r.respond("combien doit Kabamba ?");
    expect(one.text).toContain("$ 901,00");
    expect(one.actions[0].go).toBe("loyers");
    const all = await r.respond("total des impayés");
    expect(T(all)).toContain("Total par devise : $ 901,00");
    expect(api.leaseDues).toHaveBeenCalledWith(1);
    const former = await r.respond("anciens locataires qui doivent");
    expect(T(former)).toContain("$ 120,40");
  });

  it("suite de conversation : et lui, son contrat, le 1er, relance-le", async () => {
    const api = v2api();
    const r = createDomusResponder(api, { now: () => NOW });
    await r.respond("quels loyers sont en retard ?");
    const sms = await r.respond("relance le premier");
    expect(sms.text).toContain("Bénédicte Kabamba");
    expect(api.remindLease).toHaveBeenCalledTimes(1);
    expect(T(await r.respond("combien doit-il ?"))).toContain("$ 901,00");
    expect((await r.respond("son contrat")).actions[0].go).toBe("baux");
    expect(T(await r.respond("et lui ?"))).toContain("Kabamba");
    const sms2 = await r.respond("relance-le");
    expect(sms2.text).toContain("Bénédicte Kabamba");
  });

  it("filtres : période, devise, bien", async () => {
    const api = v2api();
    const r = createDomusResponder(api, { now: () => NOW });
    expect(T(await r.respond("paiements encaissés ce mois"))).toContain("$ 100,10");
    expect(T(await r.respond("paiements en novembre"))).toContain("$ 20,00");
    expect(T(await r.respond("paiements en janvier"))).toContain("Aucun paiement");
    expect(T(await r.respond("loyers en retard en francs"))).toContain("Aucun loyer en retard");
    expect(T(await r.respond("loyers en retard à la Villa"))).toContain("Bénédicte");
    expect(T(await r.respond("historique de Kabamba"))).toMatch(/05\/12\/2026 — \$ 100,10/);
    expect(T(await r.respond("dépenses du mois"))).toContain("USD 120,50");
    expect(api.propertyExpenses).toHaveBeenCalledWith({ propertyId: undefined, dateFrom: "2026-12-01", dateTo: "2026-12-31" });
  });

  it("relance de lot = confirmations unitaires, rien n'est groupé", async () => {
    const two = [...leases.slice(0, 1), L({ id: 5, tenantFirstName: "Zed", tenantLastName: "Nkulu", isOverdue: true, overdueDays: 5, lateCount: 1 }), L({ id: 3, tenantFirstName: "Nophone", tenantLastName: "X", isOverdue: true, overdueDays: 2 })];
    const api = v2api({ leases: vi.fn(async () => two) });
    const r = createDomusResponder(api, { now: () => NOW });
    const first = await r.respond("relance tous les retards");
    expect(first.text).toContain("Relance 1 sur 3");
    expect(api.remindLease).toHaveBeenCalledTimes(1);
    expect(first.actions.map((a) => a.label)).toEqual(["Envoyer le SMS", "Passer au suivant", "Arrêter"]);
    const second = await first.actions[0].run();
    expect(second.text).toContain("Relance envoyée à Bénédicte");
    expect(second.text).toContain("Zed Nkulu");
    expect(api.remindLease.mock.calls.filter((c) => !c[2].preview)).toHaveLength(1);
    const third = await second.actions[1].run();
    expect(third).toContain("passé");
    expect(await second.actions[2].run()).toContain("arrêté");
  });

  it("dépense : récap puis même payload que l'écran Dépenses", async () => {
    const api = v2api();
    const r = createDomusResponder(api, { now: () => NOW });
    const e = await r.respond("Enregistre une dépense de 120,50 $ pour la Villa : réparation du portail");
    expect(e.text).toContain("USD 120,50");
    expect(api.createPropertyExpense).not.toHaveBeenCalled();
    await e.actions[0].run();
    expect(api.createPropertyExpense).toHaveBeenCalledWith({
      propertyId: 3, unitId: null, leaseId: null, category: "maintenance_general", description: "Réparation du portail", amount: 120.5, currencyId: 1,
      expenseDate: "2026-12-26", paymentMethod: "cash", paymentStatus: "paid", paymentPlan: "single",
    });
    expect(T(await r.respond("enregistre une dépense de 50 $ : bidon"))).toContain("Pour quel bien");
  });

  it("navigation : reçu, écran, listes", async () => {
    const r = createDomusResponder(v2api(), { now: () => NOW });
    expect((await r.respond("envoie le reçu de Kabamba")).actions[0]).toMatchObject({ go: "paiement" });
    expect((await r.respond("ouvre l'écran maintenance")).actions[0]).toMatchObject({ go: "maintenance" });
    expect((await r.respond("quels loyers sont en retard ?")).actions[0]).toMatchObject({ go: "loyers" });
    expect((await r.respond("alertes")).actions[0].go).toBe("loyers");
  });
});
