import { logga, SYSTEMET, type Vem } from "@/lib/handelser/logg";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { toFile } from "openai";
import type { Font, PathCommand } from "opentype.js";
import QRCode from "qrcode";
import sharp from "sharp";
import { egenIFoto } from "@/lib/egna/ord";
import { envInt } from "@/lib/demoLimit";
import { intersportPath } from "@/lib/intersport";
import { kanaler, lankUr } from "@/lib/koppling/kanaler";
import { arEgetMarke } from "@/lib/register/profil";
import { readAsset } from "@/lib/newwave/asset";
import { CLUBS_DIR } from "@/lib/newwave/clubRegistry";
import { costSek, usageOf } from "@/lib/newwave/derby";
import { IMAGE_USAGE_TYPICAL, imageCostSek, type ImageUsage } from "@/lib/newwave/derbyData";
import { genitive, newsletterHtml } from "@/lib/newwave/newsletterHtml";
import { markningForDesign } from "@/lib/ai/bolag";
import { paSpraket } from "@/lib/ai/lage";
import { etikett, marktBild, pa } from "@/lib/ai/etikettBild";
import type { Markning } from "@/lib/ai/lage";
import { aiXmp, markeraAi } from "@/lib/ai/markning";
import { loggaAi, medAi } from "@/lib/ai/logg";
import { errorMessage, hasOpenAIKey, IMAGE_MODEL, IMAGE_QUALITY, openai } from "@/lib/openai";
import { SITE } from "@/lib/newwave/site";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { internalOrigin, publicOrigin } from "@/lib/origin";
import { hexToRgb } from "@/lib/scarf";
import { loadFontFile } from "@/lib/scarfEngine";
import { FAITHFUL, references, scarfReferences, SNAPSHOT, UPRIGHT, worn } from "@/lib/scarfPhoto";
import { klubbensBildstil } from "@/lib/newwave/clubStyle";
import { personFor, type Season, settingOf } from "@/lib/scarfScene";
import { loadFile, saveFile } from "@/lib/store";
import { pocClub, type PocClub } from "./build";
import { catalogProduct, pocCatalog } from "./catalog";
import { SERVER_RUBRIK, serverNyckel } from "@/lib/koppling/bildatkomst";
import { roleAddresses } from "./clubEmail";
import { iso, newId, query, tx } from "./db";
import { bildlank } from "./delning";
import { type Identitet, identitetAv } from "./identitet";
import { glomOriginal, slappFil } from "./original";
import { type Bolag, designensBolag, getClubProduct, getDesign, listClubProducts } from "./store";
import type { ClubProduct, ProductKind } from "./types";
import { prisIValutan, type Sprak, sprakFor, type Texter, texter } from "@/lib/sprak";

/**
 * Innehållet till klubbarna när Craft publicerat en design (del E i steg 3, se docs/poc-flode.md):
 *
 * - Miljöbilden: ett foto där en person i klubbens miljö (sporten, årstiden) bär plagget med klubbens tryck, gjort av
 *   bildmodellen utifrån klubbproduktens mockup. Görs bara när Craft ber om den, en per produkt, och sparas som fil
 *   (samma lagring som scenerna i lib/newwave/occasionScene.ts) med en rad i `poc_scene_photos`.
 * - Innehållspaketet: texter till Instagram, Facebook och nyhetsbrevet (mallar, inga modellanrop), en story, en
 *   A4-affisch med QR-kod till klubbshoppen och produkternas bilder – och ett mejlutkast till klubbens e-post ur
 *   klubbregistret. Sparas som utkast i `poc_content_drafts`. Mejlen skickas aldrig härifrån: Craft laddar ner
 *   paketet, kopierar mejlet och markerar utkastet som skickat.
 * - Varje modellanrop loggas med sin kostnad i `poc_model_calls`, räknad ur svarets tokens med listpriserna
 *   (PRICES i lib/newwave/derby.ts för text, IMAGE_PRICES i lib/newwave/derbyData.ts för bilder).
 *
 * Tabellerna skapas här, idempotent, med `query` ur lib/poc/db.ts. Inga främmande nycklar mot klubbprodukterna: den
 * delen av schemat ägs av kärnan och får ändras utan att innehållet står i vägen.
 */

// ── Tabellerna ──────────────────────────────────────────────────────────────

const SCHEMA = `
CREATE TABLE IF NOT EXISTS poc_scene_photos (
  club_product_id text PRIMARY KEY,
  club_id text NOT NULL,
  design_id text NOT NULL,
  url text NOT NULL,
  season text NOT NULL,
  place text NOT NULL,
  model text NOT NULL,
  cost_sek numeric(10, 4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS poc_scene_photos_club ON poc_scene_photos (club_id);

CREATE TABLE IF NOT EXISTS poc_garment_photos (
  club_product_id text PRIMARY KEY,
  club_id text NOT NULL,
  design_id text NOT NULL,
  url text NOT NULL,
  season text NOT NULL,
  place text NOT NULL,
  model text NOT NULL,
  cost_sek numeric(10, 4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS poc_garment_photos_club ON poc_garment_photos (club_id);

-- Vad fotografiet föreställer: klubben, plagget och produktens bild med trycket (lib/poc/content.ts, fotoNyckel).
-- I demoläget återanvänds ett fotografi med samma nyckel i stället för att ett nytt görs. Äldre rader får nyckeln här.
ALTER TABLE poc_scene_photos ADD COLUMN IF NOT EXISTS nyckel text;
ALTER TABLE poc_garment_photos ADD COLUMN IF NOT EXISTS nyckel text;
CREATE INDEX IF NOT EXISTS poc_scene_photos_nyckel ON poc_scene_photos (nyckel);
CREATE INDEX IF NOT EXISTS poc_garment_photos_nyckel ON poc_garment_photos (nyckel);
UPDATE poc_scene_photos f SET nyckel = encode(sha256(convert_to('miljo|' || c.club_id || '|' || c.sku || '|' || c.mockup_url, 'UTF8')), 'hex')
  FROM club_products c WHERE c.id = f.club_product_id AND f.nyckel IS NULL AND c.mockup_url <> '';
UPDATE poc_garment_photos f SET nyckel = encode(sha256(convert_to('plagg|' || c.club_id || '|' || c.sku || '|' || c.mockup_url, 'UTF8')), 'hex')
  FROM club_products c WHERE c.id = f.club_product_id AND f.nyckel IS NULL AND c.mockup_url <> '';

CREATE TABLE IF NOT EXISTS poc_content_drafts (
  id text PRIMARY KEY,
  design_id text NOT NULL,
  design_name text NOT NULL,
  club_id text NOT NULL,
  club_name text NOT NULL,
  season jsonb,
  shop_url text NOT NULL,
  products jsonb NOT NULL,
  texts jsonb NOT NULL,
  mail jsonb NOT NULL,
  status text NOT NULL DEFAULT 'utkast',
  sent_at timestamptz,
  ai jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (design_id, club_id)
);
CREATE INDEX IF NOT EXISTS poc_content_drafts_updated ON poc_content_drafts (updated_at DESC);
-- Klubbens namn, färger och märke när materialet gjordes (lib/poc/gammalt.ts), och vad som ändrats för hand (lib/poc/texter.ts).
ALTER TABLE poc_content_drafts ADD COLUMN IF NOT EXISTS identitet jsonb;
ALTER TABLE poc_content_drafts ADD COLUMN IF NOT EXISTS for_hand jsonb;

CREATE TABLE IF NOT EXISTS poc_model_calls (
  id bigserial PRIMARY KEY,
  what text NOT NULL,
  model text NOT NULL,
  ref text,
  ok boolean NOT NULL,
  cost_sek numeric(10, 4) NOT NULL DEFAULT 0,
  usage jsonb,
  error text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS poc_model_calls_what ON poc_model_calls (what, at DESC);
-- Anropet står också i AI-loggen (lib/ai/loggSchema.ts). Äldre rader gör det inte, och visas där som härledda.
ALTER TABLE poc_model_calls ADD COLUMN IF NOT EXISTS i_ai_loggen boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS poc_club_emails (
  club_id text PRIMARY KEY,
  emails jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

const g = globalThis as unknown as { pocContentSchema?: { sql: string; ready: Promise<void> } };

/** Skapar tabellerna en gång per process, med ett eget lås i databasen. Ändras schemat i dev körs det igen. */
function ready(): Promise<void> {
  if (g.pocContentSchema?.sql !== SCHEMA) {
    const run = tx(async (db) => {
      await query("SELECT pg_advisory_xact_lock(4711005)", [], db);
      await query(SCHEMA, [], db);
    });
    g.pocContentSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.pocContentSchema?.ready === run) g.pocContentSchema = undefined;
    });
  }
  return g.pocContentSchema!.ready;
}

type Row = Record<string, unknown>;

async function q(sql: string, params: unknown[] = []): Promise<Row[]> {
  await ready();
  return query(sql, params);
}
/** Frågor mot utkastens tabell från filerna bredvid: tabellen finns och har sina kolumner. */
export const utkastFraga = q;

/** Ett fel med svaret som routen ska ge. */
export class ContentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// ── Kostnaderna ─────────────────────────────────────────────────────────────

/**
 * Typiska tokens för en miljöbild i 1024 × 1536, uppmätta: plagget ger bildmodellen en referensbild (mockupen),
 * halsduken två (ändarna som de hänger och hela halsduken). Utdata är lika stor för båda.
 */
const SCENE_USAGE: Record<ProductKind, ImageUsage> = {
  plagg: IMAGE_USAGE_TYPICAL,
  halsduk: { input_tokens: 2829, output_tokens: 343, input_tokens_details: { text_tokens: 781, image_tokens: 2048 } },
};

/** Uppskattat pris för en miljöbild med listpriset: cirka 0,21 kr för ett plagg och 0,31 kr för halsduken. */
export const sceneSek = (kind: ProductKind) => imageCostSek(SCENE_USAGE[kind] ?? SCENE_USAGE.plagg)!;

/** Vad en miljöbild brukar kosta, per slag. */
export type SceneEstimates = Record<ProductKind, number>;
export const SCENE_ESTIMATES: SceneEstimates = { plagg: sceneSek("plagg"), halsduk: sceneSek("halsduk") };

/**
 * Vad en miljöbild brukar kosta, per slag: snittet av de senaste tio bilderna (räknat ur deras tokens), annars
 * uppskattningen med listpriset. Följer med om bildmodellen eller kvaliteten byts (OPENAI_IMAGE_MODEL,
 * OPENAI_IMAGE_QUALITY).
 */
export async function sceneEstimates(): Promise<SceneEstimates> {
  const rows = await q(
    `SELECT kind, usage, cost_sek FROM (
       SELECT cp.kind, m.usage, m.cost_sek, row_number() OVER (PARTITION BY cp.kind ORDER BY m.at DESC) AS n
       FROM poc_model_calls m JOIN club_products cp ON cp.id = m.ref WHERE m.what = 'miljobild' AND m.ok
     ) t WHERE n <= 10`,
  );
  const out = { ...SCENE_ESTIMATES };
  for (const kind of Object.keys(out) as ProductKind[]) {
    const costs = rows.filter((r) => r.kind === kind).map((r) => imageCostSek(r.usage as ImageUsage) ?? Number(r.cost_sek));
    if (costs.length) out[kind] = costs.reduce((a, b) => a + b, 0) / costs.length;
  }
  return out;
}

/** Den ungefärliga kostnaden för produkten (artikelnumret avgör om det är ett plagg eller halsduken). */
export const sceneSekFor = (estimates: SceneEstimates, sku: string) => estimates[catalogProduct(sku)?.kind ?? "plagg"] ?? estimates.plagg;

/** Snittet för flera produkter, för "Skapa för alla". */
export const sceneSekForAll = (estimates: SceneEstimates, skus: string[]) => (skus.length ? skus.reduce((s, sku) => s + sceneSekFor(estimates, sku), 0) / skus.length : estimates.plagg);

/** Textmodellen för "Skriv om med AI". */
export const REWRITE_MODEL = "gpt-5-mini";
/** Ungefärligt pris för en omskrivning: cirka 1 500 tokens in och 1 500 ut med gpt-5-mini. */
export const REWRITE_SEK_ESTIMATE = costSek(REWRITE_MODEL, { calls: 1, input: 1500, cached: 0, output: 1500 });

type CallKind = "miljobild" | "text";

async function logCall(c: { what: CallKind; model: string; ref: string; ok: boolean; costSek: number; usage?: unknown; error?: string }) {
  console.info(`poc/content ${c.what} ${c.model} ${c.ref}: ${c.ok ? `${c.costSek.toFixed(2)} kr` : `misslyckades (${c.error})`}`);
  await q("INSERT INTO poc_model_calls (what, model, ref, ok, cost_sek, usage, error, i_ai_loggen) VALUES ($1, $2, $3, $4, $5, $6, $7, true)", [
    c.what,
    c.model,
    c.ref,
    c.ok,
    c.costSek,
    c.usage == null ? null : JSON.stringify(c.usage),
    c.error ?? null,
  ]).catch((e) => console.error("poc/content kostnadsloggen", e instanceof Error ? e.message : e));
}

/** Ett tal ur `usage` i SQL, eller NULL om det saknas eller inte är ett tal. */
const usageNum = (path: string) => `CASE WHEN jsonb_typeof(usage${path}) = 'number' THEN (usage${path})::text::numeric END`;

/**
 * Modellanropen hittills: antal och kostnad per slag. Miljöbildernas kostnad räknas ur deras tokens, även för de
 * första bilderna, som sparades med en fast uppskattning på 4 kr styck. Priset är linjärt i tokens, så summan av
 * tokens ger samma kostnad som summan av bilderna.
 */
export async function modelCosts(): Promise<Record<CallKind, { calls: number; costSek: number }>> {
  const [rows, [img]] = await Promise.all([
    q("SELECT what, count(*)::int AS n, coalesce(sum(cost_sek), 0)::float AS sek FROM poc_model_calls WHERE ok GROUP BY what"),
    q(
      `SELECT coalesce(sum(${usageNum("->'input_tokens'")}), 0)::float AS input,
         coalesce(sum(${usageNum("->'input_tokens_details'->'text_tokens'")}), 0)::float AS text,
         coalesce(sum(${usageNum("->'output_tokens'")}), 0)::float AS output,
         count(*) FILTER (WHERE ${usageNum("->'input_tokens'")} IS NOT NULL OR ${usageNum("->'output_tokens'")} IS NOT NULL)::int AS counted,
         coalesce(sum(cost_sek) FILTER (WHERE ${usageNum("->'input_tokens'")} IS NULL AND ${usageNum("->'output_tokens'")} IS NULL), 0)::float AS sek_rest
       FROM poc_model_calls WHERE ok AND what = 'miljobild'`,
    ),
  ]);
  const of = (w: CallKind) => {
    const r = rows.find((x) => x.what === w);
    return { calls: Number(r?.n ?? 0), costSek: Number(r?.sek ?? 0) };
  };
  const scenes = of("miljobild");
  if (img && Number(img.counted)) {
    const counted = imageCostSek({ input_tokens: Number(img.input), output_tokens: Number(img.output), input_tokens_details: { text_tokens: Number(img.text) } }) ?? 0;
    scenes.costSek = counted + Number(img.sek_rest);
  }
  return { miljobild: scenes, text: of("text") };
}

async function callsLastHour(what: CallKind) {
  const [r] = await q("SELECT count(*)::int AS n FROM poc_model_calls WHERE what = $1 AND at > now() - interval '1 hour'", [what]);
  return Number(r?.n ?? 0);
}

// ── Bilder från sajten själv ────────────────────────────────────────────────

/** Varifrån mockuperna hämtas: serverns egen adress och anropets cookies (demots lösenord och Crafts session). */
export type FetchCtx = { origin: string; cookie: string };
export const fetchCtx = (req: Request): FetchCtx => ({ origin: internalOrigin(req), cookie: req.headers.get("cookie") ?? "" });
/**
 * Samma sak för köerna på servern, som inte har någon besökares anrop att låna av: serverns egen adress och
 * sajtlösenordets kaka, uträknad ur miljön. Bildernas egen kontroll (lib/koppling/bildatkomst.ts) känner igen servern.
 */
export async function internCtx(): Promise<FetchCtx> {
  const password = process.env.DEMO_PASSWORD;
  return { origin: `http://127.0.0.1:${process.env.PORT ?? 3000}`, cookie: password ? `${ACCESS_COOKIE}=${await accessToken(password)}` : "" };
}

