import { type Mall, nyMall } from "@/lib/bildmallar/mallar";
import type { Pt, Yta } from "@/lib/bildmallar/motor";
import { aktuellKlubb, fryst, ritklubb } from "@/lib/register/ritklubb";
import { egetUnderlag, type EgenRitning } from "@/lib/poc/build";
import { designensDelar } from "@/lib/delar/lagring";
import { query } from "@/lib/poc/db";
import type { Design } from "@/lib/poc/types";
import { wordmarkSpec } from "@/lib/newwave/clubShop";
import { egenAvBas, iFotot } from "./bas";
import { lasFoto } from "./foto";
import { egenBasId, egnaFor, egnaLage, kategoriAv, laddaEgna, lasBasId, regelFor } from "./lager";
import { gravyrton } from "./mockup";
import { stickas, VY_NAMN, VYER } from "./typer";

/**
 * Bolagets egna produkter som bildmallar (krav 16): fotot och ytan som administratören ritade blir en mall, och motivet
 * är det som tillverkas – emblemet med sin botten och kant, broderiets färger eller gravyrens ton.
 */

const morkt = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 110;
};

/** Mallar ur de egna produkternas foton, en per färg och yta. Det som redan är en mall hoppas över. */
export async function importeraEgna(companyId: string, anvandare: string, max = 400): Promise<{ nya: number; hoppade: number }> {
  const finns = new Set((await query<{ kalla: string }>("SELECT kalla FROM image_templates WHERE company_id = $1 AND kalla LIKE 'egen:%'", [companyId])).map((r) => r.kalla));
  let [nya, hoppade] = [0, 0];
  for (const p of await egnaFor(companyId)) {
    if (p.dold || stickas(kategoriAv(companyId, p.data.kategori))) continue;
    for (const farg of p.data.farger)
      for (const y of p.data.ytor) {
        const kalla = `egen:${p.id}:${farg.hex}:${y.id}`;
        const foto = farg.foton[y.vy];
        const fil = foto && !finns.has(kalla) && nya < max ? await lasFoto(foto.id) : null;
        if (!foto || !fil) {
          hoppade++;
          continue;
        }
        const r = iFotot(y, foto.ruta);
        const quad: [Pt, Pt, Pt, Pt] = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
        const upphojd = y.teknik === "broderi" || y.teknik === "vavt";
        const yta: Yta = {
          id: y.id,
          etikett: y.namn,
          yta: y.rundad ? { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, bend: Math.round(Math.min(100, 25 + y.w * 75)) } : { quad },
          metod: upphojd ? "brodyr" : "tryck",
          mork: upphojd || y.teknik !== "dtf" || morkt(farg.hex),
          mjuk: y.teknik === "dtf" && !y.rundad,
          motiv: y.motiv === "marke" ? "marke" : "wordmark",
          fritt: true,
          egen: { bas: egenBasId(p), yta: y.id, farg: farg.hex },
        };
        const delar = [p.data.namn, farg.namn, ...(p.data.ytor.length > 1 ? [y.namn] : y.vy === VYER[0] ? [] : [VY_NAMN[y.vy]])];
        await nyMall({ companyId, namn: delar.join(" · "), typ: "studio", foto: fil.data, ytor: [yta], kalla }, anvandare);
        nya++;
      }
  }
  return { nya, hoppade };
}

/**
 * Motivet till en mallyta som hör till en egen produkt: samma underlag som i produktionen, för klubben och wordmarket.
 * Null när ytan inte gör det, eller produkten inte är bolagets eller inte finns kvar.
 */
export async function egetMotiv(mall: Pick<Mall, "companyId">, y: Yta, clubId: string, wordmark: string | undefined, sparad?: Design | null): Promise<{ png: Buffer; stopp?: string } | null> {
  if (!y.egen || (y.motiv === "wordmark" && !wordmark && !sparad)) return null;
  // Versionen som mallen gjordes ur kan vara borttagen: då gäller produkten som den är nu.
  const id = lasBasId(y.egen.bas)?.id;
  const nu = egnaLage().produkter.find((p) => p.id === id && p.companyId === mall.companyId);
  if (!nu) return null;
  // Klubben som en produkt som skapas i dag får den: har registret ändrat namnet, färgerna eller märket gäller det här också.
  const a = await aktuellKlubb(clubId);
  const profil = a?.andrat.length ? await fryst(a.klubb) : undefined;
  const klubb = profil ? a!.klubb : await ritklubb(clubId);
  if (!klubb) return null;
  const e = egenAvBas(y.egen.bas) ?? egenAvBas(egenBasId(nu));
  const yta = e?.data.ytor.find((x) => x.id === y.egen!.yta);
  if (!e || !yta) return null;
  const r: EgenRitning = {
    ...(profil ? { profil } : {}),
    club: { id: clubId, colors: [...klubb.colors], logo: klubb.logo ?? "" },
    product: { baseId: `egen-${e.id}.${e.version}`, garment: y.egen.farg },
    print: { zone: y.motiv === "marke" ? `${yta.id}-m` : yta.id },
    design: { id: "", name: "", type: "ordmall", wordmark: wordmarkSpec(wordmark ?? "") },
  };
  // En sparad design i stället för ett wordmark: filen, eller wordmarket den bygger på, med designens ändrade delar.
  if (sparad) {
    const delar = (await designensDelar(sparad.id))(clubId) ?? undefined;
    r.design = sparad.source.type === "fil" ? { id: sparad.id, name: sparad.name, type: "fil", ...(delar ? { delar } : {}) } : { id: "", name: "", type: "ordmall", wordmark: wordmarkSpec(sparad.source.template), ...(delar ? { delar } : {}) };
  }
  const u = await egetUnderlag(r);
  return { png: yta.teknik === "gravyr" ? await gravyrton(u.png, y.egen.farg) : u.png, ...(u.stopp ? { stopp: u.stopp } : {}) };
}

/** De egna produkterna är inlästa innan en mall ritas: annars blir motivet ett vanligt tryck i stället för produktens teknik. */
export const egnaInlasta = async () => {
  if (!egnaLage().produkter.length) await laddaEgna();
};

/** Produkten och tekniken bakom en mallyta, bara när produkten är mallens eget bolags. */
function produktens(y: Yta, companyId: string) {
  const e = y.egen ? egenAvBas(y.egen.bas) : undefined;
  if (e?.companyId !== companyId) return null;
  const teknik = e.data.ytor.find((x) => x.id === y.egen!.yta)?.teknik;
  return teknik ? { e, teknik } : null;
}

/** Görs ytan i en enda färg, som gravyr och tampongtryck? */
export function iEnFarg(y: Yta, companyId: string): boolean {
  const p = produktens(y, companyId);
  return Boolean(p && regelFor(companyId, p.e.data.kategori, p.teknik).enfargat);
}

/** Ett sammansatt motiv på en egen produkts yta, i produktens teknik: graverat blir det materialets ton. */
export async function iProduktensTeknik(y: Yta, png: Buffer, companyId: string): Promise<Buffer> {
  return produktens(y, companyId)?.teknik === "gravyr" ? gravyrton(png, y.egen!.farg) : png;
}
