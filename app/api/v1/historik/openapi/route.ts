import { readFile } from "node:fs/promises";
import path from "node:path";

/** Beskrivningen av historik-API:et (docs/historik-api.yaml, OpenAPI 3.1). Öppen: den innehåller inga nycklar. */
export async function GET() {
  try {
    const yaml = await readFile(path.join(process.cwd(), "docs", "historik-api.yaml"), "utf8");
    return new Response(yaml, { headers: { "Content-Type": "application/yaml; charset=utf-8", "Cache-Control": "public, max-age=300", "Content-Disposition": 'inline; filename="next-wave-historik-api.yaml"' } });
  } catch (e) {
    console.error("historik/openapi", e instanceof Error ? e.message : e);
    return Response.json({ error: "API-beskrivningen saknas" }, { status: 500 });
  }
}
