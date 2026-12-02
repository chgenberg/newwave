import { readFileSync, statSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { nwgBild, nwgBildadress, NwgFel, nwgGet } from "./client";
import { adobeHexTillSrgb, profilAv } from "./farg";
import { type NwgBild, type NwgBildyta, type NwgFarg, type NwgPlagg, type NwgSortiment, type Ruta, VINKEL_AV, VINKLAR, type Vinkel } from "./types";

/**
 * New Waves blankplagg som vi har dem hos oss: ett plagg per produktnummer, med färger, storlekar, SKU:er och
 * produktfoton. `synkaSortiment()` hämtar alla SKU:er ur `GET /garments`, mäter plaggets ruta och färg i varje foto
 * och skriver .data/nwg/sortiment.json. `sortiment()` läser filen, och läser om den när den ändras.
 */

/**
 * Sortimentet på volymen (i produktion /app/.data, som är beständig). Skrivs atomiskt (en ny fil som byter namn), så
 * att den aldrig läses halvskriven. `NWG_SORTIMENT_FILE` pekar ut en annan fil, för prov med ett eget sortiment.
 */
export const SORTIMENT_FILE = process.env.NWG_SORTIMENT_FILE?.trim() || path.join(process.cwd(), ".data", "nwg", "sortiment.json");

// ── Svaret från API:et ──────────────────────────────────────────────────────

const PER_SIDA = 100;
/** Spärr mot en sidräkning som aldrig tar slut. I dag är det 13 sidor. */
const MAX_SIDOR = 300;
/** Så många bilder hämtas samtidigt. */
const SAMTIDIGT = 6;
/** Koderna hamnar i nycklar, adresser och filnamn: bara bokstäver och siffror. */
const KOD = /^[A-Za-z0-9]{1,20}$/;

const Kod = z.union([z.string(), z.number()]).transform((v) => String(v).trim());
const KodNamn = z.object({ code: Kod, name: z.string().nullish() });

const ApiBild = z.object({
  angle: z.string(),
  url: z.string(),
  measurement: z.object({ x: z.number(), y: z.number(), x2: z.number(), y2: z.number(), lengthCm: z.number() }).nullish(),
  /** Ytorna New Wave ritat in i bilden. Typen stavas `preffered` i API:et och kan ha en kommentar efter ett understreck. */
  areas: z.array(z.object({ type: z.string().nullish(), x: z.number(), y: z.number(), width: z.number(), height: z.number() })).nullish(),
});
type ApiBild = z.infer<typeof ApiBild>;

/**
 * API:ets yttyp som vår: delen före ett understreck avgör, resten är en kommentar ("preffered_Left chest"). En yta
 * utan typ räknas som rekommenderad, som före typerna fanns. En typ vi inte känner ger null.
 */
export function ytTyp(type: string | null | undefined): Pick<NwgBildyta, "typ" | "not"> | null {
  const [bas, ...rest] = (type ?? "").trim().split("_");
  const not = rest.join(" ").trim();
  const b = bas.toLowerCase().replace(/[^a-z]/g, "");
  const typ = !b || b === "preffered" || b === "preferred" ? "rekommenderad" : b === "constrained" ? "grans" : b === "nonprintable" ? "ejtryck" : null;
  return typ ? { typ, ...(not ? { not } : {}) } : null;
}

/** En SKU ur `GET /garments`. Färgens namn kan saknas, och bilderna läses var för sig så att en trasig inte fäller SKU:n. */
const ApiSku = z.object({
  sku: z.string(),
  gtin: Kod.nullish(),
  productNumber: Kod,
  name: z.string().nullish(),
  color: KodNamn,
  size: KodNamn,
  applicationAreas: z.array(z.string()).nullish(),
  images: z.array(z.unknown()).nullish(),
});
type ApiSku = z.infer<typeof ApiSku>;

const ApiSida = z.object({ totalPages: z.number().optional(), totalItems: z.number().optional(), items: z.array(z.unknown()) });

/** Alla SKU:er, sida för sida. Rader som inte går att läsa hoppas över och räknas. */
async function hamtaSkuer(): Promise<{ rader: ApiSku[]; olasta: number }> {
  const rader = new Map<string, ApiSku>();
  let olasta = 0;
  let vantade: number | undefined;
  for (let sida = 1; sida <= MAX_SIDOR; sida++) {
    const svar = ApiSida.safeParse(await nwgGet(`/garments?page=${sida}&pageSize=${PER_SIDA}`));
    if (!svar.success) throw new NwgFel(`New Waves svar på /garments (sida ${sida}) har inte den väntade formen.`);
    vantade ??= svar.data.totalItems;
    for (const item of svar.data.items) {
      const rad = ApiSku.safeParse(item);
      if (rad.success && [rad.data.productNumber, rad.data.color.code, rad.data.size.code].every((k) => KOD.test(k))) rader.set(rad.data.sku, rad.data);
      else olasta++;
    }
    if (!svar.data.items.length || sida >= (svar.data.totalPages ?? Infinity)) break;
  }
  if (vantade !== undefined && vantade !== rader.size + olasta) console.warn(`nwg/synk: New Wave uppgav ${vantade} SKU:er men ${rader.size + olasta} kom`);
  return { rader: [...rader.values()], olasta };
}

// ── Mätningen i fotot ───────────────────────────────────────────────────────

/** Bredden som fotot mäts i. */
const MAT_BREDD = 400;
/** En bildpunkt hör till plagget när den är så här mycket mörkare än den vita bottnen i någon kanal. Klarar också vita plagg. */
const TROSKEL = 8;

/** `hex` är plaggets färg som fotots värden står, `srgb` samma färg i sRGB. */
type Matning = { bredd: number; hojd: number; ruta: Ruta; hex: string; srgb: string };

const avrunda = (v: number) => Math.round(v * 10_000) / 10_000;
const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];

