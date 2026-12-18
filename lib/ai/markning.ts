import sharp from "sharp";
import { AI_ETIKETT } from "./etikett";

export { AI_ETIKETT, AI_ETIKETT_KOMPOSIT } from "./etikett";

/**
 * AI-märkningen (New Waves riktlinjer för AI och EU:s AI-förordning, artikel 50): en bild som AI har gjort, eller som
 * innehåller ett AI-foto, bär det i filen – IPTC:s källtyp i XMP, samma vokabulär som C2PA använder – och visas med
 * etiketten `AI_ETIKETT` där den syns i klubbflödet. Bilderna ur bildmallarna (lib/bildmallar) är riktiga foton och
 * märks inte.
 */

const KALLTYP = {
  ai: "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
  komposit: "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia",
} as const;
export type AiTyp = keyof typeof KALLTYP;

export function aiXmp(typ: AiTyp): string {
  const text = typ === "ai" ? AI_ETIKETT : "Bilden innehåller ett AI-genererat foto";
  return (
    `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:dc="http://purl.org/dc/elements/1.1/" Iptc4xmpExt:DigitalSourceType="${KALLTYP[typ]}">` +
    `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${text}</rdf:li></rdf:Alt></dc:description>` +
    `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  );
}

/** Bilden med märkningen i filen, i samma format (JPEG eller PNG). */
export async function markeraAi(bild: Buffer, typ: AiTyp = "ai"): Promise<Buffer> {
  const s = sharp(bild).withXmp(aiXmp(typ));
  const { format } = await sharp(bild).metadata();
  return format === "png" ? s.png().toBuffer() : s.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}

/** Är bilden märkt som AI (eller som innehållande AI)? */
export async function arAiMarkt(bild: Buffer): Promise<AiTyp | null> {
  const xmp = (await sharp(bild).metadata()).xmp?.toString("utf8") ?? "";
  return xmp.includes(KALLTYP.komposit) ? "komposit" : xmp.includes(KALLTYP.ai) ? "ai" : null;
}
