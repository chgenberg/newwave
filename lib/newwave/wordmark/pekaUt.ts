import type { FontRole } from "./fonts";
import { type Candidate, defaultStyle, type Reading, type ReadRole, type TextRole, type TextStyle } from "./importSvg";

/**
 * Tolkningen av en design gjord för hand, utan AI: allt är dekor tills någon pekat ut var klubbnamnet eller märket
 * står, och texten skrivs av den som läser bilden. Resultatet är samma `Reading` som läsagenten ger, så resten av
 * importen – mallen, typsnitten, färgerna – är densamma.
 */

/** Det som går att peka ut, i den ordning det brukar behövas. Det som inte pekats ut är dekor. */
export const PEKA_ROLLER = ["name", "name1", "name2", "icon", "tagline", "sport", "year", "monogram", "ignore"] as const satisfies readonly ReadRole[];
export type PekaRoll = (typeof PEKA_ROLLER)[number];

/** Utgångsläget. Ord som filen själv anger (texten i en PDF) följer med, så att de inte behöver skrivas av. */
export const tomTolkning = (candidates: Candidate[]): Reading => ({
  roles: Object.fromEntries(candidates.map((c) => [c.i, "ornament" as const])),
  colors: {},
  texts: Object.fromEntries(candidates.flatMap((c) => (c.text ? [[c.i, c.text]] : []))),
  skrivna: true,
});

const delarMed = (candidates: Candidate[], reading: Reading, roll: ReadRole) => candidates.filter((c) => reading.roles[c.i] === roll).sort((a, b) => a.box[0] - b.box[0]);

/** Delarna `val` får rollen. Har alla den redan blir de dekor igen – ett andra klick ångrar. */
export function peka(reading: Reading, val: number[], roll: ReadRole): Reading {
  if (!val.length) return reading;
  const angra = val.every((i) => reading.roles[i] === roll);
  return { ...reading, roles: { ...reading.roles, ...Object.fromEntries(val.map((i) => [i, angra ? ("ornament" as const) : roll])) } };
}

/** Texten för en roll: delarnas ord från vänster till höger. */
export const textFor = (candidates: Candidate[], reading: Reading, roll: ReadRole) =>
  delarMed(candidates, reading, roll)
    .map((c) => reading.texts?.[c.i]?.trim())
    .filter(Boolean)
    .join(" ");

/** Läses texten ur filen (levande text) behöver den inte skrivas, och går inte att ändra här. */
export const levandeText = (candidates: Candidate[], reading: Reading, roll: ReadRole) => delarMed(candidates, reading, roll).some((c) => c.kind === "text");

/** Texten skrivs för hela rollen: den står på delen längst till vänster, så att den läses en gång. Versalerna följer det skrivna. */
export function skriv(candidates: Candidate[], reading: Reading, roll: TextRole, text: string): Reading {
  const delar = delarMed(candidates, reading, roll);
  if (!delar.length) return reading;
  const ren = text.replace(/\s+/g, " ").trim().slice(0, 60);
  const upper = /\p{L}/u.test(ren) && ren === ren.toLocaleUpperCase("sv-SE");
  const stil = reading.styles?.[delar[0].i] ?? defaultStyle(roll);
  return {
    ...reading,
    texts: { ...reading.texts, ...Object.fromEntries(delar.map((c, n) => [c.i, n ? "" : ren])) },
    ...(ren ? { styles: { ...reading.styles, ...Object.fromEntries(delar.map((c) => [c.i, { ...stil, upper }])) } } : {}),
  };
}

/** Först när namnet eller märket är utpekat finns det något att göra en mall av. */
export const arUtpekad = (reading: Reading) => Object.values(reading.roles).some((r) => r !== "ornament" && r !== "ignore");

/** Typsnittets stil för en roll: vald av den som pekar ut, eller den som mäts fram som närmast lika ("auto"). */
export function valjStil(candidates: Candidate[], reading: Reading, roll: TextRole, font: FontRole | "auto"): Reading {
  const delar = delarMed(candidates, reading, roll);
  if (!delar.length) return reading;
  const nu = reading.styles?.[delar[0].i] ?? defaultStyle(roll);
  const stil: TextStyle = font === "auto" ? { font: defaultStyle(roll).font, upper: nu.upper } : { font, upper: nu.upper, picked: true };
  return { ...reading, styles: { ...reading.styles, ...Object.fromEntries(delar.map((c) => [c.i, stil])) } };
}
/** Stilen någon valt för rollen, annars "auto". */
export const stilFor = (candidates: Candidate[], reading: Reading, roll: ReadRole): FontRole | "auto" => {
  const stil = reading.styles?.[delarMed(candidates, reading, roll)[0]?.i];
  return stil?.picked ? stil.font : "auto";
};
