import { texter } from "@/lib/sprak";
import type { Sprak } from "@/lib/sprak";
import { saljTexter } from "./texter";
import type { KlubbUnderlag, Miljobild, Underlag, Vara } from "./underlag";
import type { Bildkalla } from "./yta";

/**
 * Innehållet i ett säljblad, en katalog eller en presentation: vilka sidor som finns, i vilken ordning, och vad de säger
 * (krav 8.1 och 14.3). Sidorna föreslås av underlaget (./underlag.ts); det som någon ändrat i dokumentet – ordningen,
 * vilka som är med, rubriker och texter – läggs ovanpå. Hur sidorna ser ut avgörs i ./rita.ts. Rena funktioner.
 */
export const DOKUMENTSLAG = ["blad", "katalog", "presentation"] as const;
export type Dokumentslag = (typeof DOKUMENTSLAG)[number];
export const isDokumentslag = (v: unknown): v is Dokumentslag => DOKUMENTSLAG.includes(v as Dokumentslag);
export const SLAG_NAMN: Record<Dokumentslag, string> = { blad: "Säljblad", katalog: "Katalog", presentation: "Presentation" };

type Bas = {
  /** Samma id varje gång, så att ändringarna hittar sidan också när produkterna ändrats. */
  id: string;
  rubrik: string;
  text: string;
  sprak: Sprak;
  farger: string[];
  marke: Bildkalla | null;
  klubb: string;
  /** Ett förslag är märkt som förslag på varje sida. */
  utkast?: boolean;
};
export type Innehall = Bas &
  (
    | { slag: "omslag"; oga: string; rad: string; bild: Bildkalla | null; bildfyller: boolean; under?: string; alt: string; marken: Bildkalla[]; fler: number }
    | { slag: "innehall"; rader: { mal: string; namn: string; rad: string; farger: string[]; marke: Bildkalla | null }[] }
    | { slag: "klubb"; rad: string; lank: string | null; bild: Bildkalla | null; alt: string }
    | { slag: "ide"; punkter: string[]; bilder: { kalla: Bildkalla; alt: string }[] }
    | { slag: "produkter"; varor: Vara[]; prisnot: string; lank: string | null; punkter: string[]; /** Vem ett förslag kommer från, och när. */ fran?: string }
    | { slag: "produkt"; vara: Vara; prisnot: string }
    | { slag: "bild"; bilder: Miljobild[] }
    | { slag: "detaljer"; varor: Vara[] }
    | { slag: "priser"; varor: Vara[]; prisnot: string }
    | { slag: "bestall"; steg: string[]; lank: string | null; kontakt: { namn: string; epost: string; telefon: string }; villkor: string; skanna: string; shop: string }
  );

/** En sida i dokumentet som den sparas: bara det som skiljer sig från förslaget. */
export type Sidval = { id: string; med?: boolean; rubrik?: string; text?: string };
export const MAX_RUBRIK = 120;
export const MAX_SIDTEXT = 1200;

/** Läser sidorna ur databasen eller ett anrop: okända fält och för långa texter tas bort. */
export function rensaSidval(v: unknown): Sidval[] {
  if (!Array.isArray(v)) return [];
  const sedda = new Set<string>();
  return v.slice(0, 1000).flatMap((r): Sidval[] => {
    const o = (r ?? {}) as Record<string, unknown>;
    if (typeof o.id !== "string" || !/^[a-z0-9:._-]{1,160}$/i.test(o.id) || sedda.has(o.id)) return [];
    sedda.add(o.id);
    return [{ id: o.id, ...(typeof o.med === "boolean" ? { med: o.med } : {}), ...(typeof o.rubrik === "string" ? { rubrik: o.rubrik.trim().slice(0, MAX_RUBRIK) } : {}), ...(typeof o.text === "string" ? { text: o.text.trim().slice(0, MAX_SIDTEXT) } : {}) }];
  });
}

/** Körningarna i bildmallarna vars bilder är med på de sparade sidorna (sidans id: `bild:mall-<körning>`, med klubben före när de är flera). */
export const valdaKorningar = (val: readonly Sidval[]): Set<string> => new Set(val.flatMap((v) => (v.med ? (/(?:^|:)bild:mall-(.+)$/.exec(v.id)?.[1] ?? []) : [])));

/** Så många produkter får en egen sida i en presentation innan resten bara syns i översikten (de går att slå på). */
const EGNA_SIDOR = 8;
const EGNA_SIDOR_FLERA = 2;
/** Så många sidor med bilder är med från början. */
const BILDSIDOR = 3;

export type Uppdrag = { slag: Dokumentslag; titel: string; datum: Date; avsandare: string; /** Meddelandet i ett förslag. */ meddelande?: string; forslag?: boolean };
export type Sidforslag = Innehall & { /** Med från början, utan att någon valt. */ standard: boolean };

