import { createHash } from "node:crypto";
import sharp from "sharp";
import { paletteFor, saknadeTecken, textShape } from "@/lib/newwave/wordmark/render";
import type { TextLayerT } from "@/lib/newwave/wordmark/schema";
import { iBild, isNwgBase, nwgData, nwgFarg, nwgMockup, nwgMotorId, nwgNr, nwgZon, nwgZoner, tryckPaFoto, type NwgTryck } from "@/lib/nwg/bas";
import { granskarenPa, granskaZon } from "@/lib/nwg/granska";
import { nwgFotoKvadrat } from "@/lib/nwg/foto";
import { kontrolleraPlats, nwgPlats } from "@/lib/nwg/filer";
import { plaggAdminStamp } from "@/lib/nwg/plaggAdmin";
import { sortimentStamp } from "@/lib/nwg/sortiment";
import type { NwgFarg, NwgZon, Ruta } from "@/lib/nwg/types";
import { beskedOk, nwgValjZon } from "@/lib/nwg/val";
import { motYtor } from "@/lib/nwg/ytor";
import { garmentArt, type GarmentSpec, readSpec, wordmarkLook } from "@/lib/poc/build";
import { baseById } from "@/lib/poc/catalog";
import { ritklubb } from "@/lib/register/ritklubb";
import { arTypsnittRef, klubbensTypsnitt } from "@/lib/register/typsnitt";
import { type Fargval, MINSTA_BOKSTAV_CM, type NamnNummer, type Personlig, standardY, type Trycktext, type Yta } from "./regler";

/**
 * Namnet och numret som de trycks: typsnittet, färgen, storleken och platsen för en person, som vektor i skala 1:1.
 * Ytorna, hindren och bildgranskarens besked är desamma som för övriga tryck (lib/nwg), och trycket får inte ligga över
 * klubbens eget. Ligger namnet och numret i samma yta är de ett tryck, med namnet överst.
 */

const EM_PUNKT = 1000;
/** Lite luft mellan bokstäverna i namnet, som på en matchtröja. */
const SPARRNING = 0.02;

const lager = (typsnitt: string, vad: "namn" | "nummer"): TextLayerT => ({
  kind: "text",
  slot: vad === "namn" ? "player" : "number",
  font: typsnitt,
  case: "asis",
  color: "ink",
  box: { x: 0, y: 0, w: EM_PUNKT, h: EM_PUNKT },
  align: "center",
  valign: "middle",
  maxLines: 1,
  ...(vad === "namn" ? { tracking: [SPARRNING, SPARRNING] as [number, number] } : {}),
});

