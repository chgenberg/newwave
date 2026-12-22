import { synkaRegister } from "@/lib/register/klubbar";
import { importera, type Importrad, type Radfel, tolkaRader } from "@/lib/register/importera";
import { farAndra } from "@/lib/register/svar";
import { lasCsv, lasTabell, TabellFel } from "@/lib/register/tabell";

export const maxDuration = 120;

const MAX_BYTES = 15_000_000;

/**
 * Importerar klubbar till registret: formulär med `tabell` (Excel eller CSV) eller `text` (inklistrade rader), och
 * `filer` – namnen på märkena i zip-filen som JSON, som paras ihop med klubbarna. Själva märkena laddas upp ett och ett
 * efteråt (./[id]/marke). Med `prov=1` sparas ingenting: svaret visar vad filen skulle ge.
 */
export async function POST(req: Request) {
  const vem = await farAndra(req);
  if (vem instanceof Response) return vem;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return Response.json({ error: "Filen är för stor (högst 15 MB)." }, { status: 413 });
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Välj en fil." }, { status: 400 });
  try {
    const [fil, text] = [form.get("tabell"), String(form.get("text") ?? "")];
    const filer = ((): string[] => {
      try {
        const v = JSON.parse(String(form.get("filer") ?? "[]"));
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 30_000) : [];
      } catch {
        return [];
      }
    })();
    let rader: Importrad[] = [];
    let fel: Radfel[] = [];
    if ((fil instanceof File && fil.size) || text.trim()) {
      const t = tolkaRader(fil instanceof File && fil.size ? await lasTabell(Buffer.from(await fil.arrayBuffer())) : lasCsv(text));
      if (!("rader" in t)) return Response.json({ error: t.fel }, { status: 422 });
      ({ rader, fel } = t);
    } else if (!filer.length) return Response.json({ error: "Välj en Excel-, CSV- eller zip-fil." }, { status: 400 });
    // Klubbarna i registrets index ska finnas i databasen, så att raderna hittar dem.
    await synkaRegister();
    const svar = await importera(rader, { anvandare: vem.userId, bolag: vem.companyId, filer, fel, prov: form.get("prov") === "1" });
    return Response.json({ ...svar, fel: svar.fel.slice(0, 200), felAntal: svar.fel.length, overblivna: svar.overblivna.slice(0, 200), overblivnaAntal: svar.overblivna.length });
  } catch (e) {
    if (e instanceof TabellFel) return Response.json({ error: e.message }, { status: 422 });
    console.error("register/import", e instanceof Error ? e.message : e);
    return Response.json({ error: "Importen gick inte. Inget lades in." }, { status: 500 });
  }
}
