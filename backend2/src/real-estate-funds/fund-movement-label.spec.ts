import { cleanFundNote, fundMovementParticulars, maintenanceOwnerName } from "./fund-movement-label";

const NO_TECH = /owner_deposit|maintenance_payment|property_expense|_syndic|\((credit|debit)\)|FUND-|recon-|\[/;

describe("fundMovementParticulars (libelle metier des ecritures de fonds)", () => {
  it("paiement maintenance : nom du bien + libelle du cout", () => {
    const s = fundMovementParticulars({
      fundType: "maintenance", fundName: "Compte maintenance - ANICET NGOMA NDELE", propertyName: "VILLA MONTFLEURY",
      sourceType: "maintenance_payment", direction: "debit",
      note: "[maintenance/material] Achat compresseur pour reparation climatiseur - Fournisseur X",
      label: "Achat compresseur pour reparation climatiseur",
    });
    expect(s).toBe("Maintenance VILLA MONTFLEURY – Achat compresseur pour reparation climatiseur");
  });

  it("apport proprietaire : Apport <proprietaire> – compte maintenance", () => {
    expect(fundMovementParticulars({
      fundType: "maintenance", fundName: "Compte maintenance - ANICET NGOMA NDELE", sourceType: "owner_deposit", direction: "credit",
    })).toBe("Apport ANICET NGOMA NDELE – compte maintenance");
  });

  it("depense du bien sur fonds syndic : Syndic <bien> – <description>", () => {
    expect(fundMovementParticulars({
      fundType: "syndic", fundName: "Fonds VILLA MONTFLEURY", propertyName: "VILLA MONTFLEURY", sourceType: "property_expense",
      direction: "debit", note: "[security] Gardiennage police - Police", label: "Gardiennage police",
    })).toBe("Syndic VILLA MONTFLEURY – Gardiennage police");
  });

  it("sans label : note nettoyee du prefixe [categorie] ; jamais de code technique", () => {
    const cases = [
      fundMovementParticulars({ fundType: "syndic", fundName: "F", propertyName: "B", sourceType: "property_expense", direction: "debit", note: "[water] Eau REGIDESO" }),
      fundMovementParticulars({ fundType: "syndic", fundName: "F", propertyName: "B", sourceType: "tenant_syndic", direction: "credit" }),
      fundMovementParticulars({ fundType: "maintenance", fundName: "Compte maintenance - X", sourceType: "adjustment", direction: "debit" }),
      fundMovementParticulars({ fundType: "maintenance", fundName: "Compte maintenance - X", sourceType: "opening", direction: "credit" }),
      fundMovementParticulars({ fundType: "syndic", fundName: "F", sourceType: "autre_type", direction: "credit" }),
    ];
    expect(cases[0]).toBe("Syndic B – Eau REGIDESO");
    expect(cases[1]).toBe("Syndic B – Part syndic du loyer");
    for (const c of cases) expect(c).not.toMatch(NO_TECH);
  });

  it("helpers + longueur bornee a 250", () => {
    expect(maintenanceOwnerName("Compte maintenance - JEAN")).toBe("JEAN");
    expect(maintenanceOwnerName("Autre nom")).toBe("Autre nom");
    expect(cleanFundNote("  [a/b]   x   y ")).toBe("x y");
    expect(fundMovementParticulars({ fundType: "syndic", fundName: "F", sourceType: "property_expense", direction: "debit", label: "z".repeat(400) }).length).toBe(250);
  });
});
