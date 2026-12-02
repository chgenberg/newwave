import { sortiment } from "./sortiment";
import { forberedPublicerade, stilLage } from "./stil";

/**
 * Kön mot New Wave, körd av serverns timer varje minut (instrumentation.ts). Den förbereder publicerade
 * klubbprodukter som väntar – tryckfil, placeringsbild, produktbilder och JSON – några åt gången, så att tusentals
 * produkter blir klara utan att någon sitter kvar vid sidan.
 *
 * Kön laddar aldrig upp något. Uppladdningen (`laddaUppStil` i lib/nwg/stil.ts) görs bara på en uttrycklig begäran
 * för en design, och bara när NWG_SEND=1 – så att inget som förberetts som prov följer med när uppladdningen slås på.
 * En uppladdad produkt blir säljbar direkt och syns för Intersport.
 *
 * En körning åt gången per process. Två processer kan förbereda samma produkt samtidigt; resultatet blir detsamma.
 */

const g = globalThis as unknown as { nwgKo?: boolean };

export type KoResultat = { forberedda: number; anmarkningar: number; fel: number; vantar: number };

export async function korNwgKo(opts: { maxMs?: number } = {}): Promise<KoResultat | null> {
  if (g.nwgKo || !sortiment()) return null;
  g.nwgKo = true;
  const slut = Date.now() + (opts.maxMs ?? 40_000);
  const res: KoResultat = { forberedda: 0, anmarkningar: 0, fel: 0, vantar: 0 };
  try {
    for (let kvar = 1; kvar > 0 && Date.now() < slut; ) {
      const r = await forberedPublicerade({ max: 6 });
      res.forberedda += r.forberedda;
      res.anmarkningar += r.anmarkningar;
      res.fel += r.fel;
      kvar = r.gjorda ? r.kvar : 0;
    }
    res.vantar = (await stilLage()).vantar;
    if (res.forberedda || res.anmarkningar || res.fel) console.log(`nwg/kö: ${res.forberedda} förberedda, ${res.anmarkningar} med anmärkning, ${res.fel} fel, ${res.vantar} väntar`);
    return res;
  } finally {
    g.nwgKo = false;
  }
}
