"use client";

import Link from "next/link";
import { useState } from "react";
import { addLine, useClubCart } from "@/components/newwave/clubshop/cart";
import { kr, MAX_QTY } from "@/components/newwave/clubshop/pricing";
import type { BuyItem } from "@/components/newwave/clubshop/ShopParts";
import { track } from "@/components/newwave/clubshop/track";
import type { Namnfalt } from "@/lib/namn/installning";
import { TEXT_TAK } from "@/lib/halsduk/text";
import { NAMN_MAX_TECKEN, personligText } from "@/lib/namn/regler";
import { incomingText, type SizeStock } from "@/lib/poc/hub/stock-rules";

/** Barnstorlekarna är längder (120/130); 3XL och uppåt börjar också med en siffra men är vuxenstorlekar. */
const KIDS = /^\d(?!XL)/i;

/** Vad det finns kvar av storleken, i kundens ord; inget när det finns gott om den. */
function sizeNote(s: SizeStock | undefined, oneSize: boolean) {
  if (!s || s.state === "obegränsat" || s.state === "i lager") return null;
  const where = oneSize ? "" : ` i storlek ${s.size}`;
  if (s.state === "slut") return `Slut${where} just nu.${incomingText(s) ? ` ${incomingText(s)}` : ""}`;
  return `Bara ${s.available} kvar${where}.`;
}

/**
 * Köprutan för Crafts klubbprodukter: storlek och antal efter lagret i New Waves hubb. En storlek som är slut syns men
 * går inte att välja; "få kvar" när det är lite; "tillfälligt slut" när allt är slut. En produkt som inte säljs längre
 * går inte att lägga i korgen. Kassan prövar lagret igen när ordern läggs.
 */
/** Namnet som det stickas: versaler, bara bokstäver, mellanslag och bindestreck (samma regler som lib/poc/personlig.ts). */
const NAMN_MAX = 12;
const rensaNamn = (s: string) => s.toLocaleUpperCase("sv-SE").replace(/[^A-ZÅÄÖÆØÜÉ -]/g, "").replace(/\s+/g, " ").slice(0, NAMN_MAX);

