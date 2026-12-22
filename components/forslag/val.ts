import { productOptions } from "@/components/poc/craft/catalogOptions";
import { forslagsmallar } from "@/lib/forslag/mallar";
import { harMarke } from "@/lib/forslag/nykund";
import { listDesigns } from "@/lib/poc/store";

export type Motiv = { id: string; slag: "mall" | "design"; namn: string; stil: string };
export type Plaggval = { sku: string; namn: string; foto?: string; egen: boolean; farger: { namn: string; hex: string; foto?: string }[] };

/** Bilden av en egen produkt visas bara för personalen på sin vanliga adress; här går den genom förslagets egen. */
const foto = (url: string | undefined) => {
  const m = /^\/api\/v1\/craft\/egna\/foto\/([^/?]+)/.exec(url ?? "");
  return m ? `/api/v1/b2b/forslag/bild?foto=${encodeURIComponent(m[1])}` : url;
};

/** Designerna och plaggen som går att välja: bolagets wordmarks och uppladdade designer, New Waves plagg och bolagets egna produkter. */
export async function forslagsvalen(companyId: string, till: { klubb: string } | { kund: string; /** Den nya kundens sparade uppgifter. */ profil?: string | null }): Promise<{ motiv: Motiv[]; plagg: Plaggval[] }> {
  const [mallar, designer, alla, marke] = await Promise.all([forslagsmallar(companyId), listDesigns(companyId), productOptions({ bara: "nwg", bolag: companyId }), "kund" in till ? harMarke(till.kund, till.profil) : harMarke(till.klubb)]);
  // Halsduken stickas med kundens märke: utan det finns den inte att välja.
  const produkter = marke ? alla : alla.filter((p) => p.kind !== "halsduk");
  const mottagare: Record<string, string> = "kund" in till ? { kund: till.kund } : { klubb: till.klubb };
  return {
    // Ett sparat wordmark är samma mall igen: bara de uppladdade designerna läggs till. En sparad halsduk är en färdig
    // vara för sin egen klubb, inget motiv.
    motiv: [...designer.filter((d) => d.source.type === "fil" && !d.source.halsduk).map((d): Motiv => ({ id: d.id, slag: "design", namn: d.name, stil: "Egna designer" })), ...mallar.map((m): Motiv => ({ id: m.id, slag: "mall", namn: m.namn, stil: m.stil }))],
    // En halsduk har inget foto: den visas som den blir för kunden.
    plagg: produkter.map((p) => ({ sku: p.sku, namn: p.name, ...(p.photo ? { foto: foto(p.photo) } : p.kind === "halsduk" ? { foto: `/api/v1/b2b/forslag/bild?${new URLSearchParams({ halsduk: "1", ...mottagare })}` } : {}), egen: Boolean(p.egen), farger: (p.colorOptions ?? []).map((c) => ({ namn: c.name, hex: c.hex, ...(foto(c.photo) ? { foto: foto(c.photo) } : {}) })) })),
  };
}
