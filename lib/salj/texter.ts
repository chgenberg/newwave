import type { Kategori } from "@/lib/oversikt/kategori";
import type { Sprak } from "@/lib/sprak";

/**
 * De fasta orden i säljmaterialet, förslagen och presentationerna, på klubbens språk (lib/sprak.ts). Det som en person
 * skriver – rubriker, meddelanden och säljargument – översätts aldrig här.
 */
export type SaljTexter = {
  forslag: string;
  forslagRubrik: (till: string) => string;
  kollektionTill: (till: string) => string;
  kollektion: string;
  kollektioner: string;
  innehall: string;
  ide: string;
  produkterna: string;
  detaljer: string;
  bilder: string;
  priser: string;
  pris: string;
  bestall: string;
  produkt: string;
  artikelnr: string;
  farg: string;
  storlekar: string;
  enStorlek: string;
  tryck: string;
  tillval: string;
  /** Produkten går att beställa med namn, nummer eller båda. */
  medNamn: (v: { namn: boolean; nummer: boolean }) => string;
  minstaAntal: string;
  st: (n: number) => string;
  minst: (n: number) => string;
  perStyck: string;
  inkl: string;
  exkl: string;
  kontakt: string;
  villkor: string;
  klubbar: (n: number) => string;
  produkter: (n: number) => string;
  /** Stegen: `lank` när klubbens shop har en adress, `leverans` när bolaget har angett leveranstiden. */
  steg: (o: { lank: boolean; kontakt: boolean; min: string | null; leverans?: string }) => string[];
  fler: (n: number) => string;
  prisSaknas: string;
  oppna: string;
  lankSlut: string;
  nyLank: string;
  hamtaPdf: string;
  hamtaPpt: string;
  hamtaBilder: string;
  datum: (d: Date) => string;
  kategori: Record<Kategori, string>;
  ide_text: (klubb: string, designer: string[]) => string;
};

const SV: SaljTexter = {
  forslag: "Förslag",
  forslagRubrik: (till) => `Förslag till ${till}`,
  kollektionTill: (till) => `Klubbkollektion till ${till}`,
  kollektion: "Klubbkollektionen",
  kollektioner: "Klubbkollektioner",
  innehall: "Innehåll",
  ide: "Idén",
  produkterna: "Produkterna",
  detaljer: "Produkterna i detalj",
  bilder: "Bilder",
  priser: "Priser",
  pris: "Pris",
  bestall: "Så beställer ni",
  produkt: "Produkt",
  artikelnr: "Artikelnummer",
  farg: "Färg",
  storlekar: "Storlekar",
  enStorlek: "En storlek",
  tryck: "Tryck",
  tillval: "Tillval",
  medNamn: ({ namn, nummer }) => (namn && nummer ? "Med namn och nummer" : namn ? "Med namn" : "Med nummer"),
  minstaAntal: "Minsta antal",
  st: (n) => `${n.toLocaleString("sv-SE")} st`,
  minst: (n) => `minst ${n.toLocaleString("sv-SE")} st`,
  perStyck: "/ st",
  inkl: "inkl. moms",
  exkl: "exkl. moms",
  kontakt: "Kontakt",
  villkor: "Villkor",
  klubbar: (n) => `${n} ${n === 1 ? "klubb" : "klubbar"}`,
  produkter: (n) => `${n} ${n === 1 ? "produkt" : "produkter"}`,
  steg: ({ lank, kontakt, min, leverans }) => [
    `Välj produkter, storlekar och antal.${min ? ` ${min}` : ""}`,
    lank && kontakt ? "Beställ i klubbens shop, eller skicka ordern till kontakten här." : lank ? "Beställ i klubbens shop." : "Skicka ordern till er säljare.",
    leverans ? `Leveranstid: ${leverans}` : "Ni får en bekräftelse med leveranstiden.",
  ],
  fler: (n) => `och ${n} till`,
  prisSaknas: "Pris på förfrågan",
  oppna: "Öppna",
  lankSlut: "Länken gäller inte längre.",
  nyLank: "Be om en ny länk.",
  hamtaPdf: "PDF",
  hamtaPpt: "PowerPoint",
  hamtaBilder: "Bilder",
  datum: (d) => d.toLocaleDateString("sv-SE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Stockholm" }),
  kategori: { textil: "Textil", kepsar: "Kepsar", mossor: "Mössor", halsdukar: "Halsdukar", hardvaror: "Hårdvaror", ovrigt: "Övrigt" },
  ide_text: (klubb, designer) => `En kollektion för ${klubb} i egna färger.${designer.length ? `\n\n${designer.length === 1 ? "Design" : "Designer"}: ${designer.join(", ")}.` : ""}`,
};

