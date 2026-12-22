"use server";

import { revalidatePath } from "next/cache";
import { feltext } from "@/lib/fel";
import { andraForslag, aterkallaForslag, type Forslag, farForslag, forslagslank, hamtaForslag, skapaForslag, taBortForslag } from "@/lib/forslag/forslag";
import { sokMottagare, type Mottagare } from "@/lib/forslag/mottagare";
import { farNyKund, hamtaNyKund, klubbTillKollektion, markeraKollektion, nastaSteg, skapaMockupforslag, taBortNyKund } from "@/lib/forslag/nykund";
import { markeraSedda } from "@/lib/forslag/svar";
import { logga } from "@/lib/handelser/logg";
import { behorigPersonal, far } from "@/lib/konto/atkomst";
import { glomFiler } from "@/lib/salj/fil";
import { minaKlubbar, type Saljare, saljare } from "@/lib/salj/atkomst";
import { saljtitel } from "@/lib/salj/underlag";

/**
 * Förslagens knappar (krav 14.3), för portalen och dashboarden. Varje åtgärd prövar personens egen rätt: förslaget eller
 * kunden ska vara ens eget, företagets eller, för personalen, bolagets.
 */
export type Svar<T = object> = ({ ok: true } & T) | { fel: string };
const TILL = "/portal/forslag";
const SAKNAS = { fel: "Förslaget finns inte, eller hör inte till dina kunder." };
const fel = (e: unknown) => ({ fel: feltext(e, "forslag/atgard") });
const rita = () => {
  revalidatePath("/portal", "layout");
  revalidatePath("/newwave/craft", "layout");
};
const vem = (s: Saljare) => ({ id: s.v.userId, namn: s.v.namn });

async function mitt(id: unknown): Promise<{ s: Saljare; f: Forslag | null }> {
  const s = await saljare(TILL);
  const f = typeof id === "string" ? await hamtaForslag(id) : null;
  return { s, f: f && f.companyId === s.v.companyId && farForslag(f, s.insyn) ? f : null };
}
const handelse = (s: Saljare, f: Forslag, h: Parameters<typeof logga>[0]["handelse"], detalj: Record<string, unknown> = {}) =>
  logga({ handelse: h, vem: vem(s), companyId: s.v.companyId, clubId: f.nyKund ? null : f.clubId, detalj: { id: f.id, rubrik: f.rubrik, ...detalj } });

/** Ett nytt förslag: bara för klubbar man når, och bara klubbens godkända sortiment. */
export async function nyttForslag(p: { clubId: string; rubrik: string; meddelande: string; produkter: string[]; visaPriser?: boolean }): Promise<{ url: string; id: string } | { fel: string }> {
  const s = await saljare(TILL);
  if (!(await minaKlubbar(s, [p.clubId])).length) return { fel: "Klubben hör inte till dina klubbar." };
  // Den som inte får se priser kan inte heller visa dem för någon annan.
  const visaPriser = far(s.v, "priser") && p.visaPriser !== false;
  try {
    const f = await skapaForslag({ companyId: s.v.companyId, clubId: p.clubId, skapadAv: s.v.userId, saljare: s.v.namn, epost: s.av.epost, rubrik: p.rubrik, meddelande: p.meddelande, produkter: p.produkter, visaPriser, kundId: s.av.kundId });
    await handelse(s, f, "forslag_skapat", { produkter: f.produkter.length });
    rita();
    return { url: forslagslank(f.id).url, id: f.id };
  } catch (e) {
    return fel(e);
  }
}

export async function sokKlubb(q: string): Promise<Mottagare[]> {
  const s = await saljare(TILL);
  return sokMottagare(s, typeof q === "string" ? q : "");
}

