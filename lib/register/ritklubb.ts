import { createHash } from "node:crypto";
import { type ClubPrefs, readPrefs } from "@/lib/newwave/wordmark/clubPrefs";
import type { WordmarkClub } from "@/lib/newwave/wordmark/render";
import { baseClub, wordmarkClub } from "@/lib/newwave/wordmark/store";
import { query } from "@/lib/poc/db";
import { avvisade, godkandaProfiler, loggaAdress, type Profil, profilensLogga, type Typsnitt } from "./profil";

/**
 * Klubben som designflödet ritar (New Waves krav U2 4.2): namnet, färgerna, märket, typsnitten och smeknamnet som
 * gäller just nu – registrets godkända profil ovanpå det skrapade – och klubben som en redan skapad produkt ritades med.
 *
 * Det som skapas från och med nu sparar klubben som den var (`fryst`, tabellen club_profile_versions) och produkten bär
 * nyckeln i sin specifikation (`profil`). Mockupen, tryckfilen och underlaget ritas ur den, så att en publicerad produkt
 * aldrig ändras av sig själv när registret ändras. En produkt utan nyckel ritas som förut (`wordmarkClub`). Klubbar vars
 * godkända profil inte ändrar något som trycks får ingen nyckel: deras produkter blir exakt som innan.
 */

export type RitKlubb = WordmarkClub & {
  smeknamn?: string;
  kortnamn?: string;
  typsnitt?: Typsnitt;
  /** Märket ur klubbregistret (./marke.ts), när klubben har ett godkänt eget. */
  marke?: string;
  land?: string;
  ort?: string;
};

export const FALTEN = { namn: "namnet", farger: "färgerna", marke: "märket", smeknamn: "smeknamnet", kortnamn: "förkortningen", typsnitt: "typsnittet" } as const;
export type Falt = keyof typeof FALTEN;

const PROFIL = /^[0-9a-f]{16}$/;
export const arProfil = (v: unknown): v is string => typeof v === "string" && PROFIL.test(v);

const lika = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const hex = (f: readonly string[] | undefined) => (f ?? []).map((c) => c.toUpperCase());

/** Gäller klubbens egen rättelse (klubbportalen) före registrets? Ja, när den gjordes efter godkännandet. */
function klubbensSenare(falt: "colors" | "names", egna: ClubPrefs, p: Profil): boolean {
  if (!egna[falt]) return false;
  if (p.vid) return !lika(egna[falt], p.vid[falt]);
  // Godkänt utan egna rättelser, eller innan de sparades med: tiden avgör.
  return Boolean(p.godkandAt && egna.updatedAt && egna.updatedAt > p.godkandAt);
}

/** Klubbens godkända profil ovanpå klubben som den var. Uppgifter som godkänts utan att ändras räknas inte som ändrade. */
function medProfil(grund: WordmarkClub | null, forut: WordmarkClub | null, egna: ClubPrefs, p: Profil): RitKlubb | null {
  if (!grund && !p.namn) return null;
  const klubb: RitKlubb = forut ? { ...forut } : { id: p.id, name: p.namn!, colors: [], sports: p.sport ? [p.sport] : [], ...(profilensLogga(p) ? { logo: profilensLogga(p) } : {}) };
  if (!forut) {
    klubb.colors = p.farger.length ? hex(p.farger) : ["#111111", "#FFFFFF"];
    if (egna.names) klubb.names = egna.names;
    if (egna.colors) klubb.colors = hex(egna.colors);
  } else {
    if (p.namn && p.namn !== grund!.name) {
      klubb.name = p.namn;
      // Namnet på två rader delas om efter det rättade namnet, om klubben inte själv delat det sedan dess.
      if (!klubbensSenare("names", egna, p)) delete klubb.names;
    }
    if (p.farger.length && !lika(hex(p.farger), hex(grund!.colors)) && !klubbensSenare("colors", egna, p)) klubb.colors = hex(p.farger);
  }
  if (p.marke) {
    klubb.logo = loggaAdress(p.id, p.marke);
    delete klubb.logoDark;
    klubb.marke = p.marke;
  }
  if (p.smeknamn) klubb.smeknamn = p.smeknamn;
  if (p.kortnamn) klubb.kortnamn = p.kortnamn;
  if (p.typsnitt) klubb.typsnitt = p.typsnitt;
  if (p.land !== "SE") klubb.land = p.land;
  if (p.ort) klubb.ort = p.ort;
  return klubb;
}

