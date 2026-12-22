import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Font, PathCommand } from "opentype.js";
import QRCode from "qrcode";
import sharp from "sharp";
import { arEgetMarke } from "@/lib/register/profil";
import { readAsset } from "@/lib/newwave/asset";
import { CLUBS_DIR } from "@/lib/newwave/clubRegistry";
import { hexToRgb } from "@/lib/scarf";
import { loadFontFile } from "@/lib/scarfEngine";
import { cutFilm, hasFfmpeg, type Scene, turn } from "@/lib/scarfFilm";
import { sprakFor, texter } from "@/lib/sprak";
import { etikett, pa } from "@/lib/ai/etikettBild";
import type { Markning } from "@/lib/ai/lage";
import { markeraAi, markeraFilm } from "@/lib/ai/markning";
import type { PocClub } from "./build";
import { type ContentDraft, type FetchCtx, fetchImage, garmentPhotos, klubbensMarkning, materialKlubb, photoFile, scenePhotos } from "./content";
import { identitetAv } from "./identitet";

/**
 * Filmen till klubbens Instagram Stories och TikTok: tio sekunder, 1080 × 1920, klippt av ffmpeg ur det som redan
 * skapats för klubben – fotot i miljö, fotot på plagget, produkternas bilder, märket och klubbens färger. Ingen
 * bildmodell: samma underlag ger samma film, och den kostar inget att göra.
 *
 * Klippningen, scenerna och kön "en film i taget" är halsduksagentens (lib/scarfFilm.ts). Korten ritas här, med samma
 * typsnitt och färgval som storyn och affischen (lib/poc/content.ts). Filmen sparas på disk under en nyckel ur sitt
 * underlag, så att den görs om när fotografierna kommer.
 *
 * Plaggen har inget varumärke och kollektionen heter "Klubbkollektionen": Craft står aldrig i filmen.
 *
 * AI-märkningen (leverantörssvaret 5.2.2): i scenerna med en AI-bild står bolagets märkning från första rutan till den
 * sista, och filen bär samma uppgift (lib/ai/markning.ts). En film har ingen "under bilden", så märkningen står alltid
 * i den. Utan AI-bilder ritas ingen märkning.
 */

/** Höjs när filmen klipps eller ritas annorlunda, så att sparade filmer görs om. */
const FILM_VERSION = 3;
const DIR = path.join(process.cwd(), ".data", "poc", "innehall");
const [W, H, P] = [1080, 1920, 76];
/** Apparnas egna knappar och texter ligger över filmens kanter: det viktiga hålls mellan dem. */
const SAFE = { top: 250, bottom: 340 };
const HEAD_FONT = "anton.ttf";
const LABEL_FONT = "jockey-one.ttf";
const SOFT = "#F3F2EF";
/** Högst så många produkter i filmen: fler hinner ingen se på några sekunder. */
const MAX_PRODUKTER = 4;

export const filmUrl = (draftId: string) => `/api/v1/craft/innehall/${encodeURIComponent(draftId)}/film`;
export { hasFfmpeg };

// ── Text och bild som SVG (samma sätt som i lib/poc/content.ts: texten ritas ur typsnittsfilen) ─────────────────

type Line = { d: string; w: number };
type Block = { rows: Line[]; cap: number; step: number; w: number; h: number };

const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
const up = (s: string) => s.toLocaleUpperCase("sv-SE");
const capital = (s: string) => s.charAt(0).toLocaleUpperCase("sv-SE") + s.slice(1);
const uri = (buf: Buffer, type: "png" | "jpeg") => `data:image/${type};base64,${buf.toString("base64")}`;

function pathData(commands: PathCommand[]) {
  const r = (v: number) => (Math.round(v * 100) / 100).toString();
  return commands
    .map((c) => {
      if (c.type === "M" || c.type === "L") return `${c.type}${r(c.x)} ${r(c.y)}`;
      if (c.type === "C") return `C${r(c.x1)} ${r(c.y1)} ${r(c.x2)} ${r(c.y2)} ${r(c.x)} ${r(c.y)}`;
      if (c.type === "Q") return `Q${r(c.x1)} ${r(c.y1)} ${r(c.x)} ${r(c.y)}`;
      return "Z";
    })
    .join("");
}

