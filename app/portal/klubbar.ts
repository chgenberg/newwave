import { klubbarMedSortiment } from "@/lib/b2b/order";
import { anvandarensKlubbar } from "@/lib/konto/repo";
import { arKlubbsparr } from "@/lib/konto/roller";
import { kravBehorighet } from "@/lib/konto/session";

/** Den inloggade i portalen och klubbarna den når: de egna för den med klubbspärr, annars bolagets. */
export async function portalen(till: string) {
  const inne = await kravBehorighet("bestalla", till);
  const sparr = arKlubbsparr(inne.role) ? await anvandarensKlubbar(inne.user.id, inne.company.id) : undefined;
  const klubbar = await klubbarMedSortiment(inne.company.id, sparr);
  return { inne, sparr, klubbar };
}
