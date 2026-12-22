import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Demoläget på halsduksagentens sida. Flödet är detsamma – samma steg, samma anrop, samma laddningsruta – men servern
 * svarar ur minnet i stället för att fråga modellerna: första gången ett steg körs i demoläget sparas svaret, och
 * nästa gång samma steg begärs för samma klubb och samma halsduk spelas det upp på någon sekund. Fotografierna,
 * filmerna och motiven som svaren pekar på ligger redan sparade (lib/store.ts) och tas aldrig bort.
 *
 * Utan demoläget (sidans knapp "Demo" är av) går allt som vanligt, och inget sparas här.
 */

/** Sidan skickar den här raden med varje anrop när demoläget är på. */
export const DEMO_HEADER = "x-nw-demo";
const DIR = path.join(process.cwd(), ".data", "halsduk", "demominne");
/** Ökas när svarens form ändras, så att gamla sparade svar inte spelas upp i en ny sida. */
const VERSION = 1;

export const iDemolage = (req: Request) => req.headers.get(DEMO_HEADER) === "1";

const fil = (delar: unknown[]) => path.join(DIR, `${createHash("sha256").update(JSON.stringify([VERSION, ...delar])).digest("hex").slice(0, 40)}.json`);

/** Finns steget sparat? För sidan som vill visa vilka klubbar som är förberedda. */
export async function demoFinns(delar: unknown[]): Promise<boolean> {
  return readFile(fil(delar)).then(
    () => true,
    () => false,
  );
}

/** Sparade svar som pekar på filen. Raderas en halsduk som sparats ur demon ligger filen kvar, för demon spelar upp den. */
export async function iDemominnet(namn: string): Promise<boolean> {
  for (const f of await readdir(DIR).catch(() => [])) if (f.endsWith(".json") && (await readFile(path.join(DIR, f), "utf8").catch(() => "")).includes(namn)) return true;
  return false;
}

/**
 * Svaret på ett steg i demoläget: det sparade om det finns – efter en kort paus, så att laddningsrutan hinner visa
 * steget – annars det riktiga, som sparas om det gick bra och `spara` godtar det (ett svar där modellen inte hann
 * svara ska inte bli det som visas varje gång). Utanför demoläget: bara det riktiga svaret.
 */
export async function demoSvar(req: Request, delar: unknown[], pausMs: number, spara: (svar: Record<string, unknown>) => boolean, skapa: () => Promise<Response>): Promise<Response> {
  if (!iDemolage(req)) return skapa();
  const plats = fil(delar);
  const sparat = await readFile(plats, "utf8").then(
    (t) => JSON.parse(t) as unknown,
    () => null,
  );
  if (sparat !== null) {
    await new Promise((r) => setTimeout(r, pausMs));
    return Response.json(sparat, { headers: { "x-nw-demo": "uppspelat" } });
  }
  const res = await skapa();
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return res;
  try {
    const svar = (await res.clone().json()) as Record<string, unknown>;
    if (svar && typeof svar === "object" && spara(svar)) {
      await mkdir(DIR, { recursive: true });
      // Skrivs bredvid och byts in, så att ett halvt skrivet svar aldrig spelas upp.
      const tmp = `${plats}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify(svar));
      await rename(tmp, plats);
    }
  } catch (e) {
    console.error("halsduk/demominne: svaret gick inte att spara –", e instanceof Error ? e.message : e);
  }
  return res;
}
