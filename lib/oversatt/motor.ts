/**
 * Översättningen av gränssnittets texter. Nyckeln är den svenska texten så som den står i koden; `{0}`, `{1}` … är det
 * som fylls i (ett antal, ett namn, ett element). Tre slags nycklar:
 *
 *   x  hela texter: "Ny klubbkollektion"
 *   s  texter med delar i JSX: `<p>Visar {n} av {alla}</p>` blir "Visar {0} av {1}" och känns igen på delarnas plats
 *   m  texter med delar i en mallsträng: `${n} klubbar valda` blir "{0} klubbar valda" och känns igen som mönster
 *
 * En text som inte finns i ordboken (ett klubbnamn, det någon har skrivit) lämnas som den är. Ren modul utan React
 * och Next, så att testerna och skriptet läser samma regler.
 */
export type Ordbok = { x: Record<string, string>; s: Record<string, string>; m: Record<string, string>; tal?: Record<string, number[]> };
export type Sprakkod = "nb" | "da" | "de";

type Del = string | number;
type Struktur = { delar: Del[]; ut: Del[] };
type Monster = { delar: Del[]; tal: Set<number>; ut: Del[]; vikt: number; svag: boolean };

const DELAR = /\{(\d+)\}/;
/** "Visar {0} av {1}" → ["Visar ", 0, " av ", 1] */
export const dela = (s: string): Del[] => {
  const bitar = s.split(DELAR);
  return bitar.flatMap((b, i): Del[] => (i % 2 ? [Number(b)] : b ? [b] : []));
};

