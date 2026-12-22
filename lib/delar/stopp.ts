import { createHash } from "node:crypto";
import { SMALL_PRINT_CM } from "@/lib/newwave/wordmark/spec";
import { type GarmentSpec, readSpec, tryckCm } from "@/lib/poc/build";
import type { ClubProductDraft } from "@/lib/poc/store";
import { delarnasLage } from "./tryck";

/**
 * Reglerna för ett ändrat tryck på varje klubbs plagg, innan något skapas: samma ändring kan ge för liten text på ett
 * mindre plagg, eller två rader på varandra hos en klubb med långt namn. Ett sådant plagg stoppas som när ytan inte går
 * att trycka på (lib/poc/build.ts `godkandaUtkast`), och går inte att häva: det rättas i trycket.
 */

const minne = new Map<string, { fel: Promise<string | null>; till: number }>();
const TID = 10 * 60_000;

/** Det första som inte går att tillverka, eller null. Samma tryck prövas en gång, vilket plagg det än ligger på. */
function felet(spec: GarmentSpec): Promise<string | null> {
  const { club, product, print, design, profil } = spec;
  const nyckel = createHash("md5").update(JSON.stringify([club.id, club.name, club.colors, product.garment, product.baseId, print.zone, tryckCm(spec), design, profil, ...(print.egen ? [print.egen.teknik, print.egen.regel] : [])])).digest("hex");
  const hit = minne.get(nyckel);
  if (hit && hit.till > Date.now()) return hit.fel;
  const fel = delarnasLage(spec).then((l) => (l ? (l.problem[0]?.fel ?? null) : "Trycket gick inte att rita."));
  if (minne.size > 3000) minne.clear();
  minne.set(nyckel, { fel, till: Date.now() + TID });
  fel.catch(() => minne.delete(nyckel));
  return fel;
}

/** Har Craft ändrat något i versionen av trycket som plagget får? */
function andrat(spec: GarmentSpec) {
  const d = spec.design.delar;
  // På en egen produkt väljer tekniken vilken version av wordmarket som ryms (lib/egna/motiv.ts).
  if (spec.print.egen) return Boolean(d);
  const u = spec.design.type === "ordmall" && tryckCm(spec) <= SMALL_PRINT_CM ? d?.liten : d?.stor;
  return Boolean(u && Object.keys(u).length);
}

/** Utkasten, där de som har ett ändrat tryck som inte går att tillverka är stoppade med skälet. */
export async function medDelarnasStopp(utkast: ClubProductDraft[]): Promise<ClubProductDraft[]> {
  const ut = [...utkast];
  const kvar = utkast.flatMap((d, i) => {
    const spec = readSpec(d.spec);
    return spec?.kind === "plagg" && andrat(spec) ? [{ i, spec }] : [];
  });
  for (let n = 0; n < kvar.length; n += 4)
    await Promise.all(
      kvar.slice(n, n + 4).map(async ({ i, spec }) => {
        const fel = await felet(spec).catch((e) => {
          console.error("tryckdelar", spec.design.id, spec.club.id, e instanceof Error ? e.message : e);
          return "Trycket gick inte att rita.";
        });
        if (fel) ut[i] = { ...ut[i], spec: { ...spec, review: { yta: spec.print.zone, ...spec.review, besked: "stoppad", skal: fel, regel: true, tryckdel: true } } };
      }),
    );
  return ut;
}
