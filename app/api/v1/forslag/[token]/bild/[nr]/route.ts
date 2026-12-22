import { forslagetsUnderlag, forslagForBild } from "@/lib/forslag/forslag";
import { saljbild } from "@/lib/salj/bild";
import { bredden } from "@/lib/salj/delning";

/** En produktbild i förslaget (produktens id, eller dess plats i ordningen; `?w=` bredden), ritad med serverns egen åtkomst: kunden har ingen inloggning. */
export async function GET(req: Request, ctx: { params: Promise<{ token: string; nr: string }> }) {
  const { token, nr } = await ctx.params;
  const f = await forslagForBild(token);
  if (!f) return new Response("Hittades inte", { status: 404 });
  const klubb = (await forslagetsUnderlag(f, { namn: "", epost: "" })).klubbar[0];
  // "marke" är klubbens eller den nya kundens märke.
  const kalla = nr === "marke" ? klubb?.marke : (klubb?.varor.find((v) => v.id === nr) ?? (/^\d{1,3}$/.test(nr) ? klubb?.varor[Number(nr)] : null))?.bild;
  const bild = kalla ? await saljbild(kalla, f.companyId, bredden(Number(new URL(req.url).searchParams.get("w")) || 960), klubb?.land).catch((e) => (console.error("forslag/bild", e instanceof Error ? e.message : e), null)) : null;
  if (!bild) return new Response("Hittades inte", { status: 404 });
  return new Response(new Uint8Array(bild.data), { headers: { "Content-Type": `image/${bild.typ}`, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