/** `personlig`: halsduken kan få kundens namn och nummer, eller en egen text på en eller två rader (stick on demand), och `plagg` är fälten som plagget har (tryckt namn och nummer). */
export function ClubBuyBox({ clubId, item, sizes, sellable, checkout, personlig: halsduk = false, plagg }: { clubId: string; item: BuyItem; sizes: SizeStock[]; sellable: boolean; checkout: string; personlig?: boolean; plagg?: Namnfalt }) {
  const personlig = halsduk || Boolean(plagg);
  const tak = plagg ? NAMN_MAX_TECKEN : NAMN_MAX;
  const rensa = (s: string) => (plagg ? (plagg.somSkrivet ? s : s.toLocaleUpperCase("sv-SE")).replace(/[^\p{L}\p{M} .'’-]/gu, "").replace(/\s+/g, " ").slice(0, NAMN_MAX_TECKEN) : rensaNamn(s));
  const [namn, setNamn] = useState("");
  const [nummer, setNummer] = useState("");
  // Halsdukens baksida: ett namn med nummer, eller kundens egna rader. Hur lång texten får vara säger stickeriets kontroll.
  const [egenText, setEgenText] = useState(false);
  const [rader, setRader] = useState(["", ""]);
  const text = halsduk && egenText ? rader.map((r) => r.trim()).filter(Boolean).join("\n") : "";
  const [forhand, setForhand] = useState<{ url?: string; fel?: string; laddar?: boolean } | null>(null);
  const egen: { namn: string; nummer?: string; text?: string } | undefined = halsduk && egenText ? (text ? { namn: "", text: text.toLocaleUpperCase("sv-SE") } : undefined) : plagg ? (namn.trim() || nummer ? { namn: namn.trim(), ...(nummer ? { nummer } : {}) } : undefined) : personlig && namn.trim().length >= 2 ? { namn: namn.trim(), ...(nummer ? { nummer } : {}) } : undefined;
  /** Visar förhandsbilden. Falskt när namnet inte går att trycka; att bilden inte går att visa just nu är inget fel på namnet. */
  const visa = async (): Promise<boolean> => {
    if (!egen) {
      setForhand({ fel: plagg ? (plagg.namn ? "Skriv ett namn." : "Skriv ett nummer.") : egenText ? "Skriv en text." : "Skriv ett namn på minst två bokstäver." });
      return false;
    }
    setForhand({ laddar: true });
    const res = await fetch(`${plagg ? "/api/v1/namn/bild" : "/api/v1/halsduk/personlig"}?${new URLSearchParams({ cp: item.clubProductId ?? "", ...(egen.text ? { text: egen.text } : { namn: egen.namn, nummer: egen.nummer ?? "" }) })}`).catch(() => null);
    if (!res?.ok) {
      setForhand({ fel: ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Förhandsbilden gick inte att visa." });
      return res?.status !== 400 && res?.status !== 404;
    }
    setForhand({ url: URL.createObjectURL(await res.blob()) });
    return true;
  };
  const [cart, update] = useClubCart(clubId);
  const oneSize = sizes.length <= 1;
  const open = sizes.filter((s) => s.state !== "slut");
  const [size, setSize] = useState(oneSize && open.length ? sizes[0].size : "");
  const [qty, setQty] = useState(1);
  const [error, setError] = useState("");
  const [added, setAdded] = useState(false);
  const chosen = sizes.find((s) => s.size === size);
  const inCart = cart.lines.filter((l) => l.item === item.id && l.size === size).reduce((n, l) => n + l.qty, 0);
  const max = Math.max(0, Math.min(MAX_QTY, chosen?.available ?? MAX_QTY) - inCart);
  const soldOut = sizes.length > 0 && !open.length;
  const soonest = soldOut ? sizes.filter((s) => s.incoming && s.eta).sort((a, b) => (a.eta! < b.eta! ? -1 : 1))[0] ?? sizes.find((s) => s.incoming) : undefined;
  const groups = [
    { label: "Barn", list: sizes.filter((s) => KIDS.test(s.size)) },
    { label: sizes.some((s) => KIDS.test(s.size)) ? "Vuxen" : "", list: sizes.filter((s) => !KIDS.test(s.size)) },
  ].filter((g) => g.list.length);

  if (!sellable) {
    return (
      <div className="mt-6 rounded-2xl bg-[#F3F2EF] p-4 text-[14.5px]">
        <p className="font-semibold">Säljs inte längre</p>
        <p className="mt-1 text-[#4A4740]">Den här produkten finns inte kvar i sortimentet. Titta gärna på resten av klubbens kollektion.</p>
      </div>
    );
  }

  const add = async () => {
    if (!size) return setError("Välj en storlek.");
    if (chosen?.state === "slut") return setError("Storleken är slut. Välj en annan.");
    if (max <= 0) return setError(inCart ? "Du har redan alla som finns kvar i varukorgen." : "Storleken är slut. Välj en annan.");
    // Namnet på plagget prövas innan det läggs i korgen: ett som inte går att trycka syns här och inte först i kassan.
    // Går bilden inte att visa just nu köps plagget ändå; kassan prövar namnet igen när ordern läggs.
    // Den egna texten på halsduken på samma sätt: kunden ser sin halsduk innan den ligger i korgen.
    if ((plagg || egen?.text) && egen && !forhand?.url && !(await visa())) return;
    const n = Math.min(qty, max);
    setError("");
    update((c) => addLine(c, { item: item.id, name: item.name, image: item.image, href: item.href, priceSek: item.priceSek, size, qty: n, clubProductId: item.clubProductId, ...(egen ? { personlig: egen } : {}) }));
    setQty(1);
    setAdded(true);
    track(clubId, { type: "cart", item: item.id });
  };

  const note = sizeNote(chosen, oneSize);
  return (
    <div className="mt-6">
      {!oneSize ? (
        <fieldset>
          <legend className="text-[14px] font-semibold">Storlek</legend>
          {groups.map((g) => (
            <div key={g.label || "alla"} className="mt-2">
              {g.label ? <p className="mb-1.5 text-[12.5px] text-[#6F6B63]">{g.label}</p> : null}
              <div className="flex flex-wrap gap-2">
                {g.list.map((s) => {
                  const out = s.state === "slut";
                  const few = s.state === "få kvar";
                  return (
                    <button
                      key={s.size}
                      type="button"
                      disabled={out}
                      aria-pressed={size === s.size}
                      aria-label={out ? `${s.size}, slut` : few ? `${s.size}, få kvar` : s.size}
                      title={out ? "Slut just nu" : few ? `Bara ${s.available} kvar` : undefined}
                      onClick={() => {
                        setSize(s.size);
                        setQty(1);
                        setAdded(false);
                        setError("");
                      }}
                      className={`relative h-11 min-w-12 rounded-xl border px-3 text-[14px] font-medium transition ${
                        out ? "cursor-not-allowed border-dashed border-[#DCDAD4] text-[#B5B1A8] line-through" : size === s.size ? "border-[var(--shop)] bg-[var(--shop)] text-[var(--shop-on)]" : "border-[#DCDAD4] hover:border-[#111]"
                      }`}
                    >
                      {s.size}
                      {few ? <span aria-hidden className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#E08A00]" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {sizes.some((s) => s.state === "få kvar") && !soldOut ? (
            <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-[#6F6B63]">
              <span aria-hidden className="h-2 w-2 rounded-full bg-[#E08A00]" /> Få kvar
            </p>
          ) : null}
        </fieldset>
      ) : (
        <p className="text-[14px] text-[#6F6B63]">One size – passar de flesta.</p>
      )}

      {personlig && !soldOut ? (
        <fieldset className="mt-5">
          <legend className="text-[14px] font-semibold">{plagg ? (plagg.namn ? (plagg.nummer ? "Namn och nummer" : "Namn") : "Nummer") : egenText ? "Egen text" : "Eget namn"}</legend>
          {halsduk ? (
            <div className="mt-2 flex gap-2">
              {[false, true].map((t) => (
                <button key={String(t)} type="button" aria-pressed={egenText === t} onClick={() => (setEgenText(t), setForhand(null))} className={`h-9 rounded-full border px-4 text-[13.5px] font-semibold transition ${egenText === t ? "border-[var(--shop)] bg-[var(--shop)] text-[var(--shop-on)]" : "border-[#DCDAD4] hover:border-[#111]"}`}>
                  {t ? "Egen text" : "Namn"}
                </button>
              ))}
            </div>
          ) : null}
          <div className={`mt-2 flex gap-2 ${egenText ? "flex-wrap" : ""}`}>
            {halsduk && egenText ? rader.map((r, i) => (
              <input
                key={i}
                value={r}
                onChange={(e) => (setRader((f) => f.map((x, j) => (j === i ? e.target.value : x))), setForhand(null))}
                placeholder={i ? "Rad 2" : "Rad 1"}
                aria-label={i ? "Egen text, rad 2" : "Egen text, rad 1"}
                maxLength={TEXT_TAK}
                className="h-11 w-full min-w-0 rounded-xl border border-[#DCDAD4] px-3 text-[15px] font-semibold uppercase tracking-wide outline-none placeholder:normal-case focus:border-[#111]"
              />
            )) : null}
            {!egenText && (!plagg || plagg.namn) ? <input
              value={namn}
              onChange={(e) => (setNamn(rensa(e.target.value)), setForhand(null))}
              placeholder={plagg?.somSkrivet ? "Namn" : "NAMN"}
              aria-label={plagg ? "Namn på plagget" : "Namn på halsduken"}
              maxLength={tak}
              className={`h-11 min-w-0 flex-1 rounded-xl border border-[#DCDAD4] px-3 text-[15px] font-semibold ${plagg?.somSkrivet ? "" : "uppercase"} tracking-wide outline-none focus:border-[#111]`}
            /> : null}
            {!egenText && (!plagg || plagg.nummer) ? <input
              value={nummer}
              onChange={(e) => (setNummer(e.target.value.replace(/\D/g, "").slice(0, 2)), setForhand(null))}
              placeholder="Nr"
              inputMode="numeric"
              aria-label="Nummer"
              className="h-11 w-16 rounded-xl border border-[#DCDAD4] px-3 text-center text-[15px] font-semibold outline-none focus:border-[#111]"
            /> : null}
            <button type="button" onClick={visa} disabled={forhand?.laddar} className="h-11 whitespace-nowrap rounded-full border border-[#DCDAD4] px-4 text-[14px] font-semibold hover:border-[#111]">
              {forhand?.laddar ? (plagg ? "Visar…" : "Stickar…") : "Visa"}
            </button>
          </div>
          {plagg ? null : <p className="mt-1.5 text-[12.5px] text-[#6F6B63]">Stickas på baksidan.{egenText ? "" : ` Högst ${NAMN_MAX} bokstäver.`}</p>}
          {forhand?.fel ? <p className="mt-2 text-[13.5px] text-[#B42318]">{forhand.fel}</p> : null}
          {/* eslint-disable-next-line @next/next/no-img-element -- förhandsbilden stickas av servern */}
          {forhand?.url ? <img src={forhand.url} alt={`${plagg ? "Plagget" : "Halsduken"} med ${personligText(egen) || "namnet"}`} className="mt-3 w-full rounded-xl" /> : null}
        </fieldset>
      ) : null}

      {soldOut ? (
        <div role="status" className="mt-5 rounded-2xl bg-[#F3F2EF] p-4 text-[14.5px]">
          <p className="font-semibold">Tillfälligt slut</p>
          <p className="mt-0.5 text-[#4A4740]">{(soonest && incomingText(soonest)) || "Vi fyller på så snart vi kan."}</p>
        </div>
      ) : (
        <>
          {note ? <p className={`mt-3 text-[13.5px] font-medium ${chosen?.state === "slut" ? "text-[#B42318]" : "text-[#8A4B00]"}`}>{note}</p> : null}
          <div className="mt-5 flex items-center gap-3">
            <div className="flex h-12 items-center rounded-full border border-[#DCDAD4]">
              <button type="button" aria-label="Färre" onClick={() => setQty((q) => Math.max(1, q - 1))} className="h-12 w-11 text-[18px]">
                −
              </button>
              <span aria-live="polite" className="w-6 text-center text-[15px] font-semibold">
                {qty}
              </span>
              <button type="button" aria-label="Fler" disabled={size !== "" && qty >= max} onClick={() => setQty((q) => Math.min(size ? Math.max(1, max) : MAX_QTY, q + 1))} className="h-12 w-11 text-[18px] disabled:text-[#C9C6BF]">
                +
              </button>
            </div>
            <button type="button" onClick={add} className="h-12 flex-1 whitespace-nowrap rounded-full bg-[var(--shop)] px-5 text-[15px] font-semibold text-[var(--shop-on)] transition hover:opacity-90">
              <span className="sm:hidden">Lägg i korgen</span>
              <span className="hidden sm:inline">Lägg i varukorgen</span> · {kr(item.priceSek * qty)}
            </button>
          </div>
        </>
      )}
      {error ? <p className="mt-2 text-[13.5px] text-[#B42318]">{error}</p> : null}
      {added ? (
        <p role="status" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[var(--shop-bg)] px-4 py-3 text-[14px]">
          <span className="font-medium">Ligger i varukorgen.</span>
          <Link href={checkout} className="font-semibold underline underline-offset-4">
            Till kassan →
          </Link>
        </p>
      ) : null}
    </div>
  );
}
