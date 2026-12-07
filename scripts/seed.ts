import "dotenv/config";
import bcrypt from "bcryptjs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/backend/db/schema";
import { buildSeed } from "../src/lib/seed";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL manquant.");
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL / ADMIN_PASSWORD manquants dans .env.");
  }

  const client = postgres(process.env.DATABASE_URL);
  const db = drizzle(client, { schema });

  const passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
  // Compte bootstrap en CEO : sans lui, /ops (réservé CEO) est inatteignable après
  // un db:setup frais (le défaut DB est "reception"). Installations existantes :
  // passer le compte en CEO via /ops ou SQL (voir README §12).
  await db
    .insert(schema.users)
    .values({
      id: "user-accueil",
      email: process.env.ADMIN_EMAIL.toLowerCase(),
      passwordHash,
      nom: "Accueil Eiden Visa",
      role: "ceo",
    })
    .onConflictDoNothing({ target: schema.users.email });

  const existing = await db.select({ id: schema.dossiers.id }).from(schema.dossiers);
  if (existing.length === 0) {
    const seedDossiers = buildSeed();
    for (const d of seedDossiers) {
      await db.insert(schema.dossiers).values({
        id: d.id,
        clientNom: d.client.nom,
        clientTelephone: d.client.telephone,
        clientVille: d.client.ville,
        clientNaissance: d.client.naissance,
        agent: d.agent,
        ouvertLe: d.ouvertLe,
        caseKey: d.caseKey,
        profile: d.profile,
        titre: d.titre,
        categorie: d.categorie,
        niveau: d.niveau,
        pack: d.pack,
        services: d.services,
        prixManuel: d.prixManuel,
        modalitePaiement: d.modalitePaiement,
        acompteManuel: d.acompteManuel,
        etape: d.etape,
        centre: d.centre,
        uploadAutorise: d.uploadAutorise,
        pieces: d.pieces,
        paiements: d.paiements,
        notes: d.notes,
      });
    }
    console.log(`${seedDossiers.length} dossier(s) de démonstration insérés.`);
  } else {
    console.log(`${existing.length} dossier(s) déjà en base, seed des dossiers ignoré.`);
  }

  console.log(`Utilisateur back-office : ${process.env.ADMIN_EMAIL}`);
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
