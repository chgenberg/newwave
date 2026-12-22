import { createHash } from "node:crypto";
import type { Browser } from "playwright-core";
import sharp from "sharp";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { bildSignatur } from "@/lib/koppling/bildatkomst";
import { SERVER_RUBRIK, serverNyckel } from "@/lib/koppling/servern";
import { AI_ETIKETT_3D } from "@/lib/ai/etikett";
import { marktBild } from "@/lib/ai/etikettBild";
import { aiXmp, arAiMarkt } from "@/lib/ai/markning";
import { catalogProduct } from "@/lib/poc/catalog";
import { type ContentDraft, type DraftProduct, klubbensMarkning, koUtkast } from "@/lib/poc/content";
import { query, tx } from "@/lib/poc/db";
import { getClubProduct, listClubProducts } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { loadFile, saveFile } from "@/lib/store";
import { nwgTre } from "./tre";

/**
 * 3D-bilderna till klubbens material: klubbprodukten i 3D som en stillbild – plagget i klubbens färg med trycket i sin
 * yta, lätt vridet, på ljus botten. 3D-vyn ritas annars bara i besökarens webbläsare (components/nwg/Plagg3D.tsx);
 * mejlet byggs på servern, så här ritar serverns egen huvudlösa Chromium samma vy och tar en bild av den.
 *
 * Så går det till: en egen webbläsare med WebGL påslaget öppnar den interna sidan `/newwave/tre/<klubbprodukt>` på
 * serverns egen adress, väntar tills plagget och trycket är ritade (`data-klar="1"`) och tar bilden. Bilden beskärs
 * kring plagget, sparas som JPG bland filerna och står i tabellen `nwg_trebilder` med en stämpel av produktens
 * specifikation, så att den görs om när trycket, färgen eller ytan ändras.
 *
 * Bilderna kostar inga modellanrop. De är till för klubben och för Craft – New Wave och Intersport får bara bilden på
 * plagget med märket (lib/nwg/filer.ts).
 *
 * **Inget får stanna för att en 3D-bild saknas.** Går Chromium eller WebGL inte att starta ger funktionerna null,
 * skriver en rad i loggen och vilar en halvtimme innan nästa försök. `TREBILDER=0` stänger av dem helt.
 */

/** Höjs när bilden ritas annorlunda (vinkel, ljus, beskärning), så att sparade bilder görs om. */
const VERSION = 1;
/** Den färdiga bildens sida i punkter, och bottenfärgen. */
const SIDA = 1200;
const BOTTEN = "#F3F2EF";
/** Fönstret som bilden tas i: kvadratiskt, och ritat tätare än den färdiga bilden så att kanterna blir mjuka. */
const FONSTER = 1100;
const TATHET = 1.5;
/** Så mycket luft plagget får runt om i den färdiga bilden, som andel av sidan. */
const LUFT = 0.07;

/** Så länge får en bild ta på sig, och så länge får webbläsaren stå oanvänd innan den stängs. */
const TIDSGRANS_MS = 60_000;
const VILA_MS = 30_000;
/** Efter ett fel som gäller hela ritandet (Chromium startar inte, WebGL saknas) görs inget nytt försök förrän så här långt senare. */
const PAUS_MS = 30 * 60_000;
/** En produkt vars bild inte gick att ta provas igen först efter så här lång tid. */
const OM_MS = 30 * 60_000;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nwg_trebilder (
  club_product_id text PRIMARY KEY,
  url text NOT NULL,
  stampel text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;

const g = globalThis as unknown as {
  nwgTreSchema?: { sql: string; ready: Promise<void> };
  nwgTre?: {
    motor: Promise<Browser> | null;
    vila: NodeJS.Timeout | null;
    /** Ett arbete i taget: mjukvaruritad WebGL tar en hel kärna. */
    sist: Promise<unknown>;
    /** Inga försök före den här tiden, efter ett fel som gäller allt. */
    pausTill: number;
    /** Produkter som inte gick att rita, och när de får provas igen. */
    fel: Map<string, number>;
    ko: boolean;
  };
};
const lage = () => (g.nwgTre ??= { motor: null, vila: null, sist: Promise.resolve(), pausTill: 0, fel: new Map(), ko: false });

function ready(): Promise<void> {
  if (g.nwgTreSchema?.sql !== SCHEMA) {
    const run = tx(async (db) => {
      await query("SELECT pg_advisory_xact_lock(4711041)", [], db);
      await query(SCHEMA, [], db);
    });
    g.nwgTreSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.nwgTreSchema?.ready === run) g.nwgTreSchema = undefined;
    });
  }
  return g.nwgTreSchema!.ready;
}

