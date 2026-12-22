/**
 * Läser försäljningsrader ur en tabell (Excel eller CSV) eller ur anrop från ett annat system (krav U2 13.3, 13.6).
 * Rena funktioner utan databas. Bara de kopplade kolumnerna läses: står det kundnamn eller adresser i filen kommer de
 * aldrig längre än hit.
 *
 * Siffror och datum tolkas kolumn för kolumn: "1.234" är tusental i en fil där någon annan rad har "12,50", och
 * "03/04/2026" är 3 april när någon rad har en dag över 12 först.
 */

export const FALT = ["datum", "klubb", "artikel", "antal", "belopp", "ordernr", "namn", "storlek", "farg", "status", "valuta"] as const;
export type Falt = (typeof FALT)[number];
export const FALT_NAMN: Record<Falt, string> = { datum: "Datum", klubb: "Klubb", artikel: "Artikel", antal: "Antal", belopp: "Belopp", ordernr: "Ordernummer", namn: "Artikelns namn", storlek: "Storlek", farg: "Färg", status: "Status", valuta: "Valuta" };
export const KRAVS: readonly Falt[] = ["datum", "klubb", "artikel", "antal"];
export type Kolumner = Partial<Record<Falt, number>>;

/** Hur beloppen står: per rad eller per styck, med eller utan moms (25 %). */
export type Beloppsval = { per: "rad" | "styck"; moms: boolean };

export type Saljrad = {
  /** Raden i filen (rubriken är rad 1), eller platsen i anropet från 1. */
  radnr: number;
  dag: string;
  ordernr: string | null;
  klubb: string;
  artikel: string;
  titel: string;
  storlek: string | null;
  farg: string | null;
  antal: number;
  /** Radens belopp exklusive moms; null när det saknas. */
  belopp: number | null;
  avbruten: boolean;
};
export type Radfel = { rad: number; text: string };

export const MAX_RADER = 200_000;
const MOMS = 1.25;

// ── Nycklar ─────────────────────────────────────────────────────────────────

