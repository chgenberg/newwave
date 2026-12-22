import "./hjalp";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { nwgBaser } from "@/lib/nwg/bas";
import { nwgUnderlag } from "@/lib/nwg/filer";
import { clubProductDrafts, garmentArt, type GarmentSpec, godkandaUtkast, jobFiles, pocClub, readSpec, registryClubs, scarfKontroll, type ScarfSpec } from "@/lib/poc/build";
import { pocCatalog, SCARF_SKU, sellable } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { type ClubProductDraft, insertDesign, upsertClubProducts } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";
import { angraAndring, avvisaKlubb, godkannKlubb, laggTillKlubb, regKlubb, sparaKlubb, synkaRegister } from "@/lib/register/klubbar";
import { hamtaMarke, laggMarke, markesFiler } from "@/lib/register/marke";
import { glomProfiler } from "@/lib/register/profil";
import { aktuellKlubb } from "@/lib/register/ritklubb";
import { stang, testdatabas } from "./hjalp";

/**
 * Klubbregistret hela vägen genom designflödet (New Waves krav U2 2.1–2.4 och 4.1–4.3): en egen klubb går från tillagd
 * till färdig tryckfil, och en rättad färg, ett rättat namn och ett nytt märke når tryckfilen – för det som skapas från
 * och med nu, medan det som redan är publicerat står kvar.
 */

process.env.NWG_GRANSKA = "0";
createRequire(import.meta.url)("playwright-core");
/** En svensk klubb ur registret med godkänt vektormärke. */
const KLUBB = "aik-friidrott";

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, club_registry, club_registry_log, register_meta, club_marks CASCADE");
  glomProfiler();
});
after(stang);

/** Ett påhittat märke: en sköld i blått och gult med en vit stjärna. */
const SKOLD = (farg = "#1B4F9C") =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240"><path d="M10 10H190V130C190 190 140 220 100 235C60 220 10 190 10 130Z" fill="${farg}"/><path d="M30 30H170V60H30Z" fill="#F2C230"/><path d="M100 85L112 120H150L120 142L131 178L100 156L69 178L80 142L50 120H88Z" fill="#FFFFFF"/></svg>`,
  );
const JA = { userId: "elin", ratt: true };

