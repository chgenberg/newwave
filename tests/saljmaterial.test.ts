import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { GET as bildRoute } from "@/app/api/v1/salj/[token]/bild/route";
import { GET as filRoute } from "@/app/api/v1/salj/[token]/[fil]/route";
import { sattPris } from "@/lib/b2b/order";
import sharp from "sharp";
import type { Insyn } from "@/lib/b2b/insyn";
import { sparaKundprislista } from "@/lib/b2b/kundpris";
import { sparaKund } from "@/lib/konto/kund";
import { aiBildFormat, godkannMaterial } from "@/lib/poc/material";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { godkannKlubb, laggTillKlubb } from "@/lib/register/klubbar";
import { glomProfiler } from "@/lib/register/profil";
import { argumentUtkast, faktaUrNamnet, sparaArgument } from "@/lib/salj/argument";
import { aterkalla, bildadress, dela, lankar, lasBild, oppna, raknaVisning, visning } from "@/lib/salj/delning";
import { butikerna, type Dokument, farDokument, filunderlag, hamtaDokument, innehallet, listaDokument, skapaDokument, sparaDokument, taBortDokument } from "@/lib/salj/dokument";
import { minaDokument, mittDokument, type Saljare } from "@/lib/salj/atkomst";
import { utanMarginal } from "@/lib/salj/bild";
import { filnamn, saljfil } from "@/lib/salj/fil";
import { bredd, delaText, radbryt } from "@/lib/salj/matt";
import { rita } from "@/lib/salj/rita";
import { dokumentsidor, rensaSidval, sidforslag } from "@/lib/salj/sidor";
import { sparaUppgifter } from "@/lib/salj/uppgifter";
import { klubbarnasUnderlag, saljtitel, villkorTill } from "@/lib/salj/underlag";
import { FORMAT, type TextDel, type Yta } from "@/lib/salj/yta";
import { aiBild, bildfil, stadaFiler, tomMaterial, utkast } from "./aihjalp";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Säljbladen, katalogerna och presentationerna (New Waves krav 8.1 och 14.3): innehållet, delningen, rätten och filerna. */

process.env.KLUBBFOTON = "0";
const JSZip = createRequire(import.meta.url)("jszip") as typeof import("jszip");
const AV = { userId: "s1", namn: "Sara Säljare", epost: "sara@exempel.se" };
const SVENSKA = /\b(och|eller|Storlekar|Tryck|Färg|Beställ|Villkor|kr|SEK|moms|klubbens|varje|Produkterna|Innehåll|sida|Skanna|bröstet|färger|Finns)\b/;

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tomMaterial();
  await query("TRUNCATE sales_docs, sales_links, sales_arguments, sales_settings, club_registry, club_registry_log, register_meta, b2b_prices, b2b_settings, b2b_price_lists, kunder, proposals CASCADE");
  glomProfiler();
});
after(async () => {
  await stadaFiler();
  await stang();
});

async function klubb(namn: string, land: "SE" | "DE" = "SE"): Promise<string> {
  const k = await laggTillKlubb({ namn, land, farger: ["#7A1230", "#F2C230"] }, "elin", "manuell", undefined, "craft");
  await godkannKlubb(k.id, "elin");
  return k.id;
}
let n = 0;
/** Klubben med publicerade produkter i en design. Ger produkternas id. */
async function produkter(klubbId: string, antal: number, o: { pris?: number; euro?: number; status?: string; bolag?: string; titel?: string } = {}): Promise<string[]> {
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: o.bolag ?? "craft" });
  const ids: string[] = [];
  const url = await bildfil("#224488", 400, 500);
  for (let i = 0; i < antal; i++) {
    const id = `cp-salj-${++n}`;
    await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, price_eur, mockup_url, spec, status) VALUES ($1, $2, $3, $4, 'plagg', $5, $6, $7, $8, '{}', $9)", [id, d.id, klubbId, `PROV-${n}`, o.titel ?? `T-shirt ${i + 1}`, o.pris ?? 0, o.euro ?? null, url, o.status ?? "publicerad"]);
    ids.push(id);
  }
  return ids;
}
const text = (ytor: Yta[]) => ytor.flatMap((y) => y.delar.flatMap((d) => (d.t === "text" ? d.stycken.map((s) => s.t) : d.t === "tabell" ? [...d.huvud, ...d.rader.flat()] : []))).join("\n");
const dok = (slag: Dokument["slag"], klubbar: { id: string; produkter: string[] }[], pris: Dokument["pris"] = "butik") => skapaDokument({ companyId: "craft", slag, klubbar, pris, av: AV });

