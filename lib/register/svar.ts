import { type Behorig, kravFran } from "@/lib/konto/atkomst";
import { CLUB_ID } from "@/lib/newwave/clubRegistry";
import { bolagetsKlubb } from "./granskning";

/** Behörigheterna i registrets routes: Designern föreslår och ändrar, Granskaren godkänner. Administratören gör båda. */
export const farAndra = (req: Request) => kravFran(req, ["register"], "Din roll får inte ändra i klubbregistret. Be en designer eller administratör.");
export const farGodkanna = (req: Request) => kravFran(req, ["godkanna"], "Din roll får inte godkänna klubbar. Be en granskare eller administratör.");
export const farSe = (req: Request) => kravFran(req, ["register", "godkanna"], "Din roll når inte klubbregistret.");

/** Klubben ur adressen, om den hör till bolaget; annars svaret att lämna. */
export async function klubbUr(vem: Behorig, id: string): Promise<string | Response> {
  if (!CLUB_ID.test(id)) return Response.json({ error: "Okänd klubb." }, { status: 404 });
  if (!(await bolagetsKlubb(vem.companyId, id))) return Response.json({ error: "Klubben hör inte till bolaget." }, { status: 403 });
  return id;
}
