import { hasOpenAIKey } from "@/lib/openai";
import { designById, fileMockup, garmentMockup, readSpec } from "./build";
import { catalogProduct } from "./catalog";
import { type ContentDraft, ContentError, garmentPhoto, garmentPhotos, internCtx, listDrafts, type PhotoKind, scenePhoto, scenePhotos, scenesLeft } from "./content";
import { filmLage, hasFfmpeg, klubbFilm } from "./film";
import { getClubProduct } from "./store";
import type { ClubProduct } from "./types";

/**
 * Fotografierna till klubbens material. När Craft har godkänt en kollektion får varje klubb två fotografier gjorda av
 * bildmodellen för sitt första plagg: plagget för sig, och plagget på en person i klubbens miljö. De görs här, i
 * serverns kö (instrumentation.ts), så att ingen behöver sitta kvar vid sidan – och mejlet till klubben skickas först
 * när de finns.
 *
 * Fotona är bara till för klubben och för Craft. De skickas aldrig till New Wave eller Intersport (lib/nwg/filer.ts).
 */

/** Fotona krävs för klubbens mejl när bildmodellen går att nå; `KLUBBFOTON=0` stänger av dem. */
export const fotonKravs = () => hasOpenAIKey() && process.env.KLUBBFOTON !== "0";

/** Produkten vars fotografier följer med klubbens material: utkastets första plagg. */
export const fotoProdukt = (draft: Pick<ContentDraft, "products">) => draft.products.find((p) => catalogProduct(p.sku)?.kind === "plagg") ?? null;

export type FotoLage = { produktId: string | null; miljo: string | null; plagg: string | null; klara: boolean };

/** Vilka fotografier som finns för varje utkast. Ett utkast utan plagg behöver inga och räknas som klart. */
export async function fotonFor(drafts: Pick<ContentDraft, "id" | "products">[]): Promise<Map<string, FotoLage>> {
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

/** Produktens bild med trycket, ritad direkt på servern: kön har ingen webbläsares kaka att hämta den över sajten med. */
export async function produktMockup(product: ClubProduct, size = 1200): Promise<Buffer | null> {
  const spec = product.kind === "plagg" ? readSpec(product.spec) : null;
  if (!spec || spec.kind !== "plagg") return null;
  const garment = spec.product.garment;
  if (spec.design.type === "ordmall") return garmentMockup({ template: spec.design.wordmark.template }, product.clubId, product.sku, garment, size, spec.design.variant, spec.print.zone);
  const design = await designById(spec.design.id);
  return design ? fileMockup(design, product.clubId, product.sku, size, garment, spec.print.zone) : null;
}

/**
 * Kön gör bara foton för utkast som skapats eller godkänts på nytt efter att fotografierna infördes. Äldre utkast –
 * prov och demo från tiden innan – får inga av sig själva; där gör Craft dem per produkt under Utskick.
 */
export const FOTON_FRAN = Date.parse(process.env.KLUBBFOTON_FRAN || "2026-12-01T13:30:00Z");

const g = globalThis as unknown as { pocFotoKo?: boolean; pocFotoFel?: Map<string, number>; pocFilmKo?: boolean; pocFilmFel?: Map<string, number> };
/** Ett foto som inte gick att göra provas igen först efter en halvtimme. */
const VILA_MS = 30 * 60_000;

export type FotoResultat = { gjorda: number; fel: number; vantar: number };

/**
 * Gör fotografierna som saknas för utkast som inte är skickade, nyaste först. Ett i taget, så länge tiden och
 * timmens gräns för foton räcker (`POC_MILJOBILD_PER_HOUR`). Null när kön redan går eller bildmodellen inte går att nå.
 */
export async function korFotoKo(opts: { maxMs?: number; max?: number } = {}): Promise<FotoResultat | null> {
  if (g.pocFotoKo || !fotonKravs()) return null;
  g.pocFotoKo = true;
  const fel = (g.pocFotoFel ??= new Map());
  const slut = Date.now() + (opts.maxMs ?? 45_000);
  const res: FotoResultat = { gjorda: 0, fel: 0, vantar: 0 };
  try {
    const drafts = (await listDrafts({ status: "utkast", limit: 300 })).filter((d) => Date.parse(d.updatedAt) >= FOTON_FRAN);
    const lage = await fotonFor(drafts);
    const kvar: { draft: ContentDraft; produktId: string; slag: PhotoKind }[] = [];
    for (const d of drafts) {
      const l = lage.get(d.id);
      if (!l?.produktId || l.klara) continue;
      for (const slag of ["plagg", "miljo"] as const) if (!l[slag] && (fel.get(`${slag}:${l.produktId}`) ?? 0) < Date.now()) kvar.push({ draft: d, produktId: l.produktId, slag });
    }
    res.vantar = kvar.length;
    let mockup = null as { id: string; bild: Buffer | null } | null;
    for (const k of kvar) {
      if (res.gjorda >= (opts.max ?? 2) || Date.now() > slut || (await scenesLeft()) <= 0) break;
      try {
        if (mockup?.id !== k.produktId) {
          const product = await getClubProduct(k.produktId);
          mockup = { id: k.produktId, bild: product ? await produktMockup(product) : null };
        }
        if (!mockup.bild) throw new Error("produktens bild gick inte att rita");
        await (k.slag === "plagg" ? garmentPhoto : scenePhoto)(k.produktId, { mockup: mockup.bild, season: k.draft.season });
        res.gjorda++;
        res.vantar--;
      } catch (e) {
        if (e instanceof ContentError && e.status === 429) break;
        res.fel++;
        fel.set(`${k.slag}:${k.produktId}`, Date.now() + VILA_MS);
        console.error(`poc/foton ${k.slag} ${k.produktId}: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (res.gjorda || res.fel) console.log(`poc/foton: ${res.gjorda} gjorda, ${res.fel} fel, ${res.vantar} väntar`);
    return res;
  } finally {
    g.pocFotoKo = false;
  }
}

/**
 * Filmen till Stories och TikTok (lib/poc/film.ts) för utkast som inte är skickade: en per varv, eftersom ffmpeg tar
 * tio–tjugo sekunder. Den görs när fotografierna är klara, så att den klipps en gång och med dem i. Kostar inga pengar.
 * Null när kön redan går eller ffmpeg saknas; annars antalet filmer som gjordes.
 */
export async function korFilmKo(): Promise<number | null> {
  if (g.pocFilmKo || !(await hasFfmpeg())) return null;
  g.pocFilmKo = true;
  const fel = (g.pocFilmFel ??= new Map());
  try {
    const drafts = (await listDrafts({ status: "utkast", limit: 300 })).filter((d) => Date.parse(d.updatedAt) >= FOTON_FRAN && (fel.get(d.id) ?? 0) < Date.now());
    const foton = fotonKravs() ? await fotonFor(drafts) : null;
    for (const d of drafts) {
      const l = foton?.get(d.id);
      if (l?.produktId && !l.klara) continue;
      if ((await filmLage(d)).finns) continue;
      try {
        if (!(await klubbFilm(d, await internCtx()))) fel.set(d.id, Date.now() + VILA_MS);
      } catch (e) {
        fel.set(d.id, Date.now() + VILA_MS);
        console.error(`poc/film ${d.clubId} ${d.designId}: ${e instanceof Error ? e.message : e}`);
      }
      return 1;
    }
    return 0;
  } finally {
    g.pocFilmKo = false;
  }
}