function line(font: Font, text: string, size: number, spacing = 0): Line {
  const opts = { letterSpacing: spacing };
  return { d: pathData(font.getPath(text, 0, 0, size, opts).commands), w: Math.max(0, font.getAdvanceWidth(text, size, opts) - spacing * size) };
}

const capOf = (font: Font, size: number) => -font.getPath("H", 0, 0, size).getBoundingBox().y1 || size * 0.7;

/** Texten så stor som får plats på högst `lines` rader inom bredden. */
function fit(font: Font, text: string, o: { width: number; max: number; min: number; lines: number; spacing?: number; leading?: number }): Block {
  const words = text.split(/\s+/).filter(Boolean);
  const build = (size: number) => {
    const rows: string[] = [];
    for (const word of words) {
      const last = rows.at(-1);
      if (last !== undefined && line(font, `${last} ${word}`, size, o.spacing).w <= o.width) rows[rows.length - 1] = `${last} ${word}`;
      else rows.push(word);
    }
    return rows.map((r) => line(font, r, size, o.spacing));
  };
  let size = o.max;
  let rows = build(size);
  while (size > o.min && (rows.length > o.lines || rows.some((r) => r.w > o.width))) {
    size = Math.max(o.min, size - Math.max(2, Math.round(size * 0.04)));
    rows = build(size);
  }
  const cap = capOf(font, size);
  const step = cap * (o.leading ?? 1.32);
  return { rows, cap, step, w: Math.max(...rows.map((r) => r.w), 0), h: cap + step * (rows.length - 1) };
}

function draw(b: Block, x: number, y: number, fill: string, align: "left" | "center" = "left", opacity = 1) {
  return b.rows
    .map((r, i) => `<path d="${r.d}" transform="translate(${n1(align === "center" ? x - r.w / 2 : x)} ${n1(y + b.cap + i * b.step)})" fill="${fill}"${opacity < 1 ? ` opacity="${opacity}"` : ""}/>`)
    .join("");
}

const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
const onColor = (hex: string) => (lum(hex) < 150 ? "#FFFFFF" : "#111111");

/** Filmen sätts i klubbens mörkaste färg; accenten är en klubbfärg som syns mot den (som storyn). */
function lookOf(colors: string[]) {
  const sorted = [...colors].sort((a, b) => lum(a) - lum(b));
  const stage = sorted[0] && lum(sorted[0]) < 170 ? sorted[0] : "#111111";
  const accent = colors.find((c) => Math.abs(lum(c) - lum(stage)) > 70) ?? onColor(stage);
  return { stage, onStage: onColor(stage), accent, onAccent: onColor(accent) };
}
type Look = ReturnType<typeof lookOf>;

async function crestOf(club: PocClub): Promise<Buffer | null> {
  if (arEgetMarke(club.logo)) return readAsset(club.logo);
  for (const dir of ["logos-hd", "logos"]) {
    const f = await readFile(path.join(CLUBS_DIR, dir, `${club.id}.png`)).catch(() => null);
    if (f) return f;
  }
  return readAsset(club.logo);
}

/** Märket i en ruta som är högst `h` hög och `maxW` bred. */
async function crestSvg(crest: Buffer | null, h: number, maxW: number) {
  if (!crest) return { svg: "", w: 0, h: 0 };
  const meta = await sharp(crest).metadata();
  const ar = (meta.width || 1) / (meta.height || 1);
  const [cw, ch] = h * ar > maxW ? [maxW, maxW / ar] : [h * ar, h];
  const img = uri(await sharp(crest).resize({ width: Math.round(cw * 2), height: Math.round(ch * 2), fit: "inside" }).png().toBuffer(), "png");
  return { svg: `<image xlink:href="${img}" width="${n1(cw)}" height="${n1(ch)}"/>`, w: cw, h: ch };
}

