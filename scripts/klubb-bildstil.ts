// Klubbarnas bildstil (Christopher 7 december 2026): för varje klubb i registret läses klubbens webbplats – bilderna
// och färgerna – och en kort stilprompt skrivs (ljus, färgton, klubbfärgerna som inslag i miljön, stämning).
// Klubbflödets miljöbilder följer den, i sportens egen arena (lib/scarfScene.ts, `exakt`). Platsen följer alltid sporten.
//
// Utan flagga räknas stilen ut ur bilderna med kod – gratis (lib/newwave/clubStyleCalc.ts). Med --ai skriver
// bildmodellen den i stället; det kostar ett modellanrop per klubb och körs bara när någon uttryckligen ber om det.
//
//   JITI_ALIAS='{"@/":"<repo>/"}' node node_modules/.bin/jiti scripts/klubb-bildstil.ts [--max N] [--klubb id,id] [--om] [--ai]
//
// Resultatet skrivs till klubbregistrets mapp (bildstil.json bredvid vektor.json) och följer med när registret
// publiceras. Klubbar som redan har en stil hoppas över (--om gör om dem), så en avbruten körning fortsätter.
import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { BILDSTIL_FIL, type Bildstil } from "@/lib/newwave/clubStyle";
import { matBilder, sportUrNamn, stilText } from "@/lib/newwave/clubStyleCalc";
import { CLUBS_DIR, type ClubItem } from "@/lib/newwave/clubRegistry";
import { openai, TEXT_MODEL } from "@/lib/openai";

try {
  process.loadEnvFile(".env.local");
} catch {}

const args = process.argv.slice(2);
const flagga = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const MAX = Number(flagga("max") ?? Infinity);
const VALDA = flagga("klubb")?.split(",");
const OM = args.includes("--om");
const AI = args.includes("--ai");
const SAMTIDIGT = AI ? 12 : 16;
const UA = "Mozilla/5.0 (compatible; NextWaveKlubbregister/1.0; +https://nextwave.se)";
const UT = path.join(CLUBS_DIR, BILDSTIL_FIL);
const logg = (s: string) => console.log(`${new Date().toLocaleTimeString("sv-SE")} ${s}`);

/** Sporterna modellen får gissa på när registret saknar sport (samma namn som registret använder). */
const SPORTER = ["Fotboll", "Innebandy", "Ridsport", "Ishockey", "Handboll", "Orientering", "Sportskytte", "Friidrott", "Skidor", "Bowling", "Golf", "Gymnastik", "Bordtennis", "Tennis", "Simning", "Bandy", "Motorcykel", "Brottning", "Bilsport", "Basket", "Konståkning", "Boule", "Badminton", "Cykel", "Vollyboll", "Bågskytte", "Danssport", "Budo", "Flygsport", "Judo", "Segling", "Kanot", "Boxning", "Rodd", "Karate", "Amerikansk fotboll", "Rugby", "Cheerleading", "Curling", "Fäktning", "Taekwondo", "Padel", "Klättring"];

/**
 * Högst två samtidiga anrop per sajt (fyra mot bildservrar): många klubbar ligger hos samma plattform (svenskalag,
 * laget.se, sportadmin), och de ska inte få fler anrop åt gången än en besökare som klickar runt.
 */
const pagar = new Map<string, number>();
const vantar = new Map<string, (() => void)[]>();
async function iTur<T>(url: string, fn: () => Promise<T>): Promise<T> {
  const host = new URL(url).host;
  const max = /^(images?|cdn|img|media|static)\./i.test(host) ? 4 : 2;
  while ((pagar.get(host) ?? 0) >= max) await new Promise<void>((r) => (vantar.get(host) ?? vantar.set(host, []).get(host)!).push(r));
  pagar.set(host, (pagar.get(host) ?? 0) + 1);
  try {
    return await fn();
  } finally {
    pagar.set(host, pagar.get(host)! - 1);
    vantar.get(host)?.shift()?.();
  }
}

async function hamtaBuf(url: string, max = 4_000_000): Promise<{ buf: Buffer; typ: string; url: string } | null> {
  return iTur(url, async () => {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "sv-SE,sv;q=0.9,en;q=0.5" }, signal: AbortSignal.timeout(15_000), redirect: "follow" });
      if (!r.ok) return null;
      const len = Number(r.headers.get("content-length") ?? 0);
      if (len > max) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      return buf.length > max ? null : { buf, typ: r.headers.get("content-type") ?? "", url: r.url };
    } catch {
      return null;
    }
  }).catch(() => null);
}