/** Klubbens namn som nyckel: stora bokstäver, extra mellanslag och skiljetecken spelar ingen roll. */
export const klubbNyckel = (s: string) =>
  s
    .normalize("NFC")
    .toLowerCase()
    .replace(/é/g, "e")
    .replace(/[.,;:/\\&+'’"()_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
export const artikelNyckel = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 200);

const ren = (s: string) => s.replace(/[\u00a0\u202f\u2009]/g, " ").replace(/\s+/g, " ").trim();
const enkel = (s: string) => ren(s).toLowerCase().replace(/[åä]/g, "a").replace(/ö/g, "o").replace(/é/g, "e").replace(/[^a-z0-9]/g, "");

// ── Kolumnerna ──────────────────────────────────────────────────────────────

/** Rubrikerna som känns igen, den säkraste först. "Kund" gissas aldrig: det kan vara den som köpt. */
const RUBRIKER: Record<Falt, string[]> = {
  datum: ["datum", "orderdatum", "date", "orderdate", "fakturadatum", "saljdatum", "skapad", "created", "createdat", "dag"],
  klubb: ["klubb", "klubbnamn", "klubbid", "club", "clubname", "clubid", "forening", "lag", "team"],
  artikel: ["artikelnummer", "artikelnr", "artnr", "artikel", "sku", "variantsku", "lineitemsku", "produktnummer", "article", "articlenumber", "itemnumber", "productnumber", "ean", "gtin"],
  antal: ["antal", "qty", "quantity", "kvantitet", "lineitemquantity", "st", "sald", "salda", "saltantal", "units"],
  belopp: ["belopp", "summa", "radsumma", "radbelopp", "nettobelopp", "netto", "beloppexklmoms", "summaexklmoms", "forsaljning", "omsattning", "amount", "linetotal", "total", "totalt", "pris", "styckpris", "apris", "price", "lineitemprice", "unitprice"],
  ordernr: ["ordernummer", "ordernr", "order", "orderid", "ordernumber", "orderno", "fakturanummer", "fakturanr", "name"],
  namn: ["artikelnamn", "produktnamn", "produkt", "benamning", "beskrivning", "artikelbenamning", "productname", "product", "description", "lineitemname", "title"],
  storlek: ["storlek", "size", "strl"],
  farg: ["farg", "color", "colour", "fargnamn"],
  status: ["status", "orderstatus", "financialstatus", "lage"],
  valuta: ["valuta", "currency"],
};
/** Rubriker som säger att priset gäller en styck. */
const STYCK = new Set(["pris", "styckpris", "apris", "price", "lineitemprice", "unitprice"]);
const INKL = /inkl/;

export function gissaKolumner(rubriker: string[]): { kolumner: Kolumner; belopp: Beloppsval } {
  const e = rubriker.map(enkel);
  const kolumner: Kolumner = {};
  const tagna = new Set<number>();
  for (const f of FALT) {
    for (const namn of RUBRIKER[f]) {
      const i = e.findIndex((h, j) => h === namn && !tagna.has(j));
      if (i < 0) continue;
      kolumner[f] = i;
      tagna.add(i);
      break;
    }
  }
  // "Belopp inkl moms (SEK)" och liknande: börjar med ordet.
  if (kolumner.belopp === undefined) {
    const i = e.findIndex((h, j) => !tagna.has(j) && /^(belopp|summa|radsumma|pris|styckpris|total)/.test(h));
    if (i >= 0) kolumner.belopp = i;
  }
  const b = kolumner.belopp === undefined ? "" : e[kolumner.belopp];
  return { kolumner, belopp: { per: STYCK.has(b) || /^(pris|styckpris)/.test(b) ? "styck" : "rad", moms: INKL.test(b) } };
}

/** Rubrikraden: den första med minst två rubriker som känns igen, annars den första som inte är tom. */
export function hittaRubriker(tabell: string[][]): number {
  const alla = new Set(Object.values(RUBRIKER).flat());
  const i = tabell.slice(0, 20).findIndex((r) => r.filter((c) => alla.has(enkel(c))).length >= 2);
  return i >= 0 ? i : tabell.findIndex((r) => r.some(Boolean));
}

// ── Siffrorna ───────────────────────────────────────────────────────────────

const talText = (s: string) => ren(s).replace(/ /g, "").replace(/(kr|sek|:-|st)\.?$/i, "").replace(/^(kr|sek)/i, "").replace(/−/g, "-");

/**
 * Vilket tecken som är decimaltecknet i en kolumn, sett till alla dess värden. I en Excelfil är talen redan tal och
 * skrivs med punkt som decimaltecken: "199.992" är knappt två hundra där, men tusental i en CSV.
 */
export function decimaltecken(varden: string[], excel = false): "." | "," {
  let [punkt, komma] = [false, false];
  let bara: "." | "," | null = null;
  for (const v of varden) {
    const s = talText(v).replace(/^[-(]+|[-)]+$/g, "");
    const [p, k] = [s.lastIndexOf("."), s.lastIndexOf(",")];
    if (p >= 0 && k >= 0) return p > k ? "." : ",";
    const i = Math.max(p, k);
    if (i < 0) continue;
    const t = p >= 0 ? "." : ",";
    const tusental = /^[1-9]\d{0,2}([.,]\d{3})+$/.test(s);
    // Ett tecken som står flera gånger, eller följs av annat än tre siffror, säger vad det är.
    if (s.indexOf(t) !== i) return t === "." ? "," : ".";
    if (!tusental) {
      if (t === ".") punkt = true;
      else komma = true;
    } else bara ??= t;
  }
  if (komma) return ",";
  if (punkt) return ".";
  // Bara "1.234" eller bara "1,234": då är det tusental.
  return bara === "," || (bara === "." && excel) ? "." : ",";
}

/** Talet i en cell, eller null när det inte är ett tal. Minus kan stå först, sist eller som parentes. */
export function tolkaTal(cell: string, decimal: "." | ","): number | null {
  let s = talText(cell);
  if (!s) return null;
  const minus = /^-|-$/.test(s) || /^\(.*\)$/.test(s);
  s = s.replace(/^[-(]+|[-)]+$/g, "");
  const annat = decimal === "." ? "," : ".";
  s = s.split(annat).join("").replace(decimal, ".");
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? (minus ? -n : n) : null;
}

// ── Datumen ─────────────────────────────────────────────────────────────────

const MANAD: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, maj: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 };
const giltigt = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
const svenskDag = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const SNED = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:[ T].*)?$/;

