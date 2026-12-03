// Contrat signe pour tous les baux de ce test (la regle « contrat non signe » est couverte par lease-contract-signed.spec).
jest.mock("./lease-contract-signed", () => ({
  ...jest.requireActual("./lease-contract-signed"),
  loadSignedLeaseIds: async (_db: unknown, ids: number[]) => new Set(ids.map(Number)),
  loadUnsignedLeaseIds: async () => new Set<number>(),
  isLeaseContractSigned: async () => true,
}));
import { computeLeaseTotalDue, computeTerminationCharge } from "./lease-proration";
import { computeEndedLeaseBalance } from "./former-debt";
import { formatMoneyFr, loadLeaseTotalDue } from "./lease-overdue";
import { OwnerNotificationsService } from "./owner-notifications.service";
import { RentReminderService } from "./rent-reminder.service";
import { emailTemplates, realEstateLeases, realEstateRentPayments } from "../database/schema";

jest.mock("../app-settings/org-app-setting", () => ({
  readOrgAppSetting: async () => ({ name: "Agence", phone: "+243800000000", enabled: 1, overdueDays: 1, hour: 9 }),
}));

// Montant des SMS de retard = TOTAL DU (« Reste a payer » de la carte Loyers),
// identique pour locataire, contact, proprietaire et delegue.
// Cas PROD : bail 11, loyer 3000 USD, prorata debut 15/07/2026, 2 paiements de 3000,
// aujourd'hui 16/10/2026 => 1645.16 (juillet) + 3000 x 3 - 6000 = 4645.16.

const ORG = 1;
const NOW = new Date("2026-10-16T09:00:00Z");
const norm = (s: string) => s.replace(/[  ]/g, " ");

const lease11 = {
  id: 11,
  startDate: "2026-07-15",
  endDate: null,
  billingCycle: "monthly",
  rentAmount: "3000.00",
  rentProrationEnabled: 1,
  currencyId: 1,
  currencyDecimals: 2,
  nextInvoiceDate: "2026-09-01",
};
const simple = {
  id: 12,
  startDate: "2026-09-01",
  endDate: null,
  billingCycle: "monthly",
  rentAmount: "500.00",
  rentProrationEnabled: 0,
  currencyId: 1,
  currencyDecimals: 2,
  nextInvoiceDate: "2026-09-01",
};