const design = (template = "kapsel") => insertDesign({ name: "Retro", source: { type: "ordmall", template }, companyId: "craft" });
async function utkast(d: Design, klubb: string, opts: Parameters<typeof clubProductDrafts>[3] = {}): Promise<ClubProductDraft | null> {
  if (!nwgBaser().length) return null;
  for (const p of pocCatalog().filter((x) => x.kind === "plagg")) {
    const [u] = godkandaUtkast(await clubProductDrafts(d, [klubb], [p.sku], opts)).ok;
    const s = u && readSpec(u.spec);
    if (s?.kind === "plagg" && s.product.baseId.startsWith("nwg-")) return u;
  }
  return null;
}
const plagg = (u: { spec: Record<string, unknown> }) => readSpec(u.spec) as GarmentSpec;
/** Tryckfilen (PDF) ritad som bild, och hur stor del av det tryckta som har färgen. */
async function andelIPdf(pdf: Buffer, hex: string): Promise<number> {
  const dir = mkdtempSync(path.join(tmpdir(), "klubbprofil-"));
  try {
    writeFileSync(path.join(dir, "t.pdf"), pdf);
    execFileSync("pdftocairo", ["-png", "-transp", "-singlefile", "-r", "100", path.join(dir, "t.pdf"), path.join(dir, "t")]);
    const { data } = await sharp(readFileSync(path.join(dir, "t.png"))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let [n, traff] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue;
      n++;
      if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 24) traff++;
    }
    return n ? traff / n : 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const tryckfil = async (s: GarmentSpec) => {
  const u = await nwgUnderlag(s);
  return { ...u, pdf: u.filer.find((f) => f.typ === "tryck")!.data };
};

test("en egen klubb: tillagd, märke uppladdat med bekräftad rätt, godkänd, vald och färdig tryckfil", async (t) => {
  const k = await laggTillKlubb({ namn: "SV Beispielstadt", land: "DE", typ: "klubb", sport: "Fußball", ort: "Beispielstadt" }, "johan");
  // Utan bekräftad rätt sparas inget märke.
  assert.ok("fel" in (await laggMarke(k.id, SKOLD(), "image/svg+xml", { userId: "johan", ratt: false })));
  assert.equal(await hamtaMarke(k.id), null);
  const m = await laggMarke(k.id, SKOLD(), "image/svg+xml", { userId: "johan", ratt: true });
  assert.ok("marke" in m && m.marke.vektor && m.marke.metod === "vektor", JSON.stringify(m));
  assert.equal(m.marke.rattAv, "johan");
  // Klubben fick färgerna ur märket som förslag.
  assert.deepEqual((await regKlubb(k.id))?.farger, ["#1B4F9C", "#F2C230", "#FFFFFF"]);
  const rad = async () => (await registryClubs()).find((r) => r[0] === k.id);
  assert.equal(await rad(), undefined, "ogranskad: inte i klubbvalet");
  const d = await design();
  assert.deepEqual(await clubProductDrafts(d, [k.id], pocCatalog().map((p) => p.sku)), [], "ogranskad: inga produkter");

  assert.equal(await godkannKlubb(k.id, "sara"), true);
  const r = await rad();
  assert.equal(r?.[8], "1", "klubben går att välja");
  assert.deepEqual([r?.[11], r?.[12]], ["klubb", "DE"]);

  const u = await utkast(d, k.id);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  assert.match(u.title, /^SV Beispielstadt /);
  const s = plagg(u);
  assert.match(s.profil ?? "", /^[0-9a-f]{16}$/);
  assert.match(u.mockupUrl, new RegExp(`&pf=${s.profil}`));
  const f = await tryckfil(s);
  assert.deepEqual(f.marke, { typ: "vektor" });
  assert.equal(f.vektor, true);
  assert.deepEqual(f.kontroll.problem, []);
  assert.ok((await andelIPdf(f.pdf, "#1B4F9C")) > 0.05, "klubbens blå finns i tryckfilen");
  // Produktbilden ritas med samma klubb.
  assert.ok(f.filer.some((x) => x.typ === "produktbild"));
});

test("ett rättat namn, en rättad färg och ett nytt märke når tryckfilen, och det publicerade ändras inte", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const d = await design();
  const innan = await utkast(d, KLUBB);
  if (!innan) return t.skip("New Waves sortiment finns inte här");
  assert.equal(plagg(innan).profil, undefined, "utan rättelser ser specifikationen ut precis som förut");
  assert.doesNotMatch(innan.mockupUrl, /pf=/);
  const [publicerad] = await upsertClubProducts([{ ...innan, status: "publicerad" }]);
  const gammal = await tryckfil(plagg(publicerad));

  await sparaKlubb(KLUBB, { namn: "Friidrott Rättnamn", farger: ["#0B7A3B", "#FFFFFF"] }, "johan");
  assert.deepEqual((await aktuellKlubb(KLUBB))?.andrat, [], "ett förslag som väntar på granskning ändrar inget");
  assert.ok("marke" in (await laggMarke(KLUBB, SKOLD("#0B7A3B"), "image/svg+xml", JA)));
  await godkannKlubb(KLUBB, "sara");
  assert.deepEqual((await aktuellKlubb(KLUBB))?.andrat, ["namn", "farger", "marke"]);

  // Det publicerade ritas likadant som innan.
  assert.equal((await tryckfil(plagg(publicerad))).motiv, gammal.motiv);

  const nytt = (await utkast(d, KLUBB))!;
  const s = plagg(nytt);
  assert.match(nytt.title, /^Friidrott Rättnamn /);
  assert.deepEqual(s.club.colors.slice(0, 2), ["#0B7A3B", "#FFFFFF"]);
  const ny = await tryckfil(s);
  assert.notEqual(ny.motiv, gammal.motiv);
  assert.deepEqual(ny.marke, { typ: "vektor" });
  assert.ok((await andelIPdf(ny.pdf, "#0B7A3B")) > 0.05, "den rättade färgen finns i tryckfilen");
  assert.equal(await andelIPdf(gammal.pdf, "#0B7A3B"), 0);
  // Bara namnet skiljer: motivet blir ett annat, så namnet är med i trycket.
  const medGamlaNamnet = await garmentArt({ ...s, profil: await profilMed(s.profil!, { name: "Annat Namn" }) });
  assert.notEqual((await garmentArt(s))?.svg, medGamlaNamnet?.svg);

  // Ändras registret igen står den här produkten kvar som den skapades.
  await sparaKlubb(KLUBB, { farger: ["#FF0000", "#FFFFFF"] }, "johan");
  await godkannKlubb(KLUBB, "sara");
  assert.equal((await tryckfil(s)).motiv, ny.motiv);
});

