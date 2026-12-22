import { medAi } from "@/lib/ai/logg";
import { aiSparat } from "@/lib/ai/sammanhang";
import sharp from "sharp";
import { generateJson, hasOpenAIKey, TEXT_MODEL } from "@/lib/openai";
import { query, tx } from "@/lib/poc/db";
import { iBild } from "./bas";
import { nwgFoto } from "./foto";
import { nwgPlagg } from "./sortiment";
import type { NwgZon } from "./types";
import { nwgSnoren } from "./snoren";

/**
 * Bildgranskaren: en bildmodell tittar på en tryckyta inritad på New Waves eget foto – i just den färgen – och bedömer
 * om ytan täcker eller nuddar något den inte får: snöre, dragkedja, knappslå, krage, huva, ficka, mudd eller söm.
 * Måtten (ytan mot hindren i lib/nwg/plagg.json) är den första kontrollen; det här är den andra, och den som fångar
 * det måtten missar – snörena hänger olika på varje foto.
 *
 * Hela ytan granskas, inte varje klubbs tryck: ligger ytan fri gör varje tryck i den det också. Svaret sparas per
 * plagg, färg och yta, så modellen anropas en gång per kombination och aldrig per klubb.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nwg_granskningar (
  nyckel text PRIMARY KEY,
  nr text NOT NULL,
  fargkod text NOT NULL,
  zon text NOT NULL,
  godkand boolean NOT NULL,
  hinder jsonb NOT NULL DEFAULT '[]',
  utanfor boolean NOT NULL DEFAULT false,
  motivering text NOT NULL DEFAULT '',
  modell text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Anropet står också i AI-loggen (lib/ai/loggSchema.ts). Äldre rader gör det inte, och visas där som härledda.
ALTER TABLE nwg_granskningar ADD COLUMN IF NOT EXISTS i_ai_loggen boolean NOT NULL DEFAULT false;
`;
const g = globalThis as unknown as { nwgGranskaSchema?: { sql: string; ready: Promise<void> } };
/** Tabellen finns och har sina kolumner. */
export function granskningarFinns(): Promise<void> {
  if (g.nwgGranskaSchema?.sql !== SCHEMA) {
    const run = tx(async (db) => {
      await query("SELECT pg_advisory_xact_lock(4711021)", [], db);
      await query(SCHEMA, [], db);
    });
    g.nwgGranskaSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.nwgGranskaSchema?.ready === run) g.nwgGranskaSchema = undefined;
    });
  }
  return g.nwgGranskaSchema!.ready;
}

export type Granskning = { godkand: boolean; hinder: string[]; utanfor: boolean; motivering: string };

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["hinder", "utanforKroppen", "godkand", "motivering"],
  properties: {
    hinder: { type: "array", items: { type: "string", enum: ["snöre", "dragkedja", "knappslå", "krage", "huva", "ficka", "mudd", "söm"] }, description: "Det tryckrutan täcker eller nuddar. Tom lista om inget." },
    utanforKroppen: { type: "boolean", description: "Rutan går utanför plaggets kropp: ut på en ärm, över kanten eller utanför plagget." },
    godkand: { type: "boolean" },
    motivering: { type: "string", description: "En mening på svenska." },
  },
};

const SYSTEM = `Du granskar var ett tryck placeras på ett plagg, åt ett tryckeri. Du får tre bilder av samma plagg (mörka plagg är ljusade så att detaljerna syns):
1. Hela plagget med tryckrutan inritad: en gul, halvgenomskinlig ruta med rosa kant.
2. En närbild av rutan med omgivning.
3. Samma närbild utan rutan, så att du ser vad som ligger under.
Rutan visar hela trycket: inget av trycket hamnar utanför den.

Godkänn bara om hela rutan ligger på slätt tyg på en och samma del av plagget. Underkänn om rutan täcker eller nuddar något av det här:
- snöre (också snörets ände), dragkedja, knappar eller knappslå
- krage, huvans kant eller huvans öppning
- fickans kant eller fickans öppning (en ruta som ligger helt ovanför fickan är godkänd)
- mudd i ärmslut eller nederkant
- en söm mellan två delar av plagget, till exempel ärmsömmen vid axeln eller armhålan
Underkänn också om rutan går ut på en ärm eller utanför plagget. Ett veck i tyget är inget hinder.
Var noga i närbilden: titta längs hela rutans kant. Är du osäker på om rutan nuddar ett hinder, underkänn och säg vad du ser.`;