/**
 * Fotots mått, plaggets ruta (allt som inte är den vita bottnen, i andelar av bilden) och plaggets färg (medianen av
 * plaggets bildpunkter i rutans mitt, 30 % × 30 %). Bilden mäts förminskad och lätt utsuddad, så att brus i den vita
 * bottnen inte räknas. Null om inget plagg syns.
 *
 * Bildvärden ger samma förhandsbild i två versioner: oftast utan färgprofil, men ibland (första gången den hämtas) med
 * originalets Adobe RGB-profil. Profilen läses därför aldrig (`ignoreIcc`), så att mätningen blir densamma vilken
 * version som än kommer. Värdena är i Adobe RGB (lib/nwg/farg.ts) och räknas om till sRGB – utom om bilden uttryckligen
 * är märkt som sRGB.
 */
async function mat(foto: Buffer): Promise<Matning | null> {
  const meta = await sharp(foto).metadata();
  // Ett foto som ligger på sidan enligt EXIF vänds rätt, och då byter måtten plats.
  const [bredd, hojd] = (meta.orientation ?? 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
  if (!bredd || !hojd) return null;
  const { data, info } = await sharp(foto, { ignoreIcc: true }).rotate().flatten({ background: "#ffffff" }).resize({ width: MAT_BREDD }).blur(1.2).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: c } = info;
  const plagg = (x: number, y: number) => {
    const i = (y * w + x) * c;
    return 255 - Math.min(data[i], data[i + 1], data[i + 2]) > TROSKEL;
  };
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!plagg(x, y)) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;

  // Färgen: rutans mitt ligger på plaggets bål, fri från ärmar, krage och mudd.
  const kanaler: [number[], number[], number[]] = [[], [], []];
  const alla: [number[], number[], number[]] = [[], [], []];
  for (let y = Math.round(y0 + rh * 0.35); y < Math.round(y0 + rh * 0.65); y++) {
    for (let x = Math.round(x0 + rw * 0.35); x < Math.round(x0 + rw * 0.65); x++) {
      const i = (y * w + x) * c;
      const hit = plagg(x, y);
      for (let k = 0; k < 3; k++) {
        alla[k].push(data[i + k]);
        if (hit) kanaler[k].push(data[i + k]);
      }
    }
  }
  // En liten ruta kan sakna plaggpunkter i mitten; då får alla punkter där räknas.
  const ur = kanaler[0].length ? kanaler : alla;
  if (!ur[0].length) return null;
  const hex = `#${ur.map((k) => median(k).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  const srgb = profilAv(meta.icc) === "srgb" ? hex : adobeHexTillSrgb(hex);
  return { bredd, hojd, ruta: { x: avrunda(x0 / w), y: avrunda(y0 / h), w: avrunda(rw / w), h: avrunda(rh / h) }, hex, srgb };
}

/** Kör `gor` för varje sak, högst `samtidigt` åt gången. */
async function parallellt<T>(saker: T[], samtidigt: number, gor: (sak: T) => Promise<void>): Promise<void> {
  let i = 0;
  const arbetare = async () => {
    while (i < saker.length) await gor(saker[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(samtidigt, saker.length) }, arbetare));
}

// ── Synken ──────────────────────────────────────────────────────────────────

type Utkast = {
  nr: string;
  namn: string | null;
  farger: Map<string, { namn: string | null; bilder: Partial<Record<Vinkel, ApiBild & { adress: string }>> }>;
  storlekar: Map<string, string>;
  ytor: string[];
  skuer: Record<string, string>;
};

/** SKU:erna samlade per produktnummer, i API:ets ordning. Av bilderna tas en per färg och vinkel; närbilderna används inte. */
function gruppera(rader: ApiSku[]): { utkast: Utkast[]; fargnamn: Map<string, string>; okandaBilder: number } {
  const perNr = new Map<string, Utkast>();
  const fargnamn = new Map<string, string>();
  let okandaBilder = 0;
  for (const rad of rader) {
    let p = perNr.get(rad.productNumber);
    if (!p) perNr.set(rad.productNumber, (p = { nr: rad.productNumber, namn: null, farger: new Map(), storlekar: new Map(), ytor: [], skuer: {} }));
    p.namn ??= rad.name?.trim() || null;
    const namn = rad.color.name?.trim() || null;
    if (namn && !fargnamn.has(rad.color.code)) fargnamn.set(rad.color.code, namn);
    let farg = p.farger.get(rad.color.code);
    if (!farg) p.farger.set(rad.color.code, (farg = { namn: null, bilder: {} }));
    farg.namn ??= namn;
    if (!p.storlekar.has(rad.size.code)) p.storlekar.set(rad.size.code, rad.size.name?.trim() || rad.size.code);
    for (const yta of rad.applicationAreas ?? []) if (!p.ytor.includes(yta)) p.ytor.push(yta);
    p.skuer[`${rad.color.code}-${rad.size.code}`] = rad.gtin ?? "";
    for (const item of rad.images ?? []) {
      const bild = ApiBild.safeParse(item);
      const vinkel = bild.success ? VINKEL_AV[bild.data.angle] : undefined;
      if (!bild.success || !vinkel || farg.bilder[vinkel]) continue;
      const adress = nwgBildadress(bild.data.url);
      if (adress) farg.bilder[vinkel] = { ...bild.data, adress };
      else okandaBilder++;
    }
  }
  return { utkast: [...perNr.values()], fargnamn, okandaBilder };
}

/** Storlekarna minst först: efter storlekskodens tal, som i New Waves egen ordning. */
const efterKod = (a: [string, string], b: [string, string]) => (Number(a[0]) || 0) - (Number(b[0]) || 0);

export type Synkresultat = { plagg: number; skuer: number; bilder: number; synkadAt: string; /** Något som behöver ses över, på svenska. */ varningar: string[] };
let pagaende: Promise<Synkresultat> | null = null;

/**
 * Hämtar hela sortimentet från New Wave och skriver det till volymen. Varje foto (förhandsbilden) hämtas en gång och
 * mäts. Ger New Wave inga plagg, eller går mer än var tionde bild inte att hämta, ligger det gamla sortimentet kvar
 * och ett fel kastas. Två synkar samtidigt delar på en körning.
 */
export function synkaSortiment(): Promise<Synkresultat> {
  pagaende ??= synka().finally(() => (pagaende = null));
  return pagaende;
}

async function synka(): Promise<Synkresultat> {
  const start = Date.now();
  const okandaTyper = new Set<string>();
  const { rader, olasta } = await hamtaSkuer();
  if (!rader.length) throw new NwgFel("New Wave gav inga plagg. Det gamla sortimentet ligger kvar.");
  const { utkast, fargnamn, okandaBilder } = gruppera(rader);

  // Varje foto mäts en gång, hur många storlekar som än delar på det.
  const adresser = [...new Set(utkast.flatMap((p) => [...p.farger.values()].flatMap((f) => Object.values(f.bilder).map((b) => b.adress))))];
  const matt = new Map<string, Matning>();
  let senasteFel = "";
  await parallellt(adresser, SAMTIDIGT, async (adress) => {
    try {
      const m = await mat(await nwgBild(adress));
      if (m) matt.set(adress, m);
      else senasteFel = "inget plagg syns i bilden";
    } catch (e) {
      senasteFel = e instanceof Error ? e.message : String(e);
    }
  });
  const utan = adresser.length - matt.size;
  if (utan > adresser.length / 10) throw new NwgFel(`${utan} av ${adresser.length} produktfoton gick inte att hämta eller mäta (${senasteFel}). Det gamla sortimentet ligger kvar.`);

  const plagg = utkast.map((p): NwgPlagg => {
    const farger = [...p.farger].map(([kod, f]): NwgFarg => {
      const bilder: Partial<Record<Vinkel, NwgBild>> = {};
      let hex: string | undefined;
      let hexForut: string | undefined;
      for (const vinkel of VINKLAR) {
        const b = f.bilder[vinkel];
        const m = b && matt.get(b.adress);
        if (!b || !m) continue;
        // Färgen tas framifrån, annars ur den första vinkeln som finns.
        hex ??= m.srgb;
        hexForut ??= m.hex;
        const ytor = (b.areas ?? []).flatMap((a): NwgBildyta[] => {
          const t = ytTyp(a.type);
          if (!t) okandaTyper.add(String(a.type));
          return t ? [{ ...t, x: a.x, y: a.y, w: a.width, h: a.height }] : [];
        });
        const yta = ytor.find((y) => y.typ === "rekommenderad");
        bilder[vinkel] = {
          url: b.adress,
          bredd: m.bredd,
          hojd: m.hojd,
          ruta: m.ruta,
          ...(b.measurement ? { matt: { x: b.measurement.x, y: b.measurement.y, x2: b.measurement.x2, y2: b.measurement.y2, langdCm: b.measurement.lengthCm } } : {}),
          ...(yta ? { yta: { x: yta.x, y: yta.y, w: yta.w, h: yta.h } } : {}),
          ...(ytor.length ? { ytor } : {}),
        };
      }
      // Namnet saknas ibland i New Waves data: då gäller namnet som samma kod har på ett annat plagg, annars koden.
      return { kod, namn: f.namn ?? fargnamn.get(kod) ?? kod, hex: hex ?? "", ...(hexForut ? { hexForut } : {}), bilder };
    });
    return { nr: p.nr, namn: p.namn ?? p.nr, farger, storlekar: [...p.storlekar].sort(efterKod).map(([kod, namn]) => ({ kod, namn })), ytor: p.ytor, skuer: p.skuer };
  });
  // En färg utan något mätbart foto lånar färgen av samma kod på ett annat plagg, annars neutralt grå.
  const hexAv = new Map<string, string>();
  for (const f of plagg.flatMap((p) => p.farger)) if (f.hex && !hexAv.has(f.kod)) hexAv.set(f.kod, f.hex);
  for (const f of plagg.flatMap((p) => p.farger)) f.hex ||= hexAv.get(f.kod) ?? "#888888";

  const fil: NwgSortiment = { v: 1, synkadAt: new Date().toISOString(), plagg };
  await mkdir(path.dirname(SORTIMENT_FILE), { recursive: true });
  const tmp = `${SORTIMENT_FILE}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(fil));
    await rename(tmp, SORTIMENT_FILE);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  last = null;

  const skuer = plagg.reduce((n, p) => n + Object.keys(p.skuer).length, 0);
  // Stämmer förhandsbildernas färger fortfarande med originalen? (New Wave har sagt att de ska rätta förhandsbilderna.)
  const fargvarning = await import("./foto").then((m) => m.fargkoll()).catch(() => null);
  // Har New Wave bytt foto på en hoodie, eller lagt till en färg, behöver snörena letas upp på nytt.
  const snorvarning = await import("./snoren").then((m) => m.snorenKoll()).catch(() => null);
  const varningar = [
    okandaTyper.size ? `New Wave har yttyper vi inte känner: ${[...okandaTyper].slice(0, 5).join(", ")}. De ytorna är inte med.` : "",
    fargvarning ?? "",
    snorvarning ?? "",
  ].filter(Boolean);
  const avvikelser = [olasta ? `${olasta} SKU:er gick inte att läsa` : "", utan ? `${utan} foton gick inte att mäta (${senasteFel})` : "", okandaBilder ? `${okandaBilder} bildadresser låg inte hos New Waves bildvärd` : "", ...varningar].filter(Boolean);
  console.log(`nwg/synk: ${plagg.length} plagg, ${skuer} SKU:er och ${matt.size} foton på ${Math.round((Date.now() - start) / 1000)} s${avvikelser.length ? ` – ${avvikelser.join(", ")}` : ""}`);
  return { plagg: plagg.length, skuer, bilder: matt.size, synkadAt: fil.synkadAt, varningar };
}

