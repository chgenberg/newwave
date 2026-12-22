/**
 * Proxyns minne av vad varje konto når (lib/konto/sparr.ts), delat mellan proxyn och sidorna i samma process. Stängs
 * ett konto av glöms alla lägen, så att det gäller direkt och inte när minnet gått ut.
 */
export type KontoLage = { sparr: string[] | null } | null;

const g = globalThis as unknown as { nwKontoMinne?: Map<string, { till: number; lage: KontoLage }> };
export const kontoMinne = (g.nwKontoMinne ??= new Map());
export const glomKontolagen = () => kontoMinne.clear();
