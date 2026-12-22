import type { Browser, Page } from "playwright-core";
import sharp from "sharp";
import { VisaFel } from "@/lib/fel";

/**
 * PDF:erna till New Waves tryckeri. Tryckfilen: sidan ÄR trycket, i skala 1:1, utan utfall och utan bakgrund – tryckeriet
 * beskär ingenting och måtten som skickas med filen ska stämma med sidan på millimetern. Placeringsbilden: plagget med
 * trycket på plats och måtten utskrivna; efter den placerar tryckeriet trycket.
 *
 * Sidorna ritas av Chromium ur HTML, så en vektor förblir en vektor. En och samma webbläsare delas mellan anropen:
 * tusentals filer i följd hinner inte starta var sin.
 */

const MM_PER_TUM = 25.4;
const PT_PER_MM = 72 / MM_PER_TUM;
const PX_PER_MM = 96 / MM_PER_TUM;
/** Så mycket får tryckfilens sida skilja sig från de angivna måtten (New Waves gräns). */
const MAX_AVVIKELSE_MM = 1;
/** Så mycket får motivets proportioner skilja sig från tryckets innan det är fel mått som har angetts. */
const MAX_SNEDHET = 0.01;
/** Under det här alfavärdet räknas en bildpunkt som genomskinlig. */
const GENOMSKINLIG = 8;
const MAGENTA = "#e6007e";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const tal = (v: number, decimaler: number) => new Intl.NumberFormat("sv-SE", { maximumFractionDigits: decimaler, useGrouping: false }).format(v);
/** "28,0 cm": alltid en decimal och decimalkomma. */
/** Centimeter på millimetern när måttet har det (20,77 cm), annars en decimal (17,8 cm) – samma tal som i anropet. */
const cm = (v: number) => `${(Math.round(v * 100) % 10 === 0 ? v.toFixed(1) : v.toFixed(2)).replace(".", ",")} cm`;
const fel = (e: unknown) => (e instanceof Error ? e.message : String(e));

// --- Webbläsaren --------------------------------------------------------------

/** Så länge får webbläsaren stå oanvänd innan den stängs. */
const VILA_MS = 20_000;
/** Högst så många sidor ritas samtidigt; resten väntar på sin tur, så att en stor omgång inte fyller serverns minne. */
const SAMTIDIGA = 4;
/** Så länge får en sida ta på sig innan webbläsaren räknas som hängd. */
const TIDSGRANS_MS = 120_000;

let motor: Promise<Browser> | null = null;
let vila: NodeJS.Timeout | null = null;
let igang = 0;
const ko: (() => void)[] = [];

async function starta(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  const args = ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"];
  const executablePath = process.env.CHROMIUM_PATH;
  return executablePath ? chromium.launch({ executablePath, args }) : chromium.launch({ channel: "chrome", args });
}

/** Den delade webbläsaren: startas vid första anropet och på nytt om den har stängts eller dött. */
function webblasare(): Promise<Browser> {
  if (!motor) {
    const ny = starta();
    motor = ny;
    const slapp = () => {
      if (motor === ny) motor = null;
    };
    ny.then((b) => b.on("disconnected", slapp), slapp);
  }
  return motor;
}

class Hangd extends Error {}

/** Löftet, eller ett fel om det inte är klart inom `ms` – en hängd webbläsare får inte hålla sin plats i kön för alltid. */
function inomTid<T>(lofte: Promise<T>, ms: number): Promise<T> {
  let klocka: NodeJS.Timeout | undefined;
  const grans = new Promise<never>((_, nej) => {
    klocka = setTimeout(() => nej(new Hangd(`Chromium svarade inte inom ${Math.round(ms / 1000)} sekunder`)), ms);
  });
  return Promise.race([lofte, grans]).finally(() => clearTimeout(klocka));
}

/**
 * Kör `arbete` på en egen sida i den delade webbläsaren och stänger sidan efteråt. Sidan kör inga skript och hämtar
 * ingenting från nätet – bara `data:`-adresser laddas, så bilderna måste vara inbäddade. Dör webbläsaren mitt i
 * arbetet startas en ny och arbetet görs om en gång. Svarar den inte alls kasseras den, och anropet får ett fel.
 */