test("priserna: shoppens, prislistans eller inga, aldrig noll kronor och aldrig partnerns egna", async () => {
  const k = await klubb("Provstads IF");
  const [med] = await produkter(k, 1, { pris: 299 });
  const [utan] = await produkter(k, 1);
  const [{ sku }] = await query<{ sku: string }>("SELECT sku FROM club_products WHERE id = $1", [med]);
  await sattPris("craft", sku, 187, 12);
  const { id: kundId } = (await sparaKund({ companyId: "craft", typ: "partner", namn: "Partner AB", klubbar: [k], av: "u1" }))!;
  await sparaKundprislista({ companyId: "craft", namn: "Partner", rabatt: 0.5, priser: [{ sku, pris: 91, minQty: 1 }], mottagare: [{ typ: "kund", id: kundId }], av: "u1" });
  const val = [{ id: k, produkter: [med, utan] }];
  for (const slag of ["blad", "presentation"] as const) {
    const pa = async (pris: Dokument["pris"]) => text((await innehallet(await dok(slag, val, pris))).ytor);
    const [butik, lista, inga] = [await pa("butik"), await pa("lista"), await pa("inga")];
    assert.match(butik, /299\skr/);
    assert.match(butik, /inkl\. moms/);
    assert.match(lista, /187\skr/);
    assert.match(lista, /exkl\. moms/);
    for (const t of [butik, lista, inga]) {
      assert.doesNotMatch(t, /(^|\D)0\skr/, "ett pris som saknas skrivs inte ut");
      assert.doesNotMatch(t, /\b91\b/);
    }
    assert.doesNotMatch(inga, /\d\skr\b|moms/);
    assert.doesNotMatch(butik, /187/, "prislistan syns inte bland shoppens priser");
  }
});

test("bara publicerade produkter är med, och en som tas bort försvinner ur materialet", async () => {
  const k = await klubb("Provstads IF");
  const [a, b] = await produkter(k, 2, { pris: 299 });
  const [ej] = await produkter(k, 1, { status: "utkast", titel: "Hemlig tröja" });
  const [annans] = await produkter(k, 1, { bolag: "merch-mechanics", titel: "Konkurrentens tröja" });
  const d = await dok("blad", [{ id: k, produkter: [a, b, ej, annans, a] }]);
  assert.deepEqual(d.kalla, { klubbar: [{ id: k, produkter: [a, b] }] });
  assert.doesNotMatch(text((await innehallet(d)).ytor), /Hemlig|Konkurrent/);
  await query("UPDATE club_products SET status = 'arkiverad' WHERE id = $1", [b]);
  assert.equal((await innehallet(d)).underlag.klubbar[0].varor.length, 1);
  await query("DELETE FROM club_products");
  assert.deepEqual((await innehallet(d)).ytor, [], "ett material utan produkter har inga sidor");
  await assert.rejects(dok("blad", [{ id: k, produkter: [ej] }]), /minst en produkt/);
});

test("en AI-bild följer med först när den är godkänd, och då märkt", async () => {
  const d = await utkast({ pris: 299 });
  await aiBild(d);
  const val = [{ id: d.clubId, produkter: d.products.map((p) => p.id) }];
  const bilder = async () => (await klubbarnasUnderlag("craft", val, "butik", AV)).klubbar[0].bilder;
  assert.deepEqual(await bilder(), []);
  await godkannMaterial(d.id, aiBildFormat("miljo", d.products[0].id), "u1");
  const [b] = await bilder();
  assert.equal(b.kalla.k, "ai");
  assert.match(b.alt, /AI/);
  await aiBild(d, "miljo", "#AA5577");
  assert.deepEqual(await bilder(), [], "en ny bild måste ses först");
});

