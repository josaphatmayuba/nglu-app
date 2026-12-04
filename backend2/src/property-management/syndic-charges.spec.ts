import { BadRequestException } from "@nestjs/common";
import { FundsService } from "../real-estate-funds/funds.service";
import { PropertyManagementService } from "./property-management.service";
import { SyndicChargesService } from "./syndic-charges.service";

// P3 : charges communes payees par un fonds syndic (debit du fonds a la place de la caisse).

const ORG = 1;
const COUNTERPART = 77;

function makePm(fundsOver: Partial<Record<string, jest.Mock>> = {}) {
  const inserts: { vals: any }[] = [];
  const db: any = {
    transaction: async (fn: any) => fn(db),
    insert: () => ({
      values: (vals: any) => {
        inserts.push({ vals });
        return Promise.resolve([{ insertId: 100 }]);
      },
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve([{ affectedRows: 1 }]) }) }),
    select: () => ({
      from: () => {
        const b: any = {
          leftJoin: () => b,
          where: () => b,
          orderBy: () => b,
          limit: () => Promise.resolve([]),
          for: () => b,
          then: (ok: any, ko: any) => Promise.resolve([]).then(ok, ko),
        };
        return b;
      },
    }),
  };
  const ledger = { post: jest.fn().mockResolvedValue({ id: 999 }), reverse: jest.fn().mockResolvedValue({}) };
  const funds: any = {
    assertFundUsable: jest.fn().mockResolvedValue({ id: 5 }),
    counterpartAccountId: jest.fn().mockResolvedValue(COUNTERPART),
    recordMovement: jest.fn().mockResolvedValue({ movement: { id: 1 }, idempotent: false }),
    voidBySource: jest.fn().mockResolvedValue({ id: 1 }),
    ...fundsOver,
  };
  const service = new PropertyManagementService(
    db,
    { publishDataUpdated: jest.fn() } as any,
    {} as any,
    {} as any,
    ledger as any,
    { submit: jest.fn().mockResolvedValue({}) } as any,
    { create: jest.fn().mockResolvedValue({ id: 77 }) } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { notifyExpenseRecorded: jest.fn().mockResolvedValue(undefined) } as any,
    {} as any,
    undefined,
    undefined,
    funds,
  );
  const svc = service as any;
  svc.ensureActiveProperty = jest.fn().mockResolvedValue({ id: 1 });
  svc.getOrCreatePropertyProject = jest.fn().mockResolvedValue(null);
  svc.getOrCreateExpenseSubAccount = jest.fn().mockResolvedValue(30);
  svc.resolveTreasuryAccount = jest.fn().mockResolvedValue(1);
  svc.getPropertyExpense = jest.fn().mockResolvedValue({ id: 100 });
  svc.ensureOrgOwned = jest.fn().mockResolvedValue(undefined);
  return { service, svc, db, inserts, ledger, funds };
}

const expenseInput = (over: any = {}) => ({
  propertyId: 1,
  category: "common_electricity",
  description: "Electricite parties communes",
  amount: 120.5,
  currencyId: 3,
  expenseDate: "2026-11-05",
  paymentMethod: "cash",
  fundId: 5,
  ...over,
});

