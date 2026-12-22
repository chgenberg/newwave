import { AI_RISK, aiNamn } from "@/lib/ai/funktioner";
import { KANAL_NAMN } from "@/lib/bolag/publicering";
import { RATT_NAMN, ROLL_NAMN } from "@/lib/konto/roller";
import { nwgData } from "@/lib/nwg/bas";
import { nwgPlagg } from "@/lib/nwg/sortiment";
import type { AiRad, HistorikRad } from "./rader";

/** Händelsens uppgifter i några ord, för sidan Historik: "Designer blev Granskare", "Bildgranskningen". Hela uppgiften finns i revisionsunderlaget och API:et. */
export function detaljText(r: Pick<HistorikRad, "handelse" | "typ" | "galler" | "detalj">): string {
  const d = r.detalj;
  const str = (k: string) => (typeof d[k] === "string" && d[k] ? (d[k] as string) : null);
  const tal = (k: string, en: string, flera: string) => (typeof d[k] === "number" ? `${d[k]} ${d[k] === 1 ? en : flera}` : null);
  const ur = (karta: Record<string, string>, k: string) => (str(k) ? (karta[str(k)!] ?? str(k)) : null);
  const paAv = typeof d.pa === "boolean" ? (d.pa ? "på" : "av") : null;
  const delar =
    r.typ === "konto"
      ? [
          // Målet är personen när det finns ett konto; annars ett id som inte säger något.
          ["roll", "rattighet", "inbjudan", "borttagen", "avstangd", "avstangd_slut", "klubbar", "forsta_admin", "kund-anvandare", "entra", "entra-borttagen"].includes(r.handelse) ? r.galler : null,
          r.handelse === "roll" && str("fran") ? `${ur(ROLL_NAMN, "fran")} blev ${ur(ROLL_NAMN, "till")}` : ur(ROLL_NAMN, "roll"),
          ur(RATT_NAMN, "ratt"),
          str("funktion") ? aiNamn(str("funktion")!) : null,
          str("godkandAv"),
          str("risk") ? `riskklass ${(ur(AI_RISK, "risk") ?? "").toLowerCase()}` : null,
          str("villkor"),
          ur(KANAL_NAMN, "kanal"),
          paAv,
          str("namn"),
          str("kund"),
        ]
      : [str("namn"), str("motivering"), tal("produkter", "produkt", "produkter"), r.handelse === "publicerad" ? tal("klubbar", "klubb", "klubbar") : null, tal("antal", "st", "st"), tal("mottagare", "mottagare", "mottagare")];
  return [...new Set(delar.filter(Boolean))].join(" · ");
}

/** Vad AI användes på: "T-shirt, svart, vänster bröst", "bild i miljö". */
export function aiDetaljText(r: Pick<AiRad, "detalj">): string {
  const d = r.detalj;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const nr = str(d.plagg);
  const plagg = nr ? [nwgPlagg(nr)?.namn ?? nr, nwgPlagg(nr)?.farger.find((f) => f.kod === d.farg)?.namn, nwgData(nr)?.zoner.find((z) => z.id === d.yta)?.yta.toLowerCase()].filter(Boolean).join(", ") : null;
  return [plagg, str(d.slag), str(d.namn), d.gjordOm ? "gjord om" : null, plagg && d.godkand === false ? "stoppad" : null].filter(Boolean).join(" · ");
}