test("sidorna: ordningen, urvalet och de egna texterna håller när innehållet ändras", async () => {
  const k = await klubb("Provstads IF");
  const [a, b] = await produkter(k, 2, { pris: 299 });
  const d = await dok("presentation", [{ id: k, produkter: [a, b] }]);
  const fran = (await innehallet(d)).sidor.map((s) => s.id);
  assert.deepEqual(fran, ["omslag", "ide", "oversikt", `produkt:${a}`, `produkt:${b}`, "detaljer", "priser", "bestall"]);
  const sidor = [{ id: "bestall" }, { id: "omslag", rubrik: "Er nya kollektion" }, { id: "ide", text: "Egen idé" }, { id: "priser", med: false }, { id: "finns-inte" }];
  const ny = await sparaDokument(d, { sidor, titel: "  Till styrelsen " });
  const i = await innehallet(ny);
  assert.equal(ny.titel, "Till styrelsen");
  assert.deepEqual([i.sidor[0].id, i.sidor[1].id, i.sidor.length], ["bestall", "omslag", 8]);
  assert.match(text(i.ytor), /Er nya kollektion/);
  assert.match(text(i.ytor), /Egen idé/);
  assert.ok(!i.ytor.some((y) => y.sida === "priser"));
  assert.deepEqual(rensaSidval([{ id: "a", rubrik: "x".repeat(500), med: "ja", annat: 1 }, { id: "a" }, { id: "<b>" }, null, 3]), [{ id: "a", rubrik: "x".repeat(120) }]);
  assert.deepEqual(rensaSidval("nej"), []);
});

test("inget hamnar utanför sidan: långa namn, många produkter och många klubbar i A4 och 16:9", async () => {
  const lang = "Sällskapet för Friluftslivets och Bordtennisens Främjande i Västra Storprovinge";
  const ids = [await klubb(lang), await klubb("Provstads IF"), await klubb("Donaudampfschifffahrtsgesellschaft", "DE")];
  const val = [{ id: ids[0], produkter: await produkter(ids[0], 41, { pris: 12999, titel: "Vindtät träningsjacka med huva och reflexer i återvunnen polyester, unisex" }) }, { id: ids[1], produkter: await produkter(ids[1], 5, { pris: 299 }) }, { id: ids[2], produkter: await produkter(ids[2], 7) }];
  await sparaUppgifter("craft", { kontakt: "Anna-Karin Lindström Hallberg", epost: "anna-karin.lindstrom-hallberg@mycketlangtforetagsnamn.exempel.se", telefon: "+46 70 000 00 00", leveranstid: "Tre till fyra veckor efter godkänt korrektur, längre under högsäsong", leveranstidDe: "Drei Wochen", villkorDe: "" }, "u1");
  const u = await klubbarnasUnderlag("craft", val, "butik", AV);
  assert.equal(u.klubbar.length, 3);
  for (const [slag, klubbar] of [["blad", [u.klubbar[0]]], ["blad", [u.klubbar[2]]], ["katalog", u.klubbar], ["presentation", [u.klubbar[0]]], ["presentation", u.klubbar]] as const) {
    const ytor = rita(dokumentsidor(sidforslag({ ...u, klubbar: [...klubbar] }, { slag, titel: lang, datum: new Date(), avsandare: "Craft" }), []), slag);
    const { w, h } = FORMAT[slag === "presentation" ? "bred" : "a4"];
    for (const y of ytor)
      for (const d of y.delar) {
        assert.ok(d.x >= -0.5 && d.y >= -0.5 && d.x + d.w <= w + 0.5 && d.y + d.h <= h + 0.5, `${slag}/${y.sida}: ${JSON.stringify(d).slice(0, 200)}`);
        if (d.t === "tabell") assert.ok(d.y + d.radh * (d.rader.length + 1) <= h, `${slag}/${y.sida}: tabellen ryms`);
      }
    const visade = new Set(text(ytor).match(/PROV-\d+/g) ?? []);
    assert.ok(slag === "presentation" || klubbar.every((k) => k.varor.every((v) => !v.artikelnr || visade.has(v.artikelnr))), "alla produkter är med");
    if (slag === "katalog") for (const k of klubbar) assert.ok(text(ytor.slice(0, 3)).includes(k.namn.slice(0, 20)), "innehållsförteckningen har klubben");
  }
});

