import Link from "next/link";
import { notFound } from "next/navigation";
import { farForslag, forslagetsUnderlag, forslagslank, forslagsvisning, hamtaForslag } from "@/lib/forslag/forslag";
import { hamtaNyKund, vantarPaRegistret } from "@/lib/forslag/nykund";
import { svarPa } from "@/lib/forslag/svar";
import { far } from "@/lib/konto/atkomst";
import type { Saljare } from "@/lib/salj/atkomst";
import { valutaFor } from "@/lib/sprak";
import { Hantera } from "./Hantera";

/** Ett förslag för den som gjorde det: innehållet, länken till kunden, svaren och nästa steg. */
export async function Forslaget({ s, id, bas }: { s: Saljare; id: string; bas: string }) {
  const f = await hamtaForslag(id);
  if (!f || f.companyId !== s.v.companyId || !farForslag(f, s.insyn)) notFound();
  const [u, svar, kund] = await Promise.all([forslagetsUnderlag({ ...f, visaPriser: true }, { namn: f.saljare, epost: f.epost }), svarPa([f.id], s.insyn), f.nyKund ? hamtaNyKund(f.nyKund, f.companyId) : null]);
  const priser = far(s.v, "priser") && valutaFor(u.klubbar[0]?.land) === "SEK";
  // Länken visar prislistans priser: den som inte får se dem får inte heller länken.
  const token = forslagsvisning(f.id);
  return (
    <Hantera
      key={`${f.lage}:${f.aterkallad}:${f.varor?.length ?? 0}`}
      bas={bas}
      oga={
        <Link href={bas} className="hover:text-[var(--m-ink)]">
          Förslag
        </Link>
      }
      f={{ id: f.id, rubrik: f.rubrik, meddelande: f.meddelande, visaPriser: f.visaPriser, lage: f.lage, aterkallad: f.aterkallad, klubb: f.clubName, visningar: f.visningar, kollektion: f.kollektionKlar ? "klar" : f.kollektionAt ? "borjad" : "", vantar: Boolean(kund?.klubbId) && (await vantarPaRegistret(kund!.klubbId!)), mockuper: Boolean(f.varor), url: f.visaPriser && !far(s.v, "priser") ? "" : forslagslank(f.id).url }}
      varor={(u.klubbar[0]?.varor ?? []).map((v) => ({ id: v.id, titel: v.titel, rad: [v.farg, v.design].filter(Boolean).join(" · "), pris: priser ? v.pris : null, bild: v.bild ? `/api/v1/forslag/${token}/bild/${v.id}?w=480` : "" }))}
      svar={svar.get(f.id) ?? []}
      priser={priser}
      // Klubbkollektionen skapas i dashboarden, av den som får skapa designer; en ny kund kräver också registret.
      kollektion={!s.insyn && far(s.v, "design") && Boolean(f.varor) && (!f.nyKund || Boolean(kund?.klubbId) || far(s.v, "register"))}
      saljmaterial={bas.replace(/forslag$/, "saljmaterial")}
    />
  );
}
