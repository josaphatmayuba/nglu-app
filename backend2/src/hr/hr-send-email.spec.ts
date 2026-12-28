import { BadRequestException } from "@nestjs/common";
import { HrService } from "./hr.service";

function selectQueue(results: any[][]) {
  const chain: any = {};
  for (const m of ["from", "where", "limit"]) chain[m] = jest.fn(() => chain);
  chain.then = (res: any, rej: any) => Promise.resolve(results.shift() ?? []).then(res, rej);
  return chain;
}

function build(selects: any[][]) {
  const db: any = { select: jest.fn(() => selectQueue(selects)) };
  const emails: any = { send: jest.fn().mockResolvedValue({ sent: true }) };
  const svc = new HrService(db, emails, {} as any, {} as any, {} as any);
  return { svc, emails };
}

describe("HR envoi par e-mail", () => {
  it("document signe : envoye a l'e-mail de l'employe de l'org", async () => {
    const { svc, emails } = build([[{ email: "a@b.cd", firstName: "Eddy", lastName: "M" }]]);
    jest.spyOn(svc, "findDocument").mockResolvedValue({ id: 4, userId: 2, status: "signed", documentType: "Attestation", reference: "ATTE-1", content: "<p>x</p>" } as any);
    const res = await svc.sendDocumentByEmail(4, 7);
    expect(svc.findDocument).toHaveBeenCalledWith(4, 7);
    expect(emails.send).toHaveBeenCalledWith(expect.objectContaining({ to: "a@b.cd", relatedType: "hr_document", relatedId: 4, required: true }));
    expect(res).toEqual({ sent: true, documentId: 4, recipient: "a@b.cd" });
  });

  it("document brouillon : refuse, rien envoye", async () => {
    const { svc, emails } = build([]);
    jest.spyOn(svc, "findDocument").mockResolvedValue({ id: 4, userId: 2, status: "draft" } as any);
    await expect(svc.sendDocumentByEmail(4, 7)).rejects.toBeInstanceOf(BadRequestException);
    expect(emails.send).not.toHaveBeenCalled();
  });

  it("employe sans e-mail : refuse", async () => {
    const { svc, emails } = build([[{ email: " ", firstName: "E" }]]);
    jest.spyOn(svc, "findDocument").mockResolvedValue({ id: 4, userId: 2, status: "approved" } as any);
    await expect(svc.sendDocumentByEmail(4, 7)).rejects.toBeInstanceOf(BadRequestException);
    expect(emails.send).not.toHaveBeenCalled();
  });

  it("bulletin valide : envoie le HTML de la fiche ; brouillon refuse", async () => {
    const a = build([[{ email: "a@b.cd", firstName: "E", lastName: "M" }]]);
    jest.spyOn(a.svc, "findPayroll").mockResolvedValue({ id: 5, userId: 2, status: "validated", period: "2026-12" } as any);
    jest.spyOn(a.svc, "payrollPdfHtml").mockResolvedValue("<html>fiche</html>");
    await a.svc.sendPayrollByEmail(5, 7);
    expect(a.emails.send.mock.calls[0][0].html).toContain("<html>fiche</html>");
    const b = build([]);
    jest.spyOn(b.svc, "findPayroll").mockResolvedValue({ id: 5, userId: 2, status: "draft" } as any);
    await expect(b.svc.sendPayrollByEmail(5, 7)).rejects.toBeInstanceOf(BadRequestException);
    expect(b.emails.send).not.toHaveBeenCalled();
  });
});