/** Versalhöjden, ringen över Å och nedstaplarna, i typsnittets enheter: raden ligger då lika för alla i laget. */
const matt = new Map<string, Promise<{ versal: number; ring: number; ned: number; siffra: number }>>();
function mattFor(typsnitt: string) {
  let hit = matt.get(typsnitt);
  if (!hit) {
    hit = (async () => {
      const form = (t: string, vad: "namn" | "nummer") => textShape(lager(typsnitt, vad), t);
      const [h, a, g, noll] = await Promise.all([form("H", "namn"), form("Å", "namn"), form("gjpy", "namn"), form("0", "nummer")]);
      if (!h || !noll) throw new Error("Typsnittet saknar bokstäver eller siffror");
      return { versal: h.h, ring: a ? Math.max(0, -a.y - h.h) : 0, ned: g ? Math.max(0, g.y + g.h) : 0, siffra: noll.h };
    })();
    matt.set(typsnitt, hit);
    if (matt.size > 100) matt.delete(matt.keys().next().value!);
    hit.catch(() => matt.delete(typsnitt));
  }
  return hit;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const cm = (v: number) => v.toLocaleString("sv-SE", { maximumFractionDigits: 1 });

/**
 * Hela ryggen, för ett nummer i den storlek det brukar ha. New Waves yta på ryggen är omkring 20 × 10 cm och en
 * rekommendation, ingen gräns, som för bröstmärket (lib/nwg/bas.ts). Den här börjar vid samma överkant och är högst
 * 26 × 30 cm. Den gäller bara namn och nummer, och prövas som alla ytor: mot New Waves egna ytor i färgens foto och av
 * bildgranskaren, innan något går att beställa.
 */
const RYGG_HEL = { id: "rygg-hel", yta: "Hela ryggen", breddCm: 26, hojdCm: 30, andelB: 0.42, andelH: 0.38 };
function helaRyggen(nr: string): NwgZon | undefined {
  const plagg = nwgData(nr);
  const z = nwgZoner(nr).find((x) => x.id === "rygg");
  if (!plagg?.breddCm || !plagg.hojdCm || !z?.breddCm || !z.hojdCm) return undefined;
  const [breddCm, hojdCm] = [r1(Math.max(z.breddCm, Math.min(RYGG_HEL.breddCm, plagg.breddCm * RYGG_HEL.andelB))), r1(Math.min(RYGG_HEL.hojdCm, plagg.hojdCm * RYGG_HEL.andelH))];
  // Är ryggens egen yta redan så hög (ändrad i dashboarden) behövs ingen större.
  if (hojdCm <= z.hojdCm) return undefined;
  const [w, h] = [(z.w * breddCm) / z.breddCm, (z.h * hojdCm) / z.hojdCm];
  return { id: RYGG_HEL.id, yta: RYGG_HEL.yta, vy: z.vy, kalla: "förslag", x: z.x + z.w / 2 - w / 2, y: z.y, w, h, breddCm, hojdCm };
}

/** Ytan på plagget med motorns namn, bland dem som går att trycka i. */
export const ytan = (nr: string, yta: string): NwgZon | undefined => (yta === RYGG_HEL.id ? helaRyggen(nr) : nwgZoner(nr).find((z) => nwgMotorId(z) === yta));

/** Går ytan att trycka på i färgen? Null när den gör det, annars skälet. Samma regler och besked som för klubbens tryck (lib/nwg/val.ts). */
async function ytansStopp(nr: string, farg: NwgFarg, zon: NwgZon): Promise<string | null> {
  const nej = `Ytan ${zon.yta.toLowerCase()} går inte att trycka på i ${farg.namn}`;
  if (zon.id !== RYGG_HEL.id) {
    const b = await nwgValjZon(nr, farg.hex, "mitt", nwgMotorId(zon));
    return b && beskedOk(b.besked) ? null : (b?.skal ?? nej);
  }
  const bild = farg.bilder[zon.vy];
  if (!bild) return `Fotot bakifrån saknas för ${farg.namn}`;
  const mot = motYtor(bild.ytor, iBild(zon, bild.ruta));
  if (mot.length) return `Ytan ${zon.yta.toLowerCase()} ${mot.join(" och ")} i ${farg.namn}`;
  const g = await granskaZon(nr, farg.kod, zon).catch(() => null);
  if (g) return g.godkand ? null : g.motivering.replace(/\.$/, "") || nej;
  return granskarenPa() ? "Bildgranskaren gick inte att nå" : null;
}

export type Persontryck = { yta: string; ytnamn: string; zon: NwgZon; breddMm: number; hojdMm: number; ruta: Ruta; svg: string; franOverkantCm: number; franMittenCm: number; farger: string[]; text: string };

/** Ritar ett tryck för personen. Samma kod för förhandsbilden, kontrollen och tryckfilen. Tomt när personen inget har i ytan. */
export async function ritaTrycktext(nr: string, t: Trycktext, p: Personlig): Promise<Persontryck | { fel: string } | null> {
  const plagg = nwgData(nr);
  const zon = ytan(nr, t.yta);
  if (!plagg?.breddCm || !plagg.hojdCm || !zon?.breddCm || !zon.hojdCm) return { fel: "Ytan för namn och nummer finns inte på plagget." };
  const [W, H] = [zon.breddCm * 10, zon.hojdCm * 10];
  const rader = await Promise.all(
    t.delar.map(async (d) => {
      const m = await mattFor(d.typsnitt);
      const text = d.vad === "namn" ? p.namn : (p.nummer ?? "");
      const nominell = d.hojdCm * 10;
      const enhet = nominell / (d.vad === "namn" ? m.versal : m.siffra);
      const form = text ? await textShape(lager(d.typsnitt, d.vad), text) : null;
      return { ...d, text, nominell, enhet, form, over: d.vad === "namn" ? m.ring * enhet : 0, under: d.vad === "namn" && t.somSkrivet ? m.ned * enhet : 0 };
    }),
  );
  rader.sort((a, b) => Number(a.vad === "nummer") - Number(b.vad === "nummer"));
  const luft = rader.length > 1 ? Math.max(8, rader[0].nominell * 0.4) : 0;
  const block = rader.reduce((s, r) => s + r.over + r.nominell + r.under, 0) + luft;
  if (block > H + 0.05) return { fel: `${rader.length > 1 ? "Namnet och numret" : rader[0]?.vad === "namn" ? "Namnet" : "Numret"} är ${cm(block / 10)} cm högt med luft, och ytan är ${cm(H / 10)} cm hög. Välj en mindre storlek.` };

  // Ett långt namn krymper till ytans bredd och ligger kvar mitt på sin rad.
  const satta = rader.flatMap((r) => (r.form ? [{ ...r, form: r.form, skala: Math.min(r.enhet, W / r.form.w) }] : []));
  if (!satta.length) return null;
  const namn = satta.find((r) => r.vad === "namn");
  if (namn && (namn.nominell * namn.skala) / namn.enhet < MINSTA_BOKSTAV_CM * 10 - 0.05) return { fel: "Namnet är för långt för ytan. Korta det." };
  const bredast = Math.max(...satta.map((r) => r.form.w * r.skala));
  const mitt = W / 2 + (t.x * (W - bredast)) / 2;
  let topp = ((H - block) * (1 + t.y)) / 2;
  const banor: { d: string; k: number; x: number; y: number; farg: string }[] = [];
  let ram: { x0: number; y0: number; x1: number; y1: number } | null = null;
  for (const r of rader) {
    const s = satta.find((x) => x.vad === r.vad);
    if (s) {
      const hojd = (s.nominell * s.skala) / s.enhet;
      const baslinje = topp + s.over + s.nominell - (s.nominell - hojd) / 2;
      const x = mitt - (s.form.x + s.form.w / 2) * s.skala;
      banor.push({ d: s.form.d, k: s.skala, x, y: baslinje, farg: s.farg });
      const b = { x0: x + s.form.x * s.skala, y0: baslinje + s.form.y * s.skala, x1: x + (s.form.x + s.form.w) * s.skala, y1: baslinje + (s.form.y + s.form.h) * s.skala };
      ram = ram ? { x0: Math.min(ram.x0, b.x0), y0: Math.min(ram.y0, b.y0), x1: Math.max(ram.x1, b.x1), y1: Math.max(ram.y1, b.y1) } : b;
    }
    topp += r.over + r.nominell + r.under + luft;
  }
  if (!ram) return null;
  // Ett Q eller en cedilj kan sticka ut någon millimeter: trycket flyttas in i ytan i stället för att gå utanför den.
  const dy = Math.max(0, -ram.y0) || Math.min(0, H - ram.y1);
  const [breddMm, hojdMm] = [Math.ceil((ram.x1 - ram.x0) * 10) / 10, Math.ceil((ram.y1 - ram.y0) * 10) / 10];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r2(ram.x0)} ${r2(ram.y0)} ${breddMm} ${hojdMm}" width="${breddMm}" height="${hojdMm}">${banor.map((b) => `<path fill="${b.farg}" transform="translate(${r2(b.x)} ${r2(b.y)}) scale(${b.k.toFixed(6)})" d="${b.d}"/>`).join("")}</svg>`;
  const ruta = { x: zon.x + (ram.x0 / W) * zon.w, y: zon.y + ((ram.y0 + dy) / H) * zon.h, w: (breddMm / W) * zon.w, h: (hojdMm / H) * zon.h };
  return {
    yta: t.yta,
    ytnamn: zon.yta,
    zon,
    breddMm,
    hojdMm,
    ruta,
    svg,
    franOverkantCm: r1(ruta.y * plagg.hojdCm),
    franMittenCm: r1((ruta.x + ruta.w / 2 - 0.5) * plagg.breddCm),
    farger: [...new Set(banor.map((b) => b.farg))],
    text: satta.map((r) => r.text).join(" "),
  };
}

