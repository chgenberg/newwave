import { kontoNyckel, KAKA } from "@/lib/konto/kaka";
import { sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";

/** Kakan för en inloggad testanvändare med rollen i bolaget. Importera ./hjalp före den här filen. */
export async function inloggadSom(roll: Roll, bolag = "craft"): Promise<string> {
  const a = await skapaAnvandare({ email: `${roll}-${bolag}@exempel.se`, name: roll });
  await sattRoll(a.id, bolag, roll);
  const s = await skapaSession(a.id, "test", bolag);
  return `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
}
