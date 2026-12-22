import { dovPa, pa, scenen } from "./farg";
import { bredd, delaText, korta, passa, radbryt } from "./matt";
import { designnamnet, type Dokumentsida, type Dokumentslag, type Innehall } from "./sidor";
import { saljTexter } from "./texter";
import type { Vara } from "./underlag";
import { type BildDel, type Bildkalla, type Del, FORMAT, type RutDel, type Sidformat, type TextDel, type Yta } from "./yta";

/**
 * Hur säljmaterialet ser ut: innehållet (./sidor.ts) på sidor i 16:9 eller A4 (./yta.ts). Stora bilder, lugn typografi
 * och klubbens starkaste färg på en yta per sida. Varje text mäts innan den läggs ut (./matt.ts), så att långa klubbnamn
 * blir mindre och långa listor fler sidor. Produktbilderna beskärs aldrig. Rena funktioner.
 */

const SVART = "#111111";
const DOV = "#6F6B63";
const BOTTEN = "#F4F3EF";
const LINJE = "#DEDBD3";
const VIT = "#FFFFFF";

type Smatt = Partial<Omit<TextDel, "t" | "x" | "y" | "w" | "h" | "stycken" | "storlek">>;
const text = (x: number, y: number, w: number, h: number, t: string | TextDel["stycken"], storlek: number, o: Smatt = {}): TextDel => ({ t: "text", x, y, w, h, stycken: typeof t === "string" ? [{ t }] : t, storlek, farg: SVART, ...o });
const ruta = (x: number, y: number, w: number, h: number, farg: string, o: Partial<RutDel> = {}): RutDel => ({ t: "ruta", x, y, w, h, farg, ...o });
const bild = (x: number, y: number, w: number, h: number, kalla: Bildkalla, alt: string, o: Partial<BildDel> = {}): BildDel => ({ t: "bild", x, y, w, h, kalla, alt, ...o });

/** Den lilla raden över rubriken. */
const oga = (x: number, y: number, w: number, t: string, farg = DOV) => text(x, y, w, 18, korta(t.toLocaleUpperCase("sv-SE"), w, 12, 1, { fet: true, sparr: 0.14 }), 12, { farg, fet: true, sparr: 0.14 });

/** Rubriken så stor som får plats. Ger också höjden, så att det under kan läggas tätt. */
function rubrik(x: number, y: number, w: number, t: string, o: { max: number; min: number; rader: number; farg?: string }): { del: TextDel; h: number } {
  const satt = { w, max: o.max, min: o.min, fet: true, sparr: -0.03 };
  const p0 = passa(t, { ...satt, rader: o.rader });
  // Ett ensamt ord på sista raden ser ut som ett misstag: hellre en rad mindre när den blir nästan lika stor.
  const p1 = p0.rader.length > 1 ? passa(t, { ...satt, rader: p0.rader.length - 1 }) : p0;
  const p = p1.text === t && p1.storlek >= p0.storlek * 0.74 ? p1 : p0;
  const h = Math.ceil(p.rader.length * p.storlek * 1.06) + 2;
  return { del: text(x, y, w, h, p.text, p.storlek, { fet: true, sparr: -0.03, rad: 1.06, rubrik: true, farg: o.farg ?? SVART }), h };
}

/** Märket på en vit platta: ett mörkt märke syns då också på klubbens mörka färg. */
const platta = (x: number, y: number, s: number, m: Bildkalla | null, alt: string): Del[] => (m ? [ruta(x, y, s, s, VIT, { radie: s * 0.2 }), bild(x + s * 0.14, y + s * 0.14, s * 0.72, s * 0.72, m, alt)] : []);
const qr = (x: number, y: number, s: number, lank: string): Del[] => [ruta(x, y, s, s, VIT, { radie: s * 0.1 }), bild(x + s * 0.1, y + s * 0.1, s * 0.8, s * 0.8, { k: "qr", text: lank }, lank)];
const adress = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
/** Adressen när den är kort nog att skriva av; annars räcker QR-koden, och länken i texten. */
const kortAdress = (url: string, w: number, storlek: number) => (bredd(adress(url), storlek) <= w ? adress(url) : null);

const h = (rader: string[], storlek: number, rad: number) => Math.ceil(rader.length * storlek * rad);
const delat = <T>(lista: T[], n: number): T[][] => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

type Ctx = { slag: Dokumentslag; /** Sidnumret som ett innehåll börjar på, för innehållsförteckningen. */ start?: Map<string, number>; bestall?: Extract<Dokumentsida, { slag: "bestall" }> };
type Utkast = Omit<Yta, "sida" | "format" | "sprak">;

const punkterna = (rader: string[], efter = 8): TextDel["stycken"] => rader.map((t) => ({ t, punkt: true, efter }));

// ── 16:9 ────────────────────────────────────────────────────────────────────

const B = FORMAT.bred;
const M = 72;

/** Rubriken till vänster och en uppgift till höger, överst på en sida i 16:9. */
function topp(s: Innehall, hoger = ""): { delar: Del[]; y: number } {
  const w = B.w - M * 2;
  const hw = hoger ? bredd(hoger, 15) + 8 : 0;
  const r = rubrik(M, 60, w - (hw ? hw + 40 : 0), s.rubrik, { max: 42, min: 24, rader: 2 });
  return { delar: [...(s.rubrik ? [r.del] : []), ...(hoger ? [text(B.w - M - hw, 60, hw, 44, hoger, 15, { farg: DOV, just: "h", lodrat: "n" })] : [])], y: 60 + (s.rubrik ? r.h : 0) + 28 };
}

