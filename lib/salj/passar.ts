import { NARBILD } from "@/lib/bildmallar/detalj";
import type { Design, Mall } from "@/lib/bildmallar/mallar";
import type { Yta } from "@/lib/bildmallar/motor";
import { lasBasId } from "@/lib/egna/lager";
import { ytansId } from "@/lib/egna/typer";
import { isNwgBase, nwgFarg, nwgNr, nwgZon } from "@/lib/nwg/bas";
import { type GarmentSpec, readSpec } from "@/lib/poc/build";
import type { ClubProduct } from "@/lib/poc/types";

/**
 * Vad en bild ur bildmallarna visar, jämfört med produkterna som är valda: en bild föreslås i en presentation bara när
 * allt på den finns bland dem. Går det inte att visa – ett eget foto, en egen text i motivet, en mall som är borttagen –
 * är svaret nej, och då går bilden att välja till men föreslås inte (./underlag.ts).
 */

/** Ett plagg på bilden: fotot det kommer ur (mallens `kalla`), och ytorna med motiven. */
export type PaBilden = { kalla?: string; ytor: readonly Pick<Yta, "metod" | "motiv" | "delar" | "egen">[] };

/** Plaggen på mallens bild: ett, eller gruppens delar en och en. En närbild visar plagget i mallen den är gjord av. `alla`: bolagets mallar. */
export function plaggenPa(mall: Mall, alla: ReadonlyMap<string, Mall>): PaBilden[] {
  const kallan = (id: string) => alla.get(id)?.kalla;
  if (mall.grupp) return mall.grupp.delar.map((d, nr) => ({ kalla: kallan(d.mall), ytor: mall.ytor.filter((y) => y.lager?.nr === nr) }));
  return [{ kalla: mall.kalla?.startsWith(NARBILD) ? kallan(mall.kalla.slice(NARBILD.length)) : mall.kalla, ytor: mall.ytor }];
}

type Produkt = Pick<ClubProduct, "id" | "designId" | "kind" | "spec">;
type Ytan = PaBilden["ytor"][number];

/** Ytan får klubbens egen halsduk, som den stickas. */
const halsduksyta = (y: Ytan) => y.metod === "stick" && !y.delar?.length && !y.egen;

/** Motivet på ytan: körningens, eller mallens eget. Null när det är sammansatt eller ändrat: så ser ingen produkt ut. */
function motivet(y: Ytan, korningens: Design): Design | "marke" | null {
  const [d, ...fler] = y.delar ?? [];
  if (!d) return y.motiv === "marke" ? "marke" : korningens;
  if (fler.length || d.farg || d.andring || d.typsnitt || d.utanMarke) return null;
  if (d.slag === "wordmark") return d.mall ? { wordmark: d.mall } : korningens;
  return d.slag === "marke" ? "marke" : d.slag === "design" && d.design ? { design: d.design } : null;
}

/** Produkten har motivet. På New Waves plagg ligger märket aldrig för sig; på en egen produkt kan det göra det. */
function harMotivet(p: Produkt, s: GarmentSpec, m: ReturnType<typeof motivet>): boolean {
  if (!m) return false;
  if (m === "marke" || s.print.egen?.motiv === "marke") return m === "marke" && s.print.egen?.motiv === "marke";
  const d = s.design;
  // Klubbens egna texter eller typsnitt i produktens wordmark finns inte på bilden: där står mallens.
  if (d.type === "ordmall" && (d.variant || d.typsnitt)) return false;
  return m.design ? p.designId === m.design : d.type === "ordmall" && !d.delar && d.wordmark.template === m.wordmark;
}

/** Produkten är plagget på fotot, i samma färg och med trycket på samma sida; en egen produkt på samma yta. */
function arPlagget(s: GarmentSpec, kalla: string): boolean {
  const [slag, nr, farg, plats] = kalla.split(":");
  const { baseId, garment } = s.product;
  const hex = s.color?.hex ?? garment;
  if (slag === "nwg") return isNwgBase({ id: baseId }) && nwgNr(baseId) === nr && nwgFarg(nr, hex)?.kod === farg && nwgZon(nr, s.print.zone)?.vy === plats;
  return slag === "egen" && lasBasId(baseId)?.id === nr && hex?.toUpperCase() === farg && ytansId(s.print.zone) === plats;
}

/**
 * Halsdukarna som kan vara den på en bild ur en körning: klubbens senast ändrade när körningen gjordes. Har någon ändrats
 * eller tagits bort sedan dess går det inte att veta, och då kan det vara vilken som helst av dem.
 */
export function kanVaraPa(halsdukar: readonly { id: string; updated_at: Date; borttagen: boolean }[], skapad: Date): string[] {
  const finns = halsdukar.filter((h) => !h.borttagen || h.updated_at > skapad);
  const senast = Math.max(...finns.map((h) => h.updated_at.getTime()));
  return finns.filter((h) => senast > skapad.getTime() || h.updated_at.getTime() === senast).map((h) => h.id);
}

/** Finns allt på bilden bland produkterna? `halsdukar`: klubbens halsdukar som kan vara den på en stickad yta, och då ska alla vara valda. */
export const alltFinns = (plagg: readonly PaBilden[], design: Design, produkter: readonly Produkt[], halsdukar: readonly string[]): boolean =>
  plagg.length > 0 &&
  plagg.every(({ kalla = "", ytor }) => {
    if (!ytor.length) return false;
    if (!/^(nwg|egen):/.test(kalla)) return ytor.every(halsduksyta) && halsdukar.length > 0 && halsdukar.every((id) => produkter.some((p) => p.id === id));
    return produkter.some((p) => {
      const s = readSpec(p.spec);
      return s?.kind === "plagg" && arPlagget(s, kalla) && ytor.every((y) => !halsduksyta(y) && harMotivet(p, s, motivet(y, design)));
    });
  });