/** Sajtens publika adress för länkarna till klubbshoppen: den fasta domänen i produktion, annars adressen anropet kom till. */
export const shopOrigin = (req: Request) => (process.env.NODE_ENV === "production" ? SITE : publicOrigin(req));

const FILE_URL = /^\/api\/v1\/files\/([0-9a-f-]{36}\.(?:png|jpg))$/;

/** En bild som sajten själv serverar: sparade filer läses från disk, mockuperna hämtas från sin route. */
export async function fetchImage(url: string, ctx: FetchCtx): Promise<Buffer | null> {
  const file = FILE_URL.exec(url);
  if (file) return (await loadFile(file[1]))?.data ?? null;
  if (!url.startsWith("/api/") || url.startsWith("//")) return null;
  try {
    const res = await fetch(`${ctx.origin}${url}`, { headers: { [SERVER_RUBRIK]: serverNyckel(), ...(ctx.cookie ? { cookie: ctx.cookie } : {}) }, signal: AbortSignal.timeout(90_000) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    console.error("poc/content bild", url.slice(0, 120), e instanceof Error ? e.message : e);
    return null;
  }
}

const fileExists = async (url: string) => {
  const file = FILE_URL.exec(url);
  return Boolean(file && (await loadFile(file[1])));
};

// ── Säsongen ────────────────────────────────────────────────────────────────

/** Säsongen innehållet görs för (se lib/poc/seasons.ts): årstiden styr miljöbilden, texterna får säsongens ord. */
export type ContentSeason = { id: string; label: string; nature: Season; hook: string; line: string };

/** Ett datum mitt i årstiden, för fotots ljus, mark och kläder. */
const NATURE_DATE: Record<Season, string> = { vinter: "2026-01-20", vår: "2026-04-20", sommar: "2026-07-01", höst: "2026-10-15" };

// ── Miljöbilden ─────────────────────────────────────────────────────────────

/** Så många miljöbilder får göras per timme, för alla tillsammans (POC_MILJOBILD_PER_HOUR). */
export const scenesPerHour = () => envInt("POC_MILJOBILD_PER_HOUR", 30);

/** Miljöbilderna som finns, per klubbprodukt. */
export async function scenePhotos(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await q("SELECT club_product_id, url FROM poc_scene_photos WHERE club_product_id = ANY($1)", [ids]);
  return new Map(rows.map((r) => [r.club_product_id as string, r.url as string]));
}

/** Fotografierna av själva plagget (utan person), per klubbprodukt. */
export async function garmentPhotos(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await q("SELECT club_product_id, url FROM poc_garment_photos WHERE club_product_id = ANY($1)", [ids]);
  return new Map(rows.map((r) => [r.club_product_id as string, r.url as string]));
}

/** Ett sparat fotos bild, eller null om filen inte finns kvar. */
export async function photoFile(url: string): Promise<Buffer | null> {
  const file = FILE_URL.exec(url);
  return file ? ((await loadFile(file[1]))?.data ?? null) : null;
}

/** Hur många miljöbilder som går att göra den här timmen. */
export async function scenesLeft() {
  return Math.max(0, scenesPerHour() - (await callsLastHour("miljobild")) - making.size);
}

/** Plaggets namn på engelska, som bildmodellen beställs på. */
function garmentWord(name: string) {
  const n = name.toLocaleLowerCase("sv-SE");
  const pairs: [RegExp, string][] = [
    [/t-?shirt|tee/, "T-shirt"],
    [/hoodie|luvtröja/, "hoodie"],
    [/sweat|college/, "sweatshirt"],
    [/träningsjacka/, "training jacket"],
    [/jacka/, "jacket"],
    [/väst/, "vest"],
    [/mössa/, "beanie"],
    [/keps/, "cap"],
    [/jogging|byxor/, "jogging trousers"],
    [/piké/, "polo shirt"],
  ];
  return pairs.find(([re]) => re.test(n))?.[1] ?? "garment";
}

/** Hur personen bär plagget, så att trycket syns. `cold` när det är kallt där fotot tas. */
function wearing(word: string, cold: boolean, winter: boolean) {
  const open = "with a plain dark jacket hanging open over it so that the whole print stays visible";
  if (word === "beanie" || word === "cap") return `wears the ${word} from Image 1 on the head, with a plain dark jacket`;
  if (word === "jacket" || word === "training jacket" || word === "vest") return `wears the ${word} from Image 1 zipped up as the outer layer, over ordinary plain clothes`;
  if (word === "jogging trousers") return "wears the jogging trousers from Image 1 with a plain dark top; the photo shows the whole person from head to shoes";
  if (word === "hoodie" || word === "sweatshirt") return `wears the ${word} from Image 1 as the outer layer${winter ? `, ${open}` : ""}`;
  return `wears the ${word} from Image 1${cold ? `, ${open}` : ""}`;
}

/** Fotostilen från halsdukens fotostudio (lib/scarfPhoto.ts), med plagget i stället för halsduken. */
const GARMENT_SNAPSHOT = SNAPSHOT.replace(/It must look like a real photograph of a real knitted jacquard scarf[^.]*\./, "It must look like a real photograph of a real printed garment, with real fabric texture and natural folds.");

/** Halsdukens förhandsbild ligger snett (32 grader) på ljus botten; rätad och beskuren blir den underlaget som halsdukens fotostudio vill ha. */
async function flatScarf(preview: Buffer) {
  const straight = await sharp(preview).rotate(32, { background: "#F2F2F0" }).png().toBuffer();
  return sharp(straight).trim({ background: "#F2F2F0", threshold: 14 }).png().toBuffer();
}

type Shot = { files: { buf: Buffer; name: string; type: string }[]; prompt: string; place: string };

/** Vad fotot visar: plagget på en person i klubbens miljö, eller plagget för sig. */
export type PhotoKind = "miljo" | "plagg";

/** Plaggen är alltid utan varumärke: inget märke, ingen logga och ingen etikett utöver klubbens tryck. */
const NO_BRAND = "The garment is unbranded: no brand name, no manufacturer logo and no label anywhere on it – the club's print is the only thing printed on the garment.";

async function shotFor(product: ClubProduct, club: PocClub, mockup: Buffer, nature: Season | null, kind: PhotoKind = "miljo"): Promise<Shot> {
  // Klubbens bildstil ur dess egen webbplats (lib/newwave/clubStyle.ts), och sportens egen arena: en pingisklubb i en
  // pingishall, en fotbollsklubb vid en fotbollsplan. Saknar registret sporten gäller den analysen gissade.
  const stil = club.registry ? await klubbensBildstil(club.id).catch(() => null) : null;
  const scene = settingOf({ sport: club.sport || stil?.sport, date: nature ? new Date(NATURE_DATE[nature]) : new Date(), exakt: true });
  const stilRad = stil?.stil ? `The look of ${club.name}'s own pictures (it sets only the light, the colours and the mood; the place, the person and the rules for the garment and the print stay exactly as described): ${stil.stil}` : null;
  // Personen följer klubben och designen: två klubbar får inte samma person, och klubbens foton i en kollektion hör ihop.
  const person = personFor(`${club.id}:${product.designId}`);
  if (product.kind === "halsduk") {
    // Samma beställning som halsdukens fotostudio: ändarna som de hänger, hela halsduken liggande och hur den bärs.
    const near = scene.at("entrance");
    const { hanging, flat } = await scarfReferences(await flatScarf(mockup));
    const who = `${person.face}, in ${person.clothes(near.wear)}`;
    return {
      files: [
        { buf: hanging, name: "hanging-ends.png", type: "image/png" },
        { buf: flat, name: "scarf.png", type: "image/png" },
      ],
      prompt: [SNAPSHOT, references(club.name), `Photo from the hips up, facing the camera: ${who}, ${near.where} The person wears the exact knitted supporter scarf from the reference images.`, stilRad, worn(), FAITHFUL, UPRIGHT].filter(Boolean).join("\n"),
      place: `${scene.place}/${scene.season}`,
    };
  }
  const at = scene.at(person.spot);
  // En egen produkt som inte är ett plagg (lib/egna): en mössa, en halsduk från lager eller en flaska.
  const egen = egenIFoto(product.sku);
  const word = egen?.ord ?? garmentWord(catalogProduct(product.sku)?.name ?? product.title);
  if (kind === "plagg")
    return {
      files: [{ buf: await sharp(mockup).jpeg({ quality: 92 }).toBuffer(), name: "garment.jpg", type: "image/jpeg" }],
      prompt: [
        GARMENT_SNAPSHOT,
        `Image 1 is the product photo of a custom ${word} for the sports club ${club.name}: the garment's colour and its print exactly as they are made.`,
        `A photograph of this exact ${word} with no person in the picture: ${egen?.ensam ?? `the ${word} hangs on a plain wooden hanger on a hook on the wall of a bright club changing room, above a wooden bench`}, seen straight from the front. The whole garment is in the picture, hanging naturally.`,
        "The print (strict): exactly the same print as in Image 1 – the same letters in the same order, the same crest, the same colours, the same size and the same place on the garment. Do NOT add, move, repeat or remove any text, crest or logo, and do not redraw the crest.",
        `Realistic fabric texture, real seams and soft natural folds. ${NO_BRAND} No text or logos anywhere else in the room.`,
        "Vertical picture; the whole print is clearly visible, sharp and readable.",
      ].join("\n"),
      place: `omklädningsrum/${scene.season}`,
    };
  // Kläderna står plagget för.
  const face = person.face;
  const cold = at.wear === "vinter" || at.wear === "höst" || at.wear === "vår";
  return {
    files: [{ buf: await sharp(mockup).jpeg({ quality: 92 }).toBuffer(), name: "garment.jpg", type: "image/jpeg" }],
    prompt: [
      GARMENT_SNAPSHOT,
      `Image 1 is the product photo of a custom ${word} for the sports club ${club.name}: the garment's colour and its print exactly as they are made.`,
      `Photo from the hips up, facing the camera: ${face}, ${at.where} The person ${egen?.bars ?? wearing(word, cold, at.wear === "vinter")}.`,
      ...(stilRad ? [stilRad] : []),
      "The print (strict): exactly the same print as in Image 1 – the same letters in the same order, the same crest, the same colours, the same size and the same place on the garment. Do NOT add, move, repeat or remove any text, crest or logo, and the garment carries no other text or logos. The garment has the same colour and cut as in Image 1.",
      `Realistic fabric texture. Fictional generic person, no other brand logos. ${NO_BRAND}`,
      "Vertical picture; the whole print is clearly visible, sharp and readable.",
    ].join("\n"),
    place: `${scene.place}/${scene.season}`,
  };
}

const making = new Map<string, Promise<{ url: string; cached: boolean; costSek: number }>>();
const PHOTO_TABLE: Record<PhotoKind, string> = { miljo: "poc_scene_photos", plagg: "poc_garment_photos" };

/** `mockup`: produktens bild, när anroparen redan har den (kön på servern, som inte har någon webbläsares kaka att hämta den med). */
/** `nytt`: gör om bilden, också när en finns (leverantörssvaret 5.5.1, 5.5.5). */
export type PhotoOpts = { ctx?: FetchCtx; season?: ContentSeason | null; mockup?: Buffer; nytt?: boolean; /** Den som bad om bilden, till händelseloggen; saknas = kön. */ vem?: Vem };

/**
 * Vad ett fotografi föreställer: klubben, plagget och produktens bild med trycket – adressen till bilden bär
 * wordmarket, plaggets färg, tryckets plats och ritningens version. Två produkter med samma nyckel ser likadana ut.
 * Samma uträkning görs i databasen för äldre rader (SCHEMA ovan).
 */
export const fotoNyckel = (kind: PhotoKind, p: Pick<ClubProduct, "clubId" | "sku" | "mockupUrl">) => createHash("sha256").update(`${kind}|${p.clubId}|${p.sku}|${p.mockupUrl}`).digest("hex");

/**
 * Demoläget (lib/poc/demolage.ts): har samma klubb fått samma plagg med samma tryck fotograferat förut används det
 * fotografiet för den nya produkten, utan anrop till bildmodellen och utan att räknas mot timmens gräns. Ger
 * fotografiets adress, eller null när produkten inte hör till en demokollektion eller inget sådant fotografi finns.
 */
export async function ateranvandFoto(kind: PhotoKind, clubProductId: string, vem: Vem = SYSTEMET): Promise<string | null> {
  const product = await getClubProduct(clubProductId, null);
  if (!product?.mockupUrl) return null;
  const design = await getDesign(product.designId, null);
  if (!(design?.source.type === "ordmall" && design.source.demo)) return null;
  const table = PHOTO_TABLE[kind];
  const rows = await q(`SELECT url, season, place, model FROM ${table} WHERE nyckel = $1 AND club_product_id <> $2 ORDER BY created_at DESC LIMIT 5`, [fotoNyckel(kind, product), product.id]);
  for (const r of rows) {
    if (!(await fileExists(r.url as string))) continue;
    await q(
      `INSERT INTO ${table} (club_product_id, club_id, design_id, url, season, place, model, cost_sek, nyckel) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8)
       ON CONFLICT (club_product_id) DO UPDATE SET url = EXCLUDED.url, season = EXCLUDED.season, place = EXCLUDED.place, model = EXCLUDED.model, cost_sek = 0, nyckel = EXCLUDED.nyckel, created_at = now()`,
      [product.id, product.clubId, product.designId, r.url, r.season, r.place, r.model, fotoNyckel(kind, product)],
    );
    await medAi({ companyId: await designensBolag(product.designId), vem, clubProductId, detalj: { slag: kind === "miljo" ? "bild i miljö" : "bild av plagget" } }, () => loggaAi({ funktion: "bilder", modell: String(r.model), utfall: "sparat" }));
    return r.url as string;
  }
  return null;
}

/**
 * Fotografiet för en klubbprodukt: miljöbilden (plagget på en person i klubbens miljö) eller plaggfotot (plagget för
 * sig). Finns det redan ges det sparade, utan nytt anrop. Annars gör bildmodellen det utifrån produktens mockup – en
 * bild, utan granskning eller omtagning. Kastar ContentError med status 404, 429, 502 eller 503.
 */
async function photoOf(kind: PhotoKind, clubProductId: string, opts: PhotoOpts): Promise<{ url: string; cached: boolean; costSek: number }> {
  const table = PHOTO_TABLE[kind];
  const key = `${kind}:${clubProductId}`;
  if (!opts.nytt) {
    const [hit] = await q(`SELECT url FROM ${table} WHERE club_product_id = $1`, [clubProductId]);
    if (hit && (await fileExists(hit.url as string))) return { url: hit.url as string, cached: true, costSek: 0 };
    const igen = await ateranvandFoto(kind, clubProductId, opts.vem);
    if (igen) return { url: igen, cached: true, costSek: 0 };
  }
  const busy = making.get(key);
  if (busy) return busy;
  const product = await getClubProduct(clubProductId, null);
  if (!product) throw new ContentError("Produkten finns inte.", 404);
  // Omkopplaren gäller bolaget som har designen, också när serverns kö gör bilden.
  const companyId = await designensBolag(product.designId);
  if (!hasOpenAIKey("bilder", companyId)) throw new ContentError("AI-bilderna är inte påslagna.", 503);
  if ((await scenesLeft()) <= 0) throw new ContentError(`Gränsen på ${scenesPerHour()} AI-bilder i timmen är nådd. Försök igen om en stund.`, 429);

  const sammanhang = { companyId, vem: opts.vem ?? SYSTEMET, designId: product.designId, clubId: product.clubId, clubProductId, detalj: { slag: kind === "miljo" ? "bild i miljö" : "bild av plagget", ...(opts.nytt ? { gjordOm: true } : {}) } };
  const job = medAi(sammanhang, async () => {
    const club = await pocClub(product.clubId);
    if (!club) throw new ContentError("Klubben finns inte i registret.", 404);
    const mockup = opts.mockup ?? (opts.ctx ? await fetchImage(product.mockupUrl, opts.ctx) : null);
    if (!mockup) throw new ContentError("Produktens mockup gick inte att hämta.", 502);
    const shot = await shotFor(product, club, mockup, opts.season?.nature ?? null, kind);
    let b64: string | undefined;
    let usage: unknown;
    try {
      const res = await openai("bilder").images.edit({
        model: IMAGE_MODEL,
        image: await Promise.all(shot.files.map((f) => toFile(f.buf, f.name, { type: f.type }))),
        prompt: shot.prompt,
        size: "1024x1536",
        quality: IMAGE_QUALITY,
        output_format: "jpeg",
      });
      b64 = res.data?.[0]?.b64_json;
      usage = res.usage;
      if (!b64) throw new Error("Bildmodellen returnerade ingen bild");
    } catch (e) {
      // Ett svar utan bild kan ändå ha kostat: då finns tokens i svaret.
      await logCall({ what: "miljobild", model: IMAGE_MODEL, ref: clubProductId, ok: false, costSek: imageCostSek(usage as ImageUsage) ?? 0, usage, error: errorMessage(e) });
      throw new ContentError("Bildmodellen kunde inte göra bilden just nu.", 502);
    }
    // Kostnaden ur svarets tokens; saknas de används uppskattningen.
    const cost = imageCostSek(usage as ImageUsage) ?? sceneSek(product.kind);
    const jpg = await sharp(Buffer.from(b64, "base64")).withXmp(aiXmp("ai")).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
    const { url } = await saveFile(jpg, "jpg");
    await q(
      `INSERT INTO ${table} (club_product_id, club_id, design_id, url, season, place, model, cost_sek, nyckel) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (club_product_id) DO UPDATE SET url = EXCLUDED.url, season = EXCLUDED.season, place = EXCLUDED.place, model = EXCLUDED.model, cost_sek = EXCLUDED.cost_sek, nyckel = EXCLUDED.nyckel, created_at = now()`,
      [product.id, product.clubId, product.designId, url, opts.season?.id ?? "", shot.place, `${IMAGE_MODEL}/${IMAGE_QUALITY}`, cost, fotoNyckel(kind, product)],
    );
    await glomOriginal(kind, product.id);
    await logCall({ what: "miljobild", model: `${IMAGE_MODEL}/${IMAGE_QUALITY}`, ref: clubProductId, ok: true, costSek: cost, usage });
    await logga({ handelse: "ai_bild", vem: opts.vem, clubProductId, ai: { funktion: kind === "miljo" ? "AI-bild i miljö" : "AI-bild av plagget", modell: `${IMAGE_MODEL}/${IMAGE_QUALITY}` }, detalj: { url, ...(opts.nytt ? { gjordOm: true } : {}) } });
    return { url, cached: false, costSek: cost };
  });
  making.set(key, job);
  try {
    return await job;
  } finally {
    making.delete(key);
  }
}

/**
 * Tar bort AI-bilden för en klubbprodukt före utskicket (leverantörssvaret 5.5.1). Raden tas bort; filen ligger kvar
 * bara om en annan produkt använder samma bild, eller har den som original. Ger false när det inte fanns någon bild.
 */
export async function taBortFoto(kind: PhotoKind, clubProductId: string): Promise<boolean> {
  const table = PHOTO_TABLE[kind];
  const [r] = await q(`DELETE FROM ${table} WHERE club_product_id = $1 RETURNING url`, [clubProductId]);
  if (!r) return false;
  await glomOriginal(kind, clubProductId);
  await slappFil(r.url as string);
  return true;
}

/** Miljöbilden för en klubbprodukt: plagget på en person i klubbens miljö. */
export const scenePhoto = (clubProductId: string, opts: PhotoOpts) => photoOf("miljo", clubProductId, opts);
/** Plaggfotot för en klubbprodukt: plagget för sig, fotograferat som det ser ut på riktigt. */
export const garmentPhoto = (clubProductId: string, opts: PhotoOpts) => photoOf("plagg", clubProductId, opts);

// ── Texterna ────────────────────────────────────────────────────────────────

/** `priceSek`: priset i klubbens valuta (kronor, euro för klubbar i Tyskland – prisIValutan i lib/sprak.ts). 0 = visas inte. */
export type DraftProduct = { id: string; sku: string; title: string; name: string; priceSek: number; mockupUrl: string };
export type ContentTexts = { instagram: string; facebook: string; newsletter: { subject: string; body: string } };
export type ContentMail = { to: string[]; subject: string; body: string };
export type DraftStatus = "utkast" | "skickat";

/** Det som ändrats för hand: texterna, mejlet eller båda, av vem och när. `varor`: produkterna och priserna som texterna då skrevs för. */
export type ForHand = { texter?: boolean; mejl?: boolean; namn: string; at: string; varor?: string };
const forHandUr = (f: ForHand | null) => (f?.texter || f?.mejl ? f : undefined);
/** Det i texterna som kan bli gammalt: klubbens namn, produkterna och priserna. */
export const varorAvtryck = (d: Pick<ContentDraft, "clubName" | "products">) => JSON.stringify([d.clubName, ...d.products.map((p) => `${p.name} ${p.priceSek}`).sort()]);

export type ContentDraft = {
  id: string;
  designId: string;
  designName: string;
  clubId: string;
  clubName: string;
  season: ContentSeason | null;
  shopUrl: string;
  products: DraftProduct[];
  texts: ContentTexts;
  mail: ContentMail;
  status: DraftStatus;
  sentAt?: string;
  /** Satt när texterna skrivits om av språkmodellen. */
  ai?: { model: string; costSek: number; at: string; varor?: string };
  /** Satt när en person ändrat texterna eller mejlet för hand (lib/poc/texter.ts). */
  forHand?: ForHand;
  /** Klubbens namn, färger och märke när materialet gjordes. Saknas på utkast från innan det sparades. */
  identitet?: Identitet;
  createdAt: string;
  updatedAt: string;
};

/** New Waves blankplagg heter som i deras sortiment ("UM Full Zip Hoodie (OCS-RCS) Regular Fit"). I texterna till klubben får de vardagsnamn. */
const VARDAGSNAMN: [RegExp, string][] = [
  [/full zip hoodie/i, "ziphoodie"],
  [/hoodie/i, "hoodie"],
  [/polo/i, "piké"],
  [/crewneck|sweatshirt/i, "sweatshirt"],
  [/junior/i, "t-shirt för barn"],
  [/t-shirt|\btee\b/i, "t-shirt"],
];
/** Produktens namn i löptext: "t-shirt", "hoodie", "stickad klubbhalsduk". */
const inText = (name: string) => {
  const n = name.replace(/^Craft\s+/i, "").trim();
  if (/^UM\s|\bgsm\b|\((?:OCS|RCS)/i.test(n) || /^(?:Tee|Sweatshirt|Hoodie) (?:Unisex|Junior)/i.test(n)) {
    const hit = VARDAGSNAMN.find(([re]) => re.test(n));
    if (hit) return hit[1];
  }
  return n.charAt(0).toLocaleLowerCase("sv-SE") + n.slice(1);
};
const capital = (s: string) => s.charAt(0).toLocaleUpperCase("sv-SE") + s.slice(1);
/** "a, b och c" – varje del en gång: en klubb med två varianter av samma plagg ska inte få "t-shirt, t-shirt". */
const and = (items: string[]) => {
  const list = [...new Set(items)];
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} och ${list.at(-1)}`;
};
const kr = (n: number) => `${new Intl.NumberFormat("sv-SE").format(n)} kr`;
/** Priset står med när det är känt. New Waves blankplagg har inget pris här: New Wave sätter det i shoppen. */
const priced = (products: DraftProduct[]) => and(products.map((p) => (p.priceSek > 0 ? `${p.name} (${kr(p.priceSek)})` : p.name)));
const tag = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toLocaleLowerCase("sv-SE");

/**
 * Föreningens egna adresser (info@, kansli@ … på klubbens domän, se lib/poc/clubEmail.ts), som mejlutkasten går till.
 * Visas bara för Craft. I produktionen ligger de i databasen (`poc_club_emails`, POST /api/v1/craft/klubbmejl), eftersom
 * registrets paket är publikt och saknar kontaktuppgifter; på datorn finns de också i skrapningens filer.
 */
export async function clubEmails(club: { id: string; name: string }): Promise<string[]> {
  if (!/^[a-z0-9-]{1,80}$/.test(club.id)) return [];
  const [stored] = await q("SELECT emails FROM poc_club_emails WHERE club_id = $1", [club.id]);
  if (stored && Array.isArray(stored.emails)) return stored.emails as string[];
  const site = JSON.parse(await readFile(path.join(CLUBS_DIR, "sites", `${club.id}.json`), "utf8").catch(() => "null")) as { emails?: unknown; host?: string } | null;
  return roleAddresses({ name: club.name, host: site?.host }, Array.isArray(site?.emails) ? site.emails : []);
}

/**
 * Sparar föreningsadresserna (redan valda med roleAddresses) och lägger dem i de utkast till klubben som saknar
 * mottagare. En klubb utan adresser tas bort ur tabellen.
 */
export async function saveClubEmails(entries: { clubId: string; emails: string[] }[]): Promise<{ saved: number; removed: number; draftsUpdated: number }> {
  const keep = entries.filter((e) => e.emails.length);
  const drop = entries.filter((e) => !e.emails.length).map((e) => e.clubId);
  if (keep.length)
    await q(
      `INSERT INTO poc_club_emails (club_id, emails) SELECT club_id, emails::jsonb FROM unnest($1::text[], $2::text[]) AS t(club_id, emails)
       ON CONFLICT (club_id) DO UPDATE SET emails = EXCLUDED.emails, updated_at = now()`,
      [keep.map((e) => e.clubId), keep.map((e) => JSON.stringify(e.emails))],
    );
  if (drop.length) await q("DELETE FROM poc_club_emails WHERE club_id = ANY($1::text[])", [drop]);
  const updated = keep.length
    ? await q(
        `UPDATE poc_content_drafts d SET mail = jsonb_set(d.mail, '{to}', e.emails), updated_at = now()
         FROM poc_club_emails e
         WHERE d.club_id = e.club_id AND e.club_id = ANY($1::text[]) AND d.status = 'utkast' AND jsonb_array_length(d.mail->'to') = 0
         RETURNING d.id`,
        [keep.map((e) => e.clubId)],
      )
    : [];
  return { saved: keep.length, removed: drop.length, draftsUpdated: updated.length };
}

/** Hur många klubbar som har föreningsadresser i databasen. */
export async function clubEmailCount(): Promise<number> {
  const [r] = await q("SELECT count(*)::int AS n FROM poc_club_emails");
  return Number(r?.n ?? 0);
}

async function clubWebsite(clubId: string): Promise<string> {
  const site = JSON.parse(await readFile(path.join(CLUBS_DIR, "sites", `${clubId}.json`), "utf8").catch(() => "null")) as { url?: unknown } | null;
  return typeof site?.url === "string" && /^https?:\/\/[^\s"<>]+$/i.test(site.url) ? site.url : "";
}

/** Texterna till klubbens kanaler, ur mallar – samma indata ger samma texter, utan modellanrop. */
export function contentTexts(input: { club: string; sport: string; products: DraftProduct[]; shopUrl: string; season: ContentSeason | null }): ContentTexts {
  const { club, products, shopUrl, season } = input;
  const names = and(products.map((p) => p.name));
  const line = season?.line ?? "Gjorda för läktaren, träningen och vardagen.";
  const sport = tag(input.sport.split(/[\s,/]+/)[0] ?? "");
  const tags = [`#${tag(club)}`, ...(sport ? [`#${sport}`] : []), "#klubbkollektion", "#klubbkänsla", "#intersport"].join(" ");
  const instagram = [
    `${season ? `${season.hook}. ` : ""}${genitive(club)} klubbkollektion är här!`,
    `${capital(names)} i klubbens färger och med vårt märke. ${line}`,
    `Allt görs på beställning, och varje köp stöttar ${club}. Handla i klubbshoppen – länken finns i bion.`,
    tags,
  ].join("\n\n");
  const facebook = [
    `${season ? `${season.hook}! ` : ""}Nu finns ${genitive(club)} egna kläder i vår klubbshop hos Intersport: ${names}.`,
    `${line} Allt görs på beställning i klubbens färger och med klubbens märke, och varje köp stöttar föreningen.`,
    `Handla här: ${shopUrl}`,
  ].join("\n\n");
  const subject = `${season ? `${season.label}: ` : ""}${genitive(club)} klubbkollektion finns i klubbshoppen`;
  const body = [
    "Hej!",
    `Nu finns ${genitive(club)} egna kläder i klubbshoppen hos Intersport: ${priced(products)}.`,
    `${line} Allt trycks eller stickas när du beställer, i klubbens färger och med klubbens märke – och varje köp stöttar ${club}.`,
    `Handla här: ${shopUrl}`,
    `Hälsningar\n${club}`,
  ].join("\n\n");
  return { instagram, facebook, newsletter: { subject, body } };
}

// ── Tyska (krav 2.4) ───────────────────────────────────────────────────────

/** Produktens namn i tysk löptext: New Waves blankplagg och halsduken med vardagsnamn, annars namnet som det står. */
const VARDAGSNAMN_DE: [RegExp, string][] = [
  [/halsduk|strickschal/i, "Strickschal"],
  [/full zip hoodie/i, "Zip-Hoodie"],
  [/hoodie/i, "Hoodie"],
  [/polo/i, "Poloshirt"],
  [/crewneck|sweatshirt/i, "Sweatshirt"],
  [/junior/i, "Kinder-T-Shirt"],
  [/t-shirt|\btee\b/i, "T-Shirt"],
];
export const inTextDe = (title: string) => VARDAGSNAMN_DE.find(([re]) => re.test(title))?.[1] ?? title.replace(/^Craft\s+/i, "").trim();
/** Produktens titel på tyska: "SV Beispielstadt Strickschal". Ett plagg utan vardagsnamn behåller sin titel. */
export const titelDe = (klubb: string, title: string) => (VARDAGSNAMN_DE.some(([re]) => re.test(title)) ? `${klubb} ${inTextDe(title)}` : title);
/** En klubbprodukt som den står i utkastet: på klubbens språk och i dess valuta (lib/sprak.ts). Samma för nya utkast och när gammalt material letas upp (./gammalt.ts). */
export const utkastVara = (p: Pick<ClubProduct, "id" | "sku" | "title" | "priceSek" | "priceEur" | "mockupUrl">, club: Pick<PocClub, "name" | "land">): DraftProduct => {
  const de = sprakFor(club.land) === "de";
  return { id: p.id, sku: p.sku, title: de ? titelDe(club.name, p.title) : p.title, name: de ? inTextDe(p.title) : inText(catalogProduct(p.sku)?.name ?? p.title), priceSek: prisIValutan(p, club.land), mockupUrl: p.mockupUrl };
};
const undDe = (items: string[]) => {
  const list = [...new Set(items)];
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} und ${list.at(-1)}`;
};
const pricedDe = (products: DraftProduct[]) => undDe(products.map((p) => (p.priceSek > 0 ? `${inTextDe(p.title)} (${texter("de").kr(p.priceSek)})` : inTextDe(p.title))));

/** Texterna till klubbens kanaler på tyska, ur mallar som de svenska. Säsongerna är svenska och används inte här. */
export function contentTextsDe(input: { club: string; sport: string; products: DraftProduct[]; shopUrl: string }): ContentTexts {
  const { club, products, shopUrl } = input;
  const names = undDe(products.map((p) => inTextDe(p.title)));
  const line = "Gemacht für die Tribüne, das Training und den Alltag.";
  const sport = tag(input.sport.split(/[\s,/]+/)[0] ?? "");
  const tags = [`#${tag(club)}`, ...(sport ? [`#${sport}`] : []), "#vereinskollektion", "#vereinsliebe", "#intersport"].join(" ");
  return {
    instagram: [`Die Vereinskollektion von ${club} ist da!`, `${names} in Vereinsfarben und mit unserem Wappen. ${line}`, `Alles wird auf Bestellung gefertigt, und jeder Kauf unterstützt ${club}. Jetzt im Vereinsshop – der Link ist in der Bio.`, tags].join("\n\n"),
    facebook: [`Die eigene Kollektion von ${club} gibt es jetzt in unserem Vereinsshop bei Intersport: ${names}.`, `${line} Alles wird auf Bestellung in Vereinsfarben und mit Vereinswappen gefertigt, und jeder Kauf unterstützt den Verein.`, `Hier bestellen: ${shopUrl}`].join("\n\n"),
    newsletter: {
      subject: `Die Vereinskollektion von ${club} ist im Vereinsshop`,
      body: ["Hallo!", `Die eigene Kollektion von ${club} gibt es jetzt im Vereinsshop bei Intersport: ${pricedDe(products)}.`, `${line} Alles wird bedruckt oder gestrickt, wenn du bestellst, in Vereinsfarben und mit Vereinswappen – und jeder Kauf unterstützt ${club}.`, `Hier bestellen: ${shopUrl}`, `Viele Grüße\n${club}`].join("\n\n"),
    },
  };
}

/** Mejlet från Craft till en tysk klubb. */
export function contentMailDe(input: { club: string; to: string[]; products: DraftProduct[]; shopUrl: string }): ContentMail {
  const { club, products, shopUrl } = input;
  return {
    to: input.to,
    subject: `${club}: Ihre Vereinskollektion ist jetzt im Vereinsshop bei Intersport`,
    body: [
      `Hallo ${club}!`,
      `Ihre Vereinskollektion ist jetzt in Ihrem Vereinsshop bei Intersport: ${pricedDe(products)}. Alles trägt Ihren Namen, Ihre Farben und Ihr Wappen und wird erst gefertigt, wenn jemand bestellt – Sie brauchen kein Lager.`,
      `Ihr Vereinsshop: ${shopUrl}`,
      "Wir haben fertiges Material vorbereitet, das Sie gerne nutzen können: Produktbilder, Texte für Instagram und Facebook, eine Story im richtigen Format und ein Plakat mit QR-Code zum Shop für das Vereinsheim.",
      "Melden Sie sich, wenn Sie etwas ändern möchten.",
      "Viele Grüße\nCraft",
    ].join("\n\n"),
  };
}

/** Texterna och mejlet på klubbens språk. */
export function textsFor(sprak: Sprak, input: { club: string; sport: string; to: string[]; products: DraftProduct[]; shopUrl: string; season: ContentSeason | null; design: string }): { texts: ContentTexts; mail: ContentMail } {
  if (sprak === "de") return { texts: contentTextsDe(input), mail: contentMailDe(input) };
  return { texts: contentTexts(input), mail: contentMail(input) };
}

/** Mejlet från Craft till klubben. Det skickas aldrig härifrån – Craft kopierar det och bifogar innehållspaketet. */
export function contentMail(input: { club: string; to: string[]; products: DraftProduct[]; shopUrl: string; season: ContentSeason | null; design: string }): ContentMail {
  const { club, products, shopUrl, season } = input;
  return {
    to: input.to,
    subject: `${club}: er klubbkollektion finns nu i klubbshoppen hos Intersport`,
    body: [
      `Hej ${club}!`,
      `Nu finns er klubbkollektion i er klubbshop hos Intersport: ${priced(products)}. Allt har ert namn, era färger och ert märke, och görs först när någon beställer – ni behöver inte hålla något lager.`,
      `Er klubbshop: ${shopUrl}`,
      `Vi har gjort färdigt material som ni gärna får använda${season ? ` nu inför ${season.label.toLocaleLowerCase("sv-SE")}` : ""}: bilder på produkterna, texter till Instagram och Facebook, en story i rätt format och en affisch med QR-kod till shoppen att sätta upp i klubbstugan.`,
      "Hör av er om ni vill ändra något.",
      "Hälsningar\nCraft",
    ].join("\n\n"),
  };
}

// ── Utkasten ────────────────────────────────────────────────────────────────

const toDraft = (r: Row): ContentDraft => ({
  id: r.id as string,
  designId: r.design_id as string,
  designName: r.design_name as string,
  clubId: r.club_id as string,
  clubName: r.club_name as string,
  season: (r.season as ContentSeason | null) ?? null,
  shopUrl: r.shop_url as string,
  products: r.products as DraftProduct[],
  texts: r.texts as ContentTexts,
  mail: r.mail as ContentMail,
  status: r.status as DraftStatus,
  sentAt: iso(r.sent_at as Date | null),
  ai: (r.ai as ContentDraft["ai"] | null) ?? undefined,
  forHand: forHandUr(r.for_hand as ForHand | null),
  identitet: (r.identitet as Identitet | null) ?? undefined,
  createdAt: iso(r.created_at as Date)!,
  updatedAt: iso(r.updated_at as Date)!,
});

/** Högst så här många klubbar per anrop – samma omgångar som klubbkollektionen publicerar i. */
export const DRAFTS_MAX_CLUBS = 250;

/**
 * Ett innehållspaket med mejlutkast per klubb, för designens publicerade produkter. `origin` är sajtens publika adress
 * (länken till klubbshoppen). Finns utkastet redan uppdateras det: produkterna och länken alltid, mejlet bara om det
 * inte är skickat, texterna bara om de inte skrivits om med AI. Det som är ändrat för hand (lib/poc/texter.ts) står
 * kvar; av ett ändrat mejl uppdateras bara mottagarna. Klubbar utan publicerade produkter hoppas över.
 */
export async function createDrafts(designId: string, clubIds: string[], opts: { origin: string; season?: ContentSeason | null }) {
  const ids = [...new Set(clubIds)].slice(0, DRAFTS_MAX_CLUBS);
  // Anroparen har redan kontrollerat att designen hör till bolaget.
  const design = await getDesign(designId, null);
  if (!design) throw new ContentError("Designen finns inte.", 404);
  const wanted = new Set(ids);
  const byClub = new Map<string, ClubProduct[]>();
  for (const p of await listClubProducts({ designId, status: "publicerad", bolag: null })) {
    if (wanted.has(p.clubId)) byClub.set(p.clubId, [...(byClub.get(p.clubId) ?? []), p]);
  }
  const season = opts.season ?? null;
  const shoppar = await kanaler((await designensBolag(design.id)) ?? "");
  const rows: { club: PocClub; products: DraftProduct[]; texts: ContentTexts; mail: ContentMail; shopUrl: string; identitet: Identitet }[] = [];
  for (let i = 0; i < ids.length; i += 25) {
    const part = await Promise.all(
      ids.slice(i, i + 25).map(async (clubId) => {
        const list = byClub.get(clubId);
        const club = list?.length ? await pocClub(clubId) : null;
        if (!club || !list) return null;
        // I katalogens ordning: plaggen först och halsduken sist.
        const order = (sku: string) => (pocCatalog().findIndex((c) => c.sku === sku) + 1 || 99) + (catalogProduct(sku)?.kind === "halsduk" ? 100 : 0);
        // På klubbens språk (lib/sprak.ts): tyska och euro för klubbar i Tyskland, annars svenska som förut.
        const sprak = sprakFor(club.land);
        const products: DraftProduct[] = [...list]
          .sort((a, b) => order(a.sku) - order(b.sku) || a.title.localeCompare(b.title, "sv"))
          .map((p) => utkastVara(p, club));
        // Adressen till klubbens shop: kanalens (lib/koppling/kanaler.ts) när en är inställd, annars sajtens egen.
        const shopUrl = lankUr(shoppar, design.id, clubId) ?? `${opts.origin}${intersportPath(clubId)}`;
        const to = await clubEmails(club);
        const { texts, mail } = textsFor(sprak, { club: club.name, sport: club.sport, to, products, shopUrl, season, design: design.name });
        return { club, products, shopUrl, texts, mail, identitet: await identitetAv(club) };
      }),
    );
    rows.push(...part.filter((r): r is NonNullable<typeof r> => !!r));
  }
  if (!rows.length) return { drafts: 0, clubIds: [] as string[], skipped: ids, missingEmail: 0 };
  await q(
    `INSERT INTO poc_content_drafts (id, design_id, design_name, club_id, club_name, season, shop_url, products, texts, mail, identitet)
     SELECT id, $2, $3, club_id, club_name, $4::jsonb, shop_url, products::jsonb, texts::jsonb, mail::jsonb, identitet::jsonb
     FROM unnest($1::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[]) AS t(id, club_id, club_name, shop_url, products, texts, mail, identitet)
     ON CONFLICT (design_id, club_id) DO UPDATE SET
       design_name = EXCLUDED.design_name, club_name = EXCLUDED.club_name, season = EXCLUDED.season, shop_url = EXCLUDED.shop_url,
       products = EXCLUDED.products,
       texts = CASE WHEN poc_content_drafts.ai IS NULL AND (poc_content_drafts.for_hand->>'texter') IS DISTINCT FROM 'true' THEN EXCLUDED.texts ELSE poc_content_drafts.texts END,
       mail = CASE WHEN poc_content_drafts.status <> 'utkast' THEN poc_content_drafts.mail
         WHEN poc_content_drafts.for_hand->>'mejl' = 'true' THEN jsonb_set(poc_content_drafts.mail, '{to}', EXCLUDED.mail->'to')
         ELSE EXCLUDED.mail END,
       identitet = EXCLUDED.identitet,
       updated_at = now()`,
    [
      rows.map(() => newId("ut")),
      design.id,
      design.name,
      season ? JSON.stringify(season) : null,
      rows.map((r) => r.club.id),
      rows.map((r) => r.club.name),
      rows.map((r) => r.shopUrl),
      rows.map((r) => JSON.stringify(r.products)),
      rows.map((r) => JSON.stringify(r.texts)),
      rows.map((r) => JSON.stringify(r.mail)),
      rows.map((r) => JSON.stringify(r.identitet)),
    ],
  );
  const done = new Set(rows.map((r) => r.club.id));
  return { drafts: rows.length, clubIds: [...done], skipped: ids.filter((id) => !done.has(id)), missingEmail: rows.filter((r) => !r.mail.to.length).length };
}

/** Vår egen adress ur utkastets länk till shoppen. Har klubbens shop en egen adress (lib/koppling/kanaler.ts) är det sajtens. */
const egenOrigin = (shopUrl: string, clubId: string) => (shopUrl.endsWith(intersportPath(clubId)) ? new URL(shopUrl).origin : SITE);

/**
 * Materialet följer med när en klubbs produkter görs om med nya uppgifter (./gorOm.ts): fotografierna av de förra
 * plaggen tas bort, så att de görs på nytt, och utkastet får de nya produkterna, namnet och mejlet. Material som redan
 * är skickat till klubben rörs inte.
 */
export async function foljMedMaterialet(clubId: string, produkter: { id: string; designId: string }[]): Promise<void> {
  const designer = [...new Set(produkter.map((p) => p.designId))];
  const utkast = await q("SELECT design_id, club_name, season, shop_url, ai, status FROM poc_content_drafts WHERE club_id = $1 AND design_id = ANY($2)", [clubId, designer]);
  const skickade = new Set(utkast.filter((u) => u.status === "skickat").map((u) => u.design_id));
  const gamla = produkter.filter((p) => !skickade.has(p.designId)).map((p) => p.id);
  for (const id of gamla) for (const kind of ["miljo", "plagg"] as const) await taBortFoto(kind, id);
  const namn = (await pocClub(clubId))?.name;
  for (const u of utkast.filter((x) => x.status === "utkast")) {
    // Texter som AI har skrivit om bär klubbens förra namn: har det ändrats skrivs de från början.
    if (u.ai && u.club_name !== namn) await q("UPDATE poc_content_drafts SET ai = NULL WHERE club_id = $1 AND design_id = $2", [clubId, u.design_id]);
    await createDrafts(u.design_id as string, [clubId], { origin: egenOrigin(u.shop_url as string, clubId), season: u.season as ContentSeason | null });
  }
}

/** Utkastet hör till bolaget i parametern med numret `n`, via sin design. */
const utkastIBolag = (n: number) => `($${n}::text IS NULL OR design_id IN (SELECT id FROM designs WHERE company_id = $${n}))`;

/** `klubbar`: bara de här klubbarnas utkast (säljarens, partnerns eller klubbens), valda i frågan och alltså före gränsen. */
export async function listDrafts(f: { bolag: Bolag; designId?: string; status?: DraftStatus; limit?: number; ids?: string[]; klubbar?: string[] }): Promise<ContentDraft[]> {
  if ((f.ids && !f.ids.length) || (f.klubbar && !f.klubbar.length)) return [];
  const rows = await q(
    `SELECT * FROM poc_content_drafts WHERE ($1::text IS NULL OR design_id = $1) AND ($2::text IS NULL OR status = $2)
       AND ($4::text[] IS NULL OR id = ANY($4)) AND ${utkastIBolag(5)} AND ($6::text[] IS NULL OR club_id = ANY($6))
     ORDER BY updated_at DESC, club_name LIMIT $3`,
    [f.designId ?? null, f.status ?? null, Math.min(Math.max(f.limit ?? 500, 1), 5000), f.ids ?? null, f.bolag, f.klubbar ?? null],
  );
  return rows.map(toDraft);
}

/** Ett utkast som köerna ser det: bara det som behövs för att hitta arbete. */
export type KoUtkast = { id: string; designId: string; clubId: string; /** Bolaget som har designen: AI-bilderna kan vara avstängda hos ett bolag och på hos ett annat. */ companyId: string | null; updatedAt: string; products: Pick<DraftProduct, "id" | "sku">[] };

/** Så många utkast köerna går igenom. Fler än så har ingen kollektion: registret har knappt fem tusen klubbar. */
const KO_MAX = 20_000;

/**
 * Utkasten som serverns köer arbetar med (fotografierna, 3D-bilderna och filmen): de som inte är skickade och som
 * ändrats efter `fran`, i köernas ordning – nyaste först. Alla, inte bara de senaste: i en kollektion för tusen klubbar
 * ska den sista klubben också få sitt material. Därför läses bara id:n och produkternas artikelnummer här; hela
 * utkastet hämtas först när kön ska göra något med det (`listDrafts({ ids })`). `medDeladFilm` tar också med de skickade
 * vars film är godkänd: delningssidan visar den efter att mejlet gått.
 */
export async function koUtkast(fran: number, opts: { medDeladFilm?: boolean } = {}): Promise<KoUtkast[]> {
  const rows = await q(
    `SELECT d.id, d.design_id, d.club_id, d.updated_at, (SELECT company_id FROM designs WHERE id = d.design_id) AS company_id,
       (SELECT coalesce(jsonb_agg(jsonb_build_array(e->>'id', e->>'sku') ORDER BY n), '[]'::jsonb)
          FROM jsonb_array_elements(d.products) WITH ORDINALITY AS t(e, n)) AS p
     FROM poc_content_drafts d
     WHERE d.updated_at >= $1 AND (d.status = 'utkast' OR ($3 AND EXISTS (SELECT 1 FROM poc_material_godkant g WHERE g.draft_id = d.id AND g.format = 'film')))
     ORDER BY d.updated_at DESC, d.club_name LIMIT $2`,
    [new Date(fran), KO_MAX, Boolean(opts.medDeladFilm)],
  );
  return rows.map((r) => ({
    id: r.id as string,
    designId: r.design_id as string,
    clubId: r.club_id as string,
    companyId: (r.company_id as string) ?? null,
    updatedAt: iso(r.updated_at as Date)!,
    products: ((r.p as [string, string][]) ?? []).map(([id, sku]) => ({ id, sku })),
  }));
}

/** Utkasten per design: hur många, hur många skickade och hur många utan e-post. */
export async function draftDesigns(bolag: Bolag): Promise<{ designId: string; designName: string; drafts: number; sent: number; noEmail: number; updatedAt: string }[]> {
  const rows = await q(
    `SELECT design_id, max(design_name) AS design_name, count(*)::int AS n, count(*) FILTER (WHERE status = 'skickat')::int AS sent,
       count(*) FILTER (WHERE jsonb_array_length(mail->'to') = 0)::int AS no_email, max(updated_at) AS updated_at
     FROM poc_content_drafts WHERE ${utkastIBolag(1)} GROUP BY design_id ORDER BY max(updated_at) DESC`,
    [bolag],
  );
  return rows.map((r) => ({ designId: r.design_id as string, designName: r.design_name as string, drafts: Number(r.n), sent: Number(r.sent), noEmail: Number(r.no_email), updatedAt: iso(r.updated_at as Date)! }));
}

export async function getDraft(id: string, bolag: Bolag): Promise<ContentDraft | null> {
  const [r] = await q(`SELECT * FROM poc_content_drafts WHERE id = $1 AND ${utkastIBolag(2)}`, [id, bolag]);
  return r ? toDraft(r) : null;
}

/** Utkastet som det lämnar servern: modellen och tiden för AI-omskrivningen, aldrig vad anropet kostade. */
export const utanKostnad = (d: ContentDraft): ContentDraft => (d.ai ? { ...d, ai: { ...d.ai, costSek: 0 } } : d);

/** Markerar utkastet som skickat (Craft har skickat mejlet själv), eller som utkast igen. */
export async function setDraftStatus(id: string, status: DraftStatus, bolag: Bolag): Promise<ContentDraft | null> {
  // Den nya tiden ska inte få godkännanden från innan stämpeln att se inaktuella ut (lib/poc/material.ts, som läser den här filen).
  await (await import("./material")).stamplaAldre(id).catch((e) => console.error("poc/content stämpla", id, e instanceof Error ? e.message : e));
  const [r] = await q(`UPDATE poc_content_drafts SET status = $2, sent_at = CASE WHEN $2 = 'skickat' THEN now() ELSE NULL END, updated_at = now() WHERE id = $1 AND ${utkastIBolag(3)} RETURNING *`, [id, status, bolag]);
  return r ? toDraft(r) : null;
}

// ── Skriv om med AI (bara på knapptryck) ────────────────────────────────────

const REWRITE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["instagram", "facebook", "newsletterSubject", "newsletterBody"],
  properties: { instagram: { type: "string" }, facebook: { type: "string" }, newsletterSubject: { type: "string" }, newsletterBody: { type: "string" } },
};

