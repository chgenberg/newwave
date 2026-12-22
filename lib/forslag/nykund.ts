import type { Insyn } from "@/lib/b2b/insyn";
import { mallnamn } from "./mallar";
import { avvaldaProdukter } from "@/lib/bolag/produkter";
import { andrasEgna } from "@/lib/egna/lager";
import { VisaFel } from "@/lib/fel";
import { AUTO_COLOR, clubProductDrafts, godkandaUtkast, pocClub, readSpec, type StoppatUtkast } from "@/lib/poc/build";
import { newId, query, tx } from "@/lib/poc/db";
import { catalogProduct } from "@/lib/poc/catalog";
import { crestOf } from "@/lib/poc/content";
import { listDesigns } from "@/lib/poc/store";
import { klubbenFor } from "@/lib/salj/bild";
import type { Design } from "@/lib/poc/types";
import { laggTillKlubb } from "@/lib/register/klubbar";
import { kundmarket, laggKundmarke, laggMarke } from "@/lib/register/marke";
import { loggaAdress } from "@/lib/register/profil";
import { fryst, type RitKlubb } from "@/lib/register/ritklubb";
import type { Land, Typ } from "@/lib/register/typer";
import { saljTexter } from "@/lib/salj/texter";
import type { Forslagsvara } from "@/lib/salj/underlag";
import { sprakFor } from "@/lib/sprak";
import { type Forslag, type Forslagsval, hamtaForslag } from "./forslag";
import { KUNDTYPER, type Kundtyp } from "./typer";

/**
 * Förslag till någon som inte har några produkter än (krav 14.3): en klubb ur registret, eller en helt ny kund med sitt
 * namn, sina färger och sitt märke. Mockuperna görs av samma motor och med samma bildgranskning som klubbflödet, men
 * inget publiceras: de ligger i förslaget och ingen annanstans. En ny kund läggs i klubbregistret först när någon gör
 * en klubbkollektion av förslaget, och går då igenom registrets vanliga granskning.
 */
export type NyKund = { id: string; companyId: string; typ: Kundtyp; namn: string; land: Land; farger: string[]; marke: string | null; profil: string | null; skapadAv: string; kundId: string | null; /** Klubben i registret, när förslaget blivit en klubbkollektion. */ klubbId: string | null; /** Något förslag gäller kunden. */ forslag: boolean };

const till = (r: Record<string, unknown>): NyKund => ({
  id: String(r.id),
  companyId: String(r.company_id),
  typ: KUNDTYPER.includes(r.typ as Kundtyp) ? (r.typ as Kundtyp) : "klubb",
  namn: String(r.namn),
  land: String(r.land) as Land,
  farger: (r.farger as string[]) ?? [],
  marke: (r.marke as string | null) ?? null,
  profil: (r.profil as string | null) ?? null,
  skapadAv: String(r.skapad_av),
  kundId: (r.kund_id as string | null) ?? null,
  klubbId: (r.klubb_id as string | null) ?? null,
  forslag: r.har_forslag === true,
});
const FALT = "k.*, EXISTS (SELECT 1 FROM proposals p WHERE p.customer_id = k.id) AS har_forslag";

const HEX = /^#[0-9A-F]{6}$/;

/** En ny kund. Märket kräver att rätten att använda det är bekräftad; utan färger får kunden märkets. */
export async function skapaNyKund(k: { companyId: string; typ: Kundtyp; namn: string; land: Land; farger: string[]; marke?: { bytes: Buffer; typ: string; ratt: boolean } | null; skapadAv: string; kundId?: string | null }): Promise<NyKund | { fel: string }> {
  const namn = k.namn.replace(/\s+/g, " ").trim().slice(0, 80);
  if (namn.length < 2) return { fel: "Skriv kundens namn." };
  const id = newId("nk");
  const marke = k.marke ? await laggKundmarke(id, k.marke.bytes, k.marke.typ, { userId: k.skapadAv, ratt: k.marke.ratt }) : null;
  if (marke && "fel" in marke) return marke;
  const valda = k.farger.map((f) => f.toUpperCase()).filter((f) => HEX.test(f)).slice(0, 4);
  const farger = valda.length ? valda : marke?.farger.length ? marke.farger : ["#111111", "#FFFFFF"];
  const klubb: RitKlubb = { id, name: namn, colors: farger, sports: [], ...(marke ? { logo: loggaAdress(id, marke.hash), marke: marke.hash } : {}), ...(k.land !== "SE" ? { land: k.land } : {}) };
  const profil = await fryst(klubb);
  const [r] = await query("INSERT INTO proposal_customers (id, company_id, typ, namn, land, farger, marke, profil, skapad_av, kund_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *", [id, k.companyId, k.typ, namn, k.land, farger, marke?.hash ?? null, profil, k.skapadAv, k.kundId ?? null]);
  return till(r);
}

