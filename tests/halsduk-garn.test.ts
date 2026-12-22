import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { POST as publicera } from "@/app/api/v1/craft/designs/[id]/publish/route";
import { POST as forhandsvisa } from "@/app/api/v1/craft/preview/route";
import { avvikelser, garnParam, garnUrAdress, iPaketet, type Paket } from "@/lib/halsduk/garn";
import { sattHalsduken } from "@/lib/halsduk/lage";
import { markesfarger, markesform } from "@/lib/halsduk/marke";
import { bolagetsNivaer, bolagetsPaket, garnvalet, lasGarner, type PaketIn, rensaPaket, sattVal, sparaNiva, sparaPaket, taBortNiva, taBortPaket } from "@/lib/halsduk/paket";
import { clubProductDrafts, pocClub, readSpec, scarfPackage, type ScarfSpec } from "@/lib/poc/build";
import { pocCatalog, SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Stickeriets färgpaket och nivåer (krav U1 2). Garnerna här är påhittade för provet: New Wave lämnar sin egen garnkarta. */

createRequire(import.meta.url)("playwright-core");
const KLUBB = "aik-friidrott";
const PROV: PaketIn = {
  namn: "Provgarner",
  garner: [
    { namn: "Provsvart", kod: "P-01", hex: "#1A1A1C" },
    { namn: "Provvitt", kod: "P-02", hex: "#F4F1EA" },
    { namn: "Provgult", kod: "P-03", hex: "#F2C230" },
    { namn: "Provblått", kod: "P-04", hex: "#1D3F8C" },
    { namn: "Provrött", kod: "P-05", hex: "#B3202C" },
  ],
};

before(async () => {
  await testdatabas();
  if (await pocClub(KLUBB)) await clubProductDrafts({ id: "varm", name: "Varm", source: { type: "ordmall", template: "kapsel" }, createdAt: "" }, [KLUBB], pocCatalog().filter((p) => p.kind === "plagg").slice(0, 1).map((p) => p.sku));
});
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, halsduk_val, garnpaket, halsduk_nivaer CASCADE");
});
after(stang);

const rent = (p: PaketIn = PROV) => {
  const r = rensaPaket(p);
  assert.ok(!("fel" in r), "fel" in r ? r.fel : "");
  return r as Exclude<typeof r, { fel: string }>;
};
const felet = (p: Partial<PaketIn>) => (rensaPaket({ ...PROV, ...p }) as { fel?: string }).fel ?? "";
const finns = async () => sellable(SCARF_SKU) && Boolean(await pocClub(KLUBB));
const design = () => insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
const utkastet = async (d: Awaited<ReturnType<typeof design>>) => readSpec((await clubProductDrafts(d, [KLUBB], [SCARF_SKU]))[0].spec) as ScarfSpec;
const fil = (p: Awaited<ReturnType<typeof scarfPackage>>, slut: RegExp) => p.pack.files.find((f) => slut.test(f.name))!.data;