/**
 * För en yta som huvans snören hänger över (brösttrycket på en hoodie): plagget trycks med snörena undanlagda, och i
 * bilden ligger de ovanpå trycket (lib/nwg/snoren.ts). Snörena är då inget hinder – allt annat gäller som vanligt.
 */
const SYSTEM_SNOREN = SYSTEM.replace("- snöre (också snörets ände), dragkedja, knappar eller knappslå", "- dragkedja, knappar eller knappslå").replace(
  "Underkänn också om rutan går ut på en ärm",
  "Huvans snören får hänga över rutan: plagget trycks med snörena undanlagda, och i bilden ligger de ovanpå trycket. Snören och snörändar är alltså inget hinder här, och ska inte stå i listan över hinder.\nUnderkänn också om rutan går ut på en ärm",
);

/**
 * För ärmens yta: där ska trycket ligga på ärmen, så regeln om att rutan inte får gå ut på en ärm gäller omvänt –
 * rutan får inte lämna ärmen.
 */
const SYSTEM_ARM = `Du granskar var ett tryck placeras på ärmen av ett plagg, åt ett tryckeri. Du får tre bilder av samma plagg, sett från sidan (mörka plagg är ljusade så att detaljerna syns):
1. Hela plagget med tryckrutan inritad: en gul, halvgenomskinlig ruta med rosa kant.
2. En närbild av rutan med omgivning.
3. Samma närbild utan rutan, så att du ser vad som ligger under.
Rutan visar hela trycket: inget av trycket hamnar utanför den.

Trycket ska sitta på ärmen. Godkänn bara om hela rutan ligger på ärmens släta tyg. Underkänn om rutan täcker eller nuddar något av det här:
- sömmen där ärmen sitter fast i plagget, vid axeln eller armhålan
- mudd eller fåll i ärmslutet
- huva, krage, dragkedja, snöre eller ficka
Underkänn också om rutan går utanför ärmen: in på plaggets bål, över ärmens kant eller utanför plagget. Sätt då utanforKroppen till sant. Ett veck i tyget är inget hinder.
Var noga i närbilden: titta längs hela rutans kant. Är du osäker på om rutan nuddar ett hinder, underkänn och säg vad du ser.`;

const W = 1000;

