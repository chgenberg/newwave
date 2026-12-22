import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { deltaE } from "@/lib/scarf";
import { delTexter, medDelar } from "@/lib/delar/regler";
import { designensDelar } from "@/lib/delar/lagring";
import { readAsset } from "@/lib/newwave/asset";
import { CLUBS_DIR } from "@/lib/newwave/clubRegistry";
import { renderWordmark, saknadeTecken, textShape, wordmarkPng } from "@/lib/newwave/wordmark/render";
import type { TextLayerT } from "@/lib/newwave/wordmark/schema";
import { bolagetsMall } from "@/lib/newwave/wordmark/store";
import { clubArtwork, designArt, garmentWordmark, knockout, pocClub, type PocClub, slotTexts, tintArt } from "@/lib/poc/build";
import { vektormarke } from "@/lib/nwg/filer";
import { newId, query } from "@/lib/poc/db";
import { getDesign } from "@/lib/poc/store";
import type { Design as SparadDesign } from "@/lib/poc/types";
import { markesFiler } from "@/lib/register/marke";
import { arEgetMarke } from "@/lib/register/profil";
import { type RitKlubb, ritklubb } from "@/lib/register/ritklubb";
import { arTypsnittRef, klubbensTypsnitt, medTypsnitt, type TypsnittVal } from "@/lib/register/typsnitt";
import { bryt, type DelFarg, FALT, FAST_FARG, type Faltvarden, fyllFalt, type MotivDel } from "./motivdel";

/**
 * Det sammansatta motivet på en yta (New Waves krav U2 16.2 och 16.7): delarna i mallen ritade för klubben och lagda på
 * en genomskinlig duk i ytans proportioner. Motorn (./motor.ts) lägger sedan duken på fotot som ett enda motiv, i
 * perspektiv, efter vecken och med fotots ljus. Inget av det här blir en tryckfil: bilderna är till för visning.
 */

/** Dukens längsta sida i pixlar. */
const DUK = 2400;

// ── Färgen ──────────────────────────────────────────────────────────────────

