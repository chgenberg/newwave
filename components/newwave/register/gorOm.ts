import { skicka } from "./KlubbMarke";

/** Svaret från "Gör om" (app/api/v1/craft/products/gor-om), lagt ihop över alla anrop. */
export type Omgjort = { gjorda: number; stoppade: { title: string; skal?: string }[]; hoppade: number; annanFarg: number };

/**
 * Gör om alla klubbens produkter som skapats med äldre uppgifter. Servern tar några i taget, så det här frågar tills
 * ingen är kvar. `framsteg` får hur många som är behandlade, när de är fler än ett anrop.
 */
export async function gorOmKlubben(clubId: string, framsteg?: (klara: number, av: number) => void): Promise<Omgjort> {
  const allt: Omgjort = { gjorda: 0, stoppade: [], hoppade: 0, annanFarg: 0 };
  let ids: string[] | undefined;
  do {
    const r = (await skicka("/api/v1/craft/products/gor-om", { clubId, ...(ids ? { ids } : {}) })) as Omgjort & { kvar: string[] };
    allt.gjorda += r.gjorda;
    allt.hoppade += r.hoppade;
    allt.annanFarg += r.annanFarg;
    allt.stoppade.push(...r.stoppade);
    ids = r.kvar;
    const klara = allt.gjorda + allt.hoppade + allt.stoppade.length;
    if (ids.length) framsteg?.(klara, klara + ids.length);
  } while (ids.length);
  return allt;
}

const tal = (n: number) => n.toLocaleString("sv-SE");

/** Resultatet i ord, för klubbens shop. */
export const gorOmText = (r: Omgjort) =>
  [
    `${tal(r.gjorda)} ${r.gjorda === 1 ? "produkt är omgjord" : "produkter är omgjorda"}.`,
    r.annanFarg ? `${tal(r.annanFarg)} fick en annan plaggfärg, så att trycket syns.` : "",
    r.stoppade.length ? `${r.stoppade[0].title}: ${(r.stoppade[0].skal ?? "trycket stoppades i granskningen").replace(/\.$/, "")}.${r.stoppade.length > 1 ? ` ${tal(r.stoppade.length - 1)} till stoppades.` : ""}` : "",
    r.hoppade ? `${tal(r.hoppade)} säljs inte längre och står kvar som ${r.hoppade === 1 ? "den" : "de"} var.` : "",
  ]
    .filter(Boolean)
    .join(" ");
