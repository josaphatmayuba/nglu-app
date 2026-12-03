// Contrat signe pour tous les baux de ce test (la regle « contrat non signe » est couverte par lease-contract-signed.spec).
jest.mock("./lease-contract-signed", () => ({
  ...jest.requireActual("./lease-contract-signed"),
  loadSignedLeaseIds: async (_db: unknown, ids: number[]) => new Set(ids.map(Number)),
  loadUnsignedLeaseIds: async () => new Set<number>(),
  isLeaseContractSigned: async () => true,
}));
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PropertyManagementService } from "./property-management.service";
import { realEstateLeases, realEstateRentPayments } from "../database/schema";

// Preavis pour defaut de paiement — Tests cibles :
// le SEUIL est la garantie centrale de cette feature. Le bouton n'apparait dans
// l'UI qu'au-dela d'un mois du, mais c'est le backend qui doit refuser, sinon un
// appel direct a l'API notifierait un preavis a un locataire a jour — une faute
// grave vis-a-vis du locataire, pas une simple erreur d'affichage.
// On verifie donc : refus a 1 mois ou moins, envoi au-dela, exclusion des
// echeances `pending`, trace ecrite, et absence de trace si aucun canal
// locataire n'aboutit.

const ORG = 1;

function makeService(opts: {
  lease?: any;
  payments?: any[];
  smsOk?: boolean;
  emailThrows?: boolean;
  recipients?: any[];
  graceDays?: number;
} = {}) {
  const updates: { table: any; vals: any }[] = [];
  const sentSms: any[] = [];
  const sentEmails: any[] = [];
  const ownerCalls: any[][] = [];

  const lease =
    "lease" in opts
      ? opts.lease
      : {
          id: 10,
          organizationId: ORG,
          tenantId: 7,
          propertyId: 3,
          reference: "BAIL-2026-014",
          startDate: "2026-01-01",
          rentAmount: "100.00",
          nextInvoiceDate: "2026-02-01",
          noticeSentAt: null,
          currencySymbol: "$",
          tenantFirstName: "Jean",
          tenantLastName: "Kabila",
          tenantEmail: "jean@example.com",
          tenantPhone: "+243900000000",
          emergencyPhone: "+243810000000",
          propertyName: "Villa Ngaliema",
          propertyAddress: "12 av. Ngaliema",
          unitName: "Appt 3B",
        };
  const payments = opts.payments ?? [];

  const db: any = {
    update: (table: any) => ({
      set: (vals: any) => ({
        where: () => {
          updates.push({ table, vals });
          return Promise.resolve();
        },
      }),
    }),
    select: (_cols?: any) => ({
      from: (table: any) => {
        const chain: any = {
          leftJoin: () => chain,
          innerJoin: () => chain,
          where: () => ({
            // Les paiements sont `await`es directement (liste), le bail passe
            // par `.limit(1)` : on expose les deux formes sur le meme objet.
            then: (resolve: any, reject: any) =>
              Promise.resolve(table === realEstateRentPayments ? payments : []).then(resolve, reject),
            limit: () =>
              Promise.resolve(table === realEstateLeases && lease ? [lease] : []),
            // Reglage org (delai de grace) : vide = defaut (5 jours).
            orderBy: () => ({
              limit: () => Promise.resolve(opts.graceDays != null ? [{ days: opts.graceDays }] : []),
            }),
          }),
        };
        return chain;
      },
    }),
  };

  const emails = {
    send: async (msg: any) => {
      if (opts.emailThrows) throw new Error("smtp down");
      sentEmails.push(msg);
      return { ok: true };
    },
  };
  const sms = {
    sendSms: async (msg: any) => {
      sentSms.push(msg);
      return { success: opts.smsOk ?? true };
    },
  };
  const tenantPortal = {
    portalUrlForTenant: async () => "https://portal.example/t/abc",
    appendPortalFooterToSms: async (text: string) => text,
    appendPortalFooterToEmail: async (html: string) => html,
  };
  const ownerNotifications = {
    ownerNameForProperty: async () => "Jean Mukendi",
    landlordForProperty: async () => ({ name: "Jean Mukendi", phone: "+243811111111" }),
    propertyContactVars: async () => ({
      ownerContact: "proprietaire Marie au +243811111111",
      managerContact: "",
      contacts: "proprietaire Marie au +243811111111",
    }),
    renderMessage: async (_e: string, fallback: string, vars: Record<string, string>) => {
      let out = fallback;
      for (const [k, v] of Object.entries(vars)) out = out.replace(new RegExp(`\\{${k}\\}`, "g"), v ?? "");
      return out;
    },
    fitOneSms: (t: string) => t,
    notifyDefaultNotice: async (...args: any[]) => {
      ownerCalls.push(args);
      return true;
    },
    // 1 locataire par defaut (= principal du bail) ; opts.recipients simule un bail multi-locataires.
    leaseRecipients: async () =>
      new Map([
        [
          10,
          opts.recipients ?? [
            {
              customerId: 7,
              name: "Jean Kabila",
              firstName: "Jean",
              civilName: "Mr Jean Kabila",
              phone: lease?.tenantPhone ?? null,
              email: lease?.tenantEmail ?? null,
              isPrincipal: true,
            },
          ],
        ],
      ]),
  };

  const service = new PropertyManagementService(
    db,
    {} as any,
    emails as any,
    sms as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    tenantPortal as any,
    {} as any,
    ownerNotifications as any,
    {} as any,
  );

  return { service, updates, sentSms, sentEmails, ownerCalls };
}

