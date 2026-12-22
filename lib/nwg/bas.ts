import type { Justering } from "@/lib/tryck/justering";
import sharp from "sharp";
import type { Bilaga2Zone } from "@/lib/newwave/bilaga2";
import type { NwProduct } from "@/lib/newwave/catalog";
import { inFront } from "@/lib/newwave/inFront";
import { printOnPhoto, surface } from "@/lib/newwave/printSurface";
import { FOTO_VERSION } from "./farg";
import { nwgFotoKvadrat } from "./foto";
import { plaggAdmin, plaggAdminStamp } from "./plaggAdmin";
import raw from "./plagg.json";
import { snorenIBild } from "./snoren";
import { nwgPlagg, sortiment, sortimentStamp } from "./sortiment";
import type { NwgBild, NwgFarg, NwgHinder, NwgPlagg, NwgPlaggData, NwgZon, Ruta, Vinkel } from "./types";

/**
 * New Waves blankplagg som basplagg i flödet: samma form som katalogens övriga plagg (lib/newwave/catalog.ts), så att
 * klubbkollektionen, färgvalet och mockuperna går genom samma motor. Skillnaden är att fotot är plaggets eget i varje
 * färg, och att trycket bara får ligga i ytorna ur lib/nwg/plagg.json – New Waves egna, och våra uppmätta hinder.
 *
 * Tryckets plats och storlek räknas på ett enda ställe, `nwgTryck`. Mockupen, 3D-vyn, placeringsbilden och tryckfilen
 * utgår alla från det, så att det som visas är det som skickas.
 */

export const NWG_PREFIX = "nwg-";
export const isNwgBase = (p: { id: string }) => p.id.startsWith(NWG_PREFIX);
export const nwgNr = (id: string) => (id.startsWith(NWG_PREFIX) ? id.slice(NWG_PREFIX.length) : id);

const FIL = raw as unknown as Record<string, NwgPlaggData>;
/** Plaggets data: det administrerade i dashboarden (lib/nwg/plaggAdmin.ts) före lib/nwg/plagg.json. */
const DATA = new Proxy({} as Record<string, NwgPlaggData>, { get: (_t, nr: string) => plaggAdmin()[nr] ?? FIL[nr] });

/** Juniorplaggen saknar mått i API:et. Tills New Wave ger dem antas tre fjärdedelar av vuxen-t-shirtens. */
const JUNIOR = { efter: "3410010", andel: 0.75 };
const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Bröstmärkets tak. New Waves yta för vänster bröst är liten – cirka 9 × 4,5 cm – och ett märke som är högre än brett
 * blev därför bara några centimeter. Ytan är en rekommendation, ingen gräns: plagget sätter ingen största storlek, så
 * länge trycket inte hamnar på en yta som inte går att trycka på (Robin, 2 december 2026). Bredden och läget följer
 * därför New Waves yta, och höjden får vara upp till 10 cm räknat från ytans överkant (Christopher, 2 december 2026).
 * Bildgranskaren ser den högre ytan i varje färgs foto innan något skapas, som för alla ytor.
 */
const BROSTMARKE_HOJD_CM = 10;
const BROSTMARKEN = new Set(["vanster", "hoger"]);
/**
 * New Waves egen, lägre yta för bröstmärket finns kvar bredvid den utökade, med `-rek` sist i id:t ("vanster-rek").
 * Den går inte att välja, men provas på samma sida när den högre ytan är stoppad i en färg (lib/nwg/val.ts) – så att
 * ett brett och lågt märke får sitta kvar på vänster bröst i stället för att flyttas till höger.
 */
const REK = "-rek";
export const nwgRek = (id: string) => id.endsWith(REK);
function medTak(z: NwgZon, tak = BROSTMARKE_HOJD_CM): NwgZon[] {
  if (!BROSTMARKEN.has(z.id) || !z.hojdCm || z.hojdCm >= tak) return [z];
  return [{ ...z, h: Math.round(z.h * (tak / z.hojdCm) * 10_000) / 10_000, hojdCm: tak, utokad: true }, { ...z, id: `${z.id}${REK}` }];
}

/** Trycket läggs överst i ytan, som ett brösttryck sitter, i stället för mitt i den: mitt på bröstet och bröstmärket. */
export const nwgOverst = (z: Pick<NwgZon, "id" | "utokad">) => z.id === "mitt" || Boolean(z.utokad);

