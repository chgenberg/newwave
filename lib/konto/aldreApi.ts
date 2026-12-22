import { ACCESS_COOKIE, hasAccess } from "@/lib/access";
import { klubbensAgare } from "@/lib/koppling/bildatkomst";
import { nwgMiljo } from "@/lib/miljo";
import { hasClubLink, LINK_COOKIE } from "@/lib/newwave/clubLink";
import { roleFromRequest } from "@/lib/poc/auth";
import { behorigFran } from "./atkomst";
import { tillatnaKlubbar } from "./repo";
import type { Behorighet } from "./roller";
import { inloggningFran } from "./session";

/**
 * Spärren i de äldre API:erna: klubbens egna sidor, demobutikerna och konceptverktygen. De byggdes innan det fanns
 * personliga konton och litade på proxyns lösenord, så ett konto med vilken roll som helst kunde ändra genom dem.
 *
 * - Den som är inloggad med ett eget konto behöver rättigheten, i det valda bolaget.
 * - Crafts gemensamma inloggning når allt i Craft, som förut.
 * - Klubbens personliga länk ändrar bara den klubbens uppgifter (lib/newwave/clubLink.ts).
 * - Den som bara har sajtens lösenord (demon) arbetar som förut. I New Waves miljö finns ingen demo, och då räcker det inte.
 */

const NEJ = "Du får inte ändra det här. Be en administratör.";
const nej = (status: 401 | 403, error = status === 401 ? "Logga in först." : NEJ) => Response.json({ error }, { status });

function kaka(req: Request, namn: string) {
  for (const del of (req.headers.get("cookie") ?? "").split(";")) {
    const i = del.indexOf("=");
    if (i > 0 && del.slice(0, i).trim() === namn) return del.slice(i + 1).trim();
  }
}

/** Har anropet sajtens lösenord, eller saknar sajten lösenord (lokalt)? Räcker aldrig i New Waves miljö. */
const sajtens = async (req: Request) => !nwgMiljo() && (await hasAccess(kaka(req, ACCESS_COOKIE)));

/**
 * För demons och konceptverktygens API:er, som ändrar besökarens egen demomiljö eller kostar ett AI-anrop. Den som har
 * sajtens lösenord når dem, också med ett konto. Null när anropet får gå vidare, annars svaret att lämna.
 */
export async function demoSparr(req: Request, b: Behorighet = "design"): Promise<Response | null> {
  if (process.env.DEMO_PASSWORD && (await sajtens(req))) return null;
  if (await behorigFran(req, b)) return null;
  if (await inloggningFran(req)) return nej(403);
  return (await sajtens(req)) ? null : nej(401);
}

/**
 * För klubbens egna uppgifter: färgerna, namnen, favoriterna, profilen, butikens texter och foto. `lank`: klubbens
 * personliga länk räcker. Ett konto behöver rättigheten att redigera, och klubben ska höra till bolaget. En klubb som
 * ett bolag själv lagt till ändras bara av det bolaget och av klubben.
 */
export async function klubbSparr(req: Request, clubId: string, { lank = false }: { lank?: boolean } = {}): Promise<Response | null> {
  if (lank && !nwgMiljo() && (await hasClubLink(clubId, kaka(req, LINK_COOKIE.club)))) return null;
  const vem = await behorigFran(req, ["design", "register"]);
  const inloggad = vem || (await inloggningFran(req)) || (await roleFromRequest(req, "craft"));
  if (inloggad && !vem) return nej(403);
  if (!vem && !(await sajtens(req))) return nej(401);
  const tillaten = vem ? (await tillatnaKlubbar(vem.companyId, [clubId])).length > 0 : !(await klubbensAgare(clubId));
  return tillaten ? null : nej(403, "Klubben hör inte till bolaget.");
}
