import { hasOpenAIKey } from "@/lib/openai";
import { bedom, samladAnalys, type Ton } from "./analys";
import * as db from "./db";
import { somDatum, lasSida, sokordRegex, utdrag } from "./sida";
import { MARKNADER } from "./marknader";
import { type Kandidat, sokMarknad } from "./sok";

/**
 * En körning av omvärldsbevakningen. Varje vecka (måndag natt, svensk tid) söks webben av för alla sökord på de fem
 * marknaderna, från förra körningen och framåt, och träffarna delas upp efter sitt publiceringsdatum. Ett nytt sökord
 * söks av direkt, två veckor bakåt. Steg för varje sökord:
 *
 * 1. Webbsökning per marknad (lib/omvarld/sok.ts) – modellen ger adresser den har sett.
 * 2. Varje ny adress läses av oss: sidan måste nämna sökordet och vara publicerad inom perioden. En sida som inte går
 *    att läsa (blockerad, pdf) behålls bara om adressen fanns bland sökningens egna källor och har ett datum.
 * 3. Analysen (lib/omvarld/analys.ts): relevans, sammanfattning, ton och ämne per träff, och veckans samlade analys.
 *
 * En gång i veckan i stället för varje natt: samma täckning, eftersom varje träff dateras efter sin publicering, till
 * en sjundedel av modellanropen (Christopher, 8 december 2026).
 */

const TZ = "Europe/Stockholm";
const DAGAR_BAKAT = 14;