function omslagBred(s: Extract<Innehall, { slag: "omslag" }>): Utkast {
  if (s.marken.length) {
    const kol = s.marken.length > 12 ? 6 : 4;
    const storlek = kol === 6 ? 84 : 124;
    const x0 = B.w - M - (kol * storlek + (kol - 1) * 16);
    const r = rubrik(M, 0, x0 - M * 2, s.rubrik, { max: 68, min: 32, rader: 4, farg: VIT });
    const rader = Math.ceil(s.marken.length / kol);
    const y0 = (B.h - (rader * storlek + (rader - 1) * 16)) / 2;
    return { bakgrund: SVART, namn: s.rubrik, delar: [oga(M, M, 460, s.oga, dovPa(SVART)), { ...r.del, y: 588 - r.h }, text(M, 612, x0 - M * 2, 44, s.rad, 15, { farg: dovPa(SVART) }), ...s.marken.flatMap((m, i) => platta(x0 + (i % kol) * (storlek + 16), y0 + Math.floor(i / kol) * (storlek + 16), storlek, m, ""))] };
  }
  const { scen, accent } = scenen(s.farger);
  const panel = 568;
  const w = panel - 64 * 2;
  const r = rubrik(64, 0, w, s.rubrik, { max: 58, min: 28, rader: 5, farg: pa(scen) });
  const rad = radbryt(s.rad, w, 15).slice(0, 2);
  const y = B.h - 64 - h(rad, 15, 1.45) - 22;
  const bildH = s.under ? B.h - 34 : B.h;
  return {
    bakgrund: VIT,
    namn: s.rubrik,
    delar: [
      ruta(0, 0, panel, B.h, scen),
      ruta(panel, 0, 8, B.h, accent),
      ...platta(64, 64, 96, s.marke, s.klubb),
      oga(64, y - r.h - 34, w, s.oga, dovPa(scen)),
      { ...r.del, y: y - r.h },
      text(64, y + 22, w, h(rad, 15, 1.45), rad.join(" "), 15, { farg: dovPa(scen), rad: 1.45 }),
      ...(s.bild ? [s.bildfyller ? bild(panel + 8, 0, B.w - panel - 8, bildH, s.bild, s.alt, { fyll: "fyll" }) : bild(panel + 40, 44, B.w - panel - 72, B.h - 88, s.bild, s.alt)] : []),
      ...(s.under ? [text(panel + 24, bildH, B.w - panel - 48, 34, s.under, 12, { farg: DOV, lodrat: "m" })] : []),
    ],
  };
}

function klubbBred(s: Extract<Innehall, { slag: "klubb" }>): Utkast {
  const { scen, accent } = scenen(s.farger);
  const x = 712;
  const w = B.w - x - M;
  const r = rubrik(x, 0, w, s.rubrik, { max: 56, min: 28, rader: 4, farg: pa(scen) });
  const y = 340 - r.h / 2;
  return {
    bakgrund: VIT,
    namn: s.rubrik,
    delar: [
      ...(s.bild ? [bild(40, 40, 560, 640, s.bild, s.alt)] : []),
      ruta(648, 0, B.w - 648, B.h, scen),
      ruta(640, 0, 8, B.h, accent),
      ...platta(x, 64, 96, s.marke, s.klubb),
      { ...r.del, y },
      text(x, y + r.h + 12, w, 26, korta(s.text || s.rad, w, 17, 1), 17, { farg: dovPa(scen) }),
      ...(s.lank ? [...qr(x, B.h - 64 - 112, 112, s.lank), text(x + 132, B.h - 64 - 112, w - 132, 112, kortAdress(s.lank, w - 132, 14) ?? "", 14, { farg: pa(scen), lodrat: "m", lank: s.lank })] : []),
    ],
  };
}

/** Idén. En text som inte får plats i läsbar storlek fortsätter på nästa sida, så att allt som någon skrivit är med. */
function ideBred(s: Extract<Innehall, { slag: "ide" }>): Utkast[] {
  const { scen, accent } = scenen(s.farger);
  const w = 520;
  const r = rubrik(M, 100, w, s.rubrik, { max: 52, min: 28, rader: 2 });
  const y0 = 100 + r.h + 26;
  const slut = B.h - M;
  const punkter = s.punkter.slice(0, 5);
  const punktH = (z: number) => (punkter.length ? 24 + punkter.reduce((n, p) => n + h(radbryt(p, w - 20, z * 0.86), z * 0.86, 1.4) + 8, 0) : 0);
  const textH = (t: string, z: number) => h(radbryt(t, w, z), z, 1.5);
  let storlek = 21;
  while (storlek > 15 && y0 + textH(s.text, storlek) + punktH(storlek) > slut) storlek -= 1;
  const rader = (y: number, z = storlek) => Math.floor((slut - y) / (z * 1.5));
  const fortsatt = M + 40;
  const bitar = y0 + textH(s.text, storlek) + punktH(storlek) > slut ? delaText(s.text, w, storlek, rader(fortsatt), rader(y0)) : [s.text];
  const sista = bitar.at(-1) ?? "";
  // Punkterna står efter texten: får de inte plats där blir de en egen sida.
  if (punkter.length && (bitar.length > 1 ? fortsatt : y0) + textH(sista, storlek) + punktH(storlek) > slut) bitar.push("");
  // Klubbens färger, i hela sidans höjd: den starkaste är bredast.
  const farger = [scen, accent, ...s.farger.filter((f) => f !== scen && f !== accent)].slice(0, 4);
  const x0 = 672;
  const del = (B.w - x0) / (farger.length + 1);
  let x = x0;
  const falt = farger.map((f, i) => {
    const bw = i === 0 ? del * 2 : del;
    const d = ruta(x, 0, Math.min(bw + 1, B.w - x), B.h, f, f.toUpperCase() === VIT ? { kant: LINJE } : {});
    x += bw;
    return d;
  });
  return bitar.map((bit, i) => {
    const y = i ? fortsatt : y0;
    const th = bit ? textH(bit, storlek) : 0;
    const py = y + th + (bit ? 24 : 0);
    return {
      bakgrund: VIT,
      namn: s.rubrik,
      delar: [
        ...(i ? [] : [r.del]),
        ...(bit ? [text(M, y, w, th + 6, bit, storlek, { rad: 1.5 })] : []),
        ...(punkter.length && i === bitar.length - 1 ? [text(M, py, w, slut - py, punkterna(punkter), storlek * 0.86, { farg: DOV, rad: 1.4 })] : []),
        ...falt,
        ...platta(x0 + (B.w - x0) / 2 - 104, B.h / 2 - 104, 208, s.marke, s.klubb),
      ],
    };
  });
}

/** De andra produkterna med samma namn och färg. */
const lika = (v: Vara, varor: Vara[]) => varor.filter((x) => x.id !== v.id && x.titel === v.titel && x.farg === v.farg);
/** Designen, när den skiljer produkten från en annan med samma namn och färg. */
export const designen = (v: Vara, varor: Vara[]) => (lika(v, varor).some((x) => x.designId !== v.designId) ? (designnamnet(v.design) ?? "") : "");
/** Det som skiljer produkten från en annan med samma namn och färg: designen, annars artikelnumret. */
const skillnad = (v: Vara, varor: Vara[]) => designen(v, varor) || (lika(v, varor).length ? (v.artikelnr ?? "") : "");
const namnet = (v: Vara, varor: Vara[]) => [v.titel, designen(v, varor)].filter(Boolean).join(" · ");