/** Startsidans bilder i den ordning de säger mest om klubben: delningsbilden först, sedan stora bilder i sidan. */
function bilderPaSidan(html: string, bas: string): string[] {
  const ut: string[] = [];
  const lagg = (u: string | undefined) => {
    if (!u || /^data:/i.test(u)) return;
    try {
      const abs = new URL(u.replace(/&amp;/g, "&").trim(), bas).href;
      if (/\.(svg|gif|ico)(\?|$)/i.test(abs) || /logo|icon|favicon|sponsor|partner|avatar|emoji|badge|spinner|placeholder|pixel|tracking|clubmark|cookie|crest|emblem|wappen|mcard/i.test(abs)) return;
      if (!ut.includes(abs)) ut.push(abs);
    } catch {}
  };
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/gi)) lagg(m[1] ?? m[2]);
  for (const m of html.matchAll(/<img\b([^>]*)>/gi)) {
    const attr = m[1];
    if (/logo|sponsor|partner|icon/i.test(/(?:alt|class|id)=["']([^"']*)["']/i.exec(attr)?.[1] ?? "")) continue;
    const srcset = /\s(?:data-)?srcset=["']([^"']+)["']/i.exec(attr)?.[1];
    lagg(srcset ? srcset.split(",").at(-1)!.trim().split(/\s+/)[0] : /\s(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i.exec(attr)?.[1]);
    if (ut.length >= 12) break;
  }
  for (const m of html.matchAll(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/gi)) lagg(m[1]);
  return ut.slice(0, 14);
}

/** En bild som säger något om klubben: tillräckligt stor och inte en smal remsa. Ges som liten JPG till modellen. */
async function somBild(buf: Buffer): Promise<Buffer | null> {
  try {
    const m = await sharp(buf, { limitInputPixels: 40_000_000 }).metadata();
    if (!m.width || !m.height || m.width < 360 || m.height < 220 || m.width / m.height > 4 || m.height / m.width > 3) return null;
    return await sharp(buf).flatten({ background: "#FFFFFF" }).resize(640, 640, { fit: "inside" }).jpeg({ quality: 78 }).toBuffer();
  } catch {
    return null;
  }
}

const SYSTEM = `You write a short photo style brief for one Swedish grassroots sports club. An image model will later photograph an ordinary person wearing the club's merchandise at the club's own venue; your brief makes those photos feel like the club's own pictures on its website and social media.

Look at the club's images and colours and describe ONLY:
- the light (for example bright natural daylight, crisp floodlit evening, dramatic dark arena with bright spot light),
- the colour grading (saturated or muted, high or soft contrast, warm or cool),
- how the club's colours can appear as natural accents in the surroundings (seats in the stand, flags, scarves on spectators, painted walls, training bibs, cones) – never as text, logos or crests,
- the atmosphere (match-day energy, warm family grassroots feeling, focused elite feeling, outdoorsy and relaxed …),
- the camera feel (candid documentary sports photography, shallow depth of field, wide or close).

Never describe or change the type of venue (it is fixed by the sport and given separately), never mention text, slogans, sponsor names, logos, crests, names or faces of people, and never describe the garment or its print. If the images are posters or graphics, take only their colours and mood, not their graphic elements. Write "stil" in English as one paragraph of short phrases, at most 450 characters.
"beskrivning": one or two Swedish sentences for the club registry that describe the style in plain words.
"farger": the club's main colours as hex codes (2–4), as they appear in the images and the given colours.
"sport": if the given sport is empty, the most likely sport from the list, judged from the name and the images; otherwise repeat the given sport.
"kvalitet": "svag" if the images say little about the club (stock photos, only logos, nothing club-specific), otherwise "bra".`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["stil", "beskrivning", "farger", "sport", "kvalitet"],
  properties: {
    stil: { type: "string" },
    beskrivning: { type: "string" },
    farger: { type: "array", items: { type: "string" } },
    sport: { type: "string" },
    kvalitet: { type: "string", enum: ["bra", "svag"] },
  },
};

type Svar = { stil: string; beskrivning: string; farger: string[]; sport: string; kvalitet: "bra" | "svag" };

