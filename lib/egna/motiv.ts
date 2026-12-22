import sharp from "sharp";
import { VisaFel } from "@/lib/fel";
import { pmsNamn, tryckfarger } from "@/lib/nwg/tryckfarger";
import { banor, innehall, kontur, motivetsRadie, type Rutnat, skillnad, smalaLinjer, type Smalt, spara, tillEnTon, tillRutnat } from "./bild";
import type { EgenYta, Form, Regel, Teknik } from "./typer";
import { TEKNIK_NAMN } from "./typer";

/**
 * Motivet anpassat efter tekniken (krav U2 5.1–5.3): designen eller klubbmärket läggs i ytan, färgerna begränsas till
 * teknikens antal, för smala detaljer förenklas, och det som inte går att tillverka stoppas med ett skäl. Samma
 * funktion ger beskedet i förhandsvisningen, bilden på produkten och produktionsfilen, så att de aldrig skiljer sig åt.
 */

/** Var motivet kommer ifrån; lib/poc/build.ts ritar wordmarken, filerna och klubbmärket. */
export type Kallor = {
  /** Designen ritad för en botten i färgen `botten`. `liten`: wordmarkets lilla version. */
  design: (botten: string, liten: boolean, px: number) => Promise<{ png: Buffer; svg?: string } | null>;
  /** Klubbmärket utan bakgrund: vektorn när klubben har en, annars bilden. */
  marke: () => Promise<Buffer | null>;
  /** Texterna i designen med sin höjd som andel av motivets bredd. Tom för en uppladdad fil. */
  texter: (liten: boolean) => Promise<{ text: string; andel: number }[]>;
  klubbfarger: string[];
};

export type Tryckval = { teknik: Teknik; motiv: "design" | "marke"; yta: EgenYta; botten: string; regel: Regel };

export type Emblemfarg = { hex: string; pms: string; avvikelse: number; andel: number; roll?: "Botten" | "Kant" };
export type Matt = { breddMm: number; hojdMm: number };

export type Bedomning = Matt & {
  farger: number;
  /** Det som ändrades för att passa tekniken. */
  anpassat: string[];
  /** Detaljer i motivet togs bort: någon ska titta på bilden. */
  forenklad?: boolean;
  /** Varför motivet inte går att tillverka. */
  stopp?: string;
};

export type Underlag = Bedomning & {
  /** Motivet i exakt mått. Saknas för en transfer med en uppladdad fil, som är en bild. */
  svg?: string;
  /** Motivet som bild, som det syns på produkten. */
  png: Buffer;
  fargerna: Emblemfarg[];
  lapp?: { form: Exclude<Form, "fri">; botten: string; kant: string };
};

const tal = (v: number, d = 1) => new Intl.NumberFormat("sv-SE", { maximumFractionDigits: d }).format(v);
const r1 = (v: number) => Math.round(v * 10) / 10;
const LITEN_MM = 100;
/** Större andel för smala linjer än så här går inte att förenkla utan att motivet blir ett annat. */
const MAX_SMALT = 0.12;
/** Försvinner fler detaljer än så här är motivet inte längre sig likt: texten i ett klubbmärke går inte att läsa. */
const MAX_BORTA = 15;
const morkt = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
};

/** Ytans mått med teknikens högsta storlek. */
export const ytansMatt = (yta: Pick<EgenYta, "breddMm" | "hojdMm">, regel: Regel): Matt => ({ breddMm: Math.min(yta.breddMm, regel.maxBreddMm), hojdMm: Math.min(yta.hojdMm, regel.maxHojdMm) });

/** Kantens bredd och luften innanför den på ett emblem, efter emblemets minsta sida. */
const ram = (m: Matt) => {
  const s = Math.min(m.breddMm, m.hojdMm);
  return { kant: Math.max(1.5, Math.min(3, s * 0.04)), luft: Math.max(1, s * 0.06) };
};

/** Motivets största mått i ytan, för formen. `prop` är motivets bredd genom höjd, `radie` avståndet till dess yttersta punkt genom höjden. */
function rymmer(m: Matt, form: Form, { prop, radie }: Pick<Ritat, "prop" | "radie">): Matt {
  const { kant, luft } = ram(m);
  if (form === "rund") {
    const h = (Math.min(m.breddMm, m.hojdMm) / 2 - kant - luft) / radie;
    return { breddMm: h * prop, hojdMm: h };
  }
  const in2 = form === "fri" ? 0 : 2 * (kant + luft);
  const [w, h] = [m.breddMm - in2, m.hojdMm - in2];
  const b = Math.min(w, h * prop);
  return { breddMm: b, hojdMm: b / prop };
}

