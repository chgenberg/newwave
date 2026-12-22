import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { behorigFran } from "@/lib/konto/atkomst";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { anvandarensKund, kund, kunder, sattKund, sparaKund, taBortKund } from "@/lib/konto/kund";
import { anvandarensKlubbar, anvandarensTillatna, bolagetsAnvandare, medlemskap, sattAnvandarensKlubbar, sattKlubbar, sattRatt, sattRoll, skapaAnvandare, skapaSession, synkaEntra, taBortUrBolag } from "@/lib/konto/repo";
import { arPersonalMed, behorigheterMed, justerbara, ROLLER, type Roll } from "@/lib/konto/roller";
import { hemFor } from "@/lib/konto/session";
import { sessionskaka } from "@/lib/konto/token";
import { query } from "@/lib/poc/db";
import { stang, testdatabas, tomKonton } from "./hjalp";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE kunder CASCADE");
});
after(stang);

async function person(epost: string, roll: Roll, bolag = "craft") {
  const u = await skapaAnvandare({ email: epost });
  await sattRoll(u.id, bolag, roll);
  return u;
}
/** Ett anrop med användarens inloggning i bolaget. */
async function anrop(userId: string, bolag: string) {
  const s = await skapaSession(userId, "lank", bolag);
  return new Request("http://localhost/api", { headers: { cookie: `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}` } });
}
const egna = async (id: string, bolag = "craft") => (await medlemskap(id)).find((m) => m.companyId === bolag)!.behorigheter;

test("rollen är standard, och ett val lägger till eller tar bort behörigheter", () => {
  assert.deepEqual([...behorigheterMed("granskare", { godkanna: false })].includes("godkanna"), false);
  assert.ok(behorigheterMed("granskare", { bestalla: true }).includes("bestalla"));
  assert.ok(behorigheterMed("lasare", { godkanna: true }).includes("godkanna"));
  assert.equal(behorigheterMed("klubb", { priser: false }).includes("priser"), false);
  // Administratören har alltid allt, och en roll med klubbspärr kan aldrig bli personal.
  assert.equal(behorigheterMed("admin", { godkanna: false, priser: false }).length, behorigheterMed("admin").length);
  for (const r of ["saljare", "partner", "klubb"] as const) assert.equal(arPersonalMed(behorigheterMed(r, { redigera: true, godkanna: true, publicera: true })), false);
  for (const r of ROLLER) assert.ok(behorigheterMed(r).includes("priser"), `${r} ser priser som förut`);
  assert.deepEqual([...justerbara("admin")], []);
});

test("valet sparas för personen i bolaget, och gäller bara så länge rollen är densamma", async () => {
  const u = await person("johan@exempel.se", "designer");
  await sattRoll(u.id, "merch-mechanics", "designer");
  assert.equal(await sattRatt(u.id, "craft", "priser", false, "admin"), true);
  assert.equal(await sattRatt(u.id, "craft", "bestalla", true, "admin"), true);
  assert.equal((await egna(u.id)).includes("priser"), false);
  assert.ok((await egna(u.id)).includes("bestalla"));
  assert.ok((await egna(u.id, "merch-mechanics")).includes("priser"), "det andra bolaget är orört");
  assert.equal((await bolagetsAnvandare("craft"))[0].behorigheter.includes("priser"), false);
  await sattRoll(u.id, "craft", "granskare");
  assert.ok((await egna(u.id)).includes("priser"), "den nya rollens standard");
  await sattRoll(u.id, "craft", "designer");
  await sattRatt(u.id, "craft", "priser", true, "admin");
  assert.equal((await query("SELECT 1 FROM member_rights WHERE user_id = $1 AND ratt = 'priser'", [u.id])).length, 0, "tillbaka till standard lämnar ingen rad");
});

test("det som inte får ändras för rollen avvisas", async () => {
  const admin = await person("elin@exempel.se", "admin");
  const klubb = await person("kansliet@exempel.se", "klubb");
  assert.equal(await sattRatt(admin.id, "craft", "priser", false, null), false);
  assert.equal(await sattRatt(klubb.id, "craft", "godkanna", true, null), false);
  assert.equal(await sattRatt(klubb.id, "merch-mechanics", "priser", false, null), false, "inte medlem i bolaget");
});

test("valet överlever att rollerna från Microsoft skrivs om vid inloggningen", async () => {
  const u = await skapaAnvandare({ email: "sara@exempel.se" });
  await synkaEntra(u.id, ["craft.granskare"]);
  await sattRatt(u.id, "craft", "publicera", false, "admin");
  await synkaEntra(u.id, ["craft.granskare"]);
  assert.equal((await egna(u.id)).includes("publicera"), false);
});

test("en route ser personens rättigheter: fel roll och fel bolag nekas", async () => {
  const sara = await person("sara@exempel.se", "granskare");
  assert.ok(await behorigFran(await anrop(sara.id, "craft"), "godkanna"));
  await sattRatt(sara.id, "craft", "godkanna", false, null);
  assert.equal(await behorigFran(await anrop(sara.id, "craft"), "godkanna"), null);
  assert.ok(await behorigFran(await anrop(sara.id, "craft"), ["godkanna", "publicera"]), "någon av flera räcker");
  assert.equal(await behorigFran(await anrop(sara.id, "merch-mechanics"), "publicera"), null, "inte medlem i bolaget");
  assert.equal(await behorigFran(new Request("http://localhost/api"), "publicera"), null, "inte inloggad");
});