async function analysera(c: ClubItem): Promise<Bildstil | null> {
  const bilder: Buffer[] = [];
  const kallor: string[] = [];
  // Registrets bild från klubbens webbplats (skrapad i oktober).
  const reg = path.join(CLUBS_DIR, "images", `${c.id}.jpg`);
  if (existsSync(reg)) {
    const b = await somBild(await readFile(reg));
    if (b) {
      bilder.push(b);
      kallor.push("klubbregistret");
    }
  }
  // Startsidan som den ser ut nu.
  const sida = c.url ? await hamtaBuf(c.url, 3_000_000) : null;
  if (sida && /html/i.test(sida.typ)) {
    for (const u of bilderPaSidan(sida.buf.toString("utf8"), sida.url)) {
      if (bilder.length >= 4) break;
      const h = await hamtaBuf(u);
      if (!h || !/image/i.test(h.typ)) continue;
      const b = await somBild(h.buf);
      if (!b) continue;
      bilder.push(b);
      kallor.push(h.url);
    }
  }
  if (!bilder.length && !c.colors?.length) return null;
  if (!AI) {
    // Gratis: mätt ur bilderna, färgerna ur registret, stämningen ur sporten.
    const sport = c.sport || sportUrNamn(c.name) || "";
    const farger = (c.colors ?? []).map((f) => f.toUpperCase()).filter((f) => /^#[0-9A-F]{6}$/.test(f)).slice(0, 4);
    const { stil, beskrivning } = stilText(await matBilder(bilder), farger, sport);
    return { stil, beskrivning, farger, sport: c.sport ? null : sport || null, kvalitet: bilder.length >= 2 ? "bra" : "svag", kallor, bilder: bilder.length, metod: "beraknad", at: new Date().toISOString() };
  }
  const text = [`Club: ${c.name}`, `Sport: ${c.sport || ""}`, `Municipality: ${c.municipality}`, `Club colours from the registry: ${(c.colors ?? []).join(", ") || "unknown"}`, `Possible sports if the sport is empty: ${SPORTER.join(", ")}`, bilder.length ? `${bilder.length} images from the club's website follow.` : "No usable images were found; base the brief on the colours and the sport."].join("\n");
  const content = [{ type: "input_text" as const, text }, ...bilder.map((b) => ({ type: "input_image" as const, detail: "low" as const, image_url: `data:image/jpeg;base64,${b.toString("base64")}` }))];
  for (let forsok = 0; forsok < 2; forsok++) {
    try {
      const res = await openai("varumarke").responses.create(
        { model: TEXT_MODEL, input: [{ role: "system", content: SYSTEM }, { role: "user", content }], text: { format: { type: "json_schema", name: "bildstil", schema: SCHEMA, strict: true } } },
        { timeout: 90_000, maxRetries: 1 },
      );
      const s = JSON.parse(res.output_text) as Svar;
      const farger = s.farger.map((f) => f.trim().toUpperCase()).filter((f) => /^#[0-9A-F]{6}$/.test(f)).slice(0, 4);
      const sport = c.sport || (SPORTER.includes(s.sport) ? s.sport : "");
      return { stil: s.stil.replace(/\s+/g, " ").trim().slice(0, 600), beskrivning: s.beskrivning.replace(/\s+/g, " ").trim().slice(0, 300), farger, sport: c.sport ? null : sport || null, kvalitet: bilder.length ? s.kvalitet : "svag", kallor, bilder: bilder.length, metod: "ai", at: new Date().toISOString() };
    } catch (e) {
      if (forsok) logg(`${c.id}: modellen svarade inte (${e instanceof Error ? e.message.slice(0, 80) : e})`);
    }
  }
  return null;
}

async function main() {
  const index = JSON.parse(await readFile(path.join(CLUBS_DIR, "index.json"), "utf8")) as { items: ClubItem[] };
  const vektor = existsSync(path.join(CLUBS_DIR, "vektor.json")) ? (JSON.parse(await readFile(path.join(CLUBS_DIR, "vektor.json"), "utf8")) as { items: Record<string, { k: string }> }).items : {};
  const fil: { builtAt: string; model: string; items: Record<string, Bildstil> } = existsSync(UT) ? JSON.parse(await readFile(UT, "utf8")) : { builtAt: "", model: TEXT_MODEL, items: {} };
  // Klubbarna med godkänd vektor eller egen vektor först – de som går att göra produkter åt.
  const rang = (c: ClubItem) => (["godkand", "egen"].includes(vektor[c.id]?.k ?? "") ? 0 : 1);
  const ko = index.items
    .filter((c) => (!VALDA || VALDA.includes(c.id)) && (OM || !fil.items[c.id]))
    .sort((a, b) => rang(a) - rang(b))
    .slice(0, MAX);
  logg(`${ko.length} klubbar att analysera ${AI ? "med bildmodellen" : "utan AI (uträknat ur bilderna)"} (${Object.keys(fil.items).length} har redan en bildstil), ${SAMTIDIGT} åt gången.`);
  let klara = 0;
  let utan = 0;
  let sparas: Promise<void> = Promise.resolve();
  const spara = () =>
    (sparas = sparas.then(async () => {
      fil.builtAt = new Date().toISOString();
      if (AI) fil.model = TEXT_MODEL;
      await writeFile(`${UT}.tmp`, JSON.stringify(fil));
      await rename(`${UT}.tmp`, UT);
    }));
  const t0 = Date.now();
  const total = ko.length;
  await Promise.all(
    Array.from({ length: SAMTIDIGT }, async () => {
      for (let c = ko.shift(); c; c = ko.shift()) {
        const s = await analysera(c).catch(() => null);
        if (s) fil.items[c.id] = s;
        else utan++;
        klara++;
        if (klara % 25 === 0) {
          await spara();
          const kvar = Math.round((((Date.now() - t0) / klara) * (total - klara)) / 60_000);
          logg(`${klara}/${total} klara (${utan} utan underlag) – ungefär ${kvar} min kvar`);
        }
      }
    }),
  );
  await spara();
  logg(`Klart: ${klara} klubbar, ${klara - utan} med bildstil, ${utan} utan underlag. Filen: ${UT}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