export async function hamtaNyKund(id: string, companyId: string): Promise<NyKund | null> {
  const [r] = await query(`SELECT ${FALT} FROM proposal_customers k WHERE k.id = $1 AND k.company_id = $2`, [id, companyId]);
  return r ? till(r) : null;
}

/** De nya kunderna som den med `insyn` ser: sina egna och företagets; personalen bolagets. */
export async function nyaKunder(companyId: string, insyn: Insyn | undefined): Promise<NyKund[]> {
  const rader = await query(`SELECT ${FALT} FROM proposal_customers k WHERE k.company_id = $1 AND ($2::text IS NULL OR k.skapad_av = $2 OR k.kund_id = $3) ORDER BY k.created_at DESC LIMIT 200`, [companyId, insyn?.userId ?? null, insyn?.kundId ?? null]);
  return rader.map(till);
}
export const farNyKund = (k: NyKund, insyn: Insyn | undefined) => !insyn || k.skapadAv === insyn.userId || Boolean(k.kundId && k.kundId === insyn.kundId);

/** Tar bort en ny kund med sitt märke. En kund som ett förslag gäller står kvar: då tas förslaget bort först. */
export async function taBortNyKund(id: string, companyId: string): Promise<boolean> {
  return tx(async (db) => {
    const bort = await query("DELETE FROM proposal_customers k WHERE k.id = $1 AND k.company_id = $2 AND NOT EXISTS (SELECT 1 FROM proposals p WHERE p.customer_id = k.id) RETURNING k.id", [id, companyId], db);
    if (bort.length) await query("DELETE FROM club_marks WHERE club_id = $1", [id], db);
    return bort.length > 0;
  });
}

/** Så många mockuper ryms i ett förslag. */
export const MAX_MOCKUPER = 24;
export type Mockupval = Forslagsval;

/** Designerna som valts: wordmarken ur mallarna, och bolagets sparade designer. */
async function motiven(companyId: string, val: Forslagsval): Promise<{ design: Design; mall?: string }[]> {
  const [namn, sparade] = await Promise.all([mallnamn(companyId), val.designer.length ? listDesigns(companyId) : Promise.resolve([] as Design[])]);
  return [
    ...val.mallar.flatMap((m) => (namn.has(m) ? [{ design: { id: `mall:${m}`, name: namn.get(m)!, source: { type: "ordmall" as const, template: m }, createdAt: "" }, mall: m }] : [])),
    ...val.designer.flatMap((id) => sparade.find((d) => d.id === id) ?? []).map((design) => ({ design })),
  ];
}

/** Har kunden ett märke? Halsduken stickas med det, och går inte att visa utan. */
export async function harMarke(id: string, profil?: string | null): Promise<boolean> {
  const k = await klubbenFor(id, profil ?? undefined);
  return Boolean(k && (await crestOf(k).catch(() => null)));
}

/** En mockup som inte gick att göra, och varför. */
export type Stoppad = Pick<StoppatUtkast, "clubId" | "sku" | "title" | "skal">;

