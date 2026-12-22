import sharp from "sharp";
import { type Design, hamtaMall, helTyp, type Mall, mallFoto, nyMall, renderaForKlubb, UTGANGEN, utgangen } from "./mallar";
import { FORMAT, type FormatId, type iFormat, type Pt, type Yta } from "./motor";

/**
 * Detaljbilden (New Waves krav U2 16.3 och 16.6): en närbild på trycket, brodyren eller materialet, som ett utsnitt ur
 * mallens foto i fotots egen upplösning. Tyget i bilden är det som fotograferades: är utsnittet för litet säger vi nej
 * i stället för att förstora det till en suddig bild. Motivet ritas i full skärpa, med broderiets trådar i sin riktiga
 * tjocklek och halsdukens maskor en och en.
 */

/** Utsnittets kortaste sida i fotot måste vara minst så här många bildpunkter. */
export const MINST_DETALJ = 1000;
/** Ett format får förstora fotot högst så här mycket. */
export const MEST_FORSTORAT = 2.3;

/** En närbild fyller formatet. En detalj som laddades upp före närbilderna ryms hel, som den gjorde då. */
export const NARBILD = "detalj:";

/** Hur mallens bilder läggs i formaten: hela, med bakgrunden som fortsätter för en grupp, eller fyllda med motivet i bild. */
export function iFormaten(mall: Pick<Mall, "typ" | "kalla" | "grupp" | "ytor"> | null): Parameters<typeof iFormat>[2] {
  if (!mall) return { hel: true };
  if (mall.grupp) return { hel: true, kant: true };
  const narbild = mall.typ === "detalj" && mall.kalla?.startsWith(NARBILD);
  if (!narbild && helTyp(mall.typ)) return { hel: true };
  const inne = (v: number) => Math.max(0, Math.min(1, v));
  const pts = mall.ytor.flatMap((y): Pt[] => ("quad" in y.yta ? y.yta.quad : [[y.yta.cx - y.yta.w / 2, y.yta.cy - y.yta.h / 2], [y.yta.cx + y.yta.w / 2, y.yta.cy + y.yta.h / 2]]));
  const [xs, ys] = [pts.map((p) => inne(p[0])), pts.map((p) => inne(p[1]))];
  const syns = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  return narbild ? { hel: false, fokus: { x: (syns.x0 + syns.x1) / 2, y: (syns.y0 + syns.y1) / 2 } } : { hel: false, syns };
}

type Ruta = { x: number; y: number; w: number; h: number };
/** Utsnittet i bildpunkter i fotot. */
export const utsnittPx = (m: Pick<Mall, "bredd" | "hojd">, r: Ruta) => ({ bredd: Math.round(r.w * m.bredd), hojd: Math.round(r.h * m.hojd) });

/**
 * Formaten en detalj håller för: de som inte förstorar fotot för mycket. En närbild fyller formatet, en uppladdad detalj
 * ryms i det. Andra mallar har alla format, som förut.
 */
export function formatFor(mall: Pick<Mall, "typ" | "bredd" | "hojd" | "kalla">, format: readonly FormatId[]): FormatId[] {
  if (mall.typ !== "detalj") return [...format];
  const skala = mall.kalla?.startsWith(NARBILD) ? Math.max : Math.min;
  return format.filter((f) => skala(FORMAT[f].bredd / mall.bredd, FORMAT[f].hojd / mall.hojd) <= MEST_FORSTORAT);
}

const r5 = (v: number) => Math.round(v * 100_000) / 100_000;

/** Mallens ytor i utsnittet. En yta som inte syns i det följer inte med. */
export function ytorIUtsnitt(ytor: readonly Yta[], bredd: number, hojd: number, r: Ruta): Yta[] {
  const pt = (p: Pt): Pt => [r5((p[0] - r.x) / r.w), r5((p[1] - r.y) / r.h)];
  const syns = (ps: Pt[]) => {
    const [xs, ys] = [ps.map((p) => p[0]), ps.map((p) => p[1])];
    return Math.max(...xs) > 0.02 && Math.min(...xs) < 0.98 && Math.max(...ys) > 0.02 && Math.min(...ys) < 0.98;
  };
  // Kameran står kvar där den stod: räknat i utsnittets bredd är den längre bort.
  const avstand = r5((3 * Math.max(bredd, hojd)) / Math.max(r.w * bredd, r.h * hojd));
  return ytor.flatMap((y): Yta[] => {
    let yta: Yta["yta"];
    let horn: Pt[];
    if ("quad" in y.yta) {
      horn = y.yta.quad.map(pt);
      yta = { ...y.yta, quad: horn as [Pt, Pt, Pt, Pt] };
    } else {
      const [cx, cy] = pt([y.yta.cx, y.yta.cy]);
      const [w, h] = [r5(y.yta.w / r.w), r5(y.yta.h / r.h)];
      horn = [[cx - w / 2, cy - h / 2], [cx + w / 2, cy + h / 2]];
      yta = { ...y.yta, cx, cy, w, h, avstand, ...(y.yta.round ? { round: { r: r5(y.yta.round.r / r.w), e: y.yta.round.e } } : {}) };
    }
    if (!syns(horn)) return [];
    return [{ ...y, yta, ...(y.mask ? { mask: y.mask.map((m) => m.map(pt)) } : {}), ...(y.klipp ? { klipp: y.klipp.map(pt) } : {}) }];
  });
}

