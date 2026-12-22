import { createHash } from "node:crypto";
import { nwgMiljo } from "@/lib/miljo";
import { lasSessionskaka } from "./token";

/**
 * Sessionskakans namn och nyckel. Egen fil utan databas och Next, så att proxyn kan kontrollera kakans signatur
 * utan att dra in resten av kontona.
 */

export const KAKA = "nw-konto";

/** Nyckeln som signerar kakorna. Utan `KONTO_SECRET` i produktion härleds den ur databasens adress, som inte är publik. */
export function kontoNyckel() {
  if (process.env.KONTO_SECRET) return process.env.KONTO_SECRET;
  if (process.env.NODE_ENV === "production" && process.env.DATABASE_URL) return createHash("sha256").update(`nw-konto:${process.env.DATABASE_URL}`).digest("hex");
  return "nw-konto-utveckling-inte-hemlig";
}

/** Har kakan en giltig signatur och har den inte gått ut? För proxyn, som inte frågar databasen. */
export const giltigKaka = (kaka: string | undefined) => lasSessionskaka(kontoNyckel(), kaka) !== null;

/**
 * Kräver sajten konton? Med `KONTON=pa` gäller bara personliga konton för personalen: det gemensamma lösenordet för
 * Craft slutar gälla. Utan det fungerar båda, så att kontona kan införas utan att någon blir utelåst. I New Waves egen
 * miljö (lib/miljo.ts) krävs alltid konton.
 */
export const kontonKravs = () => process.env.KONTON === "pa" || nwgMiljo();
