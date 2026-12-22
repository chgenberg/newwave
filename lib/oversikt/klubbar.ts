import { urvaletsKlubbar } from "@/lib/forsaljning/rader";
import { type DashFilter, type Dashboard, dashboard, type KlubbTal, klubbnamn } from "./dashboard";
import { sporterna } from "./mojligheter";
import { shopPerKlubb, type ShopTal } from "./shoppar";

/**
 * Klubbarna med nyckeltal (New Waves krav U2 13.2, 13.3): alla klubbar som har en shop, eller har sålt något under
 * perioden eller perioden innan. Samma siffror som översikten och klubbens egen sida.
 */
export type KlubbRad = KlubbTal & ShopTal & { sport?: string };

export const SORTERING = ["forsaljning", "antal", "ordrar", "forandring", "publicerade", "namn"] as const;
export type Sortering = (typeof SORTERING)[number];
export const isSortering = (v: unknown): v is Sortering => SORTERING.includes(v as Sortering);

const NOLL = { ordrar: 0, antal: 0 };

export async function klubbrader(f: DashFilter, d?: Dashboard): Promise<KlubbRad[]> {
  const [siffror, shop] = await Promise.all([d ?? dashboard(f), shopPerKlubb({ bolag: f.bolag, klubbar: urvaletsKlubbar(f), kategori: f.kategori, sku: f.sku })]);
  const salt = new Map(siffror.klubbar.map((k) => [k.clubId, k]));
  const utan = [...shop].filter(([id, s]) => !salt.has(id) && s.publicerade + s.vantar + s.atgard > 0).map(([id]) => id);
  const [namn, sport] = await Promise.all([klubbnamn(utan, f.bolag), sporterna([...salt.keys(), ...utan])]);
  const tomt = (id: string): KlubbTal => {
    const tal = { ...NOLL, forsaljning: f.belopp === false ? null : 0 };
    return { clubId: id, namn: namn.get(id) ?? id, utanPris: 0, ...tal, fore: tal, senast: null, perKalla: {} };
  };
  return [...siffror.klubbar, ...utan.map(tomt)].map((k) => ({ ...k, ...(shop.get(k.clubId) ?? { publicerade: 0, vantar: 0, atgard: 0 }), ...(sport.has(k.clubId) ? { sport: sport.get(k.clubId) } : {}) }));
}

const andring = (k: KlubbRad) => (k.forsaljning === null ? k.antal - k.fore.antal : k.forsaljning - (k.fore.forsaljning ?? 0));

/** Den valda ordningen; störst först, namnen i bokstavsordning. Vid lika avgör namnet. */
export function sorteraKlubbar(rader: KlubbRad[], efter: Sortering): KlubbRad[] {
  const v: Record<Exclude<Sortering, "namn">, (k: KlubbRad) => number> = { forsaljning: (k) => k.forsaljning ?? k.antal, antal: (k) => k.antal, ordrar: (k) => k.ordrar, forandring: andring, publicerade: (k) => k.publicerade };
  const namn = (a: KlubbRad, b: KlubbRad) => a.namn.localeCompare(b.namn, "sv");
  return [...rader].sort((a, b) => (efter === "namn" ? 0 : v[efter](b) - v[efter](a)) || namn(a, b));
}

export const sokKlubbrader = (rader: KlubbRad[], q?: string) => {
  const s = q?.trim().toLowerCase();
  return s ? rader.filter((k) => k.namn.toLowerCase().includes(s) || k.clubId.includes(s) || (k.sport ?? "").toLowerCase().includes(s)) : rader;
};

/** Artiklarna vars namn eller nummer innehåller sökningen. Samma i listan och i Excel. */
export const sokProdukter = <T extends { sku: string; titel: string }>(rader: T[], q?: string): T[] => {
  const s = q?.trim().toLowerCase();
  return s ? rader.filter((p) => p.titel.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s)) : rader;
};
