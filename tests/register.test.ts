import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { registerIndex } from "@/lib/newwave/clubRegistry";
import { query } from "@/lib/poc/db";
import { avvisaKlubb, godkannKlubb, historik, laggTillKlubb, listaRegister, logga, regKlubb, sparaKlubb, synkaRegister } from "@/lib/register/klubbar";
import { importera, tolkaRader } from "@/lib/register/importera";
import { laggMarke } from "@/lib/register/marke";
import { lasCsv } from "@/lib/register/tabell";
import { stang, testdatabas } from "./hjalp";

/** Klubbregistret i databasen (krav 2): synken, granskningen, ändringarna, nya klubbar, importen och filtren. */

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE club_registry, club_registry_log, register_meta");
});
after(stang);

test("en ny klubb: typ, smeknamn, land och färger; läget går från ny till godkänd till ändrad", async () => {
  const k = await laggTillKlubb({ namn: "Svenska Innebandyförbundet", typ: "forbund", smeknamn: "SIBF", land: "SE", farger: ["#003399", "#ffcc00", "fel"] }, "u1");
  assert.equal(k.typ, "forbund");
  assert.equal(k.smeknamn, "SIBF");
  assert.equal(k.status, "ny");
  assert.deepEqual(k.farger, ["#003399", "#FFCC00"]);
  assert.equal(k.source, "manuell");

  // En ändring av en ny klubb håller den ny.
  assert.equal((await sparaKlubb(k.id, { ort: "Solna" }, "u1"))?.status, "ny");
  assert.equal(await godkannKlubb(k.id, "u2"), true);
  const g = await regKlubb(k.id);
  assert.equal(g?.status, "godkand");
  assert.equal(g?.godkandAv, "u2");
  // En ändring efter godkännandet kräver en ny granskning.
  const a = await sparaKlubb(k.id, { smeknamn: "Förbundet" }, "u1");
  assert.equal(a?.status, "andrad");
  assert.equal(a?.smeknamn, "Förbundet");
  // Tomt fält tar bort ändringen.
  assert.equal((await sparaKlubb(k.id, { smeknamn: "" }, "u1"))?.smeknamn, undefined);
  assert.equal(await avvisaKlubb(k.id, "u2", "Dubblett"), true);
  assert.equal((await regKlubb(k.id))?.anteckning, "Dubblett");
  assert.deepEqual(
    (await historik(k.id)).map((h) => h.action),
    ["avvisad", "andrad", "andrad", "godkand", "andrad", "tillagd"],
  );
});

test("en ogiltig webbadress, typ eller land sparas inte som den är", async () => {
  const k = await laggTillKlubb({ namn: "Testklubben", typ: "skräp" as never, land: "XX" as never, webb: "javascript:alert(1)" }, "u1");
  assert.equal(k.typ, "klubb");
  assert.equal(k.land, "SE");
  assert.equal(k.webb, undefined);
  assert.equal((await sparaKlubb(k.id, { webb: "https://testklubben.se" }, "u1"))?.webb, "https://testklubben.se");
});

test("importen ur CSV: tyska klubbar med land och färger, rader utan namn hoppas över", async () => {
  const csv = "\uFEFFnamn;typ;smeknamn;land;sport;ort;färger\nFC St. Pauli;klubb;Kiezkicker;de;Fußball;Hamburg;#5C3A21 #FFFFFF\n;klubb;;DE;;;\nBorussia Dortmund;klubb;BVB;DE;Fußball;Dortmund;#FDE100|#000000\n";
  const t = tolkaRader(lasCsv(csv));
  assert.ok("rader" in t);
  assert.deepEqual(t.fel, [{ rad: 3, namn: "", skal: "saknar namn" }]);
  const prov = await importera(t.rader, { anvandare: "u1", fel: t.fel, prov: true });
  assert.deepEqual([prov.nya, (await listaRegister({ land: "DE" })).totalt], [2, 0], "provet sparar inget");
  const svar = await importera(t.rader, { anvandare: "u1", fel: t.fel });
  assert.deepEqual([svar.nya, svar.andrade, svar.fel.length], [2, 0, 1]);
  const de = await listaRegister({ land: "DE" });
  assert.equal(de.totalt, 2);
  const pauli = de.klubbar.find((k) => k.namn === "FC St. Pauli");
  assert.equal(pauli?.smeknamn, "Kiezkicker");
  assert.equal(pauli?.ort, "Hamburg");
  assert.equal(pauli?.source, "import");
  assert.match(pauli?.id ?? "", /^de-fc-st-pauli-[0-9a-f]{6}$/);
  assert.deepEqual(de.klubbar.find((k) => k.smeknamn === "BVB")?.farger, ["#FDE100", "#000000"]);
});

