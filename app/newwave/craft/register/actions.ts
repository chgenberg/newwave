"use server";

import { revalidatePath } from "next/cache";
import { behorig } from "@/lib/konto/atkomst";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";
import { type Andring, avvisaKlubb, godkannKlubb, importeraCsv, isLand, isTyp, laggTillKlubb, sparaKlubb, sparaLogga } from "@/lib/register/klubbar";

const SIDA = "/newwave/craft/register";

export type Svar = { ok: string } | { fel: string } | null;

const falt = (form: FormData, k: string) => (form.has(k) ? String(form.get(k) ?? "") : undefined);

/** Formulärets fält som en ändring. Färgerna skrivs som #RRGGBB med mellanslag eller kommatecken emellan. */
function andring(form: FormData): Andring {
  const typ = falt(form, "typ");
  const land = falt(form, "land");
  const farger = falt(form, "farger");
  const rubrik = falt(form, "typsnitt_rubrik")?.trim().slice(0, 80);
  const brod = falt(form, "typsnitt_brod")?.trim().slice(0, 80);
  return {
    ...(rubrik !== undefined || brod !== undefined ? { typsnitt: rubrik || brod ? { ...(rubrik ? { heading: rubrik } : {}), ...(brod ? { body: brod } : {}) } : null } : {}),
    ...(typ !== undefined ? { typ: isTyp(typ) ? typ : "klubb" } : {}),
    ...(land !== undefined ? { land: isLand(land) ? land : "SE" } : {}),
    ...(farger !== undefined ? { farger: farger.split(/[\s,|]+/).filter(Boolean) } : {}),
    namn: falt(form, "namn"),
    smeknamn: falt(form, "smeknamn"),
    kortnamn: falt(form, "kortnamn"),
    sport: falt(form, "sport"),
    ort: falt(form, "ort"),
    webb: falt(form, "webb"),
    anteckning: falt(form, "anteckning"),
  };
}

export async function spara(_prev: Svar, form: FormData): Promise<Svar> {
  const vem = await behorig("register", SIDA);
  const id = String(form.get("id") ?? "");
  if (!CLUB_ID.test(id)) return { fel: "Okänd klubb." };
  const k = await sparaKlubb(id, andring(form), vem.userId);
  if (!k) return { fel: "Klubben finns inte." };
  const logga = form.get("logga");
  if (logga instanceof File && logga.size) {
    if (form.get("ratt") !== "1") return { fel: "Bekräfta att klubben har gett er rätt att använda märket." };
    if (!(await sparaLogga(id, Buffer.from(await logga.arrayBuffer()), logga.type, vem.userId))) return { fel: "Märket ska vara PNG, JPG, WEBP eller SVG, högst 4 MB." };
  }
  revalidatePath(SIDA);
  return { ok: "Sparat." };
}

export async function godkann(form: FormData): Promise<void> {
  const vem = await behorig("register", SIDA);
  const id = String(form.get("id") ?? "");
  if (CLUB_ID.test(id)) await godkannKlubb(id, vem.userId);
  revalidatePath(SIDA);
}

export async function avvisa(form: FormData): Promise<void> {
  const vem = await behorig("register", SIDA);
  const id = String(form.get("id") ?? "");
  if (CLUB_ID.test(id)) await avvisaKlubb(id, vem.userId, String(form.get("skal") ?? ""));
  revalidatePath(SIDA);
}

export async function laggTill(_prev: Svar, form: FormData): Promise<Svar> {
  const vem = await behorig("register", SIDA);
  const a = andring(form);
  if (!a.namn?.trim()) return { fel: "Skriv ett namn." };
  const k = await laggTillKlubb({ ...a, namn: a.namn }, vem.userId);
  const logga = form.get("logga");
  if (logga instanceof File && logga.size && !(await sparaLogga(k.id, Buffer.from(await logga.arrayBuffer()), logga.type, vem.userId)))
    return { fel: `${k.namn} är tillagd, men märket ska vara PNG, JPG, WEBP eller SVG, högst 4 MB.` };
  revalidatePath(SIDA);
  return { ok: `${k.namn} är tillagd.` };
}

export async function importera(_prev: Svar, form: FormData): Promise<Svar> {
  const vem = await behorig("register", SIDA);
  const fil = form.get("fil");
  const text = fil instanceof File && fil.size ? await fil.text() : String(form.get("text") ?? "");
  if (text.length > 2_000_000) return { fel: "Filen är för stor (högst 2 MB)." };
  if (!text.trim()) return { fel: "Välj en CSV-fil eller klistra in raderna." };
  try {
    const { inlagda, hoppade } = await importeraCsv(text, vem.userId);
    revalidatePath(SIDA);
    return inlagda ? { ok: `${inlagda} importerade${hoppade ? `, ${hoppade} rader utan namn hoppades över` : ""}.` } : { fel: "Inga rader med namn hittades. Första raden ska namnge kolumnerna (namn, typ, smeknamn, land …)." };
  } catch (e) {
    console.error("register/importera", e instanceof Error ? e.message : e);
    return { fel: "Importen gick inte. Inget lades in." };
  }
}
