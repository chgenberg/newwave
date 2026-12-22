import { lookup } from "node:dns";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { isPrivate } from "@/lib/news";
import { MAX_MARKE } from "./marke";

/**
 * Hämtar ett klubbmärke från adressen som stod i den importerade filen. Görs bara när någon klickar, aldrig av sig
 * självt. Bara öppna webbadresser: namnet slås upp i samma steg som anslutningen görs, så att en adress aldrig kan
 * peka om till det egna nätet.
 */

export class HamtaFel extends Error {}

const MAX_HOPP = 4;
const TID_MS = 15_000;

/** Inre adresser: det egna nätet, delade operatörsnät, och en IPv4-adress skriven som IPv6. */
export function arInre(ip: string): boolean {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4) return arInre(v4);
  if (isIP(ip) === 6) return ip === "::" || /^(ff|::ffff:|64:ff9b:)/i.test(ip) || isPrivate(ip);
  const [a, b] = ip.split(".").map(Number);
  return isPrivate(ip) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19));
}

const sakerUppslag: LookupFunction = (namn, opts, svar) => {
  lookup(namn, { ...opts, all: true }, (fel, adresser) => {
    if (fel) return svar(fel, "", 0);
    const [forsta] = adresser;
    if (!forsta || adresser.some((a) => arInre(a.address))) return svar(new HamtaFel("Adressen går inte att använda."), "", 0);
    if (opts.all) return (svar as unknown as (e: null, a: typeof adresser) => void)(null, adresser);
    svar(null, forsta.address, forsta.family);
  });
};

export const arWebbadress = (v: unknown): v is string => typeof v === "string" && /^https?:\/\/[^\s"<>]{4,500}$/i.test(v);

function adress(raw: string, bas?: URL): URL {
  let url: URL;
  try {
    url = new URL(raw, bas);
  } catch {
    throw new HamtaFel("Det ser inte ut som en adress.");
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || (url.port && !["80", "443"].includes(url.port))) throw new HamtaFel("Adressen går inte att använda.");
  // En ren ip-adress slås aldrig upp, så den kontrolleras här.
  const ip = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(ip) && arInre(ip)) throw new HamtaFel("Adressen går inte att använda.");
  return url;
}

type Svar = { status: number; vidare?: string; typ: string; bytes: Buffer };

function en(url: URL): Promise<Svar> {
  return new Promise((klar, nej) => {
    const req = (url.protocol === "https:" ? https : http)(url, { lookup: sakerUppslag, headers: { Accept: "image/svg+xml,image/png,image/*,application/pdf;q=0.8", "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(TID_MS) }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return klar({ status, vidare: res.headers.location, typ: "", bytes: Buffer.alloc(0) });
      }
      const delar: Buffer[] = [];
      let n = 0;
      res.on("data", (d: Buffer) => {
        n += d.length;
        if (n > MAX_MARKE) return req.destroy(new HamtaFel("Märket är för stort (högst 10 MB)."));
        delar.push(d);
      });
      res.on("end", () => klar({ status, typ: (res.headers["content-type"] ?? "").split(";")[0].trim(), bytes: Buffer.concat(delar) }));
      res.on("error", nej);
    });
    req.on("error", nej);
    req.end();
  });
}

/** Filen på adressen. Kastar `HamtaFel` med en text som går att visa. */
export async function hamtaMarkesfil(start: string): Promise<{ bytes: Buffer; typ: string }> {
  let url = adress(start);
  for (let i = 0; i < MAX_HOPP; i++) {
    let svar: Svar;
    try {
      svar = await en(url);
    } catch (e) {
      throw e instanceof HamtaFel ? e : new HamtaFel("Adressen svarade inte.");
    }
    if (svar.vidare) {
      url = adress(svar.vidare, url);
      continue;
    }
    if (svar.status !== 200) throw new HamtaFel(`Adressen svarade ${svar.status}.`);
    if (/html/.test(svar.typ)) throw new HamtaFel("Adressen går till en sida, inte till en bild.");
    return { bytes: svar.bytes, typ: svar.typ };
  }
  throw new HamtaFel("Adressen skickar vidare för många gånger.");
}
