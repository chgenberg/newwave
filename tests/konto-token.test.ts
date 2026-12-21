import assert from "node:assert/strict";
import { test } from "node:test";
import { arPersonal, behorigheter, kan, ROLLER } from "@/lib/konto/roller";
import { hash, lasSessionskaka, sessionskaka, slump } from "@/lib/konto/token";

const NYCKEL = "testnyckel-som-inte-ar-hemlig";

test("sessionskakan går att läsa med rätt nyckel", () => {
  const id = slump();
  const utgar = Date.now() + 60_000;
  const kaka = sessionskaka(NYCKEL, id, utgar);
  assert.deepEqual(lasSessionskaka(NYCKEL, kaka), { id, utgar: Math.floor(utgar) });
});

test("sessionskakan avvisas med fel nyckel, ändrat id, ändrad tid eller efter utgången", () => {
  const id = slump();
  const utgar = Date.now() + 60_000;
  const kaka = sessionskaka(NYCKEL, id, utgar);
  assert.equal(lasSessionskaka("annan-nyckel", kaka), null);
  const [, t, sig] = kaka.split(".");
  assert.equal(lasSessionskaka(NYCKEL, `${slump()}.${t}.${sig}`), null);
  assert.equal(lasSessionskaka(NYCKEL, `${id}.${Number(t) + 1000}.${sig}`), null);
  assert.equal(lasSessionskaka(NYCKEL, kaka, utgar + 1), null);
  assert.equal(lasSessionskaka(NYCKEL, sessionskaka(NYCKEL, id, Date.now() - 1)), null);
});

test("trasiga kakor ger null utan fel", () => {
  for (const k of [undefined, null, "", "a.b", "a.b.c.d", "x".repeat(400), `${"a".repeat(30)}.abc.def`]) assert.equal(lasSessionskaka(NYCKEL, k), null);
});

test("hash är stabil och döljer värdet", () => {
  assert.equal(hash("abc"), hash("abc"));
  assert.notEqual(hash("abc"), "abc");
  assert.equal(hash("abc").length, 64);
});

test("administratören har alla behörigheter, läsaren bara rapporter och priser", () => {
  assert.ok(kan("admin", "anvandare"));
  assert.ok(kan("admin", "publicera"));
  assert.deepEqual([...behorigheter("lasare")], ["rapporter", "priser"]);
  assert.equal(kan("lasare", "design"), false);
  assert.equal(kan(null, "rapporter"), false);
});

test("bara administratören hanterar användare", () => {
  for (const r of ROLLER) assert.equal(kan(r, "anvandare"), r === "admin");
});

test("säljare och läsare är inte personal i klubbflödet, de andra är det", () => {
  assert.deepEqual(
    ROLLER.filter((r) => arPersonal(r)),
    ["admin", "designer", "granskare"],
  );
});