/** Går 3D-bilderna att göra här just nu? Avstängda med `TREBILDER=0`, och vilande en stund efter ett fel som gäller allt. */
export const trebilderPa = () => process.env.TREBILDER !== "0" && Date.now() >= lage().pausTill;

const FIL = /^\/api\/v1\/files\/([0-9a-f-]{36}\.jpg)$/;

/** AI-uppgiften i 3D-bilderna: plagget är en modell gjord med AI, trycket är klubbens eget. */
const TRE_UPPGIFT = `${AI_ETIKETT_3D}. Trycket är klubbens eget.`;
const TRE_XMP = aiXmp("komposit", TRE_UPPGIFT);

/** En sparad 3D-bilds fil, eller null om den inte finns kvar. Bilder från innan AI-uppgiften skrevs i filen får den här. */
export async function treBildFil(url: string): Promise<Buffer | null> {
  const fil = FIL.exec(url);
  const data = fil ? ((await loadFile(fil[1]))?.data ?? null) : null;
  return data && !(await arAiMarkt(data)) ? sharp(data).withXmp(TRE_XMP).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer() : data;
}

/** 3D-bilden som den lämnar plattformen: märkt i filens uppgifter, och synligt med bolagets inställning. */
export async function treBildMarkt(draft: Pick<ContentDraft, "designId" | "clubId" | "clubName">, url: string): Promise<Buffer | null> {
  const bild = await treBildFil(url);
  return bild ? marktBild(bild, await klubbensMarkning(draft, "tre"), "komposit", TRE_UPPGIFT) : null;
}

/** 3D-bilderna som redan finns för klubbprodukterna: id → adress. Ritar ingenting. */
export async function treBilder(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  await ready();
  const rows = await query("SELECT club_product_id, url FROM nwg_trebilder WHERE club_product_id = ANY($1)", [ids]);
  return new Map(rows.map((r) => [r.club_product_id as string, r.url as string]));
}

/** Stämpeln för produktens bild: ändras specifikationen (trycket, färgen, ytan) eller sättet bilden ritas på görs den om. */
const stampelAv = (p: Pick<ClubProduct, "spec">) => createHash("sha256").update(JSON.stringify([VERSION, p.spec])).digest("hex").slice(0, 32);

// ── Webbläsaren ─────────────────────────────────────────────────────────────

/**
 * WebGL i en huvudlös Chromium. På servern (Linux utan grafikkort) ritar SwiftShader i mjukvara; på en Mac används
 * grafikkortet genom Metal. `--disable-gpu` får inte stå med – då finns ingen WebGL alls (därför delas inte
 * webbläsaren med PDF:erna i lib/nwg/pdf.ts).
 */
