import type { Design } from "./mallar";
import type { Yta } from "./motor";

/**
 * Valet av vad som läggs på ytorna, som ett värde i en lista: ett wordmark (`kapsel`) eller en sparad design
 * (`ds-…`, med designens egna ändringar av tryckets delar). Ren fil: sidorna, verktyget och servern delar den.
 */
export type Bildval = { id: string; namn: string; stil: string };

const DESIGN = /^ds-[a-z0-9]{1,30}$/;
const WORDMARK = /^[a-z0-9-]{1,60}$/;

export const lasVal = (v: unknown): Design => (typeof v !== "string" ? {} : DESIGN.test(v) ? { design: v } : WORDMARK.test(v) ? { wordmark: v } : {});
export const valetsId = (d: Design) => d.design ?? d.wordmark ?? "";

type Motivyta = Pick<Yta, "motiv" | "metod" | "delar">;
/** Om mallen lägger körningens wordmark på någon yta. Ett eget motiv kan ha sitt fasta wordmark, eller inget alls. */
export const tarKorningensVal = (ytor: readonly Motivyta[]) => ytor.some((y) => (y.delar ? y.delar.some((d) => d.slag === "wordmark" && !d.mall) : y.motiv === "wordmark" && y.metod !== "stick"));
/** Vad en mall utan körningens wordmark lägger på ytorna, i ord. */
export const mallensMotiv = (ytor: readonly Motivyta[]) => (ytor.some((y) => y.delar) ? "Eget motiv" : ytor.some((y) => y.metod === "stick") ? "Halsduken" : "Märket");

/** En mall att välja, med namnet som den söks på. */
export type Mallval = { id: string; namn: string };
const enkel = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
/** Träffar på alla orden i sökningen, i valfri ordning. */
export const mallTraffar = <T extends Mallval>(mallar: readonly T[], q: string): T[] => {
  const ord = enkel(q).split(/\s+/).filter(Boolean);
  return ord.length ? mallar.filter((m) => ord.every((o) => enkel(m.namn).includes(o))) : [...mallar];
};
