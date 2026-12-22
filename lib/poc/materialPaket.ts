import JSZip from "jszip";
import { type AiTyp, KALLTYP } from "@/lib/ai/markning";
import { delatTexter } from "@/lib/delat/texter";
import { genitive } from "@/lib/newwave/newsletterHtml";
import { type Sprak, sprakFor, texter } from "@/lib/sprak";
import { type AiBildRad, aiBild, type ContentDraft, draftImage, draftNewsletter, type FetchCtx, fetchImage, isMediaKind, mailText, materialKlubb, MED_AI_FOTO, MEDIA_FORMAT, MEDIA_KINDS, slug, zipName } from "./content";
import { filmNamn, filmOmslag, sparadFilm } from "./film";
import { aiBildFormat, FORMAT_NAMN, type GodkannFormat } from "./materialFormat";

/**
 * Klubbens material som filer: på delningssidan, i klubbens paket och i Crafts paket. Alla tre byggs av samma lista,
 * så att det som inte är godkänt aldrig följer med ut (krav 8.4) och AI-märkningen är densamma överallt: i bilderna, i
 * läs-mig-filen och i `ai.json`. Bilderna ritas med serverns egen åtkomst (internCtx), aldrig med besökarens.
 * De fasta orden och filernas namn följer klubbens språk (lib/delat/texter.ts).
 */

export const materialetsSprak = async (draft: ContentDraft): Promise<Sprak> => sprakFor((await materialKlubb(draft).catch(() => null))?.land);

/** AI-märkningens texter på klubbens språk. */
const etiketter = (sprak: Sprak) => ({ ai: texter(sprak).aiMarkning, komposit: delatTexter(sprak).aiKomposit, tre: texter(sprak).aiMarkningTre, text: delatTexter(sprak).aiText });

