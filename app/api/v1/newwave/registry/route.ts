import { bolagFran } from "@/lib/konto/bolag";
import { SORTS, isVectorKind, queryClubs } from "@/lib/newwave/clubRegistry";
import { valbara } from "@/lib/register/valbara";

const pick = <T extends string>(list: readonly T[], v: string | null, fallback: T) => (list.includes(v as T) ? (v as T) : fallback);

/** `valbara=1` ger klubbarna som bolaget kan välja: med sina godkända uppgifter, med de egna, och utan de avvisade. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const vector = p.get("vector");
  const result = await queryClubs({
    q: (p.get("q") ?? "").slice(0, 80),
    county: (p.get("county") ?? "").slice(0, 40),
    sport: (p.get("sport") ?? "").slice(0, 60),
    vector: isVectorKind(vector) ? vector : "",
    sort: pick(SORTS, p.get("sort"), "name"),
    offset: Math.max(0, Number(p.get("offset")) || 0),
    limit: Math.min(120, Math.max(1, Number(p.get("limit")) || 60)),
  }, p.get("valbara") === "1" ? await valbara(await bolagFran(req)) : undefined);
  if (!result) return Response.json({ error: "Klubbregistret är inte uppbyggt än." }, { status: 404 });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