test("läsaren börjar på översikten, den med klubbspärr i portalen och personalen på dashboarden", () => {
  assert.equal(hemFor("lasare"), "/newwave/craft/oversikt");
  assert.equal(hemFor("lasare", behorigheterMed("lasare", { godkanna: true })), "/newwave/craft");
  assert.equal(hemFor("partner"), "/portal");
  assert.equal(hemFor("designer"), "/newwave/craft");
});

test("en kund är ett företag med flera användare, och alla når företagets klubbar", async () => {
  const [a, b] = [await person("nordisk@exempel.se", "partner"), await person("lisa@exempel.se", "partner")];
  await sattAnvandarensKlubbar(a.id, "craft", ["gammal-klubb"]);
  const k = (await sparaKund({ companyId: "craft", typ: "partner", namn: "Nordisk Profil", klubbar: ["aik", "djurgarden"], av: "admin" }))!;
  await sattKund(a.id, "craft", k.id);
  await sattKund(b.id, "craft", k.id);
  assert.deepEqual(await anvandarensKlubbar(a.id, "craft"), ["aik", "djurgarden"]);
  assert.deepEqual(await anvandarensKlubbar(b.id, "craft"), ["aik", "djurgarden"]);
  assert.deepEqual((await kund(k.id, "craft"))?.anvandare.sort(), [a.id, b.id].sort());
  await sattKlubbar("craft", ["aik"]);
  assert.deepEqual(await anvandarensTillatna({ userId: a.id, companyId: "craft", roll: "partner" }, ["aik", "djurgarden", "gammal-klubb"]), ["aik"], "bolagets lista går först");
  await sattKund(b.id, "craft", null);
  assert.deepEqual(await anvandarensKlubbar(b.id, "craft"), []);
  await taBortKund(k.id, "craft");
  assert.deepEqual(await anvandarensKlubbar(a.id, "craft"), ["gammal-klubb"], "tillbaka till de egna");
});

test("den som byter roll lämnar företaget: en partner som blir säljare når inte partnerns klubbar", async () => {
  const u = await person("nordisk@exempel.se", "partner");
  const k = (await sparaKund({ companyId: "craft", typ: "partner", namn: "Nordisk Profil", klubbar: ["aik"], av: "admin" }))!;
  await sattKund(u.id, "craft", k.id);
  assert.equal((await anvandarensKund(u.id, "craft"))?.id, k.id);
  // Rollen kan ändras på fler sätt än i listan: en ny inbjudan, eller Microsoft vid inloggningen.
  for (const roll of ["saljare", "klubb", "designer"] as const) {
    await sattRoll(u.id, "craft", roll);
    assert.equal(await anvandarensKund(u.id, "craft"), null, roll);
    assert.deepEqual(await anvandarensKlubbar(u.id, "craft"), [], roll);
    assert.deepEqual((await kund(k.id, "craft"))?.anvandare, [], roll);
  }
});

test("kunden hör till sitt bolag, och namnet är unikt i bolaget", async () => {
  const k = (await sparaKund({ companyId: "craft", typ: "klubb", namn: "Storängens IF", klubbar: [], av: "admin" }))!;
  assert.equal(await sparaKund({ companyId: "craft", typ: "partner", namn: "storängens if", klubbar: [], av: "admin" }), null);
  assert.ok(await sparaKund({ companyId: "merch-mechanics", typ: "klubb", namn: "Storängens IF", klubbar: [], av: "admin" }));
  assert.equal(await kund(k.id, "merch-mechanics"), null);
  assert.equal((await kunder("merch-mechanics")).length, 1);
  const u = await person("kansliet@exempel.se", "klubb", "merch-mechanics");
  await assert.rejects(sattKund(u.id, "merch-mechanics", k.id), /finns inte/);
  await assert.rejects(sparaKund({ id: k.id, companyId: "merch-mechanics", typ: "klubb", namn: "Tagen", klubbar: [], av: "x" }), /finns inte/);
});

test("den som tas bort ur bolaget tappar sina klubbar, rättigheter och sitt företag där", async () => {
  const u = await person("nordisk@exempel.se", "partner");
  const k = (await sparaKund({ companyId: "craft", typ: "partner", namn: "Nordisk Profil", klubbar: ["aik"], av: "admin" }))!;
  await sattKund(u.id, "craft", k.id);
  await sattAnvandarensKlubbar(u.id, "craft", ["djurgarden"]);
  await sattRatt(u.id, "craft", "priser", false, null);
  await taBortUrBolag(u.id, "craft");
  await sattRoll(u.id, "craft", "partner");
  assert.deepEqual(await anvandarensKlubbar(u.id, "craft"), []);
  assert.equal(await anvandarensKund(u.id, "craft"), null);
  assert.ok((await egna(u.id)).includes("priser"));
});
