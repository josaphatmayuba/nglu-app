import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { HrService } from "./hr.service";
import { HrAccessService } from "./hr-access.service";

// Une ligne d'une autre organisation n'est jamais renvoyee : la requete filtre sur organization_id
// (mock DB vide = aucune ligne pour l'org de l'appelant) -> 404.
function emptyDb() {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "limit", "leftJoin", "innerJoin"]) chain[m] = jest.fn(() => chain);
  chain.then = (res: any, rej: any) => Promise.resolve([]).then(res, rej);
  return { select: jest.fn(() => chain), chain };
}

function svc() {
  const db: any = emptyDb();
  return new HrService(db, {} as any, {} as any, {} as any, {} as any);
}

describe("HR isolation multi-organisation (autre org -> 404)", () => {
  const cases: Array<[string, (s: HrService) => Promise<any>]> = [
    ["findPayroll", (s) => s.findPayroll(1, 2)],
    ["findDocument", (s) => Promise.resolve(s.findDocument(1, 2))],
    ["findLeaveRequest", (s) => Promise.resolve(s.findLeaveRequest(1, 2))],
    ["findContract", (s) => Promise.resolve(s.findContract(1, 2))],
    ["findCandidate", (s) => Promise.resolve(s.findCandidate(1, 2))],
    ["payrollPdfHtml", (s) => s.payrollPdfHtml(1, 2)],
    ["signDocument", (s) => s.signDocument(1, "X", 2)],
    ["verifyDocumentSignature", (s) => s.verifyDocumentSignature(1, 2)],
    ["approveDocument", (s) => s.approveDocument(1, 9, null, 2)],
    ["approvePayroll", (s) => s.approvePayroll(1, 9, null, 2, true)],
    ["findTaxRule", (s) => s.findTaxRule(1, 2)],
    ["listCandidateEvaluations", (s) => s.listCandidateEvaluations(1, 2)],
    ["generateDocument (utilisateur d'une autre org)", (s) => s.generateDocument({ userId: 5 } as any, 2)],
  ];
  it.each(cases)("%s", async (_n, fn) => {
    await expect(fn(svc())).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("HrAccessService", () => {
  function access(roleSystem: number, perms: string[]) {
    let call = 0;
    const chain: any = {};
    for (const m of ["from", "where", "innerJoin", "limit"]) chain[m] = jest.fn(() => chain);
    chain.then = (res: any, rej: any) => Promise.resolve(call++ === 0 ? [{ isSystem: roleSystem }] : perms.map((name) => ({ name }))).then(res, rej);
    return new HrAccessService({ select: jest.fn(() => chain) } as any);
  }
  const req = (u: any) => ({ user: u }) as any;

  it("sans readAll-hr : requete forcee sur soi-meme", async () => {
    const q = await access(0, []).scopeQuery(req({ sub: 7, roleId: 3 }), { userId: "99" }, "readAll-hr");
    expect(q.userId).toBe("7");
  });
  it("avec readAll-hr : requete inchangee", async () => {
    const q = await access(0, ["readAll-hr"]).scopeQuery(req({ sub: 7, roleId: 3 }), { userId: "99" }, "readAll-hr");
    expect(q.userId).toBe("99");
  });
  it("fiche d'un autre employe -> 404 sans droit", async () => {
    await expect(access(0, []).assertOwnOrCan(req({ sub: 7, roleId: 3 }), 8, "readAll-hr")).rejects.toBeInstanceOf(NotFoundException);
    await expect(access(0, []).assertOwnOrCan(req({ sub: 7, roleId: 3 }), 7, "readAll-hr")).resolves.toBeUndefined();
  });
  it("role systeme : tout autorise", async () => {
    expect(await access(1, []).can(req({ sub: 1, roleId: 1 }), "approve-hr")).toBe(true);
  });
});

describe("HR approbation sans superieur defini", () => {
  it("refuse un non-approbateur RH quand aucun manager n'est defini", async () => {
    const s = svc();
    jest.spyOn(s, "findPayroll").mockResolvedValue({ id: 1, status: "pending_approval", userId: 5 } as any);
    await expect(s.approvePayroll(1, 9, null, 2, false)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
