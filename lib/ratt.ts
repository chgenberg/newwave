/**
 * Rätten att använda en fil (leverantörssvaret 5.4.1 och 5.4.3): den som laddar upp bekräftar den, och servern kräver
 * bekräftelsen innan filen omvandlas, läses av en AI-modell eller sparas. Bekräftelsen är tidpunkten då rutan kryssades i.
 */
export const RATT_SAKNAS = "Bekräfta att ni har rätt att använda designen.";
/** Huvudet som bär bekräftelsen när filen skickas som den är, utan formulär. */
export const RATT_HUVUD = "x-ratt";

/** Bekräftelsens tidpunkt om den är giltig, annars null. En tid mer än ett dygn framåt är ingen bekräftelse. */
export function rattUr(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 30 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && t <= Date.now() + 86_400_000 ? v : null;
}
