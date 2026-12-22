import Link from "next/link";
import { Ruta } from "@/components/newwave/mall/Ruta";
import type { Behorighet } from "@/lib/konto/roller";
import { atgard } from "@/lib/oversikt/atgard";
import { type Mojlighet, mojlighetText, SA_RAKNAT, type Slag, SLAG_NAMN } from "@/lib/oversikt/mojligheter";

/** Raderna med möjligheter: vem, vad och varför, och knappen till det man gör åt den. */
export function MojlighetRader({ rader, far, klubb, utanKlubb }: { rader: Mojlighet[]; /** Vad personen får göra; tomt för ett annat bolag än det man arbetar i. */ far: readonly Behorighet[]; klubb: (id: string) => string; /** På klubbens egen sida står inte namnet på varje rad. */ utanKlubb?: boolean }) {
  return (
    <ul>
      {rader.map((m) => {
        const t = mojlighetText(m);
        const a = far.length ? atgard(m, far) : null;
        const nyckel = `${m.slag}:${m.slag === "farg" ? `${m.sku}:${m.farg}` : m.clubId}:${m.slag === "lucka" ? m.typ : ""}`;
        const visaKlubb = m.slag === "farg" || !utanKlubb;
        return (
          <li key={nyckel} className="m-rad grid-cols-[minmax(0,1fr)] gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto]">
            <span className="min-w-0">
              {m.slag === "farg" ? (
                <span className="block truncate font-semibold">{t.vem}</span>
              ) : visaKlubb ? (
                <Link href={klubb(m.clubId)} className="block truncate font-semibold hover:underline">
                  {t.vem}
                </Link>
              ) : (
                <span className="block truncate font-semibold">{t.vad}</span>
              )}
              {visaKlubb ? <span className="block truncate">{t.vad}</span> : null}
            </span>
            <span className="m-dam min-w-0">
              {t.varfor}
              {m.slag === "lucka" && m.artikel && a ? <span className="block truncate">Förslag: {m.artikel}</span> : null}
              {m.slag === "farg" ? (
                <>
                  {" "}
                  <Ruta titel={`Utan ${m.farg.toLowerCase()}`} knapp={{ label: "Visa", className: "m-lank" }}>
                    <ul className="m-kort m-lista">
                      {m.klubbar.map((k) => (
                        <li key={k.id}>
                          <Link href={klubb(k.id)} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)]">
                            <span className="truncate">{k.namn}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </Ruta>
                </>
              ) : null}
            </span>
            {a ? (
              <Link href={a.href} className="m-knapp-tyst m-liten justify-self-start">
                {a.namn}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Så är det räknat, på ett klick. */
export function SaRaknat({ slag }: { slag: readonly Slag[] }) {
  return (
    <Ruta titel="Så är det räknat" knapp={{ label: "Så är det räknat", className: "m-knapp-tyst" }}>
      <dl className="grid gap-5 text-[14.5px] leading-relaxed">
        {slag.map((s) => (
          <div key={s} className="grid gap-1">
            <dt className="font-semibold">{SLAG_NAMN[s]}</dt>
            <dd className="m-0 text-[var(--m-muted)]">{SA_RAKNAT[s]}</dd>
          </div>
        ))}
      </dl>
    </Ruta>
  );
}