function flaggor(): string[] {
  const gemensamma = ["--no-sandbox", "--disable-dev-shm-usage", "--ignore-gpu-blocklist", "--enable-webgl"];
  if (process.platform === "darwin") return [...gemensamma, "--use-angle=metal"];
  return [...gemensamma, "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
}

async function starta(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  const executablePath = process.env.CHROMIUM_PATH;
  return executablePath ? chromium.launch({ executablePath, args: flaggor() }) : chromium.launch({ channel: "chrome", args: flaggor() });
}

/** Webbläsaren för 3D-bilderna: startas vid första bilden och på nytt om den har stängts eller dött. */
function webblasare(): Promise<Browser> {
  const l = lage();
  if (!l.motor) {
    const ny = starta();
    l.motor = ny;
    const slapp = () => {
      if (l.motor === ny) l.motor = null;
    };
    ny.then((b) => b.on("disconnected", slapp), slapp);
  }
  return l.motor;
}

async function stang() {
  const l = lage();
  const m = l.motor;
  l.motor = null;
  if (l.vila) clearTimeout(l.vila);
  l.vila = null;
  await m?.then((b) => b.close()).catch(() => {});
}

/** Ett arbete i taget; efter det sista stängs webbläsaren när den stått oanvänd en stund. */
function iTur<T>(arbete: () => Promise<T>): Promise<T> {
  const l = lage();
  if (l.vila) clearTimeout(l.vila);
  l.vila = null;
  const run = l.sist.then(arbete, arbete);
  const klar = run.catch(() => {});
  l.sist = klar;
  void klar.then(() => {
    if (l.sist !== klar) return;
    l.vila = setTimeout(() => void stang(), VILA_MS);
    l.vila.unref?.();
  });
  return run;
}

/** Ett fel som gäller allt ritande (webbläsaren startar inte, WebGL saknas) – inte den enskilda produkten. */
class Allmant extends Error {}

const fel = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0] : String(e));

/**
 * Serverns egen adress: porten som Next lyssnar på i den här processen (Next sätter `PORT`). Under utveckling heter
 * värden localhost – utvecklingsservern släpper inte sidans skript till en besökare som kommer via 127.0.0.1.
 */
const egenAdress = () => `http://${process.env.NODE_ENV === "production" ? "127.0.0.1" : "localhost"}:${process.env.PORT || 3000}`;

