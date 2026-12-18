import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { B2B_STATUS_NAMN, type B2bOrder, type B2bStatus, MOMS } from "@/lib/b2b/order";
import { OrderKnappar } from "./OrderKnappar";

export const STATUS_MARKE: Record<B2bStatus, string> = { utkast: "m-gra", att_godkanna: "m-gul", bekraftad: "m-bla", skickad: "m-gron", avvikelse: "m-rod", levererad: "m-gron", avbruten: "m-gra" };

const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;
const tid = (iso?: string) => (iso ? new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" }) : "");

/** En beställning (krav 11, 15): raderna, summorna, leveransen, händelserna och knapparna som passar läget och rollen. */
export function OrderVy({ o, tillbaka, sida, personal, egen, andraVag }: { o: B2bOrder; tillbaka: { href: string; namn: string }; sida: string; personal: boolean; egen: boolean; andraVag: string }) {
  const moms = o.netto * MOMS;
  const handelser = [
    { at: o.createdAt, text: "Skapad" },
    ...(o.bekraftadAt ? [{ at: o.bekraftadAt, text: "Bekräftad" }] : []),
    ...(o.godkandAt ? [{ at: o.godkandAt, text: "Godkänd" }] : []),
    ...(o.skickadAt ? [{ at: o.skickadAt, text: `Skickad till New Wave${o.externRef ? ` · ${o.externRef}` : ""}` }] : []),
  ].reverse();
  const kanAvbryta = personal ? ["utkast", "att_godkanna", "bekraftad", "avvikelse"].includes(o.status) : egen && ["utkast", "att_godkanna"].includes(o.status);
  return (
    <div className="m-sida">
      <Sidhuvud
        oga={
          <Link href={tillbaka.href} className="hover:text-[var(--m-ink)]">
            {tillbaka.namn}
          </Link>
        }
        titel={o.number}
      >
        <span className={`m-marke ${STATUS_MARKE[o.status]}`}>{B2B_STATUS_NAMN[o.status]}</span>
      </Sidhuvud>
      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-[14px]">
          {o.avvikelse ? <p className="m-kort px-6 py-4 font-semibold text-[var(--m-danger)]">{o.avvikelse}</p> : null}
          <Kort rubrik="Rader" slut={<span className="m-dam">{o.rader.reduce((s, r) => s + r.qty, 0)} st</span>}>
            <div className="m-rad m-th hidden grid-cols-[minmax(0,1fr)_70px_60px_90px_100px] sm:grid">
              <span>Produkt</span>
              <span>Storlek</span>
              <span>Antal</span>
              <span>À-pris</span>
              <span className="text-right">Summa</span>
            </div>
            <ul>
              {o.rader.map((r, i) => (
                <li key={i} className="m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_70px_60px_90px_100px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{r.title}</span>
                    <span className="m-dam font-[family-name:var(--m-mono)] text-[12px]">{r.sku}</span>
                  </span>
                  <span className="hidden sm:block">{r.size ?? "–"}</span>
                  <span className="hidden sm:block">{r.qty} st</span>
                  <span className="hidden sm:block">{r.pris === null ? "–" : kr(r.pris)}</span>
                  <span className="text-right font-semibold">
                    <span className="m-dam mr-2 sm:hidden">
                      {r.size} · {r.qty} st
                    </span>
                    {r.pris === null ? "–" : kr(r.pris * r.qty)}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="m-uppgifter border-t border-[var(--m-line)] px-6 pb-2">
              <div className="border-t-0">
                <dt>Netto</dt>
                <dd className="text-right font-semibold">{kr(o.netto)}</dd>
              </div>
              <div>
                <dt>Moms 25 %</dt>
                <dd className="text-right">{kr(moms)}</dd>
              </div>
              <div>
                <dt>Totalt</dt>
                <dd className="text-right text-[18px] font-extrabold">{kr(o.netto + moms)}</dd>
              </div>
            </dl>
            {o.prisSaknas ? <p className="m-dam px-6 pb-4">Priset för en eller flera produkter sätts av New Wave.</p> : null}
          </Kort>
          <Kort rubrik="Händelser">
            <ul>
              {handelser.map((h) => (
                <li key={h.text} className="m-rad min-h-[48px] grid-cols-[130px_minmax(0,1fr)]">
                  <span className="m-dam">{tid(h.at)}</span>
                  <span>{h.text}</span>
                </li>
              ))}
            </ul>
          </Kort>
        </div>
        <aside className="grid gap-[14px]">
          <section className="m-kort grid gap-3 p-5">
            <p className="m-oga-utan">Nästa steg</p>
            <OrderKnappar
              id={o.id}
              sida={sida}
              godkann={personal && o.status === "att_godkanna"}
              skicka={personal && o.status === "bekraftad"}
              avbryt={kanAvbryta}
              andra={o.status === "utkast" && (personal || egen) ? andraVag : undefined}
            />
            {o.status === "bekraftad" ? <p className="m-dam">Går till New Waves orderflöde vid nästa körning.</p> : null}
          </section>
          <section className="m-kort px-5 pb-3 pt-4">
            <dl className="m-uppgifter">
              <div className="border-t-0">
                <dt>Klubb</dt>
                <dd>{o.clubName}</dd>
              </div>
              <div>
                <dt>Leverans</dt>
                <dd>{[o.leverans.namn, o.leverans.foretag, o.leverans.adress, [o.leverans.postnr, o.leverans.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"}</dd>
              </div>
              {o.leverans.kontakt || o.leverans.telefon || o.leverans.epost ? (
                <div>
                  <dt>Kontakt</dt>
                  <dd>{[o.leverans.kontakt, o.leverans.telefon, o.leverans.epost].filter(Boolean).join(" · ")}</dd>
                </div>
              ) : null}
              {o.referens ? (
                <div>
                  <dt>Referens</dt>
                  <dd>{o.referens}</dd>
                </div>
              ) : null}
              {o.notering ? (
                <div>
                  <dt>Meddelande</dt>
                  <dd>{o.notering}</dd>
                </div>
              ) : null}
              <div>
                <dt>Kanal</dt>
                <dd>{o.kanal === "personal" ? "Personal" : o.kanal === "klubb" ? "Klubbportalen" : "Partner"}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
