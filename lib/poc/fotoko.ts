import { arEgenSku } from "@/lib/egna/ord";
import { markningVersion } from "@/lib/ai/lage";
import { hasOpenAIKey } from "@/lib/openai";
import { designById, egenProduktbild, fileMockup, garmentMockup, readSpec } from "./build";
import { catalogProduct } from "./catalog";
import { ateranvandFoto, type ContentDraft, ContentError, type DraftProduct, garmentPhoto, garmentPhotos, getDraft, internCtx, type KoUtkast, koUtkast, listDrafts, type PhotoKind, scenePhoto, scenePhotos, scenesLeft, scenesPerHour } from "./content";
import { filmLage, hasFfmpeg, klubbFilm } from "./film";
import { type Bolag, getClubProduct } from "./store";
import type { ClubProduct } from "./types";

/**
 * Fotografierna till klubbens material. När Craft har godkänt en kollektion får varje klubb två fotografier gjorda av
 * bildmodellen för sitt första plagg: plagget för sig, och plagget på en person i klubbens miljö. De görs här, i
 * serverns kö (instrumentation.ts), så att ingen behöver sitta kvar vid sidan – och mejlet till klubben skickas först
 * när de finns.
 *
 * Fotona är bara till för klubben och för Craft. De skickas aldrig till New Wave eller Intersport (lib/nwg/filer.ts).
 */

/** Fotona krävs för klubbens mejl när AI-bilderna är på hos bolaget och går att göra; `KLUBBFOTON=0` stänger av dem. */
export const fotonKravs = (bolag?: Bolag) => hasOpenAIKey("bilder", bolag) && process.env.KLUBBFOTON !== "0";

/** Det köerna behöver veta om ett utkast: id och produkternas id och artikelnummer (hela utkastet eller köns lätta rad). */
type Latt = { id: string; products: Pick<DraftProduct, "id" | "sku">[] };

/** Produkten vars fotografier följer med klubbens material: utkastets första plagg, helst ett av New Waves. */
export const fotoProdukt = <P extends Pick<DraftProduct, "id" | "sku">>(draft: { products: P[] }): P | null => draft.products.find((p) => catalogProduct(p.sku)?.kind === "plagg" && !arEgenSku(p.sku)) ?? draft.products.find((p) => catalogProduct(p.sku)?.kind === "plagg") ?? null;

export type FotoLage = { produktId: string | null; miljo: string | null; plagg: string | null; klara: boolean };

/** Vilka fotografier som finns för varje utkast. Ett utkast utan plagg behöver inga och räknas som klart. */
export async function fotonFor(drafts: Latt[]): Promise<Map<string, FotoLage>> {
  const valda = drafts.map((d) => ({ id: d.id, produkt: fotoProdukt(d) }));
  const ids = valda.flatMap((v) => (v.produkt ? [v.produkt.id] : []));
  const [miljo, plagg] = await Promise.all([scenePhotos(ids), garmentPhotos(ids)]);
  return new Map(
    valda.map((v) => {
      const m = v.produkt ? (miljo.get(v.produkt.id) ?? null) : null;
      const p = v.produkt ? (plagg.get(v.produkt.id) ?? null) : null;
      return [v.id, { produktId: v.produkt?.id ?? null, miljo: m, plagg: p, klara: !v.produkt || Boolean(m && p) }];
    }),
  );
}

/**
 * Produktens bild med trycket, ritad direkt på servern: kön har ingen webbläsares kaka att hämta den över sajten med.
 * Samma klubb, typsnitt och justering som i mockupen och tryckfilen.
 */
