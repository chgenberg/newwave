/** Sökningen och grupperingen i långa produktlistor (beställningen, förslaget, shoppen). Ren kod, samma på alla tre. */

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/** Raderna där alla sökorden finns i någon av texterna, oavsett versaler, prickar och ordning. */
export function sok<T>(rader: T[], q: string, texter: (r: T) => (string | undefined | null)[]): T[] {
  const ord = fold(q).split(/\s+/).filter(Boolean);
  if (!ord.length) return rader;
  return rader.filter((r) => {
    const text = fold(texter(r).filter(Boolean).join(" "));
    return ord.every((o) => text.includes(o));
  });
}

export type Grupp<T> = { id: string; namn: string; rader: T[] };

/** Raderna per kollektion (designen), i den ordning kollektionerna först förekommer. */
export function perKollektion<T extends { designId: string; designName: string }>(rader: T[]): Grupp<T>[] {
  const ut = new Map<string, Grupp<T>>();
  for (const r of rader) {
    const g = ut.get(r.designId) ?? { id: r.designId, namn: r.designName, rader: [] };
    g.rader.push(r);
    ut.set(r.designId, g);
  }
  return [...ut.values()];
}