/** Texterna på sidorna ihopsatta, så att en text som delats mellan två sidor går att jämföra. */
const hopsatt = (ytor: Yta[]) => ytor.flatMap((y) => y.delar.flatMap((d) => (d.t === "text" ? d.stycken.map((s) => s.t) : []))).join(" ").replace(/\s+/g, " ");
/** Texten ryms i sin ruta, med måtten som sidan ritas efter. */
const ryms = (d: TextDel) => d.stycken.reduce((n, s) => n + radbryt(s.t, d.w - (s.punkt ? 20 : 0), s.storlek ?? d.storlek, { fet: s.fet ?? d.fet, sparr: d.sparr }).length * (s.storlek ?? d.storlek) * (d.rad ?? 1.35) + (s.efter ?? 0), 0) <= d.h + 8;

test("långa meddelanden, villkor och idéer är med i sin helhet, och ryms på sina sidor", async () => {
  const k = await klubb("Provstads IF");
  const ids = await produkter(k, 3, { pris: 299 });
  const mening = (ord: string, n: number) => Array.from({ length: n }, (_, i) => `${ord} nummer ${i + 1} som någon har skrivit för hand och räknar med att kunden får läsa.`);
  const u = await klubbarnasUnderlag("craft", [{ id: k, produkter: ids }], "butik", AV);
  for (const antal of [2, 12, 45]) {
    const [medd, vill] = [mening("Meddelande", antal), mening("Villkor", antal)];
    const under = { ...u, bestallning: { ...u.bestallning, sv: { ...u.bestallning.sv, villkor: vill.join(" ") } } };
    for (const slag of ["blad", "presentation"] as const) {
      const ytor = rita(dokumentsidor(sidforslag(under, { slag, titel: "Förslag", datum: new Date(), avsandare: "Sara Säljare, Craft", forslag: true, meddelande: medd.join("\n\n") }), []), slag);
      const t = hopsatt(ytor);
      for (const m of [...medd, ...vill]) assert.ok(t.includes(m), `${slag}/${antal}: ${m}`);
      const { w, h } = FORMAT[slag === "presentation" ? "bred" : "a4"];
      for (const y of ytor)
        for (const d of y.delar) {
          assert.ok(d.x >= -0.5 && d.y >= -0.5 && d.x + d.w <= w + 0.5 && d.y + d.h <= h + 0.5, `${slag}/${antal}/${y.sida}: ${JSON.stringify(d).slice(0, 160)}`);
          if (d.t === "text") assert.ok(ryms(d), `${slag}/${antal}/${y.sida} rinner över: ${d.stycken[0].t.slice(0, 80)}`);
        }
      if (slag === "blad") assert.match(hopsatt([ytor[0]]), /Sara Säljare, Craft · /, "vem förslaget kommer från, och när");
      if (antal === 2 && slag === "blad") assert.equal(ytor.length, 1, "korta texter får plats på samma blad");
    }
  }
});

test("texten delas mellan orden och tar alltid slut", () => {
  for (const t of ["", "ett", `${"långtord".repeat(400)}`, Array.from({ length: 300 }, (_, i) => `ord${i}`).join(" "), "a\n\nb\n\n".repeat(80)]) {
    const bitar = delaText(t, 300, 14, 5, 2);
    assert.equal(bitar.join(" ").replace(/\s+/g, ""), t.replace(/\s+/g, ""), "inget försvinner");
    bitar.forEach((b, i) => assert.ok(radbryt(b, 300, 14).length <= (i ? 5 : 2)));
  }
});

test("ett ord på tusentals tecken delas på samma ställen som förut, utan att servern står still", () => {
  // Så som orden delades förut: från slutet, ett tecken i taget. Bara för korta ord, tiden växte med längden i kubik.
  const forut = (ord: string, w: number, z: number, o: { fet?: boolean; sparr?: number }) => {
    const ut: string[] = [];
    while (bredd(ord, z, o) > w && ord.length > 1) {
      let n = ord.length - 1;
      while (n > 1 && bredd(ord.slice(0, n), z, o) > w) n--;
      ut.push(ord.slice(0, n));
      ord = ord.slice(n);
    }
    return [...ut, ord];
  };
  for (const ord of ["långtord".repeat(12), "WWWiiilll–€ß".repeat(9), "https://exempel.se/?a=1&b=".repeat(6), "ab", "Å"])
    for (const [w, z] of [[300, 14], [90, 15], [7, 14], [1, 20]])
      for (const o of [{}, { fet: true }, { sparr: -0.02 }]) assert.deepEqual(radbryt(ord, w, z, o), forut(ord, w, z, o), `${ord.slice(0, 12)} ${w} ${z}`);
  const start = process.cpuUsage();
  assert.equal(delaText("x".repeat(4000), 300, 14, 5).join(""), "x".repeat(4000));
  assert.ok(process.cpuUsage(start).user < 5_000_000, "ett meddelande av största längden tar inte minuter");
});

