import type { Metadata } from "next";
import Link from "next/link";
import { godkandaBilder } from "@/lib/bildmallar/korning";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { aiBilderna, listDrafts } from "@/lib/poc/content";
import { filmLage } from "@/lib/poc/film";
import { delningslank, godkannandenFor } from "@/lib/poc/material";
import { type BasFormat, FORMAT_NAMN, lasAiBildFormat } from "@/lib/poc/materialFormat";
import { deladeFiler } from "@/lib/poc/materialPaket";
import { inloggad } from "@/lib/konto/session";
import { portalen } from "../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Material · Next Wave" };

/** Det godkända materialet för klubbarna man når (krav 14.4): bilderna, texterna och paketet, via delningslänken. */
export default async function PortalMaterial() {
  const { v, sparr } = await portalen("/portal/material");
  const [utkast, inne, produktbilder] = await Promise.all([listDrafts({ bolag: v.companyId, klubbar: sparr, limit: 5000 }), inloggad(), godkandaBilder(v.companyId, sparr)]);
  const perKlubb = [...new Set(produktbilder.map((b) => b.clubId))].slice(0, 300).map((id) => produktbilder.filter((b) => b.clubId === id));
  const { godkant } = await godkannandenFor(utkast);
  const med = utkast.filter((d) => godkant.get(d.id)?.size);
  const bilder = await aiBilderna(med);
  const film = new Map(await Promise.all(med.map(async (d) => [d.id, Boolean(godkant.get(d.id)?.has("film")) && (await filmLage(d)).finns] as const)));
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne?.company?.name} titel="Material" />
      {perKlubb.length ? (
        <Kort rubrik="Produktbilder" slut={<span className="m-antal">{produktbilder.length}</span>}>
          <ul>
            {perKlubb.map((b) => (
              <li key={b[0].clubId}>
                <Link href={`/portal/material/${encodeURIComponent(b[0].clubId)}`} className="m-rad m-rad-klick grid-cols-[44px_minmax(0,1fr)_36px]" data-klubbilder={b[0].clubId}>
                  <span className="m-bild h-[52px] w-11">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/v1/b2b/bilder/${encodeURIComponent(b[0].clubId)}/${b[0].runId}?w=160`} alt="" loading="lazy" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{b[0].clubName}</span>
                    <span className="m-dam">
                      {b.length} {b.length === 1 ? "bild" : "bilder"}
                    </span>
                  </span>
                  <span className="m-rund" aria-hidden>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Kort>
      ) : null}
      <Kort rubrik={perKlubb.length ? "Marknadsmaterial" : undefined}>
        {med.length ? (
          <ul>
            {med.map((d) => {
              const filer = deladeFiler(godkant.get(d.id)!.keys(), { draft: d, bilder: bilder.get(d.id) ?? [], film: film.get(d.id) });
              const namn = [...new Set(filer.map((f) => (lasAiBildFormat(f.format) ? "AI-bilder" : (FORMAT_NAMN[f.format as BasFormat] ?? f.namn))))];
              const { url } = delningslank(d.id);
              return (
                <li key={d.id} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{d.clubName}</span>
                    <span className="m-dam">{d.designName}</span>
                  </span>
                  <span className="m-dam col-span-2 sm:col-span-1">{namn.join(" · ")}</span>
                  <a href={url} target="_blank" rel="noopener" className="m-knapp-tyst m-liten col-start-2 row-start-1 sm:col-start-3">
                    Öppna
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-tomt">Inget godkänt material än.</p>
        )}
      </Kort>
    </div>
  );
}
