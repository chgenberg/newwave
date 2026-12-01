// Prov av PDF:erna till New Waves tryckeri (lib/nwg/pdf.ts): tryckfilen ska vara en enda sida som är exakt tryckets
// storlek, utan bakgrund och med vektorerna kvar; placeringsbilden ska visa plagget med trycket och måtten. Skriptet
// gör filerna, mäter dem och lägger exemplen i en mapp så att de går att titta på.
//
//   node node_modules/.bin/jiti scripts/nwg-pdf-prov.ts [utmapp] [plaggfoto.jpg]
//
// Finns poppler (pdftocairo, pdfimages) ritas sidorna dessutom om till bild, så att genomskinligheten och passningen
// kan mätas; annars hoppas de proven över och skriptet säger det.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import opentype from "opentype.js";
import sharp from "sharp";
import { harGenomskinligBakgrund, kontrolleraTryckPdf, pdfSida, placeringsPdf, stangPdfMotorn, tryckPdf } from "../lib/nwg/pdf";

const UT = process.argv[2] || "/private/tmp/claude-501/-Users-christophergenberg-Desktop-Newwave/39513f4a-549d-4ee3-b839-a769e42660d3/scratchpad/pdf-prov";
const FOTO = process.argv[3] || "/Users/christophergenberg/Desktop/NWG-blankplagg/3440010 UM Hoodie (OCS-RCS) Regular Fit Unisex/900 Black/fram.jpg";
const TYPSNITT = path.join(process.cwd(), "assets", "fonts", "wordmark", "anton.ttf");

