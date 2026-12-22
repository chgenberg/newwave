import { markningFor } from "@/lib/ai/bolag";
import type { Markning } from "@/lib/ai/lage";
import { nwgTre, type Tre } from "@/lib/nwg/tre";
import type { Bolag } from "@/lib/poc/store";
import { pocClub } from "@/lib/poc/build";
import { catalogProduct } from "@/lib/poc/catalog";
import { type ContentDraft, draftUrls, listDrafts } from "@/lib/poc/content";
import { filmLage, filmUrl, hasFfmpeg } from "@/lib/poc/film";
import { filmKoLage, FOTON_FRAN, fotoKoLage, fotoMinuter, fotonFor, fotonKravs } from "@/lib/poc/fotoko";
import { gammalt } from "@/lib/poc/gammalt";
import { mejlLage } from "@/lib/poc/klubbmejl";
import { aiVantar, godkannandenFor } from "@/lib/poc/material";
import { getDesign, listClubProducts } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";

/**
 * Det som skapats när Craft godkänt en klubbkollektion, klubb för klubb: produkterna (med det 3D-vyn behöver),
 * utkastet med texter, filer och filmen, och fotografierna som kön på servern gör. Underlag till steget Sociala medier
 * (rutten /api/v1/craft/innehall/oversikt och sidan /newwave/craft/klubbkollektion/sociala-medier).
 *
 * Bara läsning: inget skapas, inget foto beställs och inget skickas härifrån. Svaret har inga e-postadresser.
 */

export const OVERSIKT_MAX_DESIGNER = 12;
export const OVERSIKT_SIDA = 12;
const OVERSIKT_MAX = 48;
const UTAN_MAX = 2000;
const ID = /^[a-z0-9-]{1,40}$/;
const KLUBB = /^[a-z0-9-]{1,80}$/;

export type OversiktProdukt = { id: string; sku: string; title: string; namn: string; mockupUrl: string; tre: Tre | null };
export type OversiktUtkast = {
  id: string;
  designId: string;
  status: ContentDraft["status"];
  texts: { instagram: string; facebook: string };
  mailSubject: string;
  /** Klubben har en e-postadress att skicka till. Adressen själv följer aldrig med. */
  harAdress: boolean;
  /** `paket`: det godkända, när något är godkänt; annars null. `paketAllt`: allt, för internt bruk. AI-bilderna märkta. */
  filer: { story: string; affisch: string; paket: string | null; paketAllt: string; mejl: string; aiMiljo?: string; aiPlagg?: string };
  /** AI-innehåll i klubbens utkast som ingen har godkänt än, och varför materialet är gammalt (tomt = det är det inte). */
  attGodkanna: number;
  gammalt: string[];
  /** Texterna är omskrivna med AI. */
  aiTexter: boolean;
  /**
   * Filmen till Stories och TikTok (lib/poc/film.ts). `finns`: den är gjord för utkastets nuvarande underlag; annars
   * klipps den första gången adressen hämtas. Adressen bär underlagets version, så en ny film får en ny adress.
   * `iKo`: kön klipper filmen av sig själv när fotografierna är klara.
   */
  film: { url: string; finns: boolean; iKo: boolean };
};
/**
 * `vantar`: fotografierna saknas men kön på servern gör dem. `minuter`: ungefär hur länge det dröjer, efter klubbens
 * plats i kön. `vilar`: de gick inte att göra och provas igen inom en halvtimme.
 */
export type OversiktFoton = { miljo?: string; plagg?: string; vantar: boolean; minuter?: number; vilar?: boolean };
/**
 * Fotokön för designernas klubbar: hur många som ska ha fotografier (`klubbar`), hur många som har dem (`klara`),
 * ungefär hur många minuter det dröjer tills den sista är klar (`minuter`, null när inget väntar), timmens gräns
 * (`perTimme`) och hur många klubbar vars fotografier vilar efter ett misslyckat försök.
 */
