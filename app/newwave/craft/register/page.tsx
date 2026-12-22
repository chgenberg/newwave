import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { behorigPersonal } from "@/lib/konto/atkomst";
import { isLand, isRegStatus, isTyp, LAND_NAMN, LANDER, listaRegister, type RegStatus, STATUS_NAMN, synkaRegister, TYP_NAMN, TYPER } from "@/lib/register/klubbar";
import { GodkannVisade, KlubbRad, Knappar } from "./Delar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Klubbregistret · Next Wave" };

const SIDA = "/newwave/craft/register";
const PER_SIDA = 50;
const FLIKAR: (RegStatus | "alla")[] = ["ny", "andrad", "godkand", "avvisad", "alla"];

type Params = { status?: string; typ?: string; land?: string; q?: string; sida?: string };
const en = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Klubbregistret (krav 2): granska, godkänn och ändra klubbarnas uppgifter, lägg till och importera. */
export default async function Register({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const flik = en(p.status) === "alla" ? "alla" : isRegStatus(en(p.status)) ? (en(p.status) as RegStatus) : "ny";
  const typ = isTyp(en(p.typ)) ? en(p.typ) : undefined;
  const land = isLand(en(p.land)) ? en(p.land) : undefined;
  const q = en(p.q)?.slice(0, 80) || undefined;
  const sida = Math.max(1, Number(en(p.sida)) || 1);
  const har = new URLSearchParams(Object.entries({ status: flik === "ny" ? undefined : flik, typ, land, q }).filter((e): e is [string, string] => Boolean(e[1])));
  const vem = await behorigPersonal(["register", "godkanna"], `${SIDA}${har.size ? `?${har}` : ""}`);
  await synkaRegister().catch((e) => console.error("register/synk", e instanceof Error ? e.message : e));
  const r = await listaRegister({ bolag: vem.companyId, status: flik === "alla" ? undefined : flik, typ: typ as never, land: land as never, q, limit: PER_SIDA * sida });

  const med = (andra: Partial<Record<keyof Params, string | undefined>>) => {
    const u = new URLSearchParams(har);
    for (const [k, v] of Object.entries(andra)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    return u.size ? `${SIDA}?${u}` : SIDA;
  };
  const attGranska = r.perStatus.ny + r.perStatus.andrad;
  const alla = Object.values(r.perStatus).reduce((a, b) => a + b, 0);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Klubbar" titel={attGranska ? <>{attGranska.toLocaleString("sv-SE")} {attGranska === 1 ? "klubb" : "klubbar"} <em>att granska.</em></> : q || land || typ ? <>{alla.toLocaleString("sv-SE")} <em>{alla === 1 ? "klubb." : "klubbar."}</em></> : <>Registret är <em>granskat.</em></>}>
        <Link href={`${SIDA}/undantag`} className="m-knapp-tyst">
          Att åtgärda
        </Link>
        <Knappar />
      </Sidhuvud>

      <div className="m-verktyg justify-between">
        <nav className="m-filter" aria-label="Läge">
          {FLIKAR.map((f) => (
            <Link key={f} href={med({ status: f === "ny" ? undefined : f, sida: undefined })} aria-current={flik === f ? "page" : undefined}>
              {f === "alla" ? "Alla" : STATUS_NAMN[f]} <small>{(f === "alla" ? alla : r.perStatus[f]).toLocaleString("sv-SE")}</small>
            </Link>
          ))}
        </nav>
        <form action={SIDA} className="m-sok" role="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          {flik !== "ny" ? <input type="hidden" name="status" value={flik} /> : null}
          {typ ? <input type="hidden" name="typ" value={typ} /> : null}
          {land ? <input type="hidden" name="land" value={land} /> : null}
          <input name="q" defaultValue={q} placeholder="Sök namn, smeknamn eller ort" aria-label="Sök" />
        </form>
      </div>
      <nav className="m-val" aria-label="Land och typ">
        {LANDER.filter((l) => r.perLand[l] || l === land).map((l) => (
          <Link key={l} href={med({ land: land === l ? undefined : l, sida: undefined })} aria-current={land === l ? "page" : undefined}>
            {LAND_NAMN[l]} {(r.perLand[l] ?? 0).toLocaleString("sv-SE")}
          </Link>
        ))}
        {TYPER.filter((t) => r.perTyp[t] || t === typ).map((t) => (
          <Link key={t} href={med({ typ: typ === t ? undefined : t, sida: undefined })} aria-current={typ === t ? "page" : undefined}>
            {TYP_NAMN[t]} {(r.perTyp[t] ?? 0).toLocaleString("sv-SE")}
          </Link>
        ))}
      </nav>

      {flik === "ny" || flik === "andrad" ? (
        <div className="-mt-1 flex justify-end">
          <GodkannVisade klubbar={r.klubbar.map((k) => ({ id: k.id, sedd: k.uppdateradAt }))} />
        </div>
      ) : null}
      <Kort>
        <div className="m-rad m-th hidden grid-cols-[44px_minmax(0,1.6fr)_90px_90px_80px_110px_36px] md:grid">
          <span />
          <span>Namn</span>
          <span>Typ</span>
          <span>Land</span>
          <span>Färger</span>
          <span>Läge</span>
          <span />
        </div>
        {r.klubbar.length ? (
          <ul>
            {r.klubbar.map((k) => (
              <li key={k.id}>
                <KlubbRad k={k} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">{q || typ || land ? "Inget med det här urvalet." : "Inget här."}</p>
        )}
      </Kort>
      {r.totalt > r.klubbar.length ? (
        <Link href={med({ sida: String(sida + 1) })} scroll={false} className="m-knapp-tyst justify-self-center">
          Visa fler ({(r.totalt - r.klubbar.length).toLocaleString("sv-SE")})
        </Link>
      ) : null}
    </div>
  );
}