const prisnot = (u: Underlag, k: Pick<KlubbUnderlag, "sprak" | "varor">) => (k.varor.some((v) => v.pris) ? (u.prisslag === "butik" ? saljTexter(k.sprak).inkl : saljTexter(k.sprak).exkl) : "");

function bestallSida(u: Underlag, sprak: Sprak, k: KlubbUnderlag | null, bas: Bas): Innehall {
  const t = saljTexter(sprak);
  const b = u.bestallning[sprak];
  const antal = [...new Set((k ? [k] : u.klubbar).flatMap((x) => x.varor.map((v) => v.minst)))].sort((x, y) => x - y);
  const min = antal.length ? (antal.length === 1 ? (antal[0] > 1 ? `${t.minstaAntal}: ${t.st(antal[0])}.` : null) : `${t.minstaAntal}: ${t.st(antal[0])}–${t.st(antal.at(-1)!)}.`) : null;
  const kontakt = Boolean(b.kontakt.namn || b.kontakt.epost || b.kontakt.telefon);
  return { ...bas, slag: "bestall", steg: t.steg({ lank: Boolean(k?.lank), kontakt, min, leverans: b.leverans || undefined }), lank: k?.lank ?? null, kontakt: b.kontakt, villkor: b.villkor, skanna: texter(sprak).skannaKoden, shop: texter(sprak).klubbshoppen };
}

/** Designens namn när någon har gett den ett: ett namn med klockslag eller datum är flödets eget och visas inte för kunden. */
export const designnamnet = (namn: string): string | undefined => (/\d{1,2}[:.]\d{2}\b|\d{4}-\d{2}|^egen design\b/i.test(namn) || !namn.trim() ? undefined : namn);

/** Sidorna som föreslås, i ordning. */
export function sidforslag(u: Underlag, o: Uppdrag): Sidforslag[] {
  const flera = u.klubbar.length > 1;
  const sprak = u.sprak;
  const t = saljTexter(sprak);
  const ut: Sidforslag[] = [];
  const lagg = (s: Innehall, standard = true) => void ut.push({ ...s, standard });
  const [k0] = u.klubbar;
  if (!k0) return [];
  const neutral: Pick<Bas, "farger" | "marke" | "klubb" | "sprak"> = { farger: ["#111111", "#F4F3EF"], marke: null, klubb: "", sprak };
  const gemensam = flera ? neutral : { farger: k0.farger, marke: k0.marke, klubb: k0.namn, sprak, ...(o.forslag ? { utkast: true } : {}) };
  const datum = t.datum(o.datum);
  const presentation = o.slag === "presentation";

  if (presentation || o.slag === "katalog") {
    const passar = k0.bilder.filter((b) => !b.annat);
    const stor = passar.find((b) => b.liggande) ?? passar[0];
    const bild = flera ? null : (stor?.kalla ?? k0.varor[0]?.bild ?? null);
    lagg({
      ...gemensam,
      id: "omslag",
      slag: "omslag",
      oga: o.forslag ? t.forslag : flera ? t.kollektioner : t.kollektion,
      rubrik: o.titel,
      text: "",
      rad: [flera ? t.klubbar(u.klubbar.length) : t.produkter(k0.varor.length), o.avsandare, datum].filter(Boolean).join(" · "),
      bild,
      bildfyller: Boolean(!flera && stor),
      ...(stor?.under ? { under: stor.under } : {}),
      alt: flera ? "" : (stor?.alt || k0.varor[0]?.titel) ?? "",
      marken: flera ? u.klubbar.flatMap((k) => k.marke ?? []).slice(0, 24) : [],
      fler: flera ? Math.max(0, u.klubbar.length - 24) : 0,
    });
    if (flera)
      lagg({ ...neutral, id: "innehall", slag: "innehall", rubrik: t.innehall, text: "", rader: u.klubbar.map((k) => ({ mal: presentation ? `k:${k.id}:klubb` : `k:${k.id}:produkter`, namn: k.namn, rad: saljTexter(k.sprak === sprak ? k.sprak : sprak).produkter(k.varor.length), farger: k.farger, marke: k.marke })) });
  }

  for (const k of u.klubbar) {
    const kt = saljTexter(k.sprak);
    const bas = { farger: k.farger, marke: k.marke, klubb: k.namn, sprak: k.sprak, ...(o.forslag ? { utkast: true } : {}) };
    const id = (s: string) => (flera ? `k:${k.id}:${s}` : s);
    const punkter = k.kollektioner.flatMap((x) => x.argument).slice(0, 6);
    if (!presentation) {
      // Säljbladet och katalogen: klubben med alla uppgifter om varje produkt.
      lagg({ ...bas, id: id("produkter"), slag: "produkter", rubrik: k.namn, text: o.meddelande ?? "", varor: k.varor, prisnot: prisnot(u, k), lank: k.lank, punkter, ...(o.forslag ? { fran: [o.avsandare, datum].filter(Boolean).join(" · ") } : {}) });
      continue;
    }
    if (flera) lagg({ ...bas, id: id("klubb"), slag: "klubb", rubrik: k.namn, text: "", rad: [k.ort, kt.produkter(k.varor.length)].filter(Boolean).join(" · "), lank: k.lank, bild: k.varor[0]?.bild ?? null, alt: k.varor[0]?.titel ?? "" });
    else
      lagg({
        ...bas,
        id: "ide",
        slag: "ide",
        rubrik: o.forslag && o.meddelande ? t.ide : kt.ide,
        text: o.meddelande || kt.ide_text(k.namn, [...new Set(k.kollektioner.flatMap((x) => designnamnet(x.namn) ?? []))].slice(0, 4)),
        punkter,
        bilder: k.varor.slice(0, 2).flatMap((v) => (v.bild ? [{ kalla: v.bild, alt: v.titel }] : [])),
      });
    if (k.varor.length > 1) lagg({ ...bas, id: id("oversikt"), slag: "produkter", rubrik: flera ? k.namn : kt.produkterna, text: "", varor: k.varor, prisnot: prisnot(u, k), lank: flera ? k.lank : null, punkter: [] });
    k.varor.forEach((v, i) => lagg({ ...bas, id: id(`produkt:${v.id}`), slag: "produkt", rubrik: v.titel, text: v.argument.join("\n"), vara: v, prisnot: prisnot(u, k) }, i < (flera ? EGNA_SIDOR_FLERA : EGNA_SIDOR)));
    // En liggande bild fyller sidan; stående AI-bilder visas tre i bredd.
    const liggande = [...k.bilder].sort((a, b) => Number(a.annat ?? false) - Number(b.annat ?? false)).filter((b) => b.liggande);
    liggande.forEach((b, i) => lagg({ ...bas, id: id(`bild:${b.id}`), slag: "bild", rubrik: "", text: "", bilder: [b] }, !b.annat && i < (flera ? 1 : BILDSIDOR)));
    const staende = k.bilder.filter((b) => !b.liggande);
    for (let i = 0; i < staende.length; i += 3) lagg({ ...bas, id: id(`bilder:${i / 3 + 1}`), slag: "bild", rubrik: "", text: "", bilder: staende.slice(i, i + 3) }, i === 0);
    lagg({ ...bas, id: id("detaljer"), slag: "detaljer", rubrik: kt.detaljer, text: "", varor: k.varor }, !flera);
    if (k.varor.some((v) => v.pris)) lagg({ ...bas, id: id("priser"), slag: "priser", rubrik: kt.priser, text: "", varor: k.varor.filter((v) => v.pris), prisnot: prisnot(u, k) }, !flera);
  }
  lagg(bestallSida(u, sprak, flera ? null : k0, { ...gemensam, id: "bestall", rubrik: t.bestall, text: "" }));
  return ut;
}

