import { egenMedSku } from "@/lib/egna/lager";
import { Parametrar, type Period, raderSql } from "@/lib/forsaljning/rader";
import { query } from "@/lib/poc/db";
import { SCARF_SKU } from "@/lib/poc/catalog";
import { dashboard, klubbnamn } from "./dashboard";
import type { Kategori } from "./kategori";
import { type Plaggtyp, PLAGGTYP_NAMN, plaggtyp } from "./plaggtyp";
import { shopensPlagg, type ShopPlagg } from "./shoppar";

/**
 * Försäljningsmöjligheterna (New Waves krav U2 13.4), räknade ur shopparna, ordrarna, beställningarna och det inlästa.
 * Ingen AI: varje rad är en jämförelse mellan tal som står på raden, och hur den är räknad står bredvid.
 *
 * - "lucka": en plaggtyp som jämförbara klubbar har i shoppen eller har sålt det senaste året (också utanför Next Wave,
 *   ur det inlästa), men som klubben varken har eller har sålt. Jämförbara är klubbar med samma sport, när minst tre av
 *   dem har en shop eller har sålt något; annars klubbar som sålt ungefär lika mycket det senaste året.
 * - "utan_order": klubben har en shop men ingen order under perioden.
 * - "tappar": klubben har sålt minst en fjärdedel färre artiklar än perioden innan (och minst fem färre).
 * - "farg": en artikel där en färg står för en stor del av det sålda, och klubbar som har artikeln men inte färgen.
 *
 * Luckorna och färgerna räknas på det senaste året fram till periodens slut, så att en kort period inte ger ett
 * tillfälligt svar. De andra gäller den valda perioden.
 */

export const SLAG = ["lucka", "utan_order", "tappar", "farg"] as const;
export type Slag = (typeof SLAG)[number];
export const SLAG_NAMN: Record<Slag, string> = { lucka: "Luckor i sortimentet", utan_order: "Shop utan ordrar", tappar: "Tappar", farg: "Färger som säljer" };
export const isSlag = (v: unknown): v is Slag => SLAG.includes(v as Slag);

export const MINST_JAMFORBARA = 3;
/** Så stor del av de jämförbara klubbarna ska ha plaggtypen för att den ska räknas som en lucka. */
export const LUCKA_ANDEL = 0.25;
export const TAPP_ANDEL = 0.25;
export const TAPP_MINST = 5;
export const FARG_ANDEL = 0.4;
export const FARG_MINST = 10;
const LUCKOR_PER_KLUBB = 3;
const AR = 365 * 86_400_000;

export type Grund = "sport" | "storlek";
export type Mojlighet =
  | {
      slag: "lucka";
      clubId: string;
      klubb: string;
      typ: Plaggtyp;
      kategori: Kategori;
      grund: Grund;
      /** Sporten eller storleken de jämförs på. */
      grupp: string;
      jamforbara: number;
      har: number;
      /** Sålda det senaste året hos de jämförbara klubbarna som har plaggtypen, och i snitt per klubb. */
      salda: number;
      perKlubb: number;
      /** Artikeln av typen som säljer mest i bolaget och går att välja i klubbkollektionen. */
      sku?: string;
      artikel?: string;
    }
  | { slag: "utan_order"; clubId: string; klubb: string; publicerade: number; senast: string | null }
  | { slag: "tappar"; clubId: string; klubb: string; nu: number; fore: number; nuSek: number | null; foreSek: number | null }
  | { slag: "farg"; sku: string; artikel: string; kategori: Kategori; farg: string; salda: number; totalt: number; klubbar: { id: string; namn: string }[] };

export type MojlighetFilter = { bolag: string; period: Period; klubbar?: string[]; kategori?: Kategori; belopp?: boolean };