const REWRITER = `Du skriver om texter som en svensk idrottsförening publicerar när föreningens egna kläder – klubbkollektionen – finns i klubbshoppen hos Intersport.
Plaggen har inget varumärke: nämn inget klädmärke och ingen tillverkare, varken i texten eller bland hashtaggarna.
Behåll alla fakta: föreningens namn, produkterna, priserna och länken (exakt som den står). Hitta inte på något nytt – inga rabatter, datum, spelare eller erbjudanden.
Skriv naturlig, varm och kort svenska som en förening skriver själv. Inga emojis. Instagram: högst 600 tecken plus hashtaggarna, utan länk (länken ligger i bion). Facebook: högst 500 tecken, med länken. Nyhetsbrev: en ämnesrad på högst 70 tecken och en kort text med länken.`;

/** Samma uppdrag på tyska, för klubbar i Tyskland. */
const REWRITER_DE = `Du überarbeitest Texte, die ein deutscher Sportverein veröffentlicht, wenn die eigene Kleidung des Vereins – die Vereinskollektion – im Vereinsshop bei Intersport erhältlich ist.
Die Kleidung ist markenlos: Nenne keine Kleidungsmarke und keinen Hersteller, weder im Text noch in den Hashtags.
Behalte alle Fakten: den Namen des Vereins, die Produkte, die Preise und den Link (genau wie er dasteht). Erfinde nichts Neues – keine Rabatte, Termine, Spieler oder Angebote.
Schreibe natürliches, warmes und kurzes Deutsch, so wie ein Verein selbst schreibt. Keine Emojis. Instagram: höchstens 600 Zeichen plus Hashtags, ohne Link (der Link ist in der Bio). Facebook: höchstens 500 Zeichen, mit dem Link. Newsletter: eine Betreffzeile mit höchstens 70 Zeichen und ein kurzer Text mit dem Link.`;
/** Uppdraget och raden före länken, på klubbens språk. */
export const omskrivning = (sprak: Sprak) => (sprak === "de" ? { uppdrag: REWRITER_DE, lank: "Hier bestellen:" } : { uppdrag: REWRITER, lank: "Handla här:" });