/** Vad som skiljer mellan klubben som något ritades med och klubben nu – bara det som syns i trycket. */
export function skillnad(da: Pick<RitKlubb, "name" | "names" | "colors" | "marke">, nu: Pick<RitKlubb, "name" | "names" | "colors" | "marke">): Falt[] {
  return [
    ...(da.name !== nu.name || !lika(da.names, nu.names) ? (["namn"] as const) : []),
    ...(!lika(hex(da.colors), hex(nu.colors)) ? (["farger"] as const) : []),
    ...((da.marke ?? "") !== (nu.marke ?? "") ? (["marke"] as const) : []),
  ];
}

export type Aktuell = {
  klubb: RitKlubb;
  /** Klubben som den ritas utan registrets profil; null för en klubb som bara finns i registret. */
  forut: WordmarkClub | null;
  /** Det i profilen som ändrar trycket. Tomt: allt ritas som förut. */
  andrat: Falt[];
};

/** Klubben som den gäller nu, för allt som skapas från och med nu. Null för en okänd eller avvisad klubb. */
export async function aktuellKlubb(id: string): Promise<Aktuell | null> {
  const [profiler, nej] = await Promise.all([godkandaProfiler(), avvisade()]);
  if (nej.has(id)) return null;
  const p = profiler.get(id);
  if (!p) {
    const k = await wordmarkClub(id);
    return k ? { klubb: k, forut: k, andrat: [] } : null;
  }
  const egna = await readPrefs(id);
  const grund = await baseClub(id);
  // Klubben med sina egna rättelser, som `wordmarkClub` ger den.
  const forut = grund && { ...grund, ...(egna.colors ? { colors: egna.colors } : {}), ...(egna.names ? { names: egna.names } : {}) };
  const klubb = medProfil(grund, forut, egna, p);
  return klubb ? { klubb, forut, andrat: forut ? skillnad(forut, klubb) : ["namn", "farger", "marke"] } : null;
}

const sparade = new Set<string>();
const versioner = new Map<string, Promise<RitKlubb | null>>();

/** Sparar klubben som den är och ger nyckeln. Samma innehåll ger samma nyckel, så inget sparas två gånger. */
export async function fryst(k: RitKlubb): Promise<string> {
  const data = JSON.stringify(Object.fromEntries(Object.entries(k).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))));
  const nyckel = createHash("sha256").update(data).digest("hex").slice(0, 16);
  if (!sparade.has(nyckel)) {
    await query("INSERT INTO club_profile_versions (hash, club_id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (hash) DO NOTHING", [nyckel, k.id, data]);
    if (sparade.size > 5000) sparade.clear();
    sparade.add(nyckel);
  }
  return nyckel;
}

/** Klubben som den sparades med nyckeln, eller null. En version ändras aldrig och hålls i minnet. */
export function frystKlubb(id: string, nyckel: string): Promise<RitKlubb | null> {
  if (!arProfil(nyckel)) return Promise.resolve(null);
  let hit = versioner.get(nyckel);
  if (!hit) {
    hit = query<{ data: RitKlubb }>("SELECT data FROM club_profile_versions WHERE hash = $1", [nyckel]).then(([r]) => r?.data ?? null);
    versioner.set(nyckel, hit);
    if (versioner.size > 3000) versioner.delete(versioner.keys().next().value!);
    hit.then((v) => v ?? versioner.delete(nyckel)).catch(() => versioner.delete(nyckel));
  }
  return hit.then((k) => (k && k.id === id ? k : null));
}

/** Adressens värde för "klubben som den gäller nu", i förhandsbilder som inte hör till någon produkt. */
export const NU = "nu";

/**
 * Klubben att rita: som den var när produkten skapades (`profil`), som den gäller nu (`"nu"`), eller som förut när inget
 * anges. En klubb som bara finns i registret har inget "förut" och ritas alltid med sin godkända profil.
 */
export async function ritklubb(id: string, profil?: string): Promise<RitKlubb | null> {
  if (profil && profil !== NU) return frystKlubb(id, profil);
  if (!profil) {
    const k = await wordmarkClub(id);
    if (k) return k;
  }
  return (await aktuellKlubb(id))?.klubb ?? null;
}