/** Står månaden först (12/31/2026) i kolumnen? Annars dagen, som i Sverige. */
export function manadForst(varden: string[]): boolean {
  let andra = false;
  for (const v of varden) {
    const m = SNED.exec(ren(v));
    if (!m) continue;
    if (Number(m[1]) > 12) return false;
    if (Number(m[2]) > 12) andra = true;
  }
  return andra;
}

/** Dagen i en cell som ÅÅÅÅ-MM-DD, i svensk tid när en tid med tidszon står med. Null när den inte går att läsa. */
export function tolkaDag(cell: string, amerikansk = false): string | null {
  const s = ren(cell);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](.*))?$/.exec(s);
  if (m) {
    if (m[4] && /(Z|[+-]\d{2}:?\d{2})$/.test(m[4])) {
      const t = new Date(s.replace(" ", "T").replace(/ (?=[+-])/, ""));
      if (!Number.isNaN(t.getTime())) return svenskDag(t);
    }
    return giltigt(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  m = /^(20\d{2})(\d{2})(\d{2})$/.exec(s);
  if (m) return giltigt(Number(m[1]), Number(m[2]), Number(m[3]));
  m = SNED.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return amerikansk ? giltigt(y, Number(m[1]), Number(m[2])) : giltigt(y, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{1,2})\.? ([a-zåäö]{3,})\.? (\d{4})$/i.exec(s);
  if (m && MANAD[m[2].slice(0, 3).toLowerCase()]) return giltigt(Number(m[3]), MANAD[m[2].slice(0, 3).toLowerCase()], Number(m[1]));
  // Excels egna datum: dagar sedan 1899-12-30, när cellen inte var formaterad som datum.
  if (/^[3-6]\d{4}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000).toISOString().slice(0, 10);
  return null;
}

// ── Raderna ─────────────────────────────────────────────────────────────────

/** Ordern blev inte av, eller pengarna gick tillbaka. En delvis återbetald order räknas. */
export const arAvbruten = (s: string) => /avbrut|avbest|makul|annul|cancel|refund|void|returnerad|aterbetal/.test(enkelText(s)) && !/delvis|partial/.test(enkelText(s));
const enkelText = (s: string) => ren(s).toLowerCase().replace(/[åä]/g, "a").replace(/ö/g, "o");
const KRONOR = /^(sek|kr|kronor)?$/i;
const text = (s: string, max: number) => ren(s).slice(0, max);
export const ordernummer = (s: string): string | null => text(s, 120) || null;

export type Ratt = { dag: string; ordernr: string; klubb: string; artikel: string; titel: string; storlek: string; farg: string; antal: number | null; belopp: number | null; harBelopp: boolean; status: string; valuta: string };

/** En rad med lästa värden: kontrolleras lika för filer och anrop. */
export function granska(radnr: number, r: Omit<Ratt, "dag"> & { dag: string | null; datum: string }, val: Beloppsval, idag: string): Saljrad | Radfel {
  const nej = (text: string): Radfel => ({ rad: radnr, text });
  if (!r.datum) return nej("saknar datum");
  if (!r.dag) return nej(`datumet går inte att läsa: ${text(r.datum, 40)}`);
  if (r.dag > idag) return nej(`datumet har inte varit än: ${r.dag}`);
  if (r.dag < "2000-01-01") return nej(`datumet är för gammalt: ${r.dag}`);
  if (!r.klubb) return nej("saknar klubb");
  if (!r.artikel) return nej("saknar artikel");
  if (r.antal === null) return nej("antalet saknas eller är inget tal");
  if (!Number.isInteger(r.antal) || r.antal === 0 || Math.abs(r.antal) > 1_000_000) return nej(`antalet är inte ett helt antal: ${r.antal.toLocaleString("sv-SE")}`);
  if (!KRONOR.test(ren(r.valuta))) return nej(`beloppet står i ${text(r.valuta, 10)}, bara kronor går att läsa in`);
  if (r.harBelopp && (r.belopp === null || Math.abs(r.belopp) > 1e10)) return nej("beloppet är inget tal");
  const summa = r.belopp === null ? null : (val.per === "styck" ? r.belopp * Math.abs(r.antal) : r.belopp) / (val.moms ? MOMS : 1);
  // En retur kan stå med minus bara i antalet eller bara i beloppet.
  const retur = r.antal < 0 || (summa !== null && summa < 0);
  return {
    radnr,
    dag: r.dag,
    ordernr: ordernummer(r.ordernr),
    klubb: text(r.klubb, 200),
    artikel: text(r.artikel, 200),
    titel: text(r.titel, 200) || text(r.artikel, 200),
    storlek: text(r.storlek, 60) || null,
    farg: text(r.farg, 80) || null,
    antal: retur ? -Math.abs(r.antal) : r.antal,
    belopp: summa === null ? null : Math.round((retur ? -Math.abs(summa) : summa) * 100) / 100,
    avbruten: arAvbruten(r.status),
  };
}

export type Tolkat = { rader: Saljrad[]; fel: Radfel[]; /** Raderna i filen som inte var tomma. */ antal: number };

/** Raderna ur tabellen med kolumnerna kopplade. `rubrikrad` är rubrikernas plats i tabellen, `excel` om den kom ur en Excelfil. */
export function tolkaTabell(tabell: string[][], rubrikrad: number, kol: Kolumner, val: Beloppsval, idag: string, excel = false): Tolkat {
  const rader = tabell.slice(rubrikrad + 1);
  const cell = (r: string[], f: Falt) => (kol[f] === undefined ? "" : (r[kol[f]!] ?? "").trim());
  const kolumnen = (f: Falt) => (kol[f] === undefined ? [] : rader.map((r) => r[kol[f]!] ?? "").filter(Boolean));
  const [antalD, beloppD, amerikansk] = [decimaltecken(kolumnen("antal"), excel), decimaltecken(kolumnen("belopp"), excel), manadForst(kolumnen("datum"))];
  const ut: Tolkat = { rader: [], fel: [], antal: 0 };
  rader.forEach((r, i) => {
    if (!r.some(Boolean)) return;
    // En summarad längst ner: ingen dag, klubb eller artikel.
    if (!cell(r, "datum") && !cell(r, "klubb") && !cell(r, "artikel")) return;
    ut.antal++;
    const s = granska(
      rubrikrad + i + 2,
      {
        datum: cell(r, "datum"),
        dag: tolkaDag(cell(r, "datum"), amerikansk),
        ordernr: cell(r, "ordernr"),
        klubb: cell(r, "klubb"),
        artikel: cell(r, "artikel") || cell(r, "namn"),
        titel: cell(r, "namn"),
        storlek: cell(r, "storlek"),
        farg: cell(r, "farg"),
        antal: tolkaTal(cell(r, "antal"), antalD),
        belopp: tolkaTal(cell(r, "belopp"), beloppD),
        harBelopp: Boolean(cell(r, "belopp")),
        status: cell(r, "status"),
        valuta: cell(r, "valuta"),
      },
      val,
      idag,
    );
    if ("text" in s) ut.fel.push(s);
    else ut.rader.push(s);
  });
  return ut;
}
