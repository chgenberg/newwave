import JSZip from "jszip";
import { listClubProducts } from "@/lib/poc/store";
import type { Namnrad } from "@/lib/namn/filer";
import { namnfiler } from "@/lib/namn/filer";
import { type NamnSvar, produkternasNamnval, provaNamn } from "@/lib/namn/val";
import type { B2bOrder } from "./order";

/**
 * Namn och nummer i beställningarna (krav U1 2): lagets lista, en rad per person. Namnen prövas som i klubbens shop
 * innan ordern sparas – före transaktionen, eftersom trycket ritas – och trycket sparas på orderraden som det var då.
 */

export type Ifyllt = { clubProductId: string; namn?: string; nummer?: string };
export type Namnprov = Map<string, NamnSvar>;
export const harNamn = (r: { namn?: string; nummer?: string }) => Boolean(r.namn?.trim() || r.nummer?.trim());
export const namnnyckel = (r: Ifyllt) => `${r.clubProductId}\n${(r.namn ?? "").trim()}\n${(r.nummer ?? "").trim()}`;

/** Prövar varje namn och nummer en gång. Produkter utanför bolaget och klubben får inget svar: sammanställningen nekar dem. */
export async function provaNamnen(companyId: string, clubId: string, rader: Ifyllt[]): Promise<Namnprov> {
  const med = [...new Map(rader.filter(harNamn).map((r) => [namnnyckel(r), r])).entries()];
  const ut: Namnprov = new Map();
  if (!med.length) return ut;
  const produkter = new Map((await listClubProducts({ ids: [...new Set(med.map(([, r]) => r.clubProductId))], bolag: companyId, clubId, status: "publicerad" })).map((p) => [p.id, p]));
  const val = await produkternasNamnval([...produkter.values()]);
  for (const [nyckel, r] of med) {
    const p = produkter.get(r.clubProductId);
    if (!p) continue;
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

/** Orderns tryckfiler för namn och nummer som en zip: en PDF per person och bladet med vem som får vad. Null utan namn. */
export async function namnzip(o: B2bOrder): Promise<{ data: Buffer; fel: string[] } | null> {
  const rader = await ordernsNamnrader(o);
  if (!rader.length) return null;
  const { filer, fel } = await namnfiler(rader, `Order ${o.number} · ${o.clubName}`);
  const zip = new JSZip();
  for (const f of filer) zip.file(f.name, f.data);
  if (fel.length) zip.file("SAKNAS.txt", ["Filerna kunde inte byggas:", ...fel.map((f) => f.text)].join("\r\n"));
  return { data: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }), fel: fel.map((f) => f.text) };
}

