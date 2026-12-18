import JSZip from "jszip";
import { type ContentDraft, draftImage, draftNewsletter, type FetchCtx, isMediaKind, MEDIA_FORMAT, type MediaKind, zipName } from "./content";
import type { GodkannFormat } from "./material";

/**
 * Det delade materialet (lib/poc/material.ts): bara de godkända formaten, som filer och som ett paket. Bilderna ritas
 * med serverns egen åtkomst (internCtx), aldrig med besökarens.
 */

export type DeladFil = { format: GodkannFormat; namn: string; matt?: string; fil: string };

/** De godkända formaten som filer, i MEDIA_FORMAT-ordningen och sist nyhetsbrevet och texterna. */
export function deladeFiler(godkanda: Iterable<GodkannFormat>): DeladFil[] {
  const g = new Set(godkanda);
  const bilder = (Object.keys(MEDIA_FORMAT) as MediaKind[]).filter((k) => g.has(k)).map((k) => ({ format: k, namn: MEDIA_FORMAT[k].namn, matt: MEDIA_FORMAT[k].matt, fil: `${k}.jpg` }));
  return [...bilder, ...(g.has("nyhetsbrev") ? [{ format: "nyhetsbrev" as const, namn: "Nyhetsbrev", fil: "nyhetsbrev.html" }] : []), ...(g.has("texter") ? [{ format: "texter" as const, namn: "Texter", fil: "texter.txt" }] : [])];
}

export const texterFil = (d: ContentDraft) => `Instagram\n\n${d.texts.instagram}\n\n\nFacebook\n\n${d.texts.facebook}\n\n\nNyhetsbrev\n\nÄmne: ${d.texts.newsletter.subject}\n\n${d.texts.newsletter.body}\n`;

/** En godkänd fil ur paketet: innehållet, typen och namnet vid nedladdning, eller null om den inte är godkänd. */
export async function deladFil(draft: ContentDraft, godkanda: Set<GodkannFormat>, fil: string, ctx: FetchCtx): Promise<{ data: Buffer | string; typ: string; namn: string } | null> {
  const kind = fil.endsWith(".jpg") ? fil.slice(0, -4) : "";
  if (isMediaKind(kind) && godkanda.has(kind)) return { data: await draftImage(draft, kind, ctx), typ: "image/jpeg", namn: MEDIA_FORMAT[kind].fil };
  if (fil === "nyhetsbrev.html" && godkanda.has("nyhetsbrev")) return { data: await draftNewsletter(draft), typ: "text/html; charset=utf-8", namn: "nyhetsbrev.html" };
  if (fil === "texter.txt" && godkanda.has("texter")) return { data: texterFil(draft), typ: "text/plain; charset=utf-8", namn: "texter.txt" };
  return null;
}

/** Hela det godkända paketet som zip. */
export async function deladZip(draft: ContentDraft, godkanda: Set<GodkannFormat>, ctx: FetchCtx): Promise<Buffer> {
  const zip = new JSZip();
  for (const f of deladeFiler(godkanda)) {
    const fil = await deladFil(draft, godkanda, f.fil, ctx);
    if (fil) zip.file(f.format === "nyhetsbrev" || f.format === "texter" ? fil.namn : `bilder/${fil.namn}`, fil.data);
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export const deladZipNamn = zipName;