/** En bild beskuren till rutan, som JPEG. `top` är hur stor del av överskottet på höjden som skärs bort upptill. */
async function cover(img: Buffer, w: number, h: number, top = 0.5) {
  const [cw, ch] = [Math.round(w), Math.round(h)];
  const meta = await sharp(img).metadata();
  const scale = Math.max(cw / (meta.width || cw), ch / (meta.height || ch));
  const [sw, sh] = [Math.max(cw, Math.round((meta.width || cw) * scale)), Math.max(ch, Math.round((meta.height || ch) * scale))];
  const fitted = await sharp(img).resize(sw, sh, { fit: "fill" }).toBuffer();
  return sharp(fitted).extract({ left: Math.floor((sw - cw) / 2), top: Math.round((sh - ch) * top), width: cw, height: ch }).jpeg({ quality: 90 }).toBuffer();
}

function pill(font: Font, text: string, cx: number, y: number, size: number, look: Look) {
  const r = line(font, up(text), size, 0.07);
  const [w, h] = [r.w + size * 1.7, size * 2.1];
  const svg = `<rect x="${n1(cx - w / 2)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${n1(h / 2)}" fill="${look.accent}"/><path d="${r.d}" transform="translate(${n1(cx - r.w / 2)} ${n1(y + (h + capOf(font, size)) / 2)})" fill="${look.onAccent}"/>`;
  return { svg, w, h };
}

function qr(link: string, x: number, y: number, size: number) {
  const code = QRCode.create(link, { errorCorrectionLevel: "M" });
  const count = code.modules.size;
  const cell = Math.floor((size * 2) / count) / 2;
  const pad = (size - cell * count) / 2;
  let d = "";
  for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (code.modules.get(r, c)) d += `M${x + pad + c * cell} ${y + pad + r * cell}h${cell}v${cell}h${-cell}z`;
  return `<path d="${d}" fill="#111111" shape-rendering="crispEdges"/>`;
}

const open = (w: number, h: number, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">`;
const render = (svg: string) => sharp(Buffer.from(svg), { unlimited: true });
/** Stillbilderna till zoomscenerna ritas dubbelt så stora som filmen, så att zoomen blir mjuk. */
const still = (svg: string) => render(svg).flatten({ background: "#000000" }).jpeg({ quality: 92 }).toBuffer();
const layer = (svg: string) => render(svg).png().toBuffer();
const linkLabel = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

// ── Underlaget ───────────────────────────────────────────────────────────────────────────────────────────────

type Foton = { miljo?: string; plagg?: string };
type Underlag = {
  draft: ContentDraft;
  club: PocClub;
  look: Look;
  crest: Buffer | null;
  head: Font;
  label: Font;
  miljo: Buffer | null;
  plagg: Buffer | null;
  /** AI-märkningen i scenerna med en AI-bild. */
  markning: Markning;
  /** Produkternas bilder med vardagsnamnet ("t-shirt"), i den ordning klubben får se dem. */
  produkter: { bild: Buffer; namn: string }[];
};

/** Adresserna till klubbens två fotografier: det första som finns bland produkterna, i utkastets ordning. */
async function fotonAv(draft: ContentDraft, strikt = false): Promise<Foton> {
  const ids = draft.products.map((p) => p.id);
  const utan = (e: unknown) => {
    if (strikt) throw e;
    return new Map<string, string>();
  };
  const [miljo, plagg] = await Promise.all([scenePhotos(ids).catch(utan), garmentPhotos(ids).catch(utan)]);
  const forst = (m: Map<string, string>) => ids.map((id) => m.get(id)).find(Boolean);
  return { ...(forst(miljo) ? { miljo: forst(miljo) } : {}), ...(forst(plagg) ? { plagg: forst(plagg) } : {}) };
}

/**
 * Nyckeln ur allt filmen byggs av: ändras något – en AI-bild kommer, en produkt byts, klubben får ett nytt märke eller
 * nya färger – blir det en ny film. Märkningen räknas bara när det finns en AI-bild att märka.
 */
const nyckel = async (draft: ContentDraft, foton: Foton, strikt = false) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        FILM_VERSION,
        draft.clubId,
        draft.clubName,
        draft.season?.id ?? "",
        draft.shopUrl,
        draft.products.slice(0, MAX_PRODUKTER).map((p) => [p.mockupUrl, p.name]),
        foton.miljo ?? "",
        foton.plagg ?? "",
        await identitetAv(await materialKlubb(draft)),
        ...(foton.miljo || foton.plagg ? [await klubbensMarkning(draft, "bild", strikt)] : []),
      ]),
    )
    .digest("hex")
    .slice(0, 40);