test("översikten i en presentation fördelar produkterna jämnt, och designen skiljer två likadana plagg i säljbladet", async () => {
  const k = await klubb("Provstads IF");
  const ids = await produkter(k, 10, { pris: 299 });
  const u = await klubbarnasUnderlag("craft", [{ id: k, produkter: ids }], "butik", AV);
  const sidor = (und: typeof u, slag: "blad" | "presentation") => rita(dokumentsidor(sidforslag(und, { slag, titel: "T", datum: new Date(), avsandare: "Craft" }), []), slag);
  const bilder = sidor(u, "presentation").filter((y) => y.sida === "oversikt").map((y) => y.delar.filter((d) => d.t === "bild").length);
  assert.deepEqual(bilder, [5, 5]);
  const [a, b, c] = u.klubbar[0].varor;
  const lika = [{ ...a, titel: "T-shirt", design: "Retro", designId: "d1" }, { ...b, titel: "T-shirt", design: "Kapseln", designId: "d2" }, { ...c, titel: "Keps", design: "Kapseln", designId: "d2" }];
  const t = text(sidor({ ...u, klubbar: [{ ...u.klubbar[0], varor: lika }] }, "blad"));
  assert.match(t, /Retro/);
  assert.equal(t.match(/Kapseln/g)?.length, 1, "designen står bara där den skiljer produkterna");
});

test("mockupens vita marginal tas bort utan att plagget beskärs, och filnamnen klarar ü och é", async () => {
  const plagg = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#1B4F9C" } }).png().toBuffer();
  const mockup = (bg: string) => sharp({ create: { width: 800, height: 800, channels: 3, background: bg } }).composite([{ input: plagg, left: 250, top: 200 }]).jpeg({ quality: 90 }).toBuffer();
  const utan = await sharp(await utanMarginal(await mockup("#FFFFFF"))).metadata();
  assert.ok(utan.width! >= 300 && utan.width! < 370 && utan.height! >= 400 && utan.height! < 470, `${utan.width} × ${utan.height}`);
  const halsduk = await sharp(await utanMarginal(await mockup("#F2F2F0"))).metadata();
  assert.deepEqual([halsduk.width, halsduk.height], [800, 800], "en bild med egen botten rörs inte");
  const tom = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#FFFFFF" } }).png().toBuffer();
  assert.equal((await sharp(await utanMarginal(tom)).metadata()).width, 200);
  assert.equal(filnamn("Vereinskollektion für FC Öståker Café"), "vereinskollektion-fur-fc-ostaker-cafe");
});

test("prislistans priser ser bara den som får se dem, också i en kollegas material", async () => {
  const k = await klubb("Provstads IF");
  const ids = await produkter(k, 1, { pris: 299 });
  const [butik, lista] = [await dok("blad", [{ id: k, produkter: ids }]), await dok("blad", [{ id: k, produkter: ids }], "lista")];
  const s = (behorigheter: Saljare["v"]["behorigheter"]): Saljare => ({ v: { userId: "s2", companyId: "craft", roll: "saljare", namn: "S", behorigheter }, insyn: { roll: "saljare", userId: "s2", klubbar: [k], kundId: null }, av: AV });
  const far = async (x: Saljare) => [(await minaDokument(x)).length, (await mittDokument(x, butik.id)) !== null, (await mittDokument(x, lista.id)) !== null];
  assert.deepEqual(await far(s(["salj", "priser"])), [2, true, true]);
  assert.deepEqual(await far(s(["salj"])), [1, true, false]);
});

