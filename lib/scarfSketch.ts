import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { generateJson } from "./openai";
import { deltaE, hexToRgb, rgbToHex, type Rgb } from "./scarf";
import { FONT_KEYS, FONT_LABEL, L_MM, W_MM, type FontKey } from "./scarfDesign";
import { LAYOUT, STRIPE_PLACES, groundTitle, tidyLayout, type MarkAt, type StripeDir, type StripePlace } from "./scarfLayout";
import type { ScarfClub, ScarfIdea } from "./scarfRecipes";

/**
 * Läsagenten: en uppladdad skiss av en halsduk blir ett upplägg i motorns byggstenar – bottnen, ränderna, märkets
 * plats och raderna – som receptet Egen skiss stickar. Språkmodellen ser skissen och märket och beskriver vad som
 * syns; färgerna rättas sedan mot skissens egna bildpunkter och mot märkets färger, och måtten rättas av receptet.
 * Det som inte går att återge med byggstenarna sägs rakt ut.
 */

const run = promisify(execFile);

export class SketchError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Skissen som en JPG på högst 1 600 bildpunkter, på vit botten. En PDF läses från första sidan. */
export async function sketchImage(file: Buffer): Promise<Buffer> {
  let image = file;
  if (file.subarray(0, 5).toString("latin1") === "%PDF-") {
    const dir = await mkdtemp(path.join(tmpdir(), "skiss-"));
    try {
      await writeFile(path.join(dir, "skiss.pdf"), file);
      await run("pdftocairo", ["-png", "-scale-to", "1600", "-f", "1", "-l", "1", "-singlefile", path.join(dir, "skiss.pdf"), path.join(dir, "sida")], { timeout: 30_000, maxBuffer: 30_000_000 });
      image = await readFile(path.join(dir, "sida.png"));
    } catch (e) {
      throw new SketchError((e as NodeJS.ErrnoException).code === "ENOENT" ? "PDF-filer går inte att läsa på servern just nu – ladda upp skissen som bild." : "Kunde inte läsa PDF-filen – ladda upp skissen som bild.", (e as NodeJS.ErrnoException).code === "ENOENT" ? 503 : 400);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => null);
    }
  }
  return sharp(image, { limitInputPixels: 60_000_000 })
    .rotate()
    .flatten({ background: "#FFFFFF" })
    .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer()
    .catch(() => {
      throw new SketchError("Kunde inte läsa skissen – prova JPG, PNG eller PDF.");
    });
}

const lum = ([r, g, b]: Rgb) => r * 0.299 + g * 0.587 + b * 0.114;
const chroma = ([r, g, b]: Rgb) => (Math.max(r, g, b) === 0 ? 0 : (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b));
const hue = ([r, g, b]: Rgb) => {
  const [mx, mn] = [Math.max(r, g, b), Math.min(r, g, b)];
  const h = mx === mn ? 0 : mx === r ? ((g - b) / (mx - mn) + 6) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
  return h * 60;
};
/** Vitt och svart skrivs alltid på samma sätt, så att de delar garn med märkets. */
const plain = (hex: string) => {
  const rgb = hexToRgb(hex);
  return lum(rgb) > 238 && chroma(rgb) < 0.08 ? "#FFFFFF" : Math.max(...rgb) < 58 ? "#0A0A0A" : hex.toUpperCase();
};