export type OversiktFotoKo = { klubbar: number; klara: number; minuter: number | null; perTimme: number; vilar: number };
/** Filmerna för designernas klubbar: hur många som ska ha en film och hur många som har den, med fotografierna i. */
export type OversiktFilmKo = { klubbar: number; klara: number };
export type OversiktKlubb = { clubId: string; clubName: string; logo: string; colors: string[]; draft: OversiktUtkast | null; foton: OversiktFoton; products: OversiktProdukt[] };
export type Oversikt = {
  designs: { id: string; name: string }[];
  /** Antal klubbar och klubbprodukter i designerna, alla sidor. */
  clubs: number;
  products: number;
  drafts: number;
  /** Klubbar vars AI-innehåll väntar på att en person godkänner det (mejlet går inte förrän det är gjort). */
  attGodkanna: number;
  /** Designen vars klubbar väntar, att börja granska i. */
  granska: string | null;
  markning: Markning;
  /** Fotografier görs till klubbarnas material här (bildmodellen går att nå och är inte avstängd). */
  fotonKravs: boolean;
  /** Köläget för fotografierna, alla sidor. Null när fotografier inte görs här. */
  fotoKo: OversiktFotoKo | null;
  mejl: { installt: boolean; pa: boolean; prov: boolean };
  /** Filmer går att göra här (ffmpeg finns på servern). */
  filmGar: boolean;
  /** Läget för filmerna, alla sidor. Null när filmer inte görs här. */
  filmKo: OversiktFilmKo | null;
  /**
   * Klubbar som har produkter men inget utkast, per design – underlaget till knappen "Skapa inlägg och mejl".
   * Högst `UTAN_MAX` klubbar per design; `fler` säger att det finns fler än så.
   */
  utanUtkast: { designId: string; clubIds: string[]; fler: boolean }[];
  offset: number;
  items: OversiktKlubb[];
};

/** Designernas id ur adressen (`design=a,b`), utan dubbletter och högst tolv. */
export const designIdsOf = (raw: string | string[] | null | undefined): string[] =>
  [...new Set(((Array.isArray(raw) ? raw[0] : raw) ?? "").slice(0, 2000).split(",").map((s) => s.trim()).filter((s) => ID.test(s)))].slice(0, OVERSIKT_MAX_DESIGNER);

/** AI-bilderna som de lämnar plattformen: märkta (rutten innehall/[id]/filer). Adressen byts när bilden görs om. */
const aiFiler = (draftId: string, f: { produktId: string | null; miljo: string | null; plagg: string | null } | undefined) => {
  const adress = (slag: "miljo" | "plagg", url: string) => `/api/v1/craft/innehall/${draftId}/filer/aibild-${slag}-${f!.produktId}.jpg?b=${encodeURIComponent(url.split("/").at(-1)?.slice(0, 12) ?? "")}`;
  return { ...(f?.produktId && f.miljo ? { aiMiljo: adress("miljo", f.miljo) } : {}), ...(f?.produktId && f.plagg ? { aiPlagg: adress("plagg", f.plagg) } : {}) };
};

// Kön gör bara fotografier för utkast som skapats efter att de infördes (`FOTON_FRAN` i lib/poc/fotoko.ts). För äldre
// utkast kommer inga av sig själva, så sidan ska inte vänta på dem.

/**
 * Översikten för designerna. `klubb` ger bara den klubben (sidan läser om en klubb medan fotografierna görs), annars
 * klubbarna från `offset`, `limit` åt gången, i bokstavsordning. Null när ingen av designerna finns.
 */