function produkterBred(s: Extract<Innehall, { slag: "produkter" }>): Utkast[] {
  // Produkterna fördelas jämnt över sidorna: tio blir fem och fem, inte åtta och två.
  const n = s.varor.length;
  const perSida = n <= 4 ? 4 : Math.ceil(n / Math.ceil(n / 8));
  const delar = delat(s.varor, perSida);
  return delar.map((varor, nr) => {
    const t = topp(s, [s.prisnot, delar.length > 1 ? `${nr + 1}/${delar.length}` : ""].filter(Boolean).join(" · "));
    const ut = [...t.delar];
    let y = t.y;
    if (s.text && nr === 0) {
      let z = 17;
      while (z > 13 && radbryt(s.text, B.w - M * 2, z).length > 3) z -= 1;
      const t_ = korta(s.text, B.w - M * 2, z, 8);
      const th = h(radbryt(t_, B.w - M * 2, z), z, 1.4);
      ut.push(text(M, y - 12, B.w - M * 2, th, t_, z, { farg: DOV, rad: 1.4 }));
      y += th + 6;
    }
    // Fem eller sex produkter står tre i bredd, så att raderna blir jämna.
    const kol = n <= 4 ? Math.max(varor.length, 2) : perSida <= 6 ? 3 : 4;
    const gap = 20;
    const rader = n <= 4 ? 1 : 2;
    const w = Math.min((B.w - M * 2 - gap * (kol - 1)) / kol, 460);
    const hojd = (B.h - 56 - y - gap * (rader - 1)) / rader;
    const x0 = M;
    varor.forEach((v, i) => {
      const [x, yy] = [x0 + (i % kol) * (w + gap), y + Math.floor(i / kol) * (hojd + gap)];
      const fot = rader === 1 ? 92 : 62;
      ut.push(ruta(x, yy, w, hojd, botten(v), { radie: 16 }));
      if (v.bild) ut.push(bild(x + 14, yy + 12, w - 28, hojd - fot - 14, v.bild, v.titel));
      const z = rader === 1 ? 17 : 14;
      const namn = korta(v.titel, w - 32, z, rader === 1 ? 2 : 1, { fet: true });
      ut.push(text(x + 16, yy + hojd - fot, w - 32, fot - 14, [{ t: namn, fet: true, efter: 2 }, { t: korta([v.pris ?? v.farg, skillnad(v, s.varor)].filter(Boolean).join(" · "), w - 32, z - 1, 1), farg: DOV, storlek: z - 1 }], z, { rad: 1.3 }));
    });
    return { bakgrund: BOTTEN, namn: s.rubrik, delar: ut };
  });
}

/** Uppgifterna om produkten, som rader med namn och värde. */
const fakta = (v: Vara, sprak: Innehall["sprak"]): [string, string][] => {
  const t = saljTexter(sprak);
  return (
    [
      [t.artikelnr, v.artikelnr],
      [t.farg, v.farg],
      [t.storlekar, v.storlekar],
      [t.tryck, v.tryck],
      [t.tillval, v.tillval],
      [t.minstaAntal, v.minst > 1 ? t.st(v.minst) : undefined],
    ] as [string, string | undefined][]
  ).filter((r): r is [string, string] => Boolean(r[1]));
};

function produktBred(s: Extract<Innehall, { slag: "produkt" }>): Utkast {
  const { vara: v } = s;
  const t = saljTexter(s.sprak);
  const x = 716;
  const w = B.w - x - M;
  const r = rubrik(x, 100, w, s.rubrik, { max: 42, min: 24, rader: 3 });
  const rader = fakta(v, s.sprak);
  const prisH = v.pris ? 76 : 0;
  const punkter = s.text.split("\n").map((p) => p.trim()).filter(Boolean);
  let z = 18;
  const hojd = (st: number, lista: string[]) => lista.reduce((n, p) => n + h(radbryt(p, w - 22, st), st, 1.4) + 8, 0);
  // Texten blir mindre när den är lång, och sedan uppgifterna tätare. Det som ändå inte får plats kortas så att det syns.
  let radH = 38;
  let y0 = 0;
  let plats = 0;
  const matt = () => {
    y0 = B.h - M - prisH - rader.length * radH;
    plats = y0 - 24 - (100 + r.h + 18);
  };
  matt();
  while (z > 13 && hojd(z, punkter) > plats) z -= 1;
  if (hojd(z, punkter) > plats) {
    radH = 30;
    matt();
  }
  const visade: string[] = [];
  for (const p of punkter) {
    if (hojd(z, [...visade, p]) <= plats) {
      visade.push(p);
      continue;
    }
    const kvar = Math.floor((plats - hojd(z, visade) - 8) / (z * 1.4));
    if (kvar >= 1) visade.push(korta(`${p} …`, w - 22, z, kvar).replace(/ ?…+$/, "…"));
    else if (visade.length) visade.push(visade.pop()!.replace(/[\s,.;:–-]*$/, "…"));
    break;
  }
  return {
    bakgrund: BOTTEN,
    namn: s.rubrik,
    delar: [
      ruta(M, M, 576, 576, VIT, { radie: 24 }),
      ...(v.bild ? [bild(M + 24, M + 24, 528, 528, v.bild, v.titel)] : []),
      oga(x, 74, w, [t.kategori[v.kategori], designnamnet(v.design)].filter(Boolean).join(" · ")),
      r.del,
      ...(visade.length ? [text(x, 100 + r.h + 18, w, plats, punkter.length > 1 ? punkterna(visade) : visade.map((p) => ({ t: p })), z, { rad: 1.4 })] : []),
      ...rader.flatMap(([namn, varde], i): Del[] => [
        ruta(x, y0 + i * radH, w, 1, LINJE),
        text(x, y0 + i * radH, 150, radH, namn, 14, { farg: DOV, lodrat: "m" }),
        text(x + 150, y0 + i * radH, w - 150, radH, korta(varde, w - 150, 14, 1, { fet: true }), 14, { fet: true, just: "h", lodrat: "m" }),
      ]),
      ...(v.pris ? [ruta(x, B.h - M - prisH, w, 1, LINJE), text(x, B.h - M - 58, w, 58, [{ t: v.pris, fet: true, storlek: 38 }], 38, { lodrat: "n", rad: 1.1, sparr: -0.03 }), text(x, B.h - M - 58, w, 50, [t.perStyck.replace("/ ", ""), s.prisnot].filter(Boolean).join(" · "), 14, { farg: DOV, just: "h", lodrat: "n" })] : []),
    ],
  };
}

