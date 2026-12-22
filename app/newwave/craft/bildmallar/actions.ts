"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { godkann, klubbarMedProdukter, skapaKorning, taBortKorning, taBortMallen } from "@/lib/bildmallar/korning";
import { importeraEgna } from "@/lib/egna/bildmallar";
import { hamtaMall, importeraNwg, isMallTyp, type Mall, type Ratt, sparaMall, sparaRatt, YtorSchema } from "@/lib/bildmallar/mallar";
import { forLitenNarbild, lasVal } from "@/lib/bildmallar/val";
import { feltext } from "@/lib/fel";
import { logga } from "@/lib/handelser/logg";
import { behorig } from "@/lib/konto/atkomst";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { registryClubs } from "@/lib/poc/build";
import { avvisade } from "@/lib/register/profil";

const av = (vem: { userId: string; namn: string }) => ({ id: vem.userId, namn: vem.namn });
const SIDA = "/newwave/craft/bildmallar";

export type Svar = { ok: string } | { fel: string } | null;
const rattUr = (r: Ratt): Ratt => {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  return { fotograf: text(r.fotograf), kalla: text(r.kalla), till: text(r.till) };
};

/** Sparar ytorna, namnet, typen och rätten till fotot. En godkänd mall vars ytor eller typ ändras blir ett utkast igen. */
export async function sparaYtor(id: string, a: { namn: string; typ: string; ytor: unknown; ratt?: Ratt }): Promise<Svar & { status?: Mall["status"] }> {
  const vem = await behorig("design", `${SIDA}/${id}`);
  const ytor = YtorSchema.safeParse(a.ytor);
  if (!ytor.success) return { fel: "En yta saknar hörn eller har fel värden." };
  const nu = await hamtaMall(id, vem.companyId);
  if (!nu) return { fel: "Mallen finns inte." };
  // En mall som redan är en närbild får vara kvar som den är.
  const liten = a.typ === "detalj" && nu.typ !== "detalj" && forLitenNarbild(nu.bredd, nu.hojd);
  if (liten) return { fel: liten };
  // En ändrad giltighetstid eller fotograf rör inte bilden: då behåller mallen sitt godkännande.
  const samma = nu.typ === a.typ && JSON.stringify(ytor.data) === JSON.stringify(YtorSchema.parse(nu.ytor));
  if (a.ratt && JSON.stringify(rattUr(a.ratt)) !== JSON.stringify(rattUr(nu.ratt ?? {}))) {
    try {
      await sparaRatt(id, vem.companyId, rattUr(a.ratt));
    } catch (e) {
      return { fel: feltext(e, "bildmallar/ratt", "Rätten till fotot gick inte att spara.") };
    }
    await logga({ handelse: "bildratt_andrad", vem: av(vem), companyId: vem.companyId, detalj: { mall: id, namn: nu.namn, till: a.ratt.till || null } });
  }
  const m = await sparaMall(id, vem.companyId, samma ? { namn: a.namn } : { namn: a.namn, typ: isMallTyp(a.typ) ? a.typ : undefined, ytor: ytor.data });
  if (!m) return { fel: "Mallen finns inte." };
  revalidatePath(SIDA);
  return { ok: "Sparat.", status: m.status };
}

export async function godkannMall(id: string): Promise<Svar> {
  const vem = await behorig("godkanna", `${SIDA}/${id}`);
  const m = await sparaMall(id, vem.companyId, { status: "godkand" });
  if (!m) return { fel: "Mallen finns inte." };
  await logga({ handelse: "bildmall_godkand", vem: av(vem), companyId: vem.companyId, detalj: { mall: id, namn: m.namn } });
  revalidatePath(SIDA);
  return { ok: "Godkänd." };
}

export async function taBort(id: string): Promise<void> {
  const vem = await behorig("design", `${SIDA}/${id}`);
  await taBortMallen(id, vem.companyId);
  revalidatePath(SIDA);
  redirect(SIDA);
}

/** Mallar ur New Waves egna produktfoton med deras inritade ytor, och ur bolagets egna produkter. */
export async function importera(): Promise<Svar> {
  const vem = await behorig("design", SIDA);
  const egna = await importeraEgna(vem.companyId, vem.userId);
  const nwg = await importeraNwg(vem.companyId, vem.userId);
  const r = { nya: egna.nya + nwg.nya, hoppade: egna.hoppade + nwg.hoppade };
  revalidatePath(SIDA);
  if (!r.nya && !r.hoppade) return { fel: "New Waves sortiment finns inte här." };
  // Ryggarna och sidorna hämtas inte från New Wave: de blir mallar när fotona finns här.
  const saknas = nwg.saknas ? ` ${nwg.saknas} foton finns inte här än.` : "";
  return { ok: `${r.nya ? `${r.nya} nya mallar.` : "Alla foton med en inritad yta är redan mallar."}${saknas}` };
}

/** Startar en körning: mallen med designen för alla eller utvalda klubbar (krav 16.8). */
export async function starta(_prev: Svar, form: FormData): Promise<Svar> {
  const mall = String(form.get("mall") ?? "");
  const vem = await behorig("design", /^bm-[a-f0-9]{12}$/.test(mall) ? `${SIDA}/${mall}` : SIDA);
  const urval = String(form.get("urval") ?? "");
  const valda = urval === "produkter" ? await klubbarMedProdukter(vem.companyId) : urval === "alla" ? (await registryClubs()).map((r) => r[0]) : form.getAll("klubb").map(String);
  // Bara bolagets klubbar, och ingen som avvisats i registret.
  const nej = await avvisade();
  const klubbar = (await tillatnaKlubbar(vem.companyId, valda)).filter((id) => !nej.has(id));
  let id: string;
  try {
    id = await skapaKorning(vem.companyId, mall, lasVal(form.get("wordmark")), klubbar, vem.userId);
  } catch (e) {
    return { fel: feltext(e, "bildmallar/starta", "Körningen gick inte att starta.") };
  }
  await logga({ handelse: "bilder_begarda", vem: av(vem), companyId: vem.companyId, detalj: { mall, korning: id, klubbar: klubbar.length } });
  redirect(`${SIDA}/korning/${id}`);
}

/** Godkänner bilderna: de valda klubbarna, eller alla som är klara utan undantag. */
export async function godkannBilder(runId: string, f: { clubIds?: string[]; alla?: boolean }): Promise<Svar> {
  const vem = await behorig("godkanna", `${SIDA}/korning/${runId}`);
  const n = await godkann(runId, vem.companyId, vem.userId, f);
  if (n) await logga({ handelse: "bilder_godkanda", vem: av(vem), companyId: vem.companyId, detalj: { korning: runId, antal: n } });
  revalidatePath(`${SIDA}/korning/${runId}`);
  return { ok: n === 1 ? "1 bild godkänd." : `${n} bilder godkända.` };
}

/** Tar bort körningen med sina bilder. */
export async function taBortKorningen(runId: string): Promise<void> {
  const vem = await behorig("design", `${SIDA}/korning/${runId}`);
  await taBortKorning(runId, vem.companyId);
  revalidatePath(SIDA);
  redirect(SIDA);
}
