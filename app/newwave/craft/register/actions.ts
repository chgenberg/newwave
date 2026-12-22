"use server";

import { revalidatePath } from "next/cache";
import { behorig } from "@/lib/konto/atkomst";
import { kan } from "@/lib/konto/roller";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";
import { bolagetsKlubb } from "@/lib/register/granskning";
import { type Andring, godkannKlubb, isLand, isTyp, laggTillKlubb, regKlubb, sparaKlubb, synkaRegister, vantarPaGranskning } from "@/lib/register/klubbar";

const SIDA = "/newwave/craft/register";
const UNDANTAG = `${SIDA}/undantag`;

/** `id` är klubben som lades till: märket läggs till på den i nästa steg. */
export type Svar = { ok: string; id?: string } | { fel: string } | null;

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

/**
 * Sparar klubbens uppgifter. Kräver behörigheten att ändra registret; ändringen väntar sedan på granskning. Märket
 * laddas upp för sig (app/api/v1/register/[id]/marke), och godkännandet görs av granskaren (./granska).
 */
export async function spara(_prev: Svar, form: FormData): Promise<Svar> {
  const vem = await behorig("register", SIDA);
  const id = String(form.get("id") ?? "");
  if (!CLUB_ID.test(id) || !(await bolagetsKlubb(vem.companyId, id))) return { fel: "Klubben finns inte." };
  const nu = await regKlubb(id);
  if (!nu) return { fel: "Klubben finns inte." };
  const a = andring(form);
  if (a.namn !== undefined && !a.namn.trim()) return { fel: "Skriv ett namn." };
  // Bara det som ändrats sparas: en godkänd klubb ska inte granskas om för att någon öppnat och sparat den.
  // Formuläret visar högst fyra färger; en klubb med fler ändras inte av att den öppnas.
  const fore: Andring = { ...nu, typsnitt: nu.typsnitt ?? null, farger: nu.farger.slice(0, 4) };
  const lika = (x: unknown, y: unknown) => JSON.stringify(x || null) === JSON.stringify(y || null);
  const andrat = Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== undefined && !lika(v, fore[k as keyof Andring]))) as Andring;
  if (!Object.keys(andrat).length) return { ok: "Inget är ändrat." };
  await sparaKlubb(id, andrat, vem.userId);
  revalidatePath(SIDA, "layout");
  return { ok: "Sparat." };
}

/** Lägger till en klubb, ett lag, ett förbund eller ett event i bolagets register. */
export async function laggTill(_prev: Svar, form: FormData): Promise<Svar> {
  const vem = await behorig("register", SIDA);
  const a = andring(form);
  if (!a.namn?.trim()) return { fel: "Skriv ett namn." };
  const k = await laggTillKlubb({ ...a, namn: a.namn }, vem.userId, "manuell", undefined, vem.companyId);
  revalidatePath(SIDA, "layout");
  return { ok: `${k.namn} är tillagd.`, id: k.id };
}

/**
 * Fyller i en uppgift direkt på raden i listan över undantag: smeknamnet eller färgerna. Den som också får godkänna
 * godkänner den samtidigt, om inget annat på klubben väntar på granskning.
 */
export async function fyllI(id: string, a: { smeknamn?: string; farger?: string[] }): Promise<Svar> {
  const vem = await behorig("register", UNDANTAG);
  if (!CLUB_ID.test(id) || !(await bolagetsKlubb(vem.companyId, id))) return { fel: "Klubben finns inte." };
  const [smeknamn, farger] = [typeof a.smeknamn === "string" ? a.smeknamn.trim() : "", Array.isArray(a.farger) ? a.farger.map(String) : []];
  if (!smeknamn && !farger.length) return { fel: "Skriv något först." };
  // Registrets klubbar läggs in i databasen när registret synkas: från flödet kan det vara första gången.
  if (!(await regKlubb(id))) await synkaRegister();
  const godkanns = (!vem.roll || kan(vem.roll, "godkanna")) && !(await vantarPaGranskning(id));
  if (!(await sparaKlubb(id, { ...(smeknamn ? { smeknamn } : {}), ...(farger.length ? { farger } : {}) }, vem.userId))) return { fel: "Klubben finns inte." };
  if (godkanns) await godkannKlubb(id, vem.userId);
  return { ok: godkanns ? "Klart" : "Väntar på granskning" };
}
