import QRCode from "qrcode";
import sharp from "sharp";
import { etikett } from "@/lib/ai/etikettBild";
import { bild as mallbild, hamtaKorning } from "@/lib/bildmallar/korning";
import { type PocClub, pocClub } from "@/lib/poc/build";
import { aiBild, aiBilderna, crestOf, fetchImage, getDraft, internCtx } from "@/lib/poc/content";
import { aiBildFormat, godkannandenFor } from "@/lib/poc/material";
import { frystKlubb } from "@/lib/register/ritklubb";
import { sprakFor } from "@/lib/sprak";
import type { Filbild } from "./pptx";
import { saljTexter } from "./texter";
import type { Bildkalla } from "./yta";

/**
 * Bilderna i säljmaterialet, hämtade med serverns egen åtkomst. En AI-bild och en bild ur bildmallarna lämnas bara så
 * länge den är godkänd: godkännandet kontrolleras här, varje gång, och inte bara när sidan byggs. AI-bilderna bär
 * bolagets märkning, och en mockup i ett förslag till en ny kund är märkt som förslag i själva bilden.
 */

/** Klubben, eller den nya kunden som den sparades med förslaget (den finns inte i klubbregistret). */
export async function klubbenFor(id: string, profil?: string): Promise<PocClub | null> {
  if (!profil) return pocClub(id);
  const k = await frystKlubb(id, profil);
  return k ? { id, name: k.name, colors: [...k.colors], logo: k.logo ?? "", county: "", municipality: k.ort ?? "", sport: k.sports?.[0] ?? "", registry: false, ...(k.land ? { land: k.land } : {}) } : null;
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

/** Mockupen med ordet "Förslag" i hörnet. */
async function somForslag(bild: Buffer, text: string): Promise<Buffer> {
  const { width = 800, height = 800 } = await sharp(bild).metadata();
  const e = await etikett({ text, ikon: false, placering: "i" }, "komposit", Math.max(24, Math.round(width * 0.052)), width * 0.6);
  const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(e.w)}" height="${Math.ceil(e.h)}">${e.svg}</svg>`)).png().toBuffer();
  const kant = Math.round(width * 0.028);
  return sharp(bild)
    .composite([{ input: png, left: kant, top: Math.max(0, height - kant - Math.ceil(e.h)) }])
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
    const bild = await fetchImage(b.url, await internCtx());
    return bild && b.forslag ? somForslag(bild, saljTexter(sprakFor(sprakAv)).forslag) : bild;
  }
  if (b.k === "mall") {
    const k = await hamtaKorning(b.run, companyId);
    if (k?.resultat.find((r) => r.clubId === b.klubb)?.status !== "godkand") return null;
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
