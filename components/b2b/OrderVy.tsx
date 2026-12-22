import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { beloppen, kr, krPris } from "@/lib/b2b/belopp";
import { flodetInstallt } from "@/lib/b2b/flode";
import type { OrderHandelse } from "@/lib/b2b/handelser";
import { B2B_STATUS_NAMN, type B2bOrder, type B2bStatus, KANAL_NAMN, MOMS } from "@/lib/b2b/order";
import { baraEgna, plaggText, tryckText } from "@/lib/b2b/plagg";
import { personligText } from "@/lib/namn/regler";
import { OrderKnappar } from "./OrderKnappar";
import { harSteg } from "./steg";

export const STATUS_MARKE: Record<B2bStatus, string> = { utkast: "m-gra", att_godkanna: "m-gul", nekad: "m-orange", bekraftad: "m-bla", skickad: "m-gron", behandlas: "m-gron", pa_vag: "m-gron", avvikelse: "m-rod", levererad: "m-gron", avbruten: "m-gra" };

const tid = (iso?: string) => (iso ? new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" }) : "");

const HANDELSE: Record<OrderHandelse["status"], string> = { ...B2B_STATUS_NAMN, skapad: "Skapad", utkast: "Skapad", att_godkanna: "Bekräftad, väntar på godkännande", nekad: "Tillbaka för rättning", skickad: "Skickad till New Wave", besked: "Besked" };

/** Händelserna, nyast först. Ordrar från före händelseloggen får dem ur orderns tider. */
function handelserna(o: B2bOrder, loggade: OrderHandelse[]) {
  const finns = (s: OrderHandelse["status"]) => loggade.some((h) => h.status === s);
  const namn = { ...HANDELSE, ...(baraEgna(o) ? { skickad: B2B_STATUS_NAMN.skickad } : {}) };
  const ut = loggade.map((h) => ({ at: h.at, text: [h.status === "bekraftad" && h.text === "Godkänd" ? "Godkänd" : namn[h.status], h.status === "bekraftad" && h.text === "Godkänd" ? null : h.text].filter(Boolean).join(" · "), av: h.kalla === "flode" ? "New Wave" : h.av }));
  if (!finns("skapad")) ut.push({ at: o.createdAt, text: "Skapad", av: undefined });
  if (o.bekraftadAt && !finns("bekraftad") && !finns("att_godkanna")) ut.push({ at: o.bekraftadAt, text: "Bekräftad", av: undefined });
  if (o.godkandAt && !loggade.some((h) => h.text === "Godkänd")) ut.push({ at: o.godkandAt, text: "Godkänd", av: undefined });
  if (o.skickadAt && !loggade.some((h) => ["skickad", "behandlas", "pa_vag", "levererad"].includes(h.status))) ut.push({ at: o.skickadAt, text: `${namn.skickad}${o.externRef ? ` · ${o.externRef}` : ""}`, av: undefined });
  return ut.sort((a, b) => b.at.localeCompare(a.at));
}

/** Vad den som tittar får göra med ordern. `personal`: i Crafts dashboard; `andra` och `avbryt` avgörs av sidan. */
export type OrderFar = { personal: boolean; godkanna: boolean; order: boolean; priser: boolean; andra: boolean; avbryt: boolean };

/** En beställning (krav 11, 15): raderna med plagget och trycket, summorna, leveransen, händelserna och knapparna som passar läget och personen. */
export function OrderVy({ o, handelser, tillbaka, sida, far, andraVag }: { o: B2bOrder; handelser: OrderHandelse[]; tillbaka: { href: string; namn: string }; sida: string; far: OrderFar; andraVag: string }) {
  const belopp = beloppen(o.netto, o.netto * MOMS, o.prisSaknas, !o.rader.some((r) => r.pris === null && !r.plagg.egen));
  const kolumner = far.priser ? "sm:grid-cols-[minmax(0,1fr)_70px_60px_90px_100px]" : "sm:grid-cols-[minmax(0,1fr)_70px_60px]";
  const { transportor, nummer, lank } = o.sparning;
  const spar = [transportor, nummer].filter(Boolean).join(" ");
  // Egna produkter går inte till New Wave (lib/b2b/flode.ts): personalen lämnar dem själv till den som tillverkar.
  const egna = o.rader.filter((r) => r.plagg.egen).length;
  const tillNw = !baraEgna(o);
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
        <a href={`/api/v1/b2b/ordrar/${o.id}/excel`} className="m-knapp-tyst" download>
          Excel
        </a>
        {far.personal && o.rader.some((r) => r.personlig) ? (
          <a href={`/api/v1/b2b/ordrar/${o.id}/tryckfiler`} className="m-knapp-tyst" download>
            {o.rader.every((r) => !r.personlig || r.plagg.tryck?.metod === "Stickat") ? "Namn, stickfiler" : "Namn, tryckfiler"}
          </a>
        ) : null}
      </Sidhuvud>
      {/* I mobilen står nästa steg direkt efter raderna, och händelserna sist. */}
      <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
        <div className="grid min-w-0 gap-[14px]">
          {o.avvikelse ? <p className="m-kort px-6 py-4 font-semibold text-[var(--m-danger)]">{o.avvikelse}</p> : null}
          <Kort rubrik="Rader" slut={<span className="m-dam">{o.rader.reduce((s, r) => s + r.qty, 0)} st</span>}>
            <div className={`m-rad m-th hidden sm:grid ${kolumner}`}>
              <span>Produkt</span>
              <span>Storlek</span>
              <span>Antal</span>
              {far.priser ? (
                <>
                  <span>À-pris</span>
                  <span className="text-right">Summa</span>
                </>
              ) : null}
            </div>
            <ul>
              {o.rader.map((r, i) => {
                // Lagets rader på samma plagg: plagget står en gång, sedan en person per rad.
                const forra = o.rader[i - 1];
                const lag = Boolean(r.personlig && forra?.personlig && forra.clubProductId === r.clubProductId);
                return (
                <li key={i} className={`m-rad min-h-[56px] grid-cols-[minmax(0,1fr)_auto] py-3 ${kolumner}`}>
                  <span className="min-w-0">
                    {lag ? null : <span className="block font-semibold">{r.title}</span>}
                    {r.personlig ? <span className="block font-semibold text-[var(--m-accent)]">{personligText(r.personlig)}</span> : null}
                    <span className="m-dam block font-[family-name:var(--m-mono)] text-[12px]">{plaggText(r.plagg, r.sku)}</span>
                    {!lag && tryckText(r.plagg) ? <span className="m-dam block text-[12.5px]">{tryckText(r.plagg)}</span> : null}
                    {far.personal && r.plagg.egen ? (
                      <a href={`/api/v1/craft/egna/underlag/${encodeURIComponent(r.clubProductId)}`} className="m-lank text-[12.5px]" download>
                        Produktionsfiler
                      </a>
                    ) : null}
                    {r.saknas ? <span className="m-fel block text-[12.5px]">{r.saknas} st restnoteras</span> : null}
                  </span>
                  <span className="hidden sm:block">{r.size ?? "–"}</span>
                  <span className="hidden sm:block">{r.qty} st</span>
                  {far.priser ? <span className="hidden sm:block">{r.pris === null ? "–" : krPris(r.pris)}</span> : null}
                  <span className={`text-right font-semibold ${far.priser ? "" : "sm:hidden"}`}>
                    <span className="m-dam block sm:hidden">
                      {r.size} · {r.qty} st
                    </span>
                    {far.priser ? (r.pris === null ? "–" : kr(r.pris * r.qty)) : null}
                  </span>
                </li>
                );
              })}
            </ul>
            {far.priser ? (
              <dl className="m-uppgifter border-t border-[var(--m-line)] px-6 pb-2">
                <div className="border-t-0">
                  <dt>Netto</dt>
                  <dd className="text-right font-semibold">{belopp.netto}</dd>
                </div>
                <div>
                  <dt>Moms 25 %</dt>
                  <dd className="text-right">{belopp.moms}</dd>
                </div>
                <div>
                  <dt>Totalt</dt>
                  <dd className="text-right text-[18px] font-extrabold">{belopp.totalt}</dd>
                </div>
              </dl>
            ) : null}
          </Kort>
        </div>
        <aside className="grid gap-[14px] lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {harSteg(o.status, far) || o.status === "att_godkanna" ? (
            <section className="m-kort grid gap-3 p-5">
              <p className="m-oga-utan">Nästa steg</p>
              <OrderKnappar id={o.id} sida={sida} status={o.status} far={far} andraVag={andraVag} sparning={o.sparning} referens={o.externRef} tillNw={tillNw} />
              {o.status === "bekraftad" && far.personal && tillNw ? <p className="m-dam">{flodetInstallt() ? "Skickas till New Wave inom en minut." : "Väntar: New Waves orderflöde är inte kopplat än."}</p> : null}
              {egna && far.personal && (tillNw ? !["nekad", "avbruten", "levererad"].includes(o.status) : ["utkast", "bekraftad", "avvikelse"].includes(o.status)) ? <p className="m-dam">{tillNw ? `${egna === 1 ? "En rad är en egen produkt" : `${egna} rader är egna produkter`} och skickas inte till New Wave.` : "Egna produkter skickas inte till New Wave. Hämta produktionsfilerna i raderna och ändra läget när ordern är lämnad till produktion."}</p> : null}
              {o.status === "att_godkanna" && !far.godkanna ? <p className="m-dam">Väntar på godkännande.</p> : null}
            </section>
          ) : null}
          <section className="m-kort px-5 pb-3 pt-4">
            <dl className="m-uppgifter">
              {spar || lank ? (
                <div className="border-t-0">
                  <dt>Spårning</dt>
                  <dd>
                    {lank ? (
                      <a href={lank} target="_blank" rel="noopener noreferrer" className="m-lank underline">
                        {spar || "Följ paketet"}
                      </a>
                    ) : (
                      spar
                    )}
                  </dd>
                </div>
              ) : null}
              <div className={spar || lank ? "" : "border-t-0"}>
                <dt>Klubb</dt>
                <dd>{o.clubName}</dd>
              </div>
              {o.kund ? (
                <div>
                  <dt>Kund</dt>
                  <dd>{o.kund}</dd>
                </div>
              ) : null}
              <div>
                <dt>Leverans</dt>
                <dd>{[o.leverans.namn, o.leverans.foretag, o.leverans.adress, [o.leverans.postnr, o.leverans.ort].filter(Boolean).join(" ").replace(/ /g, "\u00a0")].filter(Boolean).join(", ") || "–"}</dd>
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
                <dd>{KANAL_NAMN[o.kanal] ?? o.kanal}</dd>
              </div>
            </dl>
          </section>
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <Kort rubrik="Händelser">
            <ul>
              {handelserna(o, handelser).map((h, i) => (
                <li key={i} className="m-rad min-h-[48px] grid-cols-[130px_minmax(0,1fr)]">
                  <span className="m-dam">{tid(h.at)}</span>
                  <span className="min-w-0">
                    {h.text}
                    {h.av ? <span className="m-dam"> · {h.av}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </Kort>
        </div>
      </div>
    </div>
  );
}