test("färgpaketet: namn, minst två garner som syns mot varandra, giltiga färger och gränser", () => {
  assert.deepEqual([rent().perHalsduk, rent().perVarv], [7, 4], "utan egna gränser gäller stickmaskinens");
  assert.match(felet({ namn: " " }), /namn/);
  assert.match(felet({ garner: PROV.garner.slice(0, 1) }), /minst två/);
  assert.match(felet({ garner: [...PROV.garner, { namn: "Fel", hex: "blå" }] }), /Garn 6 \(Fel\).*#RRGGBB/);
  assert.match(felet({ garner: [...PROV.garner, { namn: "Igen", hex: "#1a1a1c" }] }), /två gånger/);
  assert.match(felet({ garner: [{ namn: "A", hex: "#111111" }, { namn: "B", hex: "#222222" }] }), /för lika/);
  assert.match(felet({ perHalsduk: 9 }), /2 till 7/);
  assert.match(felet({ perHalsduk: 3, perVarv: 4 }), /inte vara fler/);
});

test("garnkartan läses ur Excel, CSV och inklistrad text, i valfri kolumnordning", () => {
  const vantat = [{ namn: "Marin", kod: "1042", hex: "#1D2B4F" }, { namn: "Gul", kod: "Y-7", hex: "#F2C230" }];
  assert.deepEqual(lasGarner("Kod;Namn;Hex\n1042;Marin;#1d2b4f\nY-7;Gul;F2C230").garner, vantat);
  assert.deepEqual(lasGarner("Namn\tKod\tR\tG\tB\nMarin\t1042\t29\t43\t79\nGul\tY-7\t242\t194\t48").garner, vantat);
  const r = lasGarner("Namn,Hex\nMarin,#1D2B4F\nSaknas,");
  assert.deepEqual([r.garner, r.utan], [[{ namn: "Marin", kod: "", hex: "#1D2B4F" }], ["Saknas,"]]);
  assert.deepEqual(lasGarner("bara text").garner, []);
});

test("paketen och nivåerna hör till sitt bolag, och en ändring blir en ny version", async () => {
  const p = (await sparaPaket("craft", rent(), "u1"))!;
  assert.deepEqual([p.version, (await bolagetsPaket("craft")).length, (await bolagetsPaket("merch-mechanics")).length], [1, 1, 0]);
  assert.equal(await sparaPaket("merch-mechanics", rent(), "u2", p.id), null, "ett annat bolag ändrar inte paketet");
  assert.equal(await taBortPaket("merch-mechanics", p.id), false);
  assert.match(((await sattVal("merch-mechanics", { paket: p.id, niva: null }, "u2")) as { fel: string }).fel, /finns inte/);
  const n = (await sparaNiva("craft", { namn: "Prov", ingar: ["wordmark", "annat"], paket: [p.id, "gp-okant"] }, "u1")) as { id: string; ingar: string[]; paket: string[] };
  assert.deepEqual([n.ingar, n.paket], [["wordmark"], [p.id]]);
  assert.equal(await sparaNiva("merch-mechanics", { namn: "Kapad", ingar: [], paket: [] }, "u2", n.id), null);
  assert.equal(await taBortNiva("merch-mechanics", n.id), false);

  assert.equal(await garnvalet("craft"), undefined, "inget valt: halsduken stickas som förut");
  assert.match(((await sattVal("craft", { paket: null, niva: n.id }, "u1")) as { fel: string }).fel, /färgpaket som hör till/);
  assert.deepEqual(await sattVal("craft", { paket: p.id, niva: n.id }, "u1"), { ok: true });
  assert.deepEqual(await garnvalet("craft"), { paket: { id: p.id, version: 1, namn: "Provgarner" }, niva: { id: n.id, namn: "Prov", ingar: ["wordmark"] } });
  assert.equal((await sparaPaket("craft", rent({ ...PROV, namn: "Provgarner 2" }), "u1", p.id))!.version, 2);
  assert.equal((await garnvalet("craft"))?.paket?.version, 2);
  assert.equal(await taBortNiva("craft", n.id), true);
  assert.equal(await taBortPaket("craft", p.id), true);
  assert.deepEqual([await garnvalet("craft"), await bolagetsNivaer("craft"), await bolagetsPaket("craft")], [undefined, [], []]);
});

test("adressen bär paketets version och vad nivån har, och utan val är den som förut", () => {
  assert.equal(garnParam(undefined), "");
  const q = new URLSearchParams(garnParam({ paket: { id: "gp-0123456789ab", version: 3, namn: "X" }, niva: { id: "n", namn: "N", ingar: [] } }));
  assert.deepEqual(garnUrAdress(q), { paket: { id: "gp-0123456789ab", version: 3, namn: "" }, niva: { id: "", namn: "", ingar: [] } });
  assert.equal(garnUrAdress(new URLSearchParams("g=../../x.1&n=åäö")), undefined);
});

test("med ett färgpaket stickas halsduken bara i dess garner, och stickordern har namnen och koderna", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const d = await design();
  const utan = await utkastet(d);
  const paket = (await sparaPaket("craft", rent(), "u1"))!;
  await sattVal("craft", { paket: paket.id, niva: null }, "u1");
  const spec = await utkastet(d);
  assert.deepEqual(spec.garn, { paket: { id: paket.id, version: 1, namn: "Provgarner" } });
  const hex = new Set(PROV.garner.map((g) => g.hex));
  assert.ok([...spec.yarns, ...Object.values(spec.idea.colors)].every((h) => hex.has(h)), JSON.stringify(spec.idea.colors));
  const [med, fore] = await Promise.all([scarfPackage(spec, "2026-12-22"), scarfPackage(utan, "2026-12-22")]);
  assert.ok(med.r.knit.palette.every((h) => hex.has(h)));
  assert.ok(med.r.report.maxColorsPerRow <= 4 && med.r.report.ok);
  const order = JSON.parse(fil(med, /stickorder\.json$/).toString()) as { yarnPackage: string; yarns: { hex: string; name: string; code: string }[] };
  assert.equal(order.yarnPackage, "Provgarner");
  for (const y of order.yarns) assert.deepEqual({ namn: y.name, kod: y.code }, PROV.garner.filter((g) => g.hex === y.hex).map(({ namn, kod }) => ({ namn, kod }))[0]);
  assert.match(fil(med, /garn\.csv$/).toString(), /Garnets namn;Kod[\s\S]*;P-0\d/);
  assert.match(fil(med, /\.txt$/).toString(), /Garner ur färgpaketet Provgarner/);
  // Utan paket står inget om garnernas namn någonstans.
  assert.ok(!/yarnPackage|"code"/.test(fil(fore, /stickorder\.json$/).toString()) && !/Garnets namn/.test(fil(fore, /garn\.csv$/).toString()));

  // Garnkartan ändras: produkten som finns stickas som förut, en ny får den nya versionen.
  await sparaPaket("craft", rent({ ...PROV, garner: PROV.garner.map((g, i) => (i ? g : { ...g, hex: "#000000" })) }), "u1", paket.id);
  const igen = await scarfPackage(spec, "2026-12-22");
  assert.equal(Buffer.compare(fil(igen, /\.bmp$/), fil(med, /\.bmp$/)), 0);
  assert.equal((await utkastet(d)).garn?.paket?.version, 2);
});