/** Trycket som bild, för förhandsbilden. */
const png = (t: Pick<Persontryck, "svg" | "breddMm" | "hojdMm">, bredd: number) => sharp(Buffer.from(t.svg.replace(/ width="[\d.]+" height="[\d.]+"/, ` width="${Math.round(bredd)}" height="${Math.max(1, Math.round((bredd * t.hojdMm) / t.breddMm))}"`))).png().toBuffer();

// ── Tillvalet på en produkt ─────────────────────────────────────────────────

/** Plagget som namn och nummer trycks på: New Waves blankplagg med DTF. Null för allt annat. */
export function tryckplagg(spec: unknown): { spec: GarmentSpec; nr: string; farg: NwgFarg } | null {
  const s = readSpec((spec ?? {}) as Record<string, unknown>);
  const base = s?.kind === "plagg" ? baseById(s.product.baseId) : undefined;
  if (s?.kind !== "plagg" || !base || !isNwgBase(base)) return null;
  const nr = nwgNr(base.id);
  const farg = nwgFarg(nr, s.product.garment);
  return farg ? { spec: s, nr, farg } : null;
}

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const kontrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** Lägsta kontrasten mellan bokstäverna och plagget (stor text). */
export const MIN_KONTRAST = 3;

/** Färgen på plagget: den valda om den syns, annars vitt eller svart – samma val som wordmarket gör för plagget. */
export function tryckfargen(val: Fargval, plagg: string, klubbfarger: readonly string[]): { hex: string; bytt: boolean } {
  const look = wordmarkLook(plagg, klubbfarger);
  const auto = paletteFor(look.colors, look.variant).ink;
  const vald = val === "auto" ? auto : val === "vit" ? "#FFFFFF" : val === "svart" ? "#111111" : (klubbfarger[Number(val.slice(5)) - 1]?.toUpperCase() ?? auto);
  return kontrast(vald, plagg) >= MIN_KONTRAST ? { hex: vald, bytt: false } : { hex: auto, bytt: vald !== auto };
}

