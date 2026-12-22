import { query } from "@/lib/poc/db";
import { saljfil } from "@/lib/salj/fil";
import { rita } from "@/lib/salj/rita";
import { dokumentsidor, sidforslag } from "@/lib/salj/sidor";
import { type Forslag, forslagetsUnderlag } from "./forslag";

/** Förslaget som PDF i A4, på kundens språk och i samma form som säljbladen (lib/salj): rubriken, meddelandet, produkterna och hur man beställer. */
export async function forslagPdf(f: Forslag): Promise<Buffer> {
  const [u, [bolag]] = await Promise.all([forslagetsUnderlag(f, { namn: f.saljare, epost: f.epost }), query<{ name: string }>("SELECT name FROM companies WHERE id = $1", [f.companyId])]);
  const klubb = u.klubbar[0];
  if (!klubb?.varor.length) throw new Error("Förslaget har inga produkter kvar.");
  const av = bolag?.name ?? "";
  const sidor = dokumentsidor(sidforslag(u, { slag: "blad", titel: f.rubrik, datum: new Date(f.createdAt), avsandare: [f.saljare, av].filter(Boolean).join(", "), meddelande: f.meddelande, forslag: true }), []).map((s) => (s.slag === "produkter" ? { ...s, rubrik: f.rubrik } : s));
  return saljfil({ ytor: rita(sidor.filter((s) => s.med), "blad"), companyId: f.companyId, titel: f.rubrik, av, farger: klubb.farger, ...(klubb.land ? { land: klubb.land } : {}) }, "pdf");
}