describe("charge payee par un fonds syndic", () => {
  it("debite le fonds (meme transaction), AUCUNE charge au resultat de l org ni sortie de caisse", async () => {
    const { service, svc, ledger, funds } = makePm();
    await service.createPropertyExpense(expenseInput() as any, ORG, 9);
    expect(funds.recordMovement).toHaveBeenCalledTimes(1);
    expect(funds.recordMovement.mock.calls[0][1]).toMatchObject({
      fundId: 5,
      orgId: ORG,
      direction: "debit",
      amount: 120.5,
      currencyId: 3,
      sourceType: "property_expense",
      sourceId: 100,
      propertyId: 1,
      paymentMethod: "cash",
    });
    // Nature de la depense conservee sur le mouvement (tracabilite).
    expect(funds.recordMovement.mock.calls[0][1].note).toBe("[common_electricity] Electricite parties communes");
    // Seul le mouvement du fonds est comptabilise (debit Fonds syndic / credit caisse du fonds) : pas d ecriture charge.
    expect(ledger.post).not.toHaveBeenCalled();
    expect(svc.getOrCreateExpenseSubAccount).not.toHaveBeenCalled();
    expect(svc.resolveTreasuryAccount).not.toHaveBeenCalled();
  });

  it("sans fonds : comportement inchange (credit tresorerie, aucun mouvement)", async () => {
    const { service, ledger, funds } = makePm();
    await service.createPropertyExpense(expenseInput({ fundId: undefined }) as any, ORG, 9);
    expect(funds.recordMovement).not.toHaveBeenCalled();
    expect(ledger.post.mock.calls[0][0].lines.find((l: any) => l.side === "CREDIT").accountId).toBe(1);
  });

  it("solde insuffisant : 400, aucune ecriture comptable", async () => {
    const { service, ledger } = makePm({
      recordMovement: jest.fn().mockRejectedValue(new BadRequestException("Solde insuffisant dans le fonds")),
    });
    await expect(service.createPropertyExpense(expenseInput() as any, ORG, 9)).rejects.toThrow(BadRequestException);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("suppression de la charge : le mouvement du fonds est annule", async () => {
    const { service, funds } = makePm();
    await service.deletePropertyExpense(100, ORG, 9);
    expect(funds.voidBySource).toHaveBeenCalledWith("property_expense", 100, expect.any(String), ORG, 9);
  });

  it("modifier le montant d une charge de fonds est refuse", async () => {
    const { service, db } = makePm();
    db.select = () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([{ fundId: 5 }]) }) }) });
    await expect(service.updatePropertyExpense(100, { amount: 10 } as any, ORG)).rejects.toThrow(BadRequestException);
  });
});

