import { AI_LEVERANTOR } from "@/lib/ai/funktioner";
import { historiksida } from "@/lib/historik/api";
import { aiAnvandning } from "@/lib/historik/rader";

/** Bolagets AI-användning, sidindelat, för den med en läsnyckel (docs/historik-api.yaml). */
export const GET = (req: Request) =>
  historiksida(req, aiAnvandning, (r) => ({
    id: r.id,
    tid: r.at,
    funktion: r.funktion,
    namn: r.namn,
    leverantor: AI_LEVERANTOR,
    modell: r.modell,
    utfall: r.utfall,
    antal: r.antal,
    vem: { id: r.vemId, namn: r.vem },
    design: r.design,
    klubb: r.klubb,
    produkt: r.produkt,
    wordmark: r.wordmark,
    godkand: r.godkandAt ? { av: r.godkandAv, tid: r.godkandAt } : null,
    harledd: r.harledd,
    detalj: r.detalj,
  }));