const INGET = "inget sålt";
const STORLEKAR = [
  { fran: 250, namn: "minst 250 sålda" },
  { fran: 50, namn: "50–249 sålda" },
  { fran: 1, namn: "1–49 sålda" },
  { fran: 0, namn: INGET },
];
/** Storleken efter antalet sålda. Fler returer än köp räknas som inget sålt. */
const storleken = (n: number) => STORLEKAR.find((s) => Math.max(0, n) >= s.fran)!.namn;

/** Går artikeln att välja i klubbkollektionen? New Waves plagg har ett artikelnummer av siffror; halsduken går också, och bolagets egna produkter som inte är dolda. */
const valbar = (sku: string) => {
  const egen = egenMedSku(sku);
  return egen ? !egen.dold : sku === SCARF_SKU || /^\d{5,}$/.test(sku);
};

type Salt = { club_id: string; sku: string; titel: string; farg: string | null; kategori: Kategori; antal: number };

export async function mojligheter(f: MojlighetFilter): Promise<Mojlighet[]> {
  const aret: Period = { fran: new Date(f.period.till.getTime() - AR), till: f.period.till };
  const P = new Parametrar();
  const cte = raderSql({ bolag: f.bolag }, aret, P);
  const [plagg, salt, nu, senast] = await Promise.all([
    shopensPlagg({ bolag: f.bolag }),
    query<Salt>(`WITH ${cte} SELECT club_id, sku, min(titel) AS titel, farg, min(kategori) AS kategori, sum(antal)::int AS antal FROM rad GROUP BY club_id, sku, farg`, P.varden),
    dashboard({ bolag: f.bolag, period: f.period, klubbar: f.klubbar, kategori: f.kategori, belopp: f.belopp }),
    senasteOrder(f.bolag, f.klubbar),
  ]);
  const med = f.klubbar ? new Set(f.klubbar) : null;
  const galler = (id: string) => !med || med.has(id);
  const namn = await klubbnamn([...plagg.map((p) => p.clubId), ...salt.map((s) => s.club_id)], f.bolag);
  const heter = (id: string) => namn.get(id) ?? id;
  const sport = await sporterna([...new Set([...plagg.map((p) => p.clubId), ...salt.map((s) => s.club_id)])]);

  return [
    ...luckor(plagg, salt, sport, f.kategori).filter((l) => galler(l.clubId)).map((l) => ({ ...l, klubb: heter(l.clubId) })),
    ...utanOrder(plagg, nu.klubbar, senast, f.kategori).filter((u) => galler(u.clubId)).map((u) => ({ ...u, klubb: heter(u.clubId) })),
    ...nu.klubbar
      .filter((k) => k.fore.antal - k.antal >= TAPP_MINST && k.antal <= k.fore.antal * (1 - TAPP_ANDEL))
      .sort((a, b) => b.fore.antal - b.antal - (a.fore.antal - a.antal))
      .map((k): Mojlighet => ({ slag: "tappar", clubId: k.clubId, klubb: k.namn, nu: k.antal, fore: k.fore.antal, nuSek: k.forsaljning, foreSek: k.fore.forsaljning })),
    ...farger(plagg, salt, f.kategori)
      .map((x) => ({ ...x, klubbar: x.klubbar.filter(galler).map((id) => ({ id, namn: heter(id) })).sort((a, b) => a.namn.localeCompare(b.namn, "sv")) }))
      .filter((x) => x.klubbar.length),
  ];
}

/** Klubbarnas senaste order någonsin, oavsett källa. */
async function senasteOrder(bolag: string, klubbar?: string[]): Promise<Map<string, string>> {
  const P = new Parametrar();
  const cte = raderSql({ bolag, klubbar }, { fran: new Date("2000-01-01T00:00:00Z"), till: new Date(Date.now() + 86_400_000) }, P);
  return new Map((await query<{ club_id: string; senast: Date }>(`WITH ${cte} SELECT club_id, max(datum) AS senast FROM ra GROUP BY club_id`, P.varden)).map((r) => [r.club_id, new Date(r.senast).toISOString()]));
}