test("färger långt från närmaste garn varnas för i förhandsvisningen", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  await sattHalsduken("craft", true, "u1");
  const paket = (await sparaPaket("craft", rent({ namn: "Två garner", garner: [{ namn: "Rosa", kod: "R", hex: "#F4A7C0" }, { namn: "Mörkgrön", kod: "G", hex: "#0E3B22" }] }), "u1"))!;
  await sattVal("craft", { paket: paket.id, niva: null }, "u1");
  const d = await design();
  const r = await forhandsvisa(new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", cookie: await inloggadSom("admin") }, body: JSON.stringify({ designId: d.id, clubIds: [KLUBB], skus: [SCARF_SKU] }) }));
  const { items } = (await r.json()) as { items: { garn: { paket: string; garner: { namn: string }[]; langt: { farg: string; garn: string }[] } }[] };
  assert.equal(items[0].garn.paket, "Två garner");
  assert.ok(items[0].garn.langt.length, "klubbens färger finns inte i paketet");
  assert.ok(items[0].garn.langt.every((l) => ["Rosa R", "Mörkgrön G"].includes(l.garn)));
  assert.deepEqual(avvikelser(["#F4A7C0"], paket.garner), [], "en färg som finns i paketet varnas inte för");
});

test("klubbens märke syns i färgpaketets garner, i båda ändar och i wordmarket", async (t) => {
  // Klubbar där registrets märke saknar en färg som märket på halsduken har: vitt i ett blått, ett gult och ett grönt.
  const klubbar = [];
  for (const id of ["aby-if", "kortedala-if", "valbo-aif-bordtennis"]) if (await pocClub(id)) klubbar.push(id);
  if (!klubbar.length || !sellable(SCARF_SKU)) return t.skip("klubbarna finns inte här");
  const paket = (await sparaPaket("craft", rent({ ...PROV, garner: [...PROV.garner, { namn: "Provgrönt", kod: "P-06", hex: "#1E6B3A" }] }), "u1"))!;
  await sattVal("craft", { paket: paket.id, niva: null }, "u1");
  const d = await design();
  for (const id of klubbar) {
    const spec = readSpec((await clubProductDrafts(d, [id], [SCARF_SKU]))[0].spec) as ScarfSpec;
    assert.equal(spec.stopp, undefined, id);
    const { knit } = (await scarfPackage(spec, "2026-12-22")).r;
    const { cells } = knit.faces[0];
    const [nalar, varv] = [120, cells.length / 120];
    // Mitten av märket i halsdukens ena ände: där finns flera garner, inte bara bottnens.
    const antal = new Map<number, number>();
    for (let v = Math.round(varv * 0.145); v < varv * 0.18; v++) for (let n = 42; n < 78; n++) antal.set(cells[v * nalar + n], (antal.get(cells[v * nalar + n]) ?? 0) + 1);
    const alla = [...antal.values()].reduce((x, y) => x + y, 0);
    assert.ok(Math.max(...antal.values()) < alla * 0.93, `${id}: märket är en enfärgad fläck ${JSON.stringify([...antal])}`);
  }
});

test("kan paketets garner inte visa märket stoppas halsduken, med skälet i förhandsvisningen", async (t) => {
  const id = "kortedala-if";
  if (!(await pocClub(id)) || !sellable(SCARF_SKU)) return t.skip("klubben finns inte här");
  await sattHalsduken("craft", true, "u1");
  const paket = (await sparaPaket("craft", rent({ namn: "Svart och vitt", garner: [{ namn: "Svart", kod: "S", hex: "#1A1A1C" }, { namn: "Vitt", kod: "V", hex: "#F4F1EA" }] }), "u1"))!;
  await sattVal("craft", { paket: paket.id, niva: null }, "u1");
  const d = await design();
  const cookie = await inloggadSom("admin");
  const till = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
  const { items } = (await (await forhandsvisa(till({ designId: d.id, clubIds: [id], skus: [SCARF_SKU] }))).json()) as { items: { review: { besked: string; skal?: string } }[] };
  assert.equal(items[0].review.besked, "stoppad");
  assert.match(items[0].review.skal ?? "", /Märket syns inte\. Färgpaketets garner skiljer inte märkets färger åt/);
  await publicera(till({ clubIds: [id], skus: [SCARF_SKU] }), { params: Promise.resolve({ id: d.id }) });
  assert.equal((await query("SELECT 1 FROM club_products")).length, 0);
});

