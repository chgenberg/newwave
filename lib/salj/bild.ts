import QRCode from "qrcode";
import sharp from "sharp";
import { etikett } from "@/lib/ai/etikettBild";
import { bild as mallbild, hamtaKorning, korningenUtgangen } from "@/lib/bildmallar/korning";
import { nyKlubb, type PocClub, pocClub } from "@/lib/poc/build";
import { aiBild, aiBilderna, crestOf, fetchImage, getDraft, internCtx } from "@/lib/poc/content";
import { aiBildFormat, godkannandenFor } from "@/lib/poc/material";
import { frystKlubb } from "@/lib/register/ritklubb";
import { sprakFor } from "@/lib/sprak";
import type { Filbild } from "./pptx";
import { saljTexter } from "./texter";
import type { Bildkalla } from "./yta";

/**
 * Bilderna i säljmaterialet, hämtade med serverns egen åtkomst. En AI-bild och en bild ur bildmallarna lämnas bara så
 * länge den är godkänd, och den ur bildmallarna bara så länge rätten till fotot gäller: det kontrolleras här, varje gång,
 * och inte bara när sidan byggs. AI-bilderna bär bolagets märkning, och en mockup i ett förslag till en ny kund är märkt
 * som förslag i själva bilden.
 */

/** Klubben, eller den nya kunden som den sparades med förslaget (den finns inte i klubbregistret). */
export async function klubbenFor(id: string, profil?: string): Promise<PocClub | null> {
  if (!profil) return pocClub(id);
  const k = await frystKlubb(id, profil);
  return k ? nyKlubb(k) : null;
}

/** De senaste bilderna ur bildmallarna i minnet: de är fyra tusen bildpunkter breda och tar tid att göra. */
const minne = new Map<string, Promise<Buffer | null>>();
function minns(nyckel: string, gor: () => Promise<Buffer | null>): Promise<Buffer | null> {
  let hit = minne.get(nyckel);
  if (!hit) {
    hit = gor();
    minne.set(nyckel, hit);
    if (minne.size > 40) minne.delete(minne.keys().next().value!);
    hit.then((b) => b ?? minne.delete(nyckel)).catch(() => minne.delete(nyckel));
  }
  return hit;
}

/**
 * Mockupen utan den vita marginalen runt plagget, så att produkten syns stor i sin ram. Bara tom vit yta tas bort, med
 * luft kvar runt om: plagget beskärs aldrig. En bild med en annan botten (halsduken) lämnas som den är.
 */
export async function utanMarginal(bild: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(bild).metadata();
  if (!width || !height) return bild;
  const t = await sharp(bild).flatten({ background: "#FFFFFF" }).trim({ background: "#FFFFFF", threshold: 8 }).toBuffer({ resolveWithObject: true }).catch(() => null);
  if (!t) return bild;
  const luft = Math.round(Math.max(width, height) * 0.03);
  const [left, top] = [Math.max(0, -(t.info.trimOffsetLeft ?? 0) - luft), Math.max(0, -(t.info.trimOffsetTop ?? 0) - luft)];
  const ruta = { left, top, width: Math.min(width - left, t.info.width + luft * 2), height: Math.min(height - top, t.info.height + luft * 2) };
  // En nästan tom bild är ingen produkt: då tas inget bort.
  if (ruta.width < width * 0.1 || ruta.height < height * 0.1) return bild;
  return sharp(bild).extract(ruta).png().toBuffer();
}

/** Mockupen med ordet "Förslag". Det står under plagget, aldrig på det; på en bild med egen botten i hörnet. */
async function somForslag(bild: Buffer, text: string): Promise<Buffer> {
  const { width = 800, height = 800 } = await sharp(bild).metadata();
  const e = await etikett({ text, ikon: false, placering: "i" }, "komposit", Math.max(30, Math.round(Math.max(width, height) * 0.07)), width * 0.94);
  const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(e.w)}" height="${Math.ceil(e.h)}">${e.svg}</svg>`)).png().toBuffer();
  const kant = Math.min(Math.round(Math.max(width, height) * 0.028), Math.max(0, Math.floor((width - e.w) / 2)));
  const horn = await sharp(bild).extract({ left: 0, top: height - 1, width: 1, height: 1 }).flatten({ background: "#FFFFFF" }).removeAlpha().raw().toBuffer();
  const under = horn.every((v) => v >= 250) ? Math.ceil(e.h) + kant : 0;
  return sharp(bild)
    .flatten({ background: "#FFFFFF" })
    .extend({ bottom: under, background: "#FFFFFF" })
    .composite([{ input: png, left: kant, top: Math.max(0, height + under - kant - Math.ceil(e.h)) }])
    .jpeg({ quality: 92 })
    .toBuffer();
}

async function las(b: Bildkalla, companyId: string, sprakAv?: string): Promise<Buffer | null> {
  if (b.k === "qr") return QRCode.toBuffer(b.text, { errorCorrectionLevel: "M", margin: 0, width: 720, color: { dark: "#111111", light: "#FFFFFF" } });
  if (b.k === "marke") {
    const klubb = await klubbenFor(b.klubb, b.profil);
    return klubb ? crestOf(klubb).catch(() => null) : null;
  }
  if (b.k === "mockup") {
    const hel = await fetchImage(b.url, await internCtx());
    const bild = hel && (await utanMarginal(hel));
    return bild && b.forslag ? somForslag(bild, saljTexter(sprakFor(sprakAv)).forslag) : bild;
  }
  if (b.k === "mall") {
    const k = await hamtaKorning(b.run, companyId);
    // Rätten till fotot prövas före minnet: den går ut av sig själv vid midnatt.
    if (k?.resultat.find((r) => r.clubId === b.klubb)?.status !== "godkand" || (await korningenUtgangen(b.run, companyId))) return null;
    return minns(JSON.stringify([companyId, b]), async () => {
      const png = await mallbild(b.run, companyId, b.klubb, "presentation");
      return png ? sharp(png).resize({ width: 1920 }).jpeg({ quality: 86, mozjpeg: true }).toBuffer() : null;
    });
  }
  const utkast = await getDraft(b.utkast, companyId);
  if (!utkast) return null;
  const rad = (await aiBilderna([utkast])).get(utkast.id)?.find((x) => x.url === b.url);
  if (!rad || !(await godkannandenFor([utkast])).godkant.get(utkast.id)?.has(aiBildFormat(rad.kind, rad.produkt.id))) return null;
  return aiBild(utkast, b.url);
}

/** Bilden i rätt storlek (`bredd` i bildpunkter), eller null när den inte finns eller inte längre är godkänd. `land`: kundens, för ordet i ett förslags mockup. */
export async function saljbild(b: Bildkalla, companyId: string, bredd: number, land?: string): Promise<Filbild | null> {
  const bild = await las(b, companyId, land);
  if (!bild) return null;
  const s = sharp(bild).resize({ width: bredd, height: bredd * 2, fit: "inside", withoutEnlargement: true });
  // Märkena och QR-koden behåller sin genomskinlighet och sina skarpa kanter; fotografierna blir JPG.
  const png = b.k === "marke" || b.k === "qr";
  // AI-uppgiften i filen följer med (lib/ai/markning.ts).
  const { data, info } = await (png ? s.png() : s.keepXmp().flatten({ background: "#FFFFFF" }).jpeg({ quality: 86, mozjpeg: true })).toBuffer({ resolveWithObject: true });
  return { data, typ: png ? "png" : "jpeg", w: info.width, h: info.height };
}