const fil = (key: string, ext: "mp4" | "jpg") => path.join(DIR, `film-${key}.${ext}`);

async function underlag(draft: ContentDraft, foton: Foton, ctx: FetchCtx): Promise<Underlag> {
  const club = await materialKlubb(draft);
  const visade = draft.products.slice(0, MAX_PRODUKTER);
  const [crest, bilder, miljo, plagg, head, label] = await Promise.all([
    crestOf(club).catch(() => null),
    Promise.all(visade.map((p) => fetchImage(p.mockupUrl, ctx))),
    foton.miljo ? photoFile(foton.miljo).catch(() => null) : null,
    foton.plagg ? photoFile(foton.plagg).catch(() => null) : null,
    loadFontFile(HEAD_FONT),
    loadFontFile(LABEL_FONT),
  ]);
  const produkter = visade.flatMap((p, i) => (bilder[i] ? [{ bild: bilder[i]!, namn: capital(p.name || p.title) }] : []));
  return { draft, club, look: lookOf(club.colors), crest, head, label, miljo, plagg, markning: await klubbensMarkning(draft), produkter };
}

// ── Korten ───────────────────────────────────────────────────────────────────────────────────────────────────

type Kort = { bg: Buffer; over: Buffer };

/** En mjuk ljusning mitt i bilden, så att den enfärgade bakgrunden inte blir platt. */
const glod = (look: Look) =>
  `<defs><radialGradient id="glod" cx="0.5" cy="0.42" r="0.75"><stop offset="0" stop-color="${look.onStage}" stop-opacity="0.13"/><stop offset="1" stop-color="${look.onStage}" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="${look.stage}"/><rect width="${W}" height="${H}" fill="url(#glod)"/>`;

/** Öppningen: märket, klubbens namn och rubriken på klubbens färg. Texten ligger i ett eget lager, så att den tonas in. */
async function introKort(u: Underlag): Promise<Kort> {
  const { look } = u;
  const t = texter(sprakFor(u.club.land));
  const marke = await crestSvg(u.crest, 330, W - P * 4);
  const namn = fit(u.label, up(u.club.name), { width: W - P * 2, max: 50, min: 30, lines: 2, spacing: 0.08, leading: 1.5 });
  const head = fit(u.head, up(t.kollektion), { width: W - P * 2, max: 150, min: 70, lines: 2 });
  const tagg = pill(u.label, (t.lang === "sv" ? u.draft.season?.label : undefined) ?? t.film.nytt, W / 2, 0, 34, look);
  const blockH = (marke.h ? marke.h + 70 : 0) + namn.h + 56 + head.h + 60 + tagg.h;
  let y = SAFE.top + Math.max(0, (H - SAFE.top - SAFE.bottom - blockH) / 2);
  let over = open(W, H);
  if (marke.h) {
    over += `<g transform="translate(${n1((W - marke.w) / 2)} ${n1(y)})">${marke.svg}</g>`;
    y += marke.h + 70;
  }
  over += draw(namn, W / 2, y, look.onStage, "center", 0.85);
  y += namn.h + 56;
  over += draw(head, W / 2, y, look.onStage, "center");
  y += head.h + 60;
  over += `<g transform="translate(0 ${n1(y)})">${tagg.svg}</g>`;
  return { bg: await still(`${open(W, H, 2)}${glod(look)}</svg>`), over: await layer(`${over}</svg>`) };
}

