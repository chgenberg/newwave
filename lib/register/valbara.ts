import { tillatnaKlubbar } from "@/lib/konto/repo";
import { type ClubItem, registerIndex } from "@/lib/newwave/clubRegistry";
import { avvisade, godkandaProfiler, loggaAdress } from "./profil";

/**
 * Klubbarna att välja i studion: registrets index med de godkända uppgifterna ur klubbregistret, och bolagets egna och
 * importerade klubbar. Avvisade klubbar och andra bolags egna är inte med. Ges till `queryClubs`.
 */
export async function valbara(bolag: string | null): Promise<(items: ClubItem[]) => ClubItem[]> {
  const [profiler, nej, index] = await Promise.all([godkandaProfiler(), avvisade(), registerIndex()]);
  const iIndex = new Set(index?.items.map((c) => c.id));
  const egna = [...profiler.values()].filter((p) => !iIndex.has(p.id) && p.source !== "register" && p.namn && p.marke);
  const alla = [...iIndex, ...egna.map((p) => p.id)];
  // Går frågan inte att ställa visas bara de gemensamma klubbarna.
  const far = new Set(bolag ? await tillatnaKlubbar(bolag, alla).catch(() => [...iIndex]) : []);
  const godkand = (id: string, marke: string) => ({ logo: loggaAdress(id, marke), vector: { k: "godkand" as const } });
  return (items) => [
    ...items
      .filter((c) => far.has(c.id) && !nej.has(c.id))
      .map((c) => {
        const p = profiler.get(c.id);
        return p ? { ...c, name: p.namn ?? c.name, ...(p.farger.length ? { colors: p.farger } : {}), ...(p.marke ? godkand(c.id, p.marke) : {}) } : c;
      }),
    ...egna.filter((p) => far.has(p.id)).map((p): ClubItem => ({ id: p.id, name: p.namn!, county: "", municipality: p.ort ?? "", sport: p.sport ?? "", org: "", url: "", host: "", colors: p.farger, ...godkand(p.id, p.marke!) })),
  ];
}
