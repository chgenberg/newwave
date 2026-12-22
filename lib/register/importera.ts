import { MAX_TEXT } from "@/components/poc/craft/variants";
import { type Db, query, tx } from "@/lib/poc/db";
import { arWebbadress } from "./hamta";
import { type Andring, BOLAGETS, klubbSlug, nyttKlubbId, rensa, sparaKlubb } from "./klubbar";
import { glomProfiler } from "./profil";
import { isLand, isTyp, type Land, type Typ } from "./typer";

/**
 * Importen till klubbregistret (New Waves krav U2 2.2): en Excel- eller CSV-fil där rubrikraden namnger kolumnerna, och
 * märken i en zip-fil eller som adresser i filen. En rad för en klubb som redan finns fyller på dess uppgifter – så går
 * det att lägga in alla smeknamn på en gång – och en tom cell ändrar aldrig något. Det som läggs in eller ändras väntar
 * på granskning som allt annat i registret. Ingenting hämtas från nätet här: adresserna sparas och hämtas när någon
 * klickar (./hamta.ts).
 *
 * Med `prov` räknas allt ut utan att något sparas, så att det syns vad filen ger innan den importeras.
 */

export const MAX_RADER = 30_000;

const KOLUMN = {
  id: ["id", "klubbid"],
  namn: ["namn", "name", "klubb", "klubbnamn", "club", "verein", "vereinsname"],
  typ: ["typ", "type", "art"],
  smeknamn: ["smeknamn", "nickname", "spitzname"],
  kortnamn: ["kortnamn", "forkortning", "abkurzung", "kurzel", "shortname", "short"],
  land: ["land", "country"],
  sport: ["sport", "idrott", "sportart"],
  ort: ["ort", "stad", "city", "stadt"],
  webb: ["webb", "webbplats", "webbadress", "hemsida", "website", "url"],
  farger: ["farger", "farg", "colors", "colours", "farben"],
  rubrik: ["typsnitt", "typsnittrubrik", "typsnittrubriker", "font", "schrift", "schriftart"],
  text: ["typsnitttext", "typsnittbrod", "typsnittbrodtext"],
  marke: ["marke", "klubbmarke", "logga", "logotyp", "logo", "wappen"],
  anteckning: ["anteckning", "anteckningar", "notering", "note"],
} as const;
type Kolumn = keyof typeof KOLUMN;

const enkel = (s: string) =>
  s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");

const TYPORD: Record<string, Typ> = { klubb: "klubb", club: "klubb", verein: "klubb", forening: "klubb", lag: "lag", team: "lag", mannschaft: "lag", forbund: "forbund", verband: "forbund", federation: "forbund", event: "event", evenemang: "event", veranstaltung: "event" };
const LANDORD: Record<string, Land> = { sverige: "SE", sweden: "SE", schweden: "SE", tyskland: "DE", germany: "DE", deutschland: "DE", norge: "NO", norway: "NO", norwegen: "NO", danmark: "DK", denmark: "DK", danemark: "DK", finland: "FI", finnland: "FI" };

export type Importrad = {
  /** Radens nummer i filen, som i Excel. */
  rad: number;
  id?: string;
  namn: string;
  andring: Andring;
  /** Märkets filnamn i zip-filen, eller adressen. */
  fil?: string;
  adress?: string;
};
export type Radfel = { rad: number; namn: string; skal: string };