export async function oversikt(designIds: string[], opts: { bolag: Bolag; offset?: number; limit?: number; klubb?: string }): Promise<Oversikt | null> {
  const ids = designIds.filter((id) => ID.test(id)).slice(0, OVERSIKT_MAX_DESIGNER);
  const designs = (await Promise.all(ids.map((id) => getDesign(id, opts.bolag).catch(() => null)))).flatMap((d) => (d ? [{ id: d.id, name: d.name }] : []));
  if (!designs.length) return null;
  const [productLists, draftLists] = await Promise.all([
    Promise.all(designs.map((d) => listClubProducts({ designId: d.id, status: "publicerad", bolag: opts.bolag }))),
    Promise.all(designs.map((d) => listDrafts({ designId: d.id, limit: 5000, bolag: opts.bolag }))),
  ]);
  const products = productLists.flat();
  const drafts = draftLists.flat();
  const perKlubb = new Map<string, ClubProduct[]>();
  for (const p of products) perKlubb.set(p.clubId, [...(perKlubb.get(p.clubId) ?? []), p]);
  // En klubb har ett utkast per design; med flera designer gäller det första (designerna i adressens ordning).
  const utkast = new Map<string, ContentDraft>();
  for (const d of drafts) if (!utkast.has(d.clubId)) utkast.set(d.clubId, d);

  const alla = [...perKlubb.keys()].sort((a, b) => a.localeCompare(b, "sv"));
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? OVERSIKT_SIDA)), OVERSIKT_MAX);
  const valda = opts.klubb ? (KLUBB.test(opts.klubb) && perKlubb.has(opts.klubb) ? [opts.klubb] : []) : alla.slice(offset, offset + limit);

  const kravs = fotonKravs(opts.bolag);
  const sidansUtkast = valda.flatMap((id) => (utkast.get(id) ? [utkast.get(id)!] : []));
  // Fotografierna för alla klubbars utkast, inte bara sidans: köläget gäller hela kollektionen.
  const [klubbar, foton, ko, filmer, filmGar] = await Promise.all([
    Promise.all(valda.map((id) => pocClub(id).catch(() => null))),
    fotonFor([...utkast.values()]),
    kravs ? fotoKoLage().catch(() => null) : null,
    Promise.all(sidansUtkast.map(async (d) => [d.id, await filmLage(d).catch(() => ({ finns: false, v: "" }))] as const)),
    hasFfmpeg(),
  ]);
  const film = new Map(filmer);
  // Godkännandena: AI-innehållet som väntar för hela kollektionen, och läget för sidans klubbar.
  const [vantande, godkanda, gamla, markning] = await Promise.all([
    aiVantar([...utkast.values()]).catch(() => new Map<string, string[]>()),
    godkannandenFor(sidansUtkast).then((g) => g.godkant, () => new Map<string, Map<string, string>>()),
    gammalt(sidansUtkast).catch(() => new Map<string, { skal: string[] }>()),
    markningFor(opts.bolag),
  ]);
  const iKo = new Map((ko?.rader ?? []).map((r) => [r.id, r]));
  /** Väntar utkastet på fotografier? Köns egen lista gäller; gick den inte att läsa gäller samma villkor som kön har. */
  const vantarPa = (d: ContentDraft) => (ko ? iKo.has(d.id) : Boolean(kravs && foton.get(d.id)?.klara === false && d.status === "utkast" && Date.parse(d.updatedAt) >= FOTON_FRAN));
  const egna = [...utkast.values()];
  const koRader = egna.flatMap((d) => (iKo.get(d.id) ? [iKo.get(d.id)!] : []));
  const sist = Math.max(0, ...koRader.filter((r) => !r.vilar).map((r) => ko?.fore.get(r.id) ?? 0));
  const klara = egna.filter((d) => foton.get(d.id)?.produktId && foton.get(d.id)?.klara).length;
  const fotoKo: OversiktFotoKo | null = kravs ? { klubbar: klara + egna.filter(vantarPa).length, klara, minuter: ko && sist ? fotoMinuter(sist, ko) : null, perTimme: ko?.perTimme ?? 0, vilar: koRader.filter((r) => r.vilar).length } : null;

  const items = valda.map((clubId, i): OversiktKlubb => {
    const club = klubbar[i];
    const draft = utkast.get(clubId) ?? null;
    const f = draft ? foton.get(draft.id) : undefined;
    // Produkterna i den ordning utkastet har dem (den klubben får se), annars efter artikelnummer.
    const ordning = new Map((draft?.products ?? []).map((p, n) => [p.id, n]));
    const mine = [...(perKlubb.get(clubId) ?? [])].sort((a, b) => (ordning.get(a.id) ?? 999) - (ordning.get(b.id) ?? 999) || a.sku.localeCompare(b.sku) || a.title.localeCompare(b.title, "sv"));
    const filer = draft ? draftUrls(draft.id) : null;
    return {
      clubId,
      clubName: club?.name ?? draft?.clubName ?? clubId,
      logo: club?.logo ?? "",
      colors: club?.colors ?? [],
      draft:
        draft && filer
          ? {
              id: draft.id,
              designId: draft.designId,
              status: draft.status,
              texts: { instagram: draft.texts.instagram, facebook: draft.texts.facebook },
              mailSubject: draft.mail.subject,
              harAdress: draft.mail.to.length > 0,
              // Storyn och affischen ritas om när fotot i miljö finns: adressen byts då, så att webbläsaren hämtar den nya bilden.
              filer: { story: `${filer.story}${f?.miljo ? "?foto=1" : ""}`, affisch: `${filer.poster}${f?.miljo ? "?foto=1" : ""}`, paket: godkanda.get(draft.id)?.size ? filer.zip : null, paketAllt: filer.zipAllt, mejl: `/api/v1/craft/innehall/${draft.id}/mejl`, ...aiFiler(draft.id, f) },
              attGodkanna: vantande.get(draft.id)?.length ?? 0,
              gammalt: gamla.get(draft.id)?.skal ?? [],
              aiTexter: Boolean(draft.ai),
              film: { url: `${filmUrl(draft.id)}?v=${film.get(draft.id)?.v ?? ""}`, finns: Boolean(film.get(draft.id)?.finns), iKo: filmGar && draft.status === "utkast" && Date.parse(draft.updatedAt) >= FOTON_FRAN },
            }
          : null,
      foton: {
        ...(f?.miljo ? { miljo: f.miljo } : {}),
        ...(f?.plagg ? { plagg: f.plagg } : {}),
        vantar: Boolean(draft && vantarPa(draft)),
        ...(draft && ko && iKo.get(draft.id) ? (iKo.get(draft.id)!.vilar ? { vilar: true } : { minuter: fotoMinuter(ko.fore.get(draft.id) ?? 0, ko) }) : {}),
      },
      products: mine.map((p) => ({ id: p.id, sku: p.sku, title: p.title, namn: catalogProduct(p.sku)?.name ?? "", mockupUrl: p.mockupUrl, tre: nwgTre(p) })),
    };
  });

  const utanUtkast = designs.flatMap((d, i) => {
    const med = new Set(draftLists[i].map((x) => x.clubId));
    const utan = [...new Set(productLists[i].map((p) => p.clubId))].filter((id) => !med.has(id)).sort((a, b) => a.localeCompare(b, "sv"));
    return utan.length ? [{ designId: d.id, clubIds: utan.slice(0, UTAN_MAX), fler: utan.length > UTAN_MAX }] : [];
  });
  const lage = mejlLage();
  // Bara det som håller ett mejl: utkast som redan är skickade räknas inte.
  const attGranska = egna.filter((d) => d.status === "utkast" && vantande.get(d.id)?.length);
  return {
    designs,
    clubs: alla.length,
    products: products.length,
    drafts: drafts.length,
    attGodkanna: attGranska.length,
    granska: attGranska[0]?.designId ?? null,
    markning,
    fotonKravs: kravs,
    fotoKo,
    mejl: { installt: lage.installt, pa: lage.pa, prov: lage.prov },
    filmGar,
    filmKo: filmGar ? await filmKoLage(egna, foton, kravs).catch(() => null) : null,
    utanUtkast,
    offset: opts.klubb ? 0 : offset,
    items,
  };
}