/** Klubbarnas sport ur registret: den granskade, annars registrets egen. */
export async function sporterna(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rader = await query<{ club_id: string; sport: string | null }>("SELECT club_id, coalesce(NULLIF(trim(sport), ''), NULLIF(trim(reg_sport), '')) AS sport FROM club_registry WHERE club_id = ANY($1::text[])", [ids]);
  return new Map(rader.flatMap((r) => (r.sport ? [[r.club_id, r.sport] as [string, string]] : [])));
}

type Lucka = Omit<Extract<Mojlighet, { slag: "lucka" }>, "klubb">;

/** Luckorna. Ren funktion: samma indata ger samma svar. */
export function luckor(plagg: ShopPlagg[], salt: (Pick<Salt, "club_id" | "sku" | "titel" | "antal"> & { kategori?: Kategori })[], sport: Map<string, string>, kategori?: Kategori): Lucka[] {
  const typAv = new Map<string, Plaggtyp>();
  for (const p of plagg) typAv.set(p.sku, plaggtyp(p.kind, p.titel));
  const har = new Map<string, Set<Plaggtyp>>();
  const kategoriAv = new Map<Plaggtyp, Kategori>();
  const medShop = new Set<string>();
  for (const p of plagg) {
    const t = typAv.get(p.sku)!;
    (har.get(p.clubId) ?? har.set(p.clubId, new Set()).get(p.clubId)!).add(t);
    if (!kategoriAv.has(t)) kategoriAv.set(t, p.kategori);
    if (p.publicerad) medShop.add(p.clubId);
  }
  // De som går att jämföra med: klubbarna med shop, och de som sålt något. Det en klubb sålt räknas som att den har det.
  const jamforbara = new Set(medShop);
  const saltPer = new Map<string, number>();
  const saltKlubb = new Map<string, number>();
  const saltSku = new Map<string, number>();
  for (const s of salt) {
    const t = typAv.get(s.sku) ?? plaggtyp(null, s.titel);
    saltPer.set(`${s.club_id}|${t}`, (saltPer.get(`${s.club_id}|${t}`) ?? 0) + s.antal);
    saltKlubb.set(s.club_id, (saltKlubb.get(s.club_id) ?? 0) + s.antal);
    saltSku.set(s.sku, (saltSku.get(s.sku) ?? 0) + s.antal);
    if (!kategoriAv.has(t) && s.kategori) kategoriAv.set(t, s.kategori);
  }
  for (const [nyckel, antal] of saltPer) {
    if (antal <= 0) continue;
    const [id, t] = nyckel.split("|") as [string, Plaggtyp];
    jamforbara.add(id);
    (har.get(id) ?? har.set(id, new Set()).get(id)!).add(t);
  }
  // Artikeln som föreslås för en typ: den mest sålda som går att välja, annars den som flest klubbar har.
  const forslag = new Map<Plaggtyp, { sku: string; titel: string; antal: number; klubbar: number }>();
  const klubbarMed = new Map<string, number>();
  for (const p of plagg) klubbarMed.set(p.sku, (klubbarMed.get(p.sku) ?? 0) + 1);
  for (const p of plagg) {
    if (!valbar(p.sku)) continue;
    const t = typAv.get(p.sku)!;
    const ny = { sku: p.sku, titel: p.titel, antal: saltSku.get(p.sku) ?? 0, klubbar: klubbarMed.get(p.sku)! };
    const nu = forslag.get(t);
    if (!nu || ny.antal > nu.antal || (ny.antal === nu.antal && (ny.klubbar > nu.klubbar || (ny.klubbar === nu.klubbar && ny.sku < nu.sku)))) forslag.set(t, ny);
  }

  type Grupp = { antal: number; har: Map<Plaggtyp, { klubbar: number; salda: number }> };
  const grupper = new Map<string, Grupp>();
  const storlek = (id: string) => storleken(saltKlubb.get(id) ?? 0);
  const nycklar = (id: string) => [...(sport.has(id) ? [`sport|${sport.get(id)}`] : []), `storlek|${storlek(id)}`];
  for (const id of jamforbara)
    for (const n of nycklar(id)) {
      const g = grupper.get(n) ?? grupper.set(n, { antal: 0, har: new Map() }).get(n)!;
      g.antal++;
      for (const t of har.get(id)!) {
        const x = g.har.get(t) ?? g.har.set(t, { klubbar: 0, salda: 0 }).get(t)!;
        x.klubbar++;
        x.salda += saltPer.get(`${id}|${t}`) ?? 0;
      }
    }

  const ut: (Lucka & { vikt: number })[] = [];
  for (const id of medShop) {
    // Klubben själv räknas inte bland de jämförbara; den saknar plaggtypen, så den finns bara med i gruppens antal.
    const nyckel = nycklar(id).find((n) => grupper.get(n)!.antal - 1 >= MINST_JAMFORBARA);
    if (!nyckel) continue;
    const [grund, grupp] = nyckel.split("|") as [Grund, string];
    const g = grupper.get(nyckel)!;
    const egna = har.get(id)!;
    const klubbens: typeof ut = [];
    for (const [typ, x] of g.har) {
      const k = kategoriAv.get(typ) ?? "ovrigt";
      if (typ === "ovrigt" || egna.has(typ) || (kategori && k !== kategori) || x.klubbar / (g.antal - 1) < LUCKA_ANDEL || x.klubbar < 2) continue;
      const f = forslag.get(typ);
      const perKlubb = x.salda / x.klubbar;
      klubbens.push({ slag: "lucka", clubId: id, typ, kategori: k, grund, grupp, jamforbara: g.antal - 1, har: x.klubbar, salda: x.salda, perKlubb: Math.round(perKlubb * 10) / 10, ...(f ? { sku: f.sku, artikel: f.titel } : {}), vikt: (perKlubb + 1) * (x.klubbar / (g.antal - 1)) });
    }
    ut.push(...klubbens.sort((a, b) => b.vikt - a.vikt || a.typ.localeCompare(b.typ)).slice(0, LUCKOR_PER_KLUBB));
  }
  return ut.sort((a, b) => b.vikt - a.vikt || a.clubId.localeCompare(b.clubId)).map(({ vikt: _, ...l }) => l);
}

