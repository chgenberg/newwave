import { createHash } from "node:crypto";
import { clientIp, createLimiter } from "@/lib/demoLimit";
import { logga } from "@/lib/konto/repo";
import { nyckelUr } from "@/lib/koppling/kanaler";
import { newId, newToken, query } from "@/lib/poc/db";

/**
 * Läsnycklarna till historik-API:et (AI-riktlinjerna §12: loggen ska gå att hämta via API). En administratör skapar
 * nyckeln och ser den en gång; därefter finns bara hashen. Nyckeln läser det egna bolagets händelser och
 * AI-användning och ingenting annat, och slutar gälla direkt när den återkallas.
 */

const BORJAN = "nwh_";
const MAX_NYCKLAR = 20;
const hash = (nyckel: string) => createHash("sha256").update(`nw-historik:${nyckel}`).digest("hex");

export type Historiknyckel = { id: string; namn: string; slut: string; skapadAv: string; skapadAt: string; anvandAt: string | null };

/** Nycklarna som gäller, nyast först. */
export async function historiknycklar(bolag: string): Promise<Historiknyckel[]> {
  const rader = await query<{ id: string; namn: string; slut: string; vem: string | null; skapad_at: Date; anvand_at: Date | null }>(
    `SELECT n.id, n.namn, n.slut, coalesce(nullif(u.name, ''), u.email) AS vem, n.skapad_at, n.anvand_at
       FROM historik_nycklar n LEFT JOIN users u ON u.id = n.skapad_av WHERE n.company_id = $1 AND n.aterkallad_at IS NULL ORDER BY n.skapad_at DESC`,
    [bolag],
  );
  return rader.map((r) => ({ id: r.id, namn: r.namn, slut: r.slut, skapadAv: r.vem ?? "Okänd", skapadAt: r.skapad_at.toISOString(), anvandAt: r.anvand_at?.toISOString() ?? null }));
}

/** Skapar en nyckel. Den hela nyckeln finns bara i svaret. */
export async function skapaHistoriknyckel(bolag: string, namn: string, vem: string): Promise<{ id: string; nyckel: string } | { fel: string }> {
  const n = namn.trim().slice(0, 60);
  if (!n) return { fel: "Skriv vad nyckeln ska användas till." };
  if ((await historiknycklar(bolag)).length >= MAX_NYCKLAR) return { fel: `Högst ${MAX_NYCKLAR} nycklar. Återkalla en först.` };
  const nyckel = `${BORJAN}${newToken()}${newToken()}`;
  const id = newId("hn");
  await query("INSERT INTO historik_nycklar (id, company_id, namn, hash, slut, skapad_av) VALUES ($1, $2, $3, $4, $5, $6)", [id, bolag, n, hash(nyckel), nyckel.slice(-4), vem]);
  await logga({ userId: vem, companyId: bolag, action: "historik_nyckel", target: id, detail: { namn: n } });
  return { id, nyckel };
}

/** Återkallar nyckeln. Den slutar gälla direkt. */
export async function aterkallaHistoriknyckel(bolag: string, id: string, vem: string): Promise<boolean> {
  const [r] = await query<{ namn: string }>("UPDATE historik_nycklar SET aterkallad_at = now(), aterkallad_av = $3 WHERE id = $1 AND company_id = $2 AND aterkallad_at IS NULL RETURNING namn", [id, bolag, vem]);
  if (r) await logga({ userId: vem, companyId: bolag, action: "historik_nyckel_bort", target: id, detail: { namn: r.namn } });
  return Boolean(r);
}

/** Fel nycklar per adress, så att det inte går att gissa sig fram, och anrop per nyckel. */
const fel = createLimiter(() => ({ perKey: 30, global: 3000, windowMs: 10 * 60_000 }));
const anrop = createLimiter(() => ({ perKey: 600, global: 6000, windowMs: 10 * 60_000 }));
const vanta = (s: number) => Response.json({ error: "För många anrop. Vänta en stund." }, { status: 429, headers: { "Retry-After": String(s) } });

/** Bolaget bakom anropets nyckel (`Authorization: Bearer` eller `x-api-key`), eller svaret att lämna. */
export async function historikFran(req: Request): Promise<{ companyId: string } | Response> {
  const nyckel = nyckelUr(req);
  const [r] = nyckel?.startsWith(BORJAN) ? await query<{ id: string; company_id: string }>("SELECT id, company_id FROM historik_nycklar WHERE hash = $1 AND aterkallad_at IS NULL", [hash(nyckel)]) : [];
  if (!r) {
    const v = fel.take(clientIp(req));
    return v.ok ? Response.json({ error: "Fel eller saknad nyckel (Authorization: Bearer eller x-api-key)." }, { status: 401 }) : vanta(v.retryAfterSec);
  }
  const v = anrop.take(r.id);
  if (!v.ok) return vanta(v.retryAfterSec);
  await query("UPDATE historik_nycklar SET anvand_at = now() WHERE id = $1 AND (anvand_at IS NULL OR anvand_at < now() - interval '1 minute')", [r.id]);
  return { companyId: r.company_id };
}
