import { createHash } from "node:crypto";
import { FONTS } from "@/lib/newwave/wordmark/fonts";
import { query } from "@/lib/poc/db";
import { catalogProduct } from "@/lib/poc/catalog";
import { listClubProducts } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { type NamnNummer, standardY } from "./regler";
import { exempel, kontrolleraTryck, plaggStampel, ritaTrycktext, tryckplagg, valbaraYtor, ytan } from "./tryck";
import { designensNamnval, type NamnVal, plaggnr, produkternasNamnval } from "./val";

/** Tillvalet namn och nummer som Craft ställer in det: valen som finns, och hur det går på klubbarnas produkter. */

/** Kontrolleras på högst så många av klubbarnas produkter när det sparas; övriga prövas när någon öppnar dem. */
const MAX_PROVADE = 24;

export type NamnTypsnitt = { id: string; namn: string };
export type NamnPlagg = { sku: string; namn: string; ytor: { id: string; namn: string; breddCm: number; hojdCm: number }[]; klubbar: { id: string; namn: string; cp: string; /** Produkten som den ser ut utan namn. */ bild: string }[] };

/** Bolagets uppladdade typsnitt, senast bekräftade filen per namn. */
export const bolagetsTypsnitt = (bolag: string): Promise<NamnTypsnitt[]> =>
  query<{ hash: string; name: string }>("SELECT DISTINCT ON (key) hash, name FROM club_fonts WHERE company_id = $1 ORDER BY key, rights_at DESC", [bolag]).then((r) => r.map((x) => ({ id: `fil:${x.hash}`, namn: x.name })));

/** Får bolaget använda typsnittet: ett av våra, eller en fil som bolaget själv laddat upp. */
export async function typsnittetFinns(ref: string, bolag: string): Promise<boolean> {
  if (Object.hasOwn(FONTS, ref)) return true;
  const hash = /^fil:([0-9a-f]{16})$/.exec(ref)?.[1];
  return hash ? (await query("SELECT 1 FROM club_fonts WHERE hash = $1 AND company_id = $2 LIMIT 1", [hash, bolag])).length > 0 : false;
}

const lever = (p: ClubProduct) => p.status !== "borttagen" && p.kind === "plagg";

/** Allt som rutan för namn och nummer behöver: designens plagg med ytor och klubbar, inställningarna och typsnitten. */
export async function namnLage(designId: string, bolag: string): Promise<{ plagg: NamnPlagg[]; val: NamnVal[]; typsnitt: NamnTypsnitt[] }> {
  const [produkter, val, egna] = await Promise.all([listClubProducts({ designId, bolag }), designensNamnval(designId), bolagetsTypsnitt(bolag)]);
  const plagg = new Map<string, NamnPlagg>();
  for (const p of produkter.filter(lever)) {
    const nr = plaggnr(p.sku);
    if (!nr) continue;
    const rad = plagg.get(p.sku) ?? { sku: p.sku, namn: catalogProduct(p.sku)?.name ?? p.sku, ytor: valbaraYtor(nr), klubbar: [] };
    if (!rad.klubbar.some((k) => k.id === p.clubId)) rad.klubbar.push({ id: p.clubId, namn: String((p.spec as { club?: { name?: string } }).club?.name ?? p.clubId), cp: p.id, bild: p.mockupUrl });
    plagg.set(p.sku, rad);
  }
  for (const p of plagg.values()) p.klubbar.sort((a, b) => a.namn.localeCompare(b.namn, "sv"));
  return { plagg: [...plagg.values()].filter((p) => p.ytor.length), val, typsnitt: [...egna, ...Object.entries(FONTS).map(([id, f]) => ({ id, namn: f.label }))] };
}

export type Provning = { provade: number; problem: { klubb: string; fel: string }[] };

/**
 * Prövar inställningen: ytan och storleken på plagget, och trycket på klubbarnas egna produkter (färgen, klubbens tryck,
 * New Waves ytor). Ger felet när den inte går på plagget alls, annars klubbarna där den inte går.
 */
