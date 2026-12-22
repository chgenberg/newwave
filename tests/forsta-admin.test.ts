import "./hjalp";
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { farLank, forstaAdminer, geForstaAdmin, vantandeBolag } from "@/lib/konto/forstaAdmin";
import { medlemskap, sattRoll, sattStatus, senasteHandelser, skapaAnvandare, taBortUrBolag } from "@/lib/konto/repo";
import { stang, testdatabas, tomKonton } from "./hjalp";

before(testdatabas);
beforeEach(tomKonton);
afterEach(() => {
  delete process.env.FORSTA_ADMIN;
});
after(stang);

const roller = async (id: string) => (await medlemskap(id)).map((m) => [m.companyId, m.role, m.source]);

test("FORSTA_ADMIN läses som e-post:bolag, och det som inte stämmer hoppas över", () => {
  assert.deepEqual(forstaAdminer(" Anna@Exempel.se:craft , bo@exempel.se:Merch-Mechanics,craft,inte en adress:craft,x@y:craft"), [
    { epost: "anna@exempel.se", bolag: "craft" },
    { epost: "bo@exempel.se", bolag: "merch-mechanics" },
  ]);
  assert.deepEqual(forstaAdminer(""), []);
  assert.deepEqual(forstaAdminer(undefined), []);
});

test("utan variabeln, eller med någon annans adress, blir ingen administratör", async () => {
  const anna = await skapaAnvandare({ email: "anna@exempel.se" });
  assert.deepEqual(await geForstaAdmin(anna.id), []);
  process.env.FORSTA_ADMIN = "bo@exempel.se:craft";
  assert.deepEqual(await vantandeBolag("anna@exempel.se"), []);
  assert.deepEqual(await geForstaAdmin(anna.id), []);
  assert.deepEqual(await roller(anna.id), []);
});

test("adressen blir administratör i bolaget vid första inloggningen, och det loggas", async () => {
  process.env.FORSTA_ADMIN = "anna@exempel.se:craft,anna@exempel.se:finns-inte";
  assert.deepEqual(await vantandeBolag("ANNA@exempel.se"), ["craft"]);
  const anna = await skapaAnvandare({ email: "anna@exempel.se" });
  assert.deepEqual(await geForstaAdmin(anna.id), ["craft"]);
  assert.deepEqual(await roller(anna.id), [["craft", "admin", "manuell"]]);
  const [h] = await senasteHandelser("craft");
  assert.equal(h.action, "forsta_admin");
  assert.equal(h.email, "anna@exempel.se");
  assert.deepEqual(await geForstaAdmin(anna.id), [], "bara en gång");
});

test("har bolaget redan en administratör händer ingenting; en avstängd administratör räknas inte", async () => {
  process.env.FORSTA_ADMIN = "bo@exempel.se:craft";
  const anna = await skapaAnvandare({ email: "anna@exempel.se" });
  await sattRoll(anna.id, "craft", "admin");
  const bo = await skapaAnvandare({ email: "bo@exempel.se" });
  await sattRoll(bo.id, "craft", "designer");
  assert.deepEqual(await geForstaAdmin(bo.id), []);
  assert.deepEqual(await roller(bo.id), [["craft", "designer", "manuell"]]);
  await sattStatus(anna.id, "avstangd");
  assert.deepEqual(await geForstaAdmin(bo.id), ["craft"]);
  assert.deepEqual(await roller(bo.id), [["craft", "admin", "manuell"]]);
});

test("den som en gång blivit första administratör och tagits bort kommer inte in igen med variabeln", async () => {
  process.env.FORSTA_ADMIN = "anna@exempel.se:craft";
  const anna = await skapaAnvandare({ email: "anna@exempel.se" });
  await geForstaAdmin(anna.id);
  await taBortUrBolag(anna.id, "craft");
  assert.deepEqual(await geForstaAdmin(anna.id), []);
  assert.deepEqual(await roller(anna.id), []);
});

test("två adresser som loggar in samtidigt: bara en blir den första", async () => {
  process.env.FORSTA_ADMIN = "anna@exempel.se:craft,bo@exempel.se:craft";
  const [anna, bo] = [await skapaAnvandare({ email: "anna@exempel.se" }), await skapaAnvandare({ email: "bo@exempel.se" })];
  const ut = await Promise.all([geForstaAdmin(anna.id), geForstaAdmin(bo.id)]);
  assert.equal(ut.flat().length, 1);
});

test("en inloggningslänk ges bara till den som har ett bolag eller är den första administratören", async () => {
  assert.equal(await farLank("okand@exempel.se"), null);
  const utan = await skapaAnvandare({ email: "utan@exempel.se" });
  assert.equal(await farLank("utan@exempel.se"), null, "ett konto utan bolag");
  await sattRoll(utan.id, "craft", "designer");
  assert.equal((await farLank("UTAN@exempel.se"))?.id, utan.id);
  await sattStatus(utan.id, "avstangd");
  assert.equal(await farLank("utan@exempel.se"), null, "avstängd");
  process.env.FORSTA_ADMIN = "anna@exempel.se:craft";
  assert.equal((await farLank("anna@exempel.se"))?.email, "anna@exempel.se", "skapas när den ber om sin första länk");
  assert.equal(await farLank("bo@exempel.se"), null);
});
