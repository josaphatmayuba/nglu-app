import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { RolesController } from "./roles.controller";
import { RolesService } from "./roles.service";

describe("RolesController securite", () => {
  const svc = {
    assertCallerPermission: jest.fn(),
    create: jest.fn().mockResolvedValue({ id: 1 }),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const ctrl = new RolesController(svc as unknown as RolesService);
  const req = { ip: "1", headers: {} } as never;

  beforeEach(() => jest.clearAllMocks());

  it("refuse un body invalide", async () => {
    await expect(ctrl.create({ name: 5 }, undefined, req, 1, 2)).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctrl.create({ name: "x", isSystem: 1 }, undefined, req, 1, 2)).rejects.toBeInstanceOf(BadRequestException);
    expect(svc.create).not.toHaveBeenCalled();
  });

  it("exige la permission specifique", async () => {
    svc.assertCallerPermission.mockRejectedValueOnce(new ForbiddenException());
    await expect(ctrl.create([1], "deletemany", req, 1, 2)).rejects.toBeInstanceOf(ForbiddenException);
    expect(svc.deleteMany).not.toHaveBeenCalled();
  });

  it("cree un role valide dans l organisation de l appelant", async () => {
    await ctrl.create({ name: "chef" }, undefined, req, 7, 2);
    expect(svc.assertCallerPermission).toHaveBeenCalledWith(2, "create-role");
    expect(svc.create.mock.calls[0][1]).toBe(7);
  });
});
