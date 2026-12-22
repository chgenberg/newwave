import { kontoNyckel, KAKA } from "@/lib/konto/kaka";
import { sattAnvandarensKlubbar, sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";

/** Kakan för en inloggad testanvändare med rollen i bolaget, och klubbarna den når när rollen har klubbspärr. Importera ./hjalp före den här filen. */
export async function inloggadSom(roll: Roll, bolag = "craft", klubbar: string[] = []): Promise<string> {
  const a = await skapaAnvandare({ email: `${roll}-${bolag}@exempel.se`, name: roll });
  await sattRoll(a.id, bolag, roll);
  if (klubbar.length) await sattAnvandarensKlubbar(a.id, bolag, klubbar);
  const s = await skapaSession(a.id, "test", bolag);
  return `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
}
