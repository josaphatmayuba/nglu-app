import { BadRequestException } from "@nestjs/common";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { ContractTemplatesService } from "./contract-templates.service";
import { ContractsService } from "./contracts.service";

jest.mock("./lease-overdue", () => ({
  loadLeaseTotalDue: jest.fn().mockResolvedValue({ value: 0, text: "0 $" }),
  resolveCurrencySymbol: jest.fn().mockResolvedValue("$"),
}));

// Modeles de contrat reserves a un bien : choix, portee de setActive, refus.

const dialect = new MySqlDialect();
const render = (cond: any) => {
  const q = dialect.sqlToQuery(cond);
  return { text: q.sql, params: q.params };
};

type Fake = { db: any; selects: any[]; updates: { set: any; where: any }[]; inserts: any[]; queue: any[][]; tx: number };

function makeFakeDb(queue: any[][]): Fake {
  const f: Fake = { db: null, selects: [], updates: [], inserts: [], queue, tx: 0 };
  const chain = (resolve: () => unknown, onWhere?: (c: any) => void): any => {
    const p: any = new Proxy(function () {}, {
      get: (_t, prop) => {
        if (prop === "then") return (ok: any, ko: any) => Promise.resolve().then(resolve).then(ok, ko);
        if (prop === "where") return (c: any) => { onWhere?.(c); return p; };
        return () => p;
      },
    });
    return p;
  };
  const api: any = {
    select: () => chain(() => f.queue.shift() ?? [], (c) => f.selects.push(render(c))),
    insert: () => ({ values: (v: any) => { f.inserts.push(v); return Promise.resolve([{ insertId: 50 }]); } }),
    update: () => ({
      set: (v: any) => {
        const u: any = { set: v, where: null };
        f.updates.push(u);
        return chain(() => [{ affectedRows: 1 }], (c) => (u.where = render(c)));
      },
    }),
  };
  api.transaction = async (cb: any) => { f.tx++; return cb(api); };
  f.db = api;
  return f;
}

const tpl = (o: any = {}) => ({
  id: 1, organizationId: 1, name: "M", type: "residential", body: "b", description: null,
  isActive: false, isDeleted: 0, propertyId: null, version: 1, updatedBy: null, ...o,
});

