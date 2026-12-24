import assert from "node:assert/strict";
import { test } from "node:test";
import "next/dist/server/node-environment-baseline";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { createElement } from "react";
import { jsx as reactJsx } from "react/jsx-runtime";
import { GET as byt } from "@/app/oversatt/byt/route";
import { GET as hamtaOrdbok } from "@/app/oversatt/ordbok/[fil]/route";
import { isOpen } from "@/lib/access";
import { iNwgMiljo } from "@/lib/miljo";
import { ordboksfil } from "@/lib/oversatt/fil";
import { jsx, jsxs } from "@/lib/oversatt/jsx-runtime";
import { datum, type Ordbok, skapa } from "@/lib/oversatt/motor";
import { ordbok } from "@/lib/oversatt/server";

/** Gränssnittet på norska, danska och tyska (lib/oversatt). Svenska är standard och går aldrig genom översättaren. */

const BOK: Ordbok = {
  x: { Spara: "Lagre", "Ny order": "Ny ordre", Klubbar: "Klubber", klubb: "klubb", klubbar: "klubber" },
  s: { "Visar {0} av {1}": "Viser {0} av {1}", "{0} av {1} skickades": "Av {1} ble {0} sendt" },
  m: { "{0} klubbar valda": "{0} klubber valgt", "Ta bort {0}?": "Slette {0}?", "{0} har {1} klubbar kvar": "{0} har {1} klubber igjen" },
  tal: { "{0} klubbar valda": [0], "{0} har {1} klubbar kvar": [1] },
};
const o = skapa(BOK, "nb");

/** Som när Next ritar en sida, eller svarar på ett anrop. */
const iNext = <T>(page: string, sprak: string | undefined, kor: () => T): T =>
  workAsyncStorage.run({ page } as never, () => workUnitAsyncStorage.run({ type: "request", cookies: { get: (n: string) => (n === "nw-sprak" && sprak ? { name: n, value: sprak } : undefined) } } as never, kor));

test("hela texter, med mellanslagen i kanterna kvar", () => {
  assert.equal(o.text("Spara"), "Lagre");
  assert.equal(o.text("  Spara\n"), "  Lagre\n");
  assert.equal(o.text("Ny order · Klubbar · Vimmelby IF"), "Ny ordre · Klubber · Vimmelby IF");
});

test("det som ingen har översatt lämnas som det är: namn, koder och siffror", () => {
  for (const t of ["Vimmelby IF", "Sparad av Kim", "1 234 kr", "", " ", "004212-MOF", "Spara inte"]) assert.equal(o.text(t), t);
});

test("mallsträngar känns igen på sin fasta text, och ett tal måste vara ett tal", () => {
  assert.equal(o.text("12 klubbar valda"), "12 klubber valgt");
  assert.equal(o.text("1 234 klubbar valda"), "1 234 klubber valgt");
  assert.equal(o.text("Inga klubbar valda"), "Inga klubbar valda");
  assert.equal(o.text("Ta bort Vimmelby IF (dam)?"), "Slette Vimmelby IF (dam)?");
  assert.equal(o.text("AIK har 3 klubbar kvar"), "AIK har 3 klubber igjen");
});

test("det som koden sätter ihop: valfria delar, uppräkningar, meningar och genitiv", () => {
  const b: Ordbok = {
    x: { Hoodie: "Hettegenser", Halsduk: "Skjerf", "Inget är skickat.": "Ingenting er sendt.", "Spara först.": "Lagre først.", "att avbryta ordern": "å avbryte ordren" },
    s: {},
    m: { "Klart{0}.": "Ferdig{0}.", ", {0} försök": ", {0} forsøk", "{0} och {1}": "{0} og {1}", "{0} gick inte. Försök igen.": "{0} gikk ikke. Prøv igjen." },
    tal: { ", {0} försök": [0] },
  };
  const nb = skapa(b, "nb");
  const de = skapa({ ...b, x: { Hoodie: "Hoodie (Kapuze)", Halsduk: "Schal" } }, "de");
  assert.equal(nb.text("Klart."), "Ferdig.");
  assert.equal(nb.text("Klart, 3 försök."), "Ferdig, 3 forsøk.");
  assert.equal(nb.text("Hoodie, halsduk och hoodie"), "Hettegenser, skjerf og hettegenser");
  assert.equal(de.text("Hoodie, halsduk och hoodie."), "Hoodie (Kapuze), Schal und Hoodie (Kapuze).");
  assert.equal(nb.text("Inget är skickat. Spara först."), "Ingenting er sendt. Lagre først.");
  assert.equal(nb.text("Inget är skickat. Hälsningar från Kim."), "Inget är skickat. Hälsningar från Kim.");
  assert.equal(nb.text("Att avbryta ordern gick inte. Försök igen."), "Å avbryte ordren gikk ikke. Prøv igjen.");
  assert.equal(nb.text("AIK och Hammarby IF"), "AIK og Hammarby IF");
  assert.equal(nb.text("Hoodie – Vimmelby IF, Åsa Cupen 2026, 599 kr"), "Hettegenser – Vimmelby IF, Åsa Cupen 2026, 599 kr");
  assert.equal(nb.text("3 hoodie"), "3 hettegenser");
  // Leverantörens varunamn och det någon har skrivit blir aldrig halvt översatta.
  for (const t of ["Skjorta med lapp och ficka", "Bomull och hoodie i ull", "Åsa har klubbanda och hoodie"]) assert.equal(nb.text(t), t);
  const lang = "Vi är en förening med rötter i bygden sedan 1921 och alla som vill får vara med hos oss";
  assert.equal(nb.text(lang), lang);
  assert.deepEqual([nb.text("AIK:s"), de.text("AIK:s"), skapa(b, "da").text("AIK:s")], ["AIKs", "AIKs", "AIK's"]);
});

