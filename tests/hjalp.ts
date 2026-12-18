import { Client } from "pg";

/**
 * Gemensamt för testerna som går mot databasen. Testerna kör mot en egen databas (`TEST_DATABASE_URL`, annars
 * `nextwave_test` på den lokala servern) som skapas om den saknas. Utvecklingsdatabasen rörs aldrig: en adress utan
 * "test" i databasens namn avvisas.
 *
 * Importera den här filen först i testfilen, före allt som läser `DATABASE_URL`.
 */

const url = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/nextwave_test";
const namn = new URL(url).pathname.slice(1);
if (!/test/.test(namn)) throw new Error(`Testerna kör bara mot en testdatabas, inte "${namn}"`);
process.env.DATABASE_URL = url;

let klar: Promise<void> | null = null;

/** Skapar testdatabasen om den saknas. */
export function testdatabas(): Promise<void> {
  klar ??= (async () => {
    const admin = new URL(url);
    admin.pathname = "/postgres";
    const c = new Client({ connectionString: admin.toString() });
    await c.connect();
    try {
      const { rowCount } = await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [namn]);
      if (!rowCount) await c.query(`CREATE DATABASE "${namn.replace(/"/g, "")}"`);
    } finally {
      await c.end();
    }
  })();
  return klar;
}

/** Tömmer tabellerna för konton (bolagen ligger kvar). */
export async function tomKonton() {
  const { query } = await import("@/lib/poc/db");
  await query("TRUNCATE users, memberships, sessions, login_links, external_identities, entra_roles, company_clubs, audit_events CASCADE");
}

/** Stänger databasens anslutningar, så att testkörningen kan avslutas. */
export async function stang() {
  const { pool } = await import("@/lib/poc/db");
  await pool().end();
  (globalThis as { pocPool?: unknown }).pocPool = undefined;
}
