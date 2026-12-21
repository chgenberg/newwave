import type { Metadata } from "next";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { listDrafts } from "@/lib/poc/content";
import { delningslank, godkantMaterial } from "@/lib/poc/material";
import { deladeFiler } from "@/lib/poc/materialPaket";
import { inloggad } from "@/lib/konto/session";
import { portalen } from "../klubbar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Material · Next Wave" };

/** Det godkända materialet för klubbarna man når (krav 14.4): bilderna, texterna och paketet, via delningslänken. */
export default async function PortalMaterial() {
  const { v, sparr } = await portalen("/portal/material");
  const [utkast, inne] = await Promise.all([listDrafts({ bolag: v.companyId, klubbar: sparr, limit: 5000 }), inloggad()]);
  const godkant = await godkantMaterial(utkast.map((d) => d.id));
  const med = utkast.filter((d) => godkant.get(d.id)?.size);
  return (
    <div className="m-sida">
      <Sidhuvud oga={inne?.company?.name} titel="Material" />
      <Kort>
        {med.length ? (
          <ul>
            {med.map((d) => {
              const filer = deladeFiler(godkant.get(d.id)!.keys());
              const { url } = delningslank(d.id);
              return (
                <li key={d.id} className="m-rad grid-cols-[minmax(0,1fr)_auto] gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{d.clubName}</span>
                    <span className="m-dam">{d.designName}</span>
                  </span>
                  <span className="m-dam col-span-2 sm:col-span-1">{filer.map((f) => f.namn).join(" · ")}</span>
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