function utanOrder(plagg: ShopPlagg[], salt: { clubId: string; antal: number }[], senast: Map<string, string>, kategori?: Kategori) {
  const antal = new Map<string, number>();
  for (const p of plagg) if (p.publicerad && (!kategori || p.kategori === kategori)) antal.set(p.clubId, (antal.get(p.clubId) ?? 0) + 1);
  for (const k of salt) if (k.antal > 0) antal.delete(k.clubId);
  return [...antal]
    .map(([clubId, publicerade]) => ({ slag: "utan_order" as const, clubId, publicerade, senast: senast.get(clubId) ?? null }))
    .sort((a, b) => b.publicerade - a.publicerade || a.clubId.localeCompare(b.clubId));
}

/** Färgerna som säljer, per artikel, och klubbarna som har artikeln utan färgen. */
export function farger(plagg: ShopPlagg[], salt: Salt[], kategori?: Kategori) {
  const per = new Map<string, { titel: string; kategori: Kategori; totalt: number; farger: Map<string, number> }>();
  for (const s of salt) {
    if (kategori && s.kategori !== kategori) continue;
    const a = per.get(s.sku) ?? per.set(s.sku, { titel: s.titel, kategori: s.kategori, totalt: 0, farger: new Map() }).get(s.sku)!;
    a.totalt += s.antal;
    // En färg utan namn (en färgkod) går inte att föreslå.
    if (s.farg && !s.farg.startsWith("#")) a.farger.set(s.farg, (a.farger.get(s.farg) ?? 0) + s.antal);
  }
  const finns = new Map<string, Map<string, Set<string>>>();
  for (const p of plagg) {
    const k = finns.get(p.sku) ?? finns.set(p.sku, new Map()).get(p.sku)!;
    const f = k.get(p.clubId) ?? k.set(p.clubId, new Set()).get(p.clubId)!;
    if (p.farg) f.add(p.farg);
  }
  const ut = [...per].flatMap(([sku, a]) => {
    // Säljs artikeln bara i en färg säger färgen inget, om inte klubbarna har den i flera.
    const iShop = new Set([...(finns.get(sku)?.values() ?? [])].flatMap((f) => [...f]));
    if (iShop.size < 2 || a.totalt < FARG_MINST) return [];
    return [...a.farger].filter(([, n]) => n / a.totalt >= FARG_ANDEL).map(([farg, salda]) => ({ slag: "farg" as const, sku, artikel: a.titel, kategori: a.kategori, farg, salda, totalt: a.totalt, klubbar: [...(finns.get(sku) ?? [])].filter(([, f]) => !f.has(farg)).map(([id]) => id) }));
  });
  return ut.filter((x) => x.klubbar.length).sort((a, b) => b.salda - a.salda || a.sku.localeCompare(b.sku));
}