function bildBred(s: Extract<Innehall, { slag: "bild" }>): Utkast {
  const [b] = s.bilder;
  const ord = [s.rubrik, s.text].filter(Boolean);
  if (b.liggande) {
    const r = passa(s.rubrik || s.text, { w: 620, max: 28, min: 16, rader: 2, fet: true });
    const extra = s.rubrik && s.text ? radbryt(s.text, 620, 15).slice(0, 3) : [];
    const hh = r.rader.length * r.storlek * 1.2 + (extra.length ? h(extra, 15, 1.4) + 6 : 0) + 40;
    const ww = Math.min(676, Math.max(...r.rader.map((x) => bredd(x, r.storlek, { fet: true })), ...extra.map((x) => bredd(x, 15))) + 60);
    return {
      bakgrund: VIT,
      namn: s.rubrik || s.klubb,
      delar: [bild(0, 0, B.w, b.under ? B.h - 36 : B.h, b.kalla, b.alt, { fyll: "fyll" }), ...(ord.length ? [ruta(40, B.h - 40 - hh, ww, hh, VIT, { radie: 16 }), text(68, B.h - 40 - hh + 20, ww - 52, hh - 40, [{ t: r.text, fet: true, efter: 6 }, ...(extra.length ? [{ t: extra.join(" "), storlek: 15, farg: DOV }] : [])], r.storlek, { rad: 1.2, ...(s.rubrik ? {} : {}) })] : []), ...(b.under ? [text(40, B.h - 36, 600, 36, b.under, 12, { farg: DOV, lodrat: "m" })] : [])],
    };
  }
  const t = topp(s);
  const y = s.rubrik ? t.y : 48;
  const hojd = B.h - y - (b.under ? 64 : 48);
  const w = Math.min(hojd * (2 / 3), (B.w - M * 2 - 48) / 3);
  const total = s.bilder.length * w + (s.bilder.length - 1) * 24;
  const x0 = (B.w - total) / 2;
  return { bakgrund: BOTTEN, namn: s.rubrik || s.klubb, delar: [...(s.rubrik ? t.delar : []), ...s.bilder.map((x, i) => bild(x0 + i * (w + 24), y, w, hojd, x.kalla, x.alt)), ...(b.under ? [text(x0, B.h - 56, total, 24, b.under, 12, { farg: DOV })] : [])] };
}

const rad1 = (t: string | undefined, w: number, z: number, fet = false) => (t ? korta(t, w - 16, z, 1, { fet }) : "–");

function tabellBred(s: Extract<Innehall, { slag: "detaljer" | "priser" }>): Utkast[] {
  const t = saljTexter(s.sprak);
  const priser = s.slag === "priser";
  // Tillvalet får en egen kolumn när någon av produkterna har det: bara de första har egna sidor.
  const tillval = !priser && s.varor.some((v) => v.tillval);
  const kol = priser ? [{ w: 516 }, { w: 200 }, { w: 180 }, { w: 240, just: "h" as const }] : tillval ? [{ w: 281 }, { w: 122 }, { w: 131 }, { w: 114 }, { w: 300 }, { w: 188 }] : [{ w: 356 }, { w: 150 }, { w: 170 }, { w: 130 }, { w: 330 }];
  const huvud = priser ? [t.produkt, t.artikelnr, t.minstaAntal, t.pris] : [t.produkt, t.artikelnr, t.farg, t.storlekar, t.tryck, ...(tillval ? [t.tillval] : [])];
  const delar = delat(s.varor, 10);
  return delar.map((varor, nr) => {
    const topp_ = topp(s, [priser ? s.prisnot : "", delar.length > 1 ? `${nr + 1}/${delar.length}` : ""].filter(Boolean).join(" · "));
    const rader = varor.map((v) => (priser ? [namnet(v, s.varor), v.artikelnr, t.st(v.minst), v.pris ?? "–"] : [namnet(v, s.varor), v.artikelnr, v.farg, v.storlekar, v.tryck, ...(tillval ? [v.tillval] : [])]).map((c, i) => rad1(c ?? undefined, kol[i].w, 15, i === 0 || kol[i].just === "h")));
    return { bakgrund: VIT, namn: s.rubrik, delar: [...topp_.delar, { t: "tabell", x: M, y: topp_.y, w: B.w - M * 2, h: 48 * (rader.length + 1), kolumner: kol, huvud, rader, radh: 48, storlek: 15, farg: SVART, dov: DOV, linje: LINJE }] };
  });
}

function innehallBred(s: Extract<Innehall, { slag: "innehall" }>, ctx: Ctx): Utkast[] {
  return delat(s.rader, 18).map((rader) => {
    const t = topp(s);
    const kw = (B.w - M * 2 - 64) / 2;
    return {
      bakgrund: VIT,
      namn: s.rubrik,
      delar: [
        ...t.delar,
        ...rader.flatMap((r, i): Del[] => {
          const [x, y] = [M + Math.floor(i / 9) * (kw + 64), t.y + (i % 9) * 56];
          return [ruta(x, y + 55, kw, 1, LINJE), ...(r.marke ? [bild(x, y + 10, 36, 36, r.marke, "")] : [ruta(x, y + 10, 36, 36, scenen(r.farger).scen, { radie: 8 })]), text(x + 52, y, kw - 170, 56, korta(r.namn, kw - 170, 18, 1, { fet: true }), 18, { fet: true, lodrat: "m" }), text(x + kw - 160, y, 160, 56, [r.rad, ctx.start?.get(r.mal)].filter(Boolean).join("  ·  "), 14, { farg: DOV, just: "h", lodrat: "m" })];
        }),
      ],
    };
  });
}

/** Stegen i beställningen, högst `max`: skriver någon fler hör resten till det sista, så att inget försvinner. */
function stegen(s: Extract<Innehall, { slag: "bestall" }>, max: number): string[] {
  const alla = s.text ? s.text.split("\n").map((p) => p.trim()).filter(Boolean) : s.steg;
  return alla.length > max ? [...alla.slice(0, max - 1), alla.slice(max - 1).join(" ")] : alla;
}

const kontaktrader = (k: { namn: string; epost: string; telefon: string }) => [k.namn, k.epost, k.telefon].filter(Boolean);

/** Raderna som villkoren får ta på beställningssidan. Längre villkor står på en egen sida, hela. */
const VILLKORSRADER = 5;

/** Villkoren på egna sidor i 16:9, i två spalter när de är långa. */
function villkorBred(s: Extract<Innehall, { slag: "bestall" }>): Utkast[] {
  const { scen } = scenen(s.farger);
  const z = 13.5;
  const gap = 56;
  const w = (B.w - M * 2 - gap) / 2;
  const r = rubrik(M, 60, B.w - M * 2, saljTexter(s.sprak).villkor, { max: 42, min: 24, rader: 1 });
  const y = 60 + r.h + 28;
  const spalter = delaText(s.villkor, w, z, Math.floor((B.h - M - y) / (z * 1.5)));
  return delat(spalter, 2).map((tva) => ({ bakgrund: VIT, namn: r.del.stycken[0].t, delar: [ruta(0, 0, B.w, 10, scen), r.del, ...tva.map((t, i) => text(M + i * (w + gap), y, w, B.h - M - y + 8, t, z, { rad: 1.5 }))] }));
}