/** De tre bilderna till granskaren: hela plagget med rutan, närbilden med och utan. Mörka plagg ljusas. */
async function bilder(foto: Buffer, ruta: { x: number; y: number; w: number; h: number }, mork: boolean) {
  const bas = await (mork ? sharp(foto).resize(W).linear(4.2, 8) : sharp(foto).resize(W)).jpeg({ quality: 86 }).toBuffer();
  const H = (await sharp(bas).metadata()).height ?? W;
  const r = { x: ruta.x * W, y: ruta.y * H, w: ruta.w * W, h: ruta.h * H };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="rgba(255,212,0,0.45)" stroke="#FF2D92" stroke-width="3"/></svg>`;
  const med = await sharp(bas).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 86 }).toBuffer();
  const pad = Math.max(r.w, r.h) * 0.6 + 40;
  const left = Math.max(0, Math.round(r.x - pad));
  const top = Math.max(0, Math.round(r.y - pad));
  const c = { left, top, width: Math.min(W - left, Math.round(r.w + 2 * pad)), height: Math.min(H - top, Math.round(r.h + 2 * pad)) };
  const nara = (b: Buffer) => sharp(b).extract(c).resize(900, 900, { fit: "inside" }).jpeg({ quality: 88 }).toBuffer();
  return [med, await nara(med), await nara(bas)];
}

const morkHex = (hex: string) => {
  const [r, gg, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * gg + 0.0722 * b < 90;
};

/** Går granskaren att köra här? Den behöver modellnyckeln och är avstängd med NWG_GRANSKA=0. */
export const granskarenPa = (bolag?: string | null) => hasOpenAIKey("granskning", bolag) && process.env.NWG_GRANSKA !== "0";

/** Beskedets nyckel: plagget, färgen, ytan och modellen. */
export function granskningsnyckel(nr: string, fargkod: string, zon: NwgZon): string {
  const snorenOver = Boolean(zon.snorenOvanpa && nwgSnoren(nr, fargkod));
  // New Waves egen yta för bröstmärket ("vanster-rek") är samma ruta som "vanster" var före det högre taket: beskeden
  // som redan finns för den gäller.
  return `${nr}|${fargkod}|${zon.id.replace(/-rek$/, "")}|${[zon.x, zon.y, zon.w, zon.h].map((v) => v.toFixed(3)).join(",")}|${TEXT_MODEL}${snorenOver ? "|snoren" : ""}${zon.id.startsWith("arm") ? "|arm" : ""}`;
}

/**
 * Bildgranskarens besked om ytan på plagget i färgen. Sparat besked återanvänds. Null när granskaren inte går att
 * köra (ingen nyckel, avstängd, fotot saknas) eller anropet misslyckas – då gäller måtten och ytans grundgranskning.
 */
export async function granskaZon(nr: string, fargkod: string, zon: NwgZon): Promise<(Granskning & { sparad: boolean }) | null> {
  // Snörena får bara hänga över ytan där de är uppletade i färgens foto – annars går de inte att lägga tillbaka
  // ovanpå trycket i bilden, och då gäller den vanliga regeln.
  const snorenOver = Boolean(zon.snorenOvanpa && nwgSnoren(nr, fargkod));
  const arm = zon.id.startsWith("arm");
  const nyckel = granskningsnyckel(nr, fargkod, zon);
  await granskningarFinns();
  const [hit] = await query("SELECT * FROM nwg_granskningar WHERE nyckel = $1", [nyckel]);
  // Beskedet som AI redan gett räknas som använt igen, i sammanhang där det avgör något (lib/ai/sammanhang.ts).
  if (hit) aiSparat("granskning", String(hit.modell));
  if (hit) return { godkand: Boolean(hit.godkand), hinder: (hit.hinder as string[]) ?? [], utanfor: Boolean(hit.utanfor), motivering: String(hit.motivering), sparad: true };
  if (!granskarenPa()) return null;
  const plagg = nwgPlagg(nr);
  const vald = plagg?.farger.find((f) => f.kod === fargkod);
  const bild = vald?.bilder[zon.vy];
  if (!plagg || !vald || !bild) return null;
  const foto = await nwgFoto(nr, fargkod, zon.vy);
  if (!foto) return null;
  try {
    const underlag = await bilder(foto, iBild(zon, bild.ruta), morkHex(vald.hex));
    // Raden i AI-loggen säger vad som granskades.
    const svar = await medAi({ detalj: { plagg: nr, farg: fargkod, yta: zon.id } }, () =>
      generateJson<{ hinder: string[]; utanforKroppen: boolean; godkand: boolean; motivering: string }>({
        ai: "granskning",
        system: arm ? SYSTEM_ARM : snorenOver ? SYSTEM_SNOREN : SYSTEM,
        user: `Plagg: ${plagg.namn}, ${vald.namn}, sett ${zon.vy === "fram" ? "framifrån" : zon.vy === "bak" ? "bakifrån" : "från sidan"}. Ytan: ${zon.yta.toLowerCase()}${zon.breddCm ? `, ${zon.breddCm} × ${zon.hojdCm} cm` : ""}. Är placeringen godkänd?`,
        schemaName: "placering",
        schema: JSON_SCHEMA,
        images: underlag,
      }),
    );
    const res: Granskning = { godkand: svar.godkand, hinder: svar.hinder ?? [], utanfor: Boolean(svar.utanforKroppen), motivering: svar.motivering ?? "" };
    await query(
      `INSERT INTO nwg_granskningar (nyckel, nr, fargkod, zon, godkand, hinder, utanfor, motivering, modell, i_ai_loggen) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, true) ON CONFLICT (nyckel) DO NOTHING`,
      [nyckel, nr, fargkod, zon.id, res.godkand, JSON.stringify(res.hinder), res.utanfor, res.motivering, TEXT_MODEL],
    );
    console.info(`nwg/granska ${nr} ${fargkod} ${zon.id}: ${res.godkand ? "godkänd" : `stoppad (${[...res.hinder, ...(res.utanfor ? ["utanför kroppen"] : [])].join(", ") || "utan angivet hinder"})`}`);
    return { ...res, sparad: false };
  } catch (e) {
    console.error(`nwg/granska ${nr} ${fargkod} ${zon.id}: anropet misslyckades`, e instanceof Error ? e.message : e);
    return null;
  }
}
