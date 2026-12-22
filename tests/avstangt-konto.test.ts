import "./hjalp";
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { behorigFran } from "@/lib/konto/atkomst";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { bolagetsAnvandare, bytBolag, inloggning, medlemskap, sattRatt, sattRoll, skapaAnvandare, skapaSession, stangAvKonto, synkaEntra, taBortUrBolag } from "@/lib/konto/repo";
import { sessionskaka } from "@/lib/konto/token";
import { query } from "@/lib/poc/db";
import { proxy } from "@/proxy";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Ett konto som administratören stänger av tillfälligt: i det bolaget, direkt, och utan att något annat ändras. */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  process.env.DEMO_PASSWORD = "demolösenordet";
});
afterEach(() => void delete process.env.DEMO_PASSWORD);
after(stang);

async function session(userId: string, bolag: string) {
  const s = await skapaSession(userId, "test", bolag);
  return { id: s.id, cookie: `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}` };
}
const far = async (cookie: string) => (await behorigFran(new Request("http://localhost/x", { headers: { cookie } }), "design"))?.companyId ?? null;
const proxyns = async (adress: string, cookie: string) => (await proxy(new NextRequest(`http://localhost:3000${adress}`, { headers: { cookie } }))).status;

test("sessionerna i bolaget slutar gälla direkt, och andra bolag påverkas inte", async () => {
  const anna = await skapaAnvandare({ email: "anna@exempel.se", name: "Anna" });
  await sattRoll(anna.id, "craft", "designer");
  await sattRoll(anna.id, "merch-mechanics", "designer");
  const [iCraft, iMerch] = [await session(anna.id, "craft"), await session(anna.id, "merch-mechanics")];
  assert.deepEqual([await far(iCraft.cookie), await far(iMerch.cookie)], ["craft", "merch-mechanics"]);
  // Proxyn har läget i minnet innan kontot stängs av: det får inte räcka i trettio sekunder till.
  assert.equal(await proxyns("/api/v1/craft/clubs", iCraft.cookie), 200);

  assert.equal(await stangAvKonto(anna.id, "craft", true, "admin-1"), true);
  assert.equal(await inloggning(iCraft.id), null);
  assert.equal(await far(iCraft.cookie), null);
  assert.equal(await proxyns("/api/v1/craft/clubs", iCraft.cookie), 401);
  assert.equal(await far(iMerch.cookie), "merch-mechanics");
  assert.equal(await proxyns("/api/v1/craft/clubs", iMerch.cookie), 200);
  // Från det andra bolaget går det inte att byta tillbaka, och en ny inloggning når bara det andra bolaget.
  assert.equal(await bytBolag(iMerch.id, "craft"), false);
  assert.deepEqual((await medlemskap(anna.id)).map((m) => m.companyId), ["merch-mechanics"]);
  assert.equal(await far((await session(anna.id, "craft")).cookie), null);
});

test("rollen och rättigheterna finns kvar, och kontot går att slå på igen", async () => {
  const anna = await skapaAnvandare({ email: "anna@exempel.se" });
  await sattRoll(anna.id, "craft", "designer");
  await sattRatt(anna.id, "craft", "publicera", true, "admin-1");
  await stangAvKonto(anna.id, "craft", true, "admin-1");
  assert.equal(await stangAvKonto(anna.id, "craft", true, "admin-1"), false, "redan avstängt");
  const rad = async () => (await bolagetsAnvandare("craft")).find((u) => u.id === anna.id)!;
  assert.deepEqual([(await rad()).avstangd, (await rad()).role, (await rad()).behorigheter.includes("publicera")], [true, "designer", true]);
  // Rättigheterna går att ändra medan kontot är avstängt.
  assert.equal(await sattRatt(anna.id, "craft", "publicera", false, "admin-1"), true);
  assert.equal(await stangAvKonto(anna.id, "craft", false, "admin-1"), true);
  assert.deepEqual([(await rad()).avstangd, (await rad()).behorigheter.includes("publicera")], [false, false]);
  assert.equal(await far((await session(anna.id, "craft")).cookie), "craft");
});

test("Microsoft släpper inte in den avstängda igen, och en roll som administratören gett skrivs inte över", async () => {
  const [entra, manuell] = [await skapaAnvandare({ email: "entra@exempel.se" }), await skapaAnvandare({ email: "manuell@exempel.se" })];
  await sattRoll(entra.id, "craft", "designer", "entra");
  await sattRoll(manuell.id, "craft", "lasare");
  for (const u of [entra, manuell]) await stangAvKonto(u.id, "craft", true, "admin-1");
  assert.deepEqual(await synkaEntra(entra.id, ["craft.admin"]), []);
  assert.deepEqual(await synkaEntra(manuell.id, ["craft.admin"]), []);
  assert.equal(await far((await session(entra.id, "craft")).cookie), null);
  await stangAvKonto(manuell.id, "craft", false, "admin-1");
  assert.equal((await medlemskap(manuell.id))[0].role, "lasare");
});

test("den som inte hör till bolaget går inte att stänga av där, och en borttagen lämnar inget kvar", async () => {
  const anna = await skapaAnvandare({ email: "anna@exempel.se" });
  await sattRoll(anna.id, "craft", "designer");
  assert.equal(await stangAvKonto(anna.id, "merch-mechanics", true, "admin-2"), false);
  assert.equal(await far((await session(anna.id, "craft")).cookie), "craft");
  await stangAvKonto(anna.id, "craft", true, "admin-1");
  await taBortUrBolag(anna.id, "craft");
  assert.equal((await query("SELECT 1 FROM medlem_avstangd WHERE user_id = $1", [anna.id])).length, 0);
});
