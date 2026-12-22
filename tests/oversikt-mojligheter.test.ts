import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { atgard } from "@/lib/oversikt/atgard";
import { svenskMidnatt } from "@/lib/oversikt/datum";
import { farger, luckor, type Mojlighet, mojligheter, mojlighetText } from "@/lib/oversikt/mojligheter";
import { plaggtyp } from "@/lib/oversikt/plaggtyp";
import type { ShopPlagg } from "@/lib/oversikt/shoppar";
import { stang, testdatabas } from "./hjalp";
import { bestallning, produkt, shoporder, tomForsaljning } from "./saljdata";

/** Försäljningsmöjligheterna (krav U2 13.4): räknade ur shopparna och det sålda, utan AI, och med en väg vidare. */

before(testdatabas);
beforeEach(tomForsaljning);
after(stang);

const plagg = (clubId: string, sku: string, titel: string, o: Partial<ShopPlagg> = {}): ShopPlagg => ({ clubId, sku, titel, kind: "plagg", farg: null, kategori: "textil", publicerad: true, ...o });
const PERIOD = { fran: svenskMidnatt("2026-12-01"), till: svenskMidnatt("2026-12-31") };

test("plaggtypen ur namnet", () => {
  for (const [namn, typ] of [["UM T-Shirt (OCS) Regular Fit", "tshirt"], ["Sweatshirt", "sweatshirt"], ["Full Zip Hoodie", "ziphood"], ["UM Hoodie", "hoodie"], ["Softshelljacka", "jacka"], ["Joggingbyxor", "byxor"], ["Trucker cap", "keps"], ["Något annat", "ovrigt"]]) assert.equal(plaggtyp("plagg", namn), typ, namn);
  assert.equal(plaggtyp("halsduk", "Vad som helst"), "halsduk");
});

test("lucka: det som klubbar i samma sport har men klubben saknar, per plaggtyp och inte per artikel", () => {
  const sport = new Map(["a", "b", "c", "d", "e"].map((k) => [k, "Fotboll"]));
  const p = [
    ...["a", "b", "c", "d"].map((k) => plagg(k, "3410010", "T-shirt")),
    ...["a", "b", "c"].map((k) => plagg(k, "3440010", "UM Hoodie")),
    // D har en hoodie av ett annat märke: ingen lucka.
    plagg("d", "craft-hoodie", "Hoodie"),
    plagg("a", "9990001", "Shorts"),
    plagg("e", "3410010", "T-shirt"),
  ];
  const l = luckor(p, [{ club_id: "a", sku: "3440010", titel: "UM Hoodie", antal: 12 }], sport);
  assert.deepEqual(l.map((x) => [x.clubId, x.typ, x.grund, x.grupp, x.jamforbara, x.har, x.salda, x.sku]), [["e", "hoodie", "sport", "Fotboll", 4, 4, 12, "3440010"]], "shorts har bara en klubb: för lite för att säga något");
});

test("lucka: det som andra klubbar säljer räknas fast det inte ligger i deras shop, och det klubben själv säljer är ingen lucka", () => {
  const sport = new Map(["a", "b", "c", "d", "e"].map((k) => [k, "Fotboll"]));
  const p = ["a", "b", "e"].map((k) => plagg(k, "3410010", "T-shirt"));
  // C och D har ingen shop här, men har sålt kepsar i ett annat system. B har också sålt kepsar.
  const salt = ["b", "c", "d"].map((club_id) => ({ club_id, sku: "KEPS-1", titel: "Keps svart", antal: 10, kategori: "kepsar" as const }));
  const l = luckor(p, salt, sport);
  assert.deepEqual(l.map((x) => [x.clubId, x.typ, x.kategori, x.jamforbara, x.har, x.salda, x.sku]), [["a", "keps", "kepsar", 4, 3, 30, undefined], ["e", "keps", "kepsar", 4, 3, 30, undefined]]);
  assert.deepEqual(luckor(p, salt.map((s) => ({ ...s, antal: -1 })), sport), [], "bara returer är ingen försäljning");
});