const DE: SaljTexter = {
  forslag: "Vorschlag",
  forslagRubrik: (till) => `Vorschlag für ${till}`,
  kollektionTill: (till) => `Vereinskollektion für ${till}`,
  kollektion: "Vereinskollektion",
  kollektioner: "Vereinskollektionen",
  innehall: "Inhalt",
  ide: "Die Idee",
  produkterna: "Die Produkte",
  detaljer: "Die Produkte im Detail",
  bilder: "Bilder",
  priser: "Preise",
  pris: "Preis",
  bestall: "So bestellen Sie",
  produkt: "Produkt",
  artikelnr: "Artikelnummer",
  farg: "Farbe",
  storlekar: "Größen",
  enStorlek: "Einheitsgröße",
  tryck: "Druck",
  tillval: "Option",
  medNamn: ({ namn, nummer }) => (namn && nummer ? "Mit Name und Nummer" : namn ? "Mit Name" : "Mit Nummer"),
  minstaAntal: "Mindestmenge",
  st: (n) => `${n.toLocaleString("de-DE")} Stück`,
  minst: (n) => `mindestens ${n.toLocaleString("de-DE")} Stück`,
  perStyck: "/ Stück",
  inkl: "inkl. MwSt.",
  exkl: "zzgl. MwSt.",
  kontakt: "Kontakt",
  villkor: "Bedingungen",
  klubbar: (n) => `${n} ${n === 1 ? "Verein" : "Vereine"}`,
  produkter: (n) => `${n} ${n === 1 ? "Produkt" : "Produkte"}`,
  steg: ({ lank, kontakt, min, leverans }) => [
    `Produkte, Größen und Mengen auswählen.${min ? ` ${min}` : ""}`,
    lank && kontakt ? "Im Vereinsshop bestellen oder die Bestellung an den Kontakt hier senden." : lank ? "Im Vereinsshop bestellen." : "Die Bestellung an Ihren Ansprechpartner senden.",
    leverans ? `Lieferzeit: ${leverans}` : "Sie erhalten eine Bestätigung mit der Lieferzeit.",
  ],
  fler: (n) => `und ${n} weitere`,
  prisSaknas: "Preis auf Anfrage",
  oppna: "Öffnen",
  lankSlut: "Der Link ist nicht mehr gültig.",
  nyLank: "Bitten Sie um einen neuen Link.",
  hamtaPdf: "PDF",
  hamtaPpt: "PowerPoint",
  hamtaBilder: "Bilder",
  datum: (d) => d.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" }),
  kategori: { textil: "Textilien", kepsar: "Caps", mossor: "Mützen", halsdukar: "Schals", hardvaror: "Accessoires", ovrigt: "Weiteres" },
  ide_text: (klubb, designer) => `Eine Kollektion für ${klubb} in eigenen Farben.${designer.length ? `\n\n${designer.length === 1 ? "Design" : "Designs"}: ${designer.join(", ")}.` : ""}`,
};

export const saljTexter = (sprak: Sprak): SaljTexter => (sprak === "de" ? DE : SV);

// ── Produktunderlagets svenska ord på tyska ─────────────────────────────────

const YTOR_DE: Record<string, string> = { "Mitt på bröstet": "Mitte Brust", "Vänster bröst": "Linke Brust", "Höger bröst": "Rechte Brust", Bröstet: "Brust", Rygg: "Rücken", Ryggen: "Rücken", "Vänster ärm": "Linker Ärmel", "Höger ärm": "Rechter Ärmel", Ärmen: "Ärmel", Låret: "Oberschenkel", Framsidan: "Vorderseite", Baksidan: "Rückseite", Fronten: "Front" };
const METODER_DE: Record<string, string> = { Transfer: "Transferdruck", "Transfer (DTF)": "Transferdruck (DTF)", Screentryck: "Siebdruck", DTG: "DTG", Brodyr: "Stick", Broderi: "Stick", "Vävt emblem": "Gewebtes Emblem", Gravyr: "Gravur", Tampongtryck: "Tampondruck", Digitaltryck: "Digitaldruck", Sublimering: "Sublimation", Stickat: "Gestrickt" };
const FARGER_DE: Record<string, string> = { svart: "Schwarz", vit: "Weiß", marin: "Marine", marinblå: "Marineblau", röd: "Rot", blå: "Blau", grön: "Grün", gul: "Gelb", grå: "Grau", orange: "Orange", lila: "Violett", vinröd: "Weinrot", brun: "Braun", natur: "Natur", stål: "Edelstahl", ljusgrå: "Hellgrau", mörkgrå: "Dunkelgrau", beige: "Beige" };

/** Färgerna i New Waves plaggunderlag har engelska namn. */
const FARGER_EN: Record<string, string> = { white: "vit", black: "svart", navy: "marin", red: "röd", blue: "blå", green: "grön", yellow: "gul", grey: "grå", "grey melange": "gråmelerad", "ash grey melange": "ljusgrå melerad" };
FARGER_DE["gråmelerad"] = "Grau meliert";
FARGER_DE["ljusgrå melerad"] = "Hellgrau meliert";

/** Ytan och metoden på klubbens språk. Ett eget namn på en yta som inte finns på tyska utelämnas hellre än visas på svenska. */
export const ytanPa = (yta: string | undefined, sprak: Sprak) => (!yta || sprak === "sv" ? yta : YTOR_DE[yta]);
export const metodenPa = (metod: string | undefined, sprak: Sprak) => (!metod || sprak === "sv" ? metod : METODER_DE[metod]);
export function fargenPa(farg: string | undefined, sprak: Sprak): string | undefined {
  if (!farg) return undefined;
  const sv = FARGER_EN[farg.toLowerCase()] ?? farg;
  if (sprak === "sv") return sv.charAt(0).toLocaleUpperCase("sv-SE") + sv.slice(1);
  return FARGER_DE[sv.toLowerCase()] ?? (/[åäö]/i.test(sv) ? undefined : sv);
}

/** "XXS–5XL", "S, M, L" eller "En storlek". */
export function storlekstext(storlekar: readonly string[], sprak: Sprak): string {
  const s = storlekar.filter(Boolean);
  if (!s.length || (s.length === 1 && /^(one ?size|os|en storlek)$/i.test(s[0]))) return saljTexter(sprak).enStorlek;
  return s.length > 3 ? `${s[0]}–${s.at(-1)}` : s.join(", ");
}

/** Priset i kronor eller euro, med ören bara när det har sådana. */
export function pristext(belopp: number, valuta: "SEK" | "EUR"): string {
  if (valuta === "EUR") return `${belopp.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const hela = Number.isInteger(belopp);
  return `${belopp.toLocaleString("sv-SE", { minimumFractionDigits: hela ? 0 : 2, maximumFractionDigits: 2 })} kr`;
}
