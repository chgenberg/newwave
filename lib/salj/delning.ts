import { kontoNyckel } from "@/lib/konto/kaka";
import { lasSignerad, signera } from "@/lib/konto/token";
import { SITE } from "@/lib/newwave/site";
import { newId, query } from "@/lib/poc/db";
import { type Dokument, hamtaDokument } from "./dokument";
import type { Bildkalla } from "./yta";

/**
 * Länkarna som säljmaterialet delas med (krav 8.1): signerade, tidsbegränsade och återkallbara, för en säljare eller en
 * kund utan konto. Länken pekar på en rad i databasen, så att den går att stänga av; visningen i dashboarden och
 * portalen har en egen korttidslänk. Båda ger bara det här dokumentet: bilderna har egna signerade adresser.
 */
const nyckel = () => `${kontoNyckel()}:salj`;
export const DAGAR = [7, 30, 90] as const;
const DAG = 86_400_000;

export type Lank = { id: string; docId: string; skapare: string; url: string; utgar: string; aterkallad: boolean; visningar: number; visadAt?: string; createdAt: string };

const adressen = (id: string, utgar: number) => `${SITE}/saljmaterial/${signera(nyckel(), { s: id }, utgar)}`;
function till(r: Record<string, unknown>): Lank {
  const utgar = new Date(r.utgar as string);
  return {
    id: String(r.id),
    docId: String(r.doc_id),
    skapare: String(r.skapare),
    url: adressen(String(r.id), utgar.getTime()),
    utgar: utgar.toISOString(),
    aterkallad: Boolean(r.aterkallad_at),
    visningar: Number(r.visningar),
    ...(r.visad_at ? { visadAt: new Date(r.visad_at as string).toISOString() } : {}),
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

/** En ny länk till dokumentet, giltig i `dagar` dagar. */
export async function dela(d: Dokument, av: { userId: string; namn: string }, dagar: number, nu = Date.now()): Promise<Lank> {
  const giltig = DAGAR.includes(dagar as (typeof DAGAR)[number]) ? dagar : 30;
  const [r] = await query("INSERT INTO sales_links (id, company_id, doc_id, skapad_av, skapare, utgar) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *", [newId("sl"), d.companyId, d.id, av.userId, av.namn.slice(0, 120), new Date(nu + giltig * DAG)]);
  return till(r);
}

/** Dokumentets länkar som gäller, de senaste först. */
export async function lankar(docId: string, companyId: string): Promise<Lank[]> {
  const rader = await query("SELECT * FROM sales_links WHERE doc_id = $1 AND company_id = $2 AND aterkallad_at IS NULL AND utgar > now() ORDER BY created_at DESC", [docId, companyId]);
  return rader.map(till);
}

/** Återkallar länken. Den slutar gälla direkt, för sidan, filerna och nya hämtningar av bilderna. */
export async function aterkalla(id: string, docId: string, companyId: string, userId: string): Promise<boolean> {
  const r = await query("UPDATE sales_links SET aterkallad_at = now(), aterkallad_av = $4 WHERE id = $1 AND doc_id = $2 AND company_id = $3 AND aterkallad_at IS NULL RETURNING id", [id, docId, companyId, userId]);
  return r.length > 0;
}

/** Korttidslänkens tid, i jämna sex timmar: samma adress hela tiden, så att webbläsaren kan spara bilderna. */
export const korttid = (nu = Date.now()) => (Math.floor(nu / (DAG / 4)) + 2) * (DAG / 4);
/** Korttidslänken för den som är inloggad och har rätt till dokumentet: för förhandsvisningen och filerna. */
export const visning = (docId: string, nu = Date.now()) => signera(nyckel(), { d: docId }, korttid(nu));

export type Oppnad = { dokument: Dokument; /** Delningen, null i förhandsvisningen. */ lank: string | null; utgar: number };

/** Dokumentet som länken ger, eller null när den är påhittad, har gått ut eller är återkallad. */
export async function oppna(token: string, nu = Date.now()): Promise<Oppnad | null> {
  const t = lasSignerad<{ s?: unknown; d?: unknown }>(nyckel(), token, nu);
  if (typeof t?.d === "string") {
    const dokument = await hamtaDokument(t.d);
    return dokument && { dokument, lank: null, utgar: korttid(nu) };
  }
  if (typeof t?.s !== "string") return null;
  const [r] = await query<{ doc_id: string; utgar: string }>("SELECT doc_id, utgar FROM sales_links WHERE id = $1 AND aterkallad_at IS NULL AND utgar > $2", [t.s, new Date(nu)]);
  const dokument = r ? await hamtaDokument(r.doc_id) : null;
  return dokument && { dokument, lank: t.s, utgar: new Date(r.utgar).getTime() };
}

export async function raknaVisning(lank: string): Promise<void> {
  await query("UPDATE sales_links SET visningar = visningar + 1, visad_at = now() WHERE id = $1", [lank]);
}

/** Bildens adress under länken: bara bilder som stått på dokumentets sidor går att hämta. */
export const bildadress = (token: string, dokument: string, b: Bildkalla, bredd: number, utgar: number) => `/api/v1/salj/${token}/bild?b=${signera(nyckel(), { dok: dokument, b }, utgar)}&w=${bredd}`;
export function lasBild(varde: string | null, dokument: string, nu = Date.now()): Bildkalla | null {
  const t = lasSignerad<{ dok?: unknown; b?: Bildkalla }>(nyckel(), varde, nu);
  return t?.dok === dokument && t.b ? t.b : null;
}
/** Bredderna bilderna lämnas i. */
export const BREDDER = [240, 480, 960, 1600] as const;
export const bredden = (w: number) => BREDDER.find((b) => b >= w) ?? 1600;