/** Filnamnen i paketet och vid nedladdning, för en tysk klubb. */
const PA_TYSKA: [RegExp, string][] = [
  [/^nyhetsbrev\./, "newsletter."],
  [/^texter\.txt$/, "texte.txt"],
  [/\/ai-bilder\//, "/ki-bilder/"],
  [/\/ai-bilder$/, "/ki-bilder"],
  [/^ai-bild-/, "ki-bild-"],
  [/-i-miljo\.jpg$/, "-im-umfeld.jpg"],
  [/-plagget\.jpg$/, "-kleidung.jpg"],
  [/\/produkter(?=\/|$)/, "/produkte"],
  [/(^|\/)inlagg-/, "$1beitrag-"],
  [/(^|\/)affisch-/, "$1plakat-"],
  [/(^|\/)saljblad-/, "$1verkaufsblatt-"],
  [/klubbkollektion/, "vereinskollektion"],
];
const filPa = (fil: string, sprak: Sprak) => (sprak === "de" ? PA_TYSKA.reduce((f, [re, ny]) => f.replace(re, ny), fil) : fil);

export type DeladFil = { format: GodkannFormat; namn: string; matt?: string; fil: string; ai?: AiTyp; omslag?: string };

/** De godkända formaten som filer: AI-bilderna, bildformaten, produkterna, filmen och sist nyhetsbrevet och texterna. */
export function deladeFiler(godkanda: Iterable<GodkannFormat>, u?: { draft: ContentDraft; bilder: AiBildRad[]; film?: boolean }, sprak: Sprak = "sv"): DeladFil[] {
  const t = delatTexter(sprak);
  const g = new Set(godkanda);
  const medMiljo = Boolean(u?.bilder.some((b) => b.kind === "miljo"));
  const ai = (u?.bilder ?? [])
    .filter((b) => g.has(aiBildFormat(b.kind, b.produkt.id)))
    .map((b): DeladFil => ({ format: aiBildFormat(b.kind, b.produkt.id), namn: t.aiBild[b.kind], matt: b.produkt.title, fil: `aibild-${b.kind}-${b.produkt.id}.jpg`, ai: "ai" }));
  const bilder = MEDIA_KINDS.filter((k) => g.has(k)).map((k): DeladFil => ({ format: k, namn: t.format[k] ?? MEDIA_FORMAT[k].namn, matt: MEDIA_FORMAT[k].matt, fil: `${k}.jpg`, ...(medMiljo && MED_AI_FOTO.includes(k) ? { ai: "komposit" as const } : {}) }));
  const produkter = g.has("produktbilder") ? (u?.draft.products ?? []).map((p): DeladFil => ({ format: "produktbilder", namn: p.title, fil: `produkt-${p.id}.jpg` })) : [];
  const film = g.has("film") && u?.film ? [{ format: "film" as const, namn: t.format.film ?? FORMAT_NAMN.film!, matt: "1080 × 1920", fil: "film.mp4", omslag: "film-omslag.jpg", ...(u.bilder.length ? { ai: "komposit" as const } : {}) }] : [];
  return [...ai, ...bilder, ...film, ...produkter, ...(["nyhetsbrev", "texter"] as const).flatMap((f) => (g.has(f) ? [{ format: f, namn: t.format[f] ?? FORMAT_NAMN[f]!, fil: f === "nyhetsbrev" ? "nyhetsbrev.html" : "texter.txt" }] : []))];
}

export const texterFil = (d: ContentDraft, sprak: Sprak = "sv") =>
  `Instagram\n\n${d.texts.instagram}\n\n\nFacebook\n\n${d.texts.facebook}\n\n\n${delatTexter(sprak).format.nyhetsbrev ?? FORMAT_NAMN.nyhetsbrev}\n\n${delatTexter(sprak).amne}: ${d.texts.newsletter.subject}\n\n${d.texts.newsletter.body}\n${d.ai ? `\n\n${delatTexter(sprak).aiText}.\ndigitalSourceType: ${KALLTYP.komposit}\n` : ""}`;

/** En godkänd fil ur materialet: innehållet, typen och namnet vid nedladdning, eller null om den inte är godkänd. */
export async function deladFil(u: { draft: ContentDraft; bilder: AiBildRad[] }, godkanda: Set<GodkannFormat>, fil: string, ctx: FetchCtx): Promise<{ data: Buffer | string; typ: string; namn: string } | null> {
  const { draft } = u;
  const sprak = await materialetsSprak(draft);
  const f = await filen(u, godkanda, fil, ctx, sprak);
  return f && { ...f, namn: filPa(f.namn, sprak) };
}

async function filen(u: { draft: ContentDraft; bilder: AiBildRad[] }, godkanda: Set<GodkannFormat>, fil: string, ctx: FetchCtx, sprak: Sprak): Promise<{ data: Buffer | string; typ: string; namn: string } | null> {
  const { draft } = u;
  const kind = fil.endsWith(".jpg") ? fil.slice(0, -4) : "";
  if (isMediaKind(kind)) return godkanda.has(kind) ? { data: await draftImage(draft, kind, ctx), typ: "image/jpeg", namn: MEDIA_FORMAT[kind].fil } : null;
  if (fil === "nyhetsbrev.html" && godkanda.has("nyhetsbrev")) return { data: await draftNewsletter(draft), typ: "text/html; charset=utf-8", namn: "nyhetsbrev.html" };
  if (fil === "texter.txt" && godkanda.has("texter")) return { data: texterFil(draft, sprak), typ: "text/plain; charset=utf-8", namn: "texter.txt" };
  if (fil === "film.mp4" || fil === "film-omslag.jpg") {
    const data = godkanda.has("film") ? await (fil === "film.mp4" ? sparadFilm(draft) : filmOmslag(draft)) : null;
    return data ? { data, typ: fil === "film.mp4" ? "video/mp4" : "image/jpeg", namn: fil === "film.mp4" ? filmNamn(draft) : fil } : null;
  }
  const ai = /^aibild-(miljo|plagg)-([a-z0-9-]{1,40})\.jpg$/.exec(fil);
  if (ai) {
    const b = u.bilder.find((x) => x.kind === ai[1] && x.produkt.id === ai[2]);
    const data = b && godkanda.has(aiBildFormat(b.kind, b.produkt.id)) ? await aiBild(draft, b.url) : null;
    return data ? { data, typ: "image/jpeg", namn: `ai-bild-${slug(b!.produkt.title)}-${b!.kind === "miljo" ? "i-miljo" : "plagget"}.jpg` } : null;
  }
  const produkt = godkanda.has("produktbilder") ? draft.products.find((p) => fil === `produkt-${p.id}.jpg`) : null;
  const data = produkt ? await fetchImage(produkt.mockupUrl, ctx) : null;
  return data ? { data, typ: "image/jpeg", namn: `${slug(produkt!.title)}.jpg` } : null;
}

type PaketFil = { fil: string; data: Buffer | string; om?: string; ai?: { typ: AiTyp; text: string } };

/** Filerna i paketet: det godkända, eller allt (`godkanda` null) för internt bruk. */
async function paketfiler(draft: ContentDraft, bilder: AiBildRad[], godkanda: Set<GodkannFormat> | null, ctx: FetchCtx, sprak: Sprak): Promise<PaketFil[]> {
  const { om, amnesrad, text: brodtext } = { ...delatTexter(sprak).paket, amnesrad: sprak === "de" ? "BETREFF" : "ÄMNESRAD", text: "TEXT" };
  const etikett = etiketter(sprak);
  const med = (f: GodkannFormat) => !godkanda || godkanda.has(f);
  const ut: PaketFil[] = [];
  const nr = (i: number) => String(i + 1).padStart(2, "0");
  const text = draft.ai ? { ai: { typ: "komposit" as const, text: etikett.text } } : {};
  if (med("texter")) {
    ut.push({ fil: "instagram.txt", data: `${draft.texts.instagram}\n`, om: om.instagram, ...text });
    ut.push({ fil: "facebook.txt", data: `${draft.texts.facebook}\n`, om: om.facebook, ...text });
  }
  if (med("texter") || med("nyhetsbrev")) ut.push({ fil: "nyhetsbrev.txt", data: `${amnesrad}:\n${draft.texts.newsletter.subject}\n\n${brodtext}:\n${draft.texts.newsletter.body}\n`, om: om.nyhetsbrev, ...text });
  if (med("nyhetsbrev")) ut.push({ fil: "nyhetsbrev.html", data: await draftNewsletter(draft), om: om.nyhetsbrevHtml, ...text });
  if (!godkanda) ut.push({ fil: "mejl-till-klubben.txt", data: mailText(draft.mail), om: om.mejl });

  const medMiljo = bilder.some((b) => b.kind === "miljo");
  for (const k of MEDIA_KINDS)
    if (med(k)) ut.push({ fil: `bilder/${MEDIA_FORMAT[k].fil}`, data: await draftImage(draft, k, ctx), om: om[k], ...(medMiljo && MED_AI_FOTO.includes(k) ? { ai: { typ: "komposit" as const, text: etikett.komposit } } : {}) });

  const [produktbilder, aiBilder] = await Promise.all([
    med("produktbilder") ? Promise.all(draft.products.map((p) => fetchImage(p.mockupUrl, ctx))) : [],
    Promise.all(bilder.filter((b) => med(aiBildFormat(b.kind, b.produkt.id))).map(async (b) => ({ b, data: await aiBild(draft, b.url) }))),
  ]);
  aiBilder.forEach(({ b, data }, i) => data && ut.push({ fil: `bilder/ai-bilder/${nr(i)}-${slug(b.produkt.title)}-${b.kind === "miljo" ? "i-miljo" : "plagget"}.jpg`, data, ai: { typ: "ai", text: etikett.ai } }));
  produktbilder.forEach((m, i) => m && ut.push({ fil: `bilder/produkter/${nr(i)}-${slug(draft.products[i].title)}.jpg`, data: m }));
  if (med("produktbilder")) {
    // Plaggen i 3D, de som är ritade (lib/nwg/trebild.ts). De är till för klubben – New Wave får dem aldrig.
    const { treProdukter, treBilder, treBildMarkt } = await import("@/lib/nwg/trebild");
    const plagg = treProdukter(draft);
    const adresser = await treBilder(plagg.map((p) => p.id)).catch(() => new Map<string, string>());
    const tre = await Promise.all(plagg.map(async (p) => ({ p, data: adresser.get(p.id) ? await treBildMarkt(draft, adresser.get(p.id)!).catch(() => null) : null })));
    tre.filter((x) => x.data).forEach((x, i) => ut.push({ fil: `bilder/3d/${nr(i)}-${slug(x.p.title)}.jpg`, data: x.data!, ai: { typ: "komposit", text: etikett.tre } }));
  }
  // Filmen till Stories och TikTok, när den är gjord (lib/poc/film.ts).
  const film = med("film") ? await sparadFilm(draft).catch(() => null) : null;
  if (film) ut.push({ fil: `film/${filmNamn(draft)}`, data: film, om: om.film, ...(bilder.length ? { ai: { typ: "komposit" as const, text: etikett.komposit } } : {}) });
  return ut.map((f) => ({ ...f, fil: filPa(f.fil, sprak) }));
}

/** Läs-mig-filen: vad varje fil är till, och vad AI har gjort – i klartext och med källtypen för maskiner. */
function lasMig(draft: ContentDraft, filer: PaketFil[], sprak: Sprak): string {
  const t = delatTexter(sprak).paket;
  const MAPPAR = t.mappar.map(([m, vad]) => [filPa(m, sprak), vad] as const);
  const medAi = filer.filter((f) => f.ai);
  const grupper = new Map<string, { typ: AiTyp; filer: string[] }>();
  for (const f of medAi) {
    const g = grupper.get(f.ai!.text) ?? { typ: f.ai!.typ, filer: [] };
    const mapp = MAPPAR.find(([m]) => f.fil.startsWith(`${m}/`))?.[0];
    if (!g.filer.includes(mapp ?? f.fil)) g.filer.push(mapp ?? f.fil);
    grupper.set(f.ai!.text, g);
  }
  return [
    t.rubrik(sprak === "de" ? draft.clubName : genitive(draft.clubName)),
    "",
    t.inledning,
    "",
    ...filer.filter((f) => f.om).map((f) => `${f.fil} – ${f.om}`),
    ...MAPPAR.filter(([m]) => filer.some((f) => f.fil.startsWith(`${m}/`))).map(([m, vad]) => `${m} – ${vad}`),
    ...(medAi.length
      ? [
          "",
          t.ai,
          ...[...grupper].flatMap(([text, g]) => [`${text}: ${g.filer.join(", ")}`, `  digitalSourceType: ${KALLTYP[g.typ]}`]),
          t.aiFolja,
        ]
      : []),
    "",
    `${t.shoppen}: ${draft.shopUrl}`,
    "",
  ].join("\n");
}

/** Klubbens material som zip: det godkända, eller allt (`godkanda` null) för internt bruk. */
export async function paketZip(u: { draft: ContentDraft; bilder: AiBildRad[] }, godkanda: Set<GodkannFormat> | null, ctx: FetchCtx): Promise<Buffer> {
  const { draft } = u;
  // Crafts eget paket (internt) är på svenska.
  const sprak: Sprak = godkanda ? await materialetsSprak(draft) : "sv";
  const filer = await paketfiler(draft, u.bilder, godkanda, ctx, sprak);
  const zip = new JSZip();
  zip.file(sprak === "de" ? "liesmich.txt" : "las-mig.txt", lasMig(draft, filer, sprak));
  if (filer.some((f) => f.ai))
    zip.file(
      "ai.json",
      `${JSON.stringify(
        {
          klubb: draft.clubName,
          kollektion: draft.designName,
          ...(draft.ai ? { texter: { uppgift: etiketter(sprak).text, digitalSourceType: KALLTYP.komposit, modell: draft.ai.model, at: draft.ai.at } } : {}),
          filer: filer.flatMap((f) => (f.ai ? [{ fil: f.fil, uppgift: f.ai.text, digitalSourceType: KALLTYP[f.ai.typ] }] : [])),
        },
        null,
        2,
      )}\n`,
    );
  for (const f of filer) zip.file(f.fil, f.data);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

/** Paketets filnamn; det interna heter så, att det inte skickas till klubben av misstag. */
export const paketNamn = (draft: ContentDraft, internt = false, sprak: Sprak = "sv") => (internt ? zipName(draft).replace(/\.zip$/, "-internt.zip") : filPa(zipName(draft), sprak));