// ── Sortimentet medan servern kör ───────────────────────────────────────────

const RutaForm = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const BildForm = z.object({
  url: z.string(),
  bredd: z.number().positive(),
  hojd: z.number().positive(),
  ruta: RutaForm,
  matt: z.object({ x: z.number(), y: z.number(), x2: z.number(), y2: z.number(), langdCm: z.number() }).optional(),
  yta: RutaForm.optional(),
  ytor: z.array(RutaForm.extend({ typ: z.enum(["rekommenderad", "grans", "ejtryck"]), not: z.string().optional() })).optional(),
});
const SortimentForm = z.object({
  v: z.literal(1),
  synkadAt: z.string(),
  plagg: z.array(
    z.object({
      nr: z.string().regex(KOD),
      namn: z.string(),
      farger: z.array(
        z.object({
          kod: z.string().regex(KOD),
          namn: z.string(),
          hex: z.string().regex(/^#[0-9A-F]{6}$/),
          hexForut: z.string().regex(/^#[0-9A-F]{6}$/).optional(),
          bilder: z.object({ fram: BildForm.optional(), bak: BildForm.optional(), vanster: BildForm.optional(), hoger: BildForm.optional() }),
        }),
      ),
      storlekar: z.array(z.object({ kod: z.string(), namn: z.string() })),
      ytor: z.array(z.string()),
      skuer: z.record(z.string(), z.string()),
    }),
  ),
});

/** Hur ofta filen kontrolleras (ändringstiden), så att varje uppslag inte behöver fråga filsystemet. */
const KOLL_MS = 1000;

type Last = { stamp: string; kolladAt: number; innehall?: { data: NwgSortiment | null; perNr: Map<string, NwgPlagg> } };
let last: Last | null = null;

/** Filens stämpel just nu, kontrollerad högst en gång i sekunden. */
function kolla(): Last {
  const now = Date.now();
  if (last && now - last.kolladAt < KOLL_MS) return last;
  let stamp = "-";
  try {
    const s = statSync(SORTIMENT_FILE, { throwIfNoEntry: false });
    if (s) stamp = `${s.mtimeMs}:${s.size}`;
  } catch {}
  if (last?.stamp === stamp) last.kolladAt = now;
  else last = { stamp, kolladAt: now };
  return last;
}

function las(): NwgSortiment | null {
  let raw: string;
  try {
    raw = readFileSync(SORTIMENT_FILE, "utf8");
  } catch {
    return null;
  }
  try {
    const fil = SortimentForm.safeParse(JSON.parse(raw));
    if (fil.success) return fil.data;
    console.error("nwg/sortiment: .data/nwg/sortiment.json är ogiltig – synka om sortimentet:", fil.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  } catch (e) {
    console.error("nwg/sortiment: .data/nwg/sortiment.json går inte att läsa – synka om sortimentet:", e instanceof Error ? e.message : e);
  }
  return null;
}

function innehall() {
  const l = kolla();
  if (!l.innehall) {
    const data = l.stamp === "-" ? null : las();
    l.innehall = { data, perNr: new Map<string, NwgPlagg>((data?.plagg ?? []).map((p) => [p.nr, p])) };
  }
  return l.innehall;
}

/** Sortimentet från den senaste synken, eller null om det aldrig synkats eller filen är ogiltig. Synkron; läses om när filen ändras. */
export function sortiment(): NwgSortiment | null {
  return innehall().data;
}

/** Ett blankplagg efter produktnummer, t.ex. "3410010". */
export function nwgPlagg(nr: string): NwgPlagg | undefined {
  return innehall().perNr.get(nr);
}

/** Filens stämpel, "<ändringstid>:<storlek>" eller "-" när den saknas. Billig; till för nycklar i mellanlager som beror på sortimentet. */
export function sortimentStamp(): string {
  return kolla().stamp;
}