/** Plaggets data som den står (administrerad eller ur filen), utan bröstmärkets tak och de antagna juniormåtten. */
export const nwgRadata = (nr: string): NwgPlaggData | undefined => DATA[nr];

const data = new Map<string, NwgPlaggData | null>();
let dataStamp = "";
/** Det vi vet om plagget utöver API:et: skala, ytor, hinder och modell. Alltid med mått i cm. */
export function nwgData(nr: string): NwgPlaggData | undefined {
  if (dataStamp !== plaggAdminStamp()) {
    data.clear();
    dataStamp = plaggAdminStamp();
  }
  if (!data.has(nr)) {
    const d = DATA[nr];
    const ref = DATA[JUNIOR.efter];
    if (!d) data.set(nr, null);
    else if (d.hojdCm != null && d.breddCm != null) data.set(nr, { ...d, zoner: d.zoner.flatMap((z) => medTak(z)) });
    else if (!ref?.hojdCm || !ref.breddCm) data.set(nr, null);
    else
      data.set(nr, {
        ...d,
        matt: `antaget: ${Math.round(JUNIOR.andel * 100)} % av ${JUNIOR.efter}`,
        hojdCm: r1(ref.hojdCm * JUNIOR.andel),
        breddCm: r1(ref.breddCm * JUNIOR.andel),
        zoner: d.zoner.flatMap((z) => {
          const like = ref.zoner.find((x) => x.id === z.id);
          return like?.breddCm && like.hojdCm ? medTak({ ...z, breddCm: r1(like.breddCm * JUNIOR.andel), hojdCm: r1(like.hojdCm * JUNIOR.andel) }, r1(BROSTMARKE_HOJD_CM * JUNIOR.andel)) : [];
        }),
      });
  }
  return data.get(nr) ?? undefined;
}

/** Ytornas namn i motorn (lib/newwave/marking.ts och bilaga2.ts). */
const MOTOR_ID: Record<string, string> = { mitt: "brost", vanster: "vanster", hoger: "hoger", rygg: "rygg", "arm-v": "arm", "arm-h": "arm-hoger" };
const ZON_ID = Object.fromEntries(Object.entries(MOTOR_ID).map(([k, v]) => [v, k]));
/** Ytans namn i motorn: "mitt" heter "brost" där. */
export const nwgMotorId = (z: Pick<NwgZon, "id">) => MOTOR_ID[z.id] ?? z.id;
const DIR: Record<Vinkel, [number, number, number]> = { fram: [0, 0, 1], bak: [0, 0, -1], vanster: [1, 0, 0], hoger: [-1, 0, 0] };

/** Ytorna ett tryck får ligga i: de med mått, utom dem bildgranskaren stoppat. Huvudytan (mitt på bröstet, annars vänster bröst) först. */
export function nwgZoner(nr: string): NwgZon[] {
  const zoner = (nwgData(nr)?.zoner ?? []).filter((z) => z.breddCm && z.hojdCm && z.granskad?.godkand !== false);
  const main = zoner.find((z) => z.id === "mitt") ?? zoner.find((z) => z.id === "vanster") ?? zoner[0];
  return main ? [main, ...zoner.filter((z) => z !== main)] : [];
}

/** Ytan med motorns namn ("brost", "vanster", "rygg" …) eller vårt eget ("mitt" …). Utan namn: huvudytan. */
export function nwgZon(nr: string, zon?: string): NwgZon | undefined {
  const zoner = nwgZoner(nr);
  return (zon ? zoner.find((z) => z.id === zon || z.id === ZON_ID[zon]) : undefined) ?? zoner[0];
}

export const nwgHinder = (nr: string): NwgHinder[] => nwgData(nr)?.hinder ?? [];

/** Plaggets ytor som en nyckel för sparade mockuper: ändras ytorna ritas bilderna om. Tom för plagg som inte är New Waves. */
export const nwgStampel = (nr: string): unknown[] => {
  const z = nwgZoner(nr);
  return z.length ? [z.map((x) => [x.id, x.x, x.y, x.w, x.h]), FOTO_VERSION] : [];
};

const hexRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const isDark = (hex: string) => {
  const [r, g, b] = hexRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
};

