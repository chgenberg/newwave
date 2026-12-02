/** Summorna per läge, som `stilLage` ger dem (lib/nwg/stil.ts), och vad servern tillåter mot New Wave (NWG_SEND). */
export type NwgSummor = { forberedda: number; kontrollerade: number; nekade: number; uppladdade: number; andrade: number; avstangda: number; anmarkningar: number; fel: number; vantar: number; begarda: number };
export type NwgTillatet = { kontrollerar: boolean; skickar: boolean };

/** Läget hos New Wave som en rad: bara det som inte är noll. */
export function nwgStatus(s: NwgSummor): string {
  const del = (n: number, en: string, flera: string) => (n ? `${n.toLocaleString("sv-SE")} ${n === 1 ? en : flera}` : "");
  return [del(s.kontrollerade, "kontrollerad hos New Wave", "kontrollerade hos New Wave"), del(s.uppladdade, "uppladdad", "uppladdade"), del(s.andrade, "ändrad sedan uppladdningen", "ändrade sedan uppladdningen"), del(s.avstangda, "avstängd", "avstängda"), del(s.nekade, "nekad av New Wave", "nekade av New Wave")].filter(Boolean).join(" · ");
}