export type Dokumentsida = Innehall & { med: boolean; /** Det som föreslås, när rubriken eller texten är ändrad. */ forslag: { rubrik: string; text: string } };

/**
 * Sidorna som dokumentet säger: den sparade ordningen, med egna rubriker och texter. Sidor som kommit till sedan det
 * sparades – en ny produkt, en ny bild – läggs efter sidan de föreslås efter, och sidor som inte längre finns faller bort.
 */
export function dokumentsidor(forslag: Sidforslag[], val: Sidval[]): Dokumentsida[] {
  const per = new Map(forslag.map((s) => [s.id, s]));
  const sparad = new Map(val.map((v) => [v.id, v]));
  const ordning = val.filter((v) => per.has(v.id)).map((v) => v.id);
  forslag.forEach((s, i) => {
    if (sparad.has(s.id)) return;
    const fore = forslag.slice(0, i).reverse().find((x) => ordning.includes(x.id));
    ordning.splice(fore ? ordning.indexOf(fore.id) + 1 : 0, 0, s.id);
  });
  return ordning.map((id) => {
    const { standard, ...s } = per.get(id)!;
    const v = sparad.get(id);
    return { ...s, rubrik: v?.rubrik ?? s.rubrik, text: v?.text ?? s.text, med: v?.med ?? standard, forslag: { rubrik: s.rubrik, text: s.text } };
  });
}

/** Namnet på en sida i listan där ordningen ändras. */
export function sidnamn(s: Innehall): string {
  const t = saljTexter("sv");
  const fast: Partial<Record<Innehall["slag"], string>> = { omslag: "Omslag", innehall: t.innehall, ide: t.ide, produkter: "Produkterna", detaljer: "Detaljer", priser: t.priser, bestall: "Beställning", klubb: "Klubben" };
  if (s.slag === "produkt") return s.vara.titel;
  if (s.slag === "bild") return s.bilder[0]?.kalla.k === "ai" ? "AI-bilder" : "Bild ur bildmallen";
  return fast[s.slag] ?? s.rubrik;
}

/** Omslaget, innehållsförteckningen och tabellerna har bara en rubrik. */
export const medText = (s: Innehall) => !["omslag", "innehall", "detaljer", "priser"].includes(s.slag);
