import { iSammanhang } from "./anropslogg";
import { korAvlasning, stadaKopplingen } from "./avlasning";
import { pausKvar } from "./paus";
import { sortiment } from "./sortiment";
import { forberedPublicerade, korBegarda, stilLage } from "./stil";

/**
 * Kön mot New Wave, körd av serverns timer varje minut (instrumentation.ts). Den förbereder publicerade
 * klubbprodukter som väntar – tryckfil, placeringsbild, produktbilder och JSON – några åt gången, så att tusentals
 * produkter blir klara utan att någon sitter kvar vid sidan.
 *
 * Kön begär aldrig något hos New Wave på egen hand. Kontroll, uppladdning och avstängning begärs uttryckligen för en
 * kollektion eller en produkt (`begar` i lib/nwg/stil.ts), och kön utför det som är begärt – bara när NWG_SEND är
 * satt, och en begäran som blivit liggande ett dygn släpps, så att inget gammalt följer med när uppladdningen slås på.
 * Det enda som sker av sig självt är att en uppladdad produkt som tagits ur shoppen stängs av hos New Wave.
 * En uppladdad produkt blir säljbar direkt och syns för Intersport.
 *
 * Har New Wave bett oss vänta (paus.ts) vilar hela kön, också bygget av nya underlag, som kan hämta foton från dem.
 *
 * En körning åt gången per process. Två processer kan förbereda samma produkt samtidigt; resultatet blir detsamma.
 */

const g = globalThis as unknown as { nwgKo?: boolean };

export type KoResultat = { forberedda: number; anmarkningar: number; fel: number; vantar: number; skickade: number };

export async function korNwgKo(opts: { maxMs?: number } = {}): Promise<KoResultat | null> {
  if (g.nwgKo || !sortiment()) return null;
  g.nwgKo = true;
  const slut = Date.now() + (opts.maxMs ?? 40_000);
  const res: KoResultat = { forberedda: 0, anmarkningar: 0, fel: 0, vantar: 0, skickade: 0 };
  try {
    await stadaKopplingen();
    if ((await pausKvar("api")) > 60_000) return res;
    return await iSammanhang({ vem: "Plattformen", anledning: "Underlag" }, () => korMed(res, slut));
  } finally {
    g.nwgKo = false;
  }
}

async function korMed(res: KoResultat, slut: number): Promise<KoResultat> {
  for (let kvar = 1; kvar > 0 && Date.now() < slut;) {
    const r = await forberedPublicerade({ max: 6, bolag: null });
    res.forberedda += r.forberedda;
    res.anmarkningar += r.anmarkningar;
    res.fel += r.fel;
    kvar = r.gjorda ? r.kvar : 0;
  }
  // Det som är begärt hos New Wave, i tiden som är kvar (minst några sekunder).
  res.skickade = (await korBegarda({ maxMs: Math.max(8_000, slut - Date.now()) })).gjorda;
  res.vantar = (await stilLage(null)).vantar;
  // En gång om dygnet läses läget tillbaka. Går det inte står det i anropsloggen, och kön går vidare som vanligt.
  await korAvlasning().catch((e) => console.error("nwg/avläsning", e instanceof Error ? e.message : e));
  if (res.forberedda || res.anmarkningar || res.fel || res.skickade) console.log(`nwg/kö: ${res.forberedda} förberedda, ${res.anmarkningar} med anmärkning, ${res.fel} fel, ${res.vantar} väntar${res.skickade ? `, ${res.skickade} utförda hos New Wave` : ""}`);
  return res;
}