describe("ContractTemplatesService - modeles reserves a un bien", () => {
  it("getActiveByType : prend le modele reserve au bien s'il existe", async () => {
    const f = makeFakeDb([[tpl({ id: 8, propertyId: 3, isActive: true })]]);
    const svc = new ContractTemplatesService(f.db);
    const r = await svc.getActiveByType("residential", 1, 3);
    expect(r?.id).toBe(8);
    expect(f.selects).toHaveLength(1);
    expect(f.selects[0].text).toContain("`property_id` = ?");
    expect(f.selects[0].text).toContain("`is_deleted` = ?");
    expect(f.selects[0].params).toContain(3);
  });

  it("getActiveByType : repli sur le general (property_id IS NULL) sans reserve", async () => {
    const f = makeFakeDb([[], [tpl({ id: 2, isActive: true })]]);
    const svc = new ContractTemplatesService(f.db);
    const r = await svc.getActiveByType("residential", 1, 3);
    expect(r?.id).toBe(2);
    expect(f.selects).toHaveLength(2);
    expect(f.selects[1].text).toContain("`property_id` is null");
  });

  it("getActiveByType : jamais le modele d'un autre bien (sans bien = general uniquement)", async () => {
    const f = makeFakeDb([[]]);
    const svc = new ContractTemplatesService(f.db);
    const r = await svc.getActiveByType("residential", 1, null);
    expect(r).toBeNull();
    expect(f.selects).toHaveLength(1);
    expect(f.selects[0].text).toContain("`property_id` is null");
    expect(f.selects[0].text).not.toContain("`property_id` = ?");
  });

  it("setActive d'un modele reserve : ne desactive que la meme portee (meme bien)", async () => {
    const f = makeFakeDb([[tpl({ id: 8, propertyId: 3 })], [tpl({ id: 8, propertyId: 3, isActive: true })]]);
    const svc = new ContractTemplatesService(f.db);
    await svc.setActive(8, 1, 5);
    const off = f.updates[0];
    expect(off.set.isActive).toBe(false);
    expect(off.where.text).toContain("`property_id` = ?");
    expect(off.where.text).not.toContain("`property_id` is null");
    expect(off.where.params).toContain(3);
  });

  it("setActive d'un modele general : ne touche pas les modeles reserves", async () => {
    const f = makeFakeDb([[tpl({ id: 2 })], [tpl({ id: 2, isActive: true })]]);
    const svc = new ContractTemplatesService(f.db);
    await svc.setActive(2, 1, 5);
    const off = f.updates[0];
    expect(off.where.text).toContain("`property_id` is null");
    expect(off.where.text).not.toContain("`property_id` = ?");
  });

  it("create : bien d'une autre organisation (ou inconnu) refuse, rien insere", async () => {
    const f = makeFakeDb([[]]); // controle du bien : aucune ligne pour cette org
    const svc = new ContractTemplatesService(f.db);
    await expect(
      svc.create({ name: "X", type: "residential", body: "b", propertyId: 99 } as any, 1, 5),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(f.inserts).toHaveLength(0);
    expect(f.selects[0].params).toEqual(expect.arrayContaining([99, 1]));
  });

  it("create : enregistre le propertyId quand le bien est valide", async () => {
    const f = makeFakeDb([[{ id: 3 }], [tpl({ id: 50, propertyId: 3 })]]);
    const svc = new ContractTemplatesService(f.db);
    await svc.create({ name: "X", type: "residential", body: "b", propertyId: 3 } as any, 1, 5);
    expect(f.inserts[0].propertyId).toBe(3);
  });

  it("update : un modele actif qui change de bien reapplique setActive", async () => {
    const after = tpl({ id: 8, propertyId: 3, isActive: true });
    // ordre des select : getById, controle du bien, setActive (getById + getById final), update (getById final)
    const f = makeFakeDb([[tpl({ id: 8, isActive: true })], [{ id: 3 }], [after], [after], [after]]);
    const svc = new ContractTemplatesService(f.db);
    await svc.update(8, { propertyId: 3 } as any, 1, 5);
    // 1 update de champs + 1 desactivation des pairs + 1 activation
    expect(f.updates.length).toBeGreaterThanOrEqual(3);
    expect(f.updates[1].set.isActive).toBe(false);
    expect(f.updates[1].where.text).toContain("`property_id` = ?");
  });

  it("remove : un modele reserve actif est supprimable (soft delete + inactif)", async () => {
    const f = makeFakeDb([[tpl({ id: 8, propertyId: 3, isActive: true })]]);
    const svc = new ContractTemplatesService(f.db);
    await svc.remove(8, 1);
    expect(f.updates[0].set).toMatchObject({ isDeleted: 1, isActive: false });
  });

  it("remove : un modele general actif reste refuse", async () => {
    const f = makeFakeDb([[tpl({ id: 2, isActive: true })]]);
    const svc = new ContractTemplatesService(f.db);
    await expect(svc.remove(2, 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(f.updates).toHaveLength(0);
  });

  it("duplicate : copie le propertyId", async () => {
    const f = makeFakeDb([[tpl({ id: 8, propertyId: 3 })], [tpl({ id: 50, propertyId: 3 })]]);
    const svc = new ContractTemplatesService(f.db);
    await svc.duplicate(8, 1, 5);
    expect(f.inserts[0].propertyId).toBe(3);
  });
});

describe("ContractsService - refus d'un modele reserve a un autre bien", () => {
  const mkTemplates = (template: any) => {
    const f = makeFakeDb([template ? [template] : []]);
    return new ContractTemplatesService(f.db);
  };

  it("assertTemplateAllowedForProperty : refuse un autre bien, accepte le meme bien et le general", async () => {
    await expect(mkTemplates(tpl({ propertyId: 3 })).assertTemplateAllowedForProperty(1, 4, 1)).rejects.toThrow(/réservé à un autre bien/);
    await expect(mkTemplates(tpl({ propertyId: 3 })).assertTemplateAllowedForProperty(1, null, 1)).rejects.toBeInstanceOf(BadRequestException);
    await expect(mkTemplates(tpl({ propertyId: 3 })).assertTemplateAllowedForProperty(1, 3, 1)).resolves.toBeUndefined();
    await expect(mkTemplates(tpl({ propertyId: null })).assertTemplateAllowedForProperty(1, 4, 1)).resolves.toBeUndefined();
  });

  it("createContract : templateId d'un autre bien refuse avant tout insert", async () => {
    const f = makeFakeDb([]);
    const svc = Object.create(ContractsService.prototype) as any;
    svc.db = f.db;
    svc.templates = { assertTemplateAllowedForProperty: jest.fn().mockRejectedValue(new BadRequestException("autre bien")) };
    svc.getLeaseDetails = jest.fn().mockResolvedValue({ id: 9, propertyId: 4 });
    svc.getCompanyInfo = jest.fn().mockResolvedValue({});
    await expect(svc.createContract({ leaseId: 9, templateId: 1 }, 1, 5)).rejects.toBeInstanceOf(BadRequestException);
    expect(svc.templates.assertTemplateAllowedForProperty).toHaveBeenCalledWith(1, 4, 1);
    expect(f.inserts).toHaveLength(0);
  });

  it("changeContractTemplate : refuse un modele d'un autre bien, contrat inchange", async () => {
    const f = makeFakeDb([[{ id: 2, leaseId: 9, status: "draft" }]]);
    const svc = Object.create(ContractsService.prototype) as any;
    svc.db = f.db;
    svc.templates = {
      getById: jest.fn().mockResolvedValue(tpl({ propertyId: 3 })),
      assertTemplateAllowedForProperty: jest.fn().mockRejectedValue(new BadRequestException("autre bien")),
    };
    svc.getLeaseDetails = jest.fn().mockResolvedValue({ id: 9, propertyId: 4 });
    await expect(svc.changeContractTemplate(2, 1, 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(f.updates).toHaveLength(0);
  });

  it("renewLease : refus du modele AVANT la transaction (aucun bail cree)", async () => {
    const f = makeFakeDb([[{ id: 9, organizationId: 1, propertyId: 4, tenantId: 3, currencyId: 16 }]]);
    const svc = Object.create(ContractsService.prototype) as any;
    svc.db = f.db;
    svc.templates = { assertTemplateAllowedForProperty: jest.fn().mockRejectedValue(new BadRequestException("autre bien")) };
    svc.createContract = jest.fn();
    await expect(svc.renewLease(9, { templateId: 1 }, 1, 5)).rejects.toBeInstanceOf(BadRequestException);
    expect(svc.templates.assertTemplateAllowedForProperty).toHaveBeenCalledWith(1, 4, 1);
    expect(f.tx).toBe(0);
    expect(f.inserts).toHaveLength(0);
    expect(svc.createContract).not.toHaveBeenCalled();
  });
});
