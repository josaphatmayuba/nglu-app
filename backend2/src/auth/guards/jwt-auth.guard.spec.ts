import { UnauthorizedException } from "@nestjs/common";
import { JwtAuthGuard } from "./jwt-auth.guard";

function ctx(token: string) {
  const request = { headers: { authorization: `Bearer ${token}` }, query: {}, url: "/x", originalUrl: "/x" };
  return { switchToHttp: () => ({ getRequest: () => request }) } as never;
}

describe("JwtAuthGuard jti obligatoire", () => {
  it("refuse un token valide sans jti", async () => {
    const jwt = { verify: jest.fn().mockReturnValue({ sub: 1, roleId: 1 }) };
    const db = { select: jest.fn() };
    const guard = new JwtAuthGuard(jwt as never, db as never);
    await expect(guard.canActivate(ctx("t"))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.select).not.toHaveBeenCalled();
  });
});
