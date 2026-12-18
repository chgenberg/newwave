import { inloggningFran } from "@/lib/konto/session";
import { roleFromRequest } from "@/lib/poc/auth";
import type { Vem } from "./logg";

/** Personen bakom ett anrop, till händelseloggen: kontot, annars Crafts gemensamma lösenord. */
export async function vemFran(req: Request): Promise<Vem> {
  const inne = await inloggningFran(req).catch(() => null);
  if (inne) return { id: inne.user.id, namn: inne.user.name || inne.user.email };
  return (await roleFromRequest(req, "craft").catch(() => false)) ? { id: "craft", namn: "Craft (gemensam inloggning)" } : { id: null, namn: "Okänd" };
}
