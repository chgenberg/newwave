import { createHash } from "node:crypto";
import { type Font, parse } from "opentype.js";
import { FONTS, isFontId } from "@/lib/newwave/wordmark/fonts";
import type { Template, TextSlot } from "@/lib/newwave/wordmark/schema";
import { query } from "@/lib/poc/db";
import type { Typsnitt } from "./profil";

/**
 * Klubbens typsnitt i designen (New Waves krav U2 2.1 och 4.2). Klubbprofilen har typsnittens namn; här blir namnet ett
 * typsnitt som går att rita med: ett av våra egna (lib/newwave/wordmark/fonts.ts) eller en fil som laddats upp till
 * registret, med bekräftad rätt att använda den. Finns inget av dem är typsnittet "saknat" – då ritas designen med sitt
 * eget typsnitt, och klubben står i listan över det som saknas.
 *
 * Craft väljer "klubbens typsnitt" för designen när kollektionen görs. Namnraderna får då klubbens rubriktypsnitt och de
 * små raderna brödtexten, om den finns. Referenserna sparas i produkten, så att den ritas likadant för alltid.
 */

/** Det som ritas: ett av våra typsnitts id, eller `fil:<fingeravtryck>` för en uppladdad fil. */
export type TypsnittVal = { rubrik?: string; text?: string };

const FIL = /^fil:([0-9a-f]{16})$/;
export const arTypsnittRef = (v: unknown): v is string => typeof v === "string" && (isFontId(v) || FIL.test(v));

/** "Oswald Bold", "oswald-bold" och "OSWALD" är samma typsnitt; vikten på slutet får saknas. */
export const typsnittsNyckel = (namn: string) =>
  namn
    .toLowerCase()
    .replace(/\.(ttf|otf|woff2?)$/, "")
    .replace(/[^a-z0-9åäöüß]+/g, "");
const VIKT = /(regular|normal|book|medium|semibold|demibold|extrabold|bold|black|heavy|light|thin|italic|oblique|one)+$/;

const EGNA = new Map<string, string>();
for (const [id, f] of Object.entries(FONTS)) {
  const hel = typsnittsNyckel(f.label);
  EGNA.set(hel, id);
  const utan = hel.replace(VIKT, "");
  if (utan.length > 2 && !EGNA.has(utan)) EGNA.set(utan, id);
}

/** Delas mellan modulens kopior, som profilerna (./profil.ts). */
const delat = globalThis as { registerTypsnitt?: { at: number; map: Promise<Map<string, string>> } | null };
const filnyckel = (bolag: string, nyckel: string) => `${bolag}\n${nyckel}`;
/** De uppladdade filerna, bolag och namn → fingeravtryck; det senast uppladdade gäller. */
function uppladdade(): Promise<Map<string, string>> {
  if (!delat.registerTypsnitt || Date.now() - delat.registerTypsnitt.at > 30_000) {
    const map = query<{ company_id: string; key: string; hash: string }>("SELECT company_id, key, hash FROM club_fonts ORDER BY rights_at").then((r) => new Map(r.map((x) => [filnyckel(x.company_id, x.key), x.hash])));
    delat.registerTypsnitt = { at: Date.now(), map };
    map.catch(() => (delat.registerTypsnitt = null));
  }
  return delat.registerTypsnitt.map;
}

/** Typsnittet med namnet, eller null när vi varken har det själva eller bolaget har fått det. */
export async function hittaTypsnitt(namn: string | undefined, bolag: string | null): Promise<string | null> {
  if (!namn?.trim()) return null;
  const nyckel = typsnittsNyckel(namn);
  const fil = bolag ? (await uppladdade().catch(() => new Map<string, string>())).get(filnyckel(bolag, nyckel)) : undefined;
  return fil ? `fil:${fil}` : (EGNA.get(nyckel) ?? null);
}

/** Klubbens typsnitt som går att rita med åt bolaget, och namnen på dem som saknas. */
export async function klubbensTypsnitt(t: Typsnitt | undefined, bolag: string | null): Promise<{ val: TypsnittVal | null; saknas: string[] }> {
  const [rubrik, text] = await Promise.all([hittaTypsnitt(t?.heading, bolag), hittaTypsnitt(t?.body, bolag)]);
  const saknas = [...new Set([t?.heading && !rubrik ? t.heading : "", t?.body && !text ? t.body : ""].filter(Boolean))];
  return { val: rubrik || text ? { ...(rubrik ? { rubrik } : {}), ...(text ? { text } : {}) } : null, saknas };
}