/**
 * AI-bilden i helbild, med märkningen överst till vänster – i själva bilden, så att den syns lika länge som den. Med text ligger en toning i klubbens färg längst ner och en rad ovanför appens knappar – lågt, så
 * att varken toningen eller texten täcker trycket på plagget. `plaggnamn` är en liten skylt nedtill.
 */
async function aiKort(u: Underlag, foto: Buffer, text?: { head: string; sub?: string }, plaggnamn?: string): Promise<Kort> {
  const { look } = u;
  let bg = open(W, H, 2) + `<image xlink:href="${uri(await cover(foto, W * 1.5, H * 1.5, 0.4), "jpeg")}" width="${W}" height="${H}"/>`;
  let over = open(W, H);
  if (text) {
    bg += `<defs><linearGradient id="ner" x1="0" y1="0" x2="0" y2="1"><stop offset="0.66" stop-color="${look.stage}" stop-opacity="0"/><stop offset="0.84" stop-color="${look.stage}" stop-opacity="0.92"/><stop offset="1" stop-color="${look.stage}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#ner)"/>`;
    const head = fit(u.head, up(text.head), { width: W - P * 2, max: 104, min: 56, lines: 1 });
    const sub = text.sub ? fit(u.label, text.sub, { width: W - P * 2, max: 44, min: 30, lines: 2, leading: 1.5 }) : null;
    const bottom = H - SAFE.bottom;
    const y = bottom - (sub ? sub.h + 30 : 0) - head.h;
    over += draw(head, P, y, look.onStage);
    if (sub) over += draw(sub, P, bottom - sub.h, look.onStage, "left", 0.88);
  }
  if (plaggnamn) {
    const skylt = pill(u.label, plaggnamn, W / 2, 0, 38, look);
    over += `<g transform="translate(0 ${n1(H - SAFE.bottom - skylt.h)})">${skylt.svg}</g>`;
  }
  bg += pa(await etikett(u.markning, "ai", 64, W - P * 2), P, SAFE.top);
  return { bg: await still(`${bg}</svg>`), over: await layer(`${over}</svg>`) };
}

const KORT = 820;
const STEG = 900;

/** En produkt i ett rundat kort med namnet under, ritad med kortets mitt i `cx`. */
async function produktSvg(u: Underlag, p: Underlag["produkter"][number], cx: number, id: string) {
  const y = SAFE.top + Math.max(140, (H - SAFE.top - SAFE.bottom - KORT - 120) / 2 + 60);
  const x = cx - KORT / 2;
  const rx = 56;
  const namn = fit(u.label, up(p.namn), { width: KORT, max: 58, min: 34, lines: 1, spacing: 0.06 });
  return (
    `<clipPath id="${id}"><rect x="${n1(x)}" y="${n1(y)}" width="${KORT}" height="${KORT}" rx="${rx}"/></clipPath>` +
    `<rect x="${n1(x)}" y="${n1(y)}" width="${KORT}" height="${KORT}" rx="${rx}" fill="${SOFT}"/>` +
    `<image xlink:href="${uri(await cover(p.bild, KORT * 1.5, KORT * 1.5), "jpeg")}" x="${n1(x)}" y="${n1(y)}" width="${KORT}" height="${KORT}" clip-path="url(#${id})"/>` +
    draw(namn, cx, y + KORT + 54, u.look.onStage, "center")
  );
}

