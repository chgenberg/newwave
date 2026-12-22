import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { readAsset } from "@/lib/newwave/asset";
import { CLUBS_DIR } from "@/lib/newwave/clubRegistry";
import { arEgetMarke } from "@/lib/register/profil";
import type { PocClub } from "./build";

/**
 * Klubbens identitet i materialet: namnet, färgerna och märket (som ett avtryck av filens innehåll). Bilderna ritas
 * om när den ändras, godkännanden slutar gälla (lib/poc/material.ts) och materialet visas som gammalt
 * (lib/poc/gammalt.ts). Avtrycket är av innehållet och inte av filens datum, så att ett nytt registerpaket med samma
 * märken inte ändrar något.
 */
export type Identitet = { namn: string; farger: string[]; marke: string };

const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex").slice(0, 16);
const lasta = new Map<string, { nyckel: string; hash: string }>();

/** Avtrycket av märket som materialet ritas med: samma fil och ordning som bilderna använder. */
export async function markesAvtryck(club: Pick<PocClub, "id" | "logo">): Promise<string> {
  // Ett märke som laddats upp i klubbregistret går före registrets egna, och ändras aldrig på sin adress.
  if (arEgetMarke(club.logo)) return createHash("sha256").update(club.logo).digest("hex").slice(0, 16);
  for (const dir of ["logos-hd", "logos"]) {
    const fil = path.join(CLUBS_DIR, dir, `${club.id}.png`);
    const s = await stat(fil).catch(() => null);
    if (!s) continue;
    const nyckel = `${s.mtimeMs}-${s.size}`;
    const hit = lasta.get(fil);
    if (hit?.nyckel === nyckel) return hit.hash;
    const data = await readFile(fil).catch(() => null);
    if (!data) continue;
    const h = hash(data);
    if (lasta.size > 6000) lasta.clear();
    lasta.set(fil, { nyckel, hash: h });
    return h;
  }
  const egen = club.logo ? await readAsset(club.logo).catch(() => null) : null;
  return egen ? hash(egen) : "";
}

export const identitetAv = async (club: Pick<PocClub, "id" | "name" | "colors" | "logo">): Promise<Identitet> => ({ namn: club.name, farger: [...club.colors], marke: await markesAvtryck(club) });