const rewriteLimit = new Map<string, number[]>();

/** Skriver om utkastets texter med gpt-5-mini och loggar kostnaden. Mejlet till klubben rörs inte. */
export async function rewriteDraft(id: string, bolag: Bolag, vem?: Vem): Promise<{ draft: ContentDraft; costSek: number }> {
  if (!hasOpenAIKey("texter", bolag)) throw new ContentError("AI-texterna är inte påslagna.", 503);
  const draft = await getDraft(id, bolag);
  if (!draft) throw new ContentError("Utkastet finns inte.", 404);
  const now = Date.now();
  const recent = (rewriteLimit.get("alla") ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= envInt("POC_SKRIV_OM_PER_HOUR", 30)) throw new ContentError("Många texter har skrivits om den senaste timmen. Försök igen om en stund.", 429);
  rewriteLimit.set("alla", [...recent, now]);
  const sprak = sprakFor((await pocClub(draft.clubId))?.land);
  const { uppdrag, lank } = omskrivning(sprak);
  const facts = [
    `Förening: ${draft.clubName}`,
    `Produkter: ${(sprak === "de" ? pricedDe : priced)(draft.products)}`,
    `Länk till klubbshoppen: ${draft.shopUrl}`,
    draft.season && sprak === "sv" ? `Säsong: ${draft.season.label} – ${draft.season.line}` : "",
    "",
    `Instagram:\n${draft.texts.instagram}`,
    `Facebook:\n${draft.texts.facebook}`,
    `Nyhetsbrevets ämnesrad: ${draft.texts.newsletter.subject}`,
    `Nyhetsbrevet:\n${draft.texts.newsletter.body}`,
  ].join("\n");
  let out: { instagram: string; facebook: string; newsletterSubject: string; newsletterBody: string };
  let cost = 0;
  try {
    const res = await medAi({ companyId: bolag ?? (await designensBolag(draft.designId)), vem, designId: draft.designId, clubId: draft.clubId, ref: id }, () => openai("texter").responses.create({
      model: REWRITE_MODEL,
      reasoning: { effort: "low" },
      input: [
        { role: "system", content: uppdrag },
        { role: "user", content: facts },
      ],
      text: { format: { type: "json_schema", name: "klubbtexter", schema: REWRITE_SCHEMA, strict: true } },
    }));
    const usage = usageOf(res.usage);
    cost = costSek(REWRITE_MODEL, usage);
    out = JSON.parse(res.output_text);
    await logCall({ what: "text", model: REWRITE_MODEL, ref: id, ok: true, costSek: cost, usage });
  } catch (e) {
    await logCall({ what: "text", model: REWRITE_MODEL, ref: id, ok: false, costSek: cost, error: errorMessage(e) });
    throw new ContentError("Språkmodellen kunde inte skriva om texterna just nu.", 502);
  }
  // Länken till shoppen ska alltid finnas kvar där den stod.
  const withLink = (text: string) => (text.includes(draft.shopUrl) ? text.trim() : `${text.trim()}\n\n${lank} ${draft.shopUrl}`);
  const texts: ContentTexts = {
    instagram: out.instagram.trim() || draft.texts.instagram,
    facebook: withLink(out.facebook || draft.texts.facebook),
    newsletter: { subject: out.newsletterSubject.trim().slice(0, 120) || draft.texts.newsletter.subject, body: withLink(out.newsletterBody || draft.texts.newsletter.body) },
  };
  const ai = { model: REWRITE_MODEL, costSek: Math.round(cost * 10000) / 10000, at: new Date().toISOString(), varor: varorAvtryck(draft) };
  await (await import("./material")).stamplaAldre(id).catch(() => {});
  const [r] = await q("UPDATE poc_content_drafts SET texts = $2, ai = $3, for_hand = for_hand - 'texter' - 'varor', updated_at = now() WHERE id = $1 RETURNING *", [id, JSON.stringify(texts), JSON.stringify(ai)]);
  await logga({ handelse: "ai_text", vem, companyId: bolag, designId: draft.designId, clubId: draft.clubId, ai: { funktion: "Texterna omskrivna", modell: REWRITE_MODEL }, detalj: { utkast: id } });
  return { draft: toDraft(r), costSek: cost };
}