export async function produktMockup(product: ClubProduct, size = 1200): Promise<Buffer | null> {
  const spec = product.kind === "plagg" ? readSpec(product.spec) : null;
  if (!spec || spec.kind !== "plagg") return null;
  if (spec.print.egen) return egenProduktbild(spec, size);
  const garment = spec.product.garment;
  const { zone, justering } = spec.print;
  if (spec.design.type === "ordmall") return garmentMockup({ template: spec.design.wordmark.template }, product.clubId, product.sku, garment, size, spec.design.variant, zone, justering, { profil: spec.profil, typsnitt: spec.design.typsnitt, delar: spec.design.delar });
  const design = await designById(spec.design.id);
  return design ? fileMockup(design, product.clubId, product.sku, size, garment, zone, justering, spec.profil, spec.club, spec.design.delar) : null;
}

/**
 * Kön gör bara foton för utkast som skapats eller godkänts på nytt efter att fotografierna infördes. Äldre utkast –
 * prov och demo från tiden innan – får inga av sig själva; där gör Craft dem per produkt under Utskick.
 */
export const FOTON_FRAN = Date.parse(process.env.KLUBBFOTON_FRAN || "2026-12-01T13:30:00Z");

const g = globalThis as unknown as {
  pocFotoKo?: boolean;
  pocFotoFel?: Map<string, number>;
  pocFilmKo?: boolean;
  pocFilmFel?: Map<string, number>;
  pocFilmKlar?: Map<string, string>;
  /** Sedan när filmerna väntar på fotografier som går att göra. */
  pocFilmVantat?: number;
  pocFotoLage?: { at: number; lage: Promise<FotoKoLage> };
};
/** Ett foto som inte gick att göra provas igen först efter en halvtimme. */
const VILA_MS = 30 * 60_000;

/** Ett utkast i fotokön: vilka fotografier som saknas, och om de vilar efter ett misslyckat försök. */
export type FotoKoRad = { id: string; designId: string; clubId: string; produktId: string; saknas: PhotoKind[]; vilar: boolean };

/**
 * Fotokön som den är just nu: alla utkast som saknar fotografier, i den ordning kön tar dem – nyaste först. Tom när
 * fotografier inte görs här. Kön själv och sidan Sociala medier läser samma lista, så det sidan säger om kön är det
 * kön gör.
 */
export async function fotoKo(): Promise<FotoKoRad[]> {
  if (process.env.KLUBBFOTON === "0") return [];
  const utkast = (await koUtkast(FOTON_FRAN)).filter((d) => fotonKravs(d.companyId));
  if (!utkast.length) return [];
  const lage = await fotonFor(utkast);
  const fel = g.pocFotoFel;
  const nu = Date.now();
  return utkast.flatMap((d) => {
    const l = lage.get(d.id);
    if (!l?.produktId || l.klara) return [];
    const saknas = (["plagg", "miljo"] as const).filter((slag) => !l[slag]);
    return [{ id: d.id, designId: d.designId, clubId: d.clubId, produktId: l.produktId, saknas, vilar: saknas.every((slag) => (fel?.get(`${slag}:${l.produktId}`) ?? 0) > nu) }];
  });
}

/**
 * Köläget till sidan: raderna, hur många fotografier kön gör till och med varje utkasts egna (`fore`), timmens gräns
 * och hur många som går att göra just nu.
 */
export type FotoKoLage = { rader: FotoKoRad[]; fore: Map<string, number>; foton: number; perTimme: number; kvarNu: number };

/** Köläget, sparat några sekunder: sidan läser om det medan fotografierna görs. */
export function fotoKoLage(): Promise<FotoKoLage> {
  const hit = g.pocFotoLage;
  if (hit && Date.now() - hit.at < 5000) return hit.lage;
  const lage = (async (): Promise<FotoKoLage> => {
    const [rader, kvarNu] = await Promise.all([fotoKo(), scenesLeft()]);
    const fore = new Map<string, number>();
    let n = 0;
    for (const r of rader) {
      if (!r.vilar) n += r.saknas.length;
      fore.set(r.id, n);
    }
    return { rader, fore, foton: n, perTimme: scenesPerHour(), kvarNu };
  })();
  g.pocFotoLage = { at: Date.now(), lage };
  lage.catch(() => (g.pocFotoLage = undefined));
  return lage;
}

