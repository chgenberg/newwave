import { AI_LEVERANTOR } from "@/lib/ai/funktioner";
import type { AiRad } from "./rader";

/**
 * Tabellfiler som Excel på svenska läser direkt: semikolon, citattecken där det behövs, och en apostrof före en cell som
 * annars skulle läsas som en formel (en design kan heta "=HYPERLINK(…)").
 */
const FORMEL = /^[=+\-@\t\r]/;

export const cell = (v: unknown): string => {
  const s = v === null || v === undefined ? "" : typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v);
  const t = typeof v === "string" && FORMEL.test(s) ? `'${s}` : s;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export const csvRad = (celler: readonly unknown[]) => `${celler.map(cell).join(";")}\r\n`;
/** Filens början: tecknet som får Excel att läsa å, ä och ö rätt, och rubrikerna. */
export const csvHuvud = (rubriker: readonly string[]) => `\uFEFF${csvRad(rubriker)}`;

const AIKOLUMNER = ["tid_utc", "id", "funktion", "namn", "leverantor", "modell", "utfall", "antal", "vem_id", "vem", "design", "klubb", "produkt", "wordmark", "godkand_av", "godkand_utc", "harledd", "detalj"] as const;
export const aiHuvud = () => csvHuvud(AIKOLUMNER);
export const aiCsvRad = (r: AiRad) => csvRad([r.at, r.id, r.funktion, r.namn, AI_LEVERANTOR, r.modell, r.utfallText, r.antal, r.vemId, r.vem, r.design, r.klubb, r.produkt, r.wordmark, r.godkandAv, r.godkandAt, r.harledd ? "ja" : "nej", Object.keys(r.detalj).length ? r.detalj : ""]);
/** AI-användningen som tabellfil, äldst först. */
export const aiSomCsv = (rader: readonly AiRad[]) => aiHuvud() + [...rader].sort((a, b) => a.at.localeCompare(b.at)).map(aiCsvRad).join("");