async function medSida<T>(arbete: (sida: Page) => Promise<T>): Promise<T> {
  if (igang >= SAMTIDIGA) await new Promise<void>((tur) => ko.push(tur));
  else igang++;
  if (vila) clearTimeout(vila);
  vila = null;
  try {
    for (let forsok = 1; ; forsok++) {
      const start = webblasare();
      const b = await start;
      const oppen: { sida?: Page } = {};
      try {
        return await inomTid(
          (async () => {
            const sida = (oppen.sida = await b.newPage({ javaScriptEnabled: false }));
            await sida.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.continue() : r.abort()));
            return arbete(sida);
          })(),
          TIDSGRANS_MS,
        );
      } catch (e) {
        const hangd = e instanceof Hangd;
        if ((hangd || !b.isConnected()) && motor === start) motor = null;
        if (hangd) void b.close().catch(() => {});
        if (hangd || forsok > 1 || b.isConnected()) throw e;
      } finally {
        if (oppen.sida) await inomTid(oppen.sida.close(), 5_000).catch(() => {});
      }
    }
  } finally {
    // Platsen går vidare till den som väntar; annars blir den ledig, och när ingen arbetar börjar vilan räknas.
    const nasta = ko.shift();
    if (nasta) nasta();
    else if (--igang === 0) {
      vila = setTimeout(() => void stangPdfMotorn(), VILA_MS);
      vila.unref();
    }
  }
}

/** Stänger den delade webbläsaren (för skript och tester). */
export async function stangPdfMotorn(): Promise<void> {
  if (vila) clearTimeout(vila);
  vila = null;
  const gammal = motor;
  motor = null;
  const b = await gammal?.catch(() => null);
  await b?.close().catch(() => {});
}

// --- Tryckfilen ---------------------------------------------------------------

type Ruta = { x: number; y: number; w: number; h: number };

/** CSS-enheterna en SVG kan ange sina mått i, som bildpunkter. */
const ENHET: Record<string, number> = { "": 1, px: 1, pt: 96 / 72, pc: 16, mm: PX_PER_MM, cm: PX_PER_MM * 10, in: 96 };

