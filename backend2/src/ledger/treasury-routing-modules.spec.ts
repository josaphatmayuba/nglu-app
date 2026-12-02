import { BadRequestException } from "@nestjs/common";
import { KodatillAccountingService } from "../kodatill/accounting.service";
import { FarmosService } from "../farmos/farmos.service";
import { LedgerService } from "./ledger.service";

describe("postByRules accountOverrides (sous-caisses)", () => {
  function setup(owned: any[]) {
    const rules = [
      { role: "cash", side: "DEBIT", accountId: 1 },
      { role: "partner_account", side: "CREDIT", accountId: 9 },
    ];
    const queue = [rules, owned];
    const db: any = {
      select: () => {
        const res = queue.shift();
        const chain: any = { then: (ok: any, ko: any) => Promise.resolve(res).then(ok, ko) };
        chain.from = () => chain;
        chain.where = () => chain;
        return chain;
      },
    };
    const svc = new LedgerService(db);
    const post = jest.spyOn(svc, "post").mockResolvedValue({ id: 1, idempotent: false } as any);
    return { svc, post };
  }
  const input = { type: "t", particulars: "x", amountsByRole: { cash: 10, partner_account: 10 } };

  it("sans override : comptes des regles (inchange)", async () => {
    const { svc, post } = setup([]);
    await svc.postByRules(input, 1);
    expect(post.mock.calls[0][0].lines.map((l) => l.accountId)).toEqual([1, 9]);
  });

  it("avec override : le compte du role est remplace, le sens reste celui de la regle", async () => {
    const { svc, post } = setup([{ id: 7 }, { id: 8 }]);
    await svc.postByRules({ ...input, accountOverrides: { cash: 7, partner_account: 8 } }, 1);
    expect(post.mock.calls[0][0].lines).toEqual([
      expect.objectContaining({ accountId: 7, side: "DEBIT" }),
      expect.objectContaining({ accountId: 8, side: "CREDIT" }),
    ]);
  });

  it("override filtre sur status actif (compte desactive = absent du resultat -> 400)", async () => {
    const { svc } = setup([]); // la requete filtre status='true' : un compte inactif ne revient pas
    await expect(svc.postByRules({ ...input, accountOverrides: { cash: 7 } }, 1)).rejects.toBeInstanceOf(BadRequestException);
    const src = require("fs").readFileSync(require("path").join(__dirname, "ledger.service.ts"), "utf8");
    expect(src).toContain('eq(subAccounts.status, "true"), inArray(subAccounts.id, overrideIds)');
  });

  it("override vers un compte d'une autre org -> 400", async () => {
    const { svc } = setup([]);
    await expect(svc.postByRules({ ...input, accountOverrides: { cash: 7 } }, 1)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("KodaTill / FarmOS : route sinon comportement actuel", () => {
  it("kodatill : sans route = sous-compte Cash existant ; avec route = sous-caisse", async () => {
    const k: any = Object.create(KodatillAccountingService.prototype);
    k.findSubAccountId = jest.fn().mockResolvedValue(1);
    k.treasuryResolver = { findRoute: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(30) };
    expect(await k.resolveCashAccountId(1)).toBe(1);
    expect(await k.resolveCashAccountId(1)).toBe(30);
  });

  it("farmos : la ligne tresorerie n'est remplacee que si route ET compte = Cash", async () => {
    const f: any = Object.create(FarmosService.prototype);
    const nameOf = (name: string) => ({ select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([{ name }]) }) }) }) });
    f.treasuryResolver = { findRoute: jest.fn().mockResolvedValue(null) };
    f.db = nameOf("Cash");
    expect(await f.farmosTreasuryLine(1, 1)).toBe(1); // pas de route
    f.treasuryResolver = { findRoute: jest.fn().mockResolvedValue(40) };
    expect(await f.farmosTreasuryLine(1, 1)).toBe(40); // route + Cash
    f.db = nameOf("Bank");
    expect(await f.farmosTreasuryLine(1, 2)).toBe(2); // route mais compte Bank : inchange
  });
});
