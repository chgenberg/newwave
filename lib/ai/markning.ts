import sharp from "sharp";
import { type AiTyp, aiXmp, KALLTYP } from "./xmp";

export { AI_ETIKETT, AI_ETIKETT_KOMPOSIT } from "./etikett";
export { type AiTyp, aiXmp, KALLTYP, SCHEMA_KALLTYP } from "./xmp";

/**
 * AI-märkningen i filerna (New Waves riktlinjer för AI och EU:s AI-förordning, artikel 50): en bild som AI har gjort,
 * eller som innehåller en AI-bild, bär det i filens uppgifter – IPTC:s källtyp i XMP, samma vokabulär som C2PA
 * använder. Filmerna bär samma uppgift i en egen del av filen, och texterna i läs-mig-filen, i JSON och på
 * delningssidan. Den synliga märkningen ritas av lib/ai/etikettBild.ts. Bilderna ur bildmallarna (lib/bildmallar) är
 * riktiga foton och märks inte.
 */

/** Bilden med märkningen i filen, i samma format (JPEG eller PNG). */
export async function markeraAi(bild: Buffer, typ: AiTyp = "ai", text?: string): Promise<Buffer> {
  const s = sharp(bild).withXmp(aiXmp(typ, text));
  const { format } = await sharp(bild).metadata();
  return format === "png" ? s.png().toBuffer() : s.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}

const typI = (xmp: string): AiTyp | null => (xmp.includes(KALLTYP.komposit) ? "komposit" : xmp.includes(KALLTYP.ai) ? "ai" : null);

/** Är bilden märkt som AI (eller som innehållande AI)? */
export const arAiMarkt = async (bild: Buffer): Promise<AiTyp | null> => typI((await sharp(bild).metadata()).xmp?.toString("utf8") ?? "");

// ── Filmerna ────────────────────────────────────────────────────────────────

/** Adobes nyckel för XMP i en mp4 (en `uuid`-låda på filens översta nivå). */
const XMP_LADA = Buffer.from("BE7ACFCB97A942E89C71999491E3AFAC", "hex");

/** Lådorna på filens översta nivå, eller null när filen inte är en hel mp4. */
function lador(mp4: Buffer): { typ: string; fran: number; till: number }[] | null {
  const ut: { typ: string; fran: number; till: number }[] = [];
  let at = 0;
  while (at + 8 <= mp4.length) {
    let langd = mp4.readUInt32BE(at);
    if (langd === 1 && at + 16 <= mp4.length) langd = Number(mp4.readBigUInt64BE(at + 8));
    if (langd === 0) langd = mp4.length - at;
    if (langd < 8 || at + langd > mp4.length) return null;
    ut.push({ typ: mp4.toString("latin1", at + 4, at + 8), fran: at, till: at + langd });
    at += langd;
  }
  return at === mp4.length && ut[0]?.typ === "ftyp" ? ut : null;
}

/** Filmens AI-märkning, om den har någon. */
export function filmMarkning(mp4: Buffer): AiTyp | null {
  const lada = lador(mp4)?.find((l) => l.typ === "uuid" && mp4.subarray(l.fran + 8, l.fran + 24).equals(XMP_LADA));
  return lada ? typI(mp4.toString("utf8", lada.fran + 24, lada.till)) : null;
}

/**
 * Filmen med märkningen i filen: XMP i en egen låda sist, där spelare som inte läser den hoppar över den. Bild och ljud
 * rörs inte, så filmen spelas precis som förut. Redan märkt, eller inte en mp4: oförändrad.
 */
export function markeraFilm(mp4: Buffer, typ: AiTyp = "komposit", text = "Filmen innehåller AI-genererade bilder"): Buffer {
  if (!lador(mp4) || filmMarkning(mp4)) return mp4;
  const xmp = Buffer.from(aiXmp(typ, text), "utf8");
  const huvud = Buffer.alloc(8);
  huvud.writeUInt32BE(8 + 16 + xmp.length, 0);
  huvud.write("uuid", 4, "latin1");
  return Buffer.concat([mp4, huvud, XMP_LADA, xmp]);
}