test("listan: filter på typ, land, läge och sökning; summorna per läge utan lägesfiltret", async () => {
  const a = await laggTillKlubb({ namn: "AIK", smeknamn: "Gnaget" }, "u1");
  await laggTillKlubb({ namn: "Göteborgsvarvet", typ: "event" }, "u1");
  await laggTillKlubb({ namn: "Hertha BSC", land: "DE" }, "u1");
  await godkannKlubb(a.id, "u2");
  assert.equal((await listaRegister({ typ: "event" })).totalt, 1);
  assert.equal((await listaRegister({ q: "gnaget" })).klubbar[0]?.namn, "AIK");
  const godkanda = await listaRegister({ status: "godkand" });
  assert.deepEqual(godkanda.klubbar.map((k) => k.namn), ["AIK"]);
  assert.deepEqual(godkanda.perStatus, { ny: 2, godkand: 1, andrad: 0, avvisad: 0 });
  assert.deepEqual((await listaRegister({})).perLand, { SE: 2, DE: 1 });
});

test("märket: en godkänd klubb som får ett nytt märke behöver granskas igen, och en fil som inte är en bild nekas", async () => {
  const k = await laggTillKlubb({ namn: "Loggklubben" }, "u1");
  await godkannKlubb(k.id, "u2");
  const vem = { userId: "u1", ratt: true };
  assert.ok("fel" in (await laggMarke(k.id, Buffer.from("<html></html>"), "text/html", vem)));
  assert.equal((await regKlubb(k.id))?.status, "godkand");
  assert.ok("marke" in (await laggMarke(k.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0H10V10H0Z" fill="#1B4F9C"/></svg>'), "image/svg+xml", vem)));
  assert.equal((await logga(k.id))?.typ, "image/svg+xml");
  const efter = await regKlubb(k.id);
  assert.deepEqual([efter?.harLogga, efter?.vektor, efter?.status], [true, true, "andrad"]);
});

test("synken: registrets index läggs in, och en granskad uppgift skrivs aldrig över", async (t) => {
  const index = await registerIndex();
  if (!index?.items.length) return t.skip("inget index på den här datorn");
  assert.equal(await synkaRegister(), index.items.length);
  const forsta = index.items[0];
  const k = await regKlubb(forsta.id);
  assert.equal(k?.namn, forsta.name);
  assert.equal(k?.status, "ny");
  await sparaKlubb(forsta.id, { namn: "Granskat namn" }, "u1");
  // Samma index en gång till: ingenting görs. Tvingad synk: grunduppgifterna uppdateras, det granskade står kvar.
  assert.equal(await synkaRegister(), index.items.length);
  await synkaRegister({ tvinga: true });
  assert.equal((await regKlubb(forsta.id))?.namn, "Granskat namn");
  assert.equal((await listaRegister({ limit: 1 })).totalt, index.items.length);
});

test("flödet: en godkänd tysk klubb går att använda, en ogranskad inte; godkända färger gäller för registrets klubbar", async (t) => {
  const { pocClub } = await import("@/lib/poc/build");
  const { glomProfiler } = await import("@/lib/register/profil");
  const k = await laggTillKlubb({ namn: "FC Provstadt", land: "DE", farger: ["#123456", "#ffffff"] }, "u1");
  glomProfiler();
  assert.equal(await pocClub(k.id), null);
  await godkannKlubb(k.id, "u2");
  glomProfiler();
  const c = await pocClub(k.id);
  assert.equal(c?.name, "FC Provstadt");
  assert.equal(c?.land, "DE");
  assert.deepEqual(c?.colors.slice(0, 2), ["#123456", "#FFFFFF"]);

  const index = await registerIndex();
  if (!index?.items.length) return t.skip("inget index på den här datorn");
  await synkaRegister();
  const forsta = index.items.find((i) => (i.colors ?? []).length) ?? index.items[0];
  glomProfiler();
  const fore = await pocClub(forsta.id);
  await sparaKlubb(forsta.id, { farger: ["#ABCDEF", "#000000"] }, "u1");
  glomProfiler();
  assert.deepEqual((await pocClub(forsta.id))?.colors, fore?.colors, "en ogranskad ändring används inte");
  await godkannKlubb(forsta.id, "u2");
  glomProfiler();
  assert.deepEqual((await pocClub(forsta.id))?.colors.slice(0, 2), ["#ABCDEF", "#000000"]);
});

test("smeknamnet som text i wordmarken, och godkända egna klubbar i klubbvalet", async () => {
  const { resolveText } = await import("@/components/poc/craft/variants");
  const { registryClubs } = await import("@/lib/poc/build");
  const { glomProfiler } = await import("@/lib/register/profil");
  assert.equal(resolveText({ from: "smeknamn" }, { name: "AIK", nickname: "Gnaget" }), "Gnaget");
  assert.equal(resolveText({ from: "smeknamn" }, { name: "AIK" }), undefined);
  const k = await laggTillKlubb({ namn: "FC Provstadt", land: "DE", smeknamn: "Die Probe", farger: ["#123456"] }, "u1");
  glomProfiler();
  assert.equal((await registryClubs()).some((r) => r[0] === k.id), false, "en ogranskad klubb syns inte");
  await godkannKlubb(k.id, "u2");
  const rad = (await registryClubs()).find((r) => r[0] === k.id);
  assert.equal(rad?.[1], "FC Provstadt");
  assert.equal(rad?.[9], "Die Probe");
});