/** Öppnar den interna sidan för produkten och tar bilden av hela fönstret, som PNG. */
async function taBild(id: string): Promise<Buffer> {
  let b: Browser;
  try {
    b = await webblasare();
  } catch (e) {
    throw new Allmant(`Chromium gick inte att starta: ${fel(e)}`);
  }
  const origin = egenAdress();
  // En vanlig webbläsares namn: sajten släpper inte in huvudlösa besökare i produktion (lib/bots.ts).
  const ctx = await b.newContext({
    viewport: { width: FONSTER, height: FONSTER },
    deviceScaleFactor: TATHET,
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    extraHTTPHeaders: { [SERVER_RUBRIK]: serverNyckel() },
    // Sidans CSP (lib/sakerhetsrubriker.ts) gäller besökarna; Playwrights egna kontroller i sidan ska inte stoppas av den.
    bypassCSP: true,
  });
  try {
    // Sajtlösenordets kaka, när sajten har ett lösenord: servern släpper in sin egen webbläsare.
    const losen = process.env.DEMO_PASSWORD;
    if (losen) await ctx.addCookies([{ name: ACCESS_COOKIE, value: await accessToken(losen), url: origin }]);
    const sida = await ctx.newPage();
    // Bilden ska inte räknas som ett besök, och sidan ska inte hämta något utanför servern.
    await sida.route("**/*", (r) => {
      const u = r.request().url();
      return u.startsWith(origin) && !u.includes("/api/v1/besok") ? r.continue() : r.abort();
    });
    const svar = await sida.goto(`${origin}/newwave/tre/${encodeURIComponent(id)}?n=${encodeURIComponent(bildSignatur(id, 1 / 24))}`, { waitUntil: "domcontentloaded", timeout: TIDSGRANS_MS });
    if (!svar || svar.status() !== 200) throw new Error(`sidan svarade ${svar?.status() ?? "inte"}`);
    const webgl = await sida.evaluate(() => {
      const c = document.createElement("canvas");
      return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
    });
    if (!webgl) throw new Allmant("WebGL finns inte i serverns Chromium");
    await sida.locator('#tre-bild [data-klar="1"]').waitFor({ state: "attached", timeout: TIDSGRANS_MS });
    // Två bildrutor till, så att det som nyss ritades också har visats.
    await sida.evaluate(() => new Promise<void>((klar) => requestAnimationFrame(() => requestAnimationFrame(() => klar()))));
    return await sida.screenshot({ type: "png" });
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Den färdiga bilden: beskuren kring plagget, med lite luft, kvadratisk på den ljusa bottnen. Null om bilden är tom –
 * plagget ritades inte.
 */
async function fardig(png: Buffer): Promise<Buffer | null> {
  const kring = await sharp(png)
    .flatten({ background: BOTTEN })
    .trim({ background: BOTTEN, threshold: 10 })
    .toBuffer({ resolveWithObject: true })
    .catch(() => null);
  if (!kring || kring.info.width < FONSTER * 0.15 || kring.info.height < FONSTER * 0.15) return null;
  const inre = Math.round(SIDA * (1 - 2 * LUFT));
  const plagg = await sharp(kring.data).resize({ width: inre, height: inre, fit: "inside" }).toBuffer({ resolveWithObject: true });
  const [vx, vy] = [Math.floor((SIDA - plagg.info.width) / 2), Math.floor((SIDA - plagg.info.height) / 2)];
  return sharp(plagg.data)
    .extend({ left: vx, right: SIDA - plagg.info.width - vx, top: vy, bottom: SIDA - plagg.info.height - vy, background: BOTTEN })
    .withXmp(TRE_XMP)
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

/**
 * 3D-bilden för klubbprodukten: den sparade om den finns och stämmer med produktens specifikation, annars ritas den
 * nu (några sekunder). Null när produkten inte har någon 3D-modell (halsduken, plagg utanför New Waves sortiment),
 * när 3D-bilderna är avstängda eller vilar efter ett fel, eller när bilden inte gick att ta. Kastar aldrig.
 */
export async function treBild(clubProductId: string): Promise<{ url: string; cached: boolean } | null> {
  try {
    const p = await getClubProduct(clubProductId, null);
    if (!p || !nwgTre(p)) return null;
    await ready();
    const stampel = stampelAv(p);
    const [hit] = await query("SELECT url, stampel FROM nwg_trebilder WHERE club_product_id = $1", [p.id]);
    if (hit && hit.stampel === stampel && (await treBildFil(hit.url as string))) return { url: hit.url as string, cached: true };
    const l = lage();
    if (!trebilderPa() || (l.fel.get(p.id) ?? 0) > Date.now()) return null;
    return await iTur(async () => {
      if (!trebilderPa()) return null;
      try {
        const jpg = await fardig(await taBild(p.id));
        if (!jpg) throw new Error("plagget ritades inte i bilden");
        const { url } = await saveFile(jpg, "jpg");
        await query(
          `INSERT INTO nwg_trebilder (club_product_id, url, stampel) VALUES ($1, $2, $3)
           ON CONFLICT (club_product_id) DO UPDATE SET url = EXCLUDED.url, stampel = EXCLUDED.stampel, created_at = now()`,
          [p.id, url, stampel],
        );
        return { url, cached: false };
      } catch (e) {
        if (e instanceof Allmant) {
          l.pausTill = Date.now() + PAUS_MS;
          console.error(`nwg/3d-bild: ${fel(e)} – inga 3D-bilder görs den närmaste halvtimmen, allt annat går som vanligt`);
          void stang();
        } else {
          l.fel.set(p.id, Date.now() + OM_MS);
          console.error(`nwg/3d-bild ${p.id}: ${fel(e)}`);
        }
        return null;
      }
    });
  } catch (e) {
    console.error(`nwg/3d-bild ${clubProductId}: ${fel(e)}`);
    return null;
  }
}

// ── Kön ─────────────────────────────────────────────────────────────────────

/**
 * Kön gör bara 3D-bilder för utkast som skapats eller godkänts på nytt efter att bilderna infördes. Äldre utkast –
 * prov och demo från tiden innan – får inga av sig själva.
 */
export const TREBILDER_FRAN = Date.parse(process.env.TREBILDER_FRAN || "2026-12-01T15:15:00Z");
/** Så många av utkastets plagg får en 3D-bild: lika många som ryms i mejlet. */
export const TREBILDER_PER_UTKAST = 4;

/** Utkastets plagg som får 3D-bild, i den ordning klubben ser dem. */
export const treProdukter = <P extends Pick<DraftProduct, "id" | "sku">>(draft: { products: P[] }): P[] => draft.products.filter((p) => catalogProduct(p.sku)?.kind === "plagg").slice(0, TREBILDER_PER_UTKAST);

export type TreResultat = { gjorda: number; fel: number; vantar: number };

/** Så många av de nyaste utkasten kontrolleras varje varv mot produktens specifikation (har trycket, färgen eller ytan ändrats?). */
const TRE_NYA = 300;
/** Så många produkter utan bild slås upp per varv. */
const TRE_SLA_UPP = 40;
/** Produkter som saknar 3D-modell får aldrig någon bild: kön kommer ihåg dem, så att de inte står i vägen för andra. */
const utanModell = new Set<string>();

/**
 * Gör 3D-bilderna som saknas, eller som är äldre än produktens specifikation, för utkast som inte är skickade –
 * nyaste först, några per varv och inom en tidsgräns, så att kön inte tar över servern. Null när kön redan går eller
 * 3D-bilderna är avstängda eller vilar.
 *
 * Kön går igenom alla utkast, inte bara de senaste: en produkt utan bild hittas var den än ligger. Bilder som redan
 * finns kontrolleras mot specifikationen för de nyaste utkasten – en kollektion som godkänns på nytt hamnar där.
 */
export async function korTreKo(opts: { maxMs?: number; max?: number } = {}): Promise<TreResultat | null> {
  const l = lage();
  if (l.ko || !trebilderPa()) return null;
  l.ko = true;
  // Kön delar serverns minuttakt med utkorgen och fotona: högst en knapp halvminut per varv.
  const slut = Date.now() + (opts.maxMs ?? 25_000);
  const res: TreResultat = { gjorda: 0, fel: 0, vantar: 0 };
  try {
    await ready();
    const utkast = await koUtkast(TREBILDER_FRAN);
    const idsAv = (lista: typeof utkast) => [...new Set(lista.flatMap((d) => treProdukter(d).map((p) => p.id)))];
    const ids = idsAv(utkast);
    if (!ids.length) return res;
    const rows = await query("SELECT club_product_id, stampel FROM nwg_trebilder WHERE club_product_id = ANY($1)", [ids]);
    const finns = new Map(rows.map((r) => [r.club_product_id as string, r.stampel as string]));
    const vilar = (id: string) => (l.fel.get(id) ?? 0) > Date.now();
    const saknas = ids.filter((id) => !finns.has(id) && !utanModell.has(id) && !vilar(id));
    const kolla = [...new Set([...saknas.slice(0, TRE_SLA_UPP), ...idsAv(utkast.slice(0, TRE_NYA)).filter((id) => finns.has(id) && !vilar(id))])];
    const produkter = new Map((await listClubProducts({ ids: kolla, bolag: null })).map((p) => [p.id, p]));
    // Det som ska ritas: produkter med 3D-modell vars bild saknas eller inte längre stämmer med specifikationen.
    const kvar = kolla.filter((id) => {
      const p = produkter.get(id);
      if (!p || !nwgTre(p)) {
        if (!finns.has(id)) utanModell.add(id);
        return false;
      }
      return finns.get(id) !== stampelAv(p);
    });
    // Resten av dem som saknar bild är inte uppslagna än; de räknas som väntande tills de visat sig sakna modell.
    res.vantar = kvar.length + Math.max(0, saknas.length - TRE_SLA_UPP);
    for (const id of kvar) {
      if (res.gjorda + res.fel >= (opts.max ?? 4) || Date.now() > slut || !trebilderPa()) break;
      const bild = await treBild(id);
      if (bild) res.gjorda++;
      else res.fel++;
      res.vantar--;
    }
    // Efter ett fel som gäller allt står det redan en rad i loggen: då sägs inget mer här.
    if (res.gjorda || (res.fel && trebilderPa())) console.log(`nwg/3d-bilder: ${res.gjorda} gjorda, ${res.fel} fel, ${res.vantar} väntar`);
    return res;
  } finally {
    l.ko = false;
  }
}