/** Samma sparade klubb med något ändrat, för att se att just det syns i trycket. */
async function profilMed(profil: string, andring: Record<string, unknown>) {
  const { fryst, frystKlubb } = await import("@/lib/register/ritklubb");
  const [r] = await query<{ club_id: string }>("SELECT club_id FROM club_profile_versions WHERE hash = $1", [profil]);
  return fryst({ ...(await frystKlubb(r.club_id, profil))!, ...andring });
}

test("en ändring som väntar: den förra godkända profilen gäller, och den går att ångra", async () => {
  const k = await laggTillKlubb({ namn: "Provlaget", farger: ["#112233", "#FFFFFF"], smeknamn: "Provarna" }, "johan");
  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(k.id, "sara");
  const forsta = await hamtaMarke(k.id);
  await sparaKlubb(k.id, { namn: "Fel namn", smeknamn: "" }, "johan");
  await laggMarke(k.id, SKOLD("#AA0000"), "image/svg+xml", JA);
  const nu = await aktuellKlubb(k.id);
  assert.deepEqual([nu?.klubb.name, nu?.klubb.smeknamn, nu?.klubb.marke], ["Provlaget", "Provarna", forsta?.hash]);
  assert.equal(await angraAndring(k.id, "sara"), true);
  const efter = await regKlubb(k.id);
  assert.deepEqual([efter?.namn, efter?.smeknamn, efter?.status], ["Provlaget", "Provarna", "godkand"]);
  assert.equal((await hamtaMarke(k.id))?.hash, forsta?.hash);
  assert.equal(await angraAndring(k.id, "sara"), false, "inget att ångra längre");
});

test("granskaren godkänner det hen såg: har uppgifterna ändrats sedan dess händer inget", async () => {
  const k = await laggTillKlubb({ namn: "Provlaget" }, "johan");
  const sedd = (await regKlubb(k.id))!.uppdateradAt;
  await new Promise((r) => setTimeout(r, 5));
  await sparaKlubb(k.id, { namn: "Ändrat under tiden" }, "johan");
  assert.equal(await godkannKlubb(k.id, "sara", sedd), false);
  assert.equal(await godkannKlubb(k.id, "sara", (await regKlubb(k.id))!.uppdateradAt), true);
});

test("en avvisad klubb går inte att välja, förhandsvisa eller göra produkter för – också en svensk i registret", async (t) => {
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const d = await design();
  assert.ok((await registryClubs()).some((r) => r[0] === KLUBB));
  await avvisaKlubb(KLUBB, "sara", "Fel förening");
  assert.equal((await registryClubs()).some((r) => r[0] === KLUBB), false);
  assert.deepEqual(await clubProductDrafts(d, [KLUBB], pocCatalog().map((p) => p.sku)), []);
  assert.equal(await aktuellKlubb(KLUBB), null);
});