const HEX = /^#[0-9A-Fa-f]{6}$/;
const ljushet = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Kontrasten mellan två färger, 1–21 (WCAG). */
export const kontrast = (a: string, b: string) => {
  const [x, y] = [ljushet(a), ljushet(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** Så mycket ska delen skilja sig från plagget för att synas på bild, och för att gå att läsa på håll. */
export const MINST_KONTRAST = 2;
export const LASBAR_KONTRAST = 3;

/**
 * Delens färg på plagget. Klubbens färg byts mot nästa av klubbens färger som syns, och till sist mot vitt eller svart;
 * en fast färg ändras aldrig utan kommer tillbaka som `svag` när den inte syns. `iFotot` är plagget så ljust eller mörkt
 * som det är på fotot: en produkts angivna färg kan vara mörkare än den ser ut.
 */
export function valjFarg(farg: DelFarg | undefined, klubbens: readonly string[], angiven: string, iFotot?: string): { hex: string; svag: boolean } {
  const syns = (hex: string) => Math.min(kontrast(hex, angiven), iFotot ? kontrast(hex, iFotot) : Infinity);
  const fast = farg === "vit" || farg === "svart" ? FAST_FARG[farg] : farg?.startsWith("#") ? farg : null;
  if (fast) return { hex: fast, svag: syns(fast) < MINST_KONTRAST };
  const egna = klubbens.filter((c) => HEX.test(c)).map((c) => c.toUpperCase());
  const i = farg === "klubb2" ? 1 : farg === "klubb3" ? 2 : 0;
  const ordning = [...egna.slice(i, i + 1), ...egna.filter((_, k) => k !== i)];
  const hex = ordning.find((c) => syns(c) >= LASBAR_KONTRAST);
  if (hex) return { hex, svag: false };
  return { hex: syns("#FFFFFF") >= syns("#111111") ? "#FFFFFF" : "#111111", svag: false };
}

/** Ett uppmätt plagg som nästan är vitt eller svart räknas som vitt eller svart, som i New Waves egna färgkoder. */
export function stadadPlaggfarg(r: number, g: number, b: number): string {
  const [min, max] = [Math.min(r, g, b), Math.max(r, g, b)];
  if (max - min < 26 && min > 196) return "#FFFFFF";
  if (max - min < 26 && max < 62) return "#111111";
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

// ── Klubben ─────────────────────────────────────────────────────────────────

export type Underlag = { id: string; namn: string; klubb: RitKlubb; poc: PocClub; falt: Faltvarden; typsnitt: TypsnittVal | null; typsnittSaknas: string[] };

/** Klubbens uppgifter till fälten, färgerna och typsnittet, som de är godkända nu. */
export async function underlagFor(clubId: string, bolag: string): Promise<Underlag | null> {
  const [klubb, poc] = await Promise.all([ritklubb(clubId, "nu").catch(() => null), pocClub(clubId)]);
  if (!klubb || !poc) return null;
  const t = await klubbensTypsnitt(klubb.typsnitt, bolag);
  const ar = klubb.founded ?? poc.founded;
  const falt: Faltvarden = {
    klubb: poc.name,
    ort: klubb.ort ?? poc.municipality,
    "år": ar ? String(ar) : "",
    smeknamn: klubb.smeknamn ?? poc.nickname,
    sport: klubb.sports?.[0] ?? poc.sport,
    kortnamn: klubb.kortnamn ?? poc.shortName,
  };
  return { id: clubId, namn: poc.name, klubb, poc, falt, typsnitt: t.val, typsnittSaknas: t.saknas };
}

/** Klubbens märke som fil. */
export async function marke(clubId: string, logo: string): Promise<Buffer | null> {
  if (arEgetMarke(logo)) return readAsset(logo);
  for (const dir of ["logos-hd", "logos"]) {
    const f = await readFile(path.join(CLUBS_DIR, dir, `${clubId}.png`)).catch(() => null);
    if (f) return f;
  }
  return logo ? readAsset(logo) : null;
}

/**
 * Märket utan sin botten, som det trycks: klubbens godkända vektor, annars bilden med en ljus, jämn botten borttagen.
 * Samma ordning som för en egen produkt (lib/poc/build.ts), så att bilden visar det märke som produktionsfilen får.
 */
export async function frittMarke(clubId: string, klubb: { logo: string; marke?: string }): Promise<Buffer | null> {
  const eget = arEgetMarke(klubb.logo);
  const vektor = eget ? (klubb.marke ? (await markesFiler(clubId, klubb.marke).catch(() => null))?.svg : null) : await vektormarke(clubId);
  const stadat = (b: Buffer) => sharp(b).trim({ threshold: 1 }).png().toBuffer().catch(() => b);
  if (vektor) return stadat(await sharp(Buffer.from(vektor), { limitInputPixels: 80_000_000, density: 300 }).resize(2000, 2000, { fit: "inside" }).png().toBuffer());
  const fil = await marke(clubId, klubb.logo);
  return fil ? stadat(await knockout(await sharp(fil).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).png().toBuffer())) : null;
}

// ── Texten ──────────────────────────────────────────────────────────────────

const textlager = (font: string, d: Pick<MotivDel, "sparr" | "bage" | "versal">): TextLayerT => ({
  kind: "text",
  slot: "name",
  font,
  case: d.versal ? "upper" : "asis",
  color: "primary",
  box: { x: 0, y: 0, w: 1000, h: 1000 },
  align: "center",
  valign: "middle",
  maxLines: 1,
  ...(d.sparr ? { tracking: [d.sparr, d.sparr] as [number, number] } : {}),
  ...(d.bage ? { arc: d.bage } : {}),
});

type Rad = { d: string; x: number; y: number; w: number; h: number };
/** Raderna satta under varandra kring x = 0, i em-enheter (1000), med den gemensamma rutan. */
function satt(rader: Rad[], steg: number, just: MotivDel["just"]) {
  const bredd = Math.max(...rader.map((r) => r.w));
  const plats = rader.map((r, i) => ({ d: r.d, x: just === "vanster" ? -r.x : just === "hoger" ? bredd - r.w - r.x : (bredd - r.w) / 2 - r.x, y: i * steg, topp: i * steg + r.y, botten: i * steg + r.y + r.h }));
  const topp = Math.min(...plats.map((p) => p.topp));
  const hojd = Math.max(...plats.map((p) => p.botten)) - topp;
  return { plats: plats.map((p) => ({ d: p.d, x: p.x, y: p.y - topp })), bredd, hojd };
}

/**
 * Texten i sin ruta (`W` × `H` pixlar) som SVG. Den blir så stor som ryms, högst `max` pixlar per em; med radbrytning
 * prövas en till sex rader och den brytning som ger störst text vinner. Null när ingen text är kvar.
 */
export async function textSvg(d: MotivDel, rader: string[], font: string, hex: string, W: number, H: number, max = Infinity): Promise<string | null> {
  const lager = textlager(font, d);
  const steg = (d.rad ?? 1.05) * 1000;
  const form = async (r: string[]) => {
    const f = (await Promise.all(r.map((t) => textShape(lager, t)))).filter((x): x is Rad => Boolean(x));
    if (!f.length) return null;
    const s = satt(f, steg, d.just ?? "mitt");
    return { ...s, skala: Math.min(W / Math.max(1, s.bredd), H / Math.max(1, s.hojd), max / 1000) };
  };
  let bast = await form(rader);
  if (d.bryt)
    for (let n = 2; n <= 6; n++) {
      const brutna = rader.flatMap((r) => bryt(r, n));
      if (brutna.length === rader.length) break;
      const f = await form(brutna);
      if (f && (!bast || f.skala > bast.skala * 1.02)) bast = f;
    }
  if (!bast) return null;
  const { skala, bredd, hojd, plats } = bast;
  const x0 = d.just === "vanster" ? 0 : d.just === "hoger" ? W - bredd * skala : (W - bredd * skala) / 2;
  const y0 = (H - hojd * skala) / 2;
  const tal = (n: number) => Math.round(n * 1000) / 1000;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><g fill="${hex}" transform="translate(${tal(x0)} ${tal(y0)}) scale(${tal(skala * 1000) / 1000})">${plats.map((p) => `<path transform="translate(${tal(p.x)} ${tal(p.y)})" d="${p.d}"/>`).join("")}</g></svg>`;
}

/** Typsnittet för texten: klubbens eget, bolagets uppladdade fil eller ett av våra. Ett annat bolags fil ritas aldrig. */
async function fontFor(d: MotivDel, u: Underlag, bolag: string): Promise<{ font: string; fel?: string }> {
  const val = d.typsnitt ?? "anton";
  if (val === "klubb") {
    const f = u.typsnitt?.rubrik ?? u.typsnitt?.text;
    return f ? { font: f } : { font: "anton", fel: u.typsnittSaknas.length ? `Klubbens typsnitt ${u.typsnittSaknas[0]} är inte uppladdat.` : "Klubben har inget eget typsnitt." };
  }
  if (val.startsWith("fil:")) {
    const [r] = await query("SELECT 1 FROM club_fonts WHERE hash = $1 AND company_id = $2 LIMIT 1", [val.slice(4), bolag]);
    return r ? { font: val } : { font: "anton", fel: "Typsnittet finns inte längre." };
  }
  return { font: arTypsnittRef(val) ? val : "anton" };
}

// ── Grafiken ────────────────────────────────────────────────────────────────

export type Grafik = { id: string; namn: string };

/** Sparar en uppladdad grafik (redan omgjord till PNG med genomskinlig botten) med bekräftelsen av rätten. */
export async function sparaGrafik(g: { companyId: string; namn: string; png: Buffer; ratt: string }, av: string): Promise<Grafik> {
  const hash = createHash("sha256").update(g.png).digest("hex").slice(0, 32);
  const [finns] = await query<{ id: string; namn: string }>("SELECT id, namn FROM image_graphics WHERE company_id = $1 AND hash = $2", [g.companyId, hash]);
  if (finns) return finns;
  const m = await sharp(g.png).metadata();
  const namn = g.namn.replace(/\.[a-z0-9]{2,5}$/i, "").trim().slice(0, 60) || "Grafik";
  const [r] = await query<{ id: string; namn: string }>("INSERT INTO image_graphics (id, company_id, namn, data, hash, bredd, hojd, ratt, skapad_av) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, namn", [newId("bg"), g.companyId, namn, g.png, hash, m.width ?? 0, m.height ?? 0, g.ratt, av]);
  return r;
}
export const listaGrafik = (companyId: string) => query<Grafik>("SELECT id, namn FROM image_graphics WHERE company_id = $1 ORDER BY created_at DESC LIMIT 200", [companyId]);
export async function grafikFil(id: string, companyId: string): Promise<Buffer | null> {
  const [r] = await query<{ data: Buffer }>("SELECT data FROM image_graphics WHERE id = $1 AND company_id = $2", [id, companyId]);
  return r?.data ?? null;
}

// ── Wordmarket och designen ─────────────────────────────────────────────────

/**
 * Wordmarket ritat för plagget, med delarna som de ändrats. I en färg blir allt som inte är plaggets botten den
 * färgen, och klubbmärket i wordmarket utgår: ett klubbmärke färgas aldrig om.
 */
export async function wordmarkPa(templateId: string, u: Underlag, bolag: string, plagg: string, o: { delar?: MotivDel["andring"] | null; typsnitt?: TypsnittVal; hex?: string }): Promise<Buffer | null> {
  const mall = await bolagetsMall(templateId, bolag);
  if (!mall) return null;
  if (!o.hex) return (await garmentWordmark(templateId, u.id, plagg, false, DUK, undefined, { profil: "nu", ...(o.typsnitt ? { typsnitt: o.typsnitt } : {}), ...(o.delar ? { delar: o.delar } : {}) }))?.png ?? null;
  const texter = { ...slotTexts(mall), ...delTexter(mall, o.delar?.stor) };
  const r = await renderWordmark(medDelar(medTypsnitt(mall, o.typsnitt), o.delar?.stor), { ...u.klubb, colors: ["#FFFFFF"] }, { icon: false, ornament: true, variant: "dark", ...(Object.keys(texter).length ? { texts: texter } : {}) });
  const { data, info } = await sharp(await wordmarkPng(r, DUK)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = parseInt(o.hex.slice(1), 16);
  // Ritat i vitt på svart: det svarta är plagget och blir genomskinligt.
  for (let i = 0; i < data.length; i += 4) {
    const ljus = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    data[i + 3] = Math.round(data[i + 3] * Math.max(0, Math.min(1, (ljus - 0.12) / 0.3)));
    [data[i], data[i + 1], data[i + 2]] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

/** En sparad design på plagget: wordmarket den bygger på med designens ändringar, eller den uppladdade filen. */
export async function designPa(design: SparadDesign, u: Underlag, bolag: string, plagg: string, o: { hex?: string; utanMarke?: boolean } = {}): Promise<Buffer | null> {
  const egna = (await designensDelar(design.id))(u.id);
  const delar = o.utanMarke ? { ...egna, stor: { ...egna?.stor, marke: { ...egna?.stor?.marke, dold: true } } } : egna;
  if (design.source.type === "ordmall") return wordmarkPa(design.source.template, u, bolag, plagg, { delar, hex: o.hex });
  const art = await designArt(design);
  if (!art) return null;
  if (o.hex) return (await tintArt(art, o.hex, null, DUK)).png;
  return clubArtwork(art, u.poc, plagg, DUK, undefined, delar?.stor);
}

// ── Duken ───────────────────────────────────────────────────────────────────

/** En dels bild på duken: vriden kring sin mitt, förminskad om vridningen annars gick utanför. */
async function lagret(png: Buffer, r: { x: number; y: number; w: number; h: number }, rot: number, W: number, H: number): Promise<OverlayOptions | null> {
  let bild = await sharp(png).resize(Math.max(1, Math.round(r.w)), Math.max(1, Math.round(r.h)), { fit: "inside", kernel: "lanczos3" }).png().toBuffer();
  const m0 = await sharp(bild).metadata();
  let [w, h] = [m0.width ?? 1, m0.height ?? 1];
  const [cx, cy] = [r.x + r.w / 2, r.y + r.h / 2];
  if (rot) {
    const a = (rot * Math.PI) / 180;
    const [bw, bh] = [Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)), Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))];
    const k = Math.min(1, (2 * Math.min(cx, W - cx)) / bw, (2 * Math.min(cy, H - cy)) / bh);
    if (k <= 0.02) return null;
    bild = await sharp(bild).resize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))).png().toBuffer();
    const v = await sharp(bild).rotate(rot, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
    [bild, w, h] = [v.data, v.info.width, v.info.height];
  }
  const left = Math.max(0, Math.min(W - 1, Math.round(cx - w / 2)));
  const top = Math.max(0, Math.min(H - 1, Math.round(cy - h / 2)));
  // Avrundningen kan ge en bildpunkt för mycket: kanten får aldrig stoppa bilden.
  if (left + w > W || top + h > H) bild = await sharp(bild).extract({ left: 0, top: 0, width: Math.min(w, W - left), height: Math.min(h, H - top) }).png().toBuffer();
  return { input: bild, left, top };
}

/** Syns märket mot plagget? Minst en tiondel av det ska skilja sig tydligt: ett blått märke på marint försvinner. */
export async function synsMot(png: Buffer, plagg: string): Promise<boolean> {
  const { data } = await sharp(png).resize(48, 48, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let [syns, alla] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    alla++;
    if (kontrast(`#${[data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`, plagg) >= MINST_KONTRAST) syns++;
  }
  return !alla || syns / alla > 0.1;
}

/**
 * Märket eller grafiken i en enda färg, för en yta som graveras eller trycks i en färg: de mörka partierna tas med och de
 * ljusa inte, som när filen till produktionen görs (lib/egna/bild.ts).
 */
export async function iEnTon(png: Buffer, hex: string): Promise<Buffer> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const ljus = (i: number) => (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  const alla: number[] = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 128) alla.push(ljus(i));
  if (!alla.length) return png;
  alla.sort((a, b) => a - b);
  const [lag, hog] = [alla[Math.floor(alla.length * 0.05)], alla[Math.floor(alla.length * 0.95)]];
  const grans = hog - lag < 0.2 ? 2 : (lag + hog) / 2;
  const n = parseInt(hex.slice(1), 16);
  for (let i = 0; i < data.length; i += 4) {
    data[i + 3] = Math.round(data[i + 3] * Math.max(0, Math.min(1, (grans + 0.05 - ljus(i)) / 0.1)));
    [data[i], data[i + 1], data[i + 2]] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer();
}

export type Komposition = { png: Buffer | null; undantag: string[] };

/**
 * Delarna på en genomskinlig duk med proportionen `kvot` (bredd genom höjd). `wordmark` och `design` är körningens val,
 * för de delar som inte har ett eget. `skala` gör duken mindre, för den snabba förhandsbilden. `iFotot`: plaggets färg på
 * fotot. `enTon`: ytan görs i en enda färg (gravyr, tampongtryck), och alla delar får den.
 */
export async function komponera(delar: readonly MotivDel[], kvot: number, u: Underlag, o: { bolag: string; plagg: string; iFotot?: string; enTon?: boolean; wordmark?: string; design?: string; skala?: number }): Promise<Komposition> {
  const lang = Math.round(DUK * (o.skala ?? 1));
  const [W, H] = kvot >= 1 ? [lang, Math.max(8, Math.round(lang / kvot))] : [Math.max(8, Math.round(lang * kvot)), lang];
  const undantag: string[] = [];
  const lager: OverlayOptions[] = [];
  const tonen = o.enTon ? valjFarg(delar.find((d) => d.farg)?.farg, u.klubb.colors, o.plagg, o.iFotot) : null;
  for (const d of delar) {
    const r = { x: d.x * W, y: d.y * H, w: d.w * W, h: d.h * H };
    const farg = tonen ?? (d.farg ? valjFarg(d.farg, u.klubb.colors, o.plagg, o.iFotot) : null);
    let png: Buffer | null = null;
    if (d.slag === "text") {
      const { rader, saknas } = fyllFalt(d.text ?? "", u.falt);
      for (const f of saknas) undantag.push(`${FALT[f]} saknas för klubben.`);
      if (!rader.length) continue;
      const { font, fel } = await fontFor(d, u, o.bolag);
      if (fel) undantag.push(fel);
      const visad = d.versal ? rader.join("").toLocaleUpperCase("sv-SE") : rader.join("");
      const borta = await saknadeTecken(font, visad);
      if (borta.length) undantag.push(`Typsnittet saknar ${borta.slice(0, 4).join(" ")}.`);
      const hex = (farg ?? valjFarg("klubb1", u.klubb.colors, o.plagg, o.iFotot)).hex;
      const svg = await textSvg(d, rader, borta.length ? "archivo-black" : font, hex, Math.max(4, Math.round(r.w)), Math.max(4, Math.round(r.h)), d.storlek ? d.storlek * H : undefined);
      png = svg ? await sharp(Buffer.from(svg)).png().toBuffer() : null;
      if (png && farg?.svag) undantag.push("Texten syns dåligt mot plagget.");
    } else if (d.slag === "wordmark") {
      const eget = d.mall;
      if (!eget && o.design) {
        const design = await getDesign(o.design, o.bolag);
        png = design ? await designPa(design, u, o.bolag, o.plagg, { hex: farg?.hex }) : null;
      } else {
        const id = eget ?? o.wordmark;
        if (!id) {
          undantag.push("Ingen design är vald för wordmarket.");
          continue;
        }
        png = await wordmarkPa(id, u, o.bolag, o.plagg, { delar: d.andring, hex: farg?.hex, ...(d.typsnitt === "klubb" && u.typsnitt ? { typsnitt: u.typsnitt } : {}) });
      }
      if (!png) undantag.push("Wordmarket gick inte att rita för klubben.");
      else if (farg?.svag) undantag.push("Wordmarket syns dåligt mot plagget.");
    } else if (d.slag === "marke") {
      png = await frittMarke(u.id, { logo: u.poc.logo, marke: u.klubb.marke });
      if (!png) undantag.push("Klubbens märke saknas.");
      else if (tonen) png = await iEnTon(png, tonen.hex);
      else if (!(await synsMot(png, o.iFotot ?? o.plagg))) undantag.push("Märket syns dåligt mot plagget.");
    } else if (d.slag === "design") {
      const design = d.design ? await getDesign(d.design, o.bolag) : null;
      png = design ? await designPa(design, u, o.bolag, o.plagg, { hex: farg?.hex, utanMarke: d.utanMarke }) : null;
      if (!png) undantag.push("Designen finns inte längre.");
      else if (farg?.svag) undantag.push("Designen syns dåligt mot plagget.");
    } else {
      const fil = d.grafik ? await grafikFil(d.grafik, o.bolag) : null;
      png = fil && tonen ? await iEnTon(fil, tonen.hex) : fil && farg ? (await tintArt(fil, farg.hex, null, DUK)).png : fil;
      if (!png) undantag.push("Grafiken finns inte längre.");
      else if (farg?.svag) undantag.push("Grafiken syns dåligt mot plagget.");
    }
    const l = png && (await lagret(png, r, d.rot ?? 0, W, H));
    if (l) lager.push(l);
  }
  if (!lager.length) return { png: null, undantag: [...new Set(undantag)] };
  const png = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(lager).png({ compressionLevel: 3 }).toBuffer();
  return { png, undantag: [...new Set(undantag)] };
}

/** Så många maskor per centimeter i en mössa eller en stickad tröja; utan mått räknas ytan som tjugo centimeter bred. */
const MASKOR_PER_CM = 5;
const MASKA = { b: 10, h: 8 } as const;

/**
 * Motivet stickat: en färg per maska och maskornas V i ljus och skugga. En maska är bredare än den är hög, så varven
 * är fler än maskorna i bredd. För klubbens halsduk används i stället stickfilens egen bild.
 */
export async function stickad(png: Buffer, cm = 20): Promise<Buffer> {
  const m = await sharp(png).metadata();
  const [w, h] = [m.width || 1, m.height || 1];
  const maskor = Math.max(8, Math.min(400, Math.round(cm * MASKOR_PER_CM)));
  const varv = Math.max(4, Math.min(600, Math.round((maskor * MASKA.b * h) / (w * MASKA.h))));
  const { data } = await sharp(png).ensureAlpha().resize(maskor, varv, { fit: "fill", kernel: "cubic" }).raw().toBuffer({ resolveWithObject: true });
  // En maska är garn eller inte: halvgenomskinliga kanter finns inte i en stickning.
  for (let i = 3; i < data.length; i += 4) data[i] = data[i] > 115 ? 255 : 0;
  const ruta = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MASKA.b}" height="${MASKA.h}"><rect width="${MASKA.b}" height="${MASKA.h}" fill="#C8C8C8"/><ellipse cx="2.7" cy="4" rx="2.1" ry="4.3" fill="#FBFBFB" transform="rotate(-31 2.7 4)"/><ellipse cx="7.3" cy="4" rx="2.1" ry="4.3" fill="#F1F1F1" transform="rotate(31 7.3 4)"/></svg>`,
  );
  const [W, H] = [maskor * MASKA.b, varv * MASKA.h];
  const alfa = await sharp(data, { raw: { width: maskor, height: varv, channels: 4 } }).resize(W, H, { fit: "fill", kernel: "nearest" }).png().toBuffer();
  const skuggad = await sharp(alfa).removeAlpha().composite([{ input: await sharp(ruta).png().toBuffer(), tile: true, blend: "multiply" }]).png().toBuffer();
  return sharp(skuggad).joinChannel(await sharp(alfa).extractChannel(3).raw().toBuffer(), { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();
}

/** Plagget är nästan vitt: då trycks motivet som multiply och tyget syns igenom; annars täcker det. */
export const taligtForMultiply = (plagg: string) => kontrast(plagg, "#FFFFFF") < 1.35 && deltaE(plagg, "#FFFFFF") < 14;
