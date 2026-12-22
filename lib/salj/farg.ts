/** Klubbens färger i säljmaterialet: scenen (den mörkaste), texten på den och accenten. Ren räkning. */
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
export const ljus = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
export const pa = (hex: string) => (ljus(hex) < 150 ? "#FFFFFF" : "#111111");
/** Det som är mindre viktigt på färgen: samma textfärg, blandad med den. Aldrig genomskinlig, så att en presentation ser likadan ut i alla program. */
export function dovPa(hex: string): string {
  const [t, a] = ljus(hex) < 150 ? [255, 0.76] : [17, 0.7];
  return `#${rgb(hex).map((v) => Math.round(v * (1 - a) + t * a).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** Klubbens starkaste färg att fylla en yta med: den första som varken är nästan vit eller svart, annars den mörkaste. */
export function scenen(farger: string[]): { scen: string; accent: string } {
  const matt = (h: string) => {
    const [r, g, b] = rgb(h);
    return Math.max(r, g, b) - Math.min(r, g, b);
  };
  const giltiga = farger.filter((f) => /^#[0-9A-F]{6}$/i.test(f));
  const scen = giltiga.find((f) => matt(f) > 40 && ljus(f) < 225) ?? [...giltiga].sort((a, b) => ljus(a) - ljus(b)).find((f) => ljus(f) < 175) ?? "#111111";
  const accent = giltiga.find((f) => f !== scen && Math.abs(ljus(f) - ljus(scen)) > 60) ?? pa(scen);
  return { scen, accent };
}
