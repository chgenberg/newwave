import type { Metadata } from "next";
import { Info } from "@/components/poc/craft/Info";
import { entraFinns } from "@/lib/konto/entra";
import { bolagetsAnvandare, entraRoller, senasteHandelser } from "@/lib/konto/repo";
import { ROLL_BESKRIVNING, ROLL_NAMN, ROLLER } from "@/lib/konto/roller";
import { kravBehorighet } from "@/lib/konto/session";
import { EntraNy, EntraTaBort, Inbjudan, RollVal, TaBort } from "./Delar";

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
};

export default async function Anvandare() {
  const inne = await kravBehorighet("anvandare", SIDA);
  const [alla, kopplingar, handelser] = await Promise.all([bolagetsAnvandare(inne.company.id), entraRoller(), senasteHandelser(inne.company.id, 20)]);
  const egna = kopplingar.filter((k) => k.companyId === inne.company.id);
  const namn = new Map(alla.map((u) => [u.id, u.name || u.email]));

  return (
    <div className="nw-page">
      <div className="flex items-center gap-2.5">
        <h1 className="nw-club-heading text-[26px] leading-tight text-[var(--club)] sm:text-[30px]">Användare</h1>
        <Info label="Om användare">
          Alla som arbetar i {inne.company.name} i Next Wave, och vad deras roll får göra. Roller som kommer från Microsoft uppdateras vid varje inloggning och ändras i Entra, inte här.
        </Info>
      </div>
      <p className="mt-1.5 text-[14.5px] text-[var(--nw-muted)]">{inne.company.name}</p>

      <section className="mt-7">
        <h2 className="text-[15px] font-semibold">Bjud in</h2>
        <p className="mt-1 text-[13.5px] text-[var(--nw-muted)]">Personen får en länk som gäller i sju dagar, och loggar sedan in med sin e-post eller sitt Microsoft-konto.</p>
        <div className="mt-3">
          <Inbjudan />
        </div>
      </section>

      <section className="mt-9">
        <h2 className="text-[15px] font-semibold">{alla.length} användare</h2>
        <div className="mt-3 rounded-[var(--nw-radius)] border border-[var(--nw-line)]">
          <div className="hidden grid-cols-[1fr_190px_130px_88px] gap-4 border-b border-[var(--nw-line)] px-4 py-3 text-[12.5px] text-[var(--nw-muted)] sm:grid">
            <span>Namn</span>
            <span>Roll</span>
            <span>Senast inloggad</span>
            <span />
          </div>
          <ul className="divide-y divide-[var(--nw-line)]">
            {alla.map((u) => (
              <li key={u.id} className="grid gap-3 px-4 py-3.5 sm:grid-cols-[1fr_190px_130px_88px] sm:items-center sm:gap-4">
                <div className="min-w-0">
                  <span className="block truncate font-medium">{u.name || u.email}</span>
                  {u.name ? <span className="block truncate text-[13px] text-[var(--nw-muted)]">{u.email}</span> : null}
                  {u.status === "avstangd" ? <span className="mt-0.5 block text-[12.5px] text-[#B42318]">Avstängd</span> : null}
                </div>
                <div>
                  <RollVal anvandare={u.id} roll={u.role} lasning={u.source === "entra"} />
                  {u.source === "entra" ? <span className="mt-0.5 block text-[12.5px] text-[var(--nw-muted)]">från Microsoft</span> : null}
                </div>
                <div className="flex items-center justify-between gap-3 sm:contents">
                  <span className="text-[13.5px] text-[var(--nw-muted)]">
                    <span className="sm:hidden">Senast inloggad </span>
                    {datum(u.lastLoginAt)}
                  </span>
                  <span className="sm:text-right">{u.id === inne.user.id ? <span className="text-[13px] text-[var(--nw-muted)]">Du</span> : <TaBort anvandare={u.id} epost={u.email} />}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mt-9">
        <h2 className="text-[15px] font-semibold">Rollerna</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2.5 text-[14px] sm:grid-cols-[auto_1fr]">
          {ROLLER.map((r) => (
            <div key={r} className="contents">
              <dt className="font-medium">{ROLL_NAMN[r]}</dt>
              <dd className="text-[var(--nw-muted)]">{ROLL_BESKRIVNING[r]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-9">
        <h2 className="text-[15px] font-semibold">Roller från Microsoft Entra</h2>
        <p className="mt-1 max-w-[640px] text-[13.5px] leading-[1.5] text-[var(--nw-muted)]">
          {entraFinns() ? "Inloggning med Microsoft är påslagen." : "Inloggning med Microsoft slås på när appen är registrerad i ert Entra."} En approll som heter{" "}
          <code className="rounded bg-[#F4F4F2] px-1 py-0.5 text-[12.5px]">{inne.company.id}.designer</code> ger rollen direkt. En grupp kopplas här med sitt id.
        </p>
        {egna.length ? (
          <ul className="mt-3 divide-y divide-[var(--nw-line)] rounded-[var(--nw-radius)] border border-[var(--nw-line)]">
            {egna.map((k) => (
              <li key={k.value} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate font-mono text-[13px]">{k.value}</span>
                  <span className="block text-[13px] text-[var(--nw-muted)]">{ROLL_NAMN[k.role]}</span>
                </span>
                <EntraTaBort varde={k.value} />
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-3">
          <EntraNy />
        </div>
      </section>

      <section className="mt-9 pb-4">
        <h2 className="text-[15px] font-semibold">Senaste händelserna</h2>
        {handelser.length ? (
          <ul className="mt-3 space-y-1.5 text-[13.5px]">
            {handelser.map((h) => (
              <li key={h.id} className="flex gap-3">
                <span className="w-[110px] shrink-0 text-[var(--nw-muted)]">{datum(h.at)}</span>
                <span>
                  {h.email ?? "Okänd"} {HANDELSE[h.action] ?? h.action}
                  {h.action === "bolag" ? ` ${inne.company.name}` : ""}
                  {h.target && namn.has(h.target) && h.target !== h.user_id ? ` (${namn.get(h.target)})` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[13.5px] text-[var(--nw-muted)]">Inga ännu.</p>
        )}
      </section>
    </div>
  );
}