const MANADER: Record<Sprakkod, string[]> = {
  nb: ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"],
  da: ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"],
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
};
const KORTA: Record<Sprakkod, string[]> = {
  nb: ["jan.", "feb.", "mars", "apr.", "mai", "juni", "juli", "aug.", "sep.", "okt.", "nov.", "des."],
  da: ["jan.", "feb.", "mar.", "apr.", "maj", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."],
  de: ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."],
};
const DAGAR: Record<Sprakkod, string[]> = {
  nb: ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"],
  da: ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"],
  de: ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"],
};
const SV_MANADER = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
const SV_KORTA = ["jan.", "feb.", "mars", "apr.", "maj", "juni", "juli", "aug.", "sep.", "okt.", "nov.", "dec."];
const SV_DAGAR = ["måndag", "tisdag", "onsdag", "torsdag", "fredag", "lördag", "söndag"];
const SV_KORTA_DAGAR = ["mån", "tis", "ons", "tors?", "fre", "lör", "sön"];
const KORTA_DAGAR: Record<Sprakkod, string[]> = {
  nb: ["man.", "tir.", "ons.", "tor.", "fre.", "lør.", "søn."],
  da: ["man.", "tir.", "ons.", "tor.", "fre.", "lør.", "søn."],
  de: ["Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa.", "So."],
};
const DATUM = new RegExp(`(?:(?<!\\p{L})(${SV_DAGAR.join("|")}|(?:${SV_KORTA_DAGAR.join("|")})\\.?)( den)? )?(\\d{1,2})([\\s\\u00a0])(${SV_MANADER.join("|")}|jan|feb|apr|aug|sept?|okt|nov|dec)(\\.?)(?![\\p{L}])`, "giu");

const BARA_DATUM = new RegExp(`^${DATUM.source}$`, "iu");

/** Datum som koden redan har skrivit på svenska: "tisdag 22 december", "22 dec. 19:41". Inget annat i texten ändras. */
export function datum(s: string, sprak: Sprakkod): string {
  if (!/\d/.test(s)) return s;
  return s.replace(DATUM, (_hel, dag: string | undefined, den: string | undefined, tal: string, mellan: string, manad: string) => {
    const m = manad.toLowerCase();
    const lang = SV_MANADER.indexOf(m);
    // "mars", "maj", "juni" och "juli" är lika långa båda vägarna: med en veckodag framför är det den långa formen.
    const kort = lang < 0 || (!dag && SV_KORTA[lang] === m);
    const i = lang >= 0 ? lang : SV_KORTA.findIndex((k) => k.startsWith(m.slice(0, 3)));
    const ord = (kort ? KORTA : MANADER)[sprak][i];
    const dagNr = dag ? SV_DAGAR.findIndex((d) => d.slice(0, 3) === dag.toLowerCase().slice(0, 3)) : -1;
    const veckodag = dag ? (SV_DAGAR[dagNr] === dag.toLowerCase() ? DAGAR : KORTA_DAGAR)[sprak][dagNr] : "";
    const stor = dag && dag[0] !== dag[0].toLowerCase() ? veckodag[0].toUpperCase() + veckodag.slice(1) : veckodag;
    return `${stor ? `${stor}${sprak === "de" ? "," : den && sprak !== "nb" ? " den" : ""} ` : ""}${tal}.${mellan}${ord}`;
  });
}

/** Ett tal, också med sin enhet: "1 234", "385 625 kr", "12,5 %". */
const TAL = "[-−+–]?\\d(?:[\\d\\s\\u00a0\\u202f.,]*\\d)?(?:[\\s\\u00a0]?(?:kr|SEK|€|EUR|%|mm|cm|st|kB|MB|GB)(?!\\p{L}))?";
const TAL_HAR = new RegExp(TAL, "uy");

/**
 * Passar texten i mönstret? Ger det som stod på varje plats. Varje fast del söks från vänster och aldrig om igen, så
 * att tiden följer textens längd: ett reguljärt uttryck med flera platser i rad kan ta minuter på en lång text.
 */
function passa(delar: Del[], tal: Set<number>, s: string): Record<number, string> | undefined {
  const ut: Record<number, string> = {};
  let i = 0;
  for (let d = 0; d < delar.length; d++) {
    const del = delar[d];
    if (typeof del === "string") {
      if (!s.startsWith(del, i)) return undefined;
      i += del.length;
      continue;
    }
    if (tal.has(del)) {
      TAL_HAR.lastIndex = i;
      let t = TAL_HAR.exec(s)?.[0];
      if (!t) return undefined;
      // "56 % av maskorna": procenten hör till texten när den står i mönstret.
      const efter = delar[d + 1];
      if (typeof efter === "string" && !s.startsWith(efter, i + t.length)) t = t.replace(/\D+$/, "");
      ut[del] = t;
      i += t.length;
      continue;
    }
    const nasta = delar[d + 1];
    // Två platser i rad: allt hör till den sista, om den första inte är ett tal.
    let slut = s.length;
    if (typeof nasta === "number") slut = i;
    else if (nasta !== undefined) slut = d + 2 === delar.length ? s.length - nasta.length : s.indexOf(nasta, i);
    if (slut < i) return undefined;
    ut[del] = s.slice(i, slut);
    i = slut;
  }
  return i === s.length ? ut : undefined;
}

const bokstaver = (s: string) => (s.match(/\p{L}/gu) ?? []).length;
const ordI = (s: string) => s.toLowerCase().match(/\p{L}{2,}/gu) ?? [];

export type Oversattare = {
  sprak: Sprakkod;
  text: (s: string) => string;
  /** Barnen i ett element. Ger samma lista tillbaka när inget ändras. */
  barn: (b: unknown[]) => unknown[];
};

const MINNE = 4000;
/** Längre än så är ingen text i gränssnittet, och så många uppslag räcker till varje text som koden sätter ihop. */
const LANGST = 1200;
const UPPSLAG = 300;
/** Ett mönster med så här få fasta bokstäver ("{0} och {1}") säger inget om vad texten är. */
const LITE = 8;
/** Ett namn, en kod eller ett belopp: inga vanliga ord. "Vimmelby IF", "Åsa Cupen 2026", "249 kr". */
const namn = (s: string) => !/(?<!\p{L})\p{Ll}{3,}/u.test(s);
const MED_TAL = new RegExp(`^(${TAL}) (\\p{L}[^]*)$`, "u");
const OCH: Record<Sprakkod, Record<string, string>> = {
  nb: { och: "og", eller: "eller", samt: "samt", ", och": " og" },
  da: { och: "og", eller: "eller", samt: "samt", ", och": " og" },
  de: { och: "und", eller: "oder", samt: "sowie", ", och": " und" },
};
const stor = (s: string) => s[0].toUpperCase() + s.slice(1);
const liten = (s: string) => s[0].toLowerCase() + s.slice(1);

export function skapa(ordbok: Ordbok, sprak: Sprakkod, saknas?: (s: string) => void): Oversattare {
  const exakt = new Map(Object.entries(ordbok.x));
  const strukturer = new Map<string, Struktur[]>();
  for (const [k, v] of Object.entries(ordbok.s)) {
    const delar = dela(k);
    // Den längsta fasta delen pekar ut nyckeln: antalet delar, platsen och texten.
    let plats = -1;
    delar.forEach((d, i) => typeof d === "string" && (plats < 0 || d.length > (delar[plats] as string).length) && (plats = i));
    if (plats < 0) continue;
    const nyckel = `${delar.length}|${plats}|${delar[plats]}`;
    const lista = strukturer.get(nyckel);
    const post = { delar, ut: dela(v) };
    if (lista) lista.push(post);
    else strukturer.set(nyckel, [post]);
  }
  const strukturLangder = new Set([...strukturer.keys()].map((k) => Number(k.slice(0, k.indexOf("|")))));

  // Mönstren slås upp på sitt mest ovanliga ord, så att en text bara prövas mot de få som kan stämma.
  const monster = new Map<string, Monster[]>();
  const poster = Object.entries(ordbok.m).map(([k, v]) => {
    const delar = dela(k);
    const tal = new Set(ordbok.tal?.[k] ?? []);
    const vikt = bokstaver(delar.filter((d) => typeof d === "string").join(""));
    // "Ta bort {0}?" är tydligt nog; "{0} med {1}" och "till {0}" är det inte.
    const svag = vikt < LITE && (delar.filter((d) => typeof d === "number").length > 1 || !/^\p{Lu}/u.test(k));
    return { k, m: { delar, tal, ut: dela(v), vikt, svag } };
  });
  const antal = new Map<string, number>();
  for (const { k } of poster) for (const o of new Set(ordI(k.replace(/\{\d+\}/g, "\u0000")))) antal.set(o, (antal.get(o) ?? 0) + 1);
  for (const { k, m } of poster) {
    // Bara hela ord: ett ord som sitter ihop med en ifylld del står inte för sig i den färdiga texten.
    const fria = k.replace(/\p{L}*\{\d+\}\p{L}*/gu, "\u0000");
    const ord = ordI(fria).sort((a, b) => (antal.get(a) ?? 0) - (antal.get(b) ?? 0) || b.length - a.length)[0] ?? "";
    const lista = monster.get(ord);
    if (lista) lista.push(m);
    else monster.set(ord, [m]);
  }
  for (const lista of monster.values()) lista.sort((a, b) => b.vikt - a.vikt);

  const minne = new Map<string, string>();

  /** Hela texten, också när koden har bytt första bokstaven: "Hoodie" mitt i en mening är "hoodie". Tyskan behåller den stora. */
  function hel(s: string): string | undefined {
    const e = exakt.get(s);
    if (e !== undefined || !s) return e;
    const st = stor(s);
    if (st !== s) {
      const v = exakt.get(st);
      return v === undefined ? undefined : sprak === "de" ? v : liten(v);
    }
    const v = exakt.get(liten(s));
    return v === undefined ? undefined : stor(v);
  }

  /** Översatt, eller ett namn som ska stå kvar. Annars är texten något som någon har skrivit. */
  const del = (s: string, djup: number): string | undefined => {
    const ut = inne(s, djup + 1);
    return ut !== s || namn(s) || hel(s) !== undefined ? ut : undefined;
  };

  /** Det koden har satt ihop: "Hoodie, T-shirt och Halsduk", "Keps – Vimmelby IF, 249 kr". Bara när varje del är känd eller ett namn. */
  function lista(s: string, djup: number): string | undefined {
    // "Veckan från 29 dec.", "Märkesfärg #0E3B43": en känd början och sedan ett datum, ett tal eller en kod.
    const d = /^(\D*?\p{L}.*?) ([#\d].*)$/u.exec(s);
    if (d && !BARA_DATUM.test(s)) {
      const [x, y] = [hel(d[1]), datum(d[2], sprak)];
      if (x !== undefined && (namn(d[2]) || y !== d[2])) return `${x} ${y}`;
    }
    // Ett namn eller en rubrik före texten: "Klubb – Brandbook, kalender och shop."
    for (const skilje of [" – ", " = ", ": "]) {
      const i = s.indexOf(skilje);
      if (i < 1) continue;
      const [a, b] = [s.slice(0, i), s.slice(i + skilje.length)];
      const [x, y] = [del(a, djup), del(b, djup)];
      if (x !== undefined && y !== undefined && (x !== a || y !== b)) return x + skilje + y;
    }
    // "Skickade offerten. (Q-2041, Västkust Profil)"
    const p = /^([^(]+) \(([^()]+)\)$/.exec(s);
    if (p) {
      const [x, y] = [del(p[1], djup), del(p[2], djup)];
      if (x !== undefined && y !== undefined && (x !== p[1] || y !== p[2])) return `${x} (${y})`;
    }
    // Varan och dess färg: "T-shirt vit".
    const f = /^(.+) (\p{Ll}+)$/u.exec(s);
    if (f) {
      const [x, y] = [hel(f[1]), exakt.get(f[2])];
      if (x !== undefined && y !== undefined) return `${x} ${y}`;
    }
    const slut = /[.:!?…]$/.test(s) ? s.slice(-1) : "";
    const bitar = (slut ? s.slice(0, -1) : s).split(/(, och | och | eller | samt |, | \+ | \/ )/);
    if (bitar.length < 3) return undefined;
    const ut: string[] = [];
    for (let i = 0; i < bitar.length; i++) {
      const v = i % 2 ? (OCH[sprak][bitar[i].trim()] ? `${bitar[i] === ", och " ? "" : " "}${OCH[sprak][bitar[i].trim()]} ` : bitar[i]) : del(bitar[i], djup);
      if (v === undefined) return undefined;
      ut.push(v);
    }
    return ut.some((u, i) => i % 2 === 0 && u !== bitar[i]) ? ut.join("") + slut : undefined;
  }

  let uppslag = 0;

  function karna(s: string, djup: number): string | undefined {
    const e = hel(s);
    if (e !== undefined) return e;
    if (djup > 3 || s.length > LANGST || ++uppslag > UPPSLAG) return undefined;
    const n = MED_TAL.exec(s);
    const enhet = n ? hel(n[2]) : undefined;
    if (enhet !== undefined) return `${n![1]} ${enhet}`;
    let bast: { m: Monster; ut: string } | undefined;
    for (const o of new Set(["", ...ordI(s)])) {
      for (const m of monster.get(o) ?? []) {
        if (bast && m.vikt <= bast.m.vikt) break;
        const g = passa(m.delar, m.tal, s);
        if (!g) continue;
        // Flera meningar på en plats: mönstret är bara början av texten. Meningarna prövas var för sig nedan.
        if (Object.values(g).some((v) => /[.!?] \p{Lu}/u.test(v) && hel(v) === undefined)) continue;
        const delar = m.ut.map((d) => (typeof d === "string" ? d : inne(g[d] ?? "", djup + 1)));
        // Ord som ingen känner igen på var sida om ett litet ord är en annan text: "Skjorta med lapp", inte "{0} med {1}".
        if (m.svag && m.ut.some((d, i) => typeof d === "number" && delar[i] === g[d] && !namn(delar[i]) && hel(delar[i]) === undefined)) continue;
        // "Omsättning exkl. moms." slutar med en punkt som redan kan stå i översättningen.
        bast = { m, ut: delar.join("").replace(/(?<!\.)\.\.(?!\.)/g, ".") };
        break;
      }
    }
    if (bast) return bast.ut;
    // "· 3 kvar", ", 2 borttagna": fortsättningen på en rad.
    const fort = /^([·,;+–✓✔→←×•] ?)(.+)$/u.exec(s);
    if (fort) {
      const ut = del(fort[2], djup);
      return ut === undefined || ut === fort[2] ? undefined : fort[1] + ut;
    }
    // "Öppna shoppen ↗", "Till kassan →"
    const pil = /^(.+?)( ?[↗→›])$/u.exec(s);
    if (pil) {
      const ut = del(pil[1], djup);
      return ut === undefined || ut === pil[1] ? undefined : ut + pil[2];
    }
    if (s.includes(" · ")) {
      const bitar = s.split(" · ");
      const ut = bitar.map((b) => inne(b, djup + 1));
      if (ut.some((u, i) => u !== bitar[i])) return ut.join(" · ");
    }
    const l = lista(s, djup);
    if (l !== undefined) return l;
    // Flera meningar som koden har lagt efter varandra. Bara när alla är kända, så att en text aldrig blir halv.
    const meningar = s.split(/(?<=[.!?]) (?=\p{Lu}|\d)/u);
    if (meningar.length > 1) {
      const ut = meningar.map((b) => karna(b, djup + 1));
      if (ut.every((u) => u !== undefined)) return ut.join(" ");
    }
    // Ett namn i genitiv så som genitive() skriver det: "AIK:s".
    if (/^[^.!?]{1,60}[\p{Lu}\d]:s$/u.test(s)) return `${s.slice(0, -2)}${sprak === "da" ? "'s" : "s"}`;
    return undefined;
  }

  /** Mellanslagen runt texten hör till sidan och behålls. */
  function inne(s: string, djup: number): string {
    const karnan = s.trim();
    if (karnan.length < 2 || !/\p{L}/u.test(karnan)) return s;
    let ut = karna(karnan, djup);
    if (ut === undefined && /\s\s|\n/.test(karnan)) ut = karna(karnan.replace(/\s+/g, " "), djup);
    if (ut === undefined) {
      ut = datum(karnan, sprak);
      if (ut === karnan) {
        if (!djup) saknas?.(karnan);
        return s;
      }
    }
    return karnan === s ? ut : s.slice(0, s.indexOf(karnan)) + ut + s.slice(s.indexOf(karnan) + karnan.length);
  }

  function text(s: string): string {
    const m = minne.get(s);
    if (m !== undefined) return m;
    uppslag = 0;
    const ut = inne(s, 0);
    if (minne.size >= MINNE) minne.clear();
    minne.set(s, ut);
    return ut;
  }

  function barn(b: unknown[]): unknown[] {
    if (strukturLangder.has(b.length)) {
      for (let i = 0; i < b.length; i++) {
        if (typeof b[i] !== "string") continue;
        const hit = strukturer.get(`${b.length}|${i}|${b[i]}`)?.find((st) => st.delar.every((d, j) => typeof d === "number" || d === b[j]));
        if (!hit) continue;
        const varde = hit.delar.flatMap((d, j) => (typeof d === "number" ? [ett(b[j])] : []));
        return hit.ut.map((d) => (typeof d === "number" ? varde[d] : d));
      }
    }
    let andrad = false;
    const ut = b.map((v) => {
      const n = ett(v);
      if (n !== v) andrad = true;
      return n;
    });
    return andrad ? ut : b;
  }

  const ett = (v: unknown): unknown => (typeof v === "string" ? text(v) : Array.isArray(v) ? barn(v) : v);

  return { sprak, text, barn };
}
