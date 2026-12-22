import { z } from "zod";
import { textPaRad } from "@/lib/halsduk/text";

/**
 * Reglerna för namn och nummer på tryckta plagg (New Waves krav U1 2): vad designen kan ha, och hur beställarens namn
 * och nummer rensas och prövas. Ren fil utan databas, som både servern och gränssnittet läser. Servern prövar alltid
 * själv (lib/namn/tryck.ts), också tecknen mot typsnittet och storleken mot plaggets yta.
 */

export const NAMN_MAX_TECKEN = 20;
/** Bokstäverna i ett långt namn krymper tills namnet ryms på bredden, men aldrig under det här. */
export const MINSTA_BOKSTAV_CM = 1;
export const HOJD_CM = { namn: [2, 12], nummer: [4, 30] } as const;
export const STANDARD_HOJD_CM = { namn: 5, nummer: 18 } as const;

/**
 * Storlekarna som ryms på en yta, när tillvalet slås på eller flyttas: standarden, eller mindre på en liten yta. Ligger
 * namnet och numret på samma yta delar de på höjden, med plats för ringen över Å och luften mellan dem. Null när de inte
 * ryms tillsammans ens i minsta storlek.
 */
export function hojderPaYtan(ytaCm: number, vill: { namn?: number; nummer?: number }): { namn?: number; nummer?: number } | null {
  const halv = (v: number) => Math.floor(v * 2 + 1e-6) / 2;
  const inom = (vad: "namn" | "nummer", v: number) => Math.max(HOJD_CM[vad][0], Math.min(HOJD_CM[vad][1], halv(v)));
  if (vill.namn === undefined || vill.nummer === undefined) {
    return { ...(vill.namn !== undefined ? { namn: inom("namn", Math.min(vill.namn, ytaCm * 0.5)) } : {}), ...(vill.nummer !== undefined ? { nummer: inom("nummer", Math.min(vill.nummer, ytaCm * 0.7)) } : {}) };
  }
  const plats = (namn: number) => namn * 1.9;
  const namn = plats(vill.namn) + vill.nummer <= ytaCm ? vill.namn : inom("namn", Math.min(vill.namn, ytaCm * 0.2));
  const nummer = inom("nummer", Math.min(vill.nummer, ytaCm - plats(namn)));
  return plats(namn) + nummer <= ytaCm + 1e-6 ? { namn, nummer } : null;
}

/** Färgen: den som syns bäst på plagget, vitt, svart, eller klubbens första, andra eller tredje färg. */
export const FARGVAL = ["auto", "vit", "svart", "klubb1", "klubb2", "klubb3"] as const;
export type Fargval = (typeof FARGVAL)[number];
export const FARGVAL_NAMN: Record<Fargval, string> = { auto: "Automatiskt", vit: "Vit", svart: "Svart", klubb1: "Klubbens första", klubb2: "Klubbens andra", klubb3: "Klubbens tredje" };

/** Ytorna i motorns namn (lib/nwg/bas.ts `nwgMotorId`), och hela ryggen (lib/namn/tryck.ts `helaRyggen`). */
export const YTOR = ["rygg-hel", "rygg", "brost", "vanster", "vanster-rek", "hoger", "hoger-rek", "arm", "arm-hoger"] as const;
export type Yta = (typeof YTOR)[number];

/** Utan egen plats: överst på ryggen och bröstet, mitt i de små ytorna. */
export const standardY = (yta: string) => (yta.startsWith("rygg") || yta === "brost" ? -1 : 0);

const del = (vad: "namn" | "nummer") =>
  z.object({
    yta: z.enum(YTOR),
    /** Ett av våra typsnitt, eller `fil:<fingeravtryck>` för ett uppladdat. Servern prövar att det finns. */
    typsnitt: z.string().max(60),
    /** Klubbens eget typsnitt i stället, för klubbarna som har ett. */
    klubbens: z.boolean().optional(),
    farg: z.enum(FARGVAL),
    hojdCm: z.number().min(HOJD_CM[vad][0]).max(HOJD_CM[vad][1]).multipleOf(0.5),
    /** Platsen i ytans fria utrymme: −1 överst eller vänster, 1 nederst eller höger. */
    y: z.number().min(-1).max(1).optional(),
    x: z.number().min(-1).max(1).optional(),
  });
