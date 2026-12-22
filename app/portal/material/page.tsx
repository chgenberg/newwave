import type { Metadata } from "next";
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
  const [utkast, inne] = await Promise.all([listDrafts({ bolag: v.companyId, klubbar: sparr, limit: 5000 }), inloggad()]);
  const { godkant } = await godkannandenFor(utkast);
  const med = utkast.filter((d) => godkant.get(d.id)?.size);
  const bilder = await aiBilderna(med);
  const film = new Map(await Promise.all(med.map(async (d) => [d.id, Boolean(godkant.get(d.id)?.has("film")) && (await filmLage(d)).finns] as const)));
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne?.company?.name} titel="Material" />
      <Kort>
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
