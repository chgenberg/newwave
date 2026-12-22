import { bolagetsWordmarks } from "@/lib/newwave/wordmark/store";
import { TEMPLATES } from "@/lib/newwave/wordmark/templates";

/** Wordmarken som går att välja i ett förslag för bolaget: bolagets egna först, det senast sparade överst, sedan de inbyggda. */
export async function forslagsmallar(companyId: string): Promise<{ id: string; namn: string; stil: string }[]> {
  const syns = (t: { hidden?: boolean; style: string }) => !t.hidden && t.style !== "Rygg";
  const egna = (await bolagetsWordmarks(companyId)).filter(syns).reverse();
  const har = new Set(egna.map((t) => t.id));
  return [...egna, ...TEMPLATES.filter((t) => syns(t) && !har.has(t.id))].map((t) => ({ id: t.id, namn: t.name, stil: t.style }));
}
export const mallnamn = async (companyId: string) => new Map((await forslagsmallar(companyId)).map((t) => [t.id, t.namn]));
