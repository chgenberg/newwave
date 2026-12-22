import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candidate } from "@/lib/newwave/wordmark/importSvg";
import { arUtpekad, levandeText, peka, skriv, stilFor, textFor, tomTolkning, valjStil } from "@/lib/newwave/wordmark/pekaUt";

/** Wordmark för hand, utan AI (krav 5.1.4): klubbnamnet pekas ut i bilden och texten skrivs av. */

const del = (i: number, x: number, o: Partial<Candidate> = {}): Candidate => ({ i, kind: "shape", text: "", box: [x, 100, 200, 100], colors: ["#112233"], shapes: 3, ...o });
const DELAR = [del(0, 500), del(1, 0), del(2, 0, { text: "SEDAN 1931" }), del(3, 800, { kind: "text", text: "Handboll" })];

test("allt är dekor tills namnet eller märket är utpekat", () => {
  const r = tomTolkning(DELAR);
  assert.equal(arUtpekad(r), false);
  assert.equal(arUtpekad(peka(r, [0], "ignore")), false, "det som tas bort räcker inte");
  assert.equal(arUtpekad(peka(r, [0], "name")), true);
  assert.equal(arUtpekad(peka(r, [0], "icon")), true);
});

test("ett klick till ångrar, och en ny roll ersätter den gamla", () => {
  const r = peka(tomTolkning(DELAR), [0, 1], "name");
  assert.deepEqual([r.roles[0], r.roles[1], r.roles[2]], ["name", "name", "ornament"]);
  assert.equal(peka(r, [0], "name").roles[0], "ornament");
  assert.equal(peka(r, [0], "name1").roles[0], "name1");
  assert.equal(peka(r, [], "name"), r);
});

test("texten skrivs en gång för hela namnet, och versalerna följer det skrivna", () => {
  const r = skriv(DELAR, peka(tomTolkning(DELAR), [0, 1], "name"), "name", "  Lindviks   IF ");
  assert.equal(textFor(DELAR, r, "name"), "Lindviks IF");
  assert.deepEqual([r.texts![1], r.texts![0]], ["Lindviks IF", ""], "den står på delen längst till vänster");
  assert.equal(r.styles![1].upper, false);
  assert.equal(skriv(DELAR, r, "name", "LINDVIK").styles![1].upper, true);
});

test("ord ur filen är ifyllda från början, och levande text går inte att skriva om", () => {
  const r = peka(peka(tomTolkning(DELAR), [2], "tagline"), [3], "sport");
  assert.equal(textFor(DELAR, r, "tagline"), "SEDAN 1931");
  assert.deepEqual([levandeText(DELAR, r, "tagline"), levandeText(DELAR, r, "sport")], [false, true]);
});

test("stilen mäts fram tills någon väljer den", () => {
  const r = peka(tomTolkning(DELAR), [0], "name");
  assert.equal(stilFor(DELAR, r, "name"), "auto");
  const vald = valjStil(DELAR, r, "name", "script");
  assert.deepEqual([stilFor(DELAR, vald, "name"), vald.styles![0].picked], ["script", true]);
  assert.equal(stilFor(DELAR, valjStil(DELAR, vald, "name", "auto"), "name"), "auto");
});