test("vilken text som helst går igenom utan fel, och kommer hel tillbaka om ingen känner den", () => {
  const tecken = ["a", "Å", " ", "\n", "\u00a0", "·", ",", ".", ":", "?", "(", "$1", "{0}", "\\", "12", " och ", " · ", "\ud83d", "🙂", "<b>", "%"];
  let fro = 7;
  const slump = (n: number) => (fro = (fro * 48271) % 2147483647) % n;
  for (const s of ["nb", "da", "de"] as const) {
    const riktig = skapa(ordbok(s), s);
    for (let i = 0; i < 4000; i++) assert.equal(typeof riktig.text(Array.from({ length: 1 + slump(9) }, () => tecken[slump(tecken.length)]).join("")), "string");
    const brev = "Hej!\nVi i Vimmelby IF undrar om det går bra att få tröjorna före fredag?\n\nHälsningar\nKim";
    assert.equal(riktig.text(brev), brev);
  }
});

test("en lång text tar inte längre tid än en kort: servern ritar alla sidor i samma tråd", () => {
  const ord = "Klubben i Åsa har 3 lag och 12 tröjor, med märke på bröstet till alla som vill ha för 249 kr – beställ nu. ".split(" ");
  const riktig = skapa(ordbok("de"), "de");
  let varst = 0;
  for (let i = 0; i < 300; i++) {
    const text = Array.from({ length: 10 + i * 4 }, (_, j) => ord[(j * (i + 3)) % ord.length]).join(i % 3 ? " " : ", ");
    const t = performance.now();
    riktig.text(text);
    varst = Math.max(varst, performance.now() - t);
  }
  assert.ok(varst < 100, `${varst.toFixed(0)} ms`);
});

test("delar i JSX byter plats med översättningen, och elementen är desamma", () => {
  const b = reactJsx("b", { children: "4" });
  assert.deepEqual(o.barn(["Visar ", b, " av ", 9]), ["Viser ", b, " av ", 9]);
  assert.deepEqual(o.barn([b, " av ", 9, " skickades"]), ["Av ", 9, " ble ", b, " sendt"]);
  const okand = ["Någon annan ", b];
  assert.equal(o.barn(okand), okand);
});

test("datum som koden har skrivit på svenska", () => {
  assert.equal(datum("tisdag 22 december", "nb"), "tirsdag 22. desember");
  assert.equal(datum("tisdag 22 december", "de"), "Dienstag, 22. Dezember");
  assert.equal(datum("tisdag den 22 december 2026", "da"), "tirsdag den 22. december 2026");
  assert.equal(datum("22 dec. 19:41", "de"), "22. Dez. 19:41");
  assert.equal(datum("22 dec. 19:41", "nb"), "22. des. 19:41");
  assert.equal(datum("mån 11 jan.", "de"), "Mo., 11. Jan.");
  assert.equal(skapa(ordbok("de"), "de").text("Torsdag 24 december"), "Donnerstag, 24. Dezember");
  assert.equal(skapa(ordbok("de"), "de").text("Veckan från 29 dec."), "Woche ab 29. Dez.");
  assert.equal(datum("lör 3 okt", "nb"), "lør. 3. okt.");
  assert.equal(datum("3 majblommor", "de"), "3 majblommor");
});

test("på svenska är elementet Reacts eget, orört", () => {
  const props = { title: "Spara", children: ["Visar ", 1] };
  iNext("/newwave/craft/page", undefined, () => assert.equal(jsxs("p", props).props, reactJsx("p", props).props));
  assert.equal((jsx("button", { children: "Logga in" }) as { props: { children: string } }).props.children, "Logga in");
});