test("märket: en bild ritas om utan AI, en för liten eller felaktig fil sägs ifrån, och en SVG rensas", async () => {
  const k = await laggTillKlubb({ namn: "Bildklubben" }, "johan");
  const png = await sharp(SKOLD(), { density: 300 }).png().toBuffer();
  const m = await laggMarke(k.id, png, "image/png", JA);
  assert.ok("marke" in m && m.marke.vektor && m.marke.metod === "omritad", JSON.stringify(m));
  assert.ok(m.marke.avvikelse! < 0.06, `avvikelse ${m.marke.avvikelse}`);
  const f = await markesFiler(k.id, m.marke.hash);
  assert.match(f!.svg!, /^<svg [^>]*viewBox/);

  const liten = await laggMarke(k.id, await sharp(png).resize(90).png().toBuffer(), "image/png", JA);
  assert.ok("marke" in liten && !liten.marke.vektor && /för litet/.test(liten.marke.problem ?? ""));
  await godkannKlubb(k.id, "sara");
  assert.equal((await registryClubs()).find((r) => r[0] === k.id)?.[8], "", "utan vektor går klubben inte att välja");

  assert.ok("fel" in (await laggMarke(k.id, Buffer.from("inte en bild"), "application/pdf", JA)));
  const elak = Buffer.from(SKOLD().toString().replace("<path", `<script>alert(1)</script><image href="https://exempel.se/spion.png" width="10" height="10"/><path onclick="x()"`));
  const e = await laggMarke(k.id, elak, "image/svg+xml", JA);
  assert.ok("marke" in e && e.marke.vektor);
  const ren = (await markesFiler(k.id, e.marke.hash))!.svg!;
  assert.doesNotMatch(ren, /script|href|onclick/);
  const text = await laggMarke(k.id, Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#000"/><text x="5" y="50">AB</text></svg>`), "image/svg+xml", JA);
  assert.ok("marke" in text && /konturer/.test(text.marke.problem ?? ""));
});

test("tryckfilerna till tryckeriet och halsduken använder den egna klubbens märke, namn och färger", async (t) => {
  const k = await laggTillKlubb({ namn: "SV Beispielstadt", land: "DE", farger: ["#1B4F9C", "#F2C230"] }, "johan");
  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(k.id, "sara");
  const d = await design();
  const alla = await clubProductDrafts(d, [k.id], pocCatalog().map((p) => p.sku));
  const [vanligt] = alla.filter((u) => readSpec(u.spec)?.kind === "plagg");
  assert.ok(vanligt);
  const [p] = await upsertClubProducts([{ ...vanligt, status: "publicerad" }]);
  const filer = await jobFiles({ id: "j1", orderNumber: "P-1", producer: "tryckeri", lineIds: ["l1"], createdAt: new Date().toISOString() }, [{ id: "l1", clubProductId: p.id, sku: p.sku, kind: "plagg", title: p.title, qty: 1, unitSek: 100 }], [p]);
  assert.ok(filer.length > 2, filer.map((f) => f.name).join(", "));
  const svg = filer.find((f) => f.name.endsWith("-original.svg"))!.data.toString("utf8");
  assert.match(svg, /<image href="data:image\/png/);
  if (!sellable(SCARF_SKU)) return t.skip("halsduken säljs inte i den här katalogen");
  const halsduk = alla.find((u) => u.sku === SCARF_SKU)!;
  const kontroll = await scarfKontroll(readSpec(halsduk.spec) as ScarfSpec);
  assert.ok(kontroll.garnerPerVarv >= 1 && kontroll.garnerPerVarv <= 6);
});

test("klubbens uppgifter har ändrats: den publicerade produkten visas som ändrad och görs om med samma val", async (t) => {
  const { andradeProdukter, gorOm } = await import("@/lib/poc/gorOm");
  const { sparaJustering } = await import("@/lib/poc/justering");
  const { listClubProducts, setClubProducts } = await import("@/lib/poc/store");
  if (!(await pocClub(KLUBB))) return t.skip("klubben finns inte här");
  await synkaRegister({ tvinga: true });
  const d = await design("retro-skript");
  const u = await utkast(d, KLUBB);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const farg = plagg(u).product.garment;
  const [vald] = godkandaUtkast(await clubProductDrafts(d, [KLUBB], [u.sku], { colors: { [u.sku]: farg } })).ok;
  const [p] = await upsertClubProducts([{ ...vald, status: "publicerad" }]);
  await sparaJustering(p.id, "craft", { skala: 0.8, x: 0, y: 0 });
  await setClubProducts({ ids: [p.id], bolag: "craft" }, { priceSek: 444, customPrice: true });
  assert.deepEqual(await andradeProdukter({ bolag: "craft" }), []);

  // Godkänt utan att något ändrats: inget att göra om.
  await sparaKlubb(KLUBB, { namn: (await regKlubb(KLUBB))!.namn }, "johan");
  await godkannKlubb(KLUBB, "sara");
  assert.deepEqual(await andradeProdukter({ bolag: "craft" }), []);

  await sparaKlubb(KLUBB, { farger: ["#E4572E", "#FFFFFF"] }, "johan");
  assert.deepEqual(await andradeProdukter({ bolag: "craft" }), [], "ett förslag som väntar räknas inte");
  await godkannKlubb(KLUBB, "sara");
  const andrade = await andradeProdukter({ bolag: "craft", clubId: KLUBB });
  assert.deepEqual(andrade.map((a) => [a.id, a.falt]), [[p.id, ["farger"]]]);
  assert.deepEqual(await andradeProdukter({ bolag: "merch-mechanics" }), [], "ett annat bolag ser dem inte");
  assert.equal((await gorOm([p.id], "merch-mechanics")).gjorda, 0, "och kan inte göra om dem");

  const r = await gorOm([p.id], "craft");
  assert.deepEqual([r.gjorda, r.stoppade.length, r.hoppade], [1, 0, 0]);
  const [efter] = await listClubProducts({ bolag: "craft", clubId: KLUBB });
  const s = plagg(efter);
  assert.equal(efter.id, p.id);
  assert.deepEqual([efter.status, efter.priceSek, efter.customPrice, s.product.garment, s.print.zone, s.print.justering?.skala], ["publicerad", 444, true, farg, plagg(vald).print.zone, 0.8]);
  assert.ok((await andelIPdf((await tryckfil(s)).pdf, "#E4572E")) > 0.02, `den nya färgen i tryckfilen (plagget ${s.product.garment})`);
  assert.deepEqual(await andradeProdukter({ bolag: "craft" }), []);
});

test("ett rättat smeknamn: varianten görs om med det nya och den gamla tas ur shoppen", async (t) => {
  const { andradeProdukter, gorOm } = await import("@/lib/poc/gorOm");
  const { listClubProducts } = await import("@/lib/poc/store");
  const k = await laggTillKlubb({ namn: "SV Beispielstadt", land: "DE", smeknamn: "Die Prob", farger: ["#1B4F9C", "#F2C230"] }, "johan");
  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(k.id, "sara");
  const d = await design();
  const u = await utkast(d, k.id, { variants: { [k.id]: [{ main: { from: "smeknamn" }, sub: { from: "mall" } }] } });
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const [p] = await upsertClubProducts([{ ...u, status: "publicerad" }]);
  assert.match(p.title, /Die Prob$/);
  await sparaKlubb(k.id, { smeknamn: "Die Probe" }, "johan");
  await godkannKlubb(k.id, "sara");
  assert.deepEqual((await andradeProdukter({ bolag: "craft" })).map((a) => a.falt), [["smeknamn"]]);
  assert.equal((await gorOm([p.id], "craft")).gjorda, 1);
  const alla = await listClubProducts({ bolag: "craft", clubId: k.id });
  assert.deepEqual(alla.map((x) => [x.title.split(" – ")[1], x.status]).sort(), [["Die Prob", "borttagen"], ["Die Probe", "publicerad"]]);
});

test("en flyttad tryckyta stannar på sin sida när produkten görs om", async () => {
  const { valetForYta } = await import("@/lib/nwg/val");
  assert.deepEqual(["brost", "vanster", "vanster-rek", "hoger", "hoger-rek", "rygg", "arm", "arm-hoger"].map(valetForYta), ["mitt", "vanster", "vanster", "vanster", "vanster", "rygg", "arm", "arm"]);
});

test("klubbens typsnitt: ett saknat flaggas och ritar inget, ett uppladdat med bekräftad rätt når tryckfilen", async (t) => {
  const { klubbensTypsnitt, sparaTypsnitt } = await import("@/lib/register/typsnitt");
  await query("TRUNCATE club_fonts");
  const k = await laggTillKlubb({ namn: "SV Beispielstadt", land: "DE", farger: ["#1B4F9C", "#F2C230"], typsnitt: { heading: "Beispiel Grotesk" } }, "johan");
  await laggMarke(k.id, SKOLD(), "image/svg+xml", JA);
  await godkannKlubb(k.id, "sara");
  const d = await design();
  const utan = await utkast(d, k.id);
  if (!utan) return t.skip("New Waves sortiment finns inte här");
  const sTypsnitt = (u: ClubProductDraft | null) => (plagg(u!).design as { typsnitt?: { rubrik?: string } }).typsnitt;
  assert.equal(sTypsnitt(utan), undefined, "utan valet ritas mallens eget");

  assert.deepEqual(await klubbensTypsnitt({ heading: "Beispiel Grotesk" }, "craft"), { val: null, saknas: ["Beispiel Grotesk"] });
  assert.equal(sTypsnitt(await utkast(d, k.id, { klubbensTypsnitt: true })), undefined, "ett typsnitt som saknas ritar designen med sitt eget");

  const fil = readFileSync(path.join(process.cwd(), "assets/fonts/wordmark/kavoon.ttf"));
  assert.ok("fel" in (await sparaTypsnitt("Beispiel Grotesk", fil, { userId: "johan", bolag: "craft", ratt: false })), "rätten krävs på servern");
  assert.deepEqual(await sparaTypsnitt("Beispiel Grotesk", fil, { userId: "johan", bolag: "craft", ratt: true }), { ok: true });
  const med = await utkast(d, k.id, { klubbensTypsnitt: true });
  const s = plagg(med!);
  assert.match(sTypsnitt(med)?.rubrik ?? "", /^fil:[0-9a-f]{16}$/);
  // Det är just klubbens typsnitt som ritas: samma tryck som med samma fil bland våra egna, och ett annat än utan valet.
  const ritad = (await garmentArt(s))!.svg;
  assert.equal(ritad, (await garmentArt({ ...s, design: { ...s.design, typsnitt: { rubrik: "kavoon" } } } as GarmentSpec))!.svg);
  assert.notEqual(ritad, (await garmentArt(plagg(utan)))!.svg);
  const [a, b] = [await tryckfil(s), await tryckfil(plagg(utan))];
  assert.notEqual(a.motiv, b.motiv, "tryckfilen är en annan");
  assert.deepEqual(a.kontroll.problem, []);
});

/** En PDF som ett ritprogram gör den: en vit platta över hela sidan, skölden i blått och bandet i gult. */
function skoldPdf(): Buffer {
  const innehall = "1 1 1 rg 0 0 300 300 re f\n0.106 0.310 0.612 rg 60 260 m 240 260 l 240 140 l 240 80 190 50 150 35 c 110 50 60 80 60 140 c h f\n0.949 0.761 0.188 rg 80 210 140 30 re f\n";
  const objekt = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<<>>>>", `<</Length ${innehall.length}>>stream\n${innehall}endstream`];
  let ut = "%PDF-1.4\n";
  const lagen = objekt.map((o, i) => {
    const vid = ut.length;
    ut += `${i + 1} 0 obj${o}endobj\n`;
    return vid;
  });
  const xref = ut.length;
  ut += `xref\n0 5\n0000000000 65535 f \n${lagen.map((l) => `${String(l).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(ut, "latin1");
}

test("ett märke som PDF: vektorn läses direkt, sidans vita platta följer inte med, och klubben når tryckfilen", async (t) => {
  const k = await laggTillKlubb({ namn: "PDF-klubben" }, "johan");
  const m = await laggMarke(k.id, skoldPdf(), "application/pdf", JA);
  assert.ok("marke" in m && m.marke.vektor && m.marke.metod === "vektor", JSON.stringify(m));
  const f = (await markesFiler(k.id, m.marke.hash))!;
  // Märket är beskuret till skölden (180 × 225), och hörnet är genomskinligt.
  const { data, info } = await sharp(Buffer.from(f.svg!)).resize({ height: 450 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.ok(Math.abs(info.width / info.height - 180 / 225) < 0.03, `${info.width} × ${info.height}`);
  assert.equal(data[(info.height - 1) * info.width * 4 + 3], 0, "nedre vänstra hörnet är genomskinligt");
  await godkannKlubb(k.id, "sara");
  assert.equal((await registryClubs()).find((r) => r[0] === k.id)?.[8], "1");
  const u = await utkast(await design(), k.id);
  if (!u) return t.skip("New Waves sortiment finns inte här");
  const fil = await tryckfil(plagg(u));
  assert.deepEqual([fil.marke, fil.vektor, fil.kontroll.problem], [{ typ: "vektor" }, true, []]);
});
