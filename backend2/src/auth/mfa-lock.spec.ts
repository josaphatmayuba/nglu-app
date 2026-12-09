jest.mock("otplib", () => ({ generateSecret: jest.fn(), generateURI: jest.fn(), verify: jest.fn() }));
jest.mock("qrcode", () => ({}));
import { HttpException } from "@nestjs/common";
import { MfaService } from "./mfa.service";

function dbWithCount(n: number) {
  const chain: Record<string, unknown> = {};
  chain.from = () => chain;
  chain.where = () => Promise.resolve([{ n }]);
  return { select: () => chain };
}

describe("MfaService.assertNotLocked", () => {
  it("bloque apres 5 echecs", async () => {
    const svc = new MfaService(dbWithCount(5) as never, {} as never);
    await expect(svc.assertNotLocked(1)).rejects.toBeInstanceOf(HttpException);
  });
  it("laisse passer sous 5 echecs", async () => {
    const svc = new MfaService(dbWithCount(4) as never, {} as never);
    await expect(svc.assertNotLocked(1)).resolves.toBeUndefined();
  });
});
