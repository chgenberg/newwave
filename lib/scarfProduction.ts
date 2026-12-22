import sharp from "sharp";
import { nearestPantone } from "./pantone";
import { CELLS, MIN_TEXT_MM, SCARF, STITCH_W_MM, hexToRgb } from "./scarf";
import { facePreview, sheetPreview, type Knitted } from "./scarfEngine";
import { FOLD_NEEDLES, bmpLines, patternFile, tubeBmp } from "./scarfMachine";
import { tubeMismatch } from "./scarfTube";

/**
 * Det stickeriet behöver för att sticka: kontroll av mönstret maska för maska och ett filpaket.
 *
 * Mönstret lämnas som en BMP för hela halsduken, i garnernas egna färger, som stickeriet vill ha den (se scarfMachine.ts).
 * Stickeriet matar själva maskinen med färger och inställningar.
 * Från stickeriet: högst sju färger per halsduk; med en till fyra färger går maskinen i full fart, med fem till sju
 * långsammare. Från OPEK:s datablad: med två system klarar maskinen högst fyra färger per varv.
 */

const W = SCARF.needles;
const ROWS = SCARF.rows;
/** OPEK:s dubbelsystem klarar fyra färger på samma varv. */
export const FAST_COLORS = 4;
/** Marginal mot långsidorna, där tuben viks: tio maskor, som i stickeriets egen maskinfil. */
export const MIN_MARGIN_MM = (SCARF.edgeNeedles * SCARF.widthMm) / SCARF.side;

export type CheckLevel = "ok" | "info" | "varning";
export type ProductionCheck = { id: string; level: CheckLevel; title: string; note: string };
export type YarnRow = {
  index: number;
  hex: string;
  pantone: string;
  stitches: number;
  share: number;
};
export type ProductionReport = {
  checks: ProductionCheck[];
  yarns: YarnRow[];
  /** Flest garner på ett och samma varv. */
  maxColorsPerRow: number;
  /** Varv som behöver fler än fyra garner. */
  rowsOverFast: number;
  /** Längsta sträcka i mm där ett garn löper på insidan utan att stickas, inom ett varv. */
  longestFloatMm: number;
  /** Andel av maskorna som ligger i raster eller bård. */
  rasterShare: number;
  ok: boolean;
};