/**
 * Verktygets förhandsbild: hela mallen, eller en del av den (`del`) när ytan är liten på fotot och man vill se motivet
 * nära. Bara den delen ritas, så att det går lika fort.
 */
export async function forhandsbild(mall: Mall, foto: Buffer, clubId: string, design: Design, o: { liten: number; del?: Ruta }): ReturnType<typeof renderaForKlubb> {
  if (!o.del) return renderaForKlubb(mall, foto, clubId, design, { liten: o.liten });
  const del = o.del;
  const m = await sharp(foto).metadata();
  const [W, H] = [m.width || 1, m.height || 1];
  const [left, top] = [Math.round(del.x * W), Math.round(del.y * H)];
  const [width, height] = [Math.min(W - left, Math.round(del.w * W)), Math.min(H - top, Math.round(del.h * H))];
  const nara = await sharp(foto).extract({ left, top, width, height }).resize(o.liten, o.liten, { fit: "inside", kernel: "mitchell" }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  const [bredd, hojd] = [nara.info.width, nara.info.height];
  const S = Math.max(bredd, hojd);
  // I en grupp hade produkten sitt eget foto; här är det delen av bilden som är det.
  const ytor = ytorIUtsnitt(mall.ytor, W, H, del).map((y) => (y.lager ? { ...y, lager: { nr: y.lager.nr, x: (bredd - S) / 2 / bredd, y: (hojd - S) / 2 / hojd, s: S / bredd } } : y));
  return renderaForKlubb({ ...mall, ytor, bredd, hojd }, nara.data, clubId, design, { liten: o.liten, del });
}

/** En detaljmall ur en annan mall. Kastar med ett besked när fotot är för litet eller ingen yta syns i utsnittet. */
export async function nyDetalj(d: { companyId: string; mall: string; namn: string; ruta: Ruta }, anvandare: string): Promise<Mall> {
  const [mall, foto] = await Promise.all([hamtaMall(d.mall, d.companyId), mallFoto(d.mall, d.companyId)]);
  if (!mall || !foto) throw new Error("Mallen finns inte.");
  if (mall.grupp || mall.typ === "detalj") throw new Error("Gör detaljen ur produktens egen mall.");
  if (utgangen(mall)) throw new Error(UTGANGEN);
  const px = utsnittPx(mall, d.ruta);
  const minst = Math.min(px.bredd, px.hojd);
  if (minst < MINST_DETALJ) throw new Error(`Fotot är för litet för den här närbilden: utsnittet är ${px.bredd} × ${px.hojd} bildpunkter och behöver minst ${MINST_DETALJ} på kortaste sidan. Välj ett större utsnitt, eller ladda upp en riktig närbild.`);
  const ytor = ytorIUtsnitt(mall.ytor, mall.bredd, mall.hojd, d.ruta);
  if (!ytor.length) throw new Error("Ingen av mallens ytor syns i utsnittet.");
  const [left, top] = [Math.min(mall.bredd - px.bredd, Math.round(d.ruta.x * mall.bredd)), Math.min(mall.hojd - px.hojd, Math.round(d.ruta.y * mall.hojd))];
  const utsnitt = await sharp(foto.data).extract({ left: Math.max(0, left), top: Math.max(0, top), width: px.bredd, height: px.hojd }).jpeg({ quality: 96, chromaSubsampling: "4:4:4" }).toBuffer();
  return nyMall({ companyId: d.companyId, namn: d.namn.trim() || `${mall.namn} · detalj`, typ: "detalj", foto: utsnitt, ytor, kalla: `${NARBILD}${mall.id}`, ratt: mall.ratt }, anvandare);
}
