import { readFile } from "node:fs/promises";
import path from "node:path";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { CLUBS_DIR, clubVector } from "@/lib/newwave/clubRegistry";
import { VECTOR_LABEL, type VectorKind } from "@/lib/newwave/clubVector";
import { query } from "@/lib/poc/db";
import { regKlubb, synkaRegister } from "./klubbar";
import { hamtaMarke } from "./marke";
import type { Typsnitt } from "./profil";
import { type Granskning, isLand, isTyp, LAND_NAMN, type Skillnad, TYP_NAMN } from "./typer";

/** Klubben som den granskas: märket bredvid vektorn, och vad som ändrats sedan den godkändes. Samma i registret och i klubbflödet. */

/** Får bolaget arbeta med klubben? Registrets klubbar kan saknas i databasen innan den synkats första gången. */
export async function bolagetsKlubb(bolag: string, id: string): Promise<boolean> {
  return (await tillatnaKlubbar(bolag, [id])).length > 0;
}

type Godkant = { typ?: string; namn?: string; smeknamn?: string; kortnamn?: string; land?: string; sport?: string; ort?: string; farger?: string[] | null; typsnitt?: Typsnitt | null; marke?: string };
const typsnittText = (t?: Typsnitt | null) => [t?.heading, t?.body].filter(Boolean).join(" · ");

type GranskadRad = { approved: Godkant | null; source: string; reg_name: string | null; reg_sport: string | null; reg_municipality: string | null; reg_colors: string[] | null; kind: string; name: string | null; nickname: string | null; short_name: string | null; country: string; sport: string | null; city: string | null; colors: string[] | null; fonts: Typsnitt | null; mark_hash: string | null };

/**
 * Det som granskaren godkänner. Jämförs med det som godkändes senast, eller med registrets egna uppgifter för en klubb
 * därifrån som ingen har godkänt än. En egen klubb har inget att jämföras med: då är det `forsta`, och uppgifterna visas
 * som de är (namnet, färgerna och märket syns redan i rutan).
 */
async function andringar(id: string): Promise<{ andringar: Skillnad[]; forsta: boolean }> {
  const [r] = await query<GranskadRad>(
    "SELECT approved, source, reg_name, reg_sport, reg_municipality, reg_colors, kind, name, nickname, short_name, country, sport, city, colors, fonts, mark_hash FROM club_registry WHERE club_id = $1 AND status <> 'godkand'",
    [id],
  );
  if (!r) return { andringar: [], forsta: false };
  const forsta = !r.approved && r.source !== "register";
  const da: Godkant = r.approved ?? (forsta ? {} : { typ: "klubb", land: "SE" });
  const farger = (f?: string[] | null) => (f?.length ? f : (r.reg_colors ?? [])).join(" ").toUpperCase();
  const alla: Skillnad[] = [
    { falt: "Namn", fore: da.namn ?? r.reg_name ?? "", efter: r.name ?? r.reg_name ?? "" },
    { falt: "Smeknamn", fore: da.smeknamn ?? "", efter: r.nickname ?? "" },
    { falt: "Förkortning", fore: da.kortnamn ?? "", efter: r.short_name ?? "" },
    { falt: "Typ", fore: isTyp(da.typ) ? TYP_NAMN[da.typ] : "", efter: isTyp(r.kind) ? TYP_NAMN[r.kind] : "" },
    { falt: "Land", fore: isLand(da.land) ? LAND_NAMN[da.land] : "", efter: isLand(r.country) ? LAND_NAMN[r.country] : "" },
    { falt: "Sport", fore: da.sport ?? r.reg_sport ?? "", efter: r.sport ?? r.reg_sport ?? "" },
    { falt: "Ort", fore: da.ort ?? r.reg_municipality ?? "", efter: r.city ?? r.reg_municipality ?? "" },
    { falt: "Färger", fore: farger(da.farger), efter: farger(r.colors) },
    { falt: "Typsnitt", fore: typsnittText(da.typsnitt), efter: typsnittText(r.fonts) },
    { falt: "Märke", fore: da.marke ?? "", efter: r.mark_hash ?? "" },
  ];
  return { andringar: alla.filter((x) => x.fore !== x.efter && !(forsta && ["Namn", "Färger", "Märke"].includes(x.falt))), forsta };
}

const registretsFil = async (id: string): Promise<Buffer | null> => {
  for (const dir of ["logos-hd", "logos"]) {
    const f = await readFile(path.join(CLUBS_DIR, dir, `${id}.png`)).catch(() => null);
    if (f) return f;
  }
  return null;
};

/** Varför registrets märke inte går att trycka som det är, när det går att rita om; null när det redan är godkänt eller fel bild. */
async function registrets(id: string): Promise<Granskning["registrets"]> {
  const v = await clubVector(id);
  const k: VectorKind = v?.k ?? "ovrigt";
  if (k === "godkand" || k === "felbild" || !(await registretsFil(id))) return null;
  return { bild: `/api/v1/newwave/registry/${id}/logo.png`, skal: VECTOR_LABEL[k].title };
}

/** Registrets eget märke som fil, att rita om till vektor. */
export const registretsMarke = async (id: string): Promise<Buffer | null> => ((await clubVector(id))?.k === "felbild" ? null : registretsFil(id));

/** Klubben med allt den som granskar behöver se, eller null när den inte finns. */
export async function granskning(id: string, far: Granskning["far"]): Promise<Granskning | null> {
  let klubb = await regKlubb(id);
  if (!klubb) {
    // Registrets klubbar läggs in när registret synkas: från flödet kan det vara första gången.
    await synkaRegister();
    klubb = await regKlubb(id);
  }
  if (!klubb) return null;
  const m = klubb.marke ? await hamtaMarke(id, klubb.marke) : null;
  return {
    klubb,
    marke: m ? { hash: m.hash, vektor: m.vektor, metod: m.metod, avvikelse: m.avvikelse, farger: m.farger, ...(m.problem ? { problem: m.problem } : {}), godkant: Boolean(m.godkantAt) && klubb.status === "godkand" } : null,
    registrets: klubb.source === "register" ? await registrets(id) : null,
    vektor: !m && klubb.source === "register" && (await clubVector(id))?.k === "godkand" ? `/api/v1/newwave/registry/${id}/vektor.png` : null,
    ...(await andringar(id)),
    far,
  };
}