export async function provaInstallning(designId: string, sku: string, val: NamnNummer, bolag: string, klubb?: string | null): Promise<Provning | { fel: string }> {
  const nr = plaggnr(sku);
  if (!nr) return { fel: "Namn och nummer finns för New Waves plagg med tryck." };
  for (const d of [val.namn, val.nummer]) {
    if (!d) continue;
    if (!ytan(nr, d.yta)) return { fel: "Ytan finns inte på plagget." };
    if (!(await typsnittetFinns(d.typsnitt, bolag))) return { fel: "Typsnittet finns inte." };
  }
  // Måtten mot ytan, utan någon klubb: gäller också plagg som ännu inte ligger i någon shop.
  const delar = (["namn", "nummer"] as const).flatMap((vad) => (val[vad] ? [{ vad, ...val[vad] }] : []));
  for (const yta of new Set(delar.map((d) => d.yta))) {
    const har = delar.filter((d) => d.yta === yta);
    const r = await ritaTrycktext(nr, { yta, x: har[0].x ?? 0, y: har[0].y ?? standardY(yta), delar: har.map((d) => ({ vad: d.vad, typsnitt: d.typsnitt, farg: "#111111", hojdCm: d.hojdCm })), ...(val.somSkrivet ? { somSkrivet: true } : {}) }, exempel(val));
    if (r && "fel" in r) return { fel: r.fel };
  }
  const alla = (await listClubProducts({ designId, bolag, ...(klubb ? { clubId: klubb } : {}) })).filter((p) => lever(p) && p.sku === sku);
  // En av varje plaggfärg och tryckyta först, så att varje fall som kan skilja sig prövas.
  const fall = new Map<string, ClubProduct[]>();
  for (const p of alla) {
    const s = p.spec as { product?: { garment?: string }; print?: { zone?: string } };
    const k = `${s.product?.garment}|${s.print?.zone}`;
    fall.set(k, [...(fall.get(k) ?? []), p]);
  }
  const ordning = [...fall.values()].flatMap((l) => l.map((p, i) => ({ p, i }))).sort((a, b) => a.i - b.i).slice(0, MAX_PROVADE).map((x) => x.p);
  const problem: Provning["problem"] = [];
  for (const p of ordning) {
    const plagg = tryckplagg(p.spec);
    const k = plagg ? await kontrolleraTryck(plagg, val, exempel(val), bolag) : null;
    if (k && !k.ok) problem.push({ klubb: String((p.spec as { club?: { name?: string } }).club?.name ?? p.clubId), fel: k.fel });
  }
  if (ordning.length && problem.length === ordning.length) return { fel: problem[0].fel };
  return { provade: ordning.length, problem };
}

/** Går tillvalet på produkten? Prövas en gång per produkt och inställning, så att shoppen och beställningen går fort. */
type Provad = { klar: Promise<boolean>; /** Svaret, när det finns. */ svar?: boolean };
const provade = new Map<string, Provad>();
const provnyckel = (p: Pick<ClubProduct, "spec">, val: NamnNummer, bolag: string | null) => createHash("md5").update(JSON.stringify([plaggStampel(), p.spec, val, bolag])).digest("hex");
function garPa(nyckel: string, p: Pick<ClubProduct, "spec">, val: NamnNummer, bolag: string | null): Promise<boolean> {
  const hit = provade.get(nyckel);
  if (hit) return hit.klar;
  const plagg = tryckplagg(p.spec);
  const ny: Provad = { klar: plagg ? kontrolleraTryck(plagg, val, exempel(val), bolag).then((k) => k.ok, () => false) : Promise.resolve(false) };
  provade.set(nyckel, ny);
  if (provade.size > 5000) provade.delete(provade.keys().next().value!);
  // Ett nej kan bero på att bildgranskaren inte gick att nå: det prövas igen nästa gång.
  void ny.klar.then((ok) => (ok ? (ny.svar = true) : provade.delete(nyckel)));
  return ny.klar;
}

/** Det beställaren kan fylla i på en produkt: namn, nummer eller båda. Produkter där tillvalet inte går är inte med. */
export type Namnfalt = { namn: boolean; nummer: boolean; somSkrivet?: boolean; /** Klubbens halsduk: namnet stickas på baksidan, och kunden kan skriva en egen text i stället. */ stickas?: true };
/** Så länge väntar en sida på ett svar som inte finns än. Prövningen går klart ändå, och svaret finns till nästa gång. */
const VANTA_MS = 3000;
/** Så många produkter prövas åt gången. */
const SAMTIDIGA = 8;

export async function namnfalten(produkter: Pick<ClubProduct, "id" | "designId" | "clubId" | "sku" | "kind" | "spec">[], bolagFor: (designId: string) => Promise<string | null> | string | null, vantaMs = VANTA_MS): Promise<Map<string, Namnfalt>> {
  const val = await produkternasNamnval(produkter);
  const ut = new Map<string, Namnfalt>();
  const kvar = await Promise.all(produkter.flatMap((p) => (val.has(p.id) ? [Promise.resolve(bolagFor(p.designId)).then((bolag) => ({ p, v: val.get(p.id)!, bolag }))] : [])));
  let slut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tiden = new Promise<false>((r) => (timer = setTimeout(() => ((slut = true), r(false)), vantaMs)));
  const arbeta = async () => {
    for (let x = kvar.shift(); x; x = kvar.shift()) {
      const { p, v, bolag } = x;
      const nyckel = provnyckel(p, v, bolag);
      const ok = provade.get(nyckel)?.svar ?? (slut ? false : await Promise.race([garPa(nyckel, p, v, bolag), tiden]));
      if (ok) ut.set(p.id, { namn: Boolean(v.namn), nummer: Boolean(v.nummer), ...(v.somSkrivet ? { somSkrivet: true } : {}) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(SAMTIDIGA, kvar.length) }, arbeta));
  clearTimeout(timer);
  return ut;
}
