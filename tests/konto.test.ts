import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import {
  anvandare,
  anvandareMedEpost,
  anvandareMedIdentitet,
  anvandLank,
  avslutaSession,
  bolagen,
  bolagetsAnvandare,
  bolagetsKlubbar,
  bytBolag,
  entraRoller,
  inloggning,
  kopplaIdentitet,
  logga,
  medlemskap,
  rollerUrEntra,
  sattEntraRoll,
  sattKlubbar,
  sattRoll,
  sattStatus,
  senasteHandelser,
  skapaAnvandare,
  skapaLank,
  skapaSession,
  synkaEntra,
  taBortEntraRoll,
  taBortUrBolag,
} from "@/lib/konto/repo";
import { query } from "@/lib/poc/db";
import { stang, testdatabas, tomKonton } from "./hjalp";

before(testdatabas);
beforeEach(tomKonton);
after(stang);

test("de två bolagen finns från start", async () => {
  assert.deepEqual(
    (await bolagen()).map((b) => b.id),
    ["craft", "merch-mechanics"],
  );
});

test("en användare skapas en gång per e-postadress, oavsett versaler", async () => {
  const a = await skapaAnvandare({ email: "Anna.Berg@Craft.se", name: "Anna Berg" });
  const b = await skapaAnvandare({ email: "anna.berg@craft.se", name: "Annat namn" });
  assert.equal(a.id, b.id);
  assert.equal(b.name, "Anna Berg");
  assert.equal(a.email, "anna.berg@craft.se");
  assert.equal((await anvandareMedEpost("ANNA.BERG@craft.se"))?.id, a.id);
  await assert.rejects(skapaAnvandare({ email: "inte en adress" }));
});

test("roll per bolag, och bara bolagets användare listas", async () => {
  const anna = await skapaAnvandare({ email: "anna@craft.se", name: "Anna" });
  const bo = await skapaAnvandare({ email: "bo@mm.se", name: "Bo" });
  await sattRoll(anna.id, "craft", "admin");
  await sattRoll(anna.id, "merch-mechanics", "lasare");
  await sattRoll(bo.id, "merch-mechanics", "designer");
  assert.deepEqual(
    (await medlemskap(anna.id)).map((m) => [m.companyId, m.role]),
    [
      ["craft", "admin"],
      ["merch-mechanics", "lasare"],
    ],
  );
  assert.deepEqual(
    (await bolagetsAnvandare("craft")).map((u) => u.email),
    ["anna@craft.se"],
  );
  assert.deepEqual(
    (await bolagetsAnvandare("merch-mechanics")).map((u) => [u.email, u.role]),
    [
      ["anna@craft.se", "lasare"],
      ["bo@mm.se", "designer"],
    ],
  );
});

test("sessionen ger användaren, bolaget och rollen; utloggning tar bort den", async () => {
  const u = await skapaAnvandare({ email: "c@craft.se" });
  await sattRoll(u.id, "craft", "designer");
  const s = await skapaSession(u.id, "lank", "craft");
  const inne = await inloggning(s.id);
  assert.equal(inne?.user.id, u.id);
  assert.equal(inne?.company?.id, "craft");
  assert.equal(inne?.role, "designer");
  assert.ok((await anvandare(u.id))?.lastLoginAt);
  await avslutaSession(s.id);
  assert.equal(await inloggning(s.id), null);
  assert.equal(await inloggning("finns-inte-alls-som-session-id"), null);
});

test("en utgången session gäller inte", async () => {
  const u = await skapaAnvandare({ email: "d@craft.se" });
  await sattRoll(u.id, "craft", "designer");
  const s = await skapaSession(u.id, "lank", "craft", 50);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(await inloggning(s.id), null);
});

test("bolagsbyte bara till ett bolag användaren är medlem i", async () => {
  const u = await skapaAnvandare({ email: "e@craft.se" });
  await sattRoll(u.id, "craft", "designer");
  const s = await skapaSession(u.id, "lank", "craft");
  assert.equal(await bytBolag(s.id, "merch-mechanics"), false);
  assert.equal((await inloggning(s.id))?.company?.id, "craft");
  await sattRoll(u.id, "merch-mechanics", "lasare");
  assert.equal(await bytBolag(s.id, "merch-mechanics"), true);
  const inne = await inloggning(s.id);
  assert.equal(inne?.company?.id, "merch-mechanics");
  assert.equal(inne?.role, "lasare");
});

test("borttagen ur bolaget eller avstängd: sessionen gäller inte längre i bolaget", async () => {
  const u = await skapaAnvandare({ email: "f@craft.se" });
  await sattRoll(u.id, "craft", "designer");
  await sattRoll(u.id, "merch-mechanics", "designer");
  const a = await skapaSession(u.id, "lank", "craft");
  const b = await skapaSession(u.id, "lank", "merch-mechanics");
  await taBortUrBolag(u.id, "craft");
  assert.equal(await inloggning(a.id), null);
  assert.equal((await inloggning(b.id))?.company?.id, "merch-mechanics");
  await sattStatus(u.id, "avstangd");
  assert.equal(await inloggning(b.id), null);
});

