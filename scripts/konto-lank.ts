// En inloggningslänk i terminalen, för den som driver sajten: när varken mejlen (RESEND_API_KEY) eller Microsoft
// (ENTRA_*) är inställda än och den första administratören ska in. Körs i tjänstens skal, där databasen nås:
//   JITI_ALIAS='{"@/":"/app/"}' node node_modules/.bin/jiti scripts/konto-lank.ts namn@bolaget.se
// Länken gäller i 20 minuter och en gång. Den ges bara till en användare i något bolag, eller till adressen i
// FORSTA_ADMIN (lib/konto/forstaAdmin.ts), och skrivs i händelseloggen. Lämna den bara till personen själv.
import { farLank } from "@/lib/konto/forstaAdmin";
import { giltigEpost, logga, skapaLank } from "@/lib/konto/repo";
import { SITE } from "@/lib/newwave/site";

try {
  process.loadEnvFile(".env.local");
} catch {}

async function main() {
  const epost = process.argv[2] ?? "";
  if (!giltigEpost(epost)) throw new Error("Ange e-postadressen: scripts/konto-lank.ts namn@bolaget.se");
  const user = await farLank(epost);
  if (!user) throw new Error("Adressen hör inte till något bolag och står inte i FORSTA_ADMIN (eller är bolaget redan med en administratör).");
  const nyckel = await skapaLank(user.id, null);
  await logga({ userId: user.id, companyId: null, action: "inloggningslank", detail: { via: "skript" } });
  console.log(`${SITE}/konto/lank?${new URLSearchParams({ nyckel })}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
