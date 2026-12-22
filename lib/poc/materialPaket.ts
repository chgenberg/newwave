import JSZip from "jszip";
import { AI_ETIKETT, AI_ETIKETT_3D, AI_ETIKETT_KOMPOSIT, AI_ETIKETT_TEXT } from "@/lib/ai/etikett";
import { type AiTyp, KALLTYP } from "@/lib/ai/markning";
import { genitive } from "@/lib/newwave/newsletterHtml";
import { type AiBildRad, aiBild, type ContentDraft, draftImage, draftNewsletter, type FetchCtx, fetchImage, isMediaKind, mailText, MED_AI_FOTO, MEDIA_FORMAT, MEDIA_KINDS, slug, zipName } from "./content";
import { filmNamn, filmOmslag, sparadFilm } from "./film";
import { AI_BILD_NAMN, aiBildFormat, FORMAT_NAMN, type GodkannFormat } from "./materialFormat";

/**
 * Klubbens material som filer: på delningssidan, i klubbens paket och i Crafts paket. Alla tre byggs av samma lista,
 * så att det som inte är godkänt aldrig följer med ut (krav 8.4) och AI-märkningen är densamma överallt: i bilderna, i
 * läs-mig-filen och i `ai.json`. Bilderna ritas med serverns egen åtkomst (internCtx), aldrig med besökarens.
 */

export type DeladFil = { format: GodkannFormat; namn: string; matt?: string; fil: string; ai?: AiTyp; omslag?: string };

/** De godkända formaten som filer: AI-bilderna, bildformaten, produkterna, filmen och sist nyhetsbrevet och texterna. */
export function deladeFiler(godkanda: Iterable<GodkannFormat>, u?: { draft: ContentDraft; bilder: AiBildRad[]; film?: boolean }): DeladFil[] {
  const g = new Set(godkanda);
  const medMiljo = Boolean(u?.bilder.some((b) => b.kind === "miljo"));
  const ai = (u?.bilder ?? [])
    .filter((b) => g.has(aiBildFormat(b.kind, b.produkt.id)))
    .map((b): DeladFil => ({ format: aiBildFormat(b.kind, b.produkt.id), namn: AI_BILD_NAMN[b.kind], matt: b.produkt.title, fil: `aibild-${b.kind}-${b.produkt.id}.jpg`, ai: "ai" }));
  const bilder = MEDIA_KINDS.filter((k) => g.has(k)).map((k): DeladFil => ({ format: k, namn: MEDIA_FORMAT[k].namn, matt: MEDIA_FORMAT[k].matt, fil: `${k}.jpg`, ...(medMiljo && MED_AI_FOTO.includes(k) ? { ai: "komposit" as const } : {}) }));
  const produkter = g.has("produktbilder") ? (u?.draft.products ?? []).map((p): DeladFil => ({ format: "produktbilder", namn: p.title, fil: `produkt-${p.id}.jpg` })) : [];
  const film = g.has("film") && u?.film ? [{ format: "film" as const, namn: FORMAT_NAMN.film!, matt: "1080 × 1920", fil: "film.mp4", omslag: "film-omslag.jpg", ...(u.bilder.length ? { ai: "komposit" as const } : {}) }] : [];
  return [...ai, ...bilder, ...film, ...produkter, ...(["nyhetsbrev", "texter"] as const).flatMap((f) => (g.has(f) ? [{ format: f, namn: FORMAT_NAMN[f]!, fil: f === "nyhetsbrev" ? "nyhetsbrev.html" : "texter.txt" }] : []))];
}

export const texterFil = (d: ContentDraft) =>
  `Instagram\n\n${d.texts.instagram}\n\n\nFacebook\n\n${d.texts.facebook}\n\n\nNyhetsbrev\n\nÄmne: ${d.texts.newsletter.subject}\n\n${d.texts.newsletter.body}\n${d.ai ? `\n\n${AI_ETIKETT_TEXT}.\ndigitalSourceType: ${KALLTYP.komposit}\n` : ""}`;

