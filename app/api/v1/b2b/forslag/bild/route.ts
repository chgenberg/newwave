import sharp from "sharp";
import { insynFor } from "@/lib/b2b/insyn";
import { lasFoto } from "@/lib/egna/foto";
import { farNyKund, hamtaNyKund } from "@/lib/forslag/nykund";
import { garnvalet } from "@/lib/halsduk/paket";
import { kravFran } from "@/lib/konto/atkomst";
import { anvandarensTillatna } from "@/lib/konto/repo";
import { wordmarkFile } from "@/lib/newwave/wordmark/serve";
import { parseWordmarkQuery } from "@/lib/newwave/wordmark/spec";
import { bolagetsMall } from "@/lib/newwave/wordmark/store";
import { clubArtwork, designArt, nyKlubb, pocClub, scarfPreviewUrl } from "@/lib/poc/build";
import { fetchImage, internCtx } from "@/lib/poc/content";
import { designensBolag, getDesign } from "@/lib/poc/store";
import { aktuellKlubb, fryst as frys, frystKlubb } from "@/lib/register/ritklubb";
import { SALJER } from "@/lib/salj/atkomst";

/** Inget wordmark heter så: halsduken blir den klassiska, som i valet utan färgpaket, men i paketets garner. */
const KLASSISK = { template: "utan-wordmark" };

/**
 * Bilderna i valet av designer och plagg till ett förslag: `?mall=` eller `?design=` i kundens färger (`klubb=` eller
 * `kund=`), `?halsduk=1` för en stickad produkt, eller `?foto=` av en av
 * bolagets egna produkter. Bara för den som gör förslag, och bara egna klubbar och kunder.
 */
export async function GET(req: Request) {
  const v = await kravFran(req, SALJER, "Du har inte rätt att göra förslag.");
  if (v instanceof Response) return v;
  const q = new URL(req.url).searchParams;
  const svar = (data: Uint8Array | Buffer, typ: string, spara = "max-age=3600") => new Response(new Uint8Array(data), { headers: { "Content-Type": typ, "Cache-Control": `private, ${spara}`, "X-Content-Type-Options": "nosniff", Vary: "Cookie" } });
  const nej = () => Response.json({ error: "Bilden finns inte." }, { status: 404 });
  if (q.get("foto")) {
    const f = await lasFoto(q.get("foto")!);
    return f && f.companyId === v.companyId ? svar(await sharp(f.data).resize(480, 480, { fit: "inside" }).jpeg({ quality: 86 }).toBuffer(), "image/jpeg") : nej();
  }
  const kund = q.get("kund") ? await hamtaNyKund(q.get("kund")!, v.companyId) : null;
  const klubb = q.get("klubb") ?? "";
  if (q.get("kund") ? !kund || !farNyKund(kund, await insynFor(v)) : !(await anvandarensTillatna(v, [klubb])).length) return nej();
  const id = kund?.id ?? klubb;
  if (q.get("mall")) {
    if (!(await bolagetsMall(q.get("mall")!, v.companyId))) return nej();
    const w = parseWordmarkQuery(new URLSearchParams({ t: q.get("mall")!, c: id, s: "480", v: "light", pf: kund?.profil ?? "nu" }));
    const fil = w ? await wordmarkFile(w) : null;
    return fil ? svar(fil.data, fil.type) : nej();
  }
  if (q.get("halsduk")) {
    // Samma garner och samma klubb som mockupen (lib/poc/build.ts `clubProductDrafts`): bolagets valda färgpaket, och
    // klubben som registret har den nu. Bytes paketet ska bilden bytas med: den sparas inte i webbläsaren.
    const [garn, nu] = await Promise.all([garnvalet(v.companyId), kund ? null : aktuellKlubb(id)]);
    const profil = kund ? (kund.profil ?? undefined) : nu?.andrat.length ? await frys(nu.klubb) : undefined;
    const adress = scarfPreviewUrl(id, 480, garn?.paket ? KLASSISK : undefined, undefined, profil, garn?.paket ? { paket: garn.paket } : undefined);
    const bild = await fetchImage(adress, await internCtx()).catch(() => null);
    return bild ? svar(bild, bild[0] === 0x89 ? "image/png" : "image/jpeg", "no-cache") : nej();
  }
  const did = q.get("design") ?? "";
  if (!did || (await designensBolag(did)) !== v.companyId) return nej();
  const design = await getDesign(did, v.companyId);
  const art = design ? await designArt(design) : null;
  const fryst = kund?.profil ? await frystKlubb(kund.id, kund.profil) : null;
  const k = fryst ? nyKlubb(fryst) : await pocClub(id);
  return art && k ? svar(await clubArtwork(art, k, "#FFFFFF", 480), "image/png") : nej();
}