/** Klubbens eget typsnitt, när klubben har ett som går att rita med. */
async function klubbensFont(spec: GarmentSpec, bolag: string | null): Promise<string | null> {
  if (spec.design.type === "ordmall" && spec.design.typsnitt?.rubrik) return spec.design.typsnitt.rubrik;
  const k = await ritklubb(spec.club.id, spec.profil ?? "nu").catch(() => null);
  return (await klubbensTypsnitt(k?.typsnitt, bolag)).val?.rubrik ?? null;
}

/** Tillvalet löst för klubbens produkt: ytorna med typsnitt, färg och storlek. Det är det här som fryses i ordern. */
export async function losTryck(spec: GarmentSpec, val: NamnNummer, bolag: string | null): Promise<Trycktext[]> {
  const egen = val.namn?.klubbens || val.nummer?.klubbens ? await klubbensFont(spec, bolag) : null;
  const ut: Trycktext[] = [];
  for (const vad of ["namn", "nummer"] as const) {
    const d = val[vad];
    if (!d) continue;
    const del = { vad, typsnitt: (d.klubbens && egen) || d.typsnitt, farg: tryckfargen(d.farg, spec.product.garment, spec.club.colors).hex, hojdCm: d.hojdCm };
    const samma = ut.find((t) => t.yta === d.yta);
    if (samma) samma.delar.push(del);
    else ut.push({ yta: d.yta, x: d.x ?? 0, y: d.y ?? standardY(d.yta), delar: [del], ...(val.somSkrivet ? { somSkrivet: true } : {}) });
  }
  return ut;
}

