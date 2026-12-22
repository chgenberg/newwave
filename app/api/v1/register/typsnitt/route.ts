import { glomProfiler } from "@/lib/register/profil";
import { farAndra } from "@/lib/register/svar";
import { sparaTypsnitt } from "@/lib/register/typsnitt";

/** Laddar upp en typsnittsfil (TTF eller OTF) på namnet som står i klubbens profil: formulär med `namn`, `fil` och `ratt=1`. */
export async function POST(req: Request) {
  const vem = await farAndra(req);
  if (vem instanceof Response) return vem;
  if (Number(req.headers.get("content-length") ?? 0) > 5_100_000) return Response.json({ error: "Välj en TTF- eller OTF-fil, högst 5 MB." }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const fil = form?.get("fil");
  if (!(fil instanceof File) || !fil.size) return Response.json({ error: "Välj en TTF- eller OTF-fil." }, { status: 400 });
  try {
    const svar = await sparaTypsnitt(String(form!.get("namn") ?? ""), Buffer.from(await fil.arrayBuffer()), { userId: vem.userId, bolag: vem.companyId, ratt: form!.get("ratt") === "1" });
    if ("fel" in svar) return Response.json({ error: svar.fel }, { status: 422 });
    glomProfiler();
    return Response.json({ ok: true });
  } catch (e) {
    console.error("register/typsnitt", e instanceof Error ? e.message : e);
    return Response.json({ error: "Typsnittet gick inte att spara. Försök igen." }, { status: 500 });
  }
}