// ── Bilderna: story och affisch ─────────────────────────────────────────────

const HEAD_FONT = "anton.ttf";
const LABEL_FONT = "jockey-one.ttf";
const INK = "#1D1D1F";
const SOFT = "#F3F2EF";

type Line = { d: string; w: number };
type Block = { rows: Line[]; cap: number; step: number; w: number; h: number };

const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
const up = (s: string) => s.toLocaleUpperCase("sv-SE");
const uri = (buf: Buffer, type: "png" | "jpeg") => `data:image/${type};base64,${buf.toString("base64")}`;

/** Konturen som SVG-bana (som i lib/scarfMedia.ts): texten ritas ur typsnittsfilen och blir likadan på alla datorer. */
function pathData(commands: PathCommand[]) {
  const r = (v: number) => (Math.round(v * 100) / 100).toString();
  return commands
    .map((c) => {
      if (c.type === "M" || c.type === "L") return `${c.type}${r(c.x)} ${r(c.y)}`;
      if (c.type === "C") return `C${r(c.x1)} ${r(c.y1)} ${r(c.x2)} ${r(c.y2)} ${r(c.x)} ${r(c.y)}`;
      if (c.type === "Q") return `Q${r(c.x1)} ${r(c.y1)} ${r(c.x)} ${r(c.y)}`;
      return "Z";
    })
    .join("");
}

