"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SprakVal } from "@/components/oversatt/SprakVal";
import { loggaUt } from "@/app/konto/actions";
import { Icon } from "../DashNav";
import { openHelp } from "../Help";
import { aktivtVal, allaVal, arGrupp, type MenyDel, type MenyVal } from "./meny";
import { SokHoppa } from "./SokHoppa";

export type KontoInfo = { namn: string; epost?: string; bolag?: string; flera?: boolean };

type Props = {
  /** Märket överst i menyn: bolagets eller portalens namn och logga. */
  marke: { title: string; logo?: { src: string; width: number; height: number } };
  meny: MenyDel[];
  base: string;
  home: string;
  overview?: string[];
  label: string;
  /** Huvudknappen. Utan den visas ingen (läsaren har inget att skapa). */
  cta?: { href: string; label: string; icon?: string };
  /** Tysta knappar bredvid huvudknappen, t.ex. Demo. */
  tysta?: { href: string; label: string }[];
  konto?: KontoInfo;
  /** Utan ingångarna och hjälpen (en dashboard för ett enda flöde). */
  enkel?: boolean;
  width: number;
  children: React.ReactNode;
};

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="m-meny-pil">
    <path d="m9 6 6 6-6 6" />
  </svg>
);

const SokIkon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" />
  </svg>
);

function Marke({ marke, home }: { marke: Props["marke"]; home: string }) {
  return (
    <Link href={home} className="m-ram-marke" aria-label={`${marke.title} – översikt`}>
      {marke.logo ? (
        <span className="m-ram-logga">
          <Image src={marke.logo.src} alt="" width={marke.logo.width} height={marke.logo.height} priority className="max-h-full w-auto object-contain" />
        </span>
      ) : (
        <span className="m-ram-bokstav">{marke.title.slice(0, 1)}</span>
      )}
      <span className="truncate">{marke.title}</span>
    </Link>
  );
}

function Val({ v, aktiv, barn, onGo }: { v: MenyVal; aktiv: boolean; barn?: boolean; onGo: () => void }) {
  return (
    <Link href={v.href} onClick={onGo} aria-current={aktiv ? "page" : undefined} className={barn ? "m-meny-barn" : "m-meny-val"}>
      <span className="m-meny-namn">
        {!barn && v.icon ? <Icon name={v.icon} className="m-meny-ikon" /> : null}
        <span className="truncate">{v.label}</span>
      </span>
      {v.prick ? <span className="m-meny-prick" aria-label="väntar" /> : v.antal ? <span className="m-meny-tal">{v.antal}</span> : null}
    </Link>
  );
}