/** Raderna som ändringar, och raderna som inte går att läsa med skälet. */
export function tolkaRader(tabell: string[][]): { rader: Importrad[]; fel: Radfel[] } | { fel: string } {
  const start = tabell.findIndex((r) => r.some((c) => (KOLUMN.namn as readonly string[]).includes(enkel(c)) || (KOLUMN.id as readonly string[]).includes(enkel(c))));
  if (start < 0) return { fel: "Första raden ska namnge kolumnerna, minst namn." };
  const huvud = tabell[start].map(enkel);
  const kol = Object.fromEntries((Object.entries(KOLUMN) as [Kolumn, readonly string[]][]).map(([k, namn]) => [k, huvud.findIndex((h) => namn.includes(h))])) as Record<Kolumn, number>;
  // Färgerna kan också stå i en kolumn var: färg 1, färg 2 …
  const fargkol = huvud.flatMap((h, i) => (/^(farg|farger|color|colour|farbe)[1-8]$/.test(h) ? [i] : []));
  if (tabell.length - start - 1 > MAX_RADER) return { fel: `Högst ${MAX_RADER.toLocaleString("sv-SE")} rader i taget. Dela filen.` };
  const rader: Importrad[] = [];
  const fel: Radfel[] = [];
  tabell.slice(start + 1).forEach((celler, i) => {
    if (!celler.some(Boolean)) return;
    const rad = start + i + 2;
    const v = (k: Kolumn) => (kol[k] >= 0 ? (celler[kol[k]] ?? "").trim() : "");
    const [namn, id] = [v("namn"), v("id")];
    if (!namn && !id) return void fel.push({ rad, namn: "", skal: "saknar namn" });
    const andring: Andring = {};
    if (namn) andring.namn = namn;
    if (v("typ")) {
      const typ = TYPORD[enkel(v("typ"))];
      if (!typ) return void fel.push({ rad, namn, skal: `okänd typ: ${v("typ")}` });
      andring.typ = typ;
    }
    if (v("land")) {
      const land = isLand(v("land").toUpperCase()) ? (v("land").toUpperCase() as Land) : LANDORD[enkel(v("land"))];
      if (!land) return void fel.push({ rad, namn, skal: `okänt land: ${v("land")}` });
      andring.land = land;
    }
    const lang = (["smeknamn", "kortnamn"] as const).find((k) => v(k).length > MAX_TEXT);
    if (lang) return void fel.push({ rad, namn, skal: `${lang === "smeknamn" ? "smeknamnet" : "förkortningen"} får ha högst ${MAX_TEXT} tecken` });
    for (const k of ["smeknamn", "kortnamn", "sport", "ort", "webb", "anteckning"] as const) if (v(k)) andring[k] = v(k);
    if (andring.webb && !/^https?:\/\//i.test(andring.webb)) andring.webb = `https://${andring.webb}`;
    const farger = [v("farger"), ...fargkol.map((j) => celler[j] ?? "")].join(" ").split(/[\s,|/;]+/).filter(Boolean);
    if (farger.length) {
      const hex = farger.map((f) => (/^#?[0-9a-f]{6}$/i.test(f) ? `#${f.replace("#", "").toUpperCase()}` : null));
      const okand = farger.find((_, j) => !hex[j]);
      if (okand) return void fel.push({ rad, namn, skal: `färgen ska skrivas som #RRGGBB: ${okand}` });
      andring.farger = hex as string[];
    }
    if (v("rubrik") || v("text")) andring.typsnitt = { ...(v("rubrik") ? { heading: v("rubrik").slice(0, 80) } : {}), ...(v("text") ? { body: v("text").slice(0, 80) } : {}) };
    const marke = v("marke");
    rader.push({ rad, ...(id ? { id: id.toLowerCase() } : {}), namn, andring, ...(arWebbadress(marke) ? { adress: marke } : marke ? { fil: marke } : {}) });
  });
  return { rader, fel };
}

const filnamn = (f: string) => f.normalize("NFC").split(/[\\/]/).at(-1)!.toLowerCase();
const utanAndelse = (f: string) => filnamn(f).replace(/\.[a-z0-9]{2,5}$/, "");
/** Bilder och vektorer i zip-filen; datorns egna dolda filer räknas inte. */
export const arMarkesfil = (f: string) => /\.(svg|pdf|ai|eps|png|jpe?g|webp)$/i.test(f) && !/(^|[\\/])(\.|__MACOSX)/.test(f);

export type Importsvar = {
  nya: number;
  andrade: number;
  oforandrade: number;
  fel: Radfel[];
  /** Märkena i zip-filen som hör till en klubb: ladda upp dem till klubben. Id saknas för nya klubbar tills filen importerats. */
  marken: { id: string; namn: string; fil: string }[];
  /** Filer i zip-filen som inte hör till någon klubb. */
  overblivna: string[];
  /** Klubbar med en adress till märket, att hämta när någon klickar. */
  adresser: { id: string; namn: string }[];
};

type Finns = { club_id: string; namn: string; country: string; sport: string | null; status: string; name: string | null; nickname: string | null; short_name: string | null; kind: string; city: string | null; website: string | null; colors: string[] | null; reg_colors: string[] | null; fonts: { heading?: string; body?: string } | null; note: string | null; mark_url: string | null };

/** Bara det i raden som skiljer sig från klubben som den är. */
function nytt(a: Andring, f: Finns): Andring {
  const ut: Andring = {};
  const olika = (v: string | undefined, nu: string | null) => v !== undefined && v !== (nu ?? "");
  if (olika(a.namn, f.namn)) ut.namn = a.namn;
  if (olika(a.smeknamn, f.nickname)) ut.smeknamn = a.smeknamn;
  if (olika(a.kortnamn, f.short_name)) ut.kortnamn = a.kortnamn;
  if (a.typ && a.typ !== f.kind) ut.typ = a.typ;
  if (a.land && a.land !== f.country) ut.land = a.land;
  if (olika(a.sport, f.sport)) ut.sport = a.sport;
  if (olika(a.ort, f.city)) ut.ort = a.ort;
  if (olika(a.webb, f.website)) ut.webb = a.webb;
  if (olika(a.anteckning, f.note)) ut.anteckning = a.anteckning;
  const farger = (f.colors?.length ? f.colors : (f.reg_colors ?? [])).map((c) => c.toUpperCase());
  if (a.farger && a.farger.join() !== farger.join()) ut.farger = a.farger;
  const t = { ...(f.fonts ?? {}), ...(a.typsnitt ?? {}) };
  if (a.typsnitt && (t.heading !== f.fonts?.heading || t.body !== f.fonts?.body)) ut.typsnitt = t;
  return ut;
}

const NAMN = "coalesce(name, reg_name, club_id)";

function grupper<T>(lista: T[], nyckel: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of lista) m.set(nyckel(x), [...(m.get(nyckel(x)) ?? []), x]);
  return m;
}

/** Läser in raderna och parar ihop märkena i zip-filen (`filer`) med klubbarna. Allt i en transaktion: ett fel och inget läggs in. */
export async function importera(rader: Importrad[], opts: { anvandare: string; bolag?: string; filer?: string[]; fel?: Radfel[]; prov?: boolean }): Promise<Importsvar> {
  const { anvandare, bolag, prov } = opts;
  const svar: Importsvar = { nya: 0, andrade: 0, oforandrade: 0, fel: [...(opts.fel ?? [])], marken: [], overblivna: [], adresser: [] };
  const filer = (opts.filer ?? []).filter(arMarkesfil);
  const perFil = new Map(filer.map((f) => [filnamn(f), f]));
  const perSlug = new Map(filer.map((f) => [klubbSlug(utanAndelse(f)), f]));
  const tagna = new Set<string>();
  const marke = (id: string, namn: string, fil: string | undefined) => {
    const f = fil ? (perFil.get(filnamn(fil)) ?? perSlug.get(klubbSlug(utanAndelse(fil)))) : (perSlug.get(klubbSlug(namn)) ?? (id ? perSlug.get(id) : undefined));
    if (!f || tagna.has(f)) return false;
    tagna.add(f);
    svar.marken.push({ id, namn, fil: f });
    return true;
  };

  await tx(async (db) => {
    const finns = rader.length ? await hittaKlubbar(rader, bolag ?? null, db) : [];
    const perId = new Map(finns.map((f) => [f.club_id, f]));
    const perNamn = grupper(finns, (f) => f.namn.toLowerCase());
    const nya: { id: string; rad: Importrad }[] = [];
    const sedda = new Set<string>();
    for (const r of rader) {
      const nej = (skal: string) => svar.fel.push({ rad: r.rad, namn: r.namn || (r.id ?? ""), skal });
      let f = r.id ? perId.get(r.id) : undefined;
      if (r.id && !f) {
        nej(`ingen klubb har id ${r.id}`);
        continue;
      }
      if (!f) {
        let lika = perNamn.get(r.namn.toLowerCase()) ?? [];
        if (r.andring.land) lika = lika.filter((x) => x.country === r.andring.land);
        if (lika.length > 1 && r.andring.sport) lika = lika.filter((x) => (x.sport ?? "").toLowerCase() === r.andring.sport!.toLowerCase());
        if (lika.length > 1) {
          nej("flera klubbar heter så – ange sport eller id");
          continue;
        }
        f = lika[0];
      }
      const nyckel = f?.club_id ?? `${r.namn.toLowerCase()}|${r.andring.land ?? "SE"}|${(r.andring.sport ?? "").toLowerCase()}`;
      if (sedda.has(nyckel)) {
        nej("står två gånger i filen");
        continue;
      }
      sedda.add(nyckel);
      if (!f) {
        const id = nyttKlubbId(r.namn, r.andring.land ?? "SE");
        nya.push({ id, rad: r });
        marke(id, r.namn, r.fil);
        if (r.adress) svar.adresser.push({ id, namn: r.namn });
        continue;
      }
      const a = nytt(r.andring, f);
      const adress = r.adress && r.adress !== f.mark_url ? r.adress : undefined;
      const medFil = marke(f.club_id, f.namn, r.fil);
      if (r.adress) svar.adresser.push({ id: f.club_id, namn: f.namn });
      if (!Object.keys(a).length && !adress) {
        if (!medFil) svar.oforandrade++;
        else svar.andrade++;
        continue;
      }
      svar.andrade++;
      if (prov) continue;
      if (Object.keys(a).length) await sparaKlubb(f.club_id, a, anvandare, db);
      if (adress) await query("UPDATE club_registry SET mark_url = $2 WHERE club_id = $1", [f.club_id, adress], db);
    }
    svar.nya = nya.length;
    if (!prov) for (let i = 0; i < nya.length; i += 500) await laggIn(nya.slice(i, i + 500), anvandare, bolag ?? null, db);

    // Märken utan rad i filen (eller en zip-fil för sig) hör till klubben i registret med samma namn som filen.
    const kvar = filer.filter((f) => !tagna.has(f));
    if (kvar.length) {
      const alla = await query<{ club_id: string; namn: string }>(`SELECT club_id, ${NAMN} AS namn FROM club_registry WHERE status <> 'avvisad' AND ${BOLAGETS("$1")}`, [bolag ?? null], db);
      const perKlubb = grupper(alla, (k) => klubbSlug(k.namn));
      const idn = new Map(alla.map((k) => [k.club_id, k]));
      for (const f of kvar) {
        const s = klubbSlug(utanAndelse(f));
        const lika = perKlubb.get(s) ?? [];
        const k = idn.get(utanAndelse(f)) ?? (lika.length === 1 ? lika[0] : undefined);
        if (k && !svar.marken.some((m) => m.id === k.club_id)) svar.marken.push({ id: k.club_id, namn: k.namn, fil: f });
        else svar.overblivna.push(filnamn(f));
      }
    }
  });
  if (!prov) glomProfiler();
  svar.fel.sort((a, b) => a.rad - b.rad);
  return svar;
}

/** Klubbarna som raderna kan höra till, på id eller namn. Namnen jämförs här och inte i databasen, vars regler för å, ä och ö beror på hur den satts upp. */
async function hittaKlubbar(rader: Importrad[], bolag: string | null, db: Db): Promise<Finns[]> {
  const [idn, namn] = [new Set(rader.flatMap((r) => (r.id ? [r.id] : []))), new Set(rader.map((r) => r.namn.toLowerCase()))];
  const alla = await query<{ club_id: string; namn: string }>(`SELECT club_id, ${NAMN} AS namn FROM club_registry WHERE ${BOLAGETS("$1")}`, [bolag], db);
  return query<Finns>(
    `SELECT club_id, ${NAMN} AS namn, country, coalesce(sport, reg_sport) AS sport, status, name, nickname, short_name, kind, coalesce(city, reg_municipality) AS city,
       coalesce(website, 'https://' || reg_host) AS website, colors, reg_colors, fonts, note, mark_url
     FROM club_registry WHERE club_id = ANY($1::text[])`,
    [alla.filter((k) => idn.has(k.club_id) || namn.has(k.namn.toLowerCase())).map((k) => k.club_id)],
    db,
  );
}

const NYA_KOLUMNER = ["kind", "nickname", "short_name", "country", "sport", "city", "website", "colors", "fonts", "note"] as const;

/** Nya klubbar i en fråga, så att en fil med tiotusentals rader går fort. */
async function laggIn(nya: { id: string; rad: Importrad }[], anvandare: string, bolag: string | null, db: Db) {
  const data = nya.map(({ id, rad }) => {
    const v = rensa(rad.andring);
    // Typen och landet har standardvärden, och jsonb-värdena är redan text.
    return { club_id: id, name: rad.namn.trim().slice(0, 200), mark_url: rad.adress ?? null, ...Object.fromEntries(NYA_KOLUMNER.map((k) => [k, v[k] ?? null])), kind: isTyp(v.kind) ? v.kind : "klubb", country: isLand(v.country) ? v.country : "SE" };
  });
  await query(
    `INSERT INTO club_registry (club_id, source, company_id, updated_by, name, mark_url, ${NYA_KOLUMNER.join(", ")})
     SELECT club_id, 'import', $2, $3, name, mark_url, ${NYA_KOLUMNER.map((k) => (k === "colors" || k === "fonts" ? `${k}::jsonb` : k)).join(", ")}
     FROM jsonb_to_recordset($1::jsonb) AS x(club_id text, name text, mark_url text, ${NYA_KOLUMNER.map((k) => `${k} text`).join(", ")})`,
    [JSON.stringify(data), bolag, anvandare],
    db,
  );
  await query(
    "INSERT INTO club_registry_log (club_id, action, user_id, changes) SELECT x->>'id', 'importerad', $2, x->'andring' FROM jsonb_array_elements($1::jsonb) x",
    [JSON.stringify(nya.map(({ id, rad }) => ({ id, andring: rad.andring }))), anvandare],
    db,
  );
}
