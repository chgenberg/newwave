import { Radera } from "@/components/newwave/Radera";
import type { Metadata } from "next";
import Link from "next/link";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { entraFinns } from "@/lib/konto/entra";
import { klubbarMedSortiment } from "@/lib/b2b/order";
import { klubbarnasNamn } from "@/lib/konto/klubbsok";
import { kunder as hamtaKunder, KUNDTYP_NAMN } from "@/lib/konto/kund";
import { anvandarensKlubbar, bolagetsAnvandare, entraRoller, senasteHandelser } from "@/lib/konto/repo";
import { arKlubbsparr, harRatt, justerbara, ROLL_BESKRIVNING, ROLL_NAMN, ROLLER, rollensRatt } from "@/lib/konto/roller";
import { kravBehorighet } from "@/lib/konto/session";
import { anmalningar, ANMALAN_SIDOR, egenAiKontakt, markningFor } from "@/lib/ai/bolag";
import { AI_FUNKTIONER, type AiFunktion, aiLage } from "@/lib/ai/lage";
import { AiBrytare, AnmalanKlar, EntraNy, Markning, EntraTaBort, Inbjudan, KlubbVal, KundRuta, Rattigheter, RollVal, TaBort } from "./Delar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Användare · Next Wave" };

const SIDA = "/newwave/craft/anvandare";

const datum = (iso: string | Date | null) =>
  iso ? new Date(iso).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" }) : "–";

const HANDELSE: Record<string, string> = {
  inloggning: "loggade in",
  utloggning: "loggade ut",
  inloggningslank: "bad om en inloggningslänk",
  inbjudan: "bjöd in en användare",
  roll: "ändrade en roll",
  borttagen: "tog bort en användare",
  bolag: "bytte till",
  entra: "kopplade en roll från Microsoft",
  "entra-borttagen": "tog bort en koppling från Microsoft",
  klubbar: "kopplade klubbar till en användare",
  forsta_admin: "blev bolagets första administratör",
  rattighet: "ändrade en rättighet",
  kund: "sparade en kund",
  "kund-borttagen": "tog bort en kund",
  "kund-anvandare": "ändrade en användares företag",
  prislista: "ändrade prislistan",
  kundpriser: "sparade en kundprislista",
  "kundpriser-borttagna": "tog bort en kundprislista",
  villkor: "ändrade villkoren",
  "bolagets-klubbar": "ändrade bolagets klubbar",
  "bolagets-produkter": "ändrade bolagets produkter",
  "egen-ny": "lade in en egen produkt",
  "egen-andrad": "ändrade en egen produkt",
  "egen-dold": "dolde en egen produkt",
  "egen-visad": "visade en egen produkt igen",
  "egen-borttagen": "tog bort en egen produkt",
  "kategori-ny": "lade till en produktkategori",
  "kategori-borttagen": "tog bort en produktkategori",
  teknikregel: "ändrade en tekniks regler",
  "teknikregel-aterstalld": "återställde en tekniks regler",
  "bolagets-publicering": "ändrade vart bolaget publicerar",
  ai_pa: "slog på AI",
  ai_av: "stängde av AI",
  kanal_ny: "lade till en försäljningskanal",
  kanal_andrad: "ändrade en försäljningskanal",
  kanal_borttagen: "tog bort en försäljningskanal",
  kanal_nyckel: "gjorde en ny nyckel till en försäljningskanal",
  nwg_tillval: "ändrade vad som skickas till New Wave",
  export: "startade en export",
  radering: "raderade material",
  ai_markning: "ändrade AI-märkningen",
  ai_kontakt: "ändrade adressen för frågor om AI",
};

const KOLUMNER = "sm:grid-cols-[minmax(0,1fr)_180px_130px_36px] lg:grid-cols-[minmax(0,1fr)_380px_120px_36px]";

