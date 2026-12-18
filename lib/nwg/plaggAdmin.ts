import { z } from "zod";
import { query } from "@/lib/poc/db";
import type { NwgPlaggData } from "./types";

/**
 * Plaggens ytor, hinder och mått som administreras i Crafts dashboard (krav 5.3): ett nytt plagg i New Waves
 * sortiment blir valbart när det har mått och minst en yta, utan att koden ändras. Det som sparas här går före
 * lib/nwg/plagg.json för plagget. Läget hålls i minnet: det läses när servern startar (instrumentation.ts), efter varje
 * ändring och sedan högst en gång i minuten.
 */

const TTL = 60_000;
const g = globalThis as unknown as { nwgPlagg?: { data: Record<string, NwgPlaggData>; stamp: string; at: number }; nwgPlaggLaddar?: Promise<void> };

/** Det administrerade för plaggen, som det senast lästes (synkront; läser om i bakgrunden när det är gammalt). */
export function plaggAdmin(): Record<string, NwgPlaggData> {
  if (process.env.DATABASE_URL && (!g.nwgPlagg || Date.now() - g.nwgPlagg.at > TTL)) void laddaPlaggAdmin().catch(() => {});
  return g.nwgPlagg?.data ?? {};
}
/** Ändras när det administrerade ändras, så att plaggens cachar byggs om. */
export const plaggAdminStamp = () => g.nwgPlagg?.stamp ?? "";

export async function laddaPlaggAdmin(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  g.nwgPlaggLaddar ??= (async () => {
    try {
      const rows = await query<{ nr: string; data: NwgPlaggData; andrad_at: Date }>("SELECT nr, data, andrad_at FROM nwg_plagg_admin");
      const stamp = rows.map((r) => `${r.nr}@${new Date(r.andrad_at).getTime()}`).sort().join(",");
      g.nwgPlagg = { data: Object.fromEntries(rows.map((r) => [r.nr, r.data])), stamp, at: Date.now() };
    } finally {
      g.nwgPlaggLaddar = undefined;
    }
  })();
  return g.nwgPlaggLaddar;
}

const R = z.number().min(0).max(1);
const Ruta = { x: R, y: R, w: z.number().min(0.005).max(1), h: z.number().min(0.005).max(1) };
export const ZON_ID = ["mitt", "vanster", "hoger", "rygg", "arm-v", "arm-h"] as const;
export const ZON_NAMN: Record<(typeof ZON_ID)[number], string> = { mitt: "Mitt på bröstet", vanster: "Vänster bröst", hoger: "Höger bröst", rygg: "Rygg", "arm-v": "Vänster ärm", "arm-h": "Höger ärm" };
export const ZON_VY: Record<(typeof ZON_ID)[number], "fram" | "bak" | "vanster" | "hoger"> = { mitt: "fram", vanster: "fram", hoger: "fram", rygg: "bak", "arm-v": "vanster", "arm-h": "hoger" };

export const PlaggDataSchema = z.object({
  namn: z.string().trim().min(1).max(120),
  breddCm: z.number().min(10).max(200),
  hojdCm: z.number().min(10).max(200),
  zoner: z
    .array(z.object({ id: z.enum(ZON_ID), ...Ruta, breddCm: z.number().min(1).max(80), hojdCm: z.number().min(1).max(80), snorenOvanpa: z.boolean().optional() }))
    .min(1)
    .max(6)
    .refine((zs) => new Set(zs.map((z) => z.id)).size === zs.length, "En yta får bara finnas en gång."),
  hinder: z.array(z.object({ vad: z.string().trim().min(1).max(40), ...Ruta })).max(20),
});
export type PlaggIn = z.infer<typeof PlaggDataSchema>;

/** Sparar plaggets ytor, hinder och mått. Ytorna får sin vy och sitt namn; granskningen görs i varje färg när kollektionen skapas. */
export async function sparaPlagg(nr: string, d: PlaggIn, vem: string, modell: string | null = null): Promise<NwgPlaggData> {
  const data: NwgPlaggData = {
    namn: d.namn,
    modell,
    matt: "administrerat",
    langdCm: null,
    breddCm: d.breddCm,
    hojdCm: d.hojdCm,
    zoner: d.zoner.map((z) => ({ id: z.id, yta: ZON_NAMN[z.id], vy: ZON_VY[z.id], kalla: "förslag" as const, x: z.x, y: z.y, w: z.w, h: z.h, breddCm: z.breddCm, hojdCm: z.hojdCm, ...(z.snorenOvanpa ? { snorenOvanpa: true } : {}) })),
    hinder: d.hinder,
    utan: [],
  };
  await query(
    "INSERT INTO nwg_plagg_admin (nr, data, andrad_av, andrad_at) VALUES ($1, $2, $3, now()) ON CONFLICT (nr) DO UPDATE SET data = EXCLUDED.data, andrad_av = EXCLUDED.andrad_av, andrad_at = now()",
    [nr, JSON.stringify(data), vem],
  );
  g.nwgPlagg = undefined;
  await laddaPlaggAdmin();
  return data;
}

/** Tar bort det administrerade: plagget går tillbaka till lib/nwg/plagg.json (eller blir ovalbart om det inte finns där). */
export async function aterstallPlagg(nr: string): Promise<void> {
  await query("DELETE FROM nwg_plagg_admin WHERE nr = $1", [nr]);
  g.nwgPlagg = undefined;
  await laddaPlaggAdmin();
}
