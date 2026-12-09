import { randomBytes } from "crypto";
import * as bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db } from "../seed.db";
import { users } from "../schema";

// Mots de passe de demo : jamais en clair dans le depot.
// SEED_DEMO_PASSWORD (env) pour tous les comptes, sinon un mot de passe aleatoire par compte (affiche une fois).
const DEMO_USERS = [
  { firstName: "John", lastName: "Doe", username: "demo", roleId: 1 },
  { firstName: "Mr.", lastName: "Admin", username: "admin", roleId: 2 },
  { firstName: "Mr.", lastName: "Customer", username: "customer", roleId: 3 },
  { firstName: "Mrs.", lastName: "Manager", username: "manager", roleId: 4 },
  { firstName: "Mr.", lastName: "Salesman", username: "salesman", roleId: 5 },
  { firstName: "Mrs.", lastName: "Delivery", username: "delivery", roleId: 6 },
];

export async function seedUsers() {
  if (process.env.NODE_ENV === "production") {
    console.log("  [users] production: seed des comptes de demo ignore.");
    return;
  }
  const fixed = process.env.SEED_DEMO_PASSWORD;
  const generated: string[] = [];
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length) {
    console.log("  [users] already seeded, skipping.");
    return;
  }

  const rows = await Promise.all(
    DEMO_USERS.map(async (u) => {
      const plain = fixed || randomBytes(9).toString("base64url");
      if (!fixed) generated.push(`${u.username}/${plain}`);
      return {
      firstName: u.firstName,
      lastName: u.lastName,
      username: u.username,
      password: await bcrypt.hash(plain, 10),
      roleId: u.roleId,
      status: "true",
      isLogin: "false",
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
      };
    }),
  );

  await db.insert(users).values(rows);
  console.log(`  [users] ✔ ${rows.length} demo users inserted.`);
  console.log(
    fixed
      ? "  [users]   Mot de passe = SEED_DEMO_PASSWORD (env)"
      : `  [users]   Comptes (mot de passe aleatoire): ${generated.join(", ")}`,
  );
}
