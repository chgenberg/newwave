import { iCraft } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { laggTillSokord, taBortSokord } from "@/lib/omvarld/db";
import { sokNyttSokord } from "@/lib/omvarld/korning";

/**
 * Omvärldsbevakningens sökord (Crafts inloggning). POST lägger till ett sökord och söker av webben för det direkt, två
 * veckor bakåt, i bakgrunden; därefter ingår det i veckans körning. DELETE tar bort sökordet med dess träffar.
 */
export async function POST(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  if (!(await iCraft(req))) return Response.json({ error: "Finns bara för Craft." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { sokord?: unknown; avgransning?: unknown };
  const sokord = typeof body.sokord === "string" ? body.sokord.replace(/\s+/g, " ").trim() : "";
  const avgransning = typeof body.avgransning === "string" ? body.avgransning.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (sokord.length < 2 || sokord.length > 60) return Response.json({ error: "Skriv ett sökord på 2–60 tecken." }, { status: 400 });
  const { sokord: s, nytt } = await laggTillSokord(sokord, avgransning);
  if (!nytt) return Response.json({ error: `${s.sokord} bevakas redan.` }, { status: 409 });
  const soker = await sokNyttSokord(s);
  return Response.json({ sokord: s, soker });
}

export async function DELETE(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  if (!(await iCraft(req))) return Response.json({ error: "Finns bara för Craft." }, { status: 404 });
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Okänt sökord." }, { status: 400 });
  if (!(await taBortSokord(id))) return Response.json({ error: "Sökordet finns inte." }, { status: 404 });
  return Response.json({ ok: true });
}
