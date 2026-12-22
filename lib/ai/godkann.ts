import type { ContentDraft } from "@/lib/poc/content";
import { type GodkannFormat, lasAiBildFormat } from "@/lib/poc/materialFormat";
import { godkannAiLogg } from "./logg";

/** En person godkände material som AI gjort: AI-bilden eller de omskrivna texterna får personen och tiden i AI-loggen. */
export async function godkannAiMaterial(draft: Pick<ContentDraft, "id" | "designId" | "clubId" | "ai">, format: readonly GodkannFormat[], vem: { userId: string; namn: string; companyId: string }): Promise<void> {
  const av = { bolag: vem.companyId, vem: { id: vem.userId, namn: vem.namn }, design: draft.designId, klubb: draft.clubId };
  for (const f of format) {
    const bild = lasAiBildFormat(f);
    if (bild) await godkannAiLogg({ ...av, funktioner: ["bilder"], produkt: bild.clubProductId });
    else if (draft.ai && (f === "texter" || f === "nyhetsbrev")) await godkannAiLogg({ ...av, funktioner: ["texter"], ref: draft.id });
  }
}
