import { portalExcel } from "@/lib/oversikt/excel";
import { filterUr } from "@/lib/oversikt/filter";
import { portalfil } from "@/lib/oversikt/portal";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Försäljningen i portalen som Excel, med samma urval som sidan: bara de egna klubbarna, och utan belopp för den som inte får se priser. */
export async function GET(req: Request) {
  const r = await portalfil(req, filterUr(new URL(req.url).searchParams));
  return r instanceof Response ? r : portalExcel(r.urval, r.rubrik);
}
