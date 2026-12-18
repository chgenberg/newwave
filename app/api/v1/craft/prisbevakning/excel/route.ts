import { iCraft } from "@/lib/konto/bolag";
import { roleFromRequest } from "@/lib/poc/auth";
import { byggExcel } from "@/lib/prisbevakning/excel";

export const maxDuration = 120;

/** Prisbevakningen som Excel (Crafts inloggning): sammanfattning, alla länder, en flik per land, butiker och metod. */
export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  if (!(await iCraft(req))) return Response.json({ error: "Finns bara för Craft." }, { status: 404 });
  const fil = await byggExcel();
  const dag = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(fil), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Craft-prisbevakning-${dag}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