/** Märket och klubbens namn överst, som i storyn – ligger still medan produkterna rör sig under. */
async function toppLager(u: Underlag) {
  const marke = await crestSvg(u.crest, 96, 240);
  const namn = line(u.label, up(u.club.name), 34, 0.06);
  const total = marke.w + (marke.w ? 22 : 0) + namn.w;
  const tooWide = total > W - P * 2;
  const x = (W - (tooWide ? marke.w : total)) / 2;
  let svg = open(W, H);
  if (marke.w) svg += `<g transform="translate(${n1(x)} ${n1(SAFE.top + (96 - marke.h) / 2)})">${marke.svg}</g>`;
  if (!tooWide) svg += `<path d="${namn.d}" transform="translate(${n1(x + marke.w + (marke.w ? 22 : 0))} ${n1(SAFE.top + (96 + capOf(u.label, 34)) / 2)})" fill="${u.look.onStage}"/>`;
  return layer(`${svg}</svg>`);
}

/** Produkterna bredvid varandra på en bred bild som kameran åker över: först den första i mitten, sist den sista. */
async function produkterBred(u: Underlag) {
  const n = u.produkter.length;
  const bredd = W + (n - 1) * STEG;
  let svg = open(bredd, H) + `<rect width="${bredd}" height="${H}" fill="${u.look.stage}"/>`;
  for (const [i, p] of u.produkter.entries()) svg += await produktSvg(u, p, W / 2 + i * STEG, `p${i}`);
  return render(`${svg}</svg>`).jpeg({ quality: 92 }).toBuffer();
}

/** En ensam produkt, stor, på klubbens färg. */
async function produktKort(u: Underlag, p: Underlag["produkter"][number]) {
  return still(`${open(W, H, 2)}${glod(u.look)}${await produktSvg(u, p, W / 2, "p")}</svg>`);
}

/** Slutbilden: märket, uppmaningen, adressen och en QR-kod till klubbshoppen. */
async function slutKort(u: Underlag): Promise<Kort> {
  const { look } = u;
  const t = texter(sprakFor(u.club.land));
  const marke = await crestSvg(u.crest, 190, W - P * 4);
  const head = fit(u.head, up(t.handlaIShoppen), { width: W - P * 2, max: 132, min: 66, lines: 2 });
  const sub = fit(u.label, t.klubbshoppen, { width: W - P * 2, max: 44, min: 30, lines: 1 });
  const adress = fit(u.label, linkLabel(u.draft.shopUrl), { width: W - P * 2, max: 34, min: 22, lines: 2, leading: 1.5 });
  const kod = 340;
  const ram = kod + 56;
  const blockH = (marke.h ? marke.h + 64 : 0) + head.h + 34 + sub.h + 70 + ram + 40 + adress.h;
  let y = SAFE.top + Math.max(0, (H - SAFE.top - SAFE.bottom - blockH) / 2);
  let over = open(W, H);
  if (marke.h) {
    over += `<g transform="translate(${n1((W - marke.w) / 2)} ${n1(y)})">${marke.svg}</g>`;
    y += marke.h + 64;
  }
  over += draw(head, W / 2, y, look.onStage, "center");
  y += head.h + 34;
  over += draw(sub, W / 2, y, look.onStage, "center", 0.88);
  y += sub.h + 70;
  over += `<rect x="${n1((W - ram) / 2)}" y="${n1(y)}" width="${ram}" height="${ram}" rx="40" fill="#FFFFFF"/>` + qr(u.draft.shopUrl, (W - kod) / 2, y + 28, kod);
  y += ram + 40;
  over += draw(adress, W / 2, y, look.onStage, "center", 0.8);
  return { bg: await still(`${open(W, H, 2)}${glod(look)}</svg>`), over: await layer(`${over}</svg>`) };
}

// ── Klippningen ──────────────────────────────────────────────────────────────────────────────────────────────

