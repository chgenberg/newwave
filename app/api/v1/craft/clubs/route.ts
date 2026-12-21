import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { roleFromRequest } from "@/lib/poc/auth";
import { registryClubs } from "@/lib/poc/build";

/**
 * Klubbregistret i kort form, för personalens klubbval: en rad per klubb (se RegistryRow i lib/poc/build.ts). Kräver
 * personalens inloggning, och ger bara klubbarna som bolaget arbetar med (utan inställning alla).
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const alla = await registryClubs();
  const tillatna = new Set(await tillatnaKlubbar(bolag, alla.map((r) => r[0])));
  return Response.json({ clubs: tillatna.size === alla.length ? alla : alla.filter((r) => tillatna.has(r[0])) }, { headers: { "Cache-Control": "private, max-age=300", Vary: "Cookie" } });
}