export function inspect(knit: Knitted): ProductionReport {
  const { cells, protect, palette } = knit;
  const counts = new Array<number>(palette.length).fill(0);
  let loose = 0;
  let raster = 0;
  let maxColors = 0;
  let over = 0;
  let longest = 0;
  const first = new Int16Array(palette.length);
  const last = new Int16Array(palette.length);

  for (let r = 0; r < ROWS; r++) {
    first.fill(-1);
    let used = 0;
    for (let c = 0; c < W; c++) {
      const i = r * W + c;
      const v = cells[i];
      counts[v]++;
      if (protect[i]) raster++;
      else {
        // Grannar räknas runt tuben: kolumn 240 möter kolumn 1.
        const left = cells[r * W + ((c + W - 1) % W)];
        const right = cells[r * W + ((c + 1) % W)];
        const up = r ? cells[i - W] : -1;
        const down = r < ROWS - 1 ? cells[i + W] : -1;
        if (left !== v && right !== v && up !== v && down !== v) loose++;
      }
      if (first[v] < 0) {
        first[v] = c;
        used++;
      } else if (c - last[v] - 1 > longest) longest = c - last[v] - 1;
      last[v] = c;
    }
    for (let v = 0; v < palette.length; v++) {
      if (first[v] < 0) continue;
      // Ett garn som bara stickas på ett ställe på varvet löper resten av varvet runt.
      const wrap = W - 1 - last[v] + first[v];
      if (wrap > longest) longest = wrap;
    }
    if (used > maxColors) maxColors = used;
    if (used > FAST_COLORS) over++;
  }

  const used = counts.filter((n) => n > 0).length;
  const looseShare = loose / CELLS;
  const rasterShare = raster / CELLS;
  const floatMm = Math.round(longest * STITCH_W_MM);
  const text = knit.minTextMm;
  const margin = knit.minMarginMm;
  const fast = maxColors <= FAST_COLORS;
  // Filen viks till en tub och sidorna läses av från utsidan – de ska vara de sidor som ritades, maska för maska.
  const tube = tubeMismatch(knit);
  // Nålarna närmast vikkanterna har samma färg fram och bak; de räknas inte när en sida ska vara enfärgad.
  const K = FOLD_NEEDLES;
  /** Sidans färg på varvet om den är en enda innanför vikbanden, annars -1. */
  const solidAt = (r: number, side: number) => {
    const row = cells.subarray(r * W + side * SCARF.side + K, r * W + side * SCARF.side + SCARF.side - K);
    return row.every((v) => v === row[0]) ? row[0] : -1;
  };
  // Raderna i ändarna: enfärgade på varje sida.
  const ends = Array.from({ length: SCARF.endRows }, (_, k) => [k, ROWS - 1 - k].every((r) => solidAt(r, 0) >= 0 && solidAt(r, 1) >= 0)).every(Boolean);
  // Vikkanterna: på varje varv har de närmaste nålarna på båda sidor om kanten samma färg.
  const same = (r: number, cols: number[]) => cols.every((c) => cells[r * W + c] === cells[r * W + cols[0]]);
  const band = (from: number) => Array.from({ length: K * 2 }, (_, k) => (from + k + W) % W);
  let folds = 0;
  for (let r = 0; r < ROWS; r++) if (same(r, band(SCARF.side - K)) && same(r, band(W - K))) folds++;
  // Ränder runt varvet: fram- och baksidan är samma varv, så där ena sidan byter från en hel färg till en annan ska den
  // andra byta på samma varv. Annars slutar randen vid vikkanten. Övergången från ändraderna räknas inte.
  let ringEdges = 0;
  let brokenEdges = 0;
  for (let r = SCARF.endRows + 1; r < ROWS - SCARF.endRows; r++) {
    for (const side of [0, 1]) {
      const [a, b] = [solidAt(r - 1, side), solidAt(r, side)];
      if (a < 0 || b < 0 || a === b) continue;
      ringEdges++;
      const [c, d] = [solidAt(r - 1, 1 - side), solidAt(r, 1 - side)];
      if (c >= 0 && c === d) brokenEdges++;
    }
  }

  const checks: ProductionCheck[] = [
    { id: "format", level: "ok", title: `${W} × ${ROWS.toLocaleString("sv-SE")} maskor`, note: `En BMP för hela halsduken: ${W} nålar är ett varv och ${ROWS.toLocaleString("sv-SE")} är antalet varv. En bildpunkt är en maska. Fransarna ligger utanför.` },
    {
      id: "colors",
      level: used <= SCARF.maxColors ? "ok" : "varning",
      title: `${used} av ${SCARF.maxColors} garner`,
      note: used <= SCARF.maxColors ? "Alla garner ryms i maskinens sju matare." : `Maskinen har sju matare – ta bort ${used - SCARF.maxColors} färg.`,
    },
    {
      id: "system",
      level: "ok",
      title: fast ? `Högst ${maxColors} garner per varv – kan köras i dubbelsystem` : `Upp till ${maxColors} garner per varv – enkelsystem`,
      note: fast
        ? `Inget varv behöver fler än fyra garner. Enligt stickeriet går maskinen i full fart med en till fyra färger${used > FAST_COLORS ? ` – halsduken har ${used} garner, så den kan gå långsammare` : ""}.`
        : `${over.toLocaleString("sv-SE")} av ${ROWS.toLocaleString("sv-SE")} varv har fler än fyra garner, så halsduken körs med ett system (upp till sju garner per varv).`,
    },
    text === null
      ? { id: "text", level: "ok", title: "Ingen text", note: "Bara mönster och sköld." }
      : {
          id: "text",
          level: text >= MIN_TEXT_MM ? "ok" : "varning",
          title: text >= MIN_TEXT_MM ? "Texten går att läsa" : "För liten text",
          note: `Minsta versalhöjd ${Math.round(text)} mm, ${Math.round(text / STITCH_W_MM)} maskor${text >= MIN_TEXT_MM ? "." : ` – minst ${MIN_TEXT_MM} mm (tio maskor) behövs för att bokstäverna ska hålla formen.`}`,
        },
    {
      id: "loose",
      level: looseShare < 0.004 ? "ok" : "varning",
      title: looseShare < 0.004 ? "Rena färgfält" : "Många lösa maskor",
      note: `${loose.toLocaleString("sv-SE")} maskor står ensamma i sin färg utanför raster och bårder${looseShare < 0.004 ? "." : " – förenkla motivet eller gör det större."}`,
    },
    margin === null
      ? { id: "margin", level: "ok", title: "Mönster ända ut", note: "Inga texter eller sköldar nära vikkanten." }
      : {
          id: "margin",
          level: margin >= MIN_MARGIN_MM ? "ok" : "varning",
          title: margin >= MIN_MARGIN_MM ? "Marginal mot vikkanten" : "För nära vikkanten",
          note: `Text och sköld ligger minst ${Math.round(margin)} mm från långsidorna, där tuben viks${margin >= MIN_MARGIN_MM ? "." : ` – minst ${MIN_MARGIN_MM} mm behövs.`}`,
        },
    ...(rasterShare > 0.002
      ? [{ id: "raster", level: "info" as const, title: "Raster och bårder", note: `${Math.round(rasterShare * 100)} % av maskorna ligger i toning, bård, porträtt eller märkets tunna linjer, där enstaka maskor är avsiktliga.` }]
      : []),
    {
      id: "float",
      level: "info",
      title: `Längsta flottering ${Math.round(floatMm / 10)} cm`,
      note: "Garn som inte stickas löper på tubens insida. Stäm av med Seger om långa flotteringar ska bindas in eller klippas.",
    },
    {
      id: "ends",
      level: ends ? "ok" : "varning",
      title: ends ? `De ${SCARF.endRows} första och sista raderna är enfärgade` : "Mönster i ändraderna",
      note: ends
        ? "På varje sida i färgen mönstret har närmast, så att kanten löper ut till fransen. Änden klipps och sömsmånen sys in."
        : `De ${SCARF.endRows} första och sista raderna ska vara enfärgade: stickeriets sömsmån och maskinens egna rader – skicka inte filen till stickeriet.`,
    },
    {
      id: "rings",
      level: brokenEdges ? "info" : "ok",
      title: brokenEdges ? "Ränder som slutar vid vikkanten" : ringEdges ? "Ränderna går runt hela varvet" : "Inga hela ränder tvärs över",
      note: brokenEdges
        ? `${brokenEdges} randkanter på ena sidan saknar en kant på samma varv på den andra. Där slutar randen vid vikkanten i stället för att gå runt halsduken.`
        : ringEdges
          ? "Där en rand byter färg på ena sidan byter den på samma varv på den andra, så ränderna går runt halsduken."
          : "Inget varv byter från en hel färg till en annan.",
    },
    {
      id: "fold",
      level: folds === ROWS ? "ok" : "varning",
      title: folds === ROWS ? "Samma färg på båda sidor om vikkanten" : "Olika färg vid vikkanten",
      note:
        folds === ROWS
          ? `${K} nålar på var sida om varje vikkant har samma färg, så det syns inte om tuben viks lite snett.`
          : `${(ROWS - folds).toLocaleString("sv-SE")} varv har olika färg på var sida om vikkanten.`,
    },
    { id: "seam", level: "info", title: "Varvskarven i nederkanten", note: "Varvet börjar och slutar i halsdukens nedre vikkant, så hacket i tvärränder syns minst." },
    {
      id: "tube",
      level: tube === 0 ? "ok" : "varning",
      title: tube === 0 ? "Fram- och baksida ligger rätt på tuben" : "Sidorna ligger fel i stickfilen",
      note:
        tube === 0
          ? `Filen är vikt till en tub och avläst från utsidan: båda sidor läses rätt, ingen är spegelvänd${knit.backReads === "hold-up" ? ", och baksidan läses rätt bakifrån när halsduken hålls upp" : ", och baksidan läses rätt när halsduken vänds över långsidan"}.`
          : `${tube.toLocaleString("sv-SE")} maskor hamnar fel när filen viks till en tub – skicka inte filen till stickeriet.`,
    },
    // Märkesgranskaren (lib/scarfCrestReview.ts) har jämfört varje märke i maskor med klubbens märke.
    ...(knit.crest?.length
      ? [
          {
            id: "crest",
            level: knit.crest.some((n) => n.level === "varning") ? ("varning" as const) : ("ok" as const),
            title: knit.crest.some((n) => n.level === "varning") ? "Märket bör ses över" : "Märket granskat",
            note: [...new Set(knit.crest.filter((n) => n.level === "varning").map((n) => n.note))].join(" ") || knit.crest[0].note,
          },
        ]
      : []),
  ];

  return {
    checks,
    yarns: palette.map((hex, index) => ({ index: index + 1, hex, pantone: nearestPantone(hex).code, stitches: counts[index], share: counts[index] / CELLS })),
    maxColorsPerRow: maxColors,
    rowsOverFast: over,
    longestFloatMm: floatMm,
    rasterShare,
    ok: checks.every((c) => c.level !== "varning"),
  };
}