/** Fotografier kön hinner per minut när timmens gräns inte bromsar (se `korFotoKo`, som går en gång i minuten). */
const PER_VARV = 2;

/**
 * Ungefär hur många minuter det dröjer tills kön har gjort `n` fotografier: två i minuten så länge timmens gräns
 * räcker, därefter i gränsens takt (`POC_MILJOBILD_PER_HOUR`). En uppskattning – sidan skriver "cirka".
 */
export function fotoMinuter(n: number, l: Pick<FotoKoLage, "perTimme" | "kvarNu">): number {
  if (n <= 0) return 0;
  if (n <= l.kvarNu) return Math.max(2, Math.ceil(n / PER_VARV) + 1);
  return Math.ceil((n / Math.max(1, Math.min(l.perTimme, PER_VARV * 60))) * 60);
}

export type FotoResultat = { gjorda: number; fel: number; vantar: number };

/**
 * Gör fotografierna som saknas för utkast som inte är skickade, nyaste först. Ett i taget, så länge tiden och
 * timmens gräns för foton räcker (`POC_MILJOBILD_PER_HOUR`). Null när kön redan går eller bildmodellen inte går att nå.
 */
export async function korFotoKo(opts: { maxMs?: number; max?: number } = {}): Promise<FotoResultat | null> {
  if (g.pocFotoKo || !process.env.OPENAI_API_KEY || process.env.KLUBBFOTON === "0") return null;
  g.pocFotoKo = true;
  const fel = (g.pocFotoFel ??= new Map());
  const slut = Date.now() + (opts.maxMs ?? 45_000);
  const res: FotoResultat = { gjorda: 0, fel: 0, vantar: 0 };
  try {
    const kvar = (await fotoKo()).flatMap((k) => k.saknas.filter((slag) => (fel.get(`${slag}:${k.produktId}`) ?? 0) < Date.now()).map((slag) => ({ id: k.id, produktId: k.produktId, slag })));
    res.vantar = kvar.length;
    let mockup = null as { id: string; bild: Buffer | null } | null;
    let utkast = null as ContentDraft | null;
    let igen = 0;
    for (const k of kvar) {
      if (Date.now() > slut) break;
      // Demoläget: ett fotografi som redan finns för samma klubb, plagg och tryck används direkt. Det kostar inget
      // anrop och räknas varken mot varvets antal eller mot timmens gräns.
      if (await ateranvandFoto(k.slag, k.produktId).catch(() => null)) {
        igen++;
        res.vantar--;
        continue;
      }
      if (res.gjorda >= (opts.max ?? PER_VARV) || (await scenesLeft()) <= 0) break;
      try {
        if (utkast?.id !== k.id) utkast = await getDraft(k.id, null);
        // Utkastet kan ha tagits bort eller skickats sedan listan lästes.
        if (!utkast) continue;
        if (mockup?.id !== k.produktId) {
          const product = await getClubProduct(k.produktId, null);
          mockup = { id: k.produktId, bild: product ? await produktMockup(product) : null };
        }
        if (!mockup.bild) throw new Error("produktens bild gick inte att rita");
        await (k.slag === "plagg" ? garmentPhoto : scenePhoto)(k.produktId, { mockup: mockup.bild, season: utkast.season });
        res.gjorda++;
        res.vantar--;
      } catch (e) {
        if (e instanceof ContentError && e.status === 429) break;
        res.fel++;
        fel.set(`${k.slag}:${k.produktId}`, Date.now() + VILA_MS);
        console.error(`poc/foton ${k.slag} ${k.produktId}: ${e instanceof Error ? e.message : e}`);
      }
    }
    // Fotografier blir gjorda: filmerna fortsätter vänta på resten.
    if (res.gjorda || igen) g.pocFilmVantat = undefined;
    if (res.gjorda || res.fel || igen) {
      g.pocFotoLage = undefined;
      console.log(`poc/foton: ${res.gjorda} gjorda${igen ? `, ${igen} återanvända` : ""}, ${res.fel} fel, ${res.vantar} väntar`);
    }
    return res;
  } finally {
    g.pocFotoKo = false;
  }
}

