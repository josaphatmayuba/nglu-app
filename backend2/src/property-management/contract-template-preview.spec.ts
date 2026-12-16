import { ContractsService } from "./contracts.service";

// Apercu lecture seule d'un modele avec un vrai bail : rend le texte, n'ecrit rien.

const lease: any = {
  reference: "B-1", startDate: "2026-01-01", endDate: "2026-12-31", rentAmount: "500", securityDeposit: "1000",
  currencySymbol: "$", currencyCode: "USD", terms: null, moveInMeterReading: null, signingCity: "Kinshasa",
  propertyName: "VILLA MONTFLEURY", propertyType: "house", propertyAddress: "10 av. Y", propertyCity: "Kinshasa",
  unitName: "VILLA-1", unitType: "house", tenantName: "Jean Mukendi", tenantAddress: "Gombe", tenantPhone: "+243811",
  tenantEmail: "j@x.cd", tenantIdDocumentType: "Passeport", tenantIdNumber: "P1", coTenants: [],
};
const company: any = { companyName: "ACME", landlordName: null, landlordPhone: null, phone: null, email: null };

function svc(template: any) {
  const s = Object.create(ContractsService.prototype) as any;
  s.resolveLandlord = () => ({ name: "Bailleur SA", address: "1 rue X", phone: "+243810", email: "b@x.cd", source: "settings" });
  s.getLeaseDetails = jest.fn().mockResolvedValue(lease);
  s.getCompanyInfo = jest.fn().mockResolvedValue(company);
  s.templates = { getById: jest.fn().mockImplementation(async () => { if (!template) throw new Error("nf"); return template; }), getActiveByType: jest.fn() };
  s.db = { insert: jest.fn(), update: jest.fn(), delete: jest.fn() };
  return s;
}

describe("previewTemplateWithLease", () => {
  it("rend le modele choisi avec les donnees du bail, sans rien ecrire", async () => {
    const s = svc({ id: 5, name: "Bail Montfleury", type: "residential", body: "Bail de [NOM COMPLET DU PRENEUR] pour [NOM DU BIEN]" });
    const r = await s.previewTemplateWithLease(5, 9, 1);
    expect(r.tenantName).toBe("Jean Mukendi");
    expect(r.content).toContain("Bail de");
    expect(r.content).not.toContain("[NOM COMPLET DU PRENEUR]");
    expect(s.templates.getById).toHaveBeenCalledWith(5, 1);
    expect(s.getLeaseDetails).toHaveBeenCalledWith(9, 1);
    expect(s.db.insert).not.toHaveBeenCalled();
    expect(s.db.update).not.toHaveBeenCalled();
    expect(s.db.delete).not.toHaveBeenCalled();
  });

  it("bail inconnu : l'erreur remonte, rien n'est rendu", async () => {
    const s = svc({ id: 5, name: "M", type: "residential", body: "x" });
    s.getLeaseDetails.mockRejectedValue(new Error("Lease not found"));
    await expect(s.previewTemplateWithLease(5, 999, 1)).rejects.toThrow("Lease not found");
  });
});