function langd(v: string | undefined): number | null {
  const m = /^\s*((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(v ?? "");
  const n = m ? Number(m[1]) * (ENHET[m[2].toLowerCase()] ?? NaN) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** SVG:ns rotelement: var taggen börjar och slutar, och dess attribut i ordning. */
function svgRot(svg: string): { start: number; slut: number; attr: [string, string][] } {
  const start = svg.search(/<svg(?=[\s>/])/i);
  let slut = -1;
  for (let i = start + 4, citat = ""; start >= 0 && i < svg.length; i++) {
    const c = svg[i];
    if (citat) citat = c === citat ? "" : citat;
    else if (c === '"' || c === "'") citat = c;
    else if (c === ">") {
      slut = i;
      break;
    }
  }
  if (slut < 0) throw new VisaFel("Motivet är inte en SVG: rotelementet <svg> saknas");
  const attr = [...svg.slice(start + 4, slut).matchAll(/([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m): [string, string] => [m[1], m[2] ?? m[3]]);
  return { start, slut, attr };
}

/** Rotens attribut som bestämmer storlek och läge. De ersätts av sidans egna när motivet läggs på trycksidan. */
const ROTENS_MATT = new Set(["width", "height", "x", "y", "viewbox", "preserveaspectratio"]);

/** Motivets egen ruta: `viewBox`, eller – om den saknas – 0 0 bredd höjd ur rotens mått. */
function svgRuta(attr: [string, string][]): Ruta {
  const las = (namn: string) => attr.find(([n]) => n.toLowerCase() === namn)?.[1];
  const vb = (las("viewbox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
  const w = langd(las("width"));
  const h = langd(las("height"));
  if (!w || !h) throw new VisaFel("SVG:n saknar både viewBox och mått i fasta enheter, så motivets storlek går inte att avgöra");
  return { x: 0, y: 0, w, h };
}

function kravProportioner(motivKvot: number, breddMm: number, hojdMm: number) {
  const snedhet = Math.abs(motivKvot / (breddMm / hojdMm) - 1);
  if (!(snedhet <= MAX_SNEDHET))
    throw new VisaFel(
      `Motivets proportioner (${tal(motivKvot, 3)}:1) stämmer inte med tryckets mått ${tal(breddMm, 1)} × ${tal(hojdMm, 1)} mm (${tal(breddMm / hojdMm, 3)}:1). Ange mått med samma proportioner som motivet.`,
    );
}

/**
 * SVG-motivet inlagt på sidan som vektor. Rotens egna mått tas bort och dess `viewBox` räknas om till hela sidan, så
 * att motivets ruta hamnar exakt i `ruta` (inpassad och centrerad, som xMidYMid meet) utan att något avrundas till
 * hela bildpunkter på vägen.
 */
function svgPaSidan(svg: string, ruta: Ruta, sidaW: number, sidaH: number, breddMm: number, hojdMm: number): string {
  const rot = svgRot(svg);
  const egen = svgRuta(rot.attr);
  kravProportioner(egen.w / egen.h, breddMm, hojdMm);
  const skala = Math.min(ruta.w / egen.w, ruta.h / egen.h);
  const x = ruta.x + (ruta.w - egen.w * skala) / 2;
  const y = ruta.y + (ruta.h - egen.h * skala) / 2;
  const viewBox = [egen.x - x / skala, egen.y - y / skala, sidaW / skala, sidaH / skala].join(" ");
  const ovriga = rot.attr
    .filter(([n]) => !ROTENS_MATT.has(n.toLowerCase()))
    .map(([n, v]) => ` ${n}="${v.replace(/"/g, "&quot;")}"`)
    .join("");
  const stopp = svg.lastIndexOf("</svg");
  return `<svg viewBox="${viewBox}" preserveAspectRatio="xMinYMin meet"${ovriga}>${svg.slice(rot.slut + 1, stopp > rot.slut ? stopp : undefined)}</svg>`;
}

/** Bilden inlagd på sidan i sin egen upplösning, inpassad och centrerad i `ruta`. */
async function pngPaSidan(png: Buffer, ruta: Ruta, sidaW: number, sidaH: number, breddMm: number, hojdMm: number): Promise<string> {
  const meta = await sharp(png)
    .metadata()
    .catch(() => null);
  if (!meta?.width || !meta.height) throw new VisaFel("Motivet går inte att läsa som bild");
  kravProportioner(meta.width / meta.height, breddMm, hojdMm);
  const data = meta.format === "png" ? png : await sharp(png).png().toBuffer();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sidaW} ${sidaH}" preserveAspectRatio="xMinYMin meet"><image href="data:image/png;base64,${data.toString("base64")}" x="${ruta.x}" y="${ruta.y}" width="${ruta.w}" height="${ruta.h}" preserveAspectRatio="xMidYMid meet"/></svg>`;
}

const MEDIABOX = /\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/g;

/**
 * Sätter sidans ruta (MediaBox) till exakt tryckets mått, räknat från sidans nedre vänstra hörn. Chromium avrundar
 * själv sidan uppåt till hela punkter (upp till 0,4 mm för stort), så sidan ritas på ett något större papper och
 * skärs sedan till här. Raden blir längre eller kortare, så objektens lägen i korsreferenstabellen flyttas med.
 */
function beskarSidan(pdf: Buffer, papperPt: [number, number], tryckPt: [number, number]): Buffer {
  const s = pdf.toString("latin1");
  const rutor = [...s.matchAll(MEDIABOX)];
  const ruta = rutor[0];
  const tabell = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(s);
  const vid = tabell ? Number(tabell[1]) : -1;
  const slut = s.indexOf("trailer", vid);
  const somBegart = ruta && [0, 0, ...papperPt].every((v, i) => Math.abs(Number(ruta[i + 1]) - v) < 0.01);
  if (rutor.length !== 1 || !somBegart || !tabell || !s.startsWith("xref", vid) || slut < 0 || ruta.index > vid)
    throw new VisaFel(`Tryckfilen gick inte att skära till: PDF:en från Chromium ser inte ut som väntat (MediaBox ${ruta ? ruta[0] : "saknas"})`);
  // Fyra decimaler i punkter, avrundat nedåt: sidan blir aldrig större än trycket, och program som ritar om sidan till
  // bild och avrundar uppåt till hela bildpunkter får inte en tom rad eller kolumn extra.
  const ny = `/MediaBox [0 0 ${tryckPt.map((v) => Math.floor(v * 1e4) / 1e4).join(" ")}]`;
  const flytt = ny.length - ruta[0].length;
  const lagen = s.slice(vid, slut).replace(/(\d{10}) (\d{5}) n/g, (_, lage: string, gen: string) => `${String(Number(lage) + (Number(lage) > ruta.index ? flytt : 0)).padStart(10, "0")} ${gen} n`);
  return Buffer.from(`${s.slice(0, ruta.index)}${ny}${s.slice(ruta.index + ruta[0].length, vid)}${lagen}${s.slice(slut, tabell.index)}startxref\n${vid + flytt}\n%%EOF\n`, "latin1");
}

/** Tryckfilen: en PDF-sida som är exakt tryckets storlek, utan bakgrund. Vektor behålls för SVG. */
export async function tryckPdf(input: { svg?: string; png?: Buffer; breddMm: number; hojdMm: number }): Promise<Buffer> {
  const { svg, png, breddMm, hojdMm } = input;
  if (!(Number.isFinite(breddMm) && Number.isFinite(hojdMm) && breddMm > 0 && hojdMm > 0)) throw new VisaFel(`Tryckets mått saknas eller är fel: ${breddMm} × ${hojdMm} mm`);
  if ((svg === undefined) === (png === undefined)) throw new VisaFel("Tryckfilen behöver motivet som antingen svg eller png");

  // Papperet är närmaste hela kvartstum över trycket: de måtten är hela tal i tum, punkter och bildpunkter, så
  // Chromium har ingenting att avrunda. Trycket läggs i papperets nedre vänstra hörn – där har PDF:en sitt origo –
  // och sidan skärs sedan till tryckets mått.
  const pappW = Math.ceil((breddMm / MM_PER_TUM) * 4) / 4;
  const pappH = Math.ceil((hojdMm / MM_PER_TUM) * 4) / 4;
  const sidaW = pappW * 96;
  const sidaH = pappH * 96;
  const ruta: Ruta = { x: 0, y: sidaH - hojdMm * PX_PER_MM, w: breddMm * PX_PER_MM, h: hojdMm * PX_PER_MM };
  const motiv = svg !== undefined ? svgPaSidan(svg, ruta, sidaW, sidaH, breddMm, hojdMm) : await pngPaSidan(png!, ruta, sidaW, sidaH, breddMm, hojdMm);

  // Ingen bakgrund någonstans, och allt utanför tryckets ruta klipps bort. `print-color-adjust: exact` hindrar
  // Chromium från att mörka ljus text när bakgrunder inte skrivs ut. Allt som rör sidans mått är !important, så att
  // motivets egna stilmallar inte kan rubba det.
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Tryck ${tal(breddMm, 1)} × ${tal(hojdMm, 1)} mm</title><style>
@page { size: ${pappW}in ${pappH}in; margin: 0 }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact }
html, body { margin: 0 !important; padding: 0 !important; border: 0 !important; background: none !important; width: ${sidaW}px !important; height: ${sidaH}px !important; overflow: hidden !important }
body > svg { display: block !important; position: absolute !important; left: 0 !important; top: 0 !important; width: ${sidaW}px !important; height: ${sidaH}px !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: none !important; transform: none !important; overflow: hidden !important; clip-path: inset(${ruta.y}px ${sidaW - ruta.w}px 0 0) !important; break-after: avoid; page-break-after: avoid }
</style></head><body>${motiv}</body></html>`;

  const pdf = await medSida(async (sida) => {
    await sida.setContent(html, { waitUntil: "load", timeout: 30_000 });
    return Buffer.from(await sida.pdf({ width: `${pappW}in`, height: `${pappH}in`, printBackground: false, pageRanges: "1", margin: { top: 0, right: 0, bottom: 0, left: 0 } }));
  });
  const klar = beskarSidan(pdf, [pappW * 72, pappH * 72], [breddMm * PT_PER_MM, hojdMm * PT_PER_MM]);
  const sida = pdfSida(klar);
  if (sida.sidor !== 1 || Math.abs(sida.breddMm - breddMm) > 0.05 || Math.abs(sida.hojdMm - hojdMm) > 0.05)
    throw new VisaFel(`Tryckfilen blev ${sida.sidor} sidor på ${tal(sida.breddMm, 2)} × ${tal(sida.hojdMm, 2)} mm i stället för en sida på ${tal(breddMm, 2)} × ${tal(hojdMm, 2)} mm`);
  return klar;
}

/** Sidans mått i mm och antal sidor, läst ur PDF:en. */
export function pdfSida(pdf: Buffer): { breddMm: number; hojdMm: number; sidor: number } {
  // Latin-1 behåller varje byte som ett tecken, så sökningen går rakt i filen. Chromium skriver sidobjekten i klartext.
  const s = pdf.toString("latin1");
  if (!s.startsWith("%PDF-")) throw new VisaFel("Filen är inte en PDF");
  const ruta = new RegExp(MEDIABOX.source).exec(s);
  if (!ruta) throw new VisaFel("Sidans mått (MediaBox) går inte att läsa ur PDF:en");
  const [x0, y0, x1, y1] = ruta.slice(1, 5).map(Number);
  // Sidobjekten räknas; ligger de packade i en objektström gäller sidträdets /Count.
  const sidor = (s.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length || Math.max(0, ...[...s.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1])));
  return { breddMm: Math.abs(x1 - x0) / PT_PER_MM, hojdMm: Math.abs(y1 - y0) / PT_PER_MM, sidor };
}

/** Kontrollen före uppladdning: en sida, måtten inom 1 mm från de angivna. */
export function kontrolleraTryckPdf(pdf: Buffer, breddMm: number, hojdMm: number): { ok: boolean; problem: string[] } {
  const problem: string[] = [];
  try {
    const sida = pdfSida(pdf);
    if (sida.sidor !== 1) problem.push(`Tryckfilen har ${sida.sidor} sidor, den ska ha exakt en`);
    if (Math.abs(sida.breddMm - breddMm) > MAX_AVVIKELSE_MM || Math.abs(sida.hojdMm - hojdMm) > MAX_AVVIKELSE_MM)
      problem.push(`Tryckfilens sida är ${tal(sida.breddMm, 1)} × ${tal(sida.hojdMm, 1)} mm, men trycket ska vara ${tal(breddMm, 1)} × ${tal(hojdMm, 1)} mm`);
  } catch (e) {
    problem.push(`Tryckfilen går inte att kontrollera: ${fel(e)}`);
  }
  return { ok: problem.length === 0, problem };
}

/**
 * Motivet har genomskinlig bakgrund: en märkbar del av bilden (minst 5 %) är genomskinlig, och hörnen är det. Ett
 * motiv som är beskuret tätt kan själv fylla ett hörn (ett L, en sköld med rak överkant); då räcker det att en tiondel
 * av kanten är genomskinlig. En målad bakgrund – t.ex. en vit ruta bakom märket – täcker hela kanten och ger false.
 */
export async function harGenomskinligBakgrund(art: { svg?: string; png?: Buffer }): Promise<boolean> {
  const kalla = art.svg !== undefined ? Buffer.from(art.svg) : art.png;
  if (!kalla) throw new VisaFel("Motivet saknas: ange svg eller png");
  const { data, info } = await sharp(kalla).ensureAlpha().resize(400, 400, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const tom = (x: number, y: number) => data[(y * w + x) * 4 + 3] < GENOMSKINLIG;
  let tomma = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < GENOMSKINLIG) tomma++;
  if (tomma / (w * h) < 0.05) return false;
  if (tom(0, 0) && tom(w - 1, 0) && tom(0, h - 1) && tom(w - 1, h - 1)) return true;
  let kant = 0;
  for (let x = 0; x < w; x++) kant += Number(tom(x, 0)) + Number(tom(x, h - 1));
  for (let y = 0; y < h; y++) kant += Number(tom(0, y)) + Number(tom(w - 1, y));
  return kant / (2 * (w + h)) >= 0.1;
}

// --- Placeringsbilden ---------------------------------------------------------

/** Bilden som `data:`-adress med sina mått; förminskad om den är större än sidan har nytta av. */
async function inbaddad(bild: Buffer, maxPx: number, vad: string): Promise<{ url: string; w: number; h: number }> {
  const meta = await sharp(bild)
    .metadata()
    .catch(() => null);
  if (!meta?.width || !meta.height) throw new VisaFel(`${vad} går inte att läsa som bild`);
  if (Math.max(meta.width, meta.height) <= maxPx && (meta.format === "jpeg" || meta.format === "png"))
    return { url: `data:image/${meta.format};base64,${bild.toString("base64")}`, w: meta.width, h: meta.height };
  const liten = sharp(bild).resize(maxPx, maxPx, { fit: "inside", withoutEnlargement: true });
  const { data, info } = await (meta.hasAlpha ? liten.png() : liten.jpeg({ quality: 90 })).toBuffer({ resolveWithObject: true });
  return { url: `data:image/${info.format};base64,${data.toString("base64")}`, w: info.width, h: info.height };
}

/** Placeringsbilden: plagget med trycket på plats och måtten utskrivna, som en A4-sida. */
export async function placeringsPdf(input: {
  /** Plaggets foto (JPEG), hela plagget. */
  foto: Buffer;
  /** Trycket som PNG med genomskinlig bakgrund. */
  tryck: Buffer;
  /** Tryckets ruta i andelar (0–1) av FOTOT: x, y från övre vänstra hörnet, bredd och höjd. */
  ruta: { x: number; y: number; w: number; h: number };
  /** Tryckets verkliga mått. */
  breddCm: number;
  hojdCm: number;
  /** Rubrik, t.ex. "Linghems SK · UM Hoodie Regular Fit · Black". */
  rubrik: string;
  /** Rader under bilden, t.ex. ["Yta: mitt på bröstet", "Teknik: transfer", "Plagg: 3440010, färg 900"]. */
  rader: string[];
  /** Avstånd som ska skrivas ut vid trycket, i cm, om de är kända. Från mitten räknas utan riktning; sidan syns i bilden. */
  avstand?: { franOverkantCm?: number; franMittenCm?: number };
  /** Raden längst ner; saknas = den för tryck (egna produkter med emblem eller gravyr har en egen). */
  fot?: string;
}): Promise<Buffer> {
  const { ruta, avstand } = input;
  if (![ruta.x, ruta.y, ruta.w, ruta.h].every(Number.isFinite) || ruta.w <= 0 || ruta.h <= 0 || ruta.x < 0 || ruta.y < 0 || ruta.x + ruta.w > 1.001 || ruta.y + ruta.h > 1.001)
    throw new VisaFel("Tryckets ruta ska anges i andelar (0–1) av fotot och ligga inom det");
  // Fotot visas högst 150 mm brett; 2 400 bildpunkter räcker gott till det, och trycket är bara en del av bilden.
  const foto = await inbaddad(input.foto, 2400, "Plaggets foto");
  const tryck = await inbaddad(input.tryck, 1600, "Trycket");

  const pct = (v: number) => `${Number((v * 100).toFixed(4))}%`;
  const [x, y, w, h] = [ruta.x, ruta.y, ruta.w, ruta.h].map(pct);
  const lage = `left:${x};top:${y};width:${w};height:${h}`;
  // Måttlinjerna ligger utanför rutan: bredden under den och höjden till höger, eller på andra sidan om där är trångt.
  const under = ruta.y + ruta.h <= 0.88 || ruta.y < 0.12;
  const hoger = ruta.x + ruta.w <= 0.8 || ruta.x < 0.2;
  const vagratt = under ? `top:calc(${pct(ruta.y + ruta.h)} + 2mm)` : `bottom:calc(${pct(1 - ruta.y)} + 2mm)`;
  const vagrattText = under ? `top:calc(${pct(ruta.y + ruta.h)} + 5.6mm)` : `bottom:calc(${pct(1 - ruta.y)} + 5.6mm)`;
  const lodratt = hoger ? `left:calc(${pct(ruta.x + ruta.w)} + 2mm)` : `right:calc(${pct(1 - ruta.x)} + 2mm)`;
  const lodrattText = hoger ? `left:calc(${pct(ruta.x + ruta.w)} + 5.6mm)` : `right:calc(${pct(1 - ruta.x)} + 5.6mm)`;

  const rader: string[] = [];
  if (avstand?.franOverkantCm !== undefined) rader.push(`Överkant: ${cm(avstand.franOverkantCm)} från plaggets överkant`);
  if (avstand?.franMittenCm !== undefined) rader.push(Math.abs(avstand.franMittenCm) < 0.05 ? "Sida: centrerat" : `Sida: ${cm(Math.abs(avstand.franMittenCm))} från mitten`);
  rader.push(...input.rader);

  // Sidan är en kolumn med fast höjd: fotot får sin fulla storlek (150 mm brett) om texten ryms under, annars krymper
  // det – texten krymper aldrig – så att allt alltid får plats på en sida.
  const html = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><title>${esc(input.rubrik)}</title><style>
@page { size: A4; margin: 0 }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact }
html, body { margin: 0; padding: 0; background: #fff }
body { font: 10pt/1.45 Helvetica, Arial, "Liberation Sans", sans-serif; color: #000 }
.sida { width: 210mm; height: 297mm; padding: 16mm 20mm 13mm; display: flex; flex-direction: column; overflow: hidden }
h1 { flex: none; margin: 0 0 7mm; font-size: 14pt; line-height: 1.25; font-weight: 700 }
.bild { flex: 0 1 auto; min-height: 0; height: ${Number(((150 * foto.h) / foto.w).toFixed(2))}mm }
.plagg { position: relative; height: 100%; aspect-ratio: ${foto.w} / ${foto.h}; margin: 0 auto }
.plagg img { position: absolute; display: block }
.foto { left: 0; top: 0; width: 100%; height: 100% }
.tryck { object-fit: contain }
.ram { position: absolute; outline: 0.25mm solid ${MAGENTA} }
.matt { position: absolute; border: 0 solid ${MAGENTA} }
.matt::before { content: ""; position: absolute; background: ${MAGENTA} }
.vag { height: 2.4mm; border-width: 0 0.25mm }
.vag::before { left: 0; right: 0; top: calc(50% - 0.125mm); height: 0.25mm }
.lod { width: 2.4mm; border-width: 0.25mm 0 }
.lod::before { top: 0; bottom: 0; left: calc(50% - 0.125mm); width: 0.25mm }
.etikett { position: absolute; padding: 0.7mm 1.5mm; border-radius: 0.8mm; background: #fff; font-size: 8.5pt; line-height: 1.2; font-weight: 700; white-space: nowrap }
.rader { flex: none; margin-top: 7mm }
.rader p { margin: 0 }
.fot { flex: none; margin-top: auto; padding-top: 5mm; font-size: 8pt; color: #555 }
</style></head><body><div class="sida">
<h1>${esc(input.rubrik)}</h1>
<div class="bild"><div class="plagg">
<img class="foto" src="${foto.url}" alt="">
<img class="tryck" src="${tryck.url}" alt="" style="${lage}">
<div class="ram" style="${lage}"></div>
<div class="matt vag" style="left:${x};width:${w};${vagratt}"></div>
<div class="etikett" style="left:${pct(ruta.x + ruta.w / 2)};${vagrattText};transform:translateX(-50%)">${cm(input.breddCm)}</div>
<div class="matt lod" style="top:${y};height:${h};${lodratt}"></div>
<div class="etikett" style="top:${pct(ruta.y + ruta.h / 2)};${lodrattText};transform:translateY(-50%)">${cm(input.hojdCm)}</div>
</div></div>
<div class="rader">${rader.map((r) => `<p>${esc(r)}</p>`).join("")}</div>
<div class="fot">${esc(input.fot ?? "Trycket trycks i skala 1:1 enligt tryckfilen. Placeringen följer den här bilden.")}</div>
</div></body></html>`;

  return medSida(async (sida) => {
    await sida.setContent(html, { waitUntil: "load", timeout: 30_000 });
    return Buffer.from(await sida.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true, pageRanges: "1" }));
  });
}
