import { AI_ETIKETT } from "./etikett";

/**
 * AI-uppgiften som skrivs i filerna (lib/ai/markning.ts), utan server: webbläsaren märker bilderna som sparas ur
 * 3D-vyn med samma uppgift (components/nwg/Produkt3D.tsx).
 */

export const KALLTYP = {
  ai: "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
  komposit: "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia",
} as const;
export type AiTyp = keyof typeof KALLTYP;

/** Samma källtyper som schema.org skriver dem, för sidornas uppgifter till sökmotorer och andra system. */
export const SCHEMA_KALLTYP: Record<AiTyp, string> = {
  ai: "https://schema.org/TrainedAlgorithmicMediaDigitalSource",
  komposit: "https://schema.org/CompositeWithTrainedAlgorithmicMediaDigitalSource",
};

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Uppgiften som XMP. `text` är beskrivningen i klartext; utan den sägs vad källtypen betyder. */
export function aiXmp(typ: AiTyp, text = typ === "ai" ? AI_ETIKETT : "Innehåller en AI-genererad bild"): string {
  return (
    `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:dc="http://purl.org/dc/elements/1.1/" Iptc4xmpExt:DigitalSourceType="${KALLTYP[typ]}">` +
    `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(text)}</rdf:li></rdf:Alt></dc:description>` +
    `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  );
}

// ── PNG i webbläsaren ───────────────────────────────────────────────────────

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** PNG-filen med XMP i, direkt efter bildens huvud. Inte en PNG: oförändrad. */
export function pngMedXmp(png: Uint8Array, xmp: string): Uint8Array {
  const SIGN = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const efter = 8 + 25;
  if (png.length < efter || SIGN.some((v, i) => png[i] !== v)) return png;
  const t = new TextEncoder();
  // iTXt: nyckelordet, okomprimerat, utan språk, och texten som UTF-8.
  const del = new Uint8Array([...t.encode("iTXt"), ...t.encode("XML:com.adobe.xmp"), 0, 0, 0, 0, 0, ...t.encode(xmp)]);
  const ut = new Uint8Array(png.length + del.length + 8);
  const vy = new DataView(ut.buffer);
  ut.set(png.subarray(0, efter), 0);
  vy.setUint32(efter, del.length - 4);
  ut.set(del, efter + 4);
  vy.setUint32(efter + 4 + del.length, crc32(del));
  ut.set(png.subarray(efter), efter + del.length + 8);
  return ut;
}