describe("versement de maintenance paid_by=syndic", () => {
  const cost = (over: any = {}) => ({
    id: 12,
    ticketId: 5,
    type: "service",
    description: "Plomberie",
    vendorName: null,
    currencyId: 3,
    projectId: null,
    paidBy: "syndic",
    fundId: 5,
    ...over,
  });
  const pay = { amountCents: 25050, paymentMethod: "cash", paidDate: "2026-11-06", notes: null, receiptUrl: null };

  function setup(fundsOver: any = {}) {
    const ctx = makePm(fundsOver);
    ctx.db.select = () => ({
      from: () => {
        const b: any = {
          where: () => b,
          limit: () => Promise.resolve([{ id: 12, propertyId: 9, amount: "0", plannedAmount: "999" }]),
          for: () => b,
          then: (ok: any, ko: any) => Promise.resolve([{ id: 12 }]).then(ok, ko),
        };
        return b;
      },
    });
    ctx.svc.recalcMaintenanceCostPaid = jest.fn().mockResolvedValue(undefined);
    ctx.svc.workflow = { submit: jest.fn().mockResolvedValue({}) };
    return ctx;
  }

  it("debite le fonds, saute le journal de caisse legacy, AUCUNE charge Maintenance au resultat de l org", async () => {
    const { svc, inserts, ledger, funds } = setup();
    await svc.recordMaintenanceCostPayment(cost(), pay, ORG, 9);
    expect(funds.recordMovement).toHaveBeenCalledTimes(1);
    expect(funds.recordMovement.mock.calls[0][1]).toMatchObject({
      fundId: 5,
      direction: "debit",
      amount: "250.50",
      currencyId: 3,
      sourceType: "maintenance_payment",
      sourceId: 100,
      propertyId: 9,
    });
    // 1 seul INSERT : le versement. Pas de ligne transactions (caisse legacy).
    expect(inserts).toHaveLength(1);
    expect(funds.recordMovement.mock.calls[0][1].note).toBe("[maintenance/service] Plomberie");
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("owner_kept : comportement actuel (caisse legacy + tresorerie, aucun mouvement)", async () => {
    const { svc, inserts, ledger, funds } = setup();
    await svc.recordMaintenanceCostPayment(cost({ paidBy: "owner_kept", fundId: null }), pay, ORG, 9);
    expect(funds.recordMovement).not.toHaveBeenCalled();
    expect(inserts).toHaveLength(2);
    expect(ledger.post.mock.calls[0][0].lines.find((l: any) => l.side === "CREDIT").accountId).toBe(1);
  });

  it("owner_kept + compte source choisi (compte maintenance) : debite ce fonds seul, pas de charge ni de caisse", async () => {
    const { svc, inserts, ledger, funds } = setup();
    await svc.recordMaintenanceCostPayment(cost({ paidBy: "owner_kept", fundId: null }), { ...pay, sourceFundId: 31 }, ORG, 9);
    expect(funds.recordMovement).toHaveBeenCalledTimes(1);
    expect(funds.recordMovement.mock.calls[0][1]).toMatchObject({ fundId: 31, direction: "debit", amount: "250.50", sourceType: "maintenance_payment" });
    expect(inserts).toHaveLength(1);
    expect(inserts[0].vals).toMatchObject({ sourceFundId: 31 });
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("marqueur source_kind enregistre : treasury explicite distinguable du NULL historique", async () => {
    const { svc, inserts } = setup();
    await svc.recordMaintenanceCostPayment(cost({ paidBy: "owner_kept", fundId: null }), { ...pay, sourceKind: "treasury" }, ORG, 9);
    expect(inserts[0].vals.sourceKind).toBe("treasury");
    expect(inserts[0].vals.sourceFundId).toBeNull();
  });

  it("source = tresorerie (fundId neutralise) : aucun mouvement de fonds, sourceFundId NULL", async () => {
    const { svc, inserts, funds } = setup();
    await svc.recordMaintenanceCostPayment(cost({ paidBy: "owner_kept", fundId: null }), pay, ORG, 9);
    expect(funds.recordMovement).not.toHaveBeenCalled();
    expect(inserts[0].vals.sourceFundId).toBeNull();
  });

  it("solde insuffisant : 400 et aucune ecriture", async () => {
    const { svc, ledger } = setup({
      recordMovement: jest.fn().mockRejectedValue(new BadRequestException("Solde insuffisant dans le fonds")),
    });
    await expect(svc.recordMaintenanceCostPayment(cost(), pay, ORG, 9)).rejects.toThrow(BadRequestException);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it("annulation du versement : le mouvement du fonds est annule", async () => {
    const { svc, funds } = setup();
    await svc.cancelPaymentEntries({ id: 100, costId: 12, ledgerRelatedId: "mp:100", idempotencyKey: "k" }, ORG, "Suppression");
    expect(funds.voidBySource).toHaveBeenCalledWith("maintenance_payment", 100, "Suppression", ORG);
  });
});

describe("generation mensuelle des charges", () => {
  function makeGen(templates: any[]) {
    const generated = new Set<string>();
    const createPropertyExpense = jest.fn(async (_dto: any, _org: number, _u: any, g: any) => {
      generated.add(`${g.templateId}|${g.chargePeriod}`);
      return { id: 500 + generated.size };
    });
    // 1er where() = modeles (await direct) ; where().limit() = controle d existence.
    let calls = 0;
    const db: any = {
      select: () => ({
        from: () => {
          const b: any = {
            leftJoin: () => b,
            orderBy: () => b,
            where: () => {
              calls += 1;
              const w: any = {
                limit: () => {
                  const tpl = lastTpl;
                  return Promise.resolve(tpl && generated.has(`${tpl.id}|${currentPeriod}`) ? [{ id: 1 }] : []);
                },
                then: (ok: any, ko: any) => Promise.resolve(templates).then(ok, ko),
              };
              return w;
            },
          };
          return b;
        },
      }),
    };
    let lastTpl: any = null;
    let currentPeriod = "";
    const funds: any = { assertFundUsable: jest.fn().mockResolvedValue({ id: 5 }) };
    const svc = new SyndicChargesService(db, funds, { createPropertyExpense } as any);
    // suit le modele en cours pour le controle d existence
    const origGenerate = svc.generate.bind(svc);
    svc.generate = async (fundId: number, period: string, orgId: number, userId?: number) => {
      currentPeriod = period;
      return origGenerate(fundId, period, orgId, userId);
    };
    return { svc, createPropertyExpense, generated, setTpl: (t: any) => (lastTpl = t), calls: () => calls };
  }

  const tpl = (over: any = {}) => ({
    id: 10,
    propertyId: 1,
    category: "common_water",
    description: "Eau commune",
    amount: "80.40",
    currencyId: 3,
    expenseDate: "2026-09-31".replace("31", "30"),
    paymentMethod: "cash",
    fundId: 5,
    ...over,
  });

  it("cree la charge du mois avec la cle (modele, periode) ; 2e appel = 0 doublon", async () => {
    const t = tpl();
    const { svc, createPropertyExpense, setTpl } = makeGen([t]);
    setTpl(t);
    const first = await svc.generate(5, "2026-11", ORG, 9);
    expect(first.created).toHaveLength(1);
    expect(createPropertyExpense).toHaveBeenCalledTimes(1);
    expect(createPropertyExpense.mock.calls[0][0]).toMatchObject({ fundId: 5, amount: "80.40", expenseDate: "2026-11-30", propertyId: 1 });
    expect(createPropertyExpense.mock.calls[0][3]).toEqual({ templateId: 10, chargePeriod: "2026-11" });
    const second = await svc.generate(5, "2026-11", ORG, 9);
    expect(second.created).toHaveLength(0);
    expect(second.skipped).toEqual([10]);
    expect(createPropertyExpense).toHaveBeenCalledTimes(1);
  });

  it("ne genere pas le mois du modele lui-meme ni avant", async () => {
    const t = tpl({ expenseDate: "2026-11-05" });
    const { svc, createPropertyExpense, setTpl } = makeGen([t]);
    setTpl(t);
    expect((await svc.generate(5, "2026-11", ORG)).created).toHaveLength(0);
    expect((await svc.generate(5, "2026-10", ORG)).created).toHaveLength(0);
    expect(createPropertyExpense).not.toHaveBeenCalled();
  });

  it("solde insuffisant sur une charge : elle est rapportee en echec sans bloquer les autres", async () => {
    const t1 = tpl({ id: 10 });
    const t2 = tpl({ id: 11 });
    const { svc, createPropertyExpense, setTpl } = makeGen([t1, t2]);
    setTpl(t2);
    createPropertyExpense.mockRejectedValueOnce(new BadRequestException("Solde insuffisant"));
    const res = await svc.generate(5, "2026-11", ORG);
    expect(res.failed).toEqual([{ templateId: 10, error: "Solde insuffisant" }]);
    expect(res.created).toHaveLength(1);
  });

  it("periode invalide : 400", async () => {
    const { svc } = makeGen([]);
    await expect(svc.generate(5, "2026-13", ORG)).rejects.toThrow(BadRequestException);
    await expect(svc.generate(5, "", ORG)).rejects.toThrow(BadRequestException);
  });

  it("declencheur mensuel : parcourt les fonds de chaque organisation avec son orgId", async () => {
    const db: any = {
      select: () => ({
        from: () => ({
          where: () =>
            Promise.resolve([
              { id: 5, organizationId: 1 },
              { id: 8, organizationId: 2 },
            ]),
        }),
      }),
    };
    const svc = new SyndicChargesService(db, {} as any, {} as any);
    const gen = jest
      .spyOn(svc, "generate")
      .mockResolvedValueOnce({ fundId: 5, period: "2026-11", created: [1], skipped: [], failed: [] })
      .mockRejectedValueOnce(new Error("boom"));
    const res = await svc.runMonthly("2026-11");
    expect(gen).toHaveBeenNthCalledWith(1, 5, "2026-11", 1);
    expect(gen).toHaveBeenNthCalledWith(2, 8, "2026-11", 2);
    expect(res).toEqual({ funds: 2, created: 1, failed: 1 });
  });

  it("chargeDate : jour du modele plafonne au dernier jour du mois", () => {
    expect(SyndicChargesService.chargeDate("2026-02", "2026-01-31")).toBe("2026-02-28");
    expect(SyndicChargesService.chargeDate("2026-11", "2026-09-05")).toBe("2026-11-05");
  });
});

describe("FundsService.voidBySource", () => {
  it("annule le mouvement actif et contre-passe son ecriture ; sans mouvement = no-op", async () => {
    const fund = { id: 5, organizationId: ORG, allowNegative: 0, isActive: 1 };
    const mv = { id: 40, fundId: 5, direction: "debit", amount: "10.00", currencyId: 3, journalEntryId: 321, status: "true" };
    const updates: any[] = [];
    const tx: any = {
      select: jest
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => ({ for: () => Promise.resolve([fund]) }) }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: () => Promise.resolve([mv]) }) }) }),
      update: () => ({ set: (v: any) => ({ where: () => { updates.push(v); return Promise.resolve(); } }) }),
    };
    let found: any[] = [mv];
    const db: any = {
      select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(found) }) }) }),
      transaction: async (fn: any) => fn(tx),
    };
    const ledger = { reverse: jest.fn().mockResolvedValue({ reversalEntryId: 322 }) };
    const svc = new FundsService(db, ledger as any);
    const res = await svc.voidBySource("property_expense", 100, "Suppression", ORG, 9);
    expect(updates[0]).toMatchObject({ status: "false", voidReason: "Suppression" });
    expect(ledger.reverse).toHaveBeenCalledWith(321, expect.any(String), ORG, 9);
    expect(res).toMatchObject({ status: "false", reversalEntryId: 322 });

    found = [];
    expect(await svc.voidBySource("property_expense", 101, "x", ORG)).toBeNull();
  });
});