test("en butiks alla klubbar väljs på en gång, och en partner ser bara sitt eget företag", async () => {
  const klubbar = [await klubb("Provstads IF"), await klubb("Grannbyns SK"), await klubb("Tredje IK")];
  const spara = async (namn: string, vilka: string[], typ: "partner" | "klubb" = "partner", bolag = "craft") => (await sparaKund({ companyId: bolag, typ, namn, klubbar: vilka, av: "u1" }))!.id;
  const a = await spara("Butiken i Provstad", klubbar);
  await spara("En enda klubb", [klubbar[0]]);
  await spara("Klubbens eget konto", klubbar, "klubb");
  await spara("Annat bolags butik", klubbar, "partner", "merch-mechanics");
  const visas = async (valbara: string[], insyn?: Insyn) => (await butikerna("craft", valbara, insyn)).map((b) => [b.id, b.klubbar.length]);
  assert.deepEqual(await visas(klubbar), [[a, 3]]);
  assert.deepEqual(await visas(klubbar.slice(1)), [[a, 2]], "bara klubbarna man når");
  assert.deepEqual(await visas(klubbar, { roll: "partner", userId: "p", klubbar, kundId: "annan" }), []);
  assert.deepEqual(await visas(klubbar, { roll: "partner", userId: "p", klubbar, kundId: a }), [[a, 3]]);
});

test("en tysk klubb får allt på tyska, med europris eller inget pris", async () => {
  const k = await klubb("SV Beispielstadt", "DE");
  const med = await produkter(k, 2, { pris: 299, euro: 24.9 });
  const utan = await produkter(k, 1, { pris: 299 });
  await sparaUppgifter("craft", { kontakt: "", epost: "", telefon: "", leveranstid: "Tre veckor", leveranstidDe: "Drei Wochen", villkorDe: "Mindestmenge pro Artikel." }, "u1");
  for (const slag of ["blad", "presentation"] as const) {
    const i = await innehallet(await dok(slag, [{ id: k, produkter: [...med, ...utan] }]));
    const t = text(i.ytor).replace(/https?:\/\/\S+/g, "");
    assert.equal(i.underlag.sprak, "de");
    assert.ok(i.ytor.every((y) => y.sprak === "de"));
    assert.match(t, /24,90\s€/);
    assert.match(t, /Drei Wochen/);
    assert.doesNotMatch(t, SVENSKA);
  }
  assert.equal(text((await innehallet(await dok("blad", [{ id: k, produkter: med }], "lista"))).ytor).includes("€"), false, "prislistan är i kronor och räknas inte om");
  // Blandas språken är katalogens gemensamma sidor på svenska och den tyska klubbens på tyska.
  const s = await klubb("Provstads IF");
  const i = await innehallet(await dok("katalog", [{ id: s, produkter: await produkter(s, 1) }, { id: k, produkter: med }]));
  assert.deepEqual([i.ytor[0].sprak, i.ytor.find((y) => y.sida.includes(k))?.sprak], ["sv", "de"]);
});

test("säljargumenten: ur underlaget, som de skrivs, och bara i det egna bolaget", async () => {
  assert.deepEqual(faktaUrNamnet("UM Hoodie (OCS-RCS) 280gsm Regular Fit Unisex", "sv"), ["Tygets vikt 280 g/m²", "Regular fit, unisex", "New Wave anger Organic Content Standard (OCS) och Recycled Claim Standard (RCS)"]);
  assert.deepEqual(faktaUrNamnet("Tröja", "sv"), [], "inget påhittat när underlaget inte säger något");
  assert.deepEqual(argumentUtkast("finns-inte", "sv"), []);
  const k = await klubb("Provstads IF");
  const [a] = await produkter(k, 1);
  const [r] = await query<{ sku: string; design_id: string }>("SELECT sku, design_id FROM club_products WHERE id = $1", [a]);
  assert.deepEqual((await sparaArgument("craft", "produkt", r.sku, { sv: ["  - Mjuk  insida ", "", ...Array(9).fill("x".repeat(200))], de: [] }, "u1")).sv.slice(0, 2), ["Mjuk insida", "x".repeat(120)]);
  await sparaArgument("craft", "kollektion", r.design_id, { sv: ["Samma design för barn och vuxna"], de: [] }, "u1");
  await sparaArgument("merch-mechanics", "produkt", r.sku, { sv: ["Någon annans argument"], de: [] }, "u1");
  const t = text((await innehallet(await dok("presentation", [{ id: k, produkter: [a] }]))).ytor);
  assert.match(t, /Mjuk insida/);
  assert.match(t, /Samma design för barn och vuxna/);
  assert.doesNotMatch(t, /Någon annans/);
  await sparaArgument("craft", "produkt", r.sku, { sv: [" "], de: [] }, "u1");
  assert.equal((await query("SELECT 1 FROM sales_arguments WHERE company_id = 'craft' AND slag = 'produkt'")).length, 0);
});