function line(font: Font, text: string, size: number, spacing = 0): Line {
  const opts = { letterSpacing: spacing };
  return { d: pathData(font.getPath(text, 0, 0, size, opts).commands), w: Math.max(0, font.getAdvanceWidth(text, size, opts) - spacing * size) };
}

const capOf = (font: Font, size: number) => -font.getPath("H", 0, 0, size).getBoundingBox().y1 || size * 0.7;

/** Texten så stor som får plats på högst `lines` rader inom bredden. */
function fit(font: Font, text: string, o: { width: number; max: number; min: number; lines: number; spacing?: number; leading?: number }): Block {
  const words = text.split(/\s+/).filter(Boolean);
  const build = (size: number) => {
    const rows: string[] = [];
    for (const word of words) {
      const last = rows.at(-1);
      if (last !== undefined && line(font, `${last} ${word}`, size, o.spacing).w <= o.width) rows[rows.length - 1] = `${last} ${word}`;
      else rows.push(word);
    }
    return rows.map((r) => line(font, r, size, o.spacing));
  };
  let size = o.max;
  let rows = build(size);
  while (size > o.min && (rows.length > o.lines || rows.some((r) => r.w > o.width))) {
    size = Math.max(o.min, size - Math.max(2, Math.round(size * 0.04)));
    rows = build(size);
  }
  const cap = capOf(font, size);
  const step = cap * (o.leading ?? 1.32);
  return { rows, cap, step, w: Math.max(...rows.map((r) => r.w), 0), h: cap + step * (rows.length - 1) };
}

function draw(b: Block, x: number, y: number, fill: string, align: "left" | "center" = "left", opacity = 1) {
  return b.rows
    .map((r, i) => `<path d="${r.d}" transform="translate(${n1(align === "center" ? x - r.w / 2 : x)} ${n1(y + b.cap + i * b.step)})" fill="${fill}"${opacity < 1 ? ` opacity="${opacity}"` : ""}/>`)
    .join("");
}