export const NamnNummerSchema = z
  .object({
    namn: del("namn").optional(),
    nummer: del("nummer").optional(),
    /** Namnet i versaler (standard), eller som det skrivs. */
    somSkrivet: z.boolean().optional(),
  })
  .refine((v) => v.namn || v.nummer, "Välj namn, nummer eller båda.");
export type NamnNummer = z.infer<typeof NamnNummerSchema>;
export type NamnDel = NonNullable<NamnNummer["namn"]>;

/** Det beställaren skriver. Bara ett nummer ger ett tomt namn. */
/** `text`: kundens egen text på en halsduk (lib/halsduk/text.ts), i stället för namnet och numret. */
export type Personlig = { namn: string; nummer?: string; text?: string };
/** Trycket som det var när ordern lades: ändras tillvalet senare trycks ordern ändå som den beställdes. */
export type Trycktext = { yta: string; x: number; y: number; delar: { vad: "namn" | "nummer"; typsnitt: string; farg: string; hojdCm: number }[]; somSkrivet?: boolean };
export type PersonligtTryck = Personlig & { tryck?: Trycktext[] };

/** Namnet och numret, eller kundens egen text på en halsduk (lib/halsduk/text.ts), på en rad. */
export const personligText = (p: { namn?: string; nummer?: string; text?: string } | null | undefined) => (p?.text ? textPaRad(p.text) : [p?.namn, p?.nummer].filter(Boolean).join(" "));

const NAMN = /^[\p{L}][\p{L}\p{M} .'’-]*$/u;

/**
 * Namnet och numret som de trycks, eller felet att visa. `null` när inget är ifyllt: tillvalet är frivilligt. `val` är
 * produktens tillval; det som inte finns i det nekas i stället för att tappas bort.
 */
export function rensaNamnNummer(p: { namn?: unknown; nummer?: unknown } | null | undefined, val: Pick<NamnNummer, "namn" | "nummer" | "somSkrivet">): Personlig | { fel: string } | null {
  let namn = String(p?.namn ?? "")
    .normalize("NFC")
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!val.somSkrivet) namn = namn.toLocaleUpperCase("sv-SE");
  const nummer = String(p?.nummer ?? "").trim();
  if (!namn && !nummer) return null;
  if (namn && !val.namn) return { fel: "Produkten har inget namn, bara nummer." };
  if (nummer && !val.nummer) return { fel: "Produkten har inget nummer, bara namn." };
  if (namn) {
    if ([...namn].length > NAMN_MAX_TECKEN) return { fel: `Högst ${NAMN_MAX_TECKEN} tecken i namnet.` };
    if (!NAMN.test(namn)) return { fel: "Namnet får bara ha bokstäver, mellanslag, punkt, bindestreck och apostrof." };
  }
  if (nummer && !/^\d{1,2}$/.test(nummer)) return { fel: "Numret är en eller två siffror." };
  return { namn, ...(nummer ? { nummer } : {}) };
}

// ── Lagets lista ────────────────────────────────────────────────────────────

export type ListRad = { rad: number; size: string; namn: string; nummer: string; qty: number; fel?: string };

