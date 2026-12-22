/**
 * Plaggets typ, läst ur namnet (T-shirt, hoodie, jacka och så vidare). Möjligheterna (./mojligheter.ts) jämför
 * klubbarnas sortiment per typ: att en klubb har Basic T-shirt och en annan UM T-Shirt är ingen lucka. En typ säger
 * mer än kategorin (lib/oversikt/kategori.ts), där allt från strumpor till jackor är textil.
 */
export const PLAGGTYPER = ["halsduk", "keps", "mossa", "hoodie", "ziphood", "sweatshirt", "pike", "jacka", "vast", "byxor", "shorts", "strumpor", "linne", "tshirt", "flaska", "vaska", "ovrigt"] as const;
export type Plaggtyp = (typeof PLAGGTYPER)[number];

export const PLAGGTYP_NAMN: Record<Plaggtyp, string> = {
  halsduk: "Halsduk",
  keps: "Keps",
  mossa: "Mössa",
  hoodie: "Hoodie",
  ziphood: "Hoodie med dragkedja",
  sweatshirt: "Sweatshirt",
  pike: "Piké",
  jacka: "Jacka",
  vast: "Väst",
  byxor: "Byxor",
  shorts: "Shorts",
  strumpor: "Strumpor",
  linne: "Linne",
  tshirt: "T-shirt",
  flaska: "Flaska eller mugg",
  vaska: "Väska",
  ovrigt: "Övrigt",
};

/** Den första regeln som passar gäller: "Full Zip Hoodie" är en hoodie med dragkedja, "Sweatshirt" ingen T-shirt. */
const REGLER: [Plaggtyp, RegExp][] = [
  ["halsduk", /halsduk|scarf/],
  ["keps", /keps|\bcap\b|snapback|trucker/],
  ["mossa", /mössa|beanie|toque/],
  ["ziphood", /(zip|dragkedja).*hood|hood.*(zip|dragkedja)/],
  ["hoodie", /hood|huvtröja/],
  ["vast", /\bväst\b|\bvest\b|gilet|bodywarmer/],
  ["jacka", /jacka|jacket|softshell|fleece/],
  ["sweatshirt", /sweatshirt|collegetröja|crewneck|\bcrew\b|sweater/],
  ["pike", /piké|pique|\bpolo\b/],
  ["shorts", /shorts/],
  ["byxor", /byx|jogging|joggers|pants|tights|trousers/],
  ["strumpor", /strump|\bsocks?\b/],
  ["linne", /linne|tank ?top|\btank\b|singlet/],
  ["flaska", /flaska|bottle|mugg|\bmug\b|termos|thermos|kopp/],
  ["vaska", /väska|\bbag\b|kasse|\btote\b|ryggsäck|backpack/],
  ["tshirt", /t-shirt|tshirt|\btee\b|t-tröja/],
];

export function plaggtyp(kind: string | null, namn: string): Plaggtyp {
  if (kind === "halsduk") return "halsduk";
  const n = namn.toLowerCase();
  return REGLER.find(([, r]) => r.test(n))?.[0] ?? "ovrigt";
}