/** Så många utkast kön kontrollerar åt gången, och hur länge ett varv får leta efter en film att göra. */
const FILM_OMGANG = 25;
const FILM_LETA_MS = 15_000;
/** Så länge väntar filmerna på fotografier som går att göra men inte blir gjorda (bildmodellen svarar inte) innan de klipps ändå. */
const FILM_VANTAR_MS = 4 * 60_000;

/** Filmens underlag som en stämpel: ändras utkastet, dess AI-bilder eller AI-märkningen som är inklippt i filmen ska den klippas om. */
const filmStampel = (updatedAt: string, l?: FotoLage | null) => `${Date.parse(updatedAt)}|${l?.miljo ?? ""}|${l?.plagg ?? ""}|${markningVersion()}`;
/** Utkastets fotografier saknas och går att göra: de vilar inte efter ett misslyckat försök. */
const fotonPaVag = (l: FotoLage | undefined, nu: number) =>
  Boolean(l?.produktId && !l.klara && !(["plagg", "miljo"] as const).filter((slag) => !l[slag]).every((slag) => (g.pocFotoFel?.get(`${slag}:${l.produktId}`) ?? 0) > nu));

/**
 * Filmen till Stories och TikTok (lib/poc/film.ts) för utkast som inte är skickade, och för skickade vars film är
 * godkänd och visas på delningssidan. Den görs när utkastets fotografier
 * är klara, så att den klipps en gång och med dem i. Kostar inga pengar. Null när kön redan går eller ffmpeg saknas;
 * annars antalet filmer som gjordes.
 *
 * Fotografierna går först: så länge kön kan göra fotografier åt något utkast väntar filmerna, så att alla klubbars
 * bilder blir klara innan filmerna klipps. Kan fotografierna inte göras nu – timmens gräns är nådd, eller de vilar
 * efter ett misslyckat försök – klipps filmerna för de klubbar som har sina.
 *
 * Serverns timer gör en film per varv, eftersom ffmpeg tar tio–tjugo sekunder; sidan Sociala medier driver på med flera
 * (`max`, `maxMs`). Kön går igenom alla utkast, inte bara de senaste. Utkast vars film redan finns kommer den ihåg
 * (tills utkastet eller dess fotografier ändras), så att ett varv inte behöver fråga filsystemet om tusentals filmer.
 */