const lum = (hex: string) => {
  const [r, g2, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g2 + 0.114 * b;
};
const onColor = (hex: string) => (lum(hex) < 150 ? "#FFFFFF" : "#111111");

/** Bilden sätts i klubbens mörkaste färg; accenten är en klubbfärg som syns mot den. */
export function lookOf(colors: string[]) {
  const sorted = [...colors].sort((a, b) => lum(a) - lum(b));
  const stage = sorted[0] && lum(sorted[0]) < 170 ? sorted[0] : "#111111";
  const accent = colors.find((c) => Math.abs(lum(c) - lum(stage)) > 70) ?? onColor(stage);
  return { stage, onStage: onColor(stage), accent, onAccent: onColor(accent) };
}

export async function crestOf(club: PocClub): Promise<Buffer | null> {
  if (arEgetMarke(club.logo)) return readAsset(club.logo);
  for (const dir of ["logos-hd", "logos"]) {
    const f = await readFile(path.join(CLUBS_DIR, dir, `${club.id}.png`)).catch(() => null);
    if (f) return f;
  }
  return readAsset(club.logo);
}

/** Märket i en ruta som är `h` hög, med klubbens namn bredvid om märket inte redan är brett. */
async function mark(crest: Buffer | null, name: string, label: Font, x: number, y: number, h: number, color: string) {
  let svg = "";
  let w = 0;
  if (crest) {
    const meta = await sharp(crest).metadata();
    const ar = (meta.width || 1) / (meta.height || 1);
    const [cw, ch] = ar > 2.6 ? [h * 2.6, (h * 2.6) / ar] : [h * ar, h];
    const img = uri(await sharp(crest).resize({ width: Math.round(cw * 2), height: Math.round(ch * 2), fit: "inside" }).png().toBuffer(), "png");
    svg += `<image xlink:href="${img}" x="${n1(x)}" y="${n1(y + (h - ch) / 2)}" width="${n1(cw)}" height="${n1(ch)}"/>`;
    w = cw;
    if (ar > 1.7) return svg;
  }
  const size = h * 0.36;
  const r = line(label, up(name), size, 0.06);
  svg += `<path d="${r.d}" transform="translate(${n1(x + w + (w ? h * 0.24 : 0))} ${n1(y + (h + capOf(label, size)) / 2)})" fill="${color}"/>`;
  return svg;
}

/** En bild beskuren till rutan. `top` är hur stor del av överskottet på höjden som skärs bort upptill. */
async function cover(img: Buffer, w: number, h: number, top = 0.5) {
  const [W, H] = [Math.round(w), Math.round(h)];
  const meta = await sharp(img).metadata();
  const scale = Math.max(W / (meta.width || W), H / (meta.height || H));
  const [sw, sh] = [Math.max(W, Math.round((meta.width || W) * scale)), Math.max(H, Math.round((meta.height || H) * scale))];
  const fitted = await sharp(img).resize(sw, sh, { fit: "fill" }).toBuffer();
  return uri(await sharp(fitted).extract({ left: Math.floor((sw - W) / 2), top: Math.round((sh - H) * top), width: W, height: H }).jpeg({ quality: 88 }).toBuffer(), "jpeg");
}

/** Produkterna i rundade kort, centrerade i rutan: en, två i bredd eller två gånger två. */
async function cards(images: Buffer[], box: { x: number; y: number; w: number; h: number }, gap: number, scale: number, id: string) {
  const list = images.slice(0, 4);
  if (!list.length) return "";
  const cols = list.length === 1 ? 1 : 2;
  const rows = list.length <= 2 ? 1 : 2;
  const size = Math.floor(Math.min((box.w - gap * (cols - 1)) / cols, (box.h - gap * (rows - 1)) / rows, list.length === 1 ? box.w * 0.82 : Infinity));
  const total = { w: size * cols + gap * (cols - 1), h: size * rows + gap * (rows - 1) };
  const x0 = box.x + (box.w - total.w) / 2;
  const y0 = box.y + (box.h - total.h) / 2;
  let svg = "";
  for (const [i, img] of list.entries()) {
    // En ensam produkt på sista raden står i mitten.
    const alone = list.length % cols !== 0 && i === list.length - 1;
    const [cx, cy] = [x0 + (i % cols) * (size + gap) + (alone ? (size + gap) / 2 : 0), y0 + Math.floor(i / cols) * (size + gap)];
    const rx = n1(size * 0.07);
    svg += `<clipPath id="${id}${i}"><rect x="${n1(cx)}" y="${n1(cy)}" width="${size}" height="${size}" rx="${rx}"/></clipPath>`;
    svg += `<rect x="${n1(cx)}" y="${n1(cy)}" width="${size}" height="${size}" rx="${rx}" fill="${SOFT}"/>`;
    svg += `<image xlink:href="${await cover(img, size * scale, size * scale)}" x="${n1(cx)}" y="${n1(cy)}" width="${size}" height="${size}" clip-path="url(#${id}${i})"/>`;
    svg += `<rect x="${n1(cx + 0.5)}" y="${n1(cy + 0.5)}" width="${size - 1}" height="${size - 1}" rx="${rx}" fill="none" stroke="#000000" stroke-opacity="0.08"/>`;
  }
  return svg;
}

function qr(link: string, x: number, y: number, size: number) {
  const code = QRCode.create(link, { errorCorrectionLevel: "M" });
  const count = code.modules.size;
  const cell = Math.floor((size * 2) / count) / 2;
  const pad = (size - cell * count) / 2;
  let d = "";
  for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (code.modules.get(r, c)) d += `M${x + pad + c * cell} ${y + pad + r * cell}h${cell}v${cell}h${-cell}z`;
  return `<path d="${d}" fill="#111111" shape-rendering="crispEdges"/>`;
}

const open = (w: number, h: number, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">`;
const toJpg = (svg: string) => sharp(Buffer.from(svg), { unlimited: true }).flatten({ background: "#FFFFFF" }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();

/** Adressen som den skrivs ut: utan protokoll och www. */
const linkLabel = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

type MediaAssets = { club: PocClub; crest: Buffer | null; mockups: Buffer[]; scenes: Buffer[]; head: Font; label: Font; t: Texter; markning: Markning };

/** AI-märkningen i formatets AI-bild, när bolagets inställning är "i bilden". `h` är märkningens höjd i formatets mått. */
const aiEtikett = (a: MediaAssets, h: number, maxW: number) => (a.markning.placering === "i" && a.scenes.length ? etikett(a.markning, "komposit", h, maxW) : null);

/** Texterna och mejlet som plattformen själv skriver dem för utkastet, utan AI och ändringar för hand. */
export async function standardTexter(draft: ContentDraft): Promise<{ texts: ContentTexts; mail: ContentMail }> {
  const club = await materialKlubb(draft);
  return textsFor(sprakFor(club.land), { club: draft.clubName, sport: club.sport, to: draft.mail.to, products: draft.products, shopUrl: draft.shopUrl, season: draft.season, design: draft.designName });
}

/** Klubben som materialet ritas för: ur registret, eller bara namnet när klubben inte finns kvar där. */
export const materialKlubb = async (draft: Pick<ContentDraft, "clubId" | "clubName">): Promise<PocClub> =>
  (await pocClub(draft.clubId)) ?? { id: draft.clubId, name: draft.clubName, colors: ["#111111", "#FFFFFF"], logo: "", county: "", municipality: "", sport: "", registry: false };

/** Bolagets AI-märkning som den står i klubbens bilder och film, på klubbens språk. `tre`: för bilderna av plaggen i 3D, som är modeller och har sin egen text. */
export async function klubbensMarkning(draft: Pick<ContentDraft, "designId" | "clubId" | "clubName">, slag: "bild" | "tre" = "bild", strikt = false): Promise<Markning> {
  const [m, club] = await Promise.all([markningForDesign(draft.designId, strikt), materialKlubb(draft)]);
  const sprak = sprakFor(club.land);
  return slag === "tre" ? { ...m, text: texter(sprak).aiMarkningTre } : paSpraket(m, sprak);
}

async function mediaAssets(draft: ContentDraft, ctx: FetchCtx, markning: Markning): Promise<MediaAssets> {
  const club = await materialKlubb(draft);
  const scenes = await scenePhotos(draft.products.map((p) => p.id)).catch(() => new Map<string, string>());
  const [crest, mockups, photos, head, label] = await Promise.all([
    crestOf(club).catch(() => null),
    Promise.all(draft.products.map((p) => fetchImage(p.mockupUrl, ctx))),
    Promise.all(draft.products.flatMap((p) => (scenes.get(p.id) ? [fetchImage(scenes.get(p.id)!, ctx)] : []))),
    loadFontFile(HEAD_FONT),
    loadFontFile(LABEL_FONT),
  ]);
  return { club, crest, mockups: mockups.filter((m): m is Buffer => !!m), scenes: photos.filter((m): m is Buffer => !!m), head, label, t: texter(sprakFor(club.land)), markning };
}

// Kollektionens namn och de andra fasta texterna i bilderna står i lib/sprak.ts, på klubbens språk.

const STORY = { w: 1080, h: 1920, p: 80, top: 250, bottom: 340 };

/** Storyn, 1080 × 1920: miljöbilden i hela bilden om den finns, annars produkterna på klubbens färg. Inget viktigt i appens knappytor upptill och nedtill. */
async function storyImage(draft: ContentDraft, a: MediaAssets) {
  const { w: W, h: H, p: P, top, bottom } = STORY;
  const look = lookOf(a.club.colors);
  const head = fit(a.head, up(a.t.kollektion), { width: W - P * 2, max: 132, min: 64, lines: 2 });
  const sub = fit(a.label, (a.t.lang === "sv" ? draft.season?.hook : undefined) ?? a.t.nyttIShoppen, { width: W - P * 2, max: 46, min: 30, lines: 2, leading: 1.45 });
  const cta = fit(a.label, up(a.t.handlaIShoppen), { width: W - P * 2 - 80, max: 34, min: 24, lines: 1, spacing: 0.06 });
  const ctaH = 34 * 1.9;
  const ctaY = H - bottom - ctaH;
  let svg = open(W, H) + `<rect width="${W}" height="${H}" fill="${look.stage}"/>`;
  if (a.scenes[0]) {
    const subY = ctaY - 44 - sub.h;
    const headY = subY - 26 - head.h;
    svg += `<image xlink:href="${await cover(a.scenes[0], W, H, 0.35)}" width="${W}" height="${H}"/>`;
    svg += `<defs><linearGradient id="ner" x1="0" y1="0" x2="0" y2="1"><stop offset="${n1(Math.max(0.3, (headY - 360) / H))}" stop-color="${look.stage}" stop-opacity="0"/><stop offset="${n1((headY - 30) / H)}" stop-color="${look.stage}" stop-opacity="0.92"/><stop offset="1" stop-color="${look.stage}"/></linearGradient><linearGradient id="upp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000000" stop-opacity="0.5"/><stop offset="1" stop-color="#000000" stop-opacity="0"/></linearGradient></defs>`;
    svg += `<rect width="${W}" height="520" fill="url(#upp)"/><rect width="${W}" height="${H}" fill="url(#ner)"/>`;
    svg += await mark(a.crest, draft.clubName, a.label, P, top, 104, "#FFFFFF");
    const ai = await aiEtikett(a, 58, W - P * 2);
    if (ai) svg += pa(ai, P, headY - 34 - ai.h);
    svg += draw(head, P, headY, look.onStage) + draw(sub, P, subY, look.onStage, "left", 0.9);
  } else {
    svg += await mark(a.crest, draft.clubName, a.label, P, top, 104, look.onStage);
    const headY = top + 104 + 56;
    svg += draw(head, P, headY, look.onStage);
    const subY = headY + head.h + 28;
    svg += draw(sub, P, subY, look.onStage, "left", 0.9);
    const gridY = subY + sub.h + 56;
    svg += await cards(a.mockups, { x: P, y: gridY, w: W - P * 2, h: ctaY - 48 - gridY }, 32, 1.5, "s");
  }
  const pillW = cta.w + 80;
  svg += `<rect x="${P}" y="${ctaY}" width="${n1(pillW)}" height="${n1(ctaH)}" rx="${n1(ctaH / 2)}" fill="${look.accent}"/>` + draw(cta, P + pillW / 2, ctaY + (ctaH - cta.cap) / 2, look.onAccent, "center");
  return toJpg(`${svg}</svg>`);
}

/**
 * Affischen i A4 till klubbstugan: rubriken, produkterna (och miljöbilden om den finns) och en QR-kod till
 * klubbshoppen. Vit botten för en vanlig skrivare. Ritas i halv storlek och görs dubbelt så stor – 2480 × 3508 punkter.
 */
async function posterImage(draft: ContentDraft, a: MediaAssets) {
  const [W, H, P] = [1240, 1754, 84];
  const look = lookOf(a.club.colors);
  const width = W - P * 2;
  let svg = open(W, H, 2) + `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`;
  svg += await mark(a.crest, draft.clubName, a.label, P, 72, 84, INK);
  const head = fit(a.head, up(a.t.kollektion), { width, max: 132, min: 64, lines: 2 });
  const sub = fit(a.label, (a.t.lang === "sv" ? draft.season?.line : undefined) ?? a.t.pastaende, { width, max: 40, min: 28, lines: 2, leading: 1.45 });
  const headY = 72 + 84 + 56;
  svg += draw(head, P, headY, INK) + draw(sub, P, headY + head.h + 26, "#55555A");
  const textEnd = headY + head.h + 26 + sub.h;

  // Nederst: uppmaningen och adressen till vänster, QR-koden i klubbens färg till höger.
  const zoneH = 420;
  const zoneY = H - P - zoneH;
  const side = 332;
  const left = width - side - 40;
  const call = fit(a.head, up(a.t.handlaIShoppen), { width: left, max: 84, min: 44, lines: 2 });
  const address = linkLabel(draft.shopUrl);
  const where = fit(a.label, address.length <= 44 ? address : a.t.klubbshoppen, { width: left, max: 34, min: 22, lines: 1 });
  const note = fit(a.label, a.t.stottar(draft.clubName), { width: left, max: 28, min: 20, lines: 2, leading: 1.45 });
  const textH = call.h + 22 + where.h + 18 + note.h;
  const ty = zoneY + (zoneH - textH) / 2;
  svg += draw(call, P, ty, INK) + draw(where, P, ty + call.h + 22, look.stage === "#111111" ? INK : look.stage) + draw(note, P, ty + call.h + 22 + where.h + 18, "#6E6E73");
  const x = W - P - side;
  const box = side - 72;
  const scan = fit(a.label, up(a.t.skannaKoden), { width: box, max: 36, min: 24, lines: 1, spacing: 0.06 });
  svg += `<rect x="${x}" y="${zoneY}" width="${side}" height="${zoneH}" rx="40" fill="${look.stage}"/><rect x="${x + 36}" y="${zoneY + 36}" width="${box}" height="${box}" rx="18" fill="#FFFFFF"/>`;
  svg += qr(draft.shopUrl, x + 36 + 14, zoneY + 36 + 14, box - 28);
  svg += draw(scan, x + side / 2, zoneY + 36 + box + (zoneH - 36 - box - scan.cap) / 2, look.onStage, "center");

  // Mitten: miljöbilden till vänster och produkterna till höger, eller bara produkterna.
  const area = { x: P, y: textEnd + 48, w: width, h: zoneY - 48 - (textEnd + 48) };
  if (a.scenes[0]) {
    const photoW = Math.round(area.w * 0.56);
    svg += `<clipPath id="foto"><rect x="${area.x}" y="${area.y}" width="${photoW}" height="${area.h}" rx="28"/></clipPath>`;
    svg += `<image xlink:href="${await cover(a.scenes[0], photoW * 2, area.h * 2, 0.3)}" x="${area.x}" y="${area.y}" width="${photoW}" height="${area.h}" clip-path="url(#foto)"/>`;
    const ai = await aiEtikett(a, 44, photoW - 40);
    if (ai) svg += pa(ai, area.x + 20, area.y + area.h - 20 - ai.h);
    const rest = { x: area.x + photoW + 28, y: area.y, w: area.w - photoW - 28, h: area.h };
    const list = a.mockups.slice(0, 2);
    const size = Math.min(rest.w, (rest.h - 28 * (list.length - 1)) / Math.max(1, list.length));
    for (const [i, img] of list.entries()) {
      const cy = rest.y + i * (size + 28);
      svg += `<clipPath id="p${i}"><rect x="${n1(rest.x)}" y="${n1(cy)}" width="${n1(size)}" height="${n1(size)}" rx="24"/></clipPath><rect x="${n1(rest.x)}" y="${n1(cy)}" width="${n1(size)}" height="${n1(size)}" rx="24" fill="${SOFT}"/>`;
      svg += `<image xlink:href="${await cover(img, size * 2, size * 2)}" x="${n1(rest.x)}" y="${n1(cy)}" width="${n1(size)}" height="${n1(size)}" clip-path="url(#p${i})"/>`;
    }
  } else {
    svg += await cards(a.mockups, area, 28, 2, "p");
  }
  return toJpg(`${svg}</svg>`);
}

/**
 * Inlägget i flödet: 1080 × 1350 (4:5, Instagram) eller 1080 × 1080 (1:1, Facebook och Instagram). Miljöbilden i hela
 * bilden med rubriken nederst, om den finns; annars märket, rubriken och produkterna på klubbens färg.
 */
async function feedImage(draft: ContentDraft, a: MediaAssets, W: number, H: number) {
  const P = 72;
  const look = lookOf(a.club.colors);
  const head = fit(a.head, up(a.t.kollektion), { width: W - P * 2, max: H > W ? 112 : 96, min: 56, lines: 2 });
  const sub = fit(a.label, (a.t.lang === "sv" ? draft.season?.hook : undefined) ?? a.t.nyttIShoppen, { width: W - P * 2, max: 40, min: 26, lines: 2, leading: 1.45 });
  let svg = open(W, H) + `<rect width="${W}" height="${H}" fill="${look.stage}"/>`;
  if (a.scenes[0]) {
    const subY = H - P - sub.h;
    const headY = subY - 22 - head.h;
    svg += `<image xlink:href="${await cover(a.scenes[0], W, H, 0.4)}" width="${W}" height="${H}"/>`;
    svg += `<defs><linearGradient id="fner" x1="0" y1="0" x2="0" y2="1"><stop offset="${n1(Math.max(0.2, (headY - 260) / H))}" stop-color="${look.stage}" stop-opacity="0"/><stop offset="${n1((headY - 20) / H)}" stop-color="${look.stage}" stop-opacity="0.9"/><stop offset="1" stop-color="${look.stage}"/></linearGradient><linearGradient id="fupp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000000" stop-opacity="0.45"/><stop offset="1" stop-color="#000000" stop-opacity="0"/></linearGradient></defs>`;
    svg += `<rect width="${W}" height="300" fill="url(#fupp)"/><rect width="${W}" height="${H}" fill="url(#fner)"/>`;
    svg += await mark(a.crest, draft.clubName, a.label, P, P, 84, "#FFFFFF");
    const ai = await aiEtikett(a, 50, W - P * 2);
    if (ai) svg += pa(ai, P, headY - 28 - ai.h);
    svg += draw(head, P, headY, look.onStage) + draw(sub, P, subY, look.onStage, "left", 0.9);
  } else {
    svg += await mark(a.crest, draft.clubName, a.label, P, P, 84, look.onStage);
    const headY = P + 84 + 44;
    svg += draw(head, P, headY, look.onStage);
    const subY = headY + head.h + 22;
    svg += draw(sub, P, subY, look.onStage, "left", 0.9);
    const gridY = subY + sub.h + 44;
    svg += await cards(a.mockups, { x: P, y: gridY, w: W - P * 2, h: H - P - gridY }, 28, 1.5, "f");
  }
  return toJpg(`${svg}</svg>`);
}

/**
 * Webbannern, 1920 × 640 (3:1) till klubbens webbplats: märket, rubriken och knappen till vänster på klubbens färg,
 * miljöbilden eller produkterna till höger.
 */
async function bannerImage(draft: ContentDraft, a: MediaAssets) {
  const [W, H, P] = [1920, 640, 72];
  const look = lookOf(a.club.colors);
  const textW = 820;
  let svg = open(W, H) + `<rect width="${W}" height="${H}" fill="${look.stage}"/>`;
  const right = { x: P + textW + 60, y: P, w: W - P * 2 - textW - 60, h: H - P * 2 };
  if (a.scenes[0]) {
    const x = W - Math.round(W * 0.5);
    svg += `<image xlink:href="${await cover(a.scenes[0], W * 0.5, H, 0.35)}" x="${x}" y="0" width="${Math.round(W * 0.5)}" height="${H}"/>`;
    svg += `<defs><linearGradient id="bsida" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${look.stage}"/><stop offset="1" stop-color="${look.stage}" stop-opacity="0"/></linearGradient></defs><rect x="${x}" y="0" width="260" height="${H}" fill="url(#bsida)"/>`;
    const ai = await aiEtikett(a, 42, W * 0.5 - 280);
    if (ai) svg += pa(ai, W - 28 - ai.w, H - 28 - ai.h);
  } else {
    svg += await cards(a.mockups, right, 28, 1.5, "b");
  }
  svg += await mark(a.crest, draft.clubName, a.label, P, P, 76, look.onStage);
  const head = fit(a.head, up(a.t.kollektion), { width: textW, max: 104, min: 56, lines: 2 });
  const sub = fit(a.label, (a.t.lang === "sv" ? draft.season?.hook : undefined) ?? a.t.nyttIShoppen, { width: textW, max: 34, min: 24, lines: 1 });
  const cta = fit(a.label, up(a.t.tillShoppen), { width: textW - 80, max: 28, min: 20, lines: 1, spacing: 0.06 });
  const ctaH = 28 * 1.9;
  const ctaY = H - P - ctaH;
  const subY = ctaY - 36 - sub.h;
  const headY = subY - 22 - head.h;
  svg += draw(head, P, headY, look.onStage) + draw(sub, P, subY, look.onStage, "left", 0.9);
  const pillW = cta.w + 80;
  svg += `<rect x="${P}" y="${ctaY}" width="${n1(pillW)}" height="${n1(ctaH)}" rx="${n1(ctaH / 2)}" fill="${look.accent}"/>` + draw(cta, P + pillW / 2, ctaY + (ctaH - cta.cap) / 2, look.onAccent, "center");
  return toJpg(`${svg}</svg>`);
}

/**
 * Säljbladet i A4 till Intersports klubbsäljare (krav 8.1): märket, kollektionen, varje produkt med bild och pris, och
 * en QR-kod till klubbshoppen. Vit botten för en vanlig skrivare; ritas i halv storlek och görs dubbelt så stort.
 */
async function saljbladImage(draft: ContentDraft, a: MediaAssets) {
  const [W, H, P] = [1240, 1754, 84];
  const look = lookOf(a.club.colors);
  const width = W - P * 2;
  let svg = open(W, H, 2) + `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`;
  svg += await mark(a.crest, draft.clubName, a.label, P, 72, 84, INK);
  const head = fit(a.head, up(a.t.kollektion), { width, max: 96, min: 52, lines: 2 });
  const sub = fit(a.label, `${draft.designName} · ${a.t.produkter(draft.products.length)}`, { width, max: 32, min: 22, lines: 1 });
  const headY = 72 + 84 + 48;
  svg += draw(head, P, headY, INK) + draw(sub, P, headY + head.h + 22, "#55555A");
  const top = headY + head.h + 22 + sub.h + 48;
  // Produkterna två i bredd: bilden, namnet och priset.
  const zoneH = 300;
  const zoneY = H - P - zoneH;
  const list = draft.products.slice(0, 6);
  const cols = 2;
  const rows = Math.max(1, Math.ceil(list.length / cols));
  const gap = 28;
  const cellW = (width - gap) / cols;
  const cellH = (zoneY - 40 - top - gap * (rows - 1)) / rows;
  const labelH = 96;
  const imgSize = Math.min(cellW, cellH - labelH);
  for (const [i, p] of list.entries()) {
    const cx = P + (i % cols) * (cellW + gap);
    const cy = top + Math.floor(i / cols) * (cellH + gap);
    const img = a.mockups[draft.products.indexOf(p)];
    const ix = cx + (cellW - imgSize) / 2;
    svg += `<clipPath id="s${i}"><rect x="${n1(ix)}" y="${n1(cy)}" width="${n1(imgSize)}" height="${n1(imgSize)}" rx="22"/></clipPath><rect x="${n1(ix)}" y="${n1(cy)}" width="${n1(imgSize)}" height="${n1(imgSize)}" rx="22" fill="${SOFT}"/>`;
    if (img) svg += `<image xlink:href="${await cover(img, imgSize * 2, imgSize * 2)}" x="${n1(ix)}" y="${n1(cy)}" width="${n1(imgSize)}" height="${n1(imgSize)}" clip-path="url(#s${i})"/>`;
    const namn = fit(a.label, p.title, { width: cellW, max: 26, min: 18, lines: 1 });
    svg += draw(namn, cx + cellW / 2, cy + imgSize + 18, INK, "center");
    // Priset när det är känt: New Waves blankplagg har inget här, och "0 kr" skrivs aldrig ut.
    if (p.priceSek > 0) svg += draw(fit(a.head, a.t.kr(p.priceSek), { width: cellW, max: 34, min: 24, lines: 1 }), cx + cellW / 2, cy + imgSize + 18 + namn.h + 14, look.stage === "#111111" ? INK : look.stage, "center");
  }
  // Nederst: adressen och QR-koden.
  const side = 260;
  const call = fit(a.head, up(a.t.bestallIShoppen), { width: width - side - 40, max: 64, min: 36, lines: 2 });
  const address = linkLabel(draft.shopUrl);
  const where = fit(a.label, address.length <= 44 ? address : a.t.klubbshoppen, { width: width - side - 40, max: 28, min: 20, lines: 1 });
  const ty = zoneY + (zoneH - call.h - 18 - where.h) / 2;
  svg += draw(call, P, ty, INK) + draw(where, P, ty + call.h + 18, "#55555A");
  const x = W - P - side;
  svg += `<rect x="${x}" y="${zoneY}" width="${side}" height="${zoneH}" rx="32" fill="${look.stage}"/><rect x="${x + 30}" y="${zoneY + 30}" width="${side - 60}" height="${side - 60}" rx="14" fill="#FFFFFF"/>`;
  svg += qr(draft.shopUrl, x + 30 + 10, zoneY + 30 + 10, side - 80);
  return toJpg(`${svg}</svg>`);
}

/** Höjs när storyn eller affischen ritas annorlunda, så att sparade bilder görs om. 3: rubriken är "Klubbkollektionen", inte "Craft × klubben". 5: AI-märkningen i bilden, och inget pris när det saknas. */
const MEDIA_VERSION = 6;
const MEDIA_DIR = path.join(process.cwd(), ".data", "poc", "innehall");

/** Filen som en ritad bild sparas i: namnet följer av allt som syns i den, utkastets innehåll och `innehall`. */
function mediafil(kind: MediaKind, draft: ContentDraft, scenes: string[], innehall: unknown) {
  const key = createHash("sha256")
    .update(JSON.stringify([MEDIA_VERSION, kind, draft.clubId, draft.clubName, draft.season ?? null, draft.shopUrl, draft.products.map((p) => [p.mockupUrl, p.title, p.priceSek]), scenes, innehall]))
    .digest("hex")
    .slice(0, 40);
  return path.join(MEDIA_DIR, `${key}.jpg`);
}

/** Utkastets sparade bilder i alla format, med hela sökvägen. För raderingen: går miljöbilderna inte att läsa är det ett fel, för utan dem blir namnen andra. */
export async function mediafiler(draft: ContentDraft): Promise<string[]> {
  const u = await medieunderlag(draft, true);
  return MEDIA_KINDS.map((kind) => mediafil(kind, draft, u.scenes, u.innehall(kind)));
}

/** Ritar en bild en gång per innehåll och sparar den på disk. */
async function cached(file: string, make: () => Promise<Buffer>) {
  const hit = await readFile(file).catch(() => null);
  if (hit) return hit;
  const made = await make();
  await mkdir(MEDIA_DIR, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}`;
  await writeFile(tmp, made);
  await rename(tmp, file);
  return made;
}

export type MediaKind = "story" | "affisch" | "inlagg" | "kvadrat" | "banner" | "saljblad";

/** Materialets bildformat: namnet, måtten och filnamnet vid nedladdning (krav 8.2). */
export const MEDIA_FORMAT: Record<MediaKind, { namn: string; matt: string; fil: string }> = {
  story: { namn: "Story", matt: "1080 × 1920", fil: "story-1080x1920.jpg" },
  inlagg: { namn: "Inlägg 4:5", matt: "1080 × 1350", fil: "inlagg-1080x1350.jpg" },
  kvadrat: { namn: "Inlägg 1:1", matt: "1080 × 1080", fil: "inlagg-1080x1080.jpg" },
  banner: { namn: "Webbanner", matt: "1920 × 640", fil: "webbanner-1920x640.jpg" },
  affisch: { namn: "Affisch", matt: "A4", fil: "affisch-A4.jpg" },
  saljblad: { namn: "Säljblad", matt: "A4", fil: "saljblad-A4.jpg" },
};
export const MEDIA_KINDS = Object.keys(MEDIA_FORMAT) as MediaKind[];
export const isMediaKind = (v: unknown): v is MediaKind => typeof v === "string" && v in MEDIA_FORMAT;

/** Formaten som visar miljöbilden (en AI-bild) när klubben har en; säljbladet visar bara produkterna. */
export const MED_AI_FOTO: MediaKind[] = ["story", "affisch", "inlagg", "kvadrat", "banner"];

/** Miljöbildernas adresser i utkastets ordning: den första är den som formaten visar. */
const scenernaFor = async (draft: ContentDraft, strikt = false) => {
  const alla = await scenePhotos(draft.products.map((p) => p.id)).catch((e) => {
    if (strikt) throw e;
    return new Map<string, string>();
  });
  return draft.products.flatMap((p) => alla.get(p.id) ?? []);
};

/** Det formaten ritas av utöver utkastet: miljöbilderna, klubben som den är nu och bolagets AI-märkning. */
async function medieunderlag(draft: ContentDraft, strikt = false) {
  const [scenes, markning, club] = await Promise.all([scenernaFor(draft, strikt), klubbensMarkning(draft, "bild", strikt), materialKlubb(draft)]);
  const identitet = await identitetAv(club);
  const innehall = (kind: MediaKind) => [identitet, club.land ?? "", kind === "saljblad" ? draft.designName : "", scenes.length > 0 && MED_AI_FOTO.includes(kind) ? markning : null];
  return { scenes, markning, innehall };
}

/** Ett bildformat för utkastet, som JPG. */
export async function draftImage(draft: ContentDraft, kind: MediaKind, ctx: FetchCtx): Promise<Buffer> {
  const { scenes, markning, innehall } = await medieunderlag(draft);
  return cached(mediafil(kind, draft, scenes, innehall(kind)), async () => {
    const a = await mediaAssets(draft, ctx, markning);
    const bild = await (async () => {
      if (kind === "story") return storyImage(draft, a);
      if (kind === "affisch") return posterImage(draft, a);
      if (kind === "inlagg") return feedImage(draft, a, 1080, 1350);
      if (kind === "kvadrat") return feedImage(draft, a, 1080, 1080);
      if (kind === "banner") return bannerImage(draft, a);
      return saljbladImage(draft, a);
    })();
    // AI-märkningen (lib/ai/markning.ts) i filens uppgifter: formaten med klubbens miljöbild innehåller en AI-bild.
    return a.scenes.length && MED_AI_FOTO.includes(kind) ? markeraAi(bild, "komposit") : bild;
  });
}

/** En AI-bild som den lämnar plattformen: märkt i filens uppgifter, och synligt med bolagets inställning. */
export async function aiBild(draft: Pick<ContentDraft, "designId" | "clubId" | "clubName">, url: string): Promise<Buffer | null> {
  const bild = await photoFile(url);
  return bild ? marktBild(bild, await klubbensMarkning(draft)) : null;
}

/** AI-bilderna i utkastet: varje produkts miljöbild och bild av plagget, med adress och när de gjordes. */
export type AiBildRad = { kind: PhotoKind; produkt: DraftProduct; url: string; at: string; nyckel: string | null };
export async function aiBilderna(drafts: ContentDraft[]): Promise<Map<string, AiBildRad[]>> {
  const ids = [...new Set(drafts.flatMap((d) => d.products.map((p) => p.id)))];
  const ut = new Map<string, AiBildRad[]>(drafts.map((d) => [d.id, []]));
  if (!ids.length) return ut;
  const [miljo, plagg] = await Promise.all(
    (["miljo", "plagg"] as const).map(async (kind) => new Map((await q(`SELECT club_product_id, url, created_at, nyckel FROM ${PHOTO_TABLE[kind]} WHERE club_product_id = ANY($1)`, [ids])).map((r) => [r.club_product_id as string, r]))),
  );
  for (const d of drafts)
    for (const produkt of d.products)
      for (const [kind, m] of [["miljo", miljo], ["plagg", plagg]] as const) {
        const r = m.get(produkt.id);
        if (r) ut.get(d.id)!.push({ kind, produkt, url: r.url as string, at: iso(r.created_at as Date)!, nyckel: (r.nyckel as string | null) ?? null });
      }
  return ut;
}

/** Nyhetsbrevet som e-postmall (lib/newwave/newsletterHtml.ts). */
export async function draftNewsletter(draft: ContentDraft): Promise<string> {
  const club = await pocClub(draft.clubId);
  const look = lookOf(club?.colors ?? ["#111111", "#FFFFFF"]);
  // Brevet är vitt: en vit eller nästan vit klubbfärg syns inte i knappen, då tas den mörka.
  const knapp = lum(look.accent) > 230 ? { accent: look.stage, onAccent: look.onStage } : { accent: look.accent, onAccent: look.onAccent };
  // Bilderna via en signerad adress (lib/poc/delning.ts): mottagarna av nyhetsbrevet är aldrig inloggade.
  const bilder = `/api/v1/material/${bildlank(draft.id)}`;
  const marke = await crestOf(await materialKlubb(draft)).catch(() => null);
  return newsletterHtml({
    // Bilderna ligger hos oss även när klubbens shop har en egen adress.
    origin: egenOrigin(draft.shopUrl, draft.clubId),
    club: { name: draft.clubName, logo: marke ? `${bilder}/marke.png` : "", website: (await clubWebsite(draft.clubId)) || draft.shopUrl },
    colors: { primary: look.stage, ...knapp },
    subject: draft.texts.newsletter.subject,
    body: draft.texts.newsletter.body,
    // Säsongernas ord är svenska: på tyska bär kollektionens namn rubriken.
    slogan: sprakFor(club?.land) === "de" ? texter("de").kollektion : (draft.season?.hook ?? `${genitive(draft.clubName)} klubbkollektion`),
    products: draft.products.map((p) => ({ name: p.title, priceSek: p.priceSek, mockupUrl: `${bilder}/produkt-${p.id}.jpg` })),
    shopUrl: draft.shopUrl,
    sprak: sprakFor(club?.land),
    ai: Boolean(draft.ai),
  });
}

/** Bilderna i nyhetsbrevet, öppna för mottagarna: klubbens märke och utkastets produkter. Null för allt annat. */
export async function nyhetsbrevBild(draft: ContentDraft, fil: string, ctx: FetchCtx): Promise<{ data: Buffer; typ: string } | null> {
  if (fil === "marke.png") {
    const crest = await crestOf(await materialKlubb(draft)).catch(() => null);
    return crest ? { data: await sharp(crest).resize({ height: 208, width: 640, fit: "inside", withoutEnlargement: true }).png().toBuffer(), typ: "image/png" } : null;
  }
  const id = /^produkt-([\w-]{1,60})\.jpg$/.exec(fil)?.[1];
  if (!id) return null;
  // Också en produkt som bytts ut i utkastet efter att brevet skickats, så länge den är klubbens i samma design.
  const nu = draft.products.find((p) => p.id === id)?.mockupUrl ?? (await getClubProduct(id, null).then((p) => (p?.designId === draft.designId && p.clubId === draft.clubId ? p.mockupUrl : null), () => null));
  const bild = nu ? await fetchImage(nu, ctx) : null;
  return bild ? { data: await sharp(bild).resize({ width: 800, height: 800, fit: "inside", withoutEnlargement: true }).flatten({ background: "#FFFFFF" }).jpeg({ quality: 84, mozjpeg: true }).toBuffer(), typ: "image/jpeg" } : null;
}

/** Mejlet som text att klistra in i e-postprogrammet. */
export const mailText = (m: ContentMail) => `Till: ${m.to.join(", ") || "(e-post saknas i klubbregistret)"}\nÄmne: ${m.subject}\n\n${m.body}\n`;

/** Filnamn utan å, ä och ö: alla zipprogram packar inte upp dem rätt. */
export const slug = (s: string) =>
  s
    .toLocaleLowerCase("sv-SE")
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "klubb";

export const zipName = (draft: ContentDraft) => `${slug(draft.clubName)}-klubbkollektion-${slug(draft.designName)}.zip`;

/** Ett utkast som sidan visar det: med bildernas adresser. */
export const draftUrls = (id: string) => ({
  story: `/api/v1/craft/innehall/${id}/filer/story.jpg`,
  poster: `/api/v1/craft/innehall/${id}/filer/affisch.jpg`,
  zip: `/api/v1/craft/innehall/${id}/filer/paket.zip`,
  /** Allt i paketet, också det som inte är godkänt: bara för internt bruk. */
  zipAllt: `/api/v1/craft/innehall/${id}/filer/paket.zip?allt=1`,
  newsletter: `/api/v1/craft/innehall/${id}/filer/nyhetsbrev.html`,
});