test("kundens namn på produkten och villkoren", () => {
  assert.equal(saljtitel("Provstads IF UM Hoodie (OCS-RCS) 280gsm Regular Fit", "Provstads IF"), "Hoodie 280 g/m² Regular Fit");
  assert.equal(villkorTill("Priserna är exkl. moms. Betalning 30 dagar.", "butik"), "Betalning 30 dagar.");
  assert.equal(villkorTill("Priserna är exkl. moms. Betalning 30 dagar.", "lista"), "Priserna är exkl. moms. Betalning 30 dagar.");
});

test("länken: visar bara sitt dokument, räknas, går ut och går att återkalla", async () => {
  const [k, annan] = [await klubb("Provstads IF"), await klubb("Grannbyns SK")];
  const d = await dok("blad", [{ id: k, produkter: await produkter(k, 1, { pris: 299 }) }]);
  const d2 = await dok("blad", [{ id: annan, produkter: await produkter(annan, 1, { pris: 299 }) }]);
  const l = await dela(d, AV, 7);
  const token = l.url.split("/").pop()!;
  const o = (await oppna(token))!;
  assert.deepEqual([o.dokument.id, o.lank], [d.id, l.id]);
  assert.doesNotMatch(text((await innehallet(o.dokument)).ytor), /Grannbyn/);
  await raknaVisning(l.id);
  assert.deepEqual((await lankar(d.id, "craft")).map((x) => [x.id, x.visningar]), [[l.id, 1]]);
  assert.deepEqual(await lankar(d.id, "merch-mechanics"), []);
  assert.equal(await oppna(token, Date.now() + 8 * 86_400_000), null, "går ut");
  assert.equal(await oppna(`${token.slice(0, -2)}xx`), null, "en ändrad länk");
  assert.equal((await dela(d, AV, 4000)).utgar < new Date(Date.now() + 31 * 86_400_000).toISOString(), true, "aldrig längre än det som går att välja");

  // Bilderna: bara dokumentets egna, och bara så länge länken gäller.
  const kalla = (await innehallet(d)).underlag.klubbar[0].varor[0].bild!;
  const bild = async (t: string, adress: string) => (await bildRoute(new Request(`http://x${adress}`), { params: Promise.resolve({ token: t }) })).status;
  const egen = bildadress(token, d.id, kalla, 480, o.utgar);
  assert.equal(await bild(token, egen), 200);
  assert.equal(lasBild(new URL(`http://x${egen}`).searchParams.get("b"), d2.id), null);
  assert.equal(await bild((await dela(d2, AV, 7)).url.split("/").pop()!, egen), 404, "en annans länk ger inte bilden");
  assert.equal(await bild(token, `/api/v1/salj/${token}/bild?b=x`), 404);
  const fil = async (t: string, namn: string) => (await filRoute(new Request("http://x"), { params: Promise.resolve({ token: t, fil: namn }) })).status;
  assert.equal(await fil(token, "exe"), 404);
  assert.equal(await fil(token, "pptx"), 200);
  assert.equal(await aterkalla(l.id, d.id, "merch-mechanics", "u9"), false, "ett annat bolag");
  assert.equal(await aterkalla(l.id, d.id, "craft", "u1"), true);
  assert.deepEqual([await oppna(token), await bild(token, egen), await fil(token, "pptx")], [null, 404, 404]);
  // Den inloggades korttidslänk är en annan, och räknas inte.
  assert.deepEqual([(await oppna(visning(d.id)))?.lank, (await oppna(visning(d.id)))?.dokument.id], [null, d.id]);
  await taBortDokument(d2.id, "craft");
  assert.equal((await query("SELECT 1 FROM sales_links WHERE doc_id = $1", [d2.id])).length, 0);
});

