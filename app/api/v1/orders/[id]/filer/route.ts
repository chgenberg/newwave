import { behorighetsSparr } from "@/lib/konto/atkomst";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { loginPath, roleFromRequest } from "@/lib/poc/auth";
import { produktionsfilSvar } from "@/lib/poc/produktionsfilSvar";
import { buildJobFiles, byggFilernaIgen, errorResponse } from "@/lib/poc/orders";
import { getJob, getOrderView } from "@/lib/poc/store";

export const maxDuration = 300;

/** Bygger orderns produktionsfiler på nytt när någon av dem inte gick att bygga. Svar: `{ trasiga }`, tomt när allt gick. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const nej = await behorighetsSparr(req, "order", `Logga in som Craft (${loginPath("craft")})`);
  if (nej) return nej;
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  try {
    return Response.json({ trasiga: await byggFilernaIgen((await ctx.params).id, bolag) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** En av orderns produktionsfiler: `?jobb=&namn=`. För personalen i orderns bolag, så att en egen produkts filer går att skicka till den som trycker, broderar eller graverar. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: `Logga in som Craft (${loginPath("craft")})` }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const q = new URL(req.url).searchParams;
  try {
    const order = await getOrderView((await ctx.params).id, bolag);
    const jobb = order?.jobs.find((j) => j.id === q.get("jobb"));
    const job = jobb && (await getJob(jobb.id));
    if (!job) return Response.json({ error: "Filen finns inte" }, { status: 404 });
    const fil = (await buildJobFiles(job)).find((f) => f.name === q.get("namn"));
    return fil ? produktionsfilSvar(fil.name, fil.data) : Response.json({ error: "Filen finns inte" }, { status: 404 });
  } catch (e) {
    return errorResponse(e);
  }
}
