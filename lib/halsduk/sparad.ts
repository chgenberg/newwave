import { deflateRawSync, inflateRawSync } from "node:zlib";
import { z } from "zod";
import { CELLS, SCARF } from "@/lib/scarf";
import { scarfClub } from "@/lib/scarfClub";
import { FilesShape, IdeaSchema, knitIdea } from "@/lib/scarfFlow";
import { facesFromDrawn, knittedFromFaces } from "@/lib/scarfPackage";
import { inspect } from "@/lib/scarfProduction";
import type { ScarfIdea } from "@/lib/scarfRecipes";

/**
 * En halsduk som gjorts i halsduksagenten eller halsduksgeneratorn, i den form som de själva lämnar den till sina
 * stickfiler: agentens idé med sina filer, eller generatorns färdiga maskor. Den stickas med samma anrop som deras egna
 * paket (app/api/v1/scarf/agent/package och app/api/v1/scarf/export), så stickfilen blir densamma, maska för maska.
 */

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
/** Klubben som i agenten: ett id ur klubbprofilerna, "reg:<id>" ur registret eller "own:<id>" för en egen logga. */
export const KLUBBREF = z.string().regex(/^[A-Za-z0-9:_-]{1,120}$/);

export const AgentSchema = z.object({ sort: z.literal("agent"), klubb: KLUBBREF, idea: IdeaSchema, ...FilesShape });
/** `utkast`: generatorns egna val (texter, färger, mall), så att den går att öppna igen. Påverkar inte stickningen. */
export const StudioSchema = z.object({
  sort: z.literal("studio"),
  klubb: KLUBBREF,
  palette: z.array(hex).min(2).max(SCARF.maxColors),
  /** Maskorna packade (deflate, base64). */
  rutor: z.string().max(400_000),
  framsida: z.string().trim().max(160),
  baksida: z.string().trim().max(160),
  utkast: z.record(z.string().max(40), z.unknown()).optional(),
});
export type AgentHalsduk = Omit<z.infer<typeof AgentSchema>, "idea"> & { idea: ScarfIdea };
export type StudioHalsduk = z.infer<typeof StudioSchema>;
export type SparadHalsduk = AgentHalsduk | StudioHalsduk;

/** Det som följer med i produktens specifikation: idén ligger i specifikationen själv, och generatorns egna val behövs inte. */
export type StickasSom = Omit<AgentHalsduk, "idea"> | Omit<StudioHalsduk, "utkast">;

export const packa = (maskor: Uint8Array) => deflateRawSync(Buffer.from(maskor), { level: 9 }).toString("base64");

export function packaUpp(rutor: string, garner: number): Uint8Array | null {
  try {
    const ut = inflateRawSync(Buffer.from(rutor, "base64"), { maxOutputLength: CELLS + 1 });
    return ut.length === CELLS && ut.every((v) => v < garner) ? new Uint8Array(ut) : null;
  } catch {
    return null;
  }
}

/** Recepten utan egna rader på baksidan (tvärränderna har ett årtal, uppläggen samma rad på båda sidor): där får kundens namn och text inte plats. */
const UTAN_BAKSIDA = new Set<ScarfIdea["recipe"]>(["bar", "panel", "skiss"]);
export const harBaksidesrader = (s: StickasSom, idea: ScarfIdea) => s.sort === "agent" && !UTAN_BAKSIDA.has(idea.recipe);

/** Halsduken stickad, med kontrollen. */
export async function stickaSparad(s: StickasSom, idea: ScarfIdea) {
  if (s.sort === "agent") {
    const funnen = await scarfClub(s.klubb);
    if (!funnen) throw new Error("Halsdukens klubb finns inte längre");
    return knitIdea(funnen.club, idea, { artFile: s.artFile, photoFile: s.photoFile, signFile: s.signFile, art: null, crest: funnen.crest });
  }
  const maskor = packaUpp(s.rutor, s.palette.length);
  if (!maskor) throw new Error("Halsdukens maskor går inte att läsa");
  const knit = knittedFromFaces(facesFromDrawn(maskor), s.palette);
  return { built: { consent: null }, knit, report: inspect(knit), front: s.framsida || "framsidan som den ritades", back: s.baksida || "baksidan som den ritades" };
}

/** Klubbens namn och loggans adress för en klubb i agenten. */
export async function klubbensNamn(ref: string): Promise<string | null> {
  const k = await scarfClub(ref).catch(() => null);
  return k?.club.name ?? null;
}