test("en session vars bolag tagits bort direkt i databasen ger inget bolag och ingen roll", async () => {
  const u = await skapaAnvandare({ email: "g@craft.se" });
  await sattRoll(u.id, "craft", "admin");
  const s = await skapaSession(u.id, "lank", "craft");
  await query("DELETE FROM memberships WHERE user_id = $1", [u.id]);
  const inne = await inloggning(s.id);
  assert.equal(inne?.company, null);
  assert.equal(inne?.role, null);
});

test("inloggningslänken fungerar en gång och inte efter utgången", async () => {
  const u = await skapaAnvandare({ email: "h@craft.se" });
  const nyckel = await skapaLank(u.id, "/newwave/craft");
  assert.deepEqual(await anvandLank(nyckel), { userId: u.id, next: "/newwave/craft" });
  assert.equal(await anvandLank(nyckel), null);
  const gammal = await skapaLank(u.id, null, 30);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(await anvandLank(gammal), null);
  assert.equal(await anvandLank("kort"), null);
});

test("approller och grupper från Entra blir roller; den högsta rollen per bolag gäller", () => {
  const tabell = [
    { value: "grupp-1111", companyId: "craft", role: "lasare" as const },
    { value: "grupp-2222", companyId: "merch-mechanics", role: "granskare" as const },
  ];
  const bolag = ["craft", "merch-mechanics"];
  const r = rollerUrEntra(["grupp-1111", "craft.designer", "grupp-2222", "okand.admin", "craft.okand", "skräp"], tabell, bolag);
  assert.deepEqual(Object.fromEntries(r), { craft: "designer", "merch-mechanics": "granskare" });
  assert.equal(rollerUrEntra([], tabell, bolag).size, 0);
});

test("synk från Entra ersätter Entra-roller men rör inte roller som en administratör har gett", async () => {
  const u = await skapaAnvandare({ email: "i@craft.se" });
  await sattRoll(u.id, "merch-mechanics", "admin", "manuell");
  await sattEntraRoll("grupp-craft-design", "craft", "designer");
  let m = await synkaEntra(u.id, ["grupp-craft-design", "merch-mechanics.lasare"]);
  assert.deepEqual(
    m.map((x) => [x.companyId, x.role, x.source]),
    [
      ["craft", "designer", "entra"],
      ["merch-mechanics", "admin", "manuell"],
    ],
  );
  m = await synkaEntra(u.id, []);
  assert.deepEqual(
    m.map((x) => [x.companyId, x.role, x.source]),
    [["merch-mechanics", "admin", "manuell"]],
  );
});

test("en koppling från Entra hör till ett bolag och kan inte tas över eller tas bort av ett annat", async () => {
  assert.equal(await sattEntraRoll("grupp-x", "craft", "designer"), true);
  assert.equal(await sattEntraRoll("grupp-x", "merch-mechanics", "admin"), false);
  assert.equal(await sattEntraRoll("grupp-x", "craft", "granskare"), true);
  await taBortEntraRoll("grupp-x", "merch-mechanics");
  assert.deepEqual(
    (await entraRoller()).map((r) => [r.value, r.companyId, r.role]),
    [["grupp-x", "craft", "granskare"]],
  );
  await taBortEntraRoll("grupp-x", "craft");
  assert.deepEqual(await entraRoller(), []);
});

test("identiteten från Entra pekar på en användare", async () => {
  const u = await skapaAnvandare({ email: "j@craft.se" });
  await kopplaIdentitet("https://login.microsoftonline.com/t/v2.0", "sub-123", u.id);
  assert.equal((await anvandareMedIdentitet("https://login.microsoftonline.com/t/v2.0", "sub-123"))?.id, u.id);
  assert.equal(await anvandareMedIdentitet("https://login.microsoftonline.com/t/v2.0", "sub-999"), null);
});

test("klubbar per bolag: samma klubb kan höra till båda bolagen", async () => {
  await sattKlubbar("craft", ["aik-friidrott", "vaxjo-lakers-hockey", "aik-friidrott"]);
  await sattKlubbar("merch-mechanics", ["aik-friidrott"]);
  assert.deepEqual(await bolagetsKlubbar("craft"), ["aik-friidrott", "vaxjo-lakers-hockey"]);
  assert.deepEqual(await bolagetsKlubbar("merch-mechanics"), ["aik-friidrott"]);
  await sattKlubbar("craft", []);
  assert.deepEqual(await bolagetsKlubbar("craft"), []);
});

test("händelser loggas per bolag", async () => {
  const u = await skapaAnvandare({ email: "k@craft.se" });
  await logga({ userId: u.id, companyId: "craft", action: "inloggning", detail: { via: "lank" } });
  await logga({ userId: u.id, companyId: "merch-mechanics", action: "inloggning" });
  const h = await senasteHandelser("craft");
  assert.equal(h.length, 1);
  assert.equal(h[0].email, "k@craft.se");
  assert.deepEqual(h[0].detail, { via: "lank" });
});