export default async function Anvandare() {
  const inne = await kravBehorighet("anvandare", SIDA);
  const [alla, kopplingar, handelser, ai, markning, kontakt, anmalda] = await Promise.all([bolagetsAnvandare(inne.company.id), entraRoller(), senasteHandelser(inne.company.id, 20), aiLage(), markningFor(inne.company.id), egenAiKontakt(inne.company.id), anmalningar(inne.company.id)]);
  const egna = kopplingar.filter((k) => k.companyId === inne.company.id);
  const namn = new Map(alla.map((u) => [u.id, u.name || u.email]));
  // Säljare, partner och klubbanvändare når bara sina klubbar: de egna, eller företagets när de hör till en kund.
  const kunder = await hamtaKunder(inne.company.id);
  const foretag = new Map(kunder.flatMap((k) => k.anvandare.map((u) => [u, k] as const)));
  const egnaKlubbar = new Map(await Promise.all(alla.filter((u) => arKlubbsparr(u.role) && !foretag.has(u.id)).map(async (u) => [u.id, await anvandarensKlubbar(u.id, inne.company.id)] as const)));
  const forslag = egnaKlubbar.size ? (await klubbarMedSortiment(inne.company.id)).map((k) => ({ id: k.id, namn: k.namn, ort: "" })) : [];
  const klubb = await klubbarnasNamn(inne.company.id, [...[...egnaKlubbar.values()].flat(), ...kunder.flatMap((k) => k.klubbar)]);
  const namngivna = (ids: string[]) => ids.map((id) => klubb.get(id)!);
  const kundval = kunder.map((k) => ({ id: k.id, namn: k.namn, typ: k.typ }));
  const personer = alla.map((u) => ({ id: u.id, namn: u.name || u.email, roll: u.role }));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="Användare">
        <Inbjudan kunder={kundval} />
      </Sidhuvud>

      <Kort rubrik="I bolaget" slut={<span className="m-antal">{alla.length}</span>}>
        <div className={`m-rad m-th hidden sm:grid ${KOLUMNER}`}>
          <span>Namn</span>
          <span>Roll</span>
          <span>Senast inne</span>
          <span />
        </div>
        <ul>
          {alla.map((u) => (
            <li key={u.id} className={`m-rad grid-cols-[minmax(0,1fr)_36px] gap-y-2.5 py-3 ${KOLUMNER}`}>
              <div className="col-start-1 row-start-1 min-w-0">
                <span className="block truncate font-semibold">{u.name || u.email}</span>
                {u.name ? <span className="m-dam block truncate">{u.email}</span> : null}
              </div>
              <div className="col-start-1 row-start-2 flex max-w-[260px] flex-wrap items-center gap-2 sm:col-start-2 lg:max-w-none sm:row-start-1">
                <RollVal anvandare={u.id} roll={u.role} lasning={u.source === "entra"} />
                {u.source === "entra" ? <span className="m-marke m-bla">Microsoft</span> : null}
                {foretag.has(u.id) ? <span className="m-marke max-w-full truncate">{foretag.get(u.id)!.namn}</span> : null}
                {egnaKlubbar.has(u.id) ? <KlubbVal anvandare={u.id} namn={u.name || u.email} valda={namngivna(egnaKlubbar.get(u.id)!)} forslag={forslag} /> : null}
                <Rattigheter
                  key={u.role}
                  anvandare={u.id}
                  namn={u.name || u.email}
                  roll={u.role}
                  pa={justerbara(u.role).filter((r) => harRatt(u.behorigheter, r))}
                  andrade={justerbara(u.role).filter((r) => harRatt(u.behorigheter, r) !== rollensRatt(u.role, r)).length}
                  kunder={kundval}
                  kund={foretag.get(u.id)?.id}
                />
                {u.status === "avstangd" ? <span className="m-marke m-rod">Avstängd</span> : null}
              </div>
              <span className="m-dam hidden sm:col-start-3 sm:row-start-1 sm:block">{datum(u.lastLoginAt)}</span>
              <span className="col-start-2 row-start-1 justify-self-end sm:col-start-4">{u.id === inne.user.id ? <span className="m-dam">Du</span> : <TaBort anvandare={u.id} epost={u.email} />}</span>
            </li>
          ))}
        </ul>
      </Kort>

      <Kort rubrik="Kunder" slut={<KundRuta personer={personer} />}>
        {kunder.length ? (
          <ul>
            {kunder.map((k) => (
              <li key={k.id} className="m-rad grid-cols-[minmax(0,1fr)_auto]">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{k.namn}</span>
                  <span className="m-dam block truncate">
                    {KUNDTYP_NAMN[k.typ]} · {k.klubbar.length === 1 ? namngivna(k.klubbar)[0].namn : `${k.klubbar.length} klubbar`} · {k.anvandare.length} användare
                  </span>
                </span>
                <KundRuta kund={{ id: k.id, typ: k.typ, namn: k.namn, klubbar: namngivna(k.klubbar), anvandare: k.anvandare }} personer={personer} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inga kunder än.</p>
        )}
      </Kort>

      <div className="grid gap-[14px] lg:grid-cols-2">
        <Kort rubrik="Roller">
          <ul>
            {ROLLER.map((r) => (
              <li key={r} className="m-rad grid-cols-[110px_minmax(0,1fr)]">
                <span className="font-semibold">{ROLL_NAMN[r]}</span>
                <span className="m-dam">{ROLL_BESKRIVNING[r]}</span>
              </li>
            ))}
          </ul>
        </Kort>

        <Kort rubrik="Microsoft Entra" slut={entraFinns() ? <span className="m-marke m-gron">Påslagen</span> : <span className="m-marke">Inte påslagen</span>}>
          <ul>
            {egna.map((k) => (
              <li key={k.value} className="m-rad grid-cols-[minmax(0,1fr)_auto_36px]">
                <span className="truncate font-mono text-[13px]">{k.value}</span>
                <span className="m-dam">{ROLL_NAMN[k.role]}</span>
                <EntraTaBort varde={k.value} />
              </li>
            ))}
          </ul>
          <div className="border-t border-[var(--m-line)] px-6 py-5">
            <EntraNy />
          </div>
        </Kort>
      </div>

      <Kort rubrik="AI" slut={ai.pa ? <span className="m-marke m-gron">Påslagen</span> : <span className="m-marke m-rod">Avstängd</span>}>
        <div className="m-rad grid-cols-[minmax(0,1fr)_auto]">
          <span className="min-w-0">
            <span className="block font-semibold">AI-modeller på plattformen</span>
            <span className="m-dam block truncate">{ai.iMiljon ? "Avstängd i serverns inställningar (AI=av)" : ai.andradAt ? `Ändrad ${datum(ai.andradAt)} av ${ai.andradAv ?? "okänd"}` : "Bildmallarna använder aldrig AI"}</span>
          </span>
          <AiBrytare pa={ai.pa} last={ai.iMiljon} />
        </div>
        <ul>
          {(Object.keys(AI_FUNKTIONER) as AiFunktion[]).map((f) => (
            <li key={f} className="m-rad min-h-[52px] grid-cols-[minmax(0,1fr)_auto] pl-10">
              <span className="truncate">{AI_FUNKTIONER[f]}</span>
              <AiBrytare pa={ai.funktioner[f]} last={ai.iMiljon || !ai.pa} funktion={f} etikett={AI_FUNKTIONER[f]} />
            </li>
          ))}
        </ul>
        <Markning text={markning.text} ikon={markning.ikon} placering={markning.placering} kontakt={kontakt ?? ""} standard={process.env.AI_KONTAKT?.trim() ?? ""} />
      </Kort>

      {anmalda.length ? (
        <Kort rubrik="Anmält om AI" slut={<span className="m-antal">{anmalda.filter((a) => !a.klar).length}</span>}>
          <ul>
            {anmalda.map((a) => (
              <li key={a.id} className={`m-rad grid-cols-[minmax(0,1fr)_auto] py-3 ${a.klar ? "opacity-60" : ""}`}>
                <span className="min-w-0">
                  <span className="block whitespace-pre-wrap break-words">{a.meddelande}</span>
                  <span className="m-dam block break-words">
                    {[a.clubName, ANMALAN_SIDOR[a.sida], datum(a.at)].filter(Boolean).join(" · ")}
                    {a.epost ? (
                      <>
                        {" · "}
                        <a href={`mailto:${a.epost}`} className="m-lank">
                          {a.epost}
                        </a>
                      </>
                    ) : null}
                  </span>
                </span>
                <AnmalanKlar id={a.id} klar={a.klar} />
              </li>
            ))}
          </ul>
        </Kort>
      ) : null}

      <Kort rubrik="Export och radering">
        <div className="grid gap-3 border-t border-[var(--m-line)] px-6 py-5 min-[760px]:grid-cols-2 min-[760px]:items-start">
          <Link className="m-knapp-tyst m-bred" href="/newwave/craft/export">
            Exportera allt
          </Link>
          <a className="m-knapp-tyst m-bred" href="/api/v1/craft/handelser?format=csv" download>
            Ladda ner händelseloggen
          </a>
          <Radera omfang={{ typ: "material" }} etikett="Radera allt material" />
          <Radera omfang={{ typ: "allt" }} etikett="Radera allt i bolaget" bekrafta={inne.company.name} />
        </div>
      </Kort>

      <Kort rubrik="Händelser">
        {handelser.length ? (
          <ul>
            {handelser.map((h) => (
              <li key={h.id} className="m-rad min-h-[52px] grid-cols-[120px_minmax(0,1fr)]">
                <span className="m-dam">{datum(h.at)}</span>
                <span className="text-[14px]">
                  {h.email ?? "Okänd"} {HANDELSE[h.action] ?? h.action}
                  {h.action === "bolag" ? ` ${inne.company.name}` : ""}
                  {h.target && namn.has(h.target) && h.target !== h.user_id ? ` (${namn.get(h.target)})` : ""}
                  {h.target && /^(egen|kategori)-/.test(h.action) ? ` (${h.target})` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-tomt">Inga än.</p>
        )}
      </Kort>
    </div>
  );
}