const RUBRIK = { size: /^(storlek|size|stl|str|gr(ö|oe)(ß|ss)e)$/i, namn: /^(namn|name|spelare|efternamn|player)$/i, nummer: /^(nr|nummer|number|no|tröjnummer|#)\.?$/i, qty: /^(antal|qty|st|menge|anzahl)$/i };

/** Cellerna på en rad med skiljetecken. Ett fält inom citattecken får ha skiljetecknet i sig, som i filer från Excel. */
function delaRad(r: string, delare: string): string[] {
  const ut: string[] = [];
  let [cell, citat] = ["", false];
  for (let i = 0; i < r.length; i++) {
    const t = r[i];
    if (citat) {
      if (t === '"' && r[i + 1] === '"') [cell, i] = [cell + '"', i + 1];
      else if (t === '"') citat = false;
      else cell += t;
    } else if (t === '"' && !cell.trim()) [cell, citat] = ["", true];
    else if (t === delare) {
      ut.push(cell.trim());
      cell = "";
    } else cell += t;
  }
  return [...ut, cell.trim()];
}

/**
 * Egna texter till halsdukar, inklistrade eller ur en fil: en halsduk per rad med första och andra raden i var sin
 * kolumn. Antalet läses ur en rubricerad kolumn (Antal), eftersom en ensam siffra också kan vara text.
 */
export function lasTexter(text: string): { text: string; qty: number }[] {
  const rader = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((r) => r.trim());
  const delare = ["\t", ";"].find((d) => rader.some((r) => r.includes(d)));
  const celler = rader.map((r) => (delare ? delaRad(r, delare) : [r.trim()]));
  const kol = { ett: celler[0]?.findIndex((c) => /^(text|rad 1|egen text)$/i.test(c)) ?? -1, tva: celler[0]?.findIndex((c) => /^rad 2$/i.test(c)) ?? -1, qty: celler[0]?.findIndex((c) => RUBRIK.qty.test(c)) ?? -1 };
  const medRubrik = kol.ett >= 0;
  return (medRubrik ? celler.slice(1) : celler).flatMap((c) => {
    const text = (medRubrik ? [c[kol.ett], c[kol.tva]] : c.slice(0, 2)).filter(Boolean).join("\n");
    const qty = medRubrik && kol.qty >= 0 ? Math.floor(Number(c[kol.qty])) : 1;
    return text ? [{ text, qty: qty >= 1 && qty <= 100 ? qty : 1 }] : [];
  });
}

/**
 * Lagets lista, inklistrad från ett kalkylark eller en CSV-fil: storlek, namn och nummer per rad, i vilken ordning
 * kolumnerna än står. Med en rubrikrad läses kolumnerna efter rubrikerna; annars är kolumnen med en av produktens
 * storlekar storleken, den med siffror numret och resten namnet. En rad som inte går att läsa får `fel`.
 */
export function lasLista(text: string, storlekar: readonly string[]): ListRad[] {
  const rader = text.replace(/^﻿/, "").split(/\r?\n/).map((r, i) => ({ r, rad: i + 1 })).filter((x) => x.r.trim());
  if (!rader.length) return [];
  const delare = ["\t", ";", ","].find((d) => rader.some((x) => x.r.includes(d))) ?? null;
  const celler = (r: string) => (delare ? delaRad(r, delare) : r.trim().split(/\s{2,}|\s*\|\s*/).map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim()));
  const storlek = (c: string) => storlekar.find((s) => s.toLowerCase() === c.toLowerCase());
  const huvud = celler(rader[0].r);
  const kol = { size: -1, namn: -1, nummer: -1, qty: -1 };
  for (const k of Object.keys(RUBRIK) as (keyof typeof RUBRIK)[]) kol[k] = huvud.findIndex((c) => RUBRIK[k].test(c));
  const medRubrik = Object.values(kol).filter((i) => i >= 0).length >= 2 || (huvud.length === 1 && kol.namn === 0);
  return (medRubrik ? rader.slice(1) : rader).map(({ r, rad }) => {
    const c = celler(r);
    let [size, namn, nummer, qty] = ["", "", "", ""];
    if (medRubrik) [size, namn, nummer, qty] = [kol.size, kol.namn, kol.nummer, kol.qty].map((i) => (i >= 0 ? (c[i] ?? "") : ""));
    else {
      // Utan rubriker: "10 Andersson M" på en rad utan delare läses ord för ord.
      const ord = c.length === 1 ? r.trim().split(/\s+/) : c.filter(Boolean);
      const iStorlek = [ord.length - 1, 0, ...ord.keys()].find((i) => storlek(ord[i] ?? "") !== undefined) ?? -1;
      const rest = ord.filter((_, i) => i !== iStorlek);
      const iNummer = rest.findIndex((x) => /^#?\d{1,2}$/.test(x));
      size = iStorlek >= 0 ? ord[iStorlek] : "";
      nummer = iNummer >= 0 ? rest[iNummer] : "";
      namn = rest.filter((_, i) => i !== iNummer).join(" ");
    }
    const antal = qty ? Number(qty.replace(/\s/g, "")) : 1;
    const hittad = storlek(size) ?? (storlekar.length === 1 && !size ? storlekar[0] : undefined);
    const fel = !hittad ? (size ? `Storleken ${size} finns inte` : "Storlek saknas") : !Number.isInteger(antal) || antal < 1 || antal > 100 ? "Antalet är fel" : undefined;
    return { rad, size: hittad ?? size, namn: namn.replace(/\s+/g, " ").trim(), nummer: nummer.replace(/^#/, "").trim(), qty: fel === "Antalet är fel" ? 1 : antal || 1, ...(fel ? { fel } : {}) };
  });
}
