/**
 * Tabellfiler som Excel på svenska läser direkt: semikolon, citattecken där det behövs, och en apostrof före en cell som
 * annars skulle läsas som en formel (en design kan heta "=HYPERLINK(…)").
 */
const FORMEL = /^[=+\-@\t\r]/;

export const cell = (v: unknown): string => {
  const s = v === null || v === undefined ? "" : typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v);
  const t = typeof v === "string" && FORMEL.test(s) ? `'${s}` : s;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export const csvRad = (celler: readonly unknown[]) => `${celler.map(cell).join(";")}\r\n`;
/** Filens början: tecknet som får Excel att läsa å, ä och ö rätt, och rubrikerna. */
export const csvHuvud = (rubriker: readonly string[]) => `\uFEFF${csvRad(rubriker)}`;
