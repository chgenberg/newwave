import { historiksida } from "@/lib/historik/api";
import { historik } from "@/lib/historik/rader";

/** Bolagets händelser, sidindelat, för den med en läsnyckel (docs/historik-api.yaml). */
export const GET = (req: Request) =>
  historiksida(req, historik, (r) => ({ id: r.id, tid: r.at, slag: r.typ, handelse: r.handelse, text: r.text, vem: { id: r.vemId, namn: r.vem }, design: r.design, klubb: r.klubb, produkt: r.produkt, galler: r.galler, ai: r.ai, detalj: r.detalj }));
