/**
 * Uppställningen i en gruppbild (New Waves krav U2 16.6): vilka produkter som står var, i sin rätta storlek mot varandra,
 * på vilken bakgrund. Ren fil utan server, så att verktyget där gruppen byggs och servern som ritar den räknar likadant.
 */

export const GRUPPFORMAT = { liggande: { namn: "Liggande", bredd: 3600, hojd: 2700 }, kvadrat: { namn: "Kvadrat", bredd: 3000, hojd: 3000 }, staende: { namn: "Stående", bredd: 2560, hojd: 3200 } } as const;
export type Gruppformat = keyof typeof GRUPPFORMAT;
export const UPPSTALLNINGSFORMER = { rad: "På rad", overlapp: "Överlappande", trappa: "Trappa" } as const;
export type Uppstallningsform = keyof typeof UPPSTALLNINGSFORMER;
export const SKUGGOR = { golv: "Står", vagg: "Hänger" } as const;
export type Skugga = keyof typeof SKUGGOR;
export const BAKGRUNDER = { "#FFFFFF": "Vit", "#EFEFEC": "Ljusgrå", "#DDD6C9": "Sand", "#C9D3D6": "Dimblå", "#3A3D40": "Grafit" } as const;
export const MAX_I_GRUPP = 8;

/** En produkt i gruppen: mallen den kommer ur, mitten i sidled och underkanten, i andelar av bilden, och höjden i cm. */
export type Gruppdel = { mall: string; x: number; y: number; cm: number };
export type Uppstallningen = {
  format: Gruppformat;
  bakgrund: string;
  skugga: Skugga;
  /** Så många centimeter bildens bredd motsvarar. */
  breddCm: number;
  /** Bakerst först. */
  delar: Gruppdel[];
};

/** Produktens mått till uppställningen: höjden i centimeter och proportionen, bredd genom höjd. */
export type Gruppmatt = { mall: string; cm: number; kvot: number };

const r4 = (v: number) => Math.round(v * 10_000) / 10_000;

/** Produkterna uppställda: på rad, överlappande med den mittersta främst, eller i en trappa. Alla ryms med luft runt om. */
export function stallUpp(produkter: readonly Gruppmatt[], form: Uppstallningsform, o: { format: Gruppformat; bakgrund: string; skugga: Skugga }): Uppstallningen {
  const { bredd, hojd } = GRUPPFORMAT[o.format];
  const n = produkter.length;
  const b = produkter.map((p) => p.cm * p.kvot);
  const hogst = Math.max(1, ...produkter.map((p) => p.cm));
  // Mitten för varje produkt i sidled, i centimeter från den första.
  const steg = form === "rad" ? 1.06 : form === "overlapp" ? 0.62 : 0.5;
  const mitt = [0];
  for (let i = 1; i < n; i++) mitt.push(mitt[i - 1] + ((b[i - 1] + b[i]) / 2) * steg);
  const djup = (i: number) => (form === "overlapp" ? Math.abs(i - (n - 1) / 2) : form === "trappa" ? n - 1 - i : 0);
  // Det som står längre bak står också lite högre upp i bilden, som på ett golv sett lite uppifrån.
  const upp = o.skugga === "golv" ? 0.035 : 0.05;
  const lyft = produkter.map((_, i) => djup(i) * hogst * upp);
  const [vanster, hoger] = [Math.min(...mitt.map((m, i) => m - b[i] / 2)), Math.max(...mitt.map((m, i) => m + b[i] / 2))];
  const topp = Math.max(...produkter.map((p, i) => p.cm + lyft[i]));
  const breddCm = Math.max((hoger - vanster) / 0.86, (topp / 0.8) * (bredd / hojd));
  const hojdCm = (breddCm * hojd) / bredd;
  // Lite mer luft under produkterna än över när de står: skuggan behöver plats.
  const golv = (hojdCm - topp) * (o.skugga === "golv" ? 0.58 : 0.5) + topp;
  const delar = produkter.map((p, i) => ({ mall: p.mall, cm: p.cm, x: r4(0.5 + (mitt[i] - (vanster + hoger) / 2) / breddCm), y: r4((golv - lyft[i] - (o.skugga === "vagg" && form === "rad" ? (topp - p.cm) / 2 : 0)) / hojdCm) }));
  const ordning = delar.map((d, i) => ({ d, i })).sort((p, q) => djup(q.i) - djup(p.i) || p.i - q.i);
  return { ...o, breddCm: Math.round(breddCm * 10) / 10, delar: ordning.map((x) => x.d) };
}