/** Scenerna i ordning. Med fotografierna: öppning, fotot i miljö, fotot på plagget, produkterna, slut. Utan: produkterna bär filmen. */
async function scener(u: Underlag): Promise<{ scenes: Scene[]; omslagVid: number }> {
  // På klubbens språk; säsongernas ord är svenska och används inte på tyska.
  const t = texter(sprakFor(u.club.land));
  const sasong = t.lang === "sv" ? u.draft.season : null;
  const [intro, slut, topp] = await Promise.all([introKort(u), slutKort(u), toppLager(u)]);
  const scenes: Scene[] = [{ kind: "zoom", dur: u.miljo || u.plagg ? 2 : 2.2, bg: intro.bg, over: intro.over, overAt: 0.15, from: 1, to: 1.07 }];
  if (u.miljo) {
    const kort = await aiKort(u, u.miljo, { head: sasong?.hook ?? t.film.rubrik, sub: sasong?.line ?? t.film.rad });
    scenes.push({ kind: "zoom", dur: 2.6, bg: kort.bg, over: kort.over, overAt: 0.4, from: 1, to: 1.08, into: "slideup" });
  }
  if (u.plagg) {
    const kort = await aiKort(u, u.plagg, undefined, u.produkter[0]?.namn);
    scenes.push({ kind: "zoom", dur: 2.2, bg: kort.bg, over: kort.over, overAt: 0.3, from: 1.08, to: 1, into: "fade" });
  }
  const foton = Number(Boolean(u.miljo)) + Number(Boolean(u.plagg));
  if (u.produkter.length > 1) {
    // Kameran åker över produkterna; utan fotografier får den längre tid på sig.
    const dur = Math.min(4.4, (foton ? 2.2 : 3) + 0.4 * u.produkter.length);
    scenes.push({ kind: "slide", dur, wide: await produkterBred(u), from: 0, to: 1, over: topp, overAt: 0.1, into: "slideleft" });
  } else if (u.produkter.length === 1) {
    scenes.push({ kind: "zoom", dur: foton ? 2.4 : 3.6, bg: await produktKort(u, u.produkter[0]), over: topp, overAt: 0.1, from: 1, to: 1.08, into: "slideleft" });
  }
  // Utan fotografier: en närbild på den första produkten, så att filmen ändå blir runt tio sekunder.
  if (!foton && u.produkter.length > 1) scenes.push({ kind: "zoom", dur: 2.4, bg: await produktKort(u, u.produkter[0]), over: topp, overAt: 0.1, from: 1.04, to: 1.14, into: "fade" });
  scenes.push({ kind: "zoom", dur: foton === 2 ? 2.4 : 2.8, bg: slut.bg, over: slut.over, overAt: 0.3, from: 1.05, to: 1, into: "fade" });
  // Omslaget: fotot i miljö med rubriken om det finns, annars öppningen.
  return { scenes, omslagVid: u.miljo ? 2 - 0.35 + 1.5 : 1.4 };
}

const pagar = new Map<string, Promise<Buffer | null>>();

/** Filmen om den redan är gjord för utkastets nuvarande underlag, annars null. Gör ingenting. */
export async function sparadFilm(draft: ContentDraft): Promise<Buffer | null> {
  return readFile(fil(await nyckel(draft, await fotonAv(draft)), "mp4")).catch(() => null);
}

/**
 * Finns filmen för utkastets nuvarande underlag? `v` är en kort version av underlaget, att lägga i adressen så att
 * webbläsaren hämtar en ny film när underlaget ändrats. `foton` är adresserna till klubbens fotografier när anroparen
 * redan har dem (översikten).
 */
export async function filmLage(draft: ContentDraft, foton?: Foton): Promise<{ finns: boolean; v: string }> {
  const key = await nyckel(draft, foton ?? (await fotonAv(draft)));
  const finns = await stat(fil(key, "mp4")).then(
    (s) => s.size > 0,
    () => false,
  );
  return { finns, v: key.slice(0, 10) };
}

/** Filmens omslagsbild (en ruta ur filmen), om filmen är gjord. */
export async function filmOmslag(draft: ContentDraft): Promise<Buffer | null> {
  return readFile(fil(await nyckel(draft, await fotonAv(draft)), "jpg")).catch(() => null);
}

