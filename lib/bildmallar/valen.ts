import { TEMPLATES } from "@/lib/newwave/wordmark/templates";
import { bolagetsWordmarks } from "@/lib/newwave/wordmark/store";
import { FONT_ROLE_LABEL, FONTS, type FontId } from "@/lib/newwave/wordmark/fonts";
import { query } from "@/lib/poc/db";
import { getDesign, listDesigns } from "@/lib/poc/store";
import type { Design } from "./mallar";
import type { Bildval } from "./val";

/** Det som går att välja i bildmallarna: bolagets sparade designer och egna wordmarks, våra wordmarks och typsnitten. */
export async function bildvalen(bolag: string): Promise<Bildval[]> {
  const [designer, egna] = await Promise.all([listDesigns(bolag), bolagetsWordmarks(bolag)]);
  const inbyggda = new Set(TEMPLATES.map((t) => t.id));
  return [
    // En sparad halsduk är en färdig vara: den läggs på en stickad yta, inte som motiv.
    ...designer.filter((d) => !(d.source.type === "fil" && d.source.halsduk)).map((d) => ({ id: d.id, namn: d.name, stil: "Sparade designer" })),
    ...egna.filter((t) => !inbyggda.has(t.id)).map((t) => ({ id: t.id, namn: t.name, stil: "Egna wordmarks" })),
    ...TEMPLATES.map((t) => ({ id: t.id, namn: t.name, stil: t.style })),
  ];
}

/** Vad körningen lade på ytorna, för rubriken och listan. Null när den bara har märket. */
export async function valetsNamn(d: Design, bolag: string): Promise<string | null> {
  if (d.design) return (await getDesign(d.design, bolag))?.name ?? "Borttagen design";
  if (!d.wordmark) return null;
  return TEMPLATES.find((t) => t.id === d.wordmark)?.name ?? (await bolagetsWordmarks(bolag)).find((t) => t.id === d.wordmark)?.name ?? d.wordmark;
}

/** Typsnitten till en text: de fria som följer med, och de filer bolaget har laddat upp med rätt att använda dem. */
export async function typsnittsvalen(bolag: string): Promise<Bildval[]> {
  const filer = await query<{ hash: string; name: string }>("SELECT DISTINCT ON (key) hash, name FROM club_fonts WHERE company_id = $1 ORDER BY key, rights_at DESC", [bolag]);
  return [
    ...filer.map((f) => ({ id: `fil:${f.hash}`, namn: f.name, stil: "Uppladdade" })),
    ...(Object.keys(FONTS) as FontId[]).map((id) => ({ id, namn: FONTS[id].label, stil: FONT_ROLE_LABEL[FONTS[id].role] })),
  ];
}
