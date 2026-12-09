jest.mock("otplib", () => ({ generateSecret: jest.fn(), generateURI: jest.fn(), verify: jest.fn() }));
jest.mock("qrcode", () => ({}));
import { ForbiddenException } from "@nestjs/common";
import { AuthController } from "./auth.controller";

function mk(headers: Record<string, string>) {
  const cookie = jest.fn();
  const clearCookie = jest.fn();
  const auth = { refreshAccessToken: jest.fn().mockResolvedValue({ refreshToken: "r2", token: "t" }), logout: jest.fn().mockResolvedValue(undefined) };
  const ctrl = new AuthController(auth as never, {} as never, {} as never);
  const req = { headers: { host: "app.example.org", ...headers }, cookies: { refreshToken: "r1" }, ip: "1" } as never;
  return { ctrl, req, res: { cookie, clearCookie } as never, cookie };
}

describe("cookie refresh", () => {
  it("Lax par defaut", async () => {
    const { ctrl, req, res, cookie } = mk({});
    await ctrl.refreshToken(req, res);
    expect(cookie.mock.calls[0][2].sameSite).toBe("lax");
  });
  it("None pour origine Capacitor", async () => {
    const { ctrl, req, res, cookie } = mk({ origin: "https://localhost" });
    await ctrl.refreshToken(req, res);
    expect(cookie.mock.calls[0][2]).toMatchObject({ sameSite: "none", secure: true });
  });
  it("refuse une origine etrangere", async () => {
    const { ctrl, req, res } = mk({ origin: "https://evil.example" });
    await expect(ctrl.refreshToken(req, res)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("accepte la meme origine", async () => {
    const { ctrl, req, res } = mk({ origin: "https://app.example.org" });
    await expect(ctrl.refreshToken(req, res)).resolves.toBeDefined();
  });
});
