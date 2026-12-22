import sharp from "sharp";
import { z } from "zod";
import { egenAvBas, iFotot } from "@/lib/egna/bas";
import { egenBasId, egnaLage, laddaEgna, lasBasId } from "@/lib/egna/lager";
import { VisaFel } from "@/lib/fel";
import { nwgData } from "@/lib/nwg/bas";
import { nwgPlagg } from "@/lib/nwg/sortiment";
import type { Vinkel } from "@/lib/nwg/types";
import { query, tx } from "@/lib/poc/db";
import { andas, type Frilagd, frilagg } from "./frilagg";
import { gemensamRatt, hamtaMall, type Mall, mallFoto, MAX_YTOR, nyMall, plaggfarg, sparaGrupp, UTGANGEN, utgangen } from "./mallar";
import type { Pt, Yta } from "./motor";
import { GRUPPFORMAT, type Gruppformat, MAX_I_GRUPP, type Uppstallningen } from "./uppstallning";

/**
 * Gruppbilden (New Waves krav U2 16.3 och 16.6): flera produkter eller färger i samma bild, uppställda av mallarnas egna
 * foton. Produkterna friläggs (./frilagg.ts), ställs i sin rätta storlek mot varandra på en bakgrund med skugga, och
 * varje produkts ytor följer med. Resultatet är en vanlig mall: motivet läggs på varje plagg av samma motor, och det
 * som står framför täcker trycket, med skuggan det kastar.
 */