const korsar = (a: Ruta, b: Ruta) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Allt om plagget som ett sparat svar beror på: ytorna, måtten och färgerna, som ändras i sortimentet och i dashboarden. */
export const plaggStampel = () => `${sortimentStamp()}|${plaggAdminStamp()}`;

/** Sitter klubbens eget tryck på den här sidan av plagget? */
const egetPa = (spec: GarmentSpec, nr: string, vy: NwgZon["vy"]) => nwgZon(nr, spec.print.zone)?.vy === vy;

/** Klubbens eget tryck på produkten, uträknat en gång per specifikation. */
const platser = new Map<string, Promise<NwgTryck | null>>();
function klubbtrycket(spec: GarmentSpec): Promise<NwgTryck | null> {
  const nyckel = createHash("md5").update(plaggStampel() + JSON.stringify(spec)).digest("hex");
  let hit = platser.get(nyckel);
  if (!hit) {
    hit = nwgPlats(spec).then((p) => p.tryck);
    platser.set(nyckel, hit);
    if (platser.size > 500) platser.delete(platser.keys().next().value!);
    hit.catch(() => platser.delete(nyckel));
  }
  return hit.catch(() => null);
}

export type NamnKontroll = { ok: true; tryck: Trycktext[]; ritade: Persontryck[] } | { ok: false; fel: string; /** Det är tillvalet på produkten som inte går, inte det här namnet. */ produkten?: true };

/**
 * Går namnet och numret att trycka på produkten? Tecknen mot typsnittet, storleken mot ytan, ytan mot New Waves regler
 * och bildgranskarens besked, och platsen mot klubbens eget tryck. Ger trycket som ska frysas i ordern.
 */
export async function kontrolleraTryck(plagg: NonNullable<ReturnType<typeof tryckplagg>>, val: NamnNummer, p: Personlig, bolag: string | null): Promise<NamnKontroll> {
  const { spec, nr, farg } = plagg;
  const tryck = await losTryck(spec, val, bolag);
  const ritade: Persontryck[] = [];
  const nej = (fel: string): NamnKontroll => ({ ok: false, fel, produkten: true });
  for (const t of tryck) {
    if (!t.delar.every((d) => arTypsnittRef(d.typsnitt))) return nej("Typsnittet finns inte.");
    for (const d of t.delar) {
      const saknas = await saknadeTecken(d.typsnitt, d.vad === "namn" ? p.namn : (p.nummer ?? "")).catch(() => null);
      if (!saknas) return nej("Typsnittet går inte att läsa.");
      if (saknas.length) return { ok: false, fel: `Typsnittet saknar ${saknas.join(" ")}. Skriv ${d.vad === "namn" ? "namnet" : "numret"} utan ${saknas.length > 1 ? "dem" : "det"}.` };
    }
    const r = await ritaTrycktext(nr, t, p);
    if (!r) continue;
    if ("fel" in r) return r.fel.startsWith("Namnet är för långt") ? { ok: false, fel: r.fel } : nej(r.fel);
    const stopp = await ytansStopp(nr, farg, r.zon);
    if (stopp) return nej(`${stopp}.`);
    const plats = kontrolleraPlats(nr, farg, r);
    if (plats.length) return nej(`${plats[0]}.`);
    // Klubbens tryck ritas bara när det sitter på samma sida av plagget.
    const eget = egetPa(spec, nr, r.zon.vy) ? await klubbtrycket(spec) : null;
    if (eget && korsar(eget.ruta, r.ruta)) return nej(`${t.delar.length > 1 ? "Namnet och numret" : t.delar[0].vad === "namn" ? "Namnet" : "Numret"} ligger över klubbens tryck. Välj en annan plats.`);
    ritade.push(r);
  }
  // Två ytor på samma sida får inte heller ligga över varandra ("vänster bröst" inuti "mitt på bröstet").
  for (const [i, a] of ritade.entries()) if (ritade.slice(i + 1).some((b) => a.zon.vy === b.zon.vy && korsar(a.ruta, b.ruta))) return nej("Namnet och numret ligger över varandra. Välj andra platser.");
  return { ok: true, tryck, ritade };
}