/** Mockuperna för kunden: varje design på varje plagg som bildgranskaren godkänner. Inget sparas som klubbprodukt. */
export async function goraMockuper(companyId: string, mottagare: { klubb: string } | { kund: NyKund }, val: Mockupval): Promise<{ varor: Forslagsvara[]; stoppade: Stoppad[] }> {
  const [motiv, bort] = await Promise.all([motiven(companyId, val), avvaldaProdukter(companyId)]);
  const andras = new Set(andrasEgna(companyId));
  const valda = [...new Set(val.skus)].filter((s) => !bort.has(s) && !andras.has(s));
  const id = "kund" in mottagare ? mottagare.kund.id : mottagare.klubb;
  const stickade = valda.filter((s) => catalogProduct(s)?.kind === "halsduk");
  const utanMarke = stickade.length && !(await harMarke(id, "kund" in mottagare ? mottagare.kund.profil : null)) ? stickade : [];
  const skus = valda.filter((s) => !utanMarke.includes(s));
  if (!motiv.length) throw new VisaFel("Välj minst en design.");
  if (!skus.length) throw new VisaFel(utanMarke.length ? "Halsduken stickas med kundens märke, som saknas. Välj ett annat plagg." : "Välj minst ett plagg.");
  if (motiv.length * skus.length > MAX_MOCKUPER) throw new VisaFel(`Högst ${MAX_MOCKUPER} mockuper i ett förslag. Välj färre designer eller plagg.`);
  const klubb: RitKlubb | undefined = "kund" in mottagare ? klubben(mottagare.kund) : undefined;
  if (!klubb && !(await pocClub(id))) throw new VisaFel("Klubben finns inte i registret.");
  const colors = Object.fromEntries(skus.map((s) => [s, val.farger?.[s] ?? AUTO_COLOR]));
  const utkast: { u: Awaited<ReturnType<typeof clubProductDrafts>>[number]; m: (typeof motiv)[number] }[] = [];
  for (const m of motiv) utkast.push(...(await clubProductDrafts(m.design, [id], skus, { bolag: companyId, forhandsvisning: true, colors, ...(klubb ? { klubb } : {}) })).map((u) => ({ u, m })));
  const { ok, stoppade } = godkandaUtkast(utkast.map((x) => ({ ...x.u, m: x.m })));
  return {
    stoppade: [...stoppade, ...utanMarke.map((sku) => ({ clubId: id, sku, title: catalogProduct(sku)!.name, skal: "Halsduken stickas med kundens märke, som saknas" }))],
    varor: ok.map(({ m, ...u }): Forslagsvara => ({ id: newId("fv"), designId: m.design.id, designNamn: m.design.name, ...(m.mall ? { mall: m.mall } : {}), sku: u.sku, titel: u.title, mockupUrl: u.mockupUrl ?? "", spec: u.spec as Record<string, unknown> })).filter((v) => v.mockupUrl),
  };
}
const klubben = (k: NyKund): RitKlubb => ({ id: k.id, name: k.namn, colors: k.farger, sports: [], ...(k.marke ? { logo: loggaAdress(k.id, k.marke), marke: k.marke } : {}), ...(k.land !== "SE" ? { land: k.land } : {}) });

export type Avsandare = { userId: string; namn: string; epost: string; kundId?: string | null };

/** Ett utkast till förslag med mockuperna. Det går inte att öppna för kunden förrän det skickas (`andraForslag`). */
export async function skapaMockupforslag(companyId: string, mottagare: { klubb: string } | { kund: NyKund }, val: Mockupval, av: Avsandare, visaPriser: boolean): Promise<{ forslag: Forslag; stoppade: Stoppad[] } | { fel: string; stoppade: Stoppad[] }> {
  const { varor, stoppade } = await goraMockuper(companyId, mottagare, val);
  if (!varor.length) return { fel: "Inget av plaggen går att trycka med designen. Välj andra plagg eller en annan design.", stoppade };
  const id = "kund" in mottagare ? mottagare.kund.id : mottagare.klubb;
  const namn = "kund" in mottagare ? mottagare.kund.namn : (readSpec(varor[0].spec)?.club.name ?? id);
  // Rubriken är på kundens språk, och går att skriva om.
  const land = "kund" in mottagare ? mottagare.kund.land : (await pocClub(id))?.land;
  const fid = newId("fs");
  await query(
    `INSERT INTO proposals (id, company_id, club_id, club_name, skapad_av, saljare, epost, rubrik, produkter, visa_priser, kund_id, lage, varor, val, customer_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '{}', $9, $10, 'utkast', $11::jsonb, $12::jsonb, $13)`,
    [fid, companyId, id, namn, av.userId, av.namn.slice(0, 120), av.epost.slice(0, 200), saljTexter(sprakFor(land)).forslagRubrik(namn).slice(0, 120), visaPriser, av.kundId ?? null, JSON.stringify(varor), JSON.stringify({ mallar: val.mallar, designer: val.designer, skus: val.skus, ...(val.farger && Object.keys(val.farger).length ? { farger: val.farger } : {}) }), "kund" in mottagare ? id : null],
  );
  return { forslag: (await hamtaForslag(fid))!, stoppade };
}

/** Kundtypen i registret. Registret har ingen egen typ för ett företag: det läggs in som klubb, med typen i anteckningen. */
const REGTYP: Record<Kundtyp, Typ> = { klubb: "klubb", forening: "klubb", foretag: "klubb", event: "event" };

