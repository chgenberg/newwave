import JSZip from "jszip";
import { flodeslage } from "@/lib/halsduk/lage";
import { textStopp } from "@/lib/halsduk/ord";
import { fileSlug } from "@/lib/newwave/printFiles";
import { personligSpec, produktionsfiler, readSpec } from "@/lib/poc/build";
import { kanPersonifieras, kontrolleraPersonlig, rensaPersonlig } from "@/lib/poc/personlig";
import { listClubProducts } from "@/lib/poc/store";
import type { ClubProduct } from "@/lib/poc/types";
import { personligText, type PersonligtTryck } from "@/lib/namn/regler";
import type { Namnrad } from "@/lib/namn/filer";
import { namnfiler } from "@/lib/namn/filer";
import { type NamnSvar, produkternasNamnval, provaNamn } from "@/lib/namn/val";
import type { B2bOrder } from "./order";

/**
 * Namn och nummer i beställningarna (krav U1 2): lagets lista, en rad per person. Namnen prövas som i klubbens shop
 * innan ordern sparas – före transaktionen, eftersom trycket ritas – och trycket sparas på orderraden som det var då.
 */

export type Ifyllt = { clubProductId: string; namn?: string; nummer?: string; /** Egen text på halsduken i stället: en eller två rader. */ text?: string };
export type Namnprov = Map<string, NamnSvar>;
export const harNamn = (r: { namn?: string; nummer?: string; text?: string }) => Boolean(r.namn?.trim() || r.nummer?.trim() || r.text?.trim());
export const namnnyckel = (r: Ifyllt) => `${r.clubProductId}\n${(r.namn ?? "").trim()}\n${(r.nummer ?? "").trim()}${r.text?.trim() ? `\n${r.text.trim()}` : ""}`;

/** Halsduken med namn eller egen text: samma regler, spärrade ord och stickeriets kontroll som i klubbens shop. */
async function provaHalsduken(p: ClubProduct, r: Ifyllt, companyId: string): Promise<NamnSvar> {
  const personlig = rensaPersonlig(r);
  if ("fel" in personlig) return { ok: false, fel: personlig.fel };
  const sparrad = await textStopp(companyId, [personlig.namn, personlig.nummer, ...(personlig.text?.split("\n") ?? [])]);
  if (sparrad) return { ok: false, fel: sparrad };
  const k = await kontrolleraPersonlig(p, personlig);
  return k.ok ? { ok: true, personlig } : { ok: false, fel: k.fel };
}

/** Prövar varje namn och nummer en gång. Produkter utanför bolaget och klubben får inget svar: sammanställningen nekar dem. */
export async function provaNamnen(companyId: string, clubId: string, rader: Ifyllt[]): Promise<Namnprov> {
  const med = [...new Map(rader.filter(harNamn).map((r) => [namnnyckel(r), r])).entries()];
  const ut: Namnprov = new Map();
  if (!med.length) return ut;
  const produkter = new Map((await listClubProducts({ ids: [...new Set(med.map(([, r]) => r.clubProductId))], bolag: companyId, clubId, status: "publicerad" })).map((p) => [p.id, p]));
  const val = await produkternasNamnval([...produkter.values()]);
  const { halsduk } = await flodeslage(companyId);
  for (const [nyckel, r] of med) {
    const p = produkter.get(r.clubProductId);
    if (!p) continue;
    if (p.kind === "halsduk" && halsduk && kanPersonifieras(p)) {
      ut.set(nyckel, await provaHalsduken(p, r, companyId));
      continue;
    }
    if (p.kind === "halsduk") {
      // Av för bolaget, eller en halsduk vars nivå eller mönster inte har plats för kundens rader.
      ut.set(nyckel, { ok: false, fel: "Halsduken kan inte få namn eller egen text." });
      continue;
    }
    if (r.text?.trim()) {
      ut.set(nyckel, { ok: false, fel: "Egen text finns på halsduken, inte på plagget." });
      continue;
    }
    const v = val.get(p.id) ?? null;
    ut.set(nyckel, (await provaNamn(p, r, companyId, v)) ?? { ok: false, fel: "Skriv ett namn eller ett nummer." });
  }
  return ut;
}

/** Orderns rader med namn, för tryckfilerna och bladet. */
export async function ordernsNamnrader(o: B2bOrder): Promise<Namnrad[]> {
  const med = o.rader.map((r, i) => ({ r, id: String(i) })).filter((x) => x.r.personlig);
  if (!med.length) return [];
  const spec = new Map((await listClubProducts({ ids: [...new Set(med.map((x) => x.r.clubProductId))], bolag: o.companyId })).map((p) => [p.id, p.spec]));
  return med.map(({ r, id }) => ({ id, title: r.title, size: r.size, qty: r.qty, spec: spec.get(r.clubProductId), personlig: r.personlig! }));
}

/** Stickpaketets namn för en rad i ordern (ordningen bland raderna med namn), som tryckfilernas (`namnfil`). */
export const stickpaketet = (i: number, personlig: PersonligtTryck) => `stick-${String(i + 1).padStart(2, "0")}-${fileSlug(personligText(personlig))}.zip`;

/**
 * Orderns underlag för namn, nummer och egna texter som en zip: för plaggen en tryckfil per person och bladet med vem
 * som får vad, och för halsdukarna ett stickpaket per rad (stickfil, korrektur, stickorder och garnlista). Null utan namn.
 */
export async function namnzip(o: B2bOrder): Promise<{ data: Buffer; fel: string[] } | null> {
  const alla = await ordernsNamnrader(o);
  if (!alla.length) return null;
  const halsdukar = alla.flatMap((r, i) => {
    const spec = readSpec(r.spec as Record<string, unknown>);
    return spec?.kind === "halsduk" ? [{ r, i, spec }] : [];
  });
  const rader = alla.filter((r) => !halsdukar.some((h) => h.r === r));
  const { filer, fel } = rader.length ? await namnfiler(rader, `Order ${o.number} · ${o.clubName}`) : { filer: [], fel: [] };
  const zip = new JSZip();
  for (const f of filer) zip.file(f.name, f.data);
  const datum = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date(o.bekraftadAt ?? o.createdAt));
  for (const { r, i, spec } of halsdukar) {
    try {
      const paket = new JSZip();
      for (const f of await produktionsfiler(personligSpec(spec, r.personlig), datum)) paket.file(f.name, f.data);
      zip.file(stickpaketet(i, r.personlig), await paket.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
    } catch (e) {
      fel.push({ rad: r.id, text: `${personligText(r.personlig)}: ${e instanceof Error ? e.message : "okänt fel"}` });
    }
  }
  if (fel.length) zip.file("SAKNAS.txt", ["Filerna kunde inte byggas:", ...fel.map((f) => f.text)].join("\r\n"));
  return { data: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }), fel: fel.map((f) => f.text) };
}

