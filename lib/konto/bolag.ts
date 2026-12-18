import { notFound, redirect } from "next/navigation";
import { inloggad, inloggningFran, valjBolagSida } from "./session";

/**
 * Bolaget som datan ska läsas och skrivas för. Den som är inloggad med ett personligt konto arbetar i sitt valda
 * bolag och ser bara dess data. Den som kommer in med demots lösenord eller Crafts gamla rollkaka har inget konto;
 * allt som fanns innan kontona infördes är Crafts, så de arbetar i Craft (som förut).
 *
 * Ett konto utan valt bolag (till exempel nyss borttaget ur bolaget) räknas aldrig som Craft.
 */

export const CRAFT = "craft";

/** För serversidor och serveråtgärder, efter behörighetskontrollen. Ett konto utan bolag skickas till valet av bolag. */
export async function aktivtBolag(till?: string): Promise<string> {
  const inne = await inloggad();
  if (!inne) return CRAFT;
  if (!inne.company) redirect(valjBolagSida(till));
  return inne.company.id;
}

/** För routes: bolaget, eller null för ett konto utan valt bolag (svara då 403). */
export async function bolagFran(req: Request): Promise<string | null> {
  const inne = await inloggningFran(req);
  if (!inne) return CRAFT;
  return inne.company?.id ?? null;
}

/** Bolaget för läsning av JSON-filer: kontots bolag, eller null utan konto (då gäller besökarens demomiljö). */
export async function kontoBolag(): Promise<string | null> {
  try {
    return (await inloggad())?.company?.id ?? null;
  } catch {
    return null;
  }
}

/** Crafts egna verktyg (prisbevakningen, omvärldsbevakningen): sidan finns bara när man arbetar i Craft. */
export async function baraCraft(till?: string): Promise<void> {
  if ((await aktivtBolag(till)) !== CRAFT) notFound();
}

/** För routes till Crafts egna verktyg: arbetar anroparen i Craft? */
export async function iCraft(req: Request): Promise<boolean> {
  return (await bolagFran(req)) === CRAFT;
}

/** Svaret till ett konto som inte har valt bolag. */
export const utanBolag = () => Response.json({ error: "Välj bolag först (/konto/valj-bolag)." }, { status: 403 });