const hex = z.string().regex(/^#[0-9A-F]{6}$/);
export const UppstallningSchema = z.object({
  format: z.enum(Object.keys(GRUPPFORMAT) as [Gruppformat, ...Gruppformat[]]),
  bakgrund: hex,
  skugga: z.enum(["golv", "vagg"]),
  breddCm: z.number().min(3).max(5000),
  delar: z.array(z.object({ mall: z.string().regex(/^bm-[a-f0-9]{12}$/), x: z.number().min(-0.5).max(1.5), y: z.number().min(-0.2).max(1.6), cm: z.number().min(1).max(400) })).min(1).max(MAX_I_GRUPP),
});

// ── Produkterna ─────────────────────────────────────────────────────────────

const minne = new Map<string, Promise<Frilagd>>();
/** Mallens produkt frilagd. Ett foto ändras aldrig i en mall, så de senaste hålls i minnet medan gruppen byggs. */
export function frilagdMall(mall: Mall, foto: Buffer): Promise<Frilagd> {
  let hit = minne.get(mall.id);
  if (!hit) {
    hit = frilagg(foto, { skugga: !mall.kalla?.startsWith("nwg:") });
    minne.set(mall.id, hit);
    if (minne.size > 16) minne.delete(minne.keys().next().value!);
    hit.catch(() => minne.delete(mall.id));
  }
  return hit;
}

/** Hur hög den frilagda produkten är i verkligheten, i centimeter. Null när måttet inte finns i underlaget. */
export async function produktensCm(mall: Pick<Mall, "companyId" | "kalla" | "bredd" | "hojd" | "ytor">, f: Pick<Frilagd, "ruta">): Promise<number | null> {
  const [slag, a, b, c] = (mall.kalla ?? "").split(":");
  if (slag === "nwg") {
    const plagg = nwgPlagg(a)?.farger.find((x) => x.kod === b)?.bilder[c as Vinkel];
    const cm = nwgData(a)?.hojdCm;
    return plagg && cm ? Math.round(cm * (f.ruta.h / plagg.ruta.h) * 10) / 10 : null;
  }
  // En egen produkt: ytan är angiven i millimeter, och resten av fotot är i samma skala.
  const y = mall.ytor.find((x) => x.egen);
  const id = y?.egen ? lasBasId(y.egen.bas)?.id : undefined;
  if (id && !egnaLage().produkter.some((p) => p.id === id)) await laddaEgna();
  const nu = id ? egnaLage().produkter.find((p) => p.id === id) : undefined;
  const e = y?.egen ? (egenAvBas(y.egen.bas) ?? (nu && egenAvBas(egenBasId(nu)))) : null;
  if (e?.companyId !== mall.companyId) return null;
  const yta = e?.data.ytor.find((x) => x.id === y!.egen!.yta);
  const foto = e?.data.farger.find((x) => x.hex === y!.egen!.farg)?.foton[yta?.vy ?? "fram"];
  if (!yta || !foto) return null;
  const cmPerPx = yta.breddMm / 10 / (iFotot(yta, foto.ruta).w * mall.bredd);
  return Math.round(cmPerPx * f.ruta.h * mall.hojd * 10) / 10;
}

// ── Bilden ──────────────────────────────────────────────────────────────────

/** En gråskala i bildens storlek, en byte per bildpunkt: gruppens bilder är stora och ska rymmas i minnet. */
type Gra = Uint8Array;
const suddig = async (g: Gra, W: number, H: number, sigma: number): Promise<Gra> =>
  new Uint8Array(await sharp(Buffer.from(g.buffer, g.byteOffset, g.length), { raw: { width: W, height: H, channels: 1 } }).blur(Math.max(0.4, sigma)).extractChannel(0).raw().toBuffer());

/** En produkts plats i bilden, i bildpunkter: övre vänstra hörnet och skalan från det frilagda fotot. */
function platsen(d: Uppstallningen["delar"][number], f: Pick<Frilagd, "bredd" | "hojd">, breddCm: number, W: number, H: number) {
  const h = Math.max(4, Math.round((d.cm / breddCm) * W));
  const w = Math.max(4, Math.round((h * f.bredd) / f.hojd));
  return { x: Math.round(d.x * W - w / 2), y: Math.round(d.y * H - h), w, h, skala: h / f.hojd };
}

export type Gruppunderlag = { mall: Mall; foto: Buffer };
/** `platser`: kvadraten i bilden som är varje produkts eget foto. */
export type Gruppbild = { foto: Buffer; bredd: number; hojd: number; ytor: Yta[]; platser: NonNullable<Yta["lager"]>[]; tack: Buffer[] };

/**
 * Gruppen som ett foto, med produkternas ytor flyttade till sina platser och en bild per produkt av det som täcker den
 * (rött) och skuggan som faller på den (grönt, 255 = ingen).
 */
export async function ritaGrupp(upp: Uppstallningen, underlag: Gruppunderlag[], o: { liten?: number } = {}): Promise<Gruppbild> {
  const full = GRUPPFORMAT[upp.format];
  const k = o.liten ? Math.min(1, o.liten / Math.max(full.bredd, full.hojd)) : 1;
  const [W, H] = [Math.round(full.bredd * k), Math.round(full.hojd * k)];
  const N = W * H;
  const n = parseInt(upp.bakgrund.slice(1), 16);
  const bg = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const bild = new Uint8ClampedArray(N * 3);
  // Vit är vit, för webbshoppen. En färgad bakgrund mörknar lite nedåt, som ett papper som svänger ut mot kameran, och
  // får ett svagt korn som döljer trappstegen i övergången.
  const vit = bg.every((v) => v >= 250);
  let fro = 20_261_222;
  for (let y = 0; y < H; y++) {
    const t = Math.max(0, Math.min(1, (y / H - 0.5) / 0.5));
    const ton = vit ? 1 : 1.015 - 0.075 * t * t * (3 - 2 * t);
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      fro = (Math.imul(fro, 1_103_515_245) + 12_345) & 0x7fffffff;
      const korn = vit ? 0 : ((fro >> 8) / 0x7fffff - 0.5) * 1.6;
      for (let c = 0; c < 3; c++) bild[p * 3 + c] = Math.min(255, bg[c] * ton) + korn;
    }
  }

  const lager: { plats: ReturnType<typeof platsen>; f: Frilagd; u: Gruppunderlag }[] = [];
  /** Per produkt: hur täckt den är av det som står framför (255 = helt) och ljuset som är kvar under skuggorna. */
  const tackt: Gra[] = [];
  const ljus: Gra[] = [];
  const bakom = new Uint8Array(N);
  for (const [i, d] of upp.delar.entries()) {
    const u = underlag[i];
    const f = await frilagdMall(u.mall, u.foto);
    const plats = platsen(d, f, upp.breddCm, W, H);
    const stor = await sharp(f.png).resize(plats.w, plats.h, { fit: "fill", kernel: plats.skala < 1 ? "lanczos3" : "mitchell" }).raw().toBuffer();
    // Produktens form i gruppens storlek; det som går utanför klipps.
    const alfa = new Uint8Array(N);
    const [xa, xb, ya, yb] = [Math.max(0, -plats.x), Math.min(plats.w, W - plats.x), Math.max(0, -plats.y), Math.min(plats.h, H - plats.y)];
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) alfa[(y + plats.y) * W + x + plats.x] = stor[(y * plats.w + x) * 4 + 3];
    await andas();
    const m = Math.min(plats.w, plats.h);
    const kvar = new Float32Array(N).fill(1);
    // Skuggan på det som ligger bakom: tät intill kanten och mjuk längre ut. Ljuset kommer snett uppifrån vänster.
    const [tat, mjuk] = [await suddig(alfa, W, H, m * 0.014), await suddig(alfa, W, H, m * 0.05)];
    const [ax, ay, bx, by] = [m * 0.006, m * 0.01, m * 0.02, m * 0.035].map(Math.round);
    const vagg = upp.skugga === "vagg";
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        // En produkt som står på golvet kastar bara skugga på dem bakom, inte på bakgrunden.
        const pa = vagg ? Math.max(0.75, bakom[p] / 255) : bakom[p] / 255;
        if (!pa) continue;
        const s = (x >= ax && y >= ay ? 0.36 * tat[p - ay * W - ax] : 0) + (x >= bx && y >= by ? 0.26 * mjuk[p - by * W - bx] : 0);
        if (s > 0.5) kvar[p] = 1 - (s / 255) * pa;
      }
    if (!vagg && !f.skugga) {
      // Markskuggan: produktens underkant tryckt platt mot golvet, mörkast där den står.
      const bredd = new Uint8Array(plats.w);
      for (let x = 0; x < plats.w; x++) for (let y = Math.round(plats.h * 0.9); y < plats.h; y++) bredd[x] = Math.max(bredd[x], stor[(y * plats.w + x) * 4 + 3]);
      const platt = (hojd: number, ned: number) => {
        const ut = new Uint8Array(N);
        const [r, cy] = [Math.max(1, hojd / 2), plats.y + plats.h + ned];
        for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) {
          const halv = (plats.w / 2) * Math.sqrt(Math.max(0, 1 - ((y - cy) / r) ** 2));
          for (let x = Math.max(0, Math.ceil(plats.w / 2 - halv)); x < Math.min(plats.w, plats.w / 2 + halv); x++) if (plats.x + x >= 0 && plats.x + x < W) ut[y * W + plats.x + x] = bredd[x];
        }
        return ut;
      };
      const [nara, bred] = [await suddig(platt(m * 0.035, -m * 0.004), W, H, m * 0.008), await suddig(platt(m * 0.12, m * 0.012), W, H, m * 0.035)];
      for (let p = 0; p < N; p++) if (nara[p] || bred[p]) kvar[p] *= (1 - (0.5 * nara[p]) / 255) * (1 - (0.34 * bred[p]) / 255);
    }
    await andas();
    // Skuggan faller på allt som redan står där, sedan läggs produkten överst.
    for (let p = 0; p < N; p++) {
      const k = kvar[p];
      if (k < 0.999) {
        for (let c = 0; c < 3; c++) bild[p * 3 + c] *= k;
        for (const l of ljus) l[p] = Math.round(l[p] * k);
      }
      const a = alfa[p];
      if (!a) continue;
      for (const t of tackt) t[p] = 255 - Math.round(((255 - t[p]) * (255 - a)) / 255);
      if (a > bakom[p]) bakom[p] = a;
    }
    for (let y = ya; y < yb; y++)
      for (let x = xa; x < xb; x++) {
        const q = (y * plats.w + x) * 4;
        const a = stor[q + 3] / 255;
        if (!a) continue;
        const p = ((y + plats.y) * W + x + plats.x) * 3;
        for (let c = 0; c < 3; c++) bild[p + c] = bild[p + c] * (1 - a) + stor[q + c] * a;
      }
    // Utanför produkten finns inget att trycka på.
    tackt.push(alfa.map((a) => 255 - a));
    ljus.push(new Uint8Array(N).fill(255));
    lager.push({ plats, f, u });
  }

  const foto = await sharp(Buffer.from(bild.buffer), { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
  const tack: Buffer[] = [];
  for (const i of lager.keys()) {
    await andas();
    const t = Buffer.alloc(N * 3);
    for (let p = 0; p < N; p++) {
      t[p * 3] = tackt[i][p];
      t[p * 3 + 1] = ljus[i][p];
    }
    tack.push(await sharp(t, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 7 }).toBuffer());
  }
  const ytor: Yta[] = [];
  // Ytan heter det som skiljer produkten från de andra: färgen när plagget är detsamma, och den först när den syns bäst.
  const namn = lager.map((l) => l.u.mall.namn.replace(/\s*\((OCS|RCS|OCS-RCS)\)/g, "").split(" · "));
  const antal = (d: string) => namn.filter((x) => x.includes(d)).length;
  const etikett = (i: number) => {
    const skiljer = namn[i].filter((d) => antal(d) < namn.length || new Set(namn.map((x) => x.join())).size < 2);
    return (skiljer.length ? skiljer.sort((a, b) => antal(a) - antal(b)).slice(0, 2) : [lager[i].u.mall.ytor[0]?.etikett ?? "Yta"]).join(" · ");
  };
  const platser: Gruppbild["platser"] = [];
  for (const [i, l] of lager.entries()) {
    const flyttade = await flyttaYtor(l.u, l.f, l.plats, i, W, H, etikett(i));
    ytor.push(...flyttade.ytor);
    platser.push(flyttade.lager);
  }
  return { foto, bredd: W, hojd: H, ytor, platser, tack };
}

