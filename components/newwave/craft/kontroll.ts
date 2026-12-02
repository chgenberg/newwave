import type { ClubCheck, Note } from "@/lib/newwave/wordmark/render";

/**
 * Kontrollen av en design för många klubbar, sammanfattad: hur många som får för liten text, samma text på två rader,
 * saknar märke eller får namnet kortat. Används där designen görs (designstudion), där den sparas och i
 * klubbkollektionens förhandsvisning – samma siffror överallt.
 */
export function summera(checked: ClubCheck[]) {
  const count = (kind: Note["kind"]) => checked.filter((c) => c.notes.some((n) => n.kind === kind)).length;
  return {
    antal: checked.length,
    small: count("small"),
    double: count("double"),
    missing: count("no-logo"),
    shortened: count("shortened"),
    /** Klubbarna med något som behöver ses över, i den ordning de kontrollerades. */
    flagged: checked.filter((c) => c.notes.some((n) => n.level === "varning")),
  };
}

/** Sammanfattningen i ord, det allvarligaste först. Tom när allt ser bra ut. */
export const kontrollDelar = (s: ReturnType<typeof summera>) =>
  [s.small ? `${s.small} får för liten text` : "", s.double ? `${s.double} får samma text på två rader` : "", s.missing ? `${s.missing} saknar märke` : "", s.shortened ? `${s.shortened} namn kortas automatiskt` : ""].filter(Boolean);

/** Det som är värt att se över för en klubb: varningarna först. Svaga färger syns i bilden och räknas inte. */
export const worthSeeing = (notes: Note[]) => notes.filter((n) => n.kind !== "weak-color").sort((a, b) => Number(b.level === "varning") - Number(a.level === "varning"));
