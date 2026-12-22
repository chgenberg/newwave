import { narPortalen } from "@/lib/b2b/insyn";
import { hamtaForslag, lasForslag } from "@/lib/forslag/forslag";
import { giltigEpost, type Inloggning } from "@/lib/konto/repo";
import { getDraft } from "@/lib/poc/content";
import { lasDelning } from "@/lib/poc/delning";
import { designensBolag } from "@/lib/poc/store";
import { oppna } from "@/lib/salj/delning";
import { type AnmalanSida, isAnmalanSida, sparaAnmalan } from "./bolag";

/**
 * En anmälan om AI från en sida som klubbar och kunder ser (AI-riktlinjerna: ett sätt att anmäla fel eller saknad
 * märkning). De delade sidorna har ingen inloggning: länkens signerade nyckel avgör vilket bolag anmälan hör till, så
 * att ingen kan skriva till ett annat. I portalen är det den inloggades bolag.
 */

type Inne = Pick<Inloggning, "company" | "role" | "behorigheter"> | null;
type Fran = { bolag: string; ref: string | null; clubId: string | null; clubName: string | null };

/** Bolaget och klubben bakom sidan anmälan kommer från, eller null när länken är fel eller har gått ut. */
async function franSidan(sida: AnmalanSida, nyckel: string, inne: Inne): Promise<Fran | null> {
  if (sida === "portal") return inne?.company && narPortalen(inne) ? { bolag: inne.company.id, ref: null, clubId: null, clubName: null } : null;
  if (sida === "forslag") {
    const id = lasForslag(nyckel);
    const f = id ? await hamtaForslag(id) : null;
    return f ? { bolag: f.companyId, ref: f.id, clubId: f.clubId, clubName: f.clubName } : null;
  }
  if (sida === "salj") {
    const o = await oppna(nyckel);
    return o ? { bolag: o.dokument.companyId, ref: o.dokument.id, clubId: o.dokument.klubbar.length === 1 ? o.dokument.klubbar[0] : null, clubName: o.dokument.titel } : null;
  }
  const id = lasDelning(nyckel);
  const d = id ? await getDraft(id, null) : null;
  const bolag = d ? await designensBolag(d.designId) : null;
  return d && bolag ? { bolag, ref: d.id, clubId: d.clubId, clubName: d.clubName } : null;
}

export type AnmalanSvar = { ok: string } | { fel: string };

/** Tar emot en anmälan. `inne` är den inloggade, för portalen. */
export async function taEmotAnmalan(a: { sida: unknown; nyckel?: string; meddelande: string; epost?: string }, inne: Inne): Promise<AnmalanSvar> {
  if (!isAnmalanSida(a.sida)) return { fel: "Okänd sida." };
  const meddelande = a.meddelande.trim();
  const epost = a.epost?.trim() ?? "";
  if (meddelande.length < 3) return { fel: "Skriv vad som är fel." };
  if (epost && !giltigEpost(epost)) return { fel: "Skriv en hel e-postadress, eller lämna fältet tomt." };
  const fran = await franSidan(a.sida, a.nyckel ?? "", inne);
  if (!fran) return { fel: a.sida === "portal" ? "Logga in igen." : "Länken har gått ut." };
  if (!(await sparaAnmalan({ ...fran, sida: a.sida, meddelande, epost }))) return { fel: "Det kom många anmälningar just nu. Försök igen om en stund." };
  return { ok: "Tack! Vi tittar på det." };
}