/** Emblemets botten och kant ur klubbens färger. För klubbmärket en botten som märkets ytterkant syns mot. */
async function lappens(v: Tryckval, k: Kallor, marke: Buffer | null): Promise<{ botten: string; kant: string }> {
  const farger = k.klubbfarger.map((f) => f.toUpperCase());
  let botten = farger[0] ?? "#111111";
  if (v.motiv === "marke" && marke) {
    const kanten = await markesKant(marke);
    botten = kanten ? ([...farger, "#FFFFFF", "#111111"].find((f) => skillnad(f, kanten) >= 25) ?? "#FFFFFF") : botten;
  }
  const kant = [...farger, morkt(botten) ? "#FFFFFF" : "#111111"].find((f) => skillnad(f, botten) >= 20)!;
  return { botten, kant };
}

/** Den vanligaste färgen i märkets ytterkant. */
async function markesKant(png: Buffer): Promise<string | null> {
  const ut = await tillRutnat(png, 60, 5, 6);
  if (!ut) return null;
  const { w, falt, farger } = ut.nat;
  const antal = farger.map(() => 0);
  for (let p = w; p < falt.length - w; p++) if (falt[p] !== 255 && [p - 1, p + 1, p - w, p + w].some((q) => falt[q] === 255)) antal[falt[p]]++;
  return farger[antal.indexOf(Math.max(...antal))] ?? null;
}

/** Enfärgat motiv: tryckets färg. Tampongtryck i den av klubbens färger som syns bäst; gravyr är produktens egen yta. */
function enFarg(v: Tryckval, klubbfarger: string[]): string {
  if (v.teknik === "gravyr") return "#000000";
  return klubbfarger.map((f) => f.toUpperCase()).find((f) => skillnad(f, v.botten) >= 40) ?? (morkt(v.botten) ? "#FFFFFF" : "#111111");
}

type Ritat = { png: Buffer; svg?: string; prop: number; radie: number; liten: boolean };

/** Motivet och dess proportioner. */
async function ritat(v: Tryckval, k: Kallor, botten: string, liten: boolean, px: number, marke: Buffer | null): Promise<Ritat | null> {
  const a = v.motiv === "marke" ? (marke ? { png: marke } : null) : await k.design(botten, liten, px);
  const r = a && (await innehall(a.png));
  return a && r ? { ...a, prop: r.width / r.height, radie: await motivetsRadie(a.png, r), liten } : null;
}

type Anpassad = { bild: Ritat; matt: Matt; m: Matt; form: Form; lapp: { botten: string; kant: string } | null; anpassat: string[]; stopp?: string };

/** Motivet för ytan: valet av wordmarkets version, storleken och texterna. En text är skälet till att det inte går. */
async function anpassa(v: Tryckval, k: Kallor, fin: boolean): Promise<Anpassad | string> {
  const { regel, yta, teknik } = v;
  const form = teknik === "dtf" || regel.enfargat ? "fri" : yta.form;
  const m = ytansMatt(yta, regel);
  const marke = v.motiv === "marke" ? await k.marke() : null;
  if (v.motiv === "marke" && !marke) return "Klubbens märke saknas.";
  const lapp = form === "fri" ? null : await lappens(v, k, marke);
  // Ett enfärgat motiv ritas som på vitt: mörka partier trycks och ljusa blir produktens egen yta.
  const botten = regel.enfargat ? "#FFFFFF" : (lapp?.botten ?? v.botten);
  const langst = Math.max(m.breddMm, m.hojdMm);
  const px = teknik === "dtf" ? (fin ? 3543 : 900) : Math.min(3200, Math.round(langst * upplosning(langst, regel, fin) * 1.2));
  const namn = TEKNIK_NAMN[teknik];
  // Med en enda färg finns ingen botten eller kant att skilja från motivet.
  const anpassat: string[] = teknik !== "dtf" && form !== yta.form ? ["Utan lapp, eftersom tekniken har en färg"] : [];
  let bild: Ritat | null = null;
  let stopp: string | undefined;
  for (const liten of m.breddMm <= LITEN_MM ? [true] : [false, true]) {
    const b = await ritat(v, k, botten, liten, px, marke);
    if (!b) break;
    const bredd = rymmer(m, form, b).breddMm;
    const lag = v.motiv === "marke" ? undefined : (await k.texter(liten)).map((t) => ({ ...t, mm: t.andel * bredd })).filter((t) => t.mm < regel.minTextMm - 0.05).sort((x, y) => x.mm - y.mm)[0];
    if (bild && lag) break;
    bild = b;
    stopp = lag ? `Texten ”${lag.text}” blir ${tal(lag.mm)} mm hög. ${namn} kräver minst ${tal(regel.minTextMm)} mm.` : undefined;
    if (!lag) {
      if (liten && m.breddMm > LITEN_MM) anpassat.push("Wordmarkets lilla version, för texternas höjd");
      break;
    }
  }
  if (!bild) return "Motivet gick inte att rita.";
  const matt = rymmer(m, form, bild);
  return { bild, matt, m, form, lapp, anpassat, ...(stopp ? { stopp } : {}) };
}