/** Raden i ord, samma i listan och i Excel. */
export function mojlighetText(m: Mojlighet): { vem: string; vad: string; varfor: string } {
  const n = (x: number) => x.toLocaleString("sv-SE");
  const st = (x: number) => `${n(x)} ${x === 1 ? "såld" : "sålda"}`;
  switch (m.slag) {
    case "lucka":
      return { vem: m.klubb, vad: PLAGGTYP_NAMN[m.typ], varfor: `${n(m.har)} av ${n(m.jamforbara)} ${m.grund === "sport" ? `klubbar i ${m.grupp.toLowerCase()}` : m.grupp === INGET ? "klubbar utan försäljning" : `klubbar med ${m.grupp}`} har det${m.salda ? `, ${st(m.salda)} på ett år` : ""}` };
    case "utan_order":
      return { vem: m.klubb, vad: `${n(m.publicerade)} ${m.publicerade === 1 ? "artikel" : "artiklar"} i shoppen`, varfor: m.senast ? `Senaste ordern ${new Date(m.senast).toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Stockholm" })}` : "Aldrig någon order" };
    case "tappar":
      return { vem: m.klubb, vad: `${st(m.nu)} mot ${n(m.fore)} perioden innan`, varfor: `−${Math.min(100, Math.round((1 - m.nu / m.fore) * 100))} %` };
    case "farg":
      return { vem: m.artikel, vad: m.farg, varfor: `${Math.round((m.salda / m.totalt) * 100)} % av ${st(m.totalt)} på ett år · ${n(m.klubbar.length)} ${m.klubbar.length === 1 ? "klubb har" : "klubbar har"} artikeln utan färgen` };
  }
}

/** Så är det räknat, per slag. Visas i rutan bredvid listan. */
export const SA_RAKNAT: Record<Slag, string> = {
  lucka: `Plaggtypen saknas i klubbens shop, men minst ${LUCKA_ANDEL * 100} % av de jämförbara klubbarna har den i sin shop eller har sålt den det senaste året. Jämförbara är klubbar i samma sport med shop eller försäljning när de är minst ${MINST_JAMFORBARA}, annars klubbar som sålt ungefär lika mycket det senaste året. Högst ${LUCKOR_PER_KLUBB} luckor per klubb, de som sålt bäst hos andra först.`,
  utan_order: "Klubben har minst en publicerad artikel men ingen order under den valda perioden, varken i shoppen, som beställning eller inläst.",
  tappar: `Klubben har sålt minst ${TAPP_ANDEL * 100} % färre artiklar än under den lika långa perioden innan, och minst ${TAPP_MINST} färre.`,
  farg: `Färgen står för minst ${FARG_ANDEL * 100} % av artikelns sålda antal det senaste året (minst ${FARG_MINST} sålda), och det finns klubbar som har artikeln utan den färgen.`,
};