function bestallBred(s: Extract<Innehall, { slag: "bestall" }>): Utkast[] {
  const { scen, accent } = scenen(s.farger);
  const x = 808;
  const w = B.w - x - M;
  const fw = 624;
  const r = rubrik(M, 100, fw, s.rubrik, { max: 52, min: 28, rader: 2 });
  let y = 100 + r.h + 40;
  const steg = stegen(s, 8);
  const egenSida = radbryt(s.villkor, fw, 12.5).length > VILLKORSRADER;
  const vill = egenSida ? "" : s.villkor;
  const villH = vill ? h(radbryt(vill, fw, 12.5), 12.5, 1.5) : 0;
  let z = 20;
  let luft = 22;
  const hojd = (st: number) => steg.reduce((n, p) => n + Math.max(40, h(radbryt(p, fw - 60, st), st, 1.4)) + luft, 0);
  const slut = B.h - M - (vill ? villH + 24 : 0);
  while (z > 13 && y + hojd(z) - luft > slut) z -= 1;
  if (y + hojd(z) - luft > slut) luft = 8;
  while (z > 10 && y + hojd(z) - luft > slut) z -= 0.5;
  const rader = steg.flatMap((p, i): Del[] => {
    const hh = Math.max(40, h(radbryt(p, fw - 60, z), z, 1.4));
    const d: Del[] = [ruta(M, y, 40, 40, scen, { radie: 20 }), text(M, y, 40, 40, String(i + 1), 17, { farg: pa(scen), fet: true, just: "m", lodrat: "m" }), text(M + 60, y + (hh > 40 ? 6 : 0), fw - 60, hh, p, z, { rad: 1.4, lodrat: hh > 40 ? "u" : "m" })];
    y += hh + luft;
    return d;
  });
  const kontakt = kontaktrader(s.kontakt);
  const t = saljTexter(s.sprak);
  const ky = s.lank ? 452 : 100;
  const sidan: Utkast = {
    bakgrund: VIT,
    namn: s.rubrik,
    delar: [
      r.del,
      ...rader,
      ...(vill ? [text(M, B.h - M - villH, fw, villH + 4, vill, 12.5, { farg: DOV, rad: 1.5 })] : []),
      ruta(x - 64, 0, B.w - x + 64, B.h, scen),
      ruta(x - 72, 0, 8, B.h, accent),
      ...(s.lank ? [...qr(x, 100, 232, s.lank), text(x, 348, w, 56, [{ t: s.skanna, fet: true }, { t: kortAdress(s.lank, w, 14) ?? s.shop, storlek: 14, farg: dovPa(scen) }], 18, { farg: pa(scen), lank: s.lank })] : []),
      ...(kontakt.length ? [oga(x, ky, w, t.kontakt, dovPa(scen)), text(x, ky + 28, w, B.h - M - ky - 28, kontakt.map((c, i) => ({ t: korta(c, w, i ? 16 : 22, 1, { fet: !i }), fet: !i, storlek: i ? 16 : 22, efter: 4 })), 22, { farg: pa(scen) })] : !s.lank ? platta(x, 100, 160, s.marke, s.klubb) : []),
    ],
  };
  return [sidan, ...(egenSida ? villkorBred(s) : [])];
}

// ── A4 ──────────────────────────────────────────────────────────────────────

const A = FORMAT.a4;
const P = 56;
const AW = A.w - P * 2;
const NEDRE = A.h - 60;

const sidfot = (s: Innehall): Del[] => [text(P, A.h - 44, AW - 80, 16, korta([s.klubb, s.utkast ? saljTexter(s.sprak).forslag : saljTexter(s.sprak).kollektion].filter(Boolean).join(" · "), AW - 80, 10.5, 1), 10.5, { farg: DOV })];

function omslagA4(s: Extract<Innehall, { slag: "omslag" }>): Utkast {
  if (s.marken.length) {
    const kol = s.marken.length > 12 ? 6 : s.marken.length > 6 ? 4 : 3;
    const storlek = (AW - (kol - 1) * 16) / kol;
    const r = rubrik(P, 0, AW, s.rubrik, { max: 64, min: 32, rader: 4, farg: VIT });
    const y = A.h - P - 64;
    return { bakgrund: SVART, namn: s.rubrik, delar: [...s.marken.flatMap((m, i) => platta(P + (i % kol) * (storlek + 16), P + Math.floor(i / kol) * (storlek + 16), storlek, m, "")), oga(P, y - r.h - 34, AW, s.oga, dovPa(SVART)), { ...r.del, y: y - r.h }, text(P, y + 24, AW, 40, s.rad, 14, { farg: dovPa(SVART) })] };
  }
  const { scen, accent } = scenen(s.farger);
  const panel = 440;
  const r = rubrik(P, 0, AW, s.rubrik, { max: 58, min: 30, rader: 3, farg: pa(scen) });
  const y = panel - 72;
  return {
    bakgrund: VIT,
    namn: s.rubrik,
    delar: [ruta(0, 0, A.w, panel, scen), ruta(0, panel, A.w, 8, accent), ...platta(P, P, 104, s.marke, s.klubb), oga(P, y - r.h - 32, AW, s.oga, dovPa(scen)), { ...r.del, y: y - r.h }, text(P, y + 14, AW, 24, korta(s.rad, AW, 14, 1), 14, { farg: dovPa(scen) }), ...(s.bild ? [s.bildfyller ? bild(0, panel + 8, A.w, A.h - panel - (s.under ? 48 : 8), s.bild, s.alt, { fyll: "fyll" }) : bild(P, panel + 48, AW, A.h - panel - 100, s.bild, s.alt)] : []), ...(s.under ? [text(P, A.h - 36, AW, 24, s.under, 11, { farg: DOV })] : [])],
  };
}

function innehallA4(s: Extract<Innehall, { slag: "innehall" }>, ctx: Ctx): Utkast[] {
  return delat(s.rader, 16).map((rader) => {
    const r = rubrik(P, P, AW, s.rubrik, { max: 44, min: 28, rader: 1 });
    return {
      bakgrund: VIT,
      namn: s.rubrik,
      delar: [
        r.del,
        ...rader.flatMap((k, i): Del[] => {
          const y = P + r.h + 28 + i * 56;
          return [ruta(P, y + 55, AW, 1, LINJE), ...(k.marke ? [bild(P, y + 10, 36, 36, k.marke, "")] : [ruta(P, y + 10, 36, 36, scenen(k.farger).scen, { radie: 8 })]), text(P + 52, y, AW - 220, 56, korta(k.namn, AW - 220, 16, 1, { fet: true }), 16, { fet: true, lodrat: "m" }), text(P + AW - 164, y, 120, 56, k.rad, 13, { farg: DOV, just: "h", lodrat: "m" }), text(P + AW - 40, y, 40, 56, String(ctx.start?.get(k.mal) ?? ""), 16, { fet: true, just: "h", lodrat: "m" })];
        }),
      ],
    };
  });
}