/** Det som designen ritas mot i ytan, och hur bred den blir: till redigeringen av tryckets delar (lib/delar/tryck.ts). */
export async function motivetsRam(v: Tryckval, k: Kallor): Promise<{ botten: string; liten: boolean; breddMm: number } | null> {
  const a = await anpassa(v, k, false);
  return typeof a === "string" ? null : { botten: v.regel.enfargat ? "#FFFFFF" : (a.lapp?.botten ?? v.botten), liten: a.bild.liten, breddMm: a.matt.breddMm };
}

/** Bildpunkter per millimeter i rutnätet: fler för en fin gräns, färre för ett stort motiv. */
const upplosning = (breddMm: number, regel: Regel, fin: boolean) => Math.min((fin ? 1500 : 900) / breddMm, Math.max(fin ? 10 : 6, (fin ? 6 : 4) / Math.max(0.1, regel.minLinjeMm)));

type Ark = { nat: Rutnat; fran: number };
async function rutnatet(v: Tryckval, a: Anpassad, k: Kallor, fin: boolean): Promise<Ark | null> {
  const skala = upplosning(a.matt.breddMm, v.regel, fin);
  if (v.regel.enfargat) {
    const nat = await tillEnTon(a.bild.png, a.matt.breddMm, skala, enFarg(v, k.klubbfarger));
    return nat && { nat, fran: 1 };
  }
  // Fullfärg räknas i många färger, bara för att linjerna ska gå att mäta.
  return tillRutnat(a.bild.png, a.matt.breddMm, skala, v.regel.maxFarger || 24, a.lapp ? [a.lapp.botten, a.lapp.kant] : []);
}

/** Hela motivets mått: med emblemets botten och kant när det är en lapp. */
function helaMattet(a: Anpassad): Matt {
  const { kant, luft } = ram(a.m);
  if (a.form === "kontur") return { breddMm: a.matt.breddMm + 2 * (kant + luft), hojdMm: a.matt.hojdMm + 2 * (kant + luft) };
  const d = Math.min(a.m.breddMm, a.m.hojdMm);
  return a.form === "fri" ? a.matt : a.form === "rund" ? { breddMm: d, hojdMm: d } : a.m;
}

const forenklat = (v: Tryckval, s: Smalt) => (s.borta ? [`Detaljer under ${tal(v.regel.minLinjeMm)} mm borttagna`] : s.andel > 0.002 ? [`Detaljer under ${tal(v.regel.minLinjeMm)} mm förenklade`] : []);
const bortaSkal = (v: Tryckval, s: Smalt) => `${s.borta} detaljer i ${v.motiv === "marke" ? "klubbmärket" : "motivet"} är smalare än ${tal(v.regel.minLinjeMm)} mm och skulle försvinna i ${TEKNIK_NAMN[v.teknik].toLocaleLowerCase("sv")}.`;
const smaltSkal = (v: Tryckval, s: Smalt) => `${Math.round(s.andel * 100)} % av motivet är linjer smalare än ${tal(v.regel.minLinjeMm)} mm${s.smalastMm ? ` (smalast ${tal(s.smalastMm)} mm)` : ""}, som ${TEKNIK_NAMN[v.teknik].toLocaleLowerCase("sv")} inte klarar.`;

