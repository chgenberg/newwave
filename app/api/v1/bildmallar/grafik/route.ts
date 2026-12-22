import { listaGrafik, sparaGrafik } from "@/lib/bildmallar/motiv";
import { behorigFran } from "@/lib/konto/atkomst";
import { designfilUr, MAX_DESIGNFIL } from "@/lib/poc/designfil";

export const maxDuration = 60;

/** Bolagets uppladdade grafik till bildmallarna. */
export async function GET(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in." }, { status: 401 });
  return Response.json({ grafik: await listaGrafik(vem.companyId) }, { headers: { "Cache-Control": "private, no-store" } });
}

/** En ny grafik (`file`: PNG, JPG, WEBP eller SVG) med bekräftelsen av rätten att använda den (`ratt`, tidpunkten), som för en design. */
export async function POST(req: Request) {
  const vem = await behorigFran(req, "design");
  if (!vem) return Response.json({ fel: "Logga in med behörighet att skapa designer." }, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_DESIGNFIL + 100_000) return Response.json({ fel: "Filen är för stor – max 10 MB." }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const fil = await designfilUr(form);
  if ("fel" in fil) return Response.json({ fel: fil.fel }, { status: fil.status });
  const namn = String(form?.get("namn") ?? "").trim() || (form!.get("file") as File).name;
  const g = await sparaGrafik({ companyId: vem.companyId, namn, png: Buffer.from(fil.source.artUrl.slice(fil.source.artUrl.indexOf(",") + 1), "base64"), ratt: fil.source.rights! }, vem.userId);
  return Response.json({ grafik: g });
}