// --- Filerna -----------------------------------------------------------------

export type PackageFile = { name: string; data: Buffer; what: string };

export const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || "halsduk";

export type PackageInput = { club: string; title: string; why?: string; front: string; back: string; consent?: string | null; knit: Knitted; report: ProductionReport; date: string; pdf?: (html: string) => Promise<Buffer>; /** Designens namn och version, när halsduken hör till en design. Utan den är paketet som förut. */ version?: string; /** Garnerna ur stickeriets färgpaket, i palettens ordning. Utan dem är paketet som förut. */ garner?: { paket: string; lista: { namn: string; kod: string; hex: string }[] } };

/** Fransens färg i ord: samma garn i båda ändar, eller ett per ände. */
function fringeText(knit: Knitted) {
  const name = (i: number) => `garn ${i + 1} (${knit.palette[i]})`;
  const [a, b] = knit.fringe;
  return a === b ? `${name(a)} i båda ändar, samma färg som änden` : `${name(a)} vid rad 1 och ${name(b)} vid rad ${ROWS}, samma färg som änden`;
}

export async function buildPackage(input: PackageInput): Promise<{ files: PackageFile[]; base: string }> {
  const { knit, report } = input;
  const base = `${slug(input.club)}-${slug(input.title)}`;
  const bmp = Buffer.from(tubeBmp(knit.cells, knit.palette));
  const proof = await sheetPreview(knit, 2400);
  const pct = (share: number) => `${(share * 100).toFixed(1).replace(".", ",")} %`;

  const garn = (i: number) => input.garner?.lista[i];
  const cell = (s: string) => s.replace(/[;\r\n"]/g, " ").replace(/^[=+\-@]/, " $&");

  const csv = [`Garn;Hex;RGB;Närmaste Pantone;Maskor;Andel${input.garner ? ";Garnets namn;Kod" : ""}`, ...report.yarns.map((y, i) => `${y.index};${y.hex};${hexToRgb(y.hex).join(",")};${y.pantone};${y.stitches};${pct(y.share)}${input.garner ? `;${cell(garn(i)?.namn ?? "")};${cell(garn(i)?.kod ?? "")}` : ""}`)].join("\r\n");

  const order = {
    version: 3,
    club: input.club,
    design: input.title,
    ...(input.version ? { designVersion: input.version } : {}),
    date: input.date,
    machine: { factory: SCARF.factory, model: SCARF.machine, software: SCARF.software, needles: W, rows: ROWS, widthMm: SCARF.widthMm, lengthMm: SCARF.lengthMm, finishedMm: SCARF.finishedMm, fromMachineMm: [SCARF.machineMm.length, SCARF.machineMm.width], tube: true },
    layout: {
      format: `en BMP för hela halsduken, ${W} × ${ROWS}, 8 bitar, i garnernas egna färger (färg 1 är garn 1)`,
      front: `nål 1–${SCARF.side}, samma läge som stickeriets egen BMP`,
      back: `nål ${SCARF.side + 1}–${W}, ${knit.backReads === "hold-up" ? "läses rätt bakifrån när halsduken hålls upp" : "läses rätt när halsduken vänds över långsidan"}`,
      row1: "bildens översta rad",
      reserved: `rad 1–${SCARF.endRows} och ${ROWS - SCARF.endRows + 1}–${ROWS} är enfärgade (änden som klipps och sömsmånen); startrader och vikmarkeringar ingår inte`,
      clearEdge: `text och märken ligger minst ${SCARF.edgeNeedles} nålar från vikkanterna; ränder går runt hela varvet`,
    },
    ...(input.garner ? { yarnPackage: input.garner.paket } : {}),
    yarns: report.yarns.map((y, i) => ({ yarn: y.index, ...(garn(i) ? { name: garn(i)!.namn, code: garn(i)!.kod } : {}), hex: y.hex, pantone: y.pantone, stitches: y.stitches, share: Math.round(y.share * 1000) / 1000 })),
    fringe: { row1: { yarn: knit.fringe[0] + 1, hex: knit.palette[knit.fringe[0]] }, [`row${ROWS}`]: { yarn: knit.fringe[1] + 1, hex: knit.palette[knit.fringe[1]] } },
    system: report.maxColorsPerRow <= FAST_COLORS ? "dubbel" : "enkel",
    maxColorsPerRow: report.maxColorsPerRow,
    longestFloatMm: report.longestFloatMm,
    text: { front: input.front, back: input.back, minCapMm: knit.minTextMm === null ? null : Math.round(knit.minTextMm) },
    checks: report.checks.map((c) => ({ id: c.id, level: c.level, title: c.title })),
    consent: input.consent ?? null,
    files: { pattern: patternFile(base) },
  };

  const files: PackageFile[] = [
    { name: patternFile(base), data: bmp, what: "mönstret: hela halsduken som en BMP i garnernas egna färger, en bildpunkt per maska" },
    { name: `${base}-korrektur.png`, data: proof, what: "fram- och baksida som de ser ut stickade, med fransar" },
    { name: "garn.csv", data: Buffer.from(`\uFEFF${csv}`), what: "garnlista med närmaste Pantone, antal maskor och andel" },
    { name: "stickorder.json", data: Buffer.from(JSON.stringify(order, null, 2)), what: "samma uppgifter i maskinläsbar form, för en framtida direktkoppling" },
  ];

  if (input.pdf) {
    const pdf = await input.pdf(await orderHtml(input)).catch(() => null);
    if (pdf) files.splice(2, 0, { name: "stickorder.pdf", data: pdf, what: "stickorder på en sida: korrektur, garner, maskininställning och kontroller" });
  }

  const pad = Math.max(...files.map((f) => f.name.length)) + 2;
  const readme = [
    `Stickad halsduk – ${input.club}: ${input.title}`,
    `Skapad ${input.date} av Halsduksagenten`,
    ...(input.version ? [`Design: ${input.version}`] : []),
    "",
    `Maskin: ${SCARF.machine} hos ${SCARF.factory}   Mönsterprogram: ${SCARF.software}`,
    `Storlek: ${W} nålar × ${ROWS} varv, cirka ${SCARF.machineMm.length / 10} × ${SCARF.machineMm.width / 10} cm ur maskinen, ångtumlad till cirka ${SCARF.finishedMm / 10} × ${SCARF.widthMm / 10} cm plus fransar. Text och märken är ritade för de färdiga måtten.`,
    "",
    "Mönsterfilen",
    ...bmpLines(knit.backReads).map((l) => (l.startsWith("  ") ? l : `  ${l}`)),
    `  Text och märken ligger minst ${SCARF.edgeNeedles} nålar från vikkanterna (nål 1, ${SCARF.side}, ${SCARF.side + 1} och ${W}). Ränder går runt hela varvet.`,
    "",
    input.garner ? `Garner ur färgpaketet ${input.garner.paket}` : "Garner (Pantone är närmaste referens – välj garn som matchar)",
    ...report.yarns.map((y, i) => `  Garn ${y.index}: ${garn(i) ? `${[garn(i)!.namn, garn(i)!.kod].filter(Boolean).join(" ")}  ` : ""}${y.hex}  ≈ ${y.pantone.padEnd(16)}  ${String(y.stitches).padStart(7)} maskor  ${pct(y.share).padStart(7)}`),
    `  Frans: ${fringeText(knit)}.`,
    "",
    "Kontroll",
    ...report.checks.map((c) => `  ${c.level === "ok" ? "OK " : c.level === "info" ? "–  " : "!  "}${c.title}. ${c.note}`),
    ...(input.consent ? ["", `Godkännande: ${input.consent}`] : []),
    "",
    "Filer",
    ...files.map((f) => `  ${f.name.padEnd(pad)}– ${f.what}`),
  ].join("\r\n");
  files.push({ name: "LAS-MIG.txt", data: Buffer.from(readme), what: "den här filen" });
  return { files, base };
}

const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Stickordern som en A4-sida. Alla bilder är inbäddade. */
async function orderHtml(input: PackageInput) {
  const { knit, report } = input;
  const [front, back] = await Promise.all(knit.faces.map((f) => facePreview(f, knit.palette, 1700).then((b) => sharp(b).flatten({ background: "#FFFFFF" }).jpeg({ quality: 88 }).toBuffer())));
  // Maskinens rutnät liggande, så att det får plats på bredden: vridet ett kvarts varv moturs läses framsidan rätt.
  const pal = knit.palette.map(hexToRgb);
  const rgb = Buffer.alloc(CELLS * 3);
  for (let i = 0; i < CELLS; i++) rgb.set(pal[knit.cells[i]], i * 3);
  const grid = await sharp(rgb, { raw: { width: W, height: ROWS, channels: 3 } }).png().toBuffer();
  const strip = await sharp(grid).rotate(-90).resize(ROWS * 2, W * 2, { kernel: "nearest" }).png().toBuffer();
  const img = (buf: Buffer, mime: string) => `data:${mime};base64,${buf.toString("base64")}`;
  const mark = (l: string) => (l === "ok" ? "✓" : l === "info" ? "i" : "!");
  return `<!doctype html><html lang="sv"><head><meta charset="utf-8"><style>
@page{size:A4;margin:11mm 12mm}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,"Helvetica Neue",Helvetica,Arial,"Liberation Sans",sans-serif;color:#111;font-size:8.6pt;line-height:1.4}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1.2pt solid #111;padding-bottom:3mm}
h1{font-size:19pt;letter-spacing:-.02em;line-height:1.05}.k{font-size:7pt;letter-spacing:.07em;text-transform:uppercase;color:#6F6B63}
.meta{text-align:right;font-size:7.6pt;color:#3B3934;line-height:1.55}
h2{font-size:7pt;letter-spacing:.07em;text-transform:uppercase;color:#6F6B63;font-weight:500;margin:4.2mm 0 1.6mm}
.scarf{width:100%;display:block}.cap{font-size:7pt;color:#6F6B63;margin:.6mm 0 1.6mm}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:7mm}
table{width:100%;border-collapse:collapse}td,th{padding:1.15mm 2mm 1.15mm 0;border-bottom:.5pt solid #ddd;text-align:left;vertical-align:top}
th{font-size:6.6pt;letter-spacing:.06em;text-transform:uppercase;color:#6F6B63;font-weight:500;border-bottom:.9pt solid #111}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.sw{display:inline-block;width:5.4mm;height:3.4mm;border:.4pt solid #999;vertical-align:-0.7mm;margin-right:1.6mm}
.ch{display:grid;grid-template-columns:4.4mm 1fr;gap:0 1mm;margin-bottom:.7mm;font-size:7.7pt;line-height:1.32}.ch b{font-weight:600}.ch span{color:#3B3934}
.dot{width:3.5mm;height:3.5mm;border-radius:50%;color:#fff;font-size:6pt;font-weight:700;text-align:center;line-height:3.5mm;margin-top:.3mm}
.ok{background:#1E8E3E}.info{background:#8A8A8E}.varning{background:#B3261E}
.strip{width:100%;display:block;border:.5pt solid #bbb;image-rendering:pixelated}
.note{font-size:7.4pt;color:#3B3934;margin-top:1.4mm}
</style></head><body>
<div class="top"><div><p class="k">Stickorder · ${html(SCARF.factory)} · ${html(SCARF.machine)}</p><h1>${html(input.club)} – ${html(input.title)}</h1></div>
<div class="meta">${html(input.date)}<br>${W} × ${ROWS} maskor · färdig cirka ${SCARF.finishedMm / 10} × ${SCARF.widthMm / 10} cm<br>${report.yarns.filter((y) => y.stitches).length} garner · ${report.maxColorsPerRow <= FAST_COLORS ? "dubbelsystem möjligt" : "enkelsystem"}</div></div>
<h2>Korrektur – så blir den</h2>
<img class="scarf" src="${img(front, "image/jpeg")}"><p class="cap">Framsida · ${html(input.front)}</p>
<img class="scarf" src="${img(back, "image/jpeg")}"><p class="cap">Baksida · ${html(input.back)}</p>
<div class="cols"><div>
<h2>Garner${input.garner ? ` · ${html(input.garner.paket)}` : ""}</h2>
<table><tr><th>Garn</th>${input.garner ? "<th>Namn</th><th>Kod</th>" : ""}<th>Närmaste Pantone</th><th>Hex</th><th class="n">Maskor</th><th class="n">Andel</th></tr>
${report.yarns.map((y, i) => `<tr><td><span class="sw" style="background:${y.hex}"></span>${y.index}</td>${input.garner ? `<td>${html(input.garner.lista[i]?.namn ?? "")}</td><td>${html(input.garner.lista[i]?.kod ?? "")}</td>` : ""}<td>${html(y.pantone)}</td><td>${y.hex}</td><td class="n">${y.stitches.toLocaleString("sv-SE")}</td><td class="n">${(y.share * 100).toFixed(1).replace(".", ",")} %</td></tr>`).join("")}</table>
<h2>Maskin</h2>
<table>
<tr><td>Maskin och program</td><td>${html(SCARF.machine)}, ${html(SCARF.software)}</td></tr>
<tr><td>Mönster</td><td>${W} nålar × ${ROWS} varv, tub. Färdig cirka ${SCARF.finishedMm / 10} cm plus fransar.</td></tr>
<tr><td>System</td><td>${report.maxColorsPerRow <= FAST_COLORS ? `Högst ${report.maxColorsPerRow} garner per varv – kan köras i dubbelsystem` : `Upp till ${report.maxColorsPerRow} garner per varv – enkelsystem`}</td></tr>
<tr><td>Fil</td><td>En BMP för hela halsduken, ${W} × ${ROWS}, i garnernas egna färger</td></tr>
<tr><td>Frans</td><td>${html(fringeText(knit))}</td></tr>${input.version ? `\n<tr><td>Design</td><td>${html(input.version)}</td></tr>` : ""}
${input.consent ? `<tr><td>Godkännande</td><td>${html(input.consent)}</td></tr>` : ""}
</table>
</div><div>
<h2>Kontroll före stickning</h2>
${report.checks.map((c) => `<div class="ch"><div class="dot ${c.level}">${mark(c.level)}</div><div><b>${html(c.title)}.</b> <span>${html(c.note)}</span></div></div>`).join("")}
</div></div>
<h2>Mönsterfilen, liggande</h2>
<img class="strip" src="${img(strip, "image/png")}">
<p class="note">Mönsterfilen liggande: övre halvan är baksidan (nål ${SCARF.side + 1}–${W}), nedre halvan framsidan (nål 1–${SCARF.side}). I filen står bilden på högkant med rad 1 överst${knit.backReads === "hold-up" ? "; baksidan är vänd så att den läses rätt bakifrån när halsduken hålls upp" : ""}. En bildpunkt är en maska – skala inte om bilden.</p>
</body></html>`;
}