/**
 * Kunden har sagt ja: förslaget blir en klubbkollektion i flödet. En ny kund läggs först i klubbregistret, med märket
 * och den bekräftade rätten, och väntar där på granskning som alla nya klubbar. Ger klubben kollektionen är till.
 * Produkterna skapas i flödet, med samma val och samma granskning som annars – inget publiceras här.
 */
export async function klubbTillKollektion(f: Forslag, userId: string): Promise<{ klubb: string; ny: boolean }> {
  if (!f.nyKund) return { klubb: f.clubId, ny: false };
  const kund = await hamtaNyKund(f.nyKund, f.companyId);
  if (!kund) throw new VisaFel("Kunden finns inte längre.");
  // En i taget: två klick ska inte ge två klubbar.
  const klubb = await tx(async (db) => {
    // Är klubben borttagen ur registret läggs kunden in på nytt.
    const [r] = await query<{ klubb_id: string | null }>("SELECT klubb_id FROM proposal_customers WHERE id = $1 FOR UPDATE", [kund.id], db);
    if (r?.klubb_id && (await query("SELECT 1 FROM club_registry WHERE club_id = $1", [r.klubb_id], db)).length) return { id: r.klubb_id, ny: false };
    const k = await laggTillKlubb({ namn: kund.namn, typ: REGTYP[kund.typ], land: kund.land, farger: kund.farger, ...(kund.typ === "foretag" ? { anteckning: "Företag, ur ett förslag" } : {}) }, userId, "manuell", db, kund.companyId);
    await query("UPDATE proposal_customers SET klubb_id = $2 WHERE id = $1", [kund.id, k.id], db);
    return { id: k.id, ny: true };
  });
  // Märket läggs in efteråt. Gick det inte då, görs det nästa gång: bara när klubben inte har något märke alls.
  if (kund.marke && !(await query("SELECT 1 FROM club_marks WHERE club_id = $1 LIMIT 1", [klubb.id])).length) {
    const m = await kundmarket(kund.id, kund.marke);
    // Rätten bekräftades av den som laddade upp märket.
    const r = m ? await laggMarke(klubb.id, m.bytes, m.typ, { userId: m.rattAv, ratt: true }) : null;
    if (r && "fel" in r) throw new VisaFel(`Kunden finns i klubbregistret, men märket gick inte att lägga in: ${r.fel}`);
  }
  return { klubb: klubb.id, ny: klubb.ny };
}

export async function markeraKollektion(id: string, userId: string): Promise<void> {
  await query("UPDATE proposals SET kollektion_at = coalesce(kollektion_at, now()), kollektion_av = coalesce(kollektion_av, $2) WHERE id = $1", [id, userId]);
}

/** Väntar den nya kunden på granskning i klubbregistret? Då går den inte att välja i flödet än. */
export const vantarPaRegistret = async (klubb: string) => !(await pocClub(klubb));

/** Nästa steg när kunden sagt ja: klubbflödet, eller först granskningen i klubbregistret för en ny kund. */
export const nastaSteg = async (f: Forslag, klubb: string) => ((await vantarPaRegistret(klubb)) ? `/newwave/craft/register?${new URLSearchParams({ q: f.clubName.slice(0, 80) })}` : flodetsAdress(f, klubb));

/** Adressen till klubbflödet med förslagets designer, plagg och klubb valda. */
export function flodetsAdress(f: Forslag, klubb: string): string {
  const q = new URLSearchParams();
  const varor = f.varor ?? [];
  const mallar = [...new Set(varor.flatMap((v) => v.mall ?? []))];
  const designer = [...new Set(varor.flatMap((v) => (v.mall ? [] : [v.designId])))];
  if (mallar.length) q.set("mall", mallar.join(","));
  if (designer.length) q.set("design", designer.join(","));
  q.set("produkter", [...new Set(varor.map((v) => v.sku))].join(","));
  const farger = Object.entries(f.val?.farger ?? {}).filter(([sku]) => varor.some((v) => v.sku === sku));
  if (farger.length) q.set("farg", farger.map(([sku, hex]) => `${sku}:${hex.slice(1)}`).join(","));
  q.set("klubbar", klubb);
  q.set("namn", f.clubName.slice(0, 60));
  return `/newwave/craft/klubbkollektion?${q}`;
}