/** Halsdukens bild har en ljusgrå botten: kortet får samma, så att bilden inte blir en ruta i rutan. */
const botten = (v: Vara) => (v.bild?.k === "mockup" && v.bild.url.includes("/craft/halsduk") ? "#F2F2F0" : VIT);

/** Texten under produkten i säljbladet, mätt. */
function kortText(v: Vara, varor: Vara[], s: Innehall, w: number, tat: boolean, punkter: number) {
  const t = saljTexter(s.sprak);
  const z = tat ? 12.5 : 15.5;
  const liten = tat ? 10.5 : 12;
  const prisW = v.pris ? bredd(v.pris, z, { fet: true }) + 6 : 0;
  // Två rader när namnet är långt: priset står då kvar på den första.
  const namn = passa(v.titel, { w: w - (prisW ? prisW + 10 : 0), max: z, min: z - 1.5, rader: 2, fet: true });
  const rader = [
    designen(v, varor),
    [v.artikelnr ? `${t.artikelnr} ${v.artikelnr}` : "", v.farg].filter(Boolean).join(" · "),
    [v.storlekar, v.minst > 1 ? t.minst(v.minst) : ""].filter(Boolean).join(" · "),
    v.tryck ?? "",
    v.tillval ?? "",
  ].filter(Boolean);
  const arg = v.argument.slice(0, punkter);
  const namnH = Math.ceil(namn.rader.length * namn.storlek * 1.25);
  const textH = namnH + 5 + rader.length * liten * 1.42 + (arg.length ? 5 + arg.length * liten * 1.42 : 0);
  return { z, liten, prisW, namn, rader, arg, namnH, textH };
}

/** Produkterna i en rad i säljbladet: bilden i sin ram, namnet och priset, och uppgifterna den som säljer behöver. Ramarna är lika höga. */
function radA4(varor: Vara[], s: Extract<Innehall, { slag: "produkter" }>, y: number, w: number, gx: number, hojd: number, tat: boolean, punkter: number): Del[] {
  const m = varor.map((v) => kortText(v, s.varor, s, w, tat, punkter));
  const bh = hojd - Math.max(...m.map((k) => k.textH)) - 14;
  return varor.flatMap((v, i) => kortA4(v, m[i], P + i * (w + gx), y, w, bh, tat));
}

function kortA4(v: Vara, { z, liten, prisW, namn, rader, arg, namnH, textH }: ReturnType<typeof kortText>, x: number, y: number, w: number, bh: number, tat: boolean): Del[] {
  const yy = y + bh + 12;
  return [
    ruta(x, y, w, bh, botten(v), { radie: tat ? 10 : 14, kant: LINJE }),
    ...(v.bild ? [bild(x + 10, y + 10, w - 20, bh - 20, v.bild, v.titel)] : []),
    text(x, yy, w - (prisW ? prisW + 10 : 0), namnH + 2, namn.text, namn.storlek, { fet: true, rad: 1.25 }),
    ...(v.pris ? [text(x + w - prisW, yy, prisW, namnH, v.pris, z, { fet: true, just: "h", rad: 1.25 })] : []),
    text(x, yy + namnH + 5, w, textH - namnH, [...rader.map((r, i) => ({ t: korta(r, w, liten, 1), ...(i === rader.length - 1 && arg.length ? { efter: 5 } : {}) })), ...arg.map((a) => ({ t: korta(a, w - liten * 1.2, liten, 1), punkt: true, farg: SVART }))], liten, { farg: DOV, rad: 1.42 }),
  ];
}

/**
 * Beställningen som ett fält i klubbens färg nederst på säljbladet, mätt. Null när villkoren eller stegen är för långa
 * för fältet: då får beställningen en egen sida, där allt är med.
 */
function faltet(s: Extract<Innehall, { slag: "bestall" }>) {
  const q = s.lank ? 108 : 0;
  const kontakt = kontaktrader(s.kontakt);
  const kw = kontakt.length ? 172 : 0;
  const w = AW - 48 - (q ? q + 24 : 0) - (kw ? kw + 24 : 0);
  const steg = stegen(s, 4);
  const villkor = s.villkor ? radbryt(s.villkor, AW, 9.5) : [];
  if (villkor.length > 4) return null;
  const falt = villkor.length ? 160 : 198;
  let z = 12;
  const hojd = () => 54 + steg.reduce((n, p, i) => n + h(radbryt(`${i + 1}. ${p}`, w, z), z, 1.4) + 4, 0);
  while (z > 9.5 && hojd() > falt - 12) z -= 0.5;
  if (hojd() > falt - 12) return null;
  return { q, kontakt, kw, w, steg, falt, z, hojd: Math.max(198, falt + (villkor.length ? 10 + h(villkor, 9.5, 1.4) : 0)) };
}

function bestallFalt(s: Extract<Innehall, { slag: "bestall" }>, m: NonNullable<ReturnType<typeof faltet>>, y: number): Del[] {
  const { scen } = scenen(s.farger);
  const t = saljTexter(s.sprak);
  const [farg, dov] = [pa(scen), dovPa(scen)];
  const { q, kontakt, kw, w, steg, falt, z } = m;
  return [
    ruta(P, y, AW, falt, scen, { radie: 18 }),
    text(P + 24, y + 22, w, 26, korta(s.rubrik, w, 19, 1, { fet: true }), 19, { farg, fet: true, sparr: -0.02, rad: 1.2 }),
    text(P + 24, y + 54, w, falt - 66, steg.map((p, i) => ({ t: `${i + 1}. ${p}`, efter: 4 })), z, { farg, rad: 1.4 }),
    ...(kontakt.length ? [oga(P + 24 + w + 24, y + 26, kw, t.kontakt, dov), text(P + 24 + w + 24, y + 54, kw, falt - 66, kontakt.map((c, i) => ({ t: korta(c, kw, i ? 11 : 13, i ? 2 : 1, { fet: !i }), fet: !i, storlek: i ? 11 : 13, efter: 3 })), 12, { farg, rad: 1.35 })] : []),
    ...(s.lank ? [...qr(P + AW - 24 - q, y + (falt - q - 20) / 2, q, s.lank), text(P + AW - 24 - q, y + (falt - q - 20) / 2 + q + 5, q, 16, s.skanna, 10.5, { farg, just: "m", lank: s.lank })] : []),
    ...(s.villkor ? [text(P, y + falt + 10, AW, m.hojd - falt - 10, s.villkor, 9.5, { farg: DOV, rad: 1.4 })] : []),
  ];
}

/** Ett meddelande med fler rader än så får en egen sida före produkterna. */
const MEDDELANDERADER = 9;