// Un bail demarre il y a `monthsAgo` mois, pour forcer un nombre de mois exigibles.
function startDateMonthsAgo(monthsAgo: number) {
  const d = new Date();
  const m = new Date(d.getFullYear(), d.getMonth() - monthsAgo, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-01`;
}

// Bail demarre il y a N mois => monthsDue = N + 1 (mois courant inclus).
// Avec un loyer de 100, `paid(k)` couvre k mois entiers.
const paid = (months: number) => [{ amount: String(months * 100), status: "paid" }];

const leaseStarted = (monthsAgo: number, extra: Record<string, unknown> = {}) => ({
  id: 10,
  organizationId: ORG,
  tenantId: 7,
  propertyId: 3,
  reference: "BAIL-2026-014",
  startDate: startDateMonthsAgo(monthsAgo),
  rentAmount: "100.00",
  nextInvoiceDate: startDateMonthsAgo(monthsAgo),
  noticeSentAt: null,
  currencySymbol: "$",
  tenantFirstName: "Jean",
  tenantLastName: "Kabila",
  tenantEmail: "jean@example.com",
  tenantPhone: "+243900000000",
  emergencyPhone: "+243810000000",
  propertyName: "Villa Ngaliema",
  propertyAddress: "12 av. Ngaliema",
  unitName: "Appt 3B",
  ...extra,
});

// Date figee au 20 du mois : toutes les echeances du 1er ont passe la grace (5 j).
beforeAll(() => {
  jest.useFakeTimers({ now: new Date(2026, 9, 20, 12), doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
});
afterAll(() => jest.useRealTimers());

describe("sendDefaultNotice — seuil de plus d'un mois impaye", () => {
  it("refuse un locataire a jour et n'envoie rien", async () => {
    // 3 mois exigibles, 3 mois payes => 0 mois du.
    const { service, sentSms, sentEmails, updates } = makeService({
      lease: leaseStarted(2),
      payments: paid(3),
    });
    await expect(service.sendDefaultNotice(10, ORG)).rejects.toBeInstanceOf(BadRequestException);
    expect(sentSms).toHaveLength(0);
    expect(sentEmails).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  it("refuse a exactement 1 mois du (le seul mois en cours n'est pas un defaut)", async () => {
    // 3 mois exigibles, 2 payes => 1 mois du : sous le seuil, strictement.
    const { service, sentSms, sentEmails, updates } = makeService({
      lease: leaseStarted(2),
      payments: paid(2),
    });
    await expect(service.sendDefaultNotice(10, ORG)).rejects.toBeInstanceOf(BadRequestException);
    expect(sentSms).toHaveLength(0);
    expect(sentEmails).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  it("envoie au-dela d'un mois du, au locataire ET a sa personne de contact", async () => {
    // 3 mois exigibles, 1 paye => 2 mois dus : au-dessus du seuil.
    const { service, sentSms, sentEmails, updates } = makeService({
      lease: leaseStarted(2),
      payments: paid(1),
    });
    const res = await service.sendDefaultNotice(10, ORG);

    expect(res.monthsBehind).toBe(2);
    expect(res.balance).toBe(200);
    expect(res.smsSent).toBe(true);
    expect(res.emailSent).toBe(true);
    expect(res.contactNotified).toBe(true);

    // 2 SMS : le locataire, puis la personne de contact.
    expect(sentSms).toHaveLength(2);
    expect(sentSms[0].phone).toBe("+243900000000");
    expect(sentSms[1].phone).toBe("+243810000000");
    // Le message de la personne de contact ne porte JAMAIS le lien portail :
    // il ne s'adresse pas au locataire.
    expect(sentSms[1].message).not.toContain("https://portal.example");
    expect(sentEmails).toHaveLength(1);
  });

  it("trace la date d'envoi et les mois dus sur le bail", async () => {
    const { service, updates } = makeService({
      lease: leaseStarted(3),
      payments: paid(1),
    });
    await service.sendDefaultNotice(10, ORG);

    const trace = updates.find((u) => u.table === realEstateLeases);
    expect(trace).toBeDefined();
    // 4 mois exigibles - 1 couvert = 3 mois dus, figes a l'instant du preavis.
    expect(trace!.vals.defaultNoticeMonthsBehind).toBe(3);
    expect(trace!.vals.defaultNoticeSentAt).toBeDefined();
  });

  it("ignore les echeances `pending` dans la couverture", async () => {
    // 3 mois exigibles ; 1 paye + 2 `pending` (generees, non encaissees).
    // Les pending ne doivent PAS couvrir : le locataire reste a 2 mois dus.
    const { service } = makeService({
      lease: leaseStarted(2),
      payments: [
        { amount: "100", status: "paid" },
        { amount: "100", status: "pending" },
        { amount: "100", status: "pending" },
      ],
    });
    const res = await service.sendDefaultNotice(10, ORG);
    expect(res.monthsBehind).toBe(2);
  });

  it("ne trace rien si aucun canal locataire n'aboutit", async () => {
    // Ni telephone ni email exploitables : enregistrer un preavis que le
    // locataire n'a jamais recu vider la trace de sa valeur de preuve.
    const { service, updates } = makeService({
      lease: leaseStarted(2, { tenantPhone: null, tenantEmail: null }),
      payments: paid(1),
    });
    await expect(service.sendDefaultNotice(10, ORG)).rejects.toBeInstanceOf(BadRequestException);
    expect(updates).toHaveLength(0);
  });

  it("refuse un bail introuvable", async () => {
    const { service } = makeService({ lease: null });
    await expect(service.sendDefaultNotice(999, ORG)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("sendDefaultNotice — plusieurs locataires par bail", () => {
  const person = (id: number, first: string, phone: string | null, email: string | null) => ({
    customerId: id,
    name: `${first} Kabila`,
    firstName: first,
    civilName: `Mr ${first} Kabila`,
    phone,
    email,
    isPrincipal: id === 7,
  });

  it("1 locataire : 1 SMS + 1 email + contact, rattaches au bail (inchange)", async () => {
    const { service, sentSms, sentEmails } = makeService({ lease: leaseStarted(2), payments: paid(1) });
    await service.sendDefaultNotice(10, ORG);
    expect(sentSms).toHaveLength(2);
    expect(sentSms[0].relatedType).toBe("real-estate-lease");
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].relatedType).toBe("real-estate-lease");
  });

  it("2 locataires : 2 SMS + 2 emails, chacun trace sur son dossier, 1 seul message au contact", async () => {
    const { service, sentSms, sentEmails, ownerCalls } = makeService({
      lease: leaseStarted(2),
      payments: paid(1),
      recipients: [
        person(7, "Jean", "+243900000000", "jean@example.com"),
        person(8, "Marie", "+243900000001", "marie@example.com"),
      ],
    });
    const res = await service.sendDefaultNotice(10, ORG);
    const tenantSms = sentSms.filter((m) => m.relatedType === "tenant");
    expect(tenantSms.map((m) => m.phone)).toEqual(["+243900000000", "+243900000001"]);
    expect(tenantSms.map((m) => m.relatedId)).toEqual([7, 8]);
    expect(tenantSms[1].message).toContain("Marie");
    expect(sentEmails.map((m) => m.to)).toEqual(["jean@example.com", "marie@example.com"]);
    // contact d'urgence : un seul SMS, non lie a un locataire
    expect(sentSms.filter((m) => m.phone === "+243810000000")).toHaveLength(1);
    // proprietaire : un seul appel, nom "A & B"
    expect(ownerCalls).toHaveLength(1);
    expect(ownerCalls[0][3].tenantName).toBe("Mr Jean Kabila & Mr Marie Kabila");
    expect(res.smsSent).toBe(true);
  });

  it("numero partage : 1 seul SMS (le 2e locataire a phone=null apres dedoublonnage)", async () => {
    const { service, sentSms } = makeService({
      lease: leaseStarted(2),
      payments: paid(1),
      recipients: [
        person(7, "Jean", "+243900000000", "jean@example.com"),
        person(8, "Marie", null, "marie@example.com"),
      ],
    });
    await service.sendDefaultNotice(10, ORG);
    expect(sentSms.filter((m) => m.phone === "+243900000000")).toHaveLength(1);
  });
});

describe("sendDefaultNotice — seules les echeances hors grace sont reclamees", () => {
  it("mois courant encore dans la grace : exclu du montant et du nombre de mois, cite en information", async () => {
    // Le 3 du mois, grace 5 j : l'echeance du 1er n'est pas encore en retard.
    jest.setSystemTime(new Date(2026, 9, 3, 12));
    try {
      const { service, sentSms, sentEmails, updates } = makeService({ lease: leaseStarted(2), payments: [] });
      const res = await service.sendDefaultNotice(10, ORG);
      expect(res.monthsBehind).toBe(2);
      expect(res.balance).toBe(200);
      expect(sentSms[0].message).toContain("2 mois");
      expect(sentSms[0].message).toContain("200 $");
      expect(sentEmails[0].html).toContain("Total reclame");
      expect(sentEmails[0].html).toContain("Pour information : 100 $");
      expect(updates.find((u) => u.table === realEstateLeases)!.vals.defaultNoticeMonthsBehind).toBe(2);
    } finally {
      jest.setSystemTime(new Date(2026, 9, 20, 12));
    }
  });

  it("1 seul mois hors grace + 1 en grace : refuse (le mois en grace ne fait pas franchir le seuil)", async () => {
    jest.setSystemTime(new Date(2026, 9, 3, 12));
    try {
      const { service, sentSms } = makeService({ lease: leaseStarted(1), payments: [] });
      await expect(service.sendDefaultNotice(10, ORG)).rejects.toBeInstanceOf(BadRequestException);
      expect(sentSms).toHaveLength(0);
    } finally {
      jest.setSystemTime(new Date(2026, 9, 20, 12));
    }
  });
});