let felaktiga = 0;
const rad = (ok: boolean, vad: string, detalj = "") => {
  if (!ok) felaktiga++;
  console.log(`${ok ? "  ok " : "  FEL"}  ${vad}${detalj ? ` – ${detalj}` : ""}`);
};
const rubrik = (s: string) => console.log(`\n${s}`);
const finns = (program: string) => {
  try {
    execFileSync("which", [program], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
};
const spara = (namn: string, data: Buffer) => {
  writeFileSync(path.join(UT, namn), data);
  return path.join(UT, namn);
};

// --- Provmotiven ----------------------------------------------------------------

const font = opentype.parse(new Uint8Array(readFileSync(TYPSNITT)).buffer);

/** Ett ordmärke som banor (texten är redan omgjord till kurvor), inpassat i en ruta på `w` × `h` enheter. */
function ordmarke(w: number, h: number, opts: { text?: string; bakgrund?: string; marke?: string; farg?: string } = {}): string {
  const text = opts.text ?? "LINGHEMS SK";
  const prov = font.getPath(text, 0, 0, 100).getBoundingBox();
  const luft = Math.min(w, h) * 0.08;
  const linje = h * 0.06;
  const skala = Math.min((w - 2 * luft) / (prov.x2 - prov.x1), (h - 2 * luft - 2 * linje) / (prov.y2 - prov.y1));
  const tw = (prov.x2 - prov.x1) * skala;
  const th = (prov.y2 - prov.y1) * skala;
  const x = (w - tw) / 2 - prov.x1 * skala;
  const y = (h - th - 2 * linje) / 2 - prov.y1 * skala;
  const d = font.getPath(text, x, y, 100 * skala).toPathData(3);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    opts.bakgrund ? `<rect width="${w}" height="${h}" fill="${opts.bakgrund}"/>` : "",
    `<path d="${d}" fill="${opts.farg ?? "#ffffff"}"/>`,
    `<rect x="${(w - tw) / 2}" y="${(h + th) / 2}" width="${tw}" height="${linje}" fill="#e2001a"/>`,
    opts.marke ? `<image xlink:href="${opts.marke}" x="${w - luft - h * 0.2}" y="${luft * 0.4}" width="${h * 0.2}" height="${h * 0.2}"/>` : "",
    `</svg>`,
  ].join("");
}

/** Ett litet klubbmärke som bild, till provet med inbäddad bild i SVG:n. */
const markePng = () =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><circle cx="120" cy="120" r="112" fill="#e2001a" stroke="#fff" stroke-width="12"/><path d="M70 130l35 35 68-80" fill="none" stroke="#fff" stroke-width="22"/></svg>`))
    .png()
    .toBuffer();

/** Motivet som bild i 300 dpi för ett tryck på `breddMm` × `hojdMm`. */
const somPng = (svg: string, breddMm: number, hojdMm: number) =>
  sharp(Buffer.from(svg), { density: 300 })
    .resize(Math.round((breddMm / 25.4) * 300), Math.round((hojdMm / 25.4) * 300), { fit: "fill" })
    .png()
    .toBuffer();

// --- Mätningarna ----------------------------------------------------------------

/** Vad PDF:en innehåller: inbäddade bilder, typsnitt och banoperatorer (m, l, c, re) i sidans uppackade innehåll. */
function innehall(pdf: Buffer) {
  const s = pdf.toString("latin1");
  let banor = 0;
  for (const m of s.matchAll(/\/Length (\d+)>> stream\n/g)) {
    const start = m.index + m[0].length;
    try {
      const text = inflateSync(pdf.subarray(start, start + Number(m[1]))).toString("latin1");
      if (/\bcm\b/.test(text)) banor += (text.match(/^[-\d. ]+ (?:m|l|c|re)$/gm) ?? []).length;
    } catch {
      // Inte en packad innehållsström (t.ex. ett typsnitt eller en bild).
    }
  }
  return { bilder: (s.match(/\/Subtype\s*\/Image/g) ?? []).length, typsnitt: (s.match(/\/Type\s*\/Font(?![A-Za-z])/g) ?? []).length, banor };
}

/** 254 dpi är tio bildpunkter per millimeter, så en sida i hela millimeter blir hela bildpunkter utan kantutjämning. */
const DPI = 254;

/** Sidan omritad till bild med genomskinlig botten (poppler), som rå RGBA. */
async function ritaOm(pdfFil: string, dpi = DPI) {
  const mal = pdfFil.replace(/\.pdf$/, `-${dpi}dpi`);
  execFileSync("pdftocairo", ["-png", "-transp", "-singlefile", "-r", String(dpi), pdfFil, mal], { stdio: "pipe" });
  const { data, info } = await sharp(`${mal}.png`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { fil: `${mal}.png`, data, w: info.width, h: info.height };
}

function alfa(bild: { data: Buffer; w: number; h: number }) {
  const a = (x: number, y: number) => bild.data[(y * bild.w + x) * 4 + 3];
  let tomma = 0;
  for (let i = 3; i < bild.data.length; i += 4) if (bild.data[i] === 0) tomma++;
  return { horn: [a(0, 0), a(bild.w - 1, 0), a(0, bild.h - 1), a(bild.w - 1, bild.h - 1)], tomma: tomma / (bild.w * bild.h) };
}

const avvikelse = (pdf: Buffer, breddMm: number, hojdMm: number) => {
  const s = pdfSida(pdf);
  return { ...s, storst: Math.max(Math.abs(s.breddMm - breddMm), Math.abs(s.hojdMm - hojdMm)) };
};
const mm = (v: number) => v.toFixed(3).replace(".", ",");

/** Korsreferenstabellen pekar på rätt ställe för varje objekt – den skrivs om när sidan skärs till. */
function tabellenStammer(pdf: Buffer): boolean {
  const s = pdf.toString("latin1");
  const vid = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(s)?.[1] ?? -1);
  if (!s.startsWith("xref", vid)) return false;
  const lagen = [...s.slice(vid, s.indexOf("trailer", vid)).matchAll(/(\d{10}) \d{5} n/g)].map((m) => Number(m[1]));
  return lagen.length > 3 && lagen.every((lage, i) => s.startsWith(`${i + 1} 0 obj`, lage));
}

async function main() {
  mkdirSync(UT, { recursive: true });
  const poppler = finns("pdftocairo");
  console.log(`Utmapp: ${UT}\nPoppler (pdftocairo): ${poppler ? "finns" : "saknas – proven som ritar om sidan till bild hoppas över"}`);

  // 1. SVG: ordmärke på 280 × 120 enheter → sida på 280 × 120 mm, fortfarande vektor.
  rubrik("1. Vektor: ordmärke 280 × 120 mm");
  const svg = ordmarke(280, 120);
  const t0 = performance.now();
  const vektor = await tryckPdf({ svg, breddMm: 280, hojdMm: 120 });
  console.log(`  första anropet (med webbläsarens start): ${Math.round(performance.now() - t0)} ms`);
  const vektorFil = spara("tryck-vektor-280x120.pdf", vektor);
  const a1 = avvikelse(vektor, 280, 120);
  rad(a1.sidor === 1 && a1.storst <= 0.2, "en sida på 280 × 120 mm", `${mm(a1.breddMm)} × ${mm(a1.hojdMm)} mm, ${a1.sidor} sida, avvikelse ${mm(a1.storst)} mm`);
  const k1 = kontrolleraTryckPdf(vektor, 280, 120);
  rad(k1.ok, "kontrolleraTryckPdf", k1.problem.join("; "));
  rad(tabellenStammer(vektor), "korsreferenstabellen stämmer efter att sidan skurits till");
  const i1 = innehall(vektor);
  rad(i1.bilder === 0 && i1.banor > 50, "vektorerna är kvar", `${i1.bilder} inbäddade bilder, ${i1.banor} banoperatorer i sidans innehåll, ${vektor.length} byte`);
  if (finns("pdfimages")) rad(execFileSync("pdfimages", ["-list", vektorFil]).toString().trim().split("\n").length <= 2, "pdfimages hittar ingen bild i filen");

  // 1b. SVG med inbäddat klubbmärke: banorna är vektor, märket den enda bilden.
  const medMarke = await tryckPdf({ svg: ordmarke(280, 120, { marke: `data:image/png;base64,${(await markePng()).toString("base64")}` }), breddMm: 280, hojdMm: 120 });
  spara("tryck-vektor-med-marke-280x120.pdf", medMarke);
  const i1b = innehall(medMarke);
  rad(i1b.bilder >= 1 && i1b.bilder <= 2 && i1b.banor > 50, "SVG med inbäddat märke: banor plus märket som bild", `${i1b.bilder} bildobjekt (bild + ev. alfamask), ${i1b.banor} banoperatorer`);

  // 2. PNG med alfa i udda storlek.
  rubrik("2. Bild: PNG med alfa, 91 × 44 mm");
  const png = await somPng(ordmarke(91, 44), 91, 44);
  const pmeta = await sharp(png).metadata();
  const bild = await tryckPdf({ png, breddMm: 91, hojdMm: 44 });
  const bildFil = spara("tryck-bild-91x44.pdf", bild);
  const a2 = avvikelse(bild, 91, 44);
  rad(a2.sidor === 1 && a2.storst <= 0.2, "en sida på 91 × 44 mm", `${mm(a2.breddMm)} × ${mm(a2.hojdMm)} mm, ${a2.sidor} sida, avvikelse ${mm(a2.storst)} mm`);
  const k2 = kontrolleraTryckPdf(bild, 91, 44);
  rad(k2.ok, "kontrolleraTryckPdf", k2.problem.join("; "));
  if (finns("pdfimages")) {
    const lista = execFileSync("pdfimages", ["-list", bildFil]).toString();
    const hel = lista.split("\n").some((l) => /\bimage\b/.test(l) && new RegExp(`\\b${pmeta.width}\\s+${pmeta.height}\\b`).test(l));
    rad(hel && /\bsmask\b/.test(lista), `bilden ligger i filen i sin egen upplösning (${pmeta.width} × ${pmeta.height}) med alfamask`, lista.trim().split("\n").slice(2).join(" | ").replace(/\s+/g, " "));
  }

  // 3. Många storlekar, omväxlande vektor och bild: alltid en sida, och hur mycket måtten som mest avviker.
  rubrik("3. Tjugo storlekar från 40 × 20 till 320 × 400 mm");
  const storlekar: [number, number][] = [
    [40, 20], [45.5, 30.2], [60, 60], [75.3, 25.1], [90.5, 43.7], [91, 44], [100, 100], [110.7, 62.3], [125, 38.5], [133.3, 77.7],
    [150, 200], [180.2, 90.1], [200, 50], [210, 297], [225.5, 300.4], [250, 100], [280, 120], [297.3, 210.9], [300, 350.5], [320, 400],
  ];
  let varst = { storst: 0, vid: "" };
  let enSida = true;
  for (const [i, [w, h]] of storlekar.entries()) {
    const motiv = ordmarke(w, h, { text: "IFK" });
    const pdf = await tryckPdf(i % 2 ? { png: await somPng(motiv, Math.min(w, 120), (Math.min(w, 120) * h) / w), breddMm: w, hojdMm: h } : { svg: motiv, breddMm: w, hojdMm: h });
    const a = avvikelse(pdf, w, h);
    if (a.sidor !== 1) enSida = false;
    if (a.storst > varst.storst) varst = { storst: a.storst, vid: `${w} × ${h} mm` };
    if (!kontrolleraTryckPdf(pdf, w, h).ok || !tabellenStammer(pdf)) rad(false, `kontrolleraTryckPdf och korsreferenser ${w} × ${h}`);
  }
  rad(enSida, "alltid exakt en sida");
  rad(varst.storst <= 0.3, "måtten inom 0,3 mm", `största avvikelsen ${mm(varst.storst)} mm (${varst.vid})`);

  // 4. Genomskinlighet och passning: sidan ritas om till bild och jämförs med motivet ritat direkt.
  rubrik("4. Genomskinlig bakgrund och passning");
  if (poppler) {
    const utan = await ritaOm(vektorFil);
    const au = alfa(utan);
    rad(au.horn.every((v) => v === 0) && au.tomma > 0.5, "tryckfilen har ingen målad bakgrund", `hörnens alfa ${au.horn.join(", ")}; ${Math.round(au.tomma * 100)} % av sidan helt genomskinlig`);
    const maladFil = spara("jamforelse-malad-bakgrund-280x120.pdf", await tryckPdf({ svg: ordmarke(280, 120, { bakgrund: "#ffffff" }), breddMm: 280, hojdMm: 120 }));
    const med = await ritaOm(maladFil);
    const am = alfa(med);
    rad(am.horn.every((v) => v === 255) && am.tomma < 0.001, "jämförelsen med målad bakgrund syns som täckande i samma mätning", `hörnens alfa ${am.horn.join(", ")}; ${(am.tomma * 100).toFixed(2)} % genomskinligt – den målade ytan når alltså ända ut i sidans kanter`);
    const bildOm = alfa(await ritaOm(bildFil));
    rad(bildOm.horn.every((v) => v === 0) && bildOm.tomma > 0.3, "PNG-tryckfilen har ingen målad bakgrund", `hörnens alfa ${bildOm.horn.join(", ")}; ${Math.round(bildOm.tomma * 100)} % genomskinligt`);

    // Passningen: samma motiv ritat direkt av sharp i samma storlek ska ligga på samma bildpunkter.
    const direkt = await sharp(Buffer.from(svg), { density: DPI }).resize(utan.w, utan.h, { fit: "fill" }).ensureAlpha().raw().toBuffer();
    let skillnad = 0;
    let olika = 0;
    for (let i = 3; i < direkt.length; i += 4) {
      const d = Math.abs(direkt[i] - utan.data[i]);
      skillnad += d;
      if (d > 96) olika++;
    }
    const pixlar = utan.w * utan.h;
    rad(utan.w === 2800 && utan.h === 1200 && olika / pixlar < 0.002, "motivet ligger i skala 1:1 och fyller sidan", `omritad sida ${utan.w} × ${utan.h} px vid ${DPI} dpi (väntat 2800 × 1200); ${((olika / pixlar) * 100).toFixed(3)} % av bildpunkterna skiljer sig tydligt från motivet ritat direkt, medelskillnad i alfa ${(skillnad / pixlar).toFixed(2)} av 255`);

    // En besvärlig SVG: XML-huvud, DOCTYPE och kommentar före roten, enkla citattecken, ingen viewBox, mått i mm
    // och en egen stil på roten som försöker sätta både bakgrund och storlek. Den ska ändå hamna rätt, utan bakgrund.
    const px = (v: number) => (v * 96) / 25.4;
    const krangel = `<?xml version='1.0'?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- prov -->\n<svg xmlns='http://www.w3.org/2000/svg' width='90.5mm' height='43.7mm' style='background:#fff;width:50px' preserveAspectRatio='none'><style>svg{background:#0f0}</style><rect x='0' y='0' width='${px(30)}' height='${px(43.7)}' fill='#e2001a'/><rect x='${px(80.5)}' y='${px(33.7)}' width='${px(10)}' height='${px(10)}' fill='#111'/></svg>`;
    const krangelPdf = await tryckPdf({ svg: krangel, breddMm: 90.5, hojdMm: 43.7 });
    const kr = await ritaOm(spara("tryck-besvarlig-svg-90,5x43,7.pdf", krangelPdf));
    const a = (x: number, y: number) => kr.data[(y * kr.w + x) * 4 + 3];
    const ak = avvikelse(krangelPdf, 90.5, 43.7);
    // Väntat vid tio bildpunkter per mm: röd ruta i x 0–300 över hela höjden, svart ruta i nedre högra hörnet, tomt däremellan.
    rad(ak.sidor === 1 && ak.storst < 0.01 && kr.w === 905 && kr.h === 437 && a(1, 1) === 255 && a(298, 435) === 255 && a(302, 200) === 0 && a(903, 1) === 0 && a(903, 435) === 255 && a(803, 335) === 0 && a(807, 339) === 255, "besvärlig SVG (DOCTYPE, mått i mm utan viewBox, egen stil på roten) hamnar rätt och utan bakgrund", `${mm(ak.breddMm)} × ${mm(ak.hojdMm)} mm, omritad ${kr.w} × ${kr.h} px`);
  } else console.log("  pdftocairo saknas: sidan har inte ritats om. Det som kontrollerats i stället är att sidans innehåll inte börjar med en fylld ruta.");

  // 5. Fel proportioner stoppas; täckande bild har ingen genomskinlig bakgrund.
  rubrik("5. Proportioner och genomskinlighet i motivet");
  for (const [vad, motiv] of [["svg", { svg }], ["png", { png }]] as const) {
    const besked = await tryckPdf({ ...motiv, breddMm: 280, hojdMm: 150 }).then(
      () => null,
      (e: Error) => e.message,
    );
    rad(besked !== null, `fel proportioner stoppas (${vad})`, besked ?? "inget fel kastades");
  }
  const nastan = await tryckPdf({ svg, breddMm: 280, hojdMm: 120.9 }).then(
    () => true,
    () => false,
  );
  rad(nastan, "under en procents skillnad släpps igenom (280 × 120,9 mm)");
  const tackande = await sharp(png).flatten({ background: "#ffffff" }).png().toBuffer();
  rad((await harGenomskinligBakgrund({ png: tackande })) === false, "täckande PNG (vit ruta bakom märket) → false");
  rad((await harGenomskinligBakgrund({ png })) === true, "PNG med alfa → true");
  rad((await harGenomskinligBakgrund({ svg })) === true, "SVG utan bakgrund → true");
  rad((await harGenomskinligBakgrund({ svg: ordmarke(280, 120, { bakgrund: "#fff" }) })) === false, "SVG med målad bakgrund → false");
  // Beskuret tätt fyller bokstäverna själva hörnen (L:et till vänster, K:et till höger) – det är ändå ingen bakgrund.
  const tatt = await sharp(await somPng(ordmarke(280, 120, { farg: "#111111" }), 280, 120)).trim({ threshold: 1 }).png().toBuffer();
  rad((await harGenomskinligBakgrund({ png: tatt })) === true, "ordmärket beskuret tätt intill bokstäverna → true");
  const tattVit = await sharp(tatt).flatten({ background: "#ffffff" }).png().toBuffer();
  rad((await harGenomskinligBakgrund({ png: tattVit })) === false, "samma beskurna ordmärke på vit ruta → false");

  // 6. Placeringsbilden på ett riktigt plaggfoto.
  rubrik("6. Placeringsbilden");
  if (existsSync(FOTO)) {
    const foto = await sharp(FOTO).resize({ height: 1500 }).jpeg({ quality: 90 }).toBuffer();
    const tryck = await somPng(ordmarke(280, 146), 280, 146);
    const placering = await placeringsPdf({
      foto,
      tryck,
      ruta: { x: 0.36, y: 0.47, w: 0.28, h: 0.11 },
      breddCm: 28,
      hojdCm: 14.6,
      rubrik: "Linghems SK · UM Hoodie Regular Fit · Black",
      rader: ["Yta: mitt på bröstet", "Teknik: transfer", "Plagg: 3440010, färg 900"],
      avstand: { franOverkantCm: 12.5, franMittenCm: 0 },
    });
    const fil = spara("placering-hoodie.pdf", placering);
    const s = pdfSida(placering);
    rad(s.sidor === 1 && Math.abs(s.breddMm - 210) < 0.5 && Math.abs(s.hojdMm - 297) < 0.5, "en A4-sida", `${mm(s.breddMm)} × ${mm(s.hojdMm)} mm, ${s.sidor} sida, ${Math.round(placering.length / 1024)} kB`);
    if (finns("pdftoppm")) {
      execFileSync("pdftoppm", ["-png", "-r", "110", "-singlefile", fil, fil.replace(/\.pdf$/, "")]);
      console.log(`  bild av sidan: ${fil.replace(/\.pdf$/, ".png")}`);
    }
  } else rad(false, "plaggfotot saknas", FOTO);

  // 7. Tid: tjugo tryckfiler i följd med den delade webbläsaren.
  rubrik("7. Tid");
  const t1 = performance.now();
  for (let i = 0; i < 20; i++) await tryckPdf({ svg, breddMm: 280, hojdMm: 120 });
  const iFoljd = performance.now() - t1;
  const t2 = performance.now();
  await Promise.all(Array.from({ length: 20 }, () => tryckPdf({ svg, breddMm: 280, hojdMm: 120 })));
  const samtidigt = performance.now() - t2;
  console.log(`  20 tryckfiler i följd: ${Math.round(iFoljd)} ms (${Math.round(iFoljd / 20)} ms per fil); 20 på en gång: ${Math.round(samtidigt)} ms`);

  await stangPdfMotorn();
  console.log(felaktiga ? `\n${felaktiga} prov gick fel.` : "\nAlla prov gick igenom.");
  process.exitCode = felaktiga ? 1 : 0;
}

main().catch(async (e) => {
  console.error(e);
  await stangPdfMotorn();
  process.exit(1);
});
