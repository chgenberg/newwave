/** Summorna per läge, som `stilLage` ger dem (lib/nwg/stil.ts), och vad servern tillåter mot New Wave (NWG_SEND). */
export type NwgSummor = { forberedda: number; kontrollerade: number; nekade: number; uppladdade: number; andrade: number; avstangda: number; ejPaslagna: number; avstangdaAndrade: number; anmarkningar: number; fel: number; vantar: number; begarda: number };
export type NwgTillatet = { kontrollerar: boolean; skickar: boolean };

/** Läget hos New Wave som en rad: bara det som inte är noll. */
export function nwgStatus(s: NwgSummor): string {
  const del = (n: number, en: string, flera: string) => (n ? `${n.toLocaleString("sv-SE")} ${n === 1 ? en : flera}` : "");
  return [del(s.kontrollerade, "kontrollerad hos New Wave", "kontrollerade hos New Wave"), del(s.uppladdade, "påslagen hos New Wave", "påslagna hos New Wave"), del(s.andrade + s.avstangdaAndrade, "ändrad sedan uppladdningen", "ändrade sedan uppladdningen"), del(s.ejPaslagna, "uppladdad, inte påslagen", "uppladdade, inte påslagna"), del(s.avstangda - s.ejPaslagna, "avstängd", "avstängda"), del(s.nekade, "nekad av New Wave", "nekade av New Wave")].filter(Boolean).join(" · ");
}