/** Mallens ytor där produkten står i gruppen. */
async function flyttaYtor(u: Gruppunderlag, f: Frilagd, plats: { x: number; y: number; h: number }, nr: number, W: number, H: number, kort: string): Promise<{ ytor: Yta[]; lager: NonNullable<Yta["lager"]> }> {
  const { mall } = u;
  // Hela fotot i gruppens storlek. Det frilagda kan vara gjort ur ett mindre foto än mallens.
  const bh = plats.h / f.ruta.h;
  const bw = (bh * mall.bredd) / mall.hojd;
  const [x0, y0] = [plats.x - f.ruta.x * bw, plats.y - f.ruta.y * bh];
  const r = (v: number) => Math.round(v * 100_000) / 100_000;
  const pt = (p: Pt): Pt => [r((x0 + p[0] * bw) / W), r((y0 + p[1] * bh) / H)];
  const s = Math.max(bw, bh);
  const lager = { nr, x: r((x0 - (s - bw) / 2) / W), y: r((y0 - (s - bh) / 2) / H), s: r(s / W) };
  const ytor = await Promise.all(
    mall.ytor.map(async (y): Promise<Yta> => {
      let yta: Yta["yta"];
      if ("quad" in y.yta) yta = { ...y.yta, quad: y.yta.quad.map(pt) as [Pt, Pt, Pt, Pt] };
      else {
        const [cx, cy] = pt([y.yta.cx, y.yta.cy]);
        yta = { ...y.yta, cx, cy, w: r((y.yta.w * bw) / W), h: r((y.yta.h * bh) / H), ...(y.yta.round ? { round: { r: r((y.yta.round.r * bw) / W), e: y.yta.round.e } } : {}) };
      }
      return {
        ...y,
        id: `p${nr + 1}-${y.id}`.slice(0, 40),
        etikett: `${mall.ytor.length > 1 ? `${kort.slice(0, 40)} · ${y.etikett}` : kort}`.slice(0, 60),
        yta,
        ...(y.mask ? { mask: y.mask.map((m) => m.map(pt)) } : {}),
        ...(y.klipp ? { klipp: y.klipp.map(pt) } : {}),
        fritt: true,
        plagg: await plaggfarg(y, u.foto, mall.bredd, mall.hojd),
        lager,
      };
    }),
  );
  return { ytor, lager };
}

