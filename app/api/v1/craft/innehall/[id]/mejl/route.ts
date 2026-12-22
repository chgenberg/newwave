import { publiceringsSparr } from "@/lib/konto/atkomst";
import { vemFran } from "@/lib/handelser/vem";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { ContentError, fetchCtx, getDraft } from "@/lib/poc/content";
import { byggKlubbmejl, forhandsvisning, type Skal, skickaKlubbmejl } from "@/lib/poc/klubbmejl";

export const maxDuration = 120;

/** Förhandsvisningen är bara mejlet: inga skript, inga hämtningar utifrån, och bara den här sajten får rama in den. */
const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/**
 * Mejlet till klubben som det ser ut när det kommer fram, för förhandsvisning: produkternas bilder ligger i sidan
 * (i mejlet går de via `cid:`). `?text=1` ger textversionen. Kräver Crafts inloggning.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  const draft = await getDraft(id, bolag).catch(() => null);
  if (!draft) return Response.json({ error: "Utkastet finns inte." }, { status: 404 });
  try {
    const mejl = await byggKlubbmejl(draft, fetchCtx(req));
    const headers = { "Cache-Control": "private, no-store", "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
    if (new URL(req.url).searchParams.has("text")) return new Response(mejl.text, { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
    return new Response(forhandsvisning(mejl), { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
  } catch (e) {
    console.error("craft/innehall/mejl", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Mejlet gick inte att göra." }, { status: 500 });
  }
}

const NEJ: Record<Skal, string> = {
  "inte inställt": "Mejltjänsten är inte inställd.",
  avstängt: "Utskicket är inte påslaget.",
  "saknar adress": "Klubben saknar e-postadress.",
  "redan skickat": "Mejlet är redan skickat till klubben.",
  "foton saknas": "AI-bilderna till klubben är inte klara än. De görs i bakgrunden – försök igen om en stund.",
  "ai inte godkänt": "AI-innehåll i mejlet är inte godkänt. Granska det under Klubbens material.",
  misslyckades: "Mejlet gick inte att skicka. Försök igen om en stund.",
};

/**
 * Skickar utkastets mejl till klubben – eller till provadressen när den är inställd. Svar: `{ skickat, prov, antal }`,
 * utan adresser. Säger utskicket nej blir svaret 409 med skälet i `error`. Kräver Crafts inloggning.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const sparr = await publiceringsSparr(req, "mejl");
  if (sparr) return sparr;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const { id } = await ctx.params;
  try {
    const svar = await skickaKlubbmejl(id, fetchCtx(req), bolag, await vemFran(req));
    if (svar.skickat) return Response.json({ skickat: true, prov: svar.prov, antal: svar.till.length });
    const skal = svar.skal ?? "misslyckades";
    return Response.json({ skickat: false, prov: svar.prov, skal, error: NEJ[skal] }, { status: skal === "misslyckades" ? 502 : 409 });
  } catch (e) {
    if (e instanceof ContentError) return Response.json({ error: e.message }, { status: e.status });
    console.error("craft/innehall/mejl", id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Mejlet gick inte att skicka." }, { status: 500 });
  }
}
