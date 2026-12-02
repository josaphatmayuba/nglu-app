import { readFileSync } from "fs";
import { join } from "path";
import { BadRequestException } from "@nestjs/common";
import { HrService } from "./hr.service";

describe("HrService : plus d'id de compte en dur (PR1)", () => {
  const src = readFileSync(join(__dirname, "hr.service.ts"), "utf8");
  it("createSalaryHistory n'utilise plus ?? 2, debitId: 10 ni accountId: 10", () => {
    expect(src).not.toMatch(/paymentAccountId \?\? 2/);
    expect(src).not.toMatch(/debitId: 10\b/);
    expect(src).not.toMatch(/accountId: 10\b/);
  });

  function svcWith(ownRows: any[], treasury: any) {
    const chain: any = { from: () => chain, where: () => chain, limit: () => Promise.resolve(ownRows) };
    const svc: any = Object.create(HrService.prototype);
    svc.db = { select: () => chain };
    svc.treasuryResolver = treasury;
    return svc;
  }
  const treasury = (cashRoute = 11, central = 11) => ({
    resolve: jest.fn(async (_o: number, _m: string, k: string) => (k === "cash" ? cashRoute : 22)),
    resolveByName: jest.fn(async () => central),
  });

  it("defaut = Bank de l'org ; code historique 1 = Cash ; id de l'org accepte ; autre = 400", async () => {
    expect(await svcWith([], treasury()).resolveSalaryCreditAccount(5)).toEqual({ id: 22, isCash: false });
    expect(await svcWith([], treasury()).resolveSalaryCreditAccount(5, 1)).toEqual({ id: 11, isCash: true });
    expect(await svcWith([{ id: 33 }], treasury()).resolveSalaryCreditAccount(5, 33)).toEqual({ id: 33, isCash: false });
    expect(await svcWith([{ id: 11 }], treasury()).resolveSalaryCreditAccount(5, 11)).toEqual({ id: 11, isCash: true });
    await expect(svcWith([], treasury()).resolveSalaryCreditAccount(5, 9999)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("org 1, hr-app envoie 1 (= Cash central) : route hr:cash appliquee, isCash true ; sans route inchange", async () => {
    // route presente : Cash central = 1, sous-caisse RH = 30
    expect(await svcWith([{ id: 1 }], treasury(30, 1)).resolveSalaryCreditAccount(1, 1)).toEqual({ id: 30, isCash: true });
    // sans route : identique a avant (id 1, isCash true)
    expect(await svcWith([{ id: 1 }], treasury(1, 1)).resolveSalaryCreditAccount(1, 1)).toEqual({ id: 1, isCash: true });
    // 2 = Bank de l'org 1 : jamais routee
    expect(await svcWith([{ id: 2 }], treasury(30, 1)).resolveSalaryCreditAccount(1, 2)).toEqual({ id: 2, isCash: false });
  });
});