/** db factice : select().from(table).where() -> lignes selon la table. */
function fakeDb(tables: { payments?: any[]; lease?: any }) {
  return {
    select: () => ({
      from: (table: any) => {
        const rows =
          table === realEstateRentPayments ? tables.payments ?? []
          : table === realEstateLeases ? (tables.lease ? [tables.lease] : [])
          : table === emailTemplates ? []
          : [];
        const done: any = Promise.resolve(rows);
        done.limit = () => Promise.resolve(rows);
        done.orderBy = () => Promise.resolve(rows);
        const chain: any = { leftJoin: () => chain, innerJoin: () => chain, where: () => done };
        return chain;
      },
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  } as any;
}

describe("computeLeaseTotalDue / loadLeaseTotalDue", () => {
  it("bail 11 (prorata, 2 paiements de 3000 sans periode) = 4645.16", () => {
    expect(computeLeaseTotalDue(lease11, 6000, 2, NOW)).toBe(4645.16);
  });

  it("bail simple non prorata : 2 mois echus impayes a 500 (sept + oct) = 1000", () => {
    expect(computeLeaseTotalDue(simple, 0, 2, NOW)).toBe(1000);
  });

  it("tout paye = 0 (jamais negatif)", () => {
    expect(computeLeaseTotalDue(simple, 5000, 2, NOW)).toBe(0);
  });

  it("loader : texte formate avec milliers, decimales et devise DB", async () => {
    const db = fakeDb({ payments: [{ amount: "3000.00" }, { amount: "3000.00" }] });
    const r = await loadLeaseTotalDue(db, ORG, lease11, "$", NOW);
    expect(r.value).toBe(4645.16);
    expect(norm(r.text)).toBe("4 645,16 $");
    expect(norm(formatMoneyFr(3000, "$"))).toBe("3 000 $");
  });
});

describe("SMS de retard du bail 11 : meme total du partout", () => {
  beforeAll(() => {
    jest.useFakeTimers({ now: NOW });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  // Bail 11 au 16/10 : toutes les echeances ont depasse la grace => retard = total du.
  const payments = [
    { leaseId: 11, paymentDate: "2026-07-20", amount: "3000.00" },
    { leaseId: 11, paymentDate: "2026-08-20", amount: "3000.00" },
  ];

  it("locataire + contact (RentReminderService) : 4 645,16 $", async () => {
    const row = {
      ...lease11,
      leaseId: 11,
      organizationId: ORG,
      tenantId: 7,
      reference: "LEASE-1791055321988",
      lastReminder: null,
      tenantFirstName: "Benedicte",
      tenantLastName: "Mbombo",
      emergencyPhone: "+243810000000",
      currencySymbol: "$",
      propertyId: 3,
      propertyName: "VILLA MONTFLEURY",
      propertyAddress: "av X",
    };
    const db: any = fakeDb({ payments });
    // Le select principal (baux) renvoie la ligne enrichie ; les paiements restent ceux ci-dessus.
    const base = db.select;
    db.select = (cols?: any) => {
      const q = base(cols);
      const from = q.from;
      q.from = (table: any) => {
        const chain = from(table);
        if (table === realEstateLeases) chain.where = () => Promise.resolve([row]);
        return chain;
      };
      return q;
    };
    const sentSms: any[] = [];
    const sms = { sendSms: async (m: any) => { sentSms.push(m); return { success: true }; } };
    const renderer = new OwnerNotificationsService(db, sms as any, {} as any, {} as any, {} as any);
    const ownerNotifications = {
      propertyContactVars: async () => ({ ownerContact: "", managerContact: "", contacts: "Marie" }),
      landlordForProperty: async () => ({ name: "Jean Mukendi", phone: "+243811111111" }),
      renderMessage: renderer.renderMessage.bind(renderer),
      fitOneSms: (t: string) => t,
      leaseRecipients: async () =>
        new Map([[11, [{ customerId: 7, name: "Benedicte Mbombo", firstName: "Benedicte", civilName: "Mme B", phone: "+243900000000", email: null, isPrincipal: true }]]]),
      notifyPaymentOverdue: async () => undefined,
    };
    const tenantPortal = {
      portalUrlForTenant: async () => "",
      appendPortalFooterToSms: async (t: string) => t,
      appendPortalFooterToEmail: async (t: string) => t,
    };
    const service = new RentReminderService(db, sms as any, { send: async () => ({}) } as any, tenantPortal as any, ownerNotifications as any);
    await service.runLeaseReminder(11, ORG, { tenant: true, emergency: true, owner: false, delegates: false });
    const msgs = sentSms.map((m) => norm(m.message));
    expect(msgs).toHaveLength(2);
    for (const m of msgs) {
      expect(m).toContain("4 645,16 $");
      expect(m).not.toContain("1645.16");
    }
  });

  it("proprietaire + delegue (notifyPaymentOverdue) : 4 645,16 $", async () => {
    const leaseRow = {
      ...lease11,
      reference: "LEASE-1791055321988",
      tenantId: 7,
      currencySymbol: "$",
      propertyName: "VILLA MONTFLEURY",
      propertyAddress: "av X",
      propertyCity: "Kin",
      unitName: "VILLA-2",
      tenantFirstName: "Benedicte",
      tenantLastName: "Mbombo",
      tenantSex: "F",
      tenantPhone: "+243900000000",
    };
    const db = fakeDb({ payments, lease: leaseRow });
    const sentSms: any[] = [];
    const sms = { sendSms: async (m: any) => { sentSms.push(m); return { success: true }; } };
    const delegatePortal = { generateRentCheckLink: async () => ({ url: "https://d/1" }) };
    const ownerPortal = { generateOwnerPortalLink: async () => ({ url: "https://o/1" }) };
    const svc: any = new OwnerNotificationsService(db, sms as any, delegatePortal as any, ownerPortal as any, {} as any);
    svc.resolveOwnerForProperty = async () => ({ id: 1, name: "Prop", phone: "+243811111111" });
    svc.resolveDelegatesForProperty = async () => [{ id: 2, name: "Del", phone: "+243822222222" }];
    svc.ownerTenantLabel = async (_l: number, _o: number, fb: string) => fb;
    await svc.notifyPaymentOverdue(11, 3, 43, ORG);
    const byType = Object.fromEntries(sentSms.map((m) => [m.smsType, norm(m.message)]));
    expect(byType.payment_overdue_owner).toContain("4 645,16 $");
    expect(byType.payment_overdue_delegate).toContain("4 645,16 $");
    expect(byType.payment_overdue_owner).not.toContain("3 000 $");
  });
});

describe("computeLeaseTotalDue : plafond a la sortie d'un bail 'ended'", () => {
  const ended = { startDate: "2026-01-01", endDate: null, billingCycle: "monthly", rentAmount: "100", rentProrationEnabled: 0, status: "ended", terminationDate: "2026-03-15" };
  it("ne grossit plus apres la sortie (janvier a mars = 3 loyers)", () => {
    expect(computeLeaseTotalDue(ended as any, 0, 2, new Date(2026, 3, 10))).toBe(300);
    expect(computeLeaseTotalDue(ended as any, 0, 2, new Date(2026, 9, 31))).toBe(300);
    expect(computeLeaseTotalDue(ended as any, 100, 2, new Date(2027, 5, 1))).toBe(200);
  });
  it("repli sur endDate sans terminationDate", () => {
    expect(computeLeaseTotalDue({ ...ended, terminationDate: null, endDate: "2026-02-28" } as any, 0, 2, new Date(2026, 9, 31))).toBe(200);
  });
  it("bail actif inchange (pas de plafond)", () => {
    expect(computeLeaseTotalDue({ ...ended, status: "active" } as any, 0, 2, new Date(2026, 9, 31))).toBe(1000);
  });
  it("prorata : plafonne aussi", () => {
    const l = { ...ended, rentProrationEnabled: 1 };
    const a = computeLeaseTotalDue(l as any, 0, 2, new Date("2026-06-01T00:00:00Z"));
    const b = computeLeaseTotalDue(l as any, 0, 2, new Date("2026-12-01T00:00:00Z"));
    expect(b).toBe(a);
  });

  describe("fin normale (bug #89)", () => {
    const base = { startDate: "2025-10-01", endDate: "2026-10-01", billingCycle: "monthly", rentAmount: "1500", rentProrationEnabled: 0, status: "ended", terminationDate: null };
    const now = new Date(2026, 10, 7);
    it("1. 2025-10-01 -> 2026-10-01 : 12 mois, arriere 4500", () => {
      expect(computeLeaseTotalDue(base as any, 13500, 2, now)).toBe(4500);
    });
    it("2. 2025-10-15 -> 2026-10-14 : 12 mois", () => {
      expect(computeLeaseTotalDue({ ...base, startDate: "2025-10-15", endDate: "2026-10-14" } as any, 0, 2, now)).toBe(18000);
    });
    it("3. 2025-10-01 -> 2026-09-30 : 12 mois (inchange)", () => {
      expect(computeLeaseTotalDue({ ...base, endDate: "2026-09-30" } as any, 0, 2, now)).toBe(18000);
    });
    it("4. resiliation explicite avec terminationDate : mois de sortie conserve (13 mois)", () => {
      expect(computeLeaseTotalDue({ ...base, terminationDate: "2026-10-01" } as any, 0, 2, now)).toBe(19500);
    });
    it("5. computeTerminationCharge sur bail actif, jour 2026-10-01 : 13 mois inchange", () => {
      expect(computeTerminationCharge({ ...base, status: "active" } as any, "2026-10-01", 2)).toBe(19500);
    });
    it("6. computeEndedLeaseBalance : 9 paiements de 1500 + 4 pending = 4500.00", () => {
      const payments = [
        ...Array.from({ length: 9 }, (_, i) => ({ id: i + 1, status: "paid", rowKind: null, paymentDate: "2025-10-01", amount: "1500", periodStart: null, periodEnd: null })),
        ...Array.from({ length: 4 }, (_, i) => ({ id: 20 + i, status: "pending", rowKind: null, paymentDate: "2026-07-01", amount: "1500", periodStart: null, periodEnd: null })),
      ];
      const r = computeEndedLeaseBalance({ lease: { id: 1, ...base } as any, decimals: 2, payments, now });
      expect(r.balance).toBe("4500.00");
    });
    it("7. duree quelconque : 5 mois et 24 mois, fin au jour anniversaire", () => {
      const later = new Date(2028, 0, 1);
      expect(computeLeaseTotalDue({ ...base, endDate: "2026-03-01" } as any, 0, 2, later)).toBe(7500);
      expect(computeLeaseTotalDue({ ...base, startDate: "2025-06-01", endDate: "2027-06-01" } as any, 0, 2, later)).toBe(36000);
    });
  });
});