/** Skissens egna färger efter yta: närliggande nyanser slås ihop, och kantutjämningens blandfärger faller bort. */
export async function sketchColors(jpg: Buffer): Promise<string[]> {
  const { data, info } = await sharp(jpg).resize(240, 240, { fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const buckets = new Map<number, number>();
  for (let i = 0; i < data.length; i += info.channels) {
    const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  const total = data.length / info.channels;
  const clusters: { rgb: Rgb; w: number; hex: string }[] = [];
  for (const [key, n] of [...buckets].sort((a, b) => b[1] - a[1])) {
    const rgb: Rgb = [((key >> 10) & 31) * 8 + 4, ((key >> 5) & 31) * 8 + 4, (key & 31) * 8 + 4];
    const hex = rgbToHex(rgb);
    const c = clusters.find((x) => deltaE(x.hex, hex) < 10);
    if (c) {
      c.rgb = [(c.rgb[0] * c.w + rgb[0] * n) / (c.w + n), (c.rgb[1] * c.w + rgb[1] * n) / (c.w + n), (c.rgb[2] * c.w + rgb[2] * n) / (c.w + n)];
      c.w += n;
    } else clusters.push({ rgb: [...rgb], w: n, hex });
  }
  return clusters.filter((c) => c.w / total >= 0.003).map((c) => plain(rgbToHex(c.rgb.map(Math.round) as Rgb)));
}

type Read = {
  isScarf: boolean;
  summary: string;
  text: string;
  line: string;
  font: FontKey;
  mark: { at: MarkAt | "ingen"; hangs: boolean; same: "ja" | "nej" | "inget"; smallText?: boolean };
  stripes: { dir: StripeDir | "inga"; place: StripePlace; widthPct: number; gapPct: number; firstPct: number };
  variants: { name: string; ground: string; panel: string; ink: string; stripes: string[] }[];
  missing: string[];
};

const HEX = { type: "string" };
const schema = {
  type: "object",
  additionalProperties: false,
  required: ["isScarf", "summary", "text", "line", "font", "mark", "stripes", "variants", "missing"],
  properties: {
    isScarf: { type: "boolean" },
    summary: { type: "string" },
    text: { type: "string" },
    line: { type: "string" },
    font: { type: "string", enum: FONT_KEYS },
    mark: {
      type: "object",
      additionalProperties: false,
      required: ["at", "hangs", "same", "smallText"],
      properties: { at: { type: "string", enum: ["ande", "andar", "mitt", "ingen"] }, hangs: { type: "boolean" }, same: { type: "string", enum: ["ja", "nej", "inget"] }, smallText: { type: "boolean" } },
    },
    stripes: {
      type: "object",
      additionalProperties: false,
      required: ["dir", "place", "widthPct", "gapPct", "firstPct"],
      properties: { dir: { type: "string", enum: ["langs", "tvars", "inga"] }, place: { type: "string", enum: ["kant", "mitt", "bada", "hela", "andar"] }, widthPct: { type: "number" }, gapPct: { type: "number" }, firstPct: { type: "number" } },
    },
    variants: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "ground", "panel", "ink", "stripes"],
        properties: { name: { type: "string" }, ground: HEX, panel: HEX, ink: HEX, stripes: { type: "array", items: HEX } },
      },
    },
    missing: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `Du är läsagenten i en stickmotor för halsdukar. Du får en skiss av en stickad halsduk (första bilden) och, om det finns, beställarens märke (andra bilden). Beskriv skissen med motorns byggstenar, så att motorn kan sticka samma halsduk. Du hittar inte på något: det som inte syns i skissen anges inte, och det som byggstenarna inte kan återge skriver du i missing.

Halsduken är 130 cm lång och 18 cm bred, stickad som en tub, med fransar i ändarna.

Byggstenarna:
- Botten: en färg över hela halsduken.
- Ränder (stripes). dir: "langs" = ränder som löper längs halsdukens längd, "tvars" = ränder tvärs över halsduken, "inga" = inga ränder.
  place för längsränder: "kant" = samlade närmare ena långsidan, "mitt" = samlade mitt på bredden, "bada" = samma ränder vid båda långsidorna, speglade. place för tvärränder: "hela" = upprepade över hela halsduken, "andar" = en grupp i varje ände.
  widthPct = en rands bredd, gapPct = bottnen mellan två ränder, firstPct = avståndet från långsidan till den första randen (för "kant" och "bada", annars 0). Längsränder mäts i procent av halsdukens bredd, tvärränder i procent av halsdukens längd. Mät noga i skissen: jämför randens bredd med hela halsdukens bredd där den syns rakt framifrån.
- Märke (mark). at: "ande" = i ena änden, "andar" = i båda ändar, "mitt" = mitt på halsduken, "ingen" = inget märke. hangs: true om märket står rätt när halsduken hänger rakt ned, false om det står rätt när halsduken ligger vågrätt. same: "ja" om märket i skissen är samma märke som i den andra bilden, "nej" om det är ett annat, "inget" om skissen saknar märke eller ingen andra bild finns. smallText: true om märket i den andra bilden har text som blir för liten att sticka – märket stickas högst 15 cm och 100 maskor brett och en bokstav behöver minst 7 maskor på höjden, så text som är lägre än ungefär 7 procent av märkets bredd går inte att läsa. Annars false.
- text: text längs halsduken som inte hör till märket, till exempel ett namn. Högst ${LAYOUT.text} tecken, versaler. Tom om ingen.
- line: en kort rad vid märket som inte hör till märket, till exempel ett årtal. Högst ${LAYOUT.line} tecken. Tom om ingen.
- font: typsnittet som liknar skissens text mest:
${FONT_KEYS.map((k) => `  ${k}: ${FONT_LABEL[k]}`).join("\n")}
Text som ingår i själva märket skrivs aldrig av: märket stickas från sin egen fil.

Färgställningar (variants): visar skissen samma halsduk i flera färger anger du varje färgställning för sig, högst tre, i skissens ordning från vänster. Annars en enda. För varje:
- name: kort svenskt namn efter bottnen, till exempel "Vit botten" eller "Marinblå botten".
- ground: bottnens färg. panel: färgen på fältet bakom märket – samma som bottnen om märket står direkt på bottnen. ink: färgen på text och line.
- stripes: varje rands färg, en per rand. Längsränder anges från vänster när halsduken hänger med märkets ände nedåt; ligger halsduken vågrätt i skissen vrider du den i tanken så. Tvärränder anges från änden. För "bada" anges ränderna vid ena långsidan, utifrån och in. För "hela" anges färgerna som upprepas.
Färger skrivs som #RRGGBB, så nära skissens färg som möjligt.

missing: korta punkter på svenska om sådant i skissen som byggstenarna inte kan återge – till exempel mönster, ikoner, flera olika textrader, toningar, ränder med olika bredd eller diagonala ränder. Tom lista om allt går att återge. Nämn inte fransar, skuggor, veck eller perspektiv.
summary: en mening på svenska om vad skissen visar.
isScarf: false om bilden inte föreställer en halsduk.`;

/** Språkmodellen läser skissen. `crest` är märket som ska stickas, så att modellen vet vilken text som hör till det. */
export async function readSketch(jpg: Buffer, crest: Buffer | null): Promise<Read> {
  const mark = crest ? await sharp(crest).flatten({ background: "#FFFFFF" }).resize(500, 500, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer().catch(() => null) : null;
  return generateJson<Read>({
    system: SYSTEM,
    user: mark ? "Första bilden är skissen. Andra bilden är beställarens märke." : "Bilden är skissen. Något märke finns inte uppladdat.",
    schemaName: "scarf_sketch",
    schema,
    images: mark ? [jpg, mark] : [jpg],
  });
}

/** Skissens färger blir märkets egna där de är samma färg: varje färg i skissen får högst ett av märkets garn. */
function brandMatch(colors: string[], brand: string[]): Map<string, string> {
  const ok = (a: string, b: string) => {
    const d = deltaE(a, b);
    const [ra, rb] = [hexToRgb(a), hexToRgb(b)];
    const turn = Math.abs(hue(ra) - hue(rb));
    // Samma kulör i en annan ton (marinblått i skissen, märkets blå) räknas som samma färg.
    return d < 22 || (d < 50 && chroma(ra) > 0.3 && chroma(rb) > 0.3 && Math.min(turn, 360 - turn) < 30);
  };
  let best: { cost: number; pairs: [string, string][] } = { cost: Infinity, pairs: [] };
  const walk = (i: number, used: Set<string>, cost: number, pairs: [string, string][]) => {
    if (cost >= best.cost) return;
    if (i === colors.length) return void (best = { cost, pairs: [...pairs] });
    for (const b of brand) {
      if (used.has(b) || !ok(colors[i], b)) continue;
      used.add(b);
      pairs.push([colors[i], b]);
      walk(i + 1, used, cost + deltaE(colors[i], b), pairs);
      pairs.pop();
      used.delete(b);
    }
    walk(i + 1, used, cost + 60, pairs);
  };
  walk(0, new Set(), 0, []);
  return new Map(best.pairs);
}

export type SketchResult = { ideas: ScarfIdea[]; missing: string[]; summary: string };

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().toLocaleUpperCase("sv-SE").slice(0, max).trim();

/** Det lästa blir färdiga idéer med receptet Egen skiss: en per färgställning, högst tre. */
export function sketchIdeas(club: Pick<ScarfClub, "crestColors" | "palette">, read: Read, seen: string[], signal: string): SketchResult {
  const missing = read.missing.map((m) => m.replace(/\s+/g, " ").trim().replace(/[.;]+$/, "")).filter(Boolean).slice(0, 6);
  if (read.variants.length > 3) missing.push("Skissen visar fler än tre färgställningar – de tre första är med");
  if (read.mark.at !== "ingen" && read.mark.same === "nej") missing.push("Märket i skissen är ett annat än det valda – välj eller ladda upp rätt märke under Klubb");
  if (read.mark.at !== "ingen" && read.mark.smallText) missing.push("Den minsta texten inne i märket blir för liten för att läsas i stickningen");
  const text = clean(read.text, LAYOUT.text);
  const line = clean(read.line, LAYOUT.line);
  if (read.text.trim().length > LAYOUT.text) missing.push(`Texten är kortad till ${LAYOUT.text} tecken`);
  const brand = [...new Set([...club.crestColors, ...club.palette.map((c) => c.hex), "#FFFFFF", "#0A0A0A"].map((h) => plain(h.toUpperCase())))];
  const dir = read.stripes.dir;
  const along = dir === "tvars" ? L_MM : W_MM;
  const mm = (pct: number) => Math.round((Math.max(0, pct) / 100) * along);

  const ideas = read.variants.slice(0, 3).map((v, n): ScarfIdea => {
    // Först till skissens egen färg på den platsen (modellen ser ungefär rätt), sedan till märkets garn där det är samma färg.
    const own = (hex: string) => {
      const h = plain(/^#[0-9A-Fa-f]{6}$/.test(hex.trim()) ? hex.trim() : "#FFFFFF");
      const near = [...seen].sort((a, b) => deltaE(a, h) - deltaE(b, h))[0];
      return near && deltaE(near, h) <= 30 ? near : h;
    };
    const raw = { ground: own(v.ground), panel: own(v.panel), ink: own(v.ink), stripes: v.stripes.map(own) };
    const match = brandMatch([...new Set([raw.ground, raw.panel, ...raw.stripes, raw.ink])], brand);
    const yarn = (h: string) => match.get(h) ?? h;
    const ground = yarn(raw.ground);
    if (raw.stripes.length > LAYOUT.colors && n === 0) missing.push(`Fler än ${LAYOUT.colors} ränder – de ${LAYOUT.colors} första är med`);
    const layout = tidyLayout({
      stripes: dir === "inga" || !raw.stripes.length ? null : { dir, place: STRIPE_PLACES[dir].includes(read.stripes.place) ? read.stripes.place : STRIPE_PLACES[dir][0], colors: raw.stripes.map(yarn), mm: mm(read.stripes.widthPct), gap: mm(read.stripes.gapPct), first: mm(read.stripes.firstPct) },
      mark: read.mark.at === "ingen" ? null : { at: read.mark.at, panel: yarn(raw.panel), hangs: read.mark.hangs },
    });
    return {
      id: `skiss-${n + 1}-${ground.slice(1).toLowerCase()}`,
      // Namnet sätts efter garnet bottnen fick, inte efter modellens ord för färgen: då stämmer det med stickfilen.
      title: groundTitle(ground),
      why: `Läst ur skissen: ${read.summary.replace(/\s+/g, " ").trim()}`.slice(0, 400),
      signal,
      recipe: "skiss",
      front: { main: text, sub: line },
      back: { main: "", sub: "" },
      font: FONT_KEYS.includes(read.font) ? read.font : "block",
      colors: { ground, ink: yarn(raw.ink), accent: layout.stripes?.colors.find((c) => c !== ground) ?? yarn(raw.ink) },
      icon: null,
      art: null,
      number: "",
      roster: [],
      layout,
    };
  });
  // Två färgställningar med samma namn får sitt nummer, så att korten går att skilja åt.
  ideas.forEach((idea, i) => {
    if (ideas.some((o, j) => j !== i && o.title === idea.title)) idea.title = `${idea.title} ${i + 1}`.slice(0, 60);
  });
  return { ideas, missing: [...new Set(missing)], summary: read.summary.replace(/\s+/g, " ").trim() };
}