/** Mallarna i uppställningen, med sina foton: bara bolagets egna, och ingen vars rätt har gått ut. */
export async function gruppunderlag(upp: Uppstallningen, companyId: string): Promise<Gruppunderlag[]> {
  const per = new Map<string, Gruppunderlag>();
  for (const id of new Set(upp.delar.map((d) => d.mall))) {
    const [mall, foto] = await Promise.all([hamtaMall(id, companyId), mallFoto(id, companyId)]);
    if (!mall || !foto) throw new VisaFel("En av produkterna finns inte längre.");
    if (mall.grupp || mall.typ === "detalj") throw new VisaFel("Välj enskilda produkter, inte en grupp eller en detalj.");
    if (utgangen(mall)) throw new VisaFel(`${mall.namn}: ${UTGANGEN}`);
    per.set(id, { mall, foto: foto.data });
  }
  return upp.delar.map((d) => per.get(d.mall)!);
}

/** Bygger gruppen som en ny mall, eller om en som finns (motiven på ytorna som är kvar behålls). */
export async function byggGrupp(g: { companyId: string; namn: string; upp: Uppstallningen; id?: string }, anvandare: string): Promise<Mall> {
  const underlag = await gruppunderlag(g.upp, g.companyId);
  const b = await ritaGrupp(g.upp, underlag);
  const ratt = gemensamRatt(underlag.map((u) => u.mall.ratt));
  // Fotot och det som täcker produkterna byts tillsammans: annars läggs motiven fel om något går snett mitt i.
  return tx(async (db) => {
    const mall = g.id
      ? await sparaGrupp(g.id, g.companyId, { namn: g.namn, foto: b.foto, ytor: b.ytor, platser: b.platser, grupp: g.upp, ratt }, db)
      : await nyMall({ companyId: g.companyId, namn: g.namn, typ: "grupp", foto: b.foto, ytor: b.ytor.slice(0, MAX_YTOR), grupp: g.upp, ratt }, anvandare, db);
    if (!mall) throw new VisaFel("Gruppen finns inte.");
    await query("DELETE FROM image_template_layers WHERE template_id = $1", [mall.id], db);
    for (const [nr, t] of b.tack.entries()) await query("INSERT INTO image_template_layers (template_id, nr, tack) VALUES ($1, $2, $3)", [mall.id, nr, t], db);
    return mall;
  });
}
