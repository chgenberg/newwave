import { klubbarMedSortiment } from "@/lib/b2b/order";
import { query } from "@/lib/poc/db";
import { listaRegister, synkaRegister } from "@/lib/register/klubbar";
import { type Saljare, minaKlubbar } from "@/lib/salj/atkomst";

/** Vem förslaget kan gå till, för den som är inloggad. */
export type Mottagare = { id: string; namn: string; ort: string; /** Publicerade produkter i klubben. */ produkter: number };
const MAX = 40;

/** Klubbarna i registret som personen får göra förslag till: säljaren och partnern sina egna, personalen bolagets. */
export async function sokMottagare(s: Saljare, q: string): Promise<Mottagare[]> {
  const sok = q.trim().slice(0, 80);
  let klubbar: { id: string; namn: string; ort: string }[];
  if (s.insyn) {
    // De egna klubbarna är få: alla hämtas, och de utan rad i registret får namnet från sina produkter.
    const mina = await minaKlubbar(s, s.insyn.klubbar);
    const rader = await query<{ id: string; namn: string | null; ort: string | null }>("SELECT club_id AS id, coalesce(name, reg_name) AS namn, coalesce(city, reg_municipality) AS ort FROM club_registry WHERE club_id = ANY($1)", [mina]);
    const reg = new Map(rader.map((r) => [r.id, r]));
    klubbar = mina.map((id) => ({ id, namn: reg.get(id)?.namn ?? "", ort: reg.get(id)?.ort ?? "" }));
  } else {
    await synkaRegister().catch(() => null);
    klubbar = (await listaRegister({ bolag: s.v.companyId, limit: MAX, ...(sok ? { q: sok } : {}) })).klubbar.map((k) => ({ id: k.id, namn: k.namn, ort: k.ort ?? "" }));
  }
  const med = new Map((await klubbarMedSortiment(s.v.companyId, klubbar.map((k) => k.id))).map((k) => [k.id, k]));
  const alla = klubbar.map((k): Mottagare => ({ ...k, namn: k.namn || (med.get(k.id)?.namn ?? k.id), produkter: med.get(k.id)?.produkter ?? 0 }));
  const liten = sok.toLocaleLowerCase("sv-SE");
  return (s.insyn && liten ? alla.filter((k) => `${k.namn} ${k.ort}`.toLocaleLowerCase("sv-SE").includes(liten)) : alla).sort((a, b) => a.namn.localeCompare(b.namn, "sv"));
}