/** En godkänd fil ur materialet: innehållet, typen och namnet vid nedladdning, eller null om den inte är godkänd. */
export async function deladFil(u: { draft: ContentDraft; bilder: AiBildRad[] }, godkanda: Set<GodkannFormat>, fil: string, ctx: FetchCtx): Promise<{ data: Buffer | string; typ: string; namn: string } | null> {
  const { draft } = u;
  const kind = fil.endsWith(".jpg") ? fil.slice(0, -4) : "";
  if (isMediaKind(kind)) return godkanda.has(kind) ? { data: await draftImage(draft, kind, ctx), typ: "image/jpeg", namn: MEDIA_FORMAT[kind].fil } : null;
  if (fil === "nyhetsbrev.html" && godkanda.has("nyhetsbrev")) return { data: await draftNewsletter(draft), typ: "text/html; charset=utf-8", namn: "nyhetsbrev.html" };
  if (fil === "texter.txt" && godkanda.has("texter")) return { data: texterFil(draft), typ: "text/plain; charset=utf-8", namn: "texter.txt" };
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
async function paketfiler(draft: ContentDraft, bilder: AiBildRad[], godkanda: Set<GodkannFormat> | null, ctx: FetchCtx): Promise<PaketFil[]> {
  const med = (f: GodkannFormat) => !godkanda || godkanda.has(f);
  const ut: PaketFil[] = [];
  const nr = (i: number) => String(i + 1).padStart(2, "0");
  const text = draft.ai ? { ai: { typ: "komposit" as const, text: AI_ETIKETT_TEXT } } : {};
  if (med("texter")) {
    ut.push({ fil: "instagram.txt", data: `${draft.texts.instagram}\n`, om: "inlägget, med hashtaggar. Lägg upp med en bild ur mappen bilder.", ...text });
    ut.push({ fil: "facebook.txt", data: `${draft.texts.facebook}\n`, om: "inlägget, med länken till klubbshoppen.", ...text });
  }
  if (med("texter") || med("nyhetsbrev")) ut.push({ fil: "nyhetsbrev.txt", data: `ÄMNESRAD:\n${draft.texts.newsletter.subject}\n\nTEXT:\n${draft.texts.newsletter.body}\n`, om: "nyhetsbrevets ämnesrad och text.", ...text });
  if (med("nyhetsbrev")) ut.push({ fil: "nyhetsbrev.html", data: await draftNewsletter(draft), om: "samma brev som e-postmall.", ...text });
  if (!godkanda) ut.push({ fil: "mejl-till-klubben.txt", data: mailText(draft.mail), om: "mejlet från Craft. Följer inte med i klubbens paket." });

  const om: Record<string, string> = {
    story: "till Instagram och Facebook som story. Lägg till en länk till klubbshoppen.",
    inlagg: "inlägg i flödet på Instagram och Facebook.",
    kvadrat: "inlägg i flödet, kvadratiskt.",
    banner: "överst på klubbens webbplats, med en länk till klubbshoppen.",
    affisch: "skriv ut i A4 och sätt upp i klubbstugan. QR-koden går till klubbshoppen.",
    saljblad: "produkterna, till klubbsäljarna och klubbens försäljning.",
  };
  const medMiljo = bilder.some((b) => b.kind === "miljo");
  for (const k of MEDIA_KINDS)
    if (med(k)) ut.push({ fil: `bilder/${MEDIA_FORMAT[k].fil}`, data: await draftImage(draft, k, ctx), om: om[k], ...(medMiljo && MED_AI_FOTO.includes(k) ? { ai: { typ: "komposit" as const, text: AI_ETIKETT_KOMPOSIT } } : {}) });

  const [produktbilder, aiBilder] = await Promise.all([
    med("produktbilder") ? Promise.all(draft.products.map((p) => fetchImage(p.mockupUrl, ctx))) : [],
    Promise.all(bilder.filter((b) => med(aiBildFormat(b.kind, b.produkt.id))).map(async (b) => ({ b, data: await aiBild(draft, b.url) }))),
  ]);
  aiBilder.forEach(({ b, data }, i) => data && ut.push({ fil: `bilder/ai-bilder/${nr(i)}-${slug(b.produkt.title)}-${b.kind === "miljo" ? "i-miljo" : "plagget"}.jpg`, data, ai: { typ: "ai", text: AI_ETIKETT } }));
  produktbilder.forEach((m, i) => m && ut.push({ fil: `bilder/produkter/${nr(i)}-${slug(draft.products[i].title)}.jpg`, data: m }));
  if (med("produktbilder")) {
    // Plaggen i 3D, de som är ritade (lib/nwg/trebild.ts). De är till för klubben – New Wave får dem aldrig.
    const { treProdukter, treBilder, treBildMarkt } = await import("@/lib/nwg/trebild");
    const plagg = treProdukter(draft);
    const adresser = await treBilder(plagg.map((p) => p.id)).catch(() => new Map<string, string>());
    const tre = await Promise.all(plagg.map(async (p) => ({ p, data: adresser.get(p.id) ? await treBildMarkt(draft, adresser.get(p.id)!).catch(() => null) : null })));
    tre.filter((x) => x.data).forEach((x, i) => ut.push({ fil: `bilder/3d/${nr(i)}-${slug(x.p.title)}.jpg`, data: x.data!, ai: { typ: "komposit", text: AI_ETIKETT_3D } }));
  }
  // Filmen till Stories och TikTok, när den är gjord (lib/poc/film.ts).
  const film = med("film") ? await sparadFilm(draft).catch(() => null) : null;
  if (film) ut.push({ fil: `film/${filmNamn(draft)}`, data: film, om: "en stående film på tio sekunder till Instagram Stories, Reels och TikTok.", ...(bilder.length ? { ai: { typ: "komposit" as const, text: AI_ETIKETT_KOMPOSIT } } : {}) });
  return ut;
}

const MAPPAR: [string, string][] = [
  ["bilder/ai-bilder", "plagget på en person i klubbens miljö och plagget för sig. Bilderna är gjorda med AI."],
  ["bilder/produkter", "produkterna i klubbens färger."],
  ["bilder/3d", "plaggen i 3D, lätt vridna."],
];

/** Läs-mig-filen: vad varje fil är till, och vad AI har gjort – i klartext och med källtypen för maskiner. */
function lasMig(draft: ContentDraft, filer: PaketFil[]): string {
  const medAi = filer.filter((f) => f.ai);
  const grupper = new Map<string, { typ: AiTyp; filer: string[] }>();
  for (const f of medAi) {
    const g = grupper.get(f.ai!.text) ?? { typ: f.ai!.typ, filer: [] };
    const mapp = MAPPAR.find(([m]) => f.fil.startsWith(`${m}/`))?.[0];
    if (!g.filer.includes(mapp ?? f.fil)) g.filer.push(mapp ?? f.fil);
    grupper.set(f.ai!.text, g);
  }
  return [
    `Innehållspaket: ${genitive(draft.clubName)} klubbkollektion`,
    "",
    "Texter och bilder att använda när ni berättar om klubbens egna kläder. Ändra gärna texterna så att de låter som er.",
    "",
    ...filer.filter((f) => f.om).map((f) => `${f.fil} – ${f.om}`),
    ...MAPPAR.filter(([m]) => filer.some((f) => f.fil.startsWith(`${m}/`))).map(([m, vad]) => `${m} – ${vad}`),
    ...(medAi.length
      ? [
          "",
          "AI I MATERIALET",
          ...[...grupper].flatMap(([text, g]) => [`${text}: ${g.filer.join(", ")}`, `  digitalSourceType: ${KALLTYP[g.typ]}`]),
          "Uppgiften står också i filerna och i ai.json. Låt märkningen följa med när ni publicerar.",
        ]
      : []),
    "",
    `Klubbshoppen: ${draft.shopUrl}`,
    "",
  ].join("\n");
}

/** Klubbens material som zip: det godkända, eller allt (`godkanda` null) för internt bruk. */
export async function paketZip(u: { draft: ContentDraft; bilder: AiBildRad[] }, godkanda: Set<GodkannFormat> | null, ctx: FetchCtx): Promise<Buffer> {
  const { draft } = u;
  const filer = await paketfiler(draft, u.bilder, godkanda, ctx);
  const zip = new JSZip();
  zip.file("las-mig.txt", lasMig(draft, filer));
  if (filer.some((f) => f.ai))
    zip.file(
      "ai.json",
      `${JSON.stringify(
        {
          klubb: draft.clubName,
          kollektion: draft.designName,
          ...(draft.ai ? { texter: { uppgift: AI_ETIKETT_TEXT, digitalSourceType: KALLTYP.komposit, modell: draft.ai.model, at: draft.ai.at } } : {}),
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
export const paketNamn = (draft: ContentDraft, internt = false) => (internt ? zipName(draft).replace(/\.zip$/, "-internt.zip") : zipName(draft));