test("bara sidor översätts: aldrig filer, API-svar eller utskick", () => {
  const knapp = () => (jsx("button", { children: "Logga in" }) as { props: { children: string } }).props.children;
  assert.equal(iNext("/konto/logga-in/page", "nb", knapp), "Logg inn");
  assert.equal(iNext("/konto/logga-in/page", "de", knapp), "Anmelden");
  assert.equal(iNext("/konto/logga-in/page", "sv", knapp), "Logga in");
  assert.equal(iNext("/konto/logga-in/page", "xx", knapp), "Logga in");
  assert.equal(iNext("/api/v1/orders/route", "nb", knapp), "Logga in");
});

test("fältens värden, koden och det som är märkt translate=no rörs inte", () => {
  const p = (typ: "input", props: Record<string, unknown>) => iNext("/x/page", "nb", () => (jsx(typ, props) as { props: Record<string, unknown> }).props);
  assert.deepEqual(p("input", { value: "Logga in", name: "Logga in", placeholder: "Logga in" }), { value: "Logga in", name: "Logga in", placeholder: "Logg inn" });
  assert.equal(p("textarea" as "input", { children: "Logga in" }).children, "Logga in");
  assert.equal(p("code" as "input", { children: "Logga in" }).children, "Logga in");
  assert.equal(p("span" as "input", { translate: "no", children: "Logga in" }).children, "Logga in");
  // Ett val utan value skickar sin text: servern ska få samma ord på alla språk.
  assert.deepEqual(p("option" as "input", { children: "Logga in" }), { children: "Logg inn", value: "Logga in" });
  // Våra egna komponenter får sina egenskaper så som sidan skrev dem.
  const Egen = () => null;
  const e = iNext("/x/page", "nb", () => jsx(Egen, { title: "Logga in" } as never)) as { props: { title: string } };
  assert.equal(e.props.title, "Logga in");
  assert.ok(createElement(Egen));
});

test("ordböckerna: samma platser att fylla i på alla språk, och inga tomma texter", () => {
  const platser = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join();
  for (const s of ["nb", "da", "de"] as const) {
    const b = ordbok(s);
    assert.ok(Object.keys(b.x).length > 4000, `${s}: ${Object.keys(b.x).length} texter`);
    for (const del of [b.x, b.s, b.m])
      for (const [k, v] of Object.entries(del)) {
        assert.ok(v.trim(), `${s}: ${k}`);
        assert.equal(platser(v), platser(k), `${s}: ${k}`);
      }
  }
});

test("varje text i gränssnittet har en översättning, och ordböckerna är byggda", async () => {
  const skript = (await import("../scripts/oversatt.mjs" as string)) as { saknas(): { text: string; rad: string }[]; ordbocker(): { bok: Record<string, unknown> } };
  const kvar = skript.saknas().map((p) => `${p.rad} ${p.text.slice(0, 80)}`);
  assert.deepEqual(kvar, [], "Nya texter: lägg till dem i lib/oversatt/texter (null om de inte ska översättas) och kör node scripts/oversatt.mjs bygg");
  const { bok } = skript.ordbocker();
  for (const s of ["nb", "da", "de"] as const) assert.deepEqual(ordbok(s), bok[s], `${s}: kör node scripts/oversatt.mjs bygg`);
});

test("bytet av språk sätter cookien och stannar på den här sajten", () => {
  const till = (q: string) => {
    const r = byt(new Request(`http://localhost/oversatt/byt?${q}`));
    assert.equal(r.status, 303);
    return { till: r.headers.get("location"), sprak: r.cookies.get("nw-sprak")?.value, butik: r.cookies.get("nw-sportshop-lang")?.value };
  };
  assert.deepEqual(till("sprak=nb&till=%2Fnewwave%2Fcraft%3Fflik%3Dny"), { till: "/newwave/craft?flik=ny", sprak: "nb", butik: "sv" });
  assert.deepEqual(till("sprak=de"), { till: "/", sprak: "de", butik: "de" });
  assert.equal(till("sprak=en&till=/x").sprak, "sv");
  for (const elak of ["//ond.se", "/\\ond.se", "https://ond.se", "javascript:alert(1)", "/\t/ond.se", "%"]) assert.equal(till(`sprak=nb&till=${encodeURIComponent(elak)}`).till, "/", elak);
});

test("ordboken laddas utan inloggning, sparas på sin hash och når New Waves miljö", async () => {
  const { adress } = ordboksfil("nb");
  assert.ok(isOpen(adress) && isOpen("/oversatt/byt"));
  assert.equal(iNwgMiljo(adress), "ja");
  const hamta = (fil: string) => hamtaOrdbok(new Request(`http://localhost/oversatt/ordbok/${fil}`), { params: Promise.resolve({ fil }) });
  const r = await hamta(adress.split("/").pop()!);
  assert.match(r.headers.get("cache-control")!, /immutable/);
  assert.match(await r.text(), /^window\.nwOrdbok=\{/);
  assert.equal((await hamta("nb-000000000000.js")).headers.get("cache-control"), "no-store");
  assert.equal((await hamta("../../package.json")).status, 404);
});