function produkterA4(s: Extract<Innehall, { slag: "produkter" }>, ctx: Ctx): { sidor: Utkast[]; medBestall: boolean } {
  const { scen, accent } = scenen(s.farger);
  const t = saljTexter(s.sprak);
  const n = s.varor.length;
  const b = ctx.bestall;
  const f = b ? faltet(b) : null;
  // Huvudet i klubbens färg på första sidan.
  // Koden står i huvudet när beställningen inte är på samma sida.
  const q = s.lank && !(n <= 6 && f) ? 104 : 0;
  const nx = P + (s.marke ? 108 : 0);
  const nw = AW - (s.marke ? 108 : 0) - (q ? q + 28 : 0);
  const r = rubrik(nx, 0, nw, s.rubrik, { max: 40, min: 22, rader: 2, farg: pa(scen) });
  const HH = 184;
  const mitt = HH / 2 - (s.fran ? 9 : 0);
  const huvudet: Del[] = [
    ruta(0, 0, A.w, HH, scen),
    ruta(0, HH, A.w, 6, accent),
    ...platta(P, (HH - 88) / 2, 88, s.marke, s.klubb),
    oga(nx, mitt - r.h / 2 - 22, nw, s.utkast ? t.forslag : t.kollektion, dovPa(scen)),
    { ...r.del, y: mitt - r.h / 2 + 2 },
    ...(s.fran ? [text(nx, mitt + r.h / 2 + 26, nw, 18, korta(s.fran, nw, 12.5, 1), 12.5, { farg: dovPa(scen) })] : []),
    text(nx, mitt + r.h / 2 + 8, nw, 18, korta([t.produkter(n), s.prisnot ? `${t.priser.toLocaleLowerCase("sv-SE")} ${s.prisnot}`.replace(/^preise/, "Preise") : ""].filter(Boolean).join(" · "), nw, 12.5, 1), 12.5, { farg: dovPa(scen) }),
    ...(q && s.lank ? qr(P + AW - q, (HH - q) / 2, q, s.lank) : []),
  ];
  const sidor: Utkast[] = [];
  let topp1 = HH + 30;
  // Överst på sidorna efter den första: märket och klubbens namn.
  const litet: Del[] = [
    ...(s.marke ? [bild(P, 38, 30, 30, s.marke, s.klubb)] : []),
    text(P + (s.marke ? 42 : 0), 38, AW - 60, 30, korta(s.klubb || s.rubrik, AW - 60, 14, 1, { fet: true }), 14, { fet: true, lodrat: "m" }),
    ruta(P, 78, AW, 1, LINJE),
  ];
  const y0 = 92;
  let overst = huvudet;
  const meddelandet = s.text ? radbryt(s.text, AW, 13).length : 0;
  if (meddelandet > MEDDELANDERADER) {
    // Ett långt meddelande är ett eget brev: hela texten först, och sedan produkterna.
    const [z, rad] = [14, 1.55];
    const rader = (y: number) => Math.floor((NEDRE - y) / (z * rad));
    delaText(s.text, AW, z, rader(y0 + 12), rader(topp1 + 6)).forEach((bit, i) => sidor.push({ bakgrund: VIT, namn: s.rubrik, delar: [...(i ? litet : huvudet), text(P, i ? y0 + 12 : topp1 + 6, AW, h(radbryt(bit, AW, z), z, rad) + 2, bit, z, { rad }), ...sidfot(s)] }));
    overst = [...litet];
    topp1 = y0;
  } else if (meddelandet) {
    overst.push(text(P, topp1, AW, Math.ceil(meddelandet * 13 * 1.45) + 2, s.text, 13, { rad: 1.45 }));
    topp1 += Math.ceil(meddelandet * 13 * 1.45) + 18;
  }
  if (s.punkter.length) {
    const p = s.punkter.slice(0, 3);
    const w = (AW - (p.length - 1) * 20) / p.length;
    const rh = Math.max(...p.map((x) => radbryt(x, w - 14, 12.5, { fet: true }).slice(0, 2).length)) * 12.5 * 1.35;
    p.forEach((x, i) => overst.push(ruta(P + i * (w + 20), topp1 + 2, 4, rh - 2, scen), text(P + i * (w + 20) + 14, topp1, w - 14, rh + 2, korta(x, w - 14, 12.5, 2, { fet: true }), 12.5, { fet: true, rad: 1.35 })));
    topp1 += rh + 22;
  }
  const tat = n > 16;
  const [kol, rader] = tat ? [3, 3] : [2, 2];
  const gx = 24;
  const gy = 26;
  const w = (AW - gx * (kol - 1)) / kol;
  // Fem eller sex produkter: tre i bredd, så att allt får plats på ett blad.
  const enSida = n <= 6;
  const rutnat = (varor: Vara[], y: number, slut: number, r_: number, k_: number, punkter: number) => {
    const ww = (AW - gx * (k_ - 1)) / k_;
    const hh = (slut - y - gy * (r_ - 1)) / r_;
    return delat(varor, k_).flatMap((rad, i) => radA4(rad, s, y + i * (hh + gy), ww, gx, hh, k_ === 3, punkter));
  };
  // Upp till sex produkter: allt på en sida, med beställningen nederst.
  if (enSida) {
    const slut = NEDRE - (f ? f.hojd + 24 : 0);
    sidor.push({ bakgrund: VIT, namn: s.rubrik, delar: [...overst, ...rutnat(s.varor, topp1, slut, n > 2 ? 2 : 1, n === 1 ? 1 : n > 4 ? 3 : 2, n > 2 ? 1 : 4), ...(b && f ? bestallFalt(b, f, NEDRE - f.hojd) : []), ...sidfot(s)] });
    return { sidor, medBestall: Boolean(f) };
  }
  const pa1 = tat ? 6 : 4;
  sidor.push({ bakgrund: VIT, namn: s.rubrik, delar: [...overst, ...rutnat(s.varor.slice(0, pa1), topp1, NEDRE, 2, kol, 2), ...sidfot(s)] });
  const resten = delat(s.varor.slice(pa1), kol * rader);
  const hh = (NEDRE - y0 - gy * (rader - 1)) / rader;
  let medBestall = false;
  resten.forEach((varor, i) => {
    const anvanda = Math.ceil(varor.length / kol);
    const slutH = y0 + anvanda * hh + (anvanda - 1) * gy;
    const plats = i === resten.length - 1 && f && NEDRE - slutH - 30 >= f.hojd;
    if (plats) medBestall = true;
    sidor.push({
      bakgrund: VIT,
      namn: s.rubrik,
      delar: [
        ...litet,
        ...delat(varor, kol).flatMap((rad, j) => radA4(rad, s, y0 + j * (hh + gy), w, gx, hh, tat, 3)),
        ...(plats && b && f ? bestallFalt(b, f, NEDRE - f.hojd) : []),
        ...sidfot(s),
      ],
    });
  });
  return { sidor, medBestall };
}

