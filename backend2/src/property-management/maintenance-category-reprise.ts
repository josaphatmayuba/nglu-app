/**
 * Reprise : classe les lignes de cout de maintenance SANS poste (work_category IS NULL) par mots-cles du libelle.
 * Dry-run par defaut (affiche ce qui serait fait). Idempotent : ne touche jamais une ligne deja classee.
 * Usage (apres build) :
 *   node dist/src/property-management/maintenance-category-reprise.js --org=1            (dry-run)
 *   node dist/src/property-management/maintenance-category-reprise.js --org=1 --apply
 * NE PAS lancer en prod sans accord du proprietaire.
 */
import { and, eq, isNull } from "drizzle-orm";
import { realEstateMaintenanceCosts } from "../database/schema";

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Ordre = priorite (premier match gagne). Mots courts en mots entiers pour eviter les faux positifs (fil/filasse, vis, rail...).
const RULES: Array<[string, RegExp]> = [
  ["climatisation", /clim|freon/],
  ["plomberie", /robinet|flexible|niple|siphon|plomb|douche|toilette|lavabo/],
  ["electricite", /interrupteur|\bprises?\b|spot|ampoule|\bfils?\b|cable|fusible|electri/],
  ["peinture_mastic", /peinture|mastic|anti-?humidite/],
  ["gyproc_plafond", /gyproc|plafond|\brails?\b|platre|filasse|\bvis\b|\bbandes?\b/],
  ["carrelage", /carreau|carrelage|ciment-?colle/],
  ["maconnerie", /ciment|brique|macon/],
];

export function classifyWorkCategory(description: string | null | undefined): string {
  const t = strip(String(description ?? ""));
  for (const [key, re] of RULES) if (re.test(t)) return key;
  return "divers";
}

async function main() {
  const argv = process.argv.slice(2);
  const orgArg = argv.find((a) => a.startsWith("--org="))?.split("=")[1];
  const orgId = orgArg ? Number(orgArg) : 1;
  const apply = argv.includes("--apply");
  const { db, connection } = await import("../database/seed.db");
  try {
    const rows = await (db as any)
      .select({ id: realEstateMaintenanceCosts.id, description: realEstateMaintenanceCosts.description })
      .from(realEstateMaintenanceCosts)
      .where(and(eq(realEstateMaintenanceCosts.organizationId, orgId), isNull(realEstateMaintenanceCosts.workCategory)));
    const counts: Record<string, number> = {};
    for (const r of rows) {
      const cat = classifyWorkCategory(r.description);
      counts[cat] = (counts[cat] ?? 0) + 1;
      console.log(`#${r.id} ${cat} <- ${r.description}`);
      if (apply) {
        await (db as any)
          .update(realEstateMaintenanceCosts)
          .set({ workCategory: cat })
          .where(and(eq(realEstateMaintenanceCosts.id, r.id), eq(realEstateMaintenanceCosts.organizationId, orgId), isNull(realEstateMaintenanceCosts.workCategory)));
      }
    }
    console.log(`\nOrg ${orgId} : ${rows.length} ligne(s) sans poste. Repartition : ${JSON.stringify(counts)}`);
    console.log(apply ? "APPLY termine." : "DRY-RUN : aucune ecriture. Relancer avec --apply pour appliquer.");
  } finally {
    await connection.end();
  }
}

if ((require.main === module || require.main === undefined) && !process.env.JEST_WORKER_ID) {
  main().catch((e) => {
    console.error(`ERREUR : ${(e as Error).message}`);
    process.exit(1);
  });
}