test("utan färgpaket är stickningen som förut, men förhandsvisningen säger när märket syns dåligt", async (t) => {
  const klubbar = ["kortedala-if", KLUBB];
  if (!(await finns()) || !(await pocClub(klubbar[0]))) return t.skip("klubbarna finns inte här");
  await sattHalsduken("craft", true, "u1");
  const d = await design();
  const r = await forhandsvisa(new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", cookie: await inloggadSom("admin") }, body: JSON.stringify({ designId: d.id, clubIds: klubbar, skus: [SCARF_SKU] }) }));
  const { items } = (await r.json()) as { items: { clubId: string; market?: boolean; review: { besked: string } }[] };
  assert.deepEqual(Object.fromEntries(items.map((i) => [i.clubId, [i.market ?? false, i.review.besked]])), { "kortedala-if": [true, "godkänd"], [KLUBB]: [false, "godkänd"] });
});

test("märkets former: färgskiftena som blir kvar i garnerna", async () => {
  const marke = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" rx="60" fill="#1D3F8C"/><path d="M60 60h180v40H60zM60 140h180v40H60zM60 220h180v30H60z" fill="#ffffff"/></svg>')).png().toBuffer();
  const farger = await markesfarger(marke);
  assert.ok(farger.length === 2 && farger.includes("#FFFFFF"), farger.join());
  assert.ok((await markesform(marke, ["#1D3F8C", "#F4F1EA"])) > 0.8);
  assert.equal(await markesform(marke, ["#1D3F8C"]), 0);
  // Ett märke i en färg har inga former att förlora.
  const enkelt = await sharp({ create: { width: 200, height: 200, channels: 4, background: "#1D3F8C" } }).png().toBuffer();
  assert.equal(await markesform(enkelt, ["#1D3F8C"]), 1);
});

test("nivån avgör om halsduken får ett wordmark, och skälet står i förhandsvisningen", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  const enkel = (await sparaNiva("craft", { namn: "Prov enkel", ingar: [], paket: [] }, "u1")) as { id: string };
  await sattVal("craft", { paket: null, niva: enkel.id }, "u1");
  const spec = await utkastet(await design());
  assert.equal(spec.pattern, undefined);
  assert.match(spec.note ?? "", /Nivån Prov enkel har inte wordmark/);
  assert.equal(spec.stopp, undefined);
});

test("bara den som får publicera når flödet, och paketet är aldrig ett annat bolags", async (t) => {
  if (!(await finns())) return t.skip("halsduken eller klubben finns inte här");
  await sattHalsduken("merch-mechanics", true, "u2");
  const p = (await sparaPaket("craft", rent(), "u1"))!;
  await sattVal("craft", { paket: p.id, niva: null }, "u1");
  const d = await insertDesign({ name: "Kapseln", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  const svar = await publicera(new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", cookie: await inloggadSom("admin", "merch-mechanics") }, body: JSON.stringify({ clubIds: [KLUBB], skus: [SCARF_SKU] }) }), { params: Promise.resolve({ id: d.id }) });
  assert.equal(svar.status, 200);
  const [rad] = await query<{ spec: Record<string, unknown> }>("SELECT spec FROM club_products");
  assert.ok(!("garn" in rad.spec));
});

test("två färger med samma garn blir ett garn i stickfilen", () => {
  const garner: Paket["garner"] = [{ namn: "Svart", kod: "", hex: "#000000" }, { namn: "Vitt", kod: "", hex: "#FFFFFF" }];
  const sida = (c: number[]) => ({ cells: Uint8Array.from(c), fringe: [0, 2] as [number, number] });
  const ut = iPaketet({ palette: ["#101010", "#F0F0F0", "#050505"], cells: Uint8Array.from([0, 1, 2]), faces: [sida([0, 1, 2]), sida([2, 1, 0])], fringe: [0, 2] } as unknown as Parameters<typeof iPaketet>[0], garner);
  assert.deepEqual([ut.palette, [...ut.cells], [...ut.faces[1].cells], ut.fringe], [["#000000", "#FFFFFF"], [0, 1, 0], [0, 1, 0], [0, 0]]);
});