/**
 * Filmens filer för utkastets nuvarande underlag, med hela sökvägen. För raderingen: går fotografierna inte att läsa är
 * det ett fel och inte en film utan foton, för då skulle den riktiga filmen räknas som oanvänd.
 */
export async function filmfiler(draft: ContentDraft): Promise<string[]> {
  const key = await nyckel(draft, await fotonAv(draft, true), true);
  return [fil(key, "mp4"), fil(key, "jpg")];
}

/** En fil som håller på att skrivas (`<fil>.<process>.<tid>`): den får sitt namn när den är hel. En som är äldre än en timme blev kvar efter en omstart. */
const skrivs = (namn: string) => Date.now() - Number(/\.\d+\.(\d{13})$/.exec(namn)?.[1] ?? 0) < 3_600_000;

/**
 * Tömmer mappen med det ritade materialet, utom det som `behall` ger (hela sökvägar). Mappen läses först: det som ritas
 * medan `behall` räknas fram, åt ett utkast som just kommit till, rörs inte.
 */
export async function tomMaterial(behall: () => Promise<Iterable<string>>): Promise<void> {
  const filer = (await readdir(DIR).catch(() => [])).filter((namn) => !skrivs(namn));
  if (!filer.length) return;
  const kvar = new Set(await behall());
  for (const namn of filer) if (!kvar.has(path.join(DIR, namn))) await rm(path.join(DIR, namn), { recursive: true, force: true });
}

/** Filnamnet när filmen laddas ner eller läggs i paketet, utan å, ä och ö. */
export const filmNamn = (draft: Pick<ContentDraft, "clubName">) =>
  `${
    draft.clubName
      .toLowerCase()
      .replace(/[åä]/g, "a")
      .replace(/ö/g, "o")
      .normalize("NFD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "klubb"
  }-klubbkollektion-film.mp4`;

/**
 * Filmen för utkastet: den sparade om den finns, annars klipps den nu (10–40 sekunder) och sparas. Null när ffmpeg
 * saknas på datorn eller när det inte finns någon bild alls att bygga den av. `ctx` behövs för att hämta produkternas
 * bilder från servern själv.
 */
export async function klubbFilm(draft: ContentDraft, ctx: FetchCtx): Promise<Buffer | null> {
  const foton = await fotonAv(draft);
  const key = await nyckel(draft, foton);
  const sparad = await readFile(fil(key, "mp4")).catch(() => null);
  if (sparad) return sparad;
  if (!(await hasFfmpeg())) return null;
  let jobb = pagar.get(key);
  if (!jobb) {
    jobb = (async () => {
      const u = await underlag(draft, foton, ctx);
      if (!u.produkter.length && !u.miljo && !u.plagg) return null;
      const t0 = Date.now();
      const { scenes, omslagVid } = await scener(u);
      // En film i taget på servern, delat med halsduksagentens filmer.
      const klippt = await turn(() => cutFilm(scenes, omslagVid));
      const medAi = Boolean(u.miljo || u.plagg);
      const film: { mp4: Buffer; poster: Buffer; seconds: number } = medAi ? { mp4: markeraFilm(klippt.mp4), poster: await markeraAi(klippt.poster, "komposit"), seconds: klippt.seconds } : klippt;
      await mkdir(DIR, { recursive: true });
      for (const [ext, data] of [["mp4", film.mp4], ["jpg", film.poster]] as const) {
        const tmp = `${fil(key, ext)}.${process.pid}.${Date.now()}`;
        await writeFile(tmp, data);
        await rename(tmp, fil(key, ext));
      }
      console.log(`poc/film ${draft.clubId} ${draft.designId}: ${film.seconds.toFixed(1)} s film, ${Math.round(film.mp4.length / 1024)} kB, gjord på ${Math.round((Date.now() - t0) / 1000)} s`);
      return film.mp4;
    })();
    pagar.set(key, jobb);
    jobb.finally(() => pagar.delete(key)).catch(() => null);
  }
  return jobb;
}