function Konto({ konto, title, enkel }: { konto?: KontoInfo; title: string; enkel?: boolean }) {
  const [oppen, setOppen] = useState(false);
  const rot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!oppen) return;
    const ute = (e: PointerEvent) => !rot.current?.contains(e.target as Node) && setOppen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOppen(false);
    document.addEventListener("pointerdown", ute);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", ute);
      document.removeEventListener("keydown", esc);
    };
  }, [oppen]);
  const namn = konto?.namn ?? title;
  return (
    <div ref={rot} className="m-konto">
      {oppen ? (
        <div className="m-konto-ruta" role="dialog" aria-label="Kontot">
          <p className="m-konto-vem">{namn}</p>
          {konto?.epost && konto.epost !== namn ? <p className="m-dam">{konto.epost}</p> : null}
          {konto?.bolag ? <p className="m-dam">{konto.bolag}</p> : null}
          <div className="m-konto-val">
            {konto?.flera ? (
              <Link href="/konto/valj-bolag" className="m-knapp-tyst m-liten">
                Byt bolag
              </Link>
            ) : null}
            {konto ? (
              <Link href="/konto" className="m-knapp-tyst m-liten">
                Kontot
              </Link>
            ) : null}
            {enkel ? null : (
              <>
                <Link href="/newwave/start" className="m-knapp-tyst m-liten">
                  Ingångar
                </Link>
                <button type="button" className="m-knapp-tyst m-liten" onClick={() => (setOppen(false), openHelp())}>
                  Hjälp
                </button>
              </>
            )}
            {konto ? (
              <form action={loggaUt}>
                <button type="submit" className="m-knapp m-liten w-full">
                  Logga ut
                </button>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}
      <button type="button" className="m-konto-knapp" aria-expanded={oppen} onClick={() => setOppen((o) => !o)}>
        <span className="m-konto-bokstav">{namn.trim().slice(0, 1).toUpperCase()}</span>
        <span className="truncate">{namn}</span>
      </button>
    </div>
  );
}

/**
 * Dashboardens ram (mallen): menyn som en spalt till vänster med märket överst, valen och grupperna, och kontot
 * nederst; bredvid den raden överst (Sök och hoppa, huvudknappen) och sidan. På telefon ett huvud med märket,
 * sökningen och Meny, och menyn som en egen vy över hela fönstret.
 */
export function DashRam({ marke, meny, base, home, overview = [], label, cta, tysta = [], konto, enkel, width, children }: Props) {
  const pathname = usePathname();
  const aktiv = aktivtVal(meny, pathname, home, base, overview);
  const [mobil, setMobil] = useState(false);
  const [sok, setSok] = useState(false);
  // Gruppen man står i är öppen; de andra öppnas med ett klick.
  const [oppna, setOppna] = useState<Set<string>>(() => new Set(meny.filter((d) => arGrupp(d) && d.barn.some((b) => b.href === aktiv)).map((d) => d.label)));
  const bred = pathname.endsWith("/designa");

  useEffect(() => {
    const tangent = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSok(true);
      }
    };
    window.addEventListener("keydown", tangent);
    return () => window.removeEventListener("keydown", tangent);
  }, []);

  useEffect(() => {
    if (!mobil) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMobil(false);
    window.addEventListener("keydown", esc);
    const fore = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = fore;
    };
  }, [mobil]);

  const stang = () => setMobil(false);
  const vaxla = (g: string) => setOppna((s) => (s.has(g) ? new Set([...s].filter((x) => x !== g)) : new Set([...s, g])));

  return (
    <div className="m-ram">
      <header className="m-ram-huvud">
        <Marke marke={marke} home={home} />
        <div className="m-ram-huvud-slut">
          <button type="button" className="m-ram-sokknapp" aria-label="Sök och hoppa" onClick={() => setSok(true)}>
            <SokIkon />
          </button>
          {cta ? (
            <Link href={cta.href} className="m-ram-huvud-cta" aria-label={cta.label}>
              <Icon name={cta.icon ?? "plus"} className="h-[17px] w-[17px]" />
            </Link>
          ) : null}
          <SprakVal />
          <button type="button" className="m-ram-menyknapp" aria-expanded={mobil} onClick={() => setMobil(true)}>
            <span className="m-ram-streck" aria-hidden />
            Meny
          </button>
        </div>
      </header>

      <div className="m-ram-layout">
        <aside className="m-meny-yta" data-oppen={mobil ? "" : undefined}>
          <div className="m-meny-topp">
            <Marke marke={marke} home={home} />
            <button type="button" className="m-meny-stang" onClick={stang}>
              Stäng
            </button>
          </div>
          <nav aria-label={label} className="m-meny">
            {meny.map((d) =>
              arGrupp(d) ? (
                <div key={d.label} className="m-meny-grupp" data-aktiv={d.barn.some((b) => b.href === aktiv) ? "" : undefined}>
                  <button type="button" className="m-meny-val" aria-expanded={oppna.has(d.label)} onClick={() => vaxla(d.label)}>
                    <span className="m-meny-namn">
                      <Icon name={d.icon} className="m-meny-ikon" />
                      <span className="truncate">{d.label}</span>
                    </span>
                    <span className="m-meny-slut">
                      {d.barn.some((b) => b.prick) ? <span className="m-meny-prick" aria-hidden /> : null}
                      <Pil />
                    </span>
                  </button>
                  {oppna.has(d.label) ? (
                    <div className="m-meny-barnen">
                      {d.barn.map((b) => (
                        <Val key={b.href} v={b} barn aktiv={b.href === aktiv} onGo={stang} />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <Val key={d.href} v={d} aktiv={d.href === aktiv} onGo={stang} />
              ),
            )}
          </nav>
          {tysta.length ? (
            <div className="m-meny-tysta">
              {tysta.map((t) => (
                <Link key={t.href} href={t.href} onClick={stang} className="m-knapp-tyst">
                  {t.label}
                </Link>
              ))}
            </div>
          ) : null}
          <div className="m-meny-fot">
            <Konto konto={konto} title={marke.title} enkel={enkel} />
          </div>
        </aside>

        <main className={bred ? "m-ram-yta m-ram-yta-bred" : "m-ram-yta"} style={bred ? undefined : { maxWidth: `calc(${width}px + 2 * clamp(24px, 4vw, 56px))` }}>
          <div className="m-ram-topp">
            <button type="button" className="m-ram-sok" onClick={() => setSok(true)}>
              <SokIkon />
              <span>Sök och hoppa</span>
              <kbd className="m-ram-kbd">⌘K</kbd>
            </button>
            <div className="m-ram-topp-hoger">
              {tysta.map((t) => (
                <Link key={t.href} href={t.href} className="m-knapp-tyst">
                  {t.label}
                </Link>
              ))}
              {cta ? (
                <Link href={cta.href} className="m-pill" aria-label={cta.label}>
                  <Icon name={cta.icon ?? "plus"} className="h-4 w-4" />
                  <span className="m-ram-cta-text">{cta.label}</span>
                </Link>
              ) : null}
              <SprakVal />
            </div>
          </div>
          {children}
        </main>
      </div>

      {sok ? <SokHoppa val={[...allaVal(meny), ...(enkel ? [] : [{ href: "/newwave/start", label: "Ingångar" }])]} onClose={() => setSok(false)} /> : null}
    </div>
  );
}