const NAMNRADER: ReadonlySet<TextSlot> = new Set(["name", "name1", "name2", "monogram", "player", "number"]);

/** Mallen med klubbens typsnitt: namnraderna i rubrikens, de övriga i brödtextens. Utan val är mallen som den är. */
export function medTypsnitt<T extends Pick<Template, "layers">>(mall: T, val: TypsnittVal | undefined): T {
  if (!val?.rubrik && !val?.text) return mall;
  return { ...mall, layers: mall.layers.map((l) => {
    if (l.kind !== "text") return l;
    const ny = NAMNRADER.has(l.slot) ? val.rubrik : val.text;
    return ny ? { ...l, font: ny } : l;
  }) };
}

/** Valet i en adress (`tf=rubrik~text`) och tillbaka. */
export const typsnittParam = (v: TypsnittVal) => `${v.rubrik ?? ""}~${v.text ?? ""}`;
export function lasTypsnittParam(raw: string | null): TypsnittVal | undefined {
  const [rubrik, text] = (raw ?? "").split("~");
  const v = { ...(arTypsnittRef(rubrik) ? { rubrik } : {}), ...(arTypsnittRef(text) ? { text } : {}) };
  return v.rubrik || v.text ? v : undefined;
}

// ── Filerna ─────────────────────────────────────────────────────────────────

const lasta = new Map<string, Promise<Font>>();
const tolka = (b: Buffer) => parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);

/** Den uppladdade filen som typsnitt, för lib/newwave/wordmark/render.ts. */
export function typsnittsfil(ref: string): Promise<Font> | null {
  const hash = FIL.exec(ref)?.[1];
  if (!hash) return null;
  let hit = lasta.get(hash);
  if (!hit) {
    hit = query<{ data: Buffer }>("SELECT data FROM club_fonts WHERE hash = $1 LIMIT 1", [hash]).then(([r]) => {
      if (!r) throw new Error("Typsnittsfilen saknas");
      return tolka(r.data);
    });
    lasta.set(hash, hit);
    if (lasta.size > 40) lasta.delete(lasta.keys().next().value!);
    hit.catch(() => lasta.delete(hash));
  }
  return hit;
}

/** Tecknen i svenska och tyska klubbnamn. Saknas ett av dem skulle det bli en tom ruta i trycket. */
const BEHOVS = "ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖÜabcdefghijklmnopqrstuvwxyzåäöüßé0123456789";

/** Sparar en typsnittsfil på namnet som står i klubbarnas profiler. Rätten att använda den bekräftas här, på servern. */
export async function sparaTypsnitt(namn: string, bytes: Buffer, vem: { userId: string; bolag: string; ratt: boolean }): Promise<{ ok: true } | { fel: string }> {
  if (!vem.ratt) return { fel: "Bekräfta att klubben har rätt att använda typsnittet och har gett er det." };
  const nyckel = typsnittsNyckel(namn);
  if (!nyckel) return { fel: "Skriv typsnittets namn." };
  if (!bytes.length || bytes.length > 5_000_000) return { fel: "Välj en TTF- eller OTF-fil, högst 5 MB." };
  let font: Font;
  try {
    font = tolka(bytes);
  } catch {
    return { fel: "Filen går inte att läsa. Välj typsnittet som TTF eller OTF." };
  }
  const saknas = [...BEHOVS].filter((t) => font.charToGlyphIndex(t) === 0);
  if (saknas.length) return { fel: `Typsnittet saknar ${saknas.length > 6 ? "många tecken" : saknas.join(" ")} och går inte att använda för klubbarnas namn.` };
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  await query(
    `INSERT INTO club_fonts (key, name, hash, data, rights_by, company_id) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (company_id, key, hash) DO UPDATE SET name = EXCLUDED.name, rights_by = EXCLUDED.rights_by, rights_at = now()`,
    [nyckel, namn.trim().slice(0, 80), hash, bytes, vem.userId, vem.bolag],
  );
  delat.registerTypsnitt = null;
  return { ok: true };
}

/** Glömmer listan över uppladdade filer (i proven). */
export const glomTypsnitt = () => {
  delat.registerTypsnitt = null;
};
