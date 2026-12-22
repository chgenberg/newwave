import { createHash } from "node:crypto";
import { bolagFran, utanBolag } from "@/lib/konto/bolag";
import { tillatnaKlubbar } from "@/lib/konto/repo";
import { registerIndex } from "@/lib/newwave/clubRegistry";
import { roleFromRequest } from "@/lib/poc/auth";
import { ogranskadeKlubbar, registryClubs } from "@/lib/poc/build";

/**
 * Klubbregistret i kort form, för personalens klubbval: en rad per klubb (se RegistryRow i lib/poc/build.ts). Kräver
 * personalens inloggning. Bolaget ser sina klubbar (utan inställning alla), och klubbarna som väntar på granskning (`vantar`), och varför en klubb inte går att välja
 * (`lage`). Webbläsaren frågar varje gång men får bara listan när något ändrats, så att ett godkänt märke syns direkt.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await roleFromRequest(req, "craft"))) return Response.json({ error: "Logga in som Craft." }, { status: 401 });
  const bolag = await bolagFran(req);
  if (!bolag) return utanBolag();
  const alla = await registryClubs(bolag);
  // Utan databas fungerar klubbvalet som innan klubbregistret fanns.
  const { rader, lage } = await ogranskadeKlubbar(new Set(alla.map((r) => r[0]))).catch(() => ({ rader: [], lage: {} }));
  const idn = [...alla, ...rader].map((r) => r[0]);
  // Går det inte att fråga vilka som är bolagets visas bara registrets gemensamma klubbar, aldrig någon annans egna.
  const far = new Set(await tillatnaKlubbar(bolag, idn).catch(async () => (await registerIndex())?.items.map((c) => c.id) ?? []));
  const text = JSON.stringify({ clubs: alla.filter((r) => far.has(r[0])), vantar: rader.filter((r) => far.has(r[0])), lage: Object.fromEntries(Object.entries(lage).filter(([id]) => far.has(id))) });
  const etag = `"${createHash("sha256").update(text).digest("base64url").slice(0, 22)}"`;
  const headers = { "Cache-Control": "private, no-cache", Vary: "Cookie", ETag: etag };
  if (req.headers.get("if-none-match")?.includes(etag)) return new Response(null, { status: 304, headers });
  return new Response(text, { headers: { ...headers, "Content-Type": "application/json" } });
}