/** Mockuperna för en klubb utan produkter eller en ny kund: ett utkast som inte är delat med någon. */
export async function skapaMockuper(p: { klubb?: string; kund?: string; mallar: string[]; designer: string[]; skus: string[]; farger: Record<string, string>; visaPriser: boolean }): Promise<Svar<{ id: string; stoppade: { titel: string; skal: string }[] }>> {
  const s = await saljare(TILL);
  const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 60) : []);
  try {
    const kund = p.kund ? await hamtaNyKund(p.kund, s.v.companyId) : null;
    if (p.kund ? !kund || !farNyKund(kund, s.insyn) : !(await minaKlubbar(s, [p.klubb ?? ""])).length) return { fel: "Kunden hör inte till dina kunder." };
    const farger = Object.fromEntries(Object.entries(p.farger ?? {}).filter(([, h]) => /^#[0-9a-f]{6}$/i.test(String(h))));
    const r = await skapaMockupforslag(s.v.companyId, kund ? { kund } : { klubb: p.klubb! }, { mallar: lista(p.mallar), designer: lista(p.designer), skus: lista(p.skus), farger }, s.av, far(s.v, "priser") && p.visaPriser === true);
    if ("fel" in r) return { fel: r.fel };
    await handelse(s, r.forslag, "forslag_skapat", { mockuper: r.forslag.varor?.length ?? 0 });
    rita();
    return { ok: true, id: r.forslag.id, stoppade: r.stoppade.map((x) => ({ titel: saljtitel(x.title, r.forslag.clubName), skal: x.skal ?? "" })) };
  } catch (e) {
    return fel(e);
  }
}

/** Sparar texterna, priserna och, i ett utkast, vilka mockuper som är med. Med `skicka` går länken att öppna. */
export async function sparaForslag(id: string, a: { rubrik: string; meddelande: string; visaPriser: boolean; varor?: string[]; skicka?: boolean }): Promise<Svar<{ url: string }>> {
  const { s, f } = await mitt(id);
  if (!f) return SAKNAS;
  try {
    // Den som inte får se priser ändrar inte om de visas.
    const ny = await andraForslag(f, { rubrik: String(a.rubrik ?? ""), meddelande: String(a.meddelande ?? ""), ...(far(s.v, "priser") ? { visaPriser: a.visaPriser === true } : {}), ...(Array.isArray(a.varor) ? { varor: a.varor.map(String) } : {}), skicka: a.skicka === true });
    if (a.skicka && f.lage === "utkast") await handelse(s, ny, "forslag_skickat");
    rita();
    // Länken visar förslagets priser: den som inte får se dem får den inte heller här.
    return { ok: true, url: ny.visaPriser && !far(s.v, "priser") ? "" : forslagslank(f.id).url };
  } catch (e) {
    return fel(e);
  }
}

/** Stänger av kundens länk, eller öppnar den igen. */
export async function stangAv(id: string, av: boolean): Promise<Svar> {
  const { s, f } = await mitt(id);
  if (!f) return SAKNAS;
  await aterkallaForslag(f.id, av === true);
  await handelse(s, f, av ? "forslag_aterkallat" : "forslag_skickat");
  rita();
  return { ok: true };
}

export async function taBort(id: string): Promise<Svar> {
  const { s, f } = await mitt(id);
  if (!f) return SAKNAS;
  await taBortForslag(f.id);
  await glomFiler().catch(() => undefined);
  await handelse(s, f, "forslag_borttaget");
  rita();
  return { ok: true };
}

/** Tar bort en ny kund som inget förslag gäller. */
export async function taBortKunden(id: string): Promise<Svar> {
  const s = await saljare(TILL);
  const k = typeof id === "string" ? await hamtaNyKund(id, s.v.companyId) : null;
  if (!k || !farNyKund(k, s.insyn)) return { fel: "Kunden finns inte, eller hör inte till dina kunder." };
  if (!(await taBortNyKund(k.id, s.v.companyId))) return { fel: "Ett förslag gäller kunden. Ta bort det först." };
  await logga({ handelse: "forslag_kund_borttagen", vem: vem(s), companyId: s.v.companyId, detalj: { id: k.id } });
  rita();
  return { ok: true };
}

/** Kundens svar är lästa. */
export async function last(id: string): Promise<void> {
  const { s, f } = await mitt(id);
  if (!f) return;
  await markeraSedda(f.id, s.insyn);
  rita();
}

/**
 * Kunden har sagt ja: förslaget öppnas i klubbflödet med samma designer, plagg och klubb. En ny kund läggs först i
 * klubbregistret, och då krävs också rätten att ändra det; när den är granskad där öppnas flödet. Granskningen är den vanliga.
 */
export async function tillKollektion(id: string): Promise<Svar<{ url: string }>> {
  const v = await behorigPersonal("design", "/newwave/craft/forslag");
  const { s, f } = await mitt(id);
  if (!f?.varor || f.companyId !== v.companyId) return SAKNAS;
  if (f.nyKund && !far(v, "register")) return { fel: "Du har inte rätt att lägga in kunden i klubbregistret. Be en designer eller administratör." };
  try {
    const { klubb, ny } = await klubbTillKollektion(f, v.userId);
    await markeraKollektion(f.id, v.userId);
    await handelse(s, f, "forslag_kollektion", { klubb, ...(ny ? { nyKlubb: true } : {}) });
    rita();
    return { ok: true, url: await nastaSteg(f, klubb) };
  } catch (e) {
    return fel(e);
  }
}