test("rätten: bara egna klubbar, bara det egna bolaget, och partnern bara sitt eget", async () => {
  const [a, b] = [await klubb("Provstads IF"), await klubb("Grannbyns SK")];
  const [pa, pb] = [await produkter(a, 1), await produkter(b, 1)];
  const ett = await dok("blad", [{ id: a, produkter: pa }]);
  const bada = await dok("katalog", [{ id: a, produkter: pa }, { id: b, produkter: pb }]);
  const insyn = (roll: Insyn["roll"], userId: string, klubbar: string[], kundId: string | null = null): Insyn => ({ roll, userId, klubbar, kundId });
  const far = async (i: Insyn | undefined) => [await farDokument(ett, i), await farDokument(bada, i)];
  assert.deepEqual(await far(undefined), [true, true], "personalen");
  assert.deepEqual(await far(insyn("saljare", "s2", [a])), [true, false], "en säljare ser inte en katalog med någon annans klubb");
  assert.deepEqual(await far(insyn("saljare", "s2", [a, b])), [true, true]);
  assert.deepEqual(await far(insyn("saljare", "s2", [])), [false, false]);
  assert.deepEqual(await far(insyn("partner", "p1", [a, b])), [false, false], "en partner ser inte andras");
  assert.deepEqual(await far(insyn("partner", "s1", [a, b])), [true, true], "men sina egna");
  assert.deepEqual(await far(insyn("klubb", "k1", [a, b])), [false, false]);
  assert.equal((await listaDokument("craft", insyn("saljare", "s2", [a]))).length, 1);
  assert.equal((await listaDokument("merch-mechanics", undefined)).length, 0);
  assert.equal(await hamtaDokument(ett.id, "merch-mechanics"), null);
  await assert.rejects(skapaDokument({ companyId: "merch-mechanics", slag: "blad", klubbar: [{ id: a, produkter: pa }], pris: "butik", av: AV }), /minst en produkt/);
  await assert.rejects(dok("blad", [{ id: a, produkter: pa }, { id: b, produkter: pb }]), /en klubb/);
});

test("PowerPoint-filen är hel: varje del finns, är anmäld och har en giltig relation, och texten går att ändra", async () => {
  const k = await klubb("Prov & Söner <IF>");
  const d = await dok("presentation", [{ id: k, produkter: await produkter(k, 3, { pris: 299 }) }]);
  const i = await innehallet(d);
  const z = await JSZip.loadAsync(await saljfil(filunderlag(d, i), "pptx"));
  const filer = Object.keys(z.files).filter((f) => !f.endsWith("/"));
  const las = (f: string) => z.file(f)!.async("string");
  assert.equal(filer.filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length, i.ytor.length);
  for (const f of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/theme/theme1.xml", "ppt/slideMasters/slideMaster1.xml", "docProps/core.xml", "docProps/app.xml"]) assert.ok(filer.includes(f), f);
  const typer = await las("[Content_Types].xml");
  for (const f of filer.filter((x) => x !== "[Content_Types].xml")) assert.ok(typer.includes(`PartName="/${f}"`) || typer.includes(`Extension="${f.split(".").pop()}"`), `${f} saknar typ`);
  for (const m of typer.matchAll(/PartName="\/([^"]+)"/g)) assert.ok(filer.includes(m[1]), `${m[1]} är anmäld men finns inte`);
  for (const r of filer.filter((f) => f.endsWith(".rels"))) {
    const xml = await las(r);
    const bas = r.replace(/_rels\/[^/]+$/, "");
    const ids = [...xml.matchAll(/ Id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${r}: dubbla id`);
    for (const m of xml.matchAll(/<Relationship [^>]*>/g)) if (!/TargetMode="External"/.test(m[0])) assert.ok(filer.includes(new URL(/Target="([^"]+)"/.exec(m[0])![1], `http://x/${bas}`).pathname.slice(1)), `${r}: ${m[0]}`);
    // Relationerna som delen använder är de som finns.
    if (r === "_rels/.rels") continue;
    const del = await las(`${bas}${r.split("/").pop()!.replace(/\.rels$/, "")}`);
    for (const m of del.matchAll(/r:(?:id|embed|link)="([^"]+)"/g)) assert.ok(ids.includes(m[1]), `${r} saknar ${m[1]}`);
  }
  for (const f of filer.filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x))) {
    const former = [...(await las(f)).matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    assert.equal(new Set(former).size, former.length, `${f}: formerna har egna id:n`);
  }
  const ett = await las("ppt/slides/slide1.xml");
  assert.match(ett, /<a:t>[^<]*Prov &amp; Söner &lt;IF&gt;/, "namnet är text, inte en bild");
  assert.ok(filer.some((f) => f.startsWith("ppt/media/")), "bilderna ligger i filen");
});