function bestallA4(s: Extract<Innehall, { slag: "bestall" }>): Utkast[] {
  const { scen, accent } = scenen(s.farger);
  const t = saljTexter(s.sprak);
  const r = rubrik(P, P + 8, AW, s.rubrik, { max: 48, min: 28, rader: 2 });
  let y = P + 8 + r.h + 36;
  const rader = stegen(s, 8).flatMap((p, i): Del[] => {
    const hh = Math.max(36, h(radbryt(p, AW - 56, 17), 17, 1.4));
    const d: Del[] = [ruta(P, y, 36, 36, scen, { radie: 18 }), text(P, y, 36, 36, String(i + 1), 15, { farg: pa(scen), fet: true, just: "m", lodrat: "m" }), text(P + 56, y, AW - 56, hh, p, 17, { rad: 1.4, lodrat: "m" })];
    y += hh + 20;
    return d;
  });
  y += 24;
  const kontakt = kontaktrader(s.kontakt);
  const fh = s.lank ? 260 : 150;
  const kx = P + 36 + (s.lank ? 216 : 0);
  const kw = AW - 72 - (s.lank ? 216 : 0);
  // Villkoren står under, hela. Får de inte plats fortsätter de på nästa sida.
  const vy = y + (kontakt.length || s.lank ? fh + 28 : 0);
  const z = radbryt(s.villkor, AW, 12).length * 18 + 22 > NEDRE - vy ? 11 : 12;
  const plats = (fran: number) => Math.floor((NEDRE - fran - 22) / (z * 1.5));
  const [forst, ...sedan] = s.villkor ? (plats(vy) >= 3 ? delaText(s.villkor, AW, z, plats(P), plats(vy)) : ["", ...delaText(s.villkor, AW, z, plats(P))]) : [""];
  const villkoren = (y1: number, t1: string): Del => text(P, y1, AW, h(radbryt(t1, AW, z), z, 1.5) + 22, [{ t: t.villkor, fet: true, farg: SVART, efter: 4 }, { t: t1 }], z, { farg: DOV, rad: 1.5 });
  const sidan: Utkast = {
    bakgrund: VIT,
    namn: s.rubrik,
    delar: [
      ruta(0, 0, A.w, 10, scen),
      ruta(0, 10, A.w, 4, accent),
      r.del,
      ...rader,
      ...(kontakt.length || s.lank ? [ruta(P, y, AW, fh, scen, { radie: 20 })] : []),
      ...(s.lank ? [...qr(P + 36, y + 36, 188, s.lank), text(kx, y + 36, kw, 60, [{ t: s.skanna, fet: true }, { t: kortAdress(s.lank, kw, 12.5) ?? s.shop, storlek: 12.5, farg: dovPa(scen) }], 18, { farg: pa(scen), lank: s.lank })] : []),
      ...(kontakt.length ? [oga(kx, y + (s.lank ? 124 : 34), kw, t.kontakt, dovPa(scen)), text(kx, y + (s.lank ? 148 : 58), kw, 90, kontakt.map((c, i) => ({ t: korta(c, kw, i ? 14 : 18, 1, { fet: !i }), fet: !i, storlek: i ? 14 : 18, efter: 2 })), 16, { farg: pa(scen) })] : []),
      ...(forst ? [villkoren(vy, forst)] : []),
      ...sidfot(s),
    ],
  };
  return [sidan, ...sedan.map((t1): Utkast => ({ bakgrund: VIT, namn: t.villkor, delar: [villkoren(P, t1), ...sidfot(s)] }))];
}

// ── Dokumentet ──────────────────────────────────────────────────────────────

function innehallet(s: Dokumentsida, format: Sidformat, ctx: Ctx): { sidor: Utkast[]; medBestall?: boolean } {
  const ett = (u: Utkast) => ({ sidor: [u] });
  if (format === "a4") {
    if (s.slag === "omslag") return ett(omslagA4(s));
    if (s.slag === "innehall") return { sidor: innehallA4(s, ctx) };
    if (s.slag === "produkter") return produkterA4(s, ctx);
    if (s.slag === "bestall") return { sidor: bestallA4(s) };
    return { sidor: [] };
  }
  switch (s.slag) {
    case "omslag": return ett(omslagBred(s));
    case "innehall": return { sidor: innehallBred(s, ctx) };
    case "klubb": return ett(klubbBred(s));
    case "ide": return { sidor: ideBred(s) };
    case "produkter": return { sidor: produkterBred(s) };
    case "produkt": return ett(produktBred(s));
    case "bild": return ett(bildBred(s));
    case "detaljer":
    case "priser": return { sidor: tabellBred(s) };
    case "bestall": return { sidor: bestallBred(s) };
  }
}

/** Dokumentet som färdiga sidor: bara de som är med, numrerade, med innehållsförteckningens sidnummer. */
export function rita(sidor: Dokumentsida[], slag: Dokumentslag): Yta[] {
  const format: Sidformat = slag === "presentation" ? "bred" : "a4";
  const med = sidor.filter((s) => s.med);
  const gor = (start?: Map<string, number>) => {
    const ut: Yta[] = [];
    const nummer = new Map<string, number>();
    let hoppa: string | null = null;
    med.forEach((s, i) => {
      if (s.id === hoppa) return;
      const nasta = med[i + 1];
      const r = innehallet(s, format, { slag, start, ...(slag === "blad" && nasta?.slag === "bestall" ? { bestall: nasta } : {}) });
      if (r.medBestall) hoppa = nasta.id;
      nummer.set(s.id, ut.length + 1);
      ut.push(...r.sidor.map((u) => ({ ...u, sida: s.id, format, sprak: s.sprak })));
    });
    return { ut, nummer };
  };
  const forsta = gor();
  const { ut } = med.some((s) => s.slag === "innehall") ? gor(forsta.nummer) : forsta;
  // Ett förslag är märkt på varje sida. Omslaget och A4-sidornas fot säger det redan.
  const forslag = new Map(med.flatMap((s) => (s.utkast && s.slag !== "omslag" && s.slag !== "bild" ? [[s.id, saljTexter(s.sprak).forslag] as const] : [])));
  if (format === "bred") return ut.map((y) => (forslag.has(y.sida) ? { ...y, delar: [...y.delar, text(M, B.h - 38, 300, 18, forslag.get(y.sida)!, 12, { farg: DOV })] } : y));
  // Sidnumret, diskret nere till höger på sidorna som har en ljus botten där.
  return ut.map((y, i) => (y.bakgrund === VIT && y.sida !== "omslag" && ut.length > 1 ? { ...y, delar: [...y.delar, text(A.w - P - 60, A.h - 44, 60, 16, String(i + 1), 10.5, { farg: DOV, just: "h" })] } : y));
}