/** Ett namn och nummer som visar tillvalet när inget är ifyllt. */
export const exempel = (val: Pick<NamnNummer, "namn" | "nummer" | "somSkrivet">): Personlig => ({ namn: val.namn ? (val.somSkrivet ? "Andersson" : "ANDERSSON") : "", ...(val.nummer ? { nummer: "10" } : {}) });

/**
 * Plagget med klubbens tryck och personens namn och nummer på, som JPEG. Sitter de på olika sidor av plagget ligger
 * vyerna bredvid varandra i samma bild.
 */
export async function namnbild(plagg: NonNullable<ReturnType<typeof tryckplagg>>, ritade: Persontryck[], size: number): Promise<Buffer | null> {
  const { spec, nr, farg } = plagg;
  const base = baseById(spec.product.baseId);
  const vyer = [...new Set(ritade.map((r) => r.zon.vy))].slice(0, 2);
  if (!base || !vyer.length) return null;
  const bilder = await Promise.all(
    vyer.map(async (vy) => {
      const foto = await nwgFotoKvadrat(nr, farg.kod, vy, size);
      if (!foto) return null;
      let data = foto.data;
      if (egetPa(spec, nr, vy)) {
        const art = await garmentArt(spec, 1200);
        const med = art ? await nwgMockup(base, art.png, size, spec.print.zone, farg.hex, spec.print.justering) : null;
        if (med) data = med;
      }
      for (const r of ritade.filter((x) => x.zon.vy === vy)) data = await tryckPaFoto({ data, ruta: foto.ruta }, { zon: r.zon, breddMm: r.breddMm, ruta: r.ruta, hex: farg.hex, nr, fargkod: farg.kod }, await png(r, Math.max(200, r.ruta.w * foto.ruta.w * size * 3)), size);
      return data;
    }),
  );
  const klara = bilder.filter((b): b is Buffer => Boolean(b));
  if (!klara.length) return null;
  if (klara.length === 1) return klara[0];
  return sharp({ create: { width: size * klara.length, height: size, channels: 3, background: "#ffffff" } })
    .composite(klara.map((input, i) => ({ input, left: i * size, top: 0 })))
    .jpeg({ quality: 86 })
    .toBuffer();
}

/** Ytorna på plagget som går att välja, med mått – i den ordning de brukar användas för namn och nummer. */
export const YTORDNING: readonly Yta[] = ["rygg-hel", "rygg", "brost", "vanster", "hoger", "vanster-rek", "hoger-rek", "arm", "arm-hoger"];
export function valbaraYtor(nr: string): { id: Yta; namn: string; breddCm: number; hojdCm: number }[] {
  const zoner = nwgZoner(nr);
  return YTORDNING.flatMap((id) => {
    const z = ytan(nr, id);
    // New Waves lägre yta på bröstet är samma plats som den utökade: den erbjuds bara när den högre inte finns.
    if (!z || (id.endsWith("-rek") && zoner.some((x) => nwgMotorId(x) === id.slice(0, -4)))) return [];
    return [{ id, namn: z.yta, breddCm: z.breddCm!, hojdCm: z.hojdCm! }];
  });
}
