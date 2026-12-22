import { type Behorig, behorigFran } from "@/lib/konto/atkomst";
import type { Krav } from "@/lib/konto/session";
import { flodeslage } from "./lage";

/** Vem som ser bolagets sparade halsdukar: den som gör, godkänner eller publicerar kollektionerna. Att ändra dem kräver `design`. */
export const SER_HALSDUKAR = ["design", "godkanna", "publicera"] as const;

/** Den behörige i ett bolag där halsduken är påslagen, annars svaret att lämna. Är den av finns sidan och API:et inte. */
export async function halsdukFran(req: Request, krav: Krav = SER_HALSDUKAR): Promise<Behorig | Response> {
  const vem = await behorigFran(req, krav);
  if (!vem) return Response.json({ error: "Logga in med behörighet för det här." }, { status: 401 });
  return (await flodeslage(vem.companyId)).halsduk ? vem : Response.json({ error: "Halsduken är inte påslagen." }, { status: 404 });
}