test("lucka: utan tre klubbar i sporten jämförs klubbar som sålt ungefär lika mycket, och det som bara väntar är ingen shop", () => {
  const sport = new Map([["a", "Golf"], ["b", "Bandy"]]);
  const p = [...["a", "b", "c", "d"].map((k) => plagg(k, "3410010", "T-shirt")), ...["b", "c", "d"].map((k) => plagg(k, "7000001", "Keps", { kategori: "kepsar" })), plagg("f", "3410010", "T-shirt", { publicerad: false })];
  const l = luckor(p, [], sport);
  assert.deepEqual(l.map((x) => [x.clubId, x.typ, x.grund, x.grupp]), [["a", "keps", "storlek", "inget sålt"]]);
  assert.deepEqual(luckor(p, [], sport, "textil"), []);
  assert.deepEqual(luckor(p.slice(0, 2), [], sport), [], "för få att jämföra med");
});

test("färger som säljer: andelen av artikeln, och klubbarna som har artikeln utan färgen", () => {
  const p = [plagg("a", "3410010", "T-shirt", { farg: "Svart" }), plagg("a", "3410010", "T-shirt", { farg: "Vit" }), plagg("b", "3410010", "T-shirt", { farg: "Vit" }), plagg("c", "3410010", "T-shirt", { farg: "Vit" })];
  const salt = (farg: string | null, antal: number, sku = "3410010") => ({ club_id: "a", sku, titel: "T-shirt", farg, kategori: "textil" as const, antal });
  assert.deepEqual(farger(p, [salt("Svart", 8), salt("Vit", 4)]).map((x) => [x.farg, x.salda, x.totalt, x.klubbar]), [["Svart", 8, 12, ["b", "c"]]]);
  assert.deepEqual(farger(p, [salt("Svart", 6), salt("Vit", 3)]), [], "för lite sålt");
  assert.deepEqual(farger(p, [salt("#111111", 20)]), [], "en färgkod är inget förslag");
});

test("shop utan ordrar och klubbar som tappar, ur alla källor, med filtret på klubb", async () => {
  const [a, b, c] = [await produkt("a-klubb", "3410010", "T-shirt"), await produkt("b-klubb", "3410010", "T-shirt"), await produkt("c-klubb", "3410010", "T-shirt")];
  await produkt("d-klubb", "3410010", "T-shirt", { vantar: true });
  await shoporder("a-klubb", "2026-11-15", [{ p: a, qty: 20, pris: 250 }]);
  await shoporder("a-klubb", "2026-12-10", [{ p: a, qty: 5, pris: 250 }]);
  await shoporder("b-klubb", "2026-10-01", [{ p: b, qty: 1, pris: 250 }]);
  await bestallning("c-klubb", "2026-12-05", [{ p: c, qty: 1, pris: 100 }]);
  const alla = await mojligheter({ bolag: "craft", period: PERIOD });
  const av = (slag: Mojlighet["slag"]) => alla.filter((m) => m.slag === slag);
  assert.deepEqual(av("utan_order").map((m) => m.slag === "utan_order" && [m.clubId, m.publicerade, m.senast?.slice(0, 10)]), [["b-klubb", 1, "2026-10-01"]], "en beställning räknas som en order, och en shop som bara väntar är ingen shop");
  assert.deepEqual(av("tappar").map((m) => m.slag === "tappar" && [m.clubId, m.nu, m.fore, m.nuSek]), [["a-klubb", 5, 20, 1000]]);
  assert.equal(mojlighetText(av("tappar")[0]).varfor, "−75 %");
  assert.deepEqual(await mojligheter({ bolag: "craft", period: PERIOD, klubbar: ["c-klubb"] }), []);
  assert.deepEqual(await mojligheter({ bolag: "merch-mechanics", period: PERIOD }), []);
  const utan = (await mojligheter({ bolag: "craft", period: PERIOD, belopp: false })).find((m) => m.slag === "tappar");
  assert.ok(utan?.slag === "tappar" && utan.nuSek === null && utan.foreSek === null);
});

test("åtgärden följer vad personen får göra", () => {
  const lucka: Mojlighet = { slag: "lucka", clubId: "aik", klubb: "AIK", typ: "keps", kategori: "kepsar", grund: "sport", grupp: "Fotboll", jamforbara: 4, har: 3, salda: 0, perKlubb: 0, sku: "7000001" };
  const utan: Mojlighet = { slag: "utan_order", clubId: "aik", klubb: "AIK", publicerade: 3, senast: null };
  assert.equal(atgard(lucka, ["design"])?.href, "/newwave/craft/klubbkollektion?klubbar=aik&produkter=7000001");
  assert.equal(atgard(lucka, ["rapporter"]), null);
  assert.equal(atgard(utan, ["salj", "bestalla"])?.href, "/portal/forslag?klubb=aik");
  assert.equal(atgard(utan, ["design"])?.namn, "Skapa kollektion");
});
