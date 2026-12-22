import { createHash, randomBytes } from "node:crypto";
import { clientIp, createLimiter } from "@/lib/demoLimit";
import { nyckelUr } from "@/lib/koppling/kanaler";
import { newId, query } from "@/lib/poc/db";

/**
 * De anslutna systemen som skickar försäljning till Next Wave (krav U2 13.6): en extern webbshop, ett ordersystem
 * eller en integrationsplattform. Varje system har sin egen nyckel, som sparas bara som hash och visas en gång. Nyckeln
 * ger rätt att lämna rader till sitt eget bolag och att se läget för dem, inget annat.
 */
export type Kalla = { id: string; companyId: string; namn: string; nyckelSlut: string; aktiv: boolean; senastAt: string | null; createdAt: string };

const hash = (nyckel: string) => createHash("sha256").update(`nw-forsaljning:${nyckel}`).digest("hex");
const nyNyckel = () => `nws_${randomBytes(30).toString("base64url")}`;
const till = (r: Record<string, unknown>): Kalla => ({ id: String(r.id), companyId: String(r.company_id), namn: String(r.namn), nyckelSlut: String(r.nyckel_slut), aktiv: Boolean(r.aktiv), senastAt: r.senast_at ? new Date(r.senast_at as Date).toISOString() : null, createdAt: new Date(r.created_at as Date).toISOString() });

export const kallor = async (bolag: string): Promise<Kalla[]> => (await query("SELECT * FROM salj_kallor WHERE company_id = $1 ORDER BY created_at", [bolag])).map(till);

export async function skapaKalla(bolag: string, namn: string, av: string | null): Promise<{ kalla: Kalla; nyckel: string }> {
  const nyckel = nyNyckel();
  const [r] = await query("INSERT INTO salj_kallor (id, company_id, namn, nyckel_hash, nyckel_slut, skapad_av) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *", [newId("sk"), bolag, namn.trim().slice(0, 80), hash(nyckel), nyckel.slice(-4), av]);
  return { kalla: till(r), nyckel };
}

/** En ny nyckel; den gamla slutar gälla. */
export async function bytNyckel(bolag: string, id: string): Promise<string | null> {
  const nyckel = nyNyckel();
  const [r] = await query("UPDATE salj_kallor SET nyckel_hash = $3, nyckel_slut = $4 WHERE id = $1 AND company_id = $2 RETURNING id", [id, bolag, hash(nyckel), nyckel.slice(-4)]);
  return r ? nyckel : null;
}

export const sattAktiv = async (bolag: string, id: string, aktiv: boolean): Promise<boolean> => (await query("UPDATE salj_kallor SET aktiv = $3 WHERE id = $1 AND company_id = $2 RETURNING id", [id, bolag, aktiv])).length > 0;

/** Fel nycklar per adress, så att det inte går att gissa sig fram, och hur ofta ett system får anropa. */
const fel = createLimiter(() => ({ perKey: 30, global: 3000, windowMs: 10 * 60_000 }));
const anrop = createLimiter(() => ({ perKey: 600, global: 6000, windowMs: 10 * 60_000 }));
const vanta = (s: number) => Response.json({ error: "För många anrop. Vänta en stund." }, { status: 429, headers: { "Retry-After": String(s) } });

/** Systemet bakom anropets nyckel (`x-api-key` eller `Authorization: Bearer`), eller svaret att lämna. */
export async function kallaFran(req: Request): Promise<Kalla | Response> {
  const nyckel = nyckelUr(req);
  const [r] = nyckel && /^nws_[\w-]{20,100}$/.test(nyckel) ? await query("SELECT * FROM salj_kallor WHERE nyckel_hash = $1 AND aktiv", [hash(nyckel)]) : [];
  if (r) {
    const v = anrop.take(String(r.id));
    return v.ok ? till(r) : vanta(v.retryAfterSec);
  }
  const v = fel.take(clientIp(req));
  return v.ok ? Response.json({ error: "Fel eller saknad nyckel (x-api-key eller Authorization: Bearer)." }, { status: 401 }) : vanta(v.retryAfterSec);
}
