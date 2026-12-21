import sharp from "sharp";
import { deltaE2000, hexToLab, type Lab, nearestPantone } from "@/lib/pantone";

/**
 * Färgerna i ett tryck: hex och närmaste PMS, i storleksordning. De räknas på det färdiga motivet, så listan stämmer
 * med tryckfilen också när klubbens märke har egna färger. Wordmarkets fasta färger läses ur vektorn och används
 * exakt; kantutjämningens mellanfärger räknas inte.
 *
 * Trycket är fyrfärg (DTF). PMS-koden är en referens för den som blandar eller jämför, inte en egen tryckfärg.
 */

export type Tryckfarg = { hex: string; /** T.ex. "PMS 186 C". Vitt har ingen PMS-kod och heter "Vit". */ pms: string; /** Skillnaden mot PMS-färgen (ΔE2000). */ avvikelse: number; /** Andel av motivets yta, 0–1. */ andel: number };

/** Färger som ligger närmare varandra än så här är samma färg i listan. */
const SAMMA = 6;
/** En färg som täcker mindre än så här av motivet är inte med. */
const MINST = 0.01;
const HOGST = 8;
const SIDA = 700;

const tillHex = (v: number) => `#${v.toString(16).padStart(6, "0").toUpperCase()}`;

/** "PANTONE 186 C" som "PMS 186 C". */
export function pmsNamn(hex: string): { pms: string; avvikelse: number } {
  const [L, a, b] = hexToLab(hex);
  if (L > 97 && Math.hypot(a, b) < 2) return { pms: "Vit", avvikelse: 0 };
  const p = nearestPantone(hex);
  return { pms: p.code.replace(/^PANTONE /, "PMS "), avvikelse: Math.round(p.deltaE * 10) / 10 };
}

export async function tryckfarger(png: Buffer, svg?: string): Promise<Tryckfarg[]> {
  const { data, info } = await sharp(png).resize(SIDA, SIDA, { fit: "inside", withoutEnlargement: true, kernel: "nearest" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const farg = new Int32Array(W * H).fill(-1);
  let synliga = 0;
  for (let i = 0; i < W * H; i++)
    if (data[i * 4 + 3] >= 200) {
      farg[i] = (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2];
      synliga++;
    }
  if (!synliga) return [];
  // En yta: punkten har samma färg som någon granne på båda ledderna. Kanternas mellanfärger faller bort.
  const nara = (a: number, b: number) => b >= 0 && Math.abs((a >> 16) - (b >> 16)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255)) <= 12;
  const antal = new Map<number, number>();
  let raknade = 0;
  const rakna = (i: number) => {
    antal.set(farg[i], (antal.get(farg[i]) ?? 0) + 1);
    raknade++;
  };
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (farg[i] >= 0 && (nara(farg[i], farg[i - 1]) || nara(farg[i], farg[i + 1])) && (nara(farg[i], farg[i - W]) || nara(farg[i], farg[i + W]))) rakna(i);
    }
  // Ett fotografi eller ett mycket tunt motiv har inga jämna ytor: då räknas alla punkter.
  if (raknade < synliga * 0.05) for (let i = 0; i < W * H; i++) if (farg[i] >= 0) rakna(i);

  const fasta = new Set([...(svg ?? "").replace(/<image\b[^>]*>/g, "").matchAll(/(?:fill|stroke|stop-color)\s*[=:]\s*"?\s*(#[0-9A-Fa-f]{6})\b/g)].map((m) => m[1].toUpperCase()));
  const grupper: { hex: string; lab: Lab; antal: number }[] = [...fasta].map((hex) => ({ hex, lab: hexToLab(hex), antal: 0 }));
  for (const [v, n] of [...antal].sort((a, b) => b[1] - a[1])) {
    const hex = tillHex(v);
    const lab = hexToLab(hex);
    let bast: (typeof grupper)[number] | null = null;
    let minst = SAMMA;
    for (const g of grupper) {
      const d = deltaE2000(lab, g.lab);
      if (d < minst) [minst, bast] = [d, g];
    }
    if (bast) bast.antal += n;
    // Så många grupper räcker: det som inte ryms är enstaka punkter i ett foto.
    else if (grupper.length < 60) grupper.push({ hex, lab, antal: n });
  }
  const summa = [...antal.values()].reduce((a, b) => a + b, 0);
  return grupper
    .filter((g) => g.antal / summa >= MINST)
    .sort((a, b) => b.antal - a.antal)
    .slice(0, HOGST)
    .map((g) => ({ hex: g.hex, ...pmsNamn(g.hex), andel: Math.round((g.antal / summa) * 1000) / 1000 }));
}

/** Som de skrivs i ett underlag: "#1B2A5C (PMS 2757 C), #FFFFFF (Vit)". */
export const fargtext = (f: Pick<Tryckfarg, "hex" | "pms">[]) => f.map((x) => `${x.hex} (${x.pms})`).join(", ");
