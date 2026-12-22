import "next/dist/server/node-environment";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";

/**
 * Kör något som läser kakorna genom Next (serveråtgärder, och routes som använder `cookies()`), som i ett anrop med de
 * kakorna. Svaret och kakorna som skrevs. Importera ./hjalp före den här filen, och den före sidornas
 * serveråtgärder: Next kräver att miljön finns när de läses in.
 */
export async function iAnrop<T>(kakor: string, gor: () => Promise<T>): Promise<{ svar: T; skrivna: Map<string, string> }> {
  const burk = new Map(kakor.split(";").map((k) => [k.slice(0, k.indexOf("=")).trim(), k.slice(k.indexOf("=") + 1).trim()]));
  const skrivna = new Map<string, string>();
  const jar = {
    get: (namn: string) => (burk.has(namn) ? { name: namn, value: burk.get(namn) } : undefined),
    set: (namn: string, varde: string) => void (burk.set(namn, varde), skrivna.set(namn, varde)),
  };
  const svar = await workAsyncStorage.run({ route: "/prov" } as never, () => workUnitAsyncStorage.run({ type: "request", phase: "action", cookies: jar, userspaceMutableCookies: jar } as never, gor));
  return { svar, skrivna };
}