/** Två värden som mätts lika skiljs åt med ett steg, i färgernas ordning, så att valet går att läsa tillbaka. */
function unika(varden: string[]): string[] {
  const seen = new Set<string>();
  return varden.map((v) => {
    const [r, g, b] = hexRgb(v);
    let hex = v.toUpperCase();
    for (let n = 1; seen.has(hex) && n < 30; n++) hex = `#${[r, g, b + n <= 255 ? b + n : b - n].map((x) => x.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
    seen.add(hex);
    return hex;
  });
}

/**
 * Färgerna med en unik hex var. `hexForut` är färgens värde som det stod före omräkningen till sRGB (2 december
 * 2026), unikt på samma sätt: klubbprodukter skapade dessförinnan har det sparat och hittar sin färg genom det.
 */
export function nwgFarger(p: NwgPlagg): NwgFarg[] {
  const farger = p.farger.filter((f) => f.bilder.fram);
  const nu = unika(farger.map((f) => f.hex));
  const forut = unika(farger.map((f) => f.hexForut ?? f.hex));
  return farger.map((f, i) => ({ ...f, hex: nu[i], hexForut: forut[i] }));
}

/** Färgen med just den hexen – som den står i katalogen nu, eller som den stod före omräkningen till sRGB. */
function exaktFarg(farger: NwgFarg[], hex: string): NwgFarg | undefined {
  const h = hex.toUpperCase();
  return farger.find((f) => f.hex === h) ?? farger.find((f) => f.hexForut === h);
}

/** Färgen med den hexen (som den står i katalogen, nu eller förut), annars den närmaste. */
export function nwgFarg(nr: string, hex?: string): NwgFarg | undefined {
  const p = nwgPlagg(nr);
  if (!p) return undefined;
  const farger = nwgFarger(p);
  if (!hex) return farger.find((f) => f.kod === "100") ?? farger[0];
  const exact = exaktFarg(farger, hex);
  if (exact) return exact;
  const [r, g, b] = hexRgb(hex);
  const till = (h: string) => hexRgb(h).reduce((s, v, i) => s + (v - [r, g, b][i]) ** 2, 0);
  const dist = (f: NwgFarg) => Math.min(till(f.hex), f.hexForut ? till(f.hexForut) : Infinity);
  return [...farger].sort((a, c) => dist(a) - dist(c))[0];
}

/** Färgens nuvarande hex, för ett värde som är exakt en av plaggets färger nu eller förut. Annars undefined. */
export function nwgHexNu(nr: string, hex: string): string | undefined {
  const p = nwgPlagg(nr);
  return p ? exaktFarg(nwgFarger(p), hex)?.hex : undefined;
}

export const nwgFotoUrl = (nr: string, fargkod: string, vinkel: Vinkel, size?: number) => `/api/v1/nwg/foto/${nr}/${fargkod}-${vinkel}.jpg${size ? `?s=${size}` : ""}`;

/** Plaggets ruta i den kvadratiska bilden (fotot med vit botten ut till en kvadrat), i andelar av kvadraten. */
export function kvadratRuta(b: NwgBild): Ruta {
  const side = Math.max(b.bredd, b.hojd);
  const [ox, oy] = [(side - b.bredd) / 2, (side - b.hojd) / 2];
  return { x: (ox + b.ruta.x * b.bredd) / side, y: (oy + b.ruta.y * b.hojd) / side, w: (b.ruta.w * b.bredd) / side, h: (b.ruta.h * b.hojd) / side };
}

export type NwgTryck = {
  zon: NwgZon;
  /** Tryckets mått, på tiondels millimetern. Tryckfilens sida är exakt så stor. */
  breddMm: number;
  hojdMm: number;
  /** Tryckets ruta i andelar av plaggets ruta i zonens vy. */
  ruta: Ruta;
  /** Avståndet från plaggets överkant till tryckets överkant, och från plaggets mitt till tryckets mitt (0 = centrerat), i cm. */
  franOverkantCm: number;
  franMittenCm: number;
};

/**
 * Trycket i ytan: så stort som ytan tillåter med motivets proportioner (`aspect` = bredd genom höjd), centrerat i
 * sidled. Mitt på bröstet och som bröstmärke läggs det överst i ytan, som ett brösttryck sitter; i övriga ytor mitt i.
 * Med en justering (lib/tryck/justering.ts, krav 3.3) är trycket mindre och ligger någon annanstans i ytan – aldrig
 * utanför den.
 */
export function nwgTryck(nr: string, zon: string | undefined, aspect: number, j?: Justering | null): NwgTryck | undefined {
  const d = nwgData(nr);
  const z = nwgZon(nr, zon);
  if (!d?.breddCm || !d.hojdCm || !z?.breddCm || !z.hojdCm || !(aspect > 0)) return undefined;
  const skala = Math.max(0.3, Math.min(1, j?.skala ?? 1));
  const breddMm = Math.floor(Math.min(z.breddCm, z.hojdCm * aspect) * skala * 100) / 10;
  const hojdMm = Math.round((breddMm / aspect) * 10) / 10;
  const [w, h] = [(z.w * breddMm) / 10 / z.breddCm, (z.h * hojdMm) / 10 / z.hojdCm];
  // Platsen i ytans fria utrymme: −1 vänster/överst, 1 höger/nederst. Utan justering: mitten i sidled, överst i bröstytorna.
  const fx = Math.max(-1, Math.min(1, j?.x ?? 0));
  const fy = Math.max(-1, Math.min(1, j?.y ?? (nwgOverst(z) ? -1 : 0)));
  const ruta = { x: z.x + ((z.w - w) * (1 + fx)) / 2, y: z.y + ((z.h - h) * (1 + fy)) / 2, w, h };
  return { zon: z, breddMm, hojdMm, ruta, franOverkantCm: r1(ruta.y * d.hojdCm), franMittenCm: r1((ruta.x + ruta.w / 2 - 0.5) * d.breddCm) };
}

/** En ruta i plaggets ruta → samma ruta i bilden (eller kvadraten) där plagget har rutan `plagg`. */
export const iBild = (r: Ruta, plagg: Ruta): Ruta => ({ x: plagg.x + r.x * plagg.w, y: plagg.y + r.y * plagg.h, w: r.w * plagg.w, h: r.h * plagg.h });

const bas = new Map<string, NwProduct | null>();
let basStamp = "";

/** Blankplagget som basplagg, eller undefined om det saknas i sortimentet eller inte har några ytor än. */
export function nwgBas(id: string): NwProduct | undefined {
  const stamp = `${sortimentStamp()}|${plaggAdminStamp()}`;
  if (stamp !== basStamp) {
    bas.clear();
    basStamp = stamp;
  }
  if (!bas.has(id)) bas.set(id, bygg(id) ?? null);
  return bas.get(id) ?? undefined;
}

function bygg(id: string): NwProduct | undefined {
  const nr = nwgNr(id);
  const p = nwgPlagg(nr);
  const d = nwgData(nr);
  const zoner = nwgZoner(nr);
  const farg = nwgFarg(nr);
  const bild = farg?.bilder.fram;
  if (!p || !d?.breddCm || !d.hojdCm || !zoner.length || !farg || !bild) return undefined;
  const main = zoner[0];
  const plagg = kvadratRuta(bild);
  const off = (v: number) => Math.round(v * 1000) / 1000 || 0;
  const bilaga2: Bilaga2Zone[] = zoner.map((z) => ({
    id: MOTOR_ID[z.id] ?? z.id,
    label: nwgRek(z.id) ? `${z.yta}, New Waves yta` : z.yta,
    widthMm: Math.round(z.breddCm! * 10),
    heightMm: Math.round(z.hojdCm! * 10),
    techniques: ["transfer"],
    dir: DIR[z.vy],
    // Bärarens vänstra sida är +X: framifrån ligger den till höger i bilden, bakifrån till vänster.
    offset: [z.vy === "fram" ? off(z.x + z.w / 2 - 0.5) : z.vy === "bak" ? off(0.5 - z.x - z.w / 2) : 0, off(0.5 - z.y - z.h / 2)],
    startCm: z.breddCm!,
  }));
  const yta = (z: NwgZon) => {
    const r = iBild(z, plagg);
    return surface({ cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, bend: z.breddCm! > 15 ? 14 : 6, top: nwgOverst(z) });
  };
  const [mitt, vanster] = [zoner.find((z) => z.id === "mitt"), zoner.find((z) => z.id === "vanster")];
  return {
    id,
    name: p.namn.replace(/ Unisex$/, ""),
    category: "New Wave",
    kind: "top",
    garmentColor: farg.namn,
    garmentHex: farg.hex,
    dark: isDark(farg.hex),
    // New Wave sätter priserna. 0 betyder att priset inte är känt här.
    priceSek: 0,
    sizes: p.storlekar.map((s) => s.namn),
    printArea: { widthCm: main.breddCm!, heightCm: main.hojdCm!, method: "Transfer" },
    bilaga2,
    seasons: ["vår", "sommar", "höst", "vinter"],
    use: "",
    photo: nwgFotoUrl(nr, farg.kod, "fram"),
    print: yta(main),
    ...(mitt && vanster ? { chest: yta(vanster), center: yta(mitt) } : {}),
    model: d.modell ? `/newwave/models/${d.modell}` : null,
    zone: { dir: DIR[main.vy], offset: bilaga2[0].offset, ...(d.hinder.length ? { clearCm: 0.5 } : {}) },
    sizeCm: Math.round(Math.max(d.breddCm, d.hojdCm)),
    printCm: main.breddCm!,
  };
}

/** Alla blankplagg som går att trycka på: de finns i sortimentet och har ytor och mått. */
export function nwgBaser(): { plagg: NwgPlagg; bas: NwProduct; farger: NwgFarg[] }[] {
  return (sortiment()?.plagg ?? []).flatMap((plagg) => {
    const b = nwgBas(`${NWG_PREFIX}${plagg.nr}`);
    return b ? [{ plagg, bas: b, farger: nwgFarger(plagg) }] : [];
  });
}

/** Plagg i sortimentet som ännu inte går att trycka på, och varför – för integrationssidan. */
export function nwgEjKlara(): { nr: string; namn: string; skal: string }[] {
  return (sortiment()?.plagg ?? []).flatMap((p) => (nwgBas(`${NWG_PREFIX}${p.nr}`) ? [] : [{ nr: p.nr, namn: p.namn, skal: !DATA[p.nr] ? "saknar ytor och mått hos oss" : !nwgZoner(p.nr).length ? "ingen godkänd yta" : "saknar foto framifrån" }]));
}

/**
 * Plaggets eget foto i färgen `garment`, i zonens vinkel, med trycket på – som JPEG i `size` punkter. Trycket ligger
 * där `nwgTryck` säger och är så stort som det trycks. Fotots ljus och veck syns i trycket, som i övriga mockuper.
 * Hänger huvans snören över ytan läggs de tillbaka ovanpå trycket, som de hänger på plagget (lib/nwg/snoren.ts).
 */
export async function nwgMockup(base: NwProduct, art: Buffer, size: number, zon: string | undefined, garment: string, j?: Justering | null): Promise<Buffer | null> {
  const nr = nwgNr(base.id);
  const farg = nwgFarg(nr, garment);
  const meta = await sharp(art).metadata();
  const t = nwgTryck(nr, zon, (meta.width || 1) / (meta.height || 1), j);
  if (!farg || !t) return null;
  // Finns inte vinkeln i den färgen visas trycket framifrån i stället för inte alls.
  const vy = farg.bilder[t.zon.vy] ? t.zon.vy : "fram";
  const foto = await nwgFotoKvadrat(nr, farg.kod, vy, size);
  if (!foto) return null;
  if (vy !== t.zon.vy) return foto.data;
  return tryckPaFoto(foto, { ...t, hex: farg.hex, nr, fargkod: farg.kod }, art, size);
}

/** Trycket på plaggets foto (`foto.data`, `size` × `size`), där det sitter och så stort som det trycks. Också för namn och nummer (lib/namn/tryck.ts). */
export async function tryckPaFoto(foto: { data: Buffer; ruta: Ruta }, t: Pick<NwgTryck, "zon" | "breddMm" | "ruta"> & { hex: string; nr: string; fargkod: string }, art: Buffer, size: number): Promise<Buffer> {
  const r = iBild(t.ruta, foto.ruta);
  const s = surface({ cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, bend: t.breddMm > 150 ? 14 : 6 });
  const [photo, logo] = await Promise.all([
    sharp(foto.data).resize(size, size, { fit: "fill" }).ensureAlpha().raw().toBuffer(),
    sharp(art)
      .resize(Math.max(1, Math.round(r.w * size * 2)), Math.max(1, Math.round(r.h * size * 2)), { fit: "fill" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
  ]);
  const out = printOnPhoto(s, { data: photo, width: size, height: size }, { data: logo.data, width: logo.info.width, height: logo.info.height }, { dark: isDark(t.hex), soft: true });
  const snoren = t.zon.snorenOvanpa && t.zon.vy === "fram" ? snorenIBild(t.nr, t.fargkod, foto.ruta, size) : null;
  if (snoren) await inFront(new Uint8ClampedArray(out.buffer, out.byteOffset, out.byteLength), new Uint8ClampedArray(photo.buffer, photo.byteOffset, photo.byteLength), size, size, snoren);
  return sharp(Buffer.from(out.buffer, out.byteOffset, out.byteLength), { raw: { width: size, height: size, channels: 4 } })
    .jpeg({ quality: 86 })
    .toBuffer();
}