export const stockholmDag = (d = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const stockholmTimme = (d: Date) => Number(new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(d));
const arMandag = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(d) === "Mon";
const plusDagar = (dag: string, n: number) => new Date(Date.parse(`${dag}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** ISO-veckan för ett datum, t.ex. "2026-W50". */
export function isoVecka(dag: string): string {
  const d = new Date(`${dag}T12:00:00Z`);
  const vd = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - vd + 3);
  const ar = d.getUTCFullYear();
  const forsta = new Date(Date.UTC(ar, 0, 4));
  const v = 1 + Math.round(((d.getTime() - forsta.getTime()) / 86_400_000 - 3 + ((forsta.getUTCDay() + 6) % 7)) / 7);
  return `${ar}-W${String(v).padStart(2, "0")}`;
}

/** Adressen utan spårningsparametrar, ankare, www och snedstreck på slutet – för att känna igen samma sida. */
export function nyckelFor(url: string): string {
  const u = new URL(url);
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|mc_|ref$|source$|cmpid$)/i.test(k)) u.searchParams.delete(k);
  return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
}

/** Rubriken på en rad, utan sajtens namn på slutet ("… - Vasaloppet") och högst 200 tecken. */
export function stadaRubrik(rubrik: string, kalla: string, doman: string): string {
  let r = rubrik.replace(/\s+/g, " ").trim();
  const m = r.match(/^(.{12,}?)\s+[-–|]\s+([^-–|]{2,60})$/);
  const namn = [kalla, doman].map((x) => x.toLowerCase());
  if (m && namn.some((n) => n.includes(m[2].trim().toLowerCase()) || m[2].trim().toLowerCase().includes(n.split(/[ /]/)[0]))) r = m[1].trim();
  return r.length > 200 ? `${r.slice(0, 197).replace(/\s+\S*$/, "")}…` : r;
}

const domanFor = (url: string) => new URL(url).hostname.replace(/^www\./, "").toLowerCase();

async function parallellt<T>(lista: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) await fn(lista[i++]);
  }));
}

export type Statistik = { sokningar: number; tokensIn: number; tokensUt: number; kandidater: number; nya: number; lasta: number; olasta: number; utanSokord: number; gamla: number; obekraftade: number; sparade: number; relevanta: number; anrop: number; fel: string[] };
const nyStatistik = (): Statistik => ({ sokningar: 0, tokensIn: 0, tokensUt: 0, kandidater: 0, nya: 0, lasta: 0, olasta: 0, utanSokord: 0, gamla: 0, obekraftade: 0, sparade: 0, relevanta: 0, anrop: 0, fel: [] });

type Fynd = { nyckel: string; marknad: string; url: string; rubrik: string; kalla: string; publicerad: string | null; ord: number | null; ingress: string; utdrag: string; text: string; last: boolean };

const fmt = (dag: string) => new Date(`${dag}T12:00:00Z`).toLocaleDateString("sv-SE", { day: "numeric", month: "long", timeZone: "UTC" });

async function korSokord(korning: number, s: db.Sokord, fran: string, idag: string, st: Statistik, logg: (t: string) => void): Promise<void> {
  const kanda = await db.kandaNycklar(s.id);
  const utesluten = (url: string) => s.utesluts.some((d) => domanFor(url) === d || domanFor(url).endsWith(`.${d}`));
  const sedda = new Map<string, { k: Kandidat; marknad: string; iKallor: boolean }>();

  await parallellt(MARKNADER, 2, async (m) => {
    try {
      const r = await sokMarknad(s, m, fran, idag);
      st.sokningar += r.sokningar;
      st.tokensIn += r.tokensIn;
      st.tokensUt += r.tokensUt;
      st.kandidater += r.kandidater.length;
      const kallor = new Set([...r.kallor].flatMap((u) => { try { return [nyckelFor(u)]; } catch { return []; } }));
      for (const k of r.kandidater) {
        let nyckel: string;
        try {
          nyckel = nyckelFor(k.url);
        } catch {
          continue;
        }
        if (!/^https?:/i.test(k.url) || utesluten(k.url) || kanda.has(nyckel) || sedda.has(nyckel)) continue;
        sedda.set(nyckel, { k, marknad: m.kod, iKallor: kallor.has(nyckel) });
      }
      logg(`${s.sokord} · ${m.namn}: ${r.kandidater.length} adresser, ${r.sokningar} sökningar`);
    } catch (e) {
      st.fel.push(`${s.sokord} · ${m.namn}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  st.nya += sedda.size;

  const re = sokordRegex(s.sokord);
  const fynd: Fynd[] = [];
  const tagna = new Set<string>();
  const tidigast = plusDagar(fran, -2);
  await parallellt([...sedda], 4, async ([nyckel, { k, marknad, iKallor }]) => {
    const sida = await lasSida(k.url).catch(() => null);
    if (sida && sida.text.length + sida.rubrik.length > 0) {
      st.lasta++;
      const slut = (() => { try { return nyckelFor(sida.url); } catch { return nyckel; } })();
      if (utesluten(sida.url) || (slut !== nyckel && (kanda.has(slut) || tagna.has(slut)))) return;
      if (!re.test(`${sida.rubrik}\n${sida.ingress}\n${sida.text}`)) {
        st.utanSokord++;
        return;
      }
      const datum = sida.publicerad ?? somDatum(k.datum);
      if (datum && (datum < tidigast || datum > plusDagar(idag, 1))) {
        st.gamla++;
        return;
      }
      tagna.add(nyckel);
      tagna.add(slut);
      fynd.push({ nyckel, marknad, url: sida.url, rubrik: sida.rubrik || k.rubrik, kalla: k.kalla || sida.sajt, publicerad: datum, ord: sida.ord || null, ingress: sida.ingress, utdrag: utdrag(sida.text, s.sokord) || utdrag(sida.ingress, s.sokord), text: sida.text, last: true });
      return;
    }
    st.olasta++;
    const datum = somDatum(k.datum);
    if (!iKallor) {
      st.obekraftade++;
      return;
    }
    if (!datum || datum < tidigast || datum > plusDagar(idag, 1)) {
      st.gamla++;
      return;
    }
    tagna.add(nyckel);
    fynd.push({ nyckel, marknad, url: k.url, rubrik: k.rubrik, kalla: k.kalla || domanFor(k.url), publicerad: datum, ord: null, ingress: "", utdrag: "", text: "", last: false });
  });

  const { bedomningar, anrop } = fynd.length ? await bedom(s, fynd.map((f) => ({ rubrik: f.rubrik, kalla: f.kalla, datum: f.publicerad, ingress: f.ingress, utdrag: f.utdrag, text: f.text }))) : { bedomningar: [], anrop: 0 };
  st.anrop += anrop;
  const rader: db.NyTraff[] = fynd.map((f, i) => ({
    sokord: s.id,
    korning,
    url: f.url,
    nyckel: f.nyckel,
    rubrik: stadaRubrik(f.rubrik, f.kalla, domanFor(f.url)),
    kalla: f.kalla.replace(/\s+/g, " ").trim().slice(0, 120),
    doman: domanFor(f.url),
    marknad: f.marknad,
    publicerad: f.publicerad,
    ord: f.ord,
    ingress: f.ingress,
    utdrag: f.utdrag,
    sammanfattning: bedomningar[i].sammanfattning,
    ton: bedomningar[i].ton,
    amne: bedomningar[i].amne,
    relevant: bedomningar[i].relevant,
    last: f.last,
  }));
  st.sparade += await db.sparaTraffar(rader);
  const relevanta = rader.filter((r) => r.relevant);
  st.relevanta += relevanta.length;

  const text = await samladAnalys(s, `mellan ${fmt(fran)} och ${fmt(idag)}`, relevanta.map((r) => ({ relevant: true, sammanfattning: r.sammanfattning, ton: r.ton as Ton, amne: r.amne, kalla: r.kalla, rubrik: r.rubrik })));
  if (relevanta.length) st.anrop++;
  await db.sparaAnalys({ korning, sokord: s.id, fran, till: idag, text, antal: relevanta.length });
  logg(`${s.sokord}: ${sedda.size} nya adresser, ${fynd.length} bekräftade, ${relevanta.length} relevanta (${fmt(fran)}–${fmt(idag)})`);
}

async function kor(id: number, sokord: db.Sokord[], fran: string, logg: (t: string) => void): Promise<Statistik> {
  const st = nyStatistik();
  const idag = stockholmDag();
  try {
    for (const s of sokord) {
      try {
        await korSokord(id, s, fran, idag, st, logg);
      } catch (e) {
        st.fel.push(`${s.sokord}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Misslyckades varje sökning är körningen misslyckad (och görs om); annars är den klar, med felen i statistiken.
    const allaFel = st.sokningar === 0 && st.fel.length > 0;
    await db.avslutaKorning(id, allaFel ? "fel" : "klar", st, allaFel ? st.fel.join(" | ").slice(0, 2000) : undefined);
  } catch (e) {
    await db.avslutaKorning(id, "fel", st, e instanceof Error ? e.message : String(e)).catch(() => {});
    throw e;
  }
  logg(`klar: ${st.relevanta} relevanta träffar, ${st.sokningar} sökningar, ${st.tokensIn} + ${st.tokensUt} tokens${st.fel.length ? `, fel: ${st.fel.join(" | ")}` : ""}`);
  return st;
}

const g = globalThis as unknown as { omvVecka?: boolean };
const loggare = (prefix: string) => (t: string) => console.log(`omvärld/${prefix}: ${t}`);

/**
 * Anropas av serverns minuttimer (instrumentation.ts). Startar veckans körning om det är dags: den allra första direkt,
 * därefter från måndag kl. 03 svensk tid, en gång per ISO-vecka. En körning som misslyckats eller hängt sig görs om (högst
 * tre försök). Själva körningen går i bakgrunden, så att timerns övriga köer inte väntar på den.
 */
export async function omvarldTimer(nu = new Date()): Promise<void> {
  if (g.omvVecka || !hasOpenAIKey("omvarld")) return;
  if (arMandag(nu) && stockholmTimme(nu) < 3) return;
  const idag = stockholmDag(nu);
  const nyckel = `vecka:${isoVecka(idag)}`;
  const senaste = await db.senasteVeckokorning();
  if (senaste?.nyckel === nyckel && senaste.status === "klar") return;
  const forra = await db.senastKlaraVeckokorning();
  const golv = plusDagar(idag, -DAGAR_BAKAT);
  const fran = forra ? [plusDagar(stockholmDag(new Date(forra.start)), -1), golv].sort().at(-1)! : golv;
  const id = await db.taKorning("vecka", nyckel, fran);
  if (!id) return;
  g.omvVecka = true;
  const logg = loggare("vecka");
  logg(`startar ${nyckel} från ${fran}`);
  void db
    .allaSokord()
    .then((sokord) => kor(id, sokord, fran, logg))
    .catch((e) => console.error("omvärld/vecka:", e instanceof Error ? e.message : e))
    .finally(() => {
      g.omvVecka = false;
    });
}

/** Söker av ett nytt sökord direkt, två veckor bakåt, i bakgrunden. Returnerar falskt om det redan har sökts av. */
export async function sokNyttSokord(s: db.Sokord): Promise<boolean> {
  if (!hasOpenAIKey("omvarld")) return false;
  const idag = stockholmDag();
  const fran = plusDagar(idag, -DAGAR_BAKAT);
  const id = await db.taKorning("nytt", `nytt:${s.id}`, fran, s.id);
  if (!id) return false;
  const logg = loggare(`nytt ${s.sokord}`);
  void kor(id, [s], fran, logg).catch((e) => console.error("omvärld/nytt:", e instanceof Error ? e.message : e));
  return true;
}

/** För skriptet (scripts/omvarld.ts): en körning i förgrunden, för valda sökord och period. */
export async function korDirekt(val: { sokord?: string; fran?: string; nyckel?: string } = {}): Promise<Statistik | null> {
  const idag = stockholmDag();
  const fran = val.fran ?? plusDagar(idag, -DAGAR_BAKAT);
  const alla = await db.allaSokord();
  const valda = val.sokord ? alla.filter((s) => s.sokord.toLowerCase() === val.sokord!.toLowerCase()) : alla;
  if (!valda.length) throw new Error(`Inget sökord heter ${val.sokord}.`);
  const id = await db.taKorning("vecka", val.nyckel ?? `vecka:${isoVecka(idag)}`, fran);
  if (!id) return null;
  return kor(id, valda, fran, (t) => console.log(t));
}
