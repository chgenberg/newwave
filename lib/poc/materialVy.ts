import { AI_ETIKETT_3D } from "@/lib/ai/etikett";
import { type AiTyp } from "@/lib/ai/xmp";
import { type ContentDraft, draftUrls, MED_AI_FOTO, MEDIA_FORMAT, MEDIA_KINDS, type MediaKind } from "./content";
import { filmLage, filmUrl } from "./film";
import { AI_BILD_NAMN, aiBildFormat, FORMAT_NAMN, type GodkannFormat } from "./materialFormat";
import type { Stamplar } from "./stampel";

/**
 * Klubbens material som rutor att titta på och godkänna, i den ordning det visas: AI-bilderna först (de väntar på en
 * person), sedan formaten, produkterna, filmen och texterna. Samma lista på Utskick och när flera klubbar granskas.
 */
export type MaterialRuta = {
  format: GodkannFormat;
  namn: string;
  matt?: string;
  url: string;
  /** Förhandsbilden; saknas för texterna. */
  bild?: string;
  /** Produkternas bilder, som visas tillsammans. */
  bilder?: string[];
  kvot: string;
  ai?: AiTyp;
  /** Vad AI har gjort, när det är något annat än bilderna eller texterna. */
  aiText?: string;
  /** Stämpeln av innehållet som visas (lib/poc/stampel.ts): godkännandet gäller bara det. */
  stampel: string;
};

const KVOT: Record<MediaKind, string> = { story: "aspect-[9/16]", inlagg: "aspect-[4/5]", kvadrat: "aspect-square", banner: "aspect-[3/1]", affisch: "aspect-[210/297]", saljblad: "aspect-[210/297]" };

export async function materialRutor(draft: ContentDraft, s: Stamplar): Promise<MaterialRuta[]> {
  const filer = `/api/v1/craft/innehall/${draft.id}/filer`;
  const st = (f: GodkannFormat) => s.format.get(f) ?? "";
  // Stämpeln i adressen, så att webbläsaren hämtar bilden på nytt när den ändrats.
  const med = (url: string, f: GodkannFormat) => `${url}${url.includes("?") ? "&" : "?"}s=${st(f).slice(0, 8)}`;
  const medMiljo = s.bilder.some((b) => b.kind === "miljo");
  const film = await filmLage(draft).catch(() => ({ finns: false, v: "" }));
  // Plaggen i 3D följer med produkternas bilder till klubben, så den som godkänner ska se dem också.
  const { treBilder, treProdukter } = await import("@/lib/nwg/trebild");
  const tre = [...(await treBilder(treProdukter(draft).map((p) => p.id)).catch(() => new Map<string, string>())).values()];
  return [
    ...s.bilder.map((b): MaterialRuta => {
      const format = aiBildFormat(b.kind, b.produkt.id);
      const url = med(`${filer}/aibild-${b.kind}-${b.produkt.id}.jpg`, format);
      return { format, namn: AI_BILD_NAMN[b.kind], matt: b.produkt.title, url, bild: url, kvot: "aspect-[2/3]", ai: "ai", stampel: st(format) };
    }),
    ...MEDIA_KINDS.map((k): MaterialRuta => {
      const url = med(`${filer}/${k}.jpg`, k);
      return { format: k, namn: MEDIA_FORMAT[k].namn, matt: MEDIA_FORMAT[k].matt, url, bild: url, kvot: KVOT[k], stampel: st(k), ...(medMiljo && MED_AI_FOTO.includes(k) ? { ai: "komposit" as const } : {}) };
    }),
    { format: "produktbilder", namn: FORMAT_NAMN.produktbilder!, url: draft.products[0]?.mockupUrl ?? "#", bilder: [...draft.products.map((p) => p.mockupUrl.replace("&s=800", "&s=480")), ...tre], kvot: "aspect-square", stampel: st("produktbilder"), ...(tre.length ? { ai: "komposit" as const, aiText: AI_ETIKETT_3D } : {}) },
    ...(film.finns ? [{ format: "film" as const, namn: FORMAT_NAMN.film!, url: `${filmUrl(draft.id)}?v=${film.v}`, bild: `${filmUrl(draft.id)}?v=${film.v}&omslag=1`, kvot: "aspect-[9/16]", stampel: st("film"), ...(s.bilder.length ? { ai: "komposit" as const } : {}) }] : []),
    { format: "nyhetsbrev", namn: FORMAT_NAMN.nyhetsbrev!, url: draftUrls(draft.id).newsletter, kvot: "aspect-square", stampel: st("nyhetsbrev"), ...(draft.ai ? { ai: "komposit" as const } : {}) },
    { format: "texter", namn: FORMAT_NAMN.texter!, url: "#texter", kvot: "aspect-square", stampel: st("texter"), ...(draft.ai ? { ai: "komposit" as const } : {}) },
  ];
}
