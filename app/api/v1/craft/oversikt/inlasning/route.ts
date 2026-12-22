import { z } from "zod";
import { gissaKolumner, FALT, type Falt, hittaRubriker, KRAVS, type Kolumner, MAX_RADER, tolkaTabell } from "@/lib/forsaljning/tolka";
import { lasInFil, sparadKoppling } from "@/lib/forsaljning/inlasning";
import { kravFran } from "@/lib/konto/atkomst";
import { logga } from "@/lib/konto/repo";
import { svenskDag } from "@/lib/oversikt/datum";
import { arExcel, lasTabell, TabellFel } from "@/lib/register/tabell";

export const maxDuration = 300;

const MAX_BYTES = 25_000_000;
const Koppling = z.object({
  kolumner: z.partialRecord(z.enum(FALT), z.number().int().min(0).max(500)),
  belopp: z.object({ per: z.enum(["rad", "styck"]), moms: z.boolean() }),
});

/**
 * Läser in försäljning ur en fil (krav U2 13.3): formulär med `tabell` (Excel eller CSV) och `koppling`, som säger
 * vilken kolumn som är vad. Med `prov=1` sparas ingenting: svaret säger exakt vad filen skulle ge, och utan
 * `koppling` gissas den ur rubrikerna eller den senaste filen med samma rubriker. Bara administratören. Bara de
 * kopplade kolumnerna sparas, aldrig filen.
 */
export async function POST(req: Request) {
  const vem = await kravFran(req, ["anvandare"], "Bara administratören kan läsa in försäljning.");
  if (vem instanceof Response) return vem;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return Response.json({ error: "Filen är för stor (högst 25 MB)." }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const fil = form?.get("tabell");
  if (!(fil instanceof File) || !fil.size) return Response.json({ error: "Välj en Excel- eller CSV-fil." }, { status: 400 });
  const prov = form!.get("prov") === "1";
  try {
    const data = Buffer.from(await fil.arrayBuffer());
    const tabell = await lasTabell(data);
    const rubrikrad = hittaRubriker(tabell);
    if (rubrikrad < 0 || tabell.length - rubrikrad < 2) return Response.json({ error: "Filen har inga rader." }, { status: 422 });
    if (tabell.length - rubrikrad - 1 > MAX_RADER) return Response.json({ error: `Högst ${MAX_RADER.toLocaleString("sv-SE")} rader i taget. Dela filen.` }, { status: 422 });
    const bredd = Math.max(...tabell.slice(rubrikrad, rubrikrad + 50).map((r) => r.length));
    const rubriker = Array.from({ length: bredd }, (_, i) => (tabell[rubrikrad][i] ?? "").slice(0, 80));

    const skickad = form!.get("koppling");
    const gissad = gissaKolumner(rubriker);
    const las = skickad ? Koppling.safeParse(JSON.parse(String(skickad))) : null;
    if (las && !las.success) return Response.json({ error: "Kopplingen av kolumnerna går inte att läsa." }, { status: 400 });
    const sparad = las ? null : await sparadKoppling(vem.companyId, rubriker);
    const koppling = las?.data ?? { kolumner: sparad?.kolumner ?? gissad.kolumner, belopp: sparad?.belopp ?? gissad.belopp };
    const kolumner = Object.fromEntries(Object.entries(koppling.kolumner).filter(([, i]) => typeof i === "number" && i < bredd)) as Kolumner;
    const saknas = KRAVS.filter((f: Falt) => kolumner[f] === undefined);
    // Exemplen visar vad kolumnerna innehåller, så att de går att känna igen.
    const exempel = rubriker.map((_, i) => tabell.slice(rubrikrad + 1, rubrikrad + 200).map((r) => r[i] ?? "").find(Boolean)?.slice(0, 40) ?? "");
    const grund = { rubriker, exempel, koppling: { kolumner, belopp: koppling.belopp }, saknas };
    if (saknas.length) return prov ? Response.json({ ...grund, resultat: null, fel: [] }) : Response.json({ error: "Koppla alla kolumner som behövs först." }, { status: 422 });

    const t = tolkaTabell(tabell, rubrikrad, kolumner, koppling.belopp, svenskDag(new Date()), arExcel(data));
    if (!prov && !t.rader.length) return Response.json({ error: "Ingen rad gick att läsa." }, { status: 422 });
    const { id, resultat } = await lasInFil(vem.companyId, { namn: fil.name || "Fil", rubriker, kolumner, belopp: koppling.belopp, av: vem.roll ? vem.userId : null }, t.rader, t.fel, prov);
    if (id) await logga({ userId: vem.roll ? vem.userId : null, companyId: vem.companyId, action: "forsaljning_inlast", target: id, detail: { fil: fil.name, rader: resultat.rader, nya: resultat.nya } });
    return Response.json({ ...grund, id, resultat, fel: t.fel.slice(0, 200) });
  } catch (e) {
    if (e instanceof TabellFel) return Response.json({ error: e.message }, { status: 422 });
    if (e instanceof SyntaxError) return Response.json({ error: "Kopplingen av kolumnerna går inte att läsa." }, { status: 400 });
    console.error("oversikt/inlasning", e instanceof Error ? e.message : e);
    return Response.json({ error: "Inläsningen gick inte. Inget lades in." }, { status: 500 });
  }
}
