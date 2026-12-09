import { NotFoundException } from "@nestjs/common";
import { PropertyManagementService } from "./property-management.service";

// findProperty/findUnit/findPayment filtrent par organisation (et perimetre de bien) : autre org -> 404.
function svcWithEmptyDb() {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "limit", "leftJoin", "innerJoin"]) chain[m] = jest.fn(() => chain);
  chain.then = (res: any, rej: any) => Promise.resolve([]).then(res, rej);
  const svc: any = Object.create(PropertyManagementService.prototype);
  svc.db = { select: jest.fn(() => chain) };
  return svc as PropertyManagementService;
}

describe("Domus findX isole par organisation", () => {
  it("findProperty autre org -> 404", async () => {
    await expect(svcWithEmptyDb().findProperty(1, 2)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("findUnit autre org -> 404", async () => {
    await expect(svcWithEmptyDb().findUnit(1, 2)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("findPayment autre org -> 404", async () => {
    await expect(svcWithEmptyDb().findPayment(1, 2)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("findProperty hors perimetre de bien -> 404", async () => {
    const s: any = svcWithEmptyDb();
    const chain: any = {};
    for (const m of ["from", "where", "limit"]) chain[m] = jest.fn(() => chain);
    chain.then = (res: any, rej: any) => Promise.resolve([{ id: 10 }]).then(res, rej);
    s.db.select = jest.fn(() => chain);
    await expect(s.findProperty(10, 2, [11])).rejects.toBeInstanceOf(NotFoundException);
    await expect(s.findProperty(10, 2, [10])).resolves.toEqual({ id: 10 });
  });
});