/** Lagt i ytan: går motivet att tillverka, och vad ändrades? Utan filer, så att många klubbar går fort. */
export async function bedom(v: Tryckval, k: Kallor): Promise<Bedomning> {
  const a = await anpassa(v, k, false);
  if (typeof a === "string") return { breddMm: 0, hojdMm: 0, farger: 0, anpassat: [], stopp: a };
  const total = helaMattet(a);
  const ark = await rutnatet(v, a, k, false);
  if (!ark) return { ...avrundat(total), farger: 0, anpassat: [], stopp: "Motivet är tomt." };
  const { anpassat } = a;
  if (v.regel.maxFarger && !v.regel.enfargat && ark.fran > ark.nat.farger.length) anpassat.push(`${ark.fran} färger blev ${ark.nat.farger.length}`);
  const s = smalaLinjer(ark.nat, v.regel.minLinjeMm, v.teknik !== "dtf");
  if (s.andel > MAX_SMALT) a.stopp ??= smaltSkal(v, s);
  else if (s.borta > MAX_BORTA) a.stopp ??= bortaSkal(v, s);
  else if (v.teknik !== "dtf") anpassat.push(...forenklat(v, s));
  return { ...avrundat(total), farger: v.regel.enfargat ? 1 : v.regel.maxFarger ? ark.nat.farger.length : 0, anpassat, ...(a.stopp ? { stopp: a.stopp } : s.borta ? { forenklad: true } : {}) };
}
const avrundat = (m: Matt): Matt => ({ breddMm: r1(m.breddMm), hojdMm: r1(m.hojdMm) });

const svgAv = (m: Matt, kropp: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${r1(m.breddMm)}mm" height="${r1(m.hojdMm)}mm" viewBox="0 0 ${r1(m.breddMm)} ${r1(m.hojdMm)}">\n${kropp}\n</svg>\n`;
/** En SVG i mm som bild, `px` punkter på den längsta sidan. */
export async function svgTillPng(svg: string, px: number): Promise<Buffer> {
  const [, b, h] = /width="([\d.]+)mm" height="([\d.]+)mm"/.exec(svg)!.map(Number);
  const s = px / Math.max(b, h);
  return sharp(Buffer.from(svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, `width="${Math.round(b * s)}" height="${Math.round(h * s)}"`)), { limitInputPixels: 80_000_000 })
    .png()
    .toBuffer();
}

const bana = (d: string, hex: string) => `<path d="${d}" fill="${hex}" fill-rule="evenodd"/>`;