export async function korFilmKo(opts: { max?: number; maxMs?: number } = {}): Promise<number | null> {
  if (g.pocFilmKo || !(await hasFfmpeg())) return null;
  g.pocFilmKo = true;
  const fel = (g.pocFilmFel ??= new Map());
  const klar = (g.pocFilmKlar ??= new Map());
  const nu = Date.now();
  const slut = nu + FILM_LETA_MS;
  const gorTill = nu + (opts.maxMs ?? 0);
  let gjorda = 0;
  try {
    const utkast = await koUtkast(FOTON_FRAN, { medDeladFilm: true });
    // AI-bilderna är med i filmen också när inga nya görs här: tas en bort ska filmen klippas om.
    const foton = await fotonFor(utkast);
    if (utkast.some((d) => fotonKravs(d.companyId) && fotonPaVag(foton.get(d.id), nu)) && (await scenesLeft()) > 0) {
      g.pocFilmVantat ??= nu;
      if (nu - g.pocFilmVantat < FILM_VANTAR_MS) return 0;
    } else g.pocFilmVantat = undefined;
    const stampel = (d: KoUtkast) => filmStampel(d.updatedAt, foton.get(d.id));
    const kvar = utkast.filter((d) => {
      const l = foton.get(d.id);
      return !(l?.produktId && !l.klara && fotonKravs(d.companyId)) && klar.get(d.id) !== stampel(d) && (fel.get(d.id) ?? 0) < Date.now();
    });
    // Minnet ska inte växa med utkast som inte längre finns i kön.
    if (klar.size > utkast.length + 500) {
      const finns = new Set(utkast.map((d) => d.id));
      for (const id of klar.keys()) if (!finns.has(id)) klar.delete(id);
    }
    for (let i = 0; i < kvar.length && (gjorda ? Date.now() < gorTill : Date.now() < slut); i += FILM_OMGANG) {
      const omgang = kvar.slice(i, i + FILM_OMGANG);
      const hela = new Map((await listDrafts({ ids: omgang.map((d) => d.id), limit: FILM_OMGANG, bolag: null })).map((d) => [d.id, d]));
      for (const k of omgang) {
        const d = hela.get(k.id);
        if (!d) continue;
        if ((await filmLage(d)).finns) {
          klar.set(k.id, stampel(k));
          continue;
        }
        try {
          if (await klubbFilm(d, await internCtx())) klar.set(k.id, stampel(k));
          else fel.set(d.id, Date.now() + VILA_MS);
        } catch (e) {
          fel.set(d.id, Date.now() + VILA_MS);
          console.error(`poc/film ${d.clubId} ${d.designId}: ${e instanceof Error ? e.message : e}`);
        }
        gjorda++;
        if (gjorda >= (opts.max ?? 1) || Date.now() > gorTill) return gjorda;
      }
    }
    return gjorda;
  } finally {
    g.pocFilmKo = false;
  }
}

/**
 * Hur många av utkasten som ska ha en film (`klubbar`) och hur många som har den (`klara`), till förloppet på sidan
 * Sociala medier. Räknar utkasten som kön gör filmer för. Filmer kön redan känner till kostar inget att räkna;
 * filsystemet frågas bara för några åt gången, så att tusentals utkast inte bromsar sidan. `kravs`: filmen väntar på
 * utkastets fotografier (`fotonKravs`).
 */
export async function filmKoLage(drafts: Pick<ContentDraft, "id" | "status" | "updatedAt" | "clubId" | "designId" | "products">[], foton: Map<string, FotoLage>, kravs = fotonKravs()): Promise<{ klubbar: number; klara: number }> {
  const klar = (g.pocFilmKlar ??= new Map());
  const mina = drafts.filter((d) => d.status === "utkast" && Date.parse(d.updatedAt) >= FOTON_FRAN);
  let klara = 0;
  let fragade = 0;
  for (const d of mina) {
    const l = foton.get(d.id);
    const st = filmStampel(d.updatedAt, l);
    if (klar.get(d.id) === st) klara++;
    // En film räknas först när utkastets fotografier är med i den.
    else if (!(kravs && l?.produktId && !l.klara) && fragade++ < 40 && (await filmLage(d as ContentDraft).catch(() => ({ finns: false }))).finns) {
      klar.set(d.id, st);
      klara++;
    }
  }
  return { klubbar: mina.length, klara };
}

/**
 * Driver på köerna åt sidan Sociala medier medan den står öppen: först fotografierna (som serverns timer annars gör en
 * gång i minuten, med samma gräns per timme), sedan filmerna för klubbarna vars fotografier är klara. Går en kö redan
 * görs inget dubbelt. Ger hur mycket som blev gjort.
 */
export async function drivKoerna(maxMs = 40_000): Promise<{ foton: number; filmer: number }> {
  const slut = Date.now() + maxMs;
  const foton = (await korFotoKo({ maxMs: Math.max(5_000, maxMs - 10_000) }))?.gjorda ?? 0;
  const tid = slut - Date.now();
  const filmer = tid > 3_000 ? ((await korFilmKo({ max: 6, maxMs: tid })) ?? 0) : 0;
  return { foton, filmer };
}
