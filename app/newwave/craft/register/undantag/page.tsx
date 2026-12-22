import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { synkaRegister } from "@/lib/register/klubbar";
import { isSlag, SLAG, SLAG_NAMN, type Slag, undantag } from "@/lib/register/undantag";
import { UndantagRad } from "./Rader";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Att åtgärda · Klubbregistret · Next Wave" };

const SIDA = "/newwave/craft/register/undantag";
const PER_SIDA = 50;

type Params = { slag?: string; q?: string; alla?: string; sida?: string };
const en = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Undantagen (krav 4.3): klubbarna som saknar något eller väntar på någon, med åtgärden på raden. */
export default async function UndantagSida({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const slag: Slag = isSlag(en(p.slag)) ? (en(p.slag) as Slag) : "marke";
  const q = en(p.q)?.slice(0, 80) || undefined;
  const alla = en(p.alla) === "1";
  const sida = Math.max(1, Math.min(200, Number(en(p.sida)) || 1));
  const har = new URLSearchParams(Object.entries({ slag: slag === "marke" ? undefined : slag, q, alla: alla ? "1" : undefined }).filter((e): e is [string, string] => Boolean(e[1])));
  const vem = await behorigPersonal(["register", "godkanna"], `${SIDA}${har.size ? `?${har}` : ""}`);
  await synkaRegister().catch((e) => console.error("register/synk", e instanceof Error ? e.message : e));
  const r = await undantag({ bolag: vem.companyId, slag, q, alla, limit: PER_SIDA * sida });
  const med = (andra: Partial<Record<keyof Params, string | undefined>>) => {
    const u = new URLSearchParams(har);
    for (const [k, v] of Object.entries(andra)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    return u.size ? `${SIDA}?${u}` : SIDA;
  };
  const visas = SLAG.filter((s) => r.antal[s] || s === slag);
  return (
    <div className="m-sida">
      <Sidhuvud oga={<Link href="/newwave/craft/register">Klubbregistret</Link>} titel={visas.some((s) => r.antal[s]) ? <>Att <em>åtgärda.</em></> : <>Allt är <em>på plats.</em></>} />
      <div className="m-verktyg justify-between">
        <nav className="m-filter" aria-label="Undantag">
          {visas.map((s) => (
            <Link key={s} href={med({ slag: s === "marke" ? undefined : s, sida: undefined, q: undefined, alla: undefined })} aria-current={s === slag ? "page" : undefined}>
              {SLAG_NAMN[s]} <small>{r.antal[s].toLocaleString("sv-SE")}</small>
            </Link>
          ))}
        </nav>
        <form action={SIDA} className="m-sok" role="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          {slag !== "marke" ? <input type="hidden" name="slag" value={slag} /> : null}
          {alla ? <input type="hidden" name="alla" value="1" /> : null}
          <input name="q" defaultValue={q} placeholder="Sök klubb, ort eller skäl" aria-label="Sök" />
        </form>
      </div>
      {slag === "smeknamn" ? (
        <nav className="m-val" aria-label="Urval">
          <Link href={med({ alla: undefined, sida: undefined })} aria-current={!alla ? "page" : undefined}>
            Klubbar med produkter
          </Link>
          <Link href={med({ alla: "1", sida: undefined })} aria-current={alla ? "page" : undefined}>
            Hela registret
          </Link>
        </nav>
      ) : null}
      <Kort>
        {r.rader.length ? (
          <ul>
            {r.rader.map((u) => (
              <li key={u.nyckel}>
                <UndantagRad slag={slag} u={u} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">{q ? "Inget med det här urvalet." : "Inget att åtgärda."}</p>
        )}
      </Kort>
      {r.totalt > r.rader.length ? (
        <Link href={med({ sida: String(sida + 1) })} scroll={false} className="m-knapp-tyst justify-self-center">
          Visa fler ({(r.totalt - r.rader.length).toLocaleString("sv-SE")})
        </Link>
      ) : null}
    </div>
  );
}