/** Produktionsunderlaget: motivet i exakt mått som vektor, med färgerna, och bilden av det. */
export async function underlaget(v: Tryckval, k: Kallor): Promise<Underlag> {
  const a = await anpassa(v, k, true);
  if (typeof a === "string") throw new VisaFel(a);
  const tryckt = (delar: { hex: string; yta: number; roll?: Emblemfarg["roll"] }[]): Emblemfarg[] => {
    const summa = delar.reduce((s, d) => s + d.yta, 0) || 1;
    return delar.map((d) => ({ hex: d.hex, ...pmsNamn(d.hex), andel: Math.round((d.yta / summa) * 1000) / 1000, ...(d.roll ? { roll: d.roll } : {}) }));
  };
  // Transfer trycks i fyrfärg, som i dag: wordmarkets egen vektor, eller filen som bild.
  if (v.teknik === "dtf") {
    const ruta = (await innehall(a.bild.png))!;
    const png = await sharp(a.bild.png).extract(ruta).png().toBuffer();
    const farger = await tryckfarger(png, a.bild.svg);
    const meta = await sharp(a.bild.png).metadata();
    const svg = a.bild.svg ? beskar(a.bild.svg, ruta, meta.width!, meta.height!, avrundat(a.matt)) : undefined;
    return { ...avrundat(a.matt), farger: 0, anpassat: a.anpassat, ...(a.stopp ? { stopp: a.stopp } : {}), ...(svg ? { svg } : {}), png, fargerna: farger };
  }
  const ark = await rutnatet(v, a, k, true);
  if (!ark) throw new VisaFel("Motivet är tomt.");
  const { nat } = ark;
  const smalt = smalaLinjer(nat, v.regel.minLinjeMm, true);
  const anpassat = [...a.anpassat, ...forenklat(v, smalt), ...(!v.regel.enfargat && ark.fran > nat.farger.length ? [`${ark.fran} färger blev ${nat.farger.length}`] : [])];
  const klart = async (m: Matt, dx: number, dy: number, under: string[], lappytor: { hex: string; yta: number; roll?: Emblemfarg["roll"] }[]): Promise<Underlag> => {
    const delar = await banor(nat, dx, dy);
    const svg = svgAv(m, [...under, ...delar.map((d) => bana(d.d, d.hex))].join("\n"));
    // Emblemets botten räknas utan det som ligger ovanpå; en motivfärg som är bottnens är botten.
    const over = delar.reduce((s, d) => s + d.yta, 0);
    const lista: typeof lappytor = lappytor.map((l) => ({ ...l, yta: l.roll === "Botten" ? Math.max(0, l.yta - over) : l.yta }));
    for (const d of delar) {
      const samma = lista.find((l) => l.hex === d.hex);
      if (samma) samma.yta += d.yta;
      else lista.push({ hex: d.hex, yta: d.yta });
    }
    const fargerna = tryckt(lista).sort((x, y) => y.andel - x.andel);
    return { ...avrundat(m), farger: fargerna.length, anpassat, ...(a.stopp ? { stopp: a.stopp } : {}), svg, png: await svgTillPng(svg, 1600), fargerna, ...(a.lapp && a.form !== "fri" ? { lapp: { form: a.form, ...a.lapp } } : {}) };
  };
  if (!a.lapp || a.form === "fri") return klart(a.matt, 0, 0, [], []);

  const { kant, luft } = ram(a.m);
  const { botten, kant: kantfarg } = a.lapp;
  if (a.form === "kontur") {
    // Formen följer motivet: konturen utvidgad med luften och kanten, ifylld.
    const [ytter, inre] = await Promise.all([kontur(nat, kant + luft), kontur(nat, luft)]);
    const m = helaMattet(a);
    const [dx, dy] = [kant + luft, kant + luft];
    const [yd, id] = await Promise.all([spara(ytter.mask, ytter.w, ytter.h, ytter.pxPerMm, dx - ytter.kant, dy - ytter.kant), spara(inre.mask, inre.w, inre.h, inre.pxPerMm, dx - inre.kant, dy - inre.kant)]);
    const yta = (mask: Buffer) => mask.reduce((s, x) => s + (x ? 1 : 0), 0) / ytter.pxPerMm ** 2;
    return klart(m, dx, dy, [bana(yd, kantfarg), bana(id, botten)], [{ hex: kantfarg, yta: yta(ytter.mask) - yta(inre.mask), roll: "Kant" }, { hex: botten, yta: yta(inre.mask), roll: "Botten" }]);
  }
  if (a.form === "rund") {
    const d = Math.min(a.m.breddMm, a.m.hojdMm);
    const [r, inner] = [d / 2, d / 2 - kant];
    const c = r1(r);
    return klart({ breddMm: d, hojdMm: d }, r - a.matt.breddMm / 2, r - a.matt.hojdMm / 2, [`<circle cx="${c}" cy="${c}" r="${c}" fill="${kantfarg}"/>`, `<circle cx="${c}" cy="${c}" r="${r1(inner)}" fill="${botten}"/>`], [
      { hex: kantfarg, yta: Math.PI * (r * r - inner * inner), roll: "Kant" },
      { hex: botten, yta: Math.PI * inner * inner, roll: "Botten" },
    ]);
  }
  const { breddMm: b, hojdMm: h } = a.m;
  const rx = Math.min(4, Math.min(b, h) * 0.08);
  const [ib, ih] = [b - 2 * kant, h - 2 * kant];
  return klart(a.m, (b - a.matt.breddMm) / 2, (h - a.matt.hojdMm) / 2, [`<rect width="${r1(b)}" height="${r1(h)}" rx="${r1(rx)}" fill="${kantfarg}"/>`, `<rect x="${r1(kant)}" y="${r1(kant)}" width="${r1(ib)}" height="${r1(ih)}" rx="${r1(Math.max(0, rx - kant / 2))}" fill="${botten}"/>`], [
    { hex: kantfarg, yta: b * h - ib * ih, roll: "Kant" },
    { hex: botten, yta: ib * ih, roll: "Botten" },
  ]);
}

/** Wordmarkets SVG beskuren till det som syns, med måtten i mm. */
function beskar(svg: string, r: { left: number; top: number; width: number; height: number }, W: number, H: number, m: Matt): string | undefined {
  const rot = /<svg\b[^>]*>/.exec(svg)?.[0];
  const vb = rot && /viewBox="([^"]+)"/.exec(rot)?.[1].trim().split(/[\s,]+/).map(Number);
  if (!rot || !vb || vb.length !== 4 || vb.some((n) => !Number.isFinite(n))) return undefined;
  const ny = [vb[0] + (r.left / W) * vb[2], vb[1] + (r.top / H) * vb[3], (r.width / W) * vb[2], (r.height / H) * vb[3]].map((n) => Math.round(n * 1000) / 1000);
  return svg.replace(rot, rot.replace(/\s(?:viewBox|width|height)="[^"]*"/g, "").replace(/<svg\b/, `<svg viewBox="${ny.join(" ")}" width="${m.breddMm}mm" height="${m.hojdMm}mm"`));
}
