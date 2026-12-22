import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { GET as portalensZip } from "@/app/api/v1/b2b/bilder/[klubb]/route";
import { GET as portalensBild } from "@/app/api/v1/b2b/bilder/[klubb]/[run]/route";
import { GET as frilagdRoute } from "@/app/api/v1/bildmallar/[id]/frilagd/route";
import { POST as detaljRoute } from "@/app/api/v1/bildmallar/[id]/detalj/route";
import { POST as provRoute } from "@/app/api/v1/bildmallar/[id]/prov/route";
import { GET as ytorRoute } from "@/app/api/v1/bildmallar/[id]/ytor/route";
import { POST as uppladdning } from "@/app/api/v1/bildmallar/route";
import { GET as grafikfilRoute } from "@/app/api/v1/bildmallar/grafik/[grafik]/route";
import { GET as grafiklistan, POST as grafikRoute } from "@/app/api/v1/bildmallar/grafik/route";
import { POST as gruppRoute } from "@/app/api/v1/bildmallar/grupp/route";
import { GET as zipRoute } from "@/app/api/v1/bildmallar/korning/[id]/zip/route";
import { POST as wordmarkRoute } from "@/app/api/v1/bildmallar/wordmark/route";
import { formatFor, forhandsbild, nyDetalj, ytorIUtsnitt } from "@/lib/bildmallar/detalj";
import { frilagg, IngenBotten } from "@/lib/bildmallar/frilagg";
import { byggGrupp, produktensCm } from "@/lib/bildmallar/grupp";
import { bild, filnamn, godkandaBilder, godkann, korOmgang, skapaKorning, zip } from "@/lib/bildmallar/korning";
import { bolagetsVal, hamtaMall, idag, kopieradeYtor, mallFoto, nyMall, renderaForKlubb, sparaMall, sparaRatt, UTGANGEN } from "@/lib/bildmallar/mallar";
import { iEnTon, komponera, kontrast, sparaGrafik, type Underlag, underlagFor, valjFarg } from "@/lib/bildmallar/motiv";
import { bryt, faltI, fyllFalt, inomYtan, type MotivDel, nyDel, skalad, UPPSTALLNINGAR } from "@/lib/bildmallar/motivdel";
import { FORMATEN, rendera, type Yta } from "@/lib/bildmallar/motor";
import { avbildning, franMotor, paMotivet, tillMotor } from "@/lib/bildmallar/redigera";
import { stallUpp } from "@/lib/bildmallar/uppstallning";
import { mallensMotiv, tarKorningensVal } from "@/lib/bildmallar/val";
import { pocClub } from "@/lib/poc/build";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { stadaBilder } from "./bildmapp";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Bildmallarna (krav U2 16): sammansatta motiv, grupper, närbilder, rätten till fotot, exporten och vem som når bilderna. */

createRequire(import.meta.url)("playwright-core");
const [KLUBB, ANNAN, MM] = ["aik-friidrott", "djurgardens-if-bandy", "merch-mechanics"];
const VIT = "#FFFFFF";

before(testdatabas);
beforeEach(async () => {
  await stadaBilder();
  await query("TRUNCATE image_templates, image_runs, image_results, image_template_layers, image_graphics, designs CASCADE");
  await tomKonton();
});
after(async () => {
  await stadaBilder();
  await stang();
});

const svg = (inre: string, w = 900, h = 1200) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inre}</svg>`);
/** Ett påhittat produktfoto: en färgad form på vit botten. */
const foto = (hex = "#1C2A4A", w = 900, h = 1200, inre?: string) =>
  sharp({ create: { width: w, height: h, channels: 3, background: VIT } })
    .composite([{ input: svg(inre ?? `<rect x="${w * 0.2}" y="${h * 0.15}" width="${w * 0.6}" height="${h * 0.7}" rx="30" fill="${hex}"/>`, w, h) }])
    .jpeg({ quality: 96 })
    .toBuffer();
const yta = (o: Partial<Yta> = {}): Yta => ({ id: "brost", etikett: "Bröstet", yta: { quad: [[0.35, 0.3], [0.65, 0.3], [0.65, 0.5], [0.35, 0.5]] }, metod: "tryck", mork: true, mjuk: false, motiv: "wordmark", ...o });
const text = (o: Partial<MotivDel> = {}): MotivDel => ({ id: "del-1", slag: "text", x: 0, y: 0, w: 1, h: 1, text: "{klubb}", typsnitt: "anton", ...o });
const mall = async (o: { hex?: string; ytor?: Yta[]; w?: number; h?: number; bolag?: string; till?: string; namn?: string } = {}) =>
  nyMall({ companyId: o.bolag ?? "craft", namn: o.namn ?? "Hoodie fram", typ: "studio", foto: await foto(o.hex, o.w, o.h), ytor: o.ytor ?? [yta({ delar: [text()] })], ...(o.till ? { ratt: { till: o.till } } : {}) }, "test");
/** En påhittad klubb: tre färger, och ingenting i registret behövs. */
const underlag = (o: Partial<Underlag> = {}): Underlag => ({ id: KLUBB, namn: "Provklubben", klubb: { colors: ["#1C2A4A", "#F5C400", VIT] } as unknown as Underlag["klubb"], poc: { id: KLUBB, name: "Provklubben", logo: "" } as unknown as Underlag["poc"], falt: { klubb: "Provklubben", ort: "Provorten", "år": "", sport: "Innebandy" }, typsnitt: null, typsnittSaknas: [], ...o });
/** Medelfärgen av det täckande i en genomskinlig bild, och hur stor del som täcks. */
async function farg(png: Buffer, ruta?: { left: number; top: number; width: number; height: number }) {
  const s = sharp(png).ensureAlpha();
  const { data } = await (ruta ? s.extract(ruta) : s).raw().toBuffer({ resolveWithObject: true });
  const [n, sum] = [data.length / 4, [0, 0, 0]];
  let tackt = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] <= 200) continue;
    tackt++;
    for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  }
  return { andel: tackt / n, rgb: sum.map((v) => Math.round(v / Math.max(1, tackt))) };
}
const punkt = async (b: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.round(y * info.height) * info.width + Math.round(x * info.width)) * 3;
  return [data[i], data[i + 1], data[i + 2]];
};
const klubbenFinns = async () => Boolean(await pocClub(KLUBB));
const imorgon = "2099-12-31";
const igar = "2020-01-01";
const anrop = (cookie: string, body?: unknown, url = "http://localhost/") => new Request(url, { method: body === undefined ? "GET" : "POST", headers: { cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const med = <T extends object>(params: T) => ({ params: Promise.resolve(params) });

// ── Delarna, texten och färgen ──────────────────────────────────────────────

test("fälten byts per klubb, och en rad som saknar sitt fält utgår i stället för att bli halv", () => {
  assert.deepEqual(fyllFalt("{klubb}\nSedan {år}", { klubb: "Åby IF", "år": "1921" }), { rader: ["Åby IF", "Sedan 1921"], saknas: [] });
  assert.deepEqual(fyllFalt("{klubb}\nSedan {år}", { klubb: "Åby IF" }), { rader: ["Åby IF"], saknas: ["år"] });
  assert.deepEqual(fyllFalt("{ort} {år}", { ort: "Åby" }), { rader: ["Åby"], saknas: ["år"] });
  assert.deepEqual(fyllFalt("{okänt} text", {}), { rader: ["{okänt} text"], saknas: [] });
  assert.deepEqual(faltI("{Klubb} {klubb} {annat} {sport}"), ["klubb", "sport"]);
});

test("radbrytningen delar vid mellanslagen där raderna blir jämnast", () => {
  assert.deepEqual(bryt("Djurgårdens Idrottsförening Bandy", 2), ["Djurgårdens", "Idrottsförening Bandy"]);
  assert.deepEqual(bryt("Ett", 3), ["Ett"]);
  assert.equal(bryt("ett två tre fyra", 4).length, 4);
});

test("delarna håller sig inom ytan, och en ny del hamnar under dem som finns", () => {
  assert.deepEqual(inomYtan({ x: 0.9, y: -1, w: 0.4, h: 2 }), { x: 0.6, y: 0, w: 0.4, h: 1 });
  const s = skalad({ x: 0.4, y: 0.4, w: 0.2, h: 0.1 }, 100);
  assert.ok(s.w <= 1 && s.h <= 1 && Math.abs(s.w / s.h - 2) < 0.01, "formen är kvar");
  const forst = nyDel("wordmark", []);
  const nasta = nyDel("text", [{ ...forst, h: 0.6 }]);
  assert.ok(nasta.y >= 0.6 && nasta.y + nasta.h <= 1);
  assert.notEqual(nasta.id, forst.id);
});

test("färgen: klubbens färg som inte syns byts mot nästa av klubbens, en fast färg ändras aldrig men flaggas", () => {
  const klubb = ["#1C2A4A", "#F5C400"];
  assert.equal(valjFarg("klubb1", klubb, VIT).hex, "#1C2A4A");
  assert.equal(valjFarg("klubb1", klubb, "#1C2A4A").hex, "#F5C400", "marint syns inte på marint");
  assert.equal(valjFarg("klubb1", ["#1C2A4A"], "#111111").hex, "#FFFFFF", "ingen av klubbens färger syns");
  assert.deepEqual(valjFarg("svart", klubb, "#1C2A4A"), { hex: "#111111", svag: true });
  // Produktens angivna färg är mörkare än den ser ut på fotot: då avgör fotot.
  const gron = "#00843D";
  assert.ok(kontrast(gron, "#1C2A4A") > 2.9 && kontrast(gron, "#2B3C63") < 2.6);
  assert.equal(valjFarg("klubb1", [gron, "#F5E12B"], "#1A2745", "#2B3C63").hex, "#F5E12B");
});

test("motivet sätts ihop: varje del i sin ruta och färg, och det som saknas blir ett undantag", async () => {
  const delar: MotivDel[] = [text({ h: 0.5, farg: "vit" }), text({ id: "del-2", y: 0.5, h: 0.5, text: "Sedan {år}" }), text({ id: "del-3", x: 0, y: 0.6, w: 1, h: 0.4, text: "{ort}", farg: "klubb2" })];
  const k = await komponera(delar, 2, underlag(), { bolag: "craft", plagg: "#1C2A4A" });
  assert.deepEqual(k.undantag, ["År saknas för klubben."]);
  const m = await sharp(k.png!).metadata();
  assert.equal(Math.round((m.width! / m.height!) * 10), 20, "duken har ytans proportion");
  const halv = Math.floor(m.height! / 2);
  assert.deepEqual((await farg(k.png!, { left: 0, top: 0, width: m.width!, height: halv })).rgb, [255, 255, 255]);
  const under = (await farg(k.png!, { left: 0, top: halv + 40, width: m.width!, height: halv - 40 })).rgb;
  assert.ok(under[0] > 235 && under[2] < 20, `klubbens gula, inte ${under}`);
  const svart = await komponera([text({ farg: "svart" })], 2, underlag(), { bolag: "craft", plagg: "#1C2A4A" });
  assert.deepEqual(svart.undantag, ["Texten syns dåligt mot plagget."]);
  assert.equal((await komponera([text({ text: "{år}" })], 2, underlag(), { bolag: "craft", plagg: VIT })).png, null, "inget att lägga på ytan");
});

test("en yta som graveras eller trycks i en färg: alla delar får den, och märkets ljusa partier lämnas tomma", async () => {
  const marke = await sharp(svg(`<rect width="200" height="100" fill="#0A5C2C"/><rect y="100" width="200" height="100" fill="#FFFFFF"/>`, 200, 200)).png().toBuffer();
  const ton = await iEnTon(marke, "#777777");
  assert.ok((await farg(ton, { left: 0, top: 0, width: 200, height: 90 })).andel > 0.99);
  assert.equal((await farg(ton, { left: 0, top: 110, width: 200, height: 90 })).andel, 0);
  const k = await komponera([text({ h: 0.5, farg: "klubb2" }), text({ id: "del-2", y: 0.5, h: 0.5, farg: "vit" })], 2, underlag(), { bolag: "craft", plagg: "#1C2A4A", enTon: true });
  const { rgb } = await farg(k.png!);
  assert.ok(Math.abs(rgb[0] - 0xf5) < 3 && rgb[2] < 6, `en enda färg, inte ${rgb}`);
});

test("ett annat bolags design, grafik och typsnitt ritas aldrig", async () => {
  const png = await sharp(svg(`<rect width="100" height="100" fill="#FF0000"/>`, 100, 100)).png().toBuffer();
  const [min, deras] = [await sparaGrafik({ companyId: "craft", namn: "min.png", png, ratt: "nu" }, "test"), await sparaGrafik({ companyId: MM, namn: "deras.png", png, ratt: "nu" }, "test")];
  assert.equal(min.namn, "min");
  assert.equal((await sparaGrafik({ companyId: "craft", namn: "igen.png", png, ratt: "nu" }, "test")).id, min.id, "samma fil sparas en gång");
  const grafik = (id: string): MotivDel => ({ id: "del-1", slag: "grafik", x: 0, y: 0, w: 1, h: 1, grafik: id });
  assert.ok((await komponera([grafik(min.id)], 1, underlag(), { bolag: "craft", plagg: VIT })).png);
  assert.deepEqual(await komponera([grafik(deras.id)], 1, underlag(), { bolag: "craft", plagg: VIT }), { png: null, undantag: ["Grafiken finns inte längre."] });
  const d = await insertDesign({ name: "Deras", source: { type: "ordmall", template: "kapsel" }, companyId: MM });
  assert.deepEqual((await komponera([{ id: "del-1", slag: "design", x: 0, y: 0, w: 1, h: 1, design: d.id }], 1, underlag(), { bolag: "craft", plagg: VIT })).undantag, ["Designen finns inte längre."]);
  assert.equal(await bolagetsVal({ design: d.id }, "craft"), null);
  assert.deepEqual(await bolagetsVal({ design: d.id }, MM), { design: d.id });
  await query("INSERT INTO club_fonts (hash, key, name, company_id, uploaded_by, rights_at, bytes) VALUES ('ff00ff00ff00', 'prov', 'Prov', $1, 'test', now(), '\\x00') ON CONFLICT DO NOTHING", [MM]).catch(() => null);
  assert.deepEqual((await komponera([text({ typsnitt: "fil:ff00ff00ff00" })], 2, underlag(), { bolag: "craft", plagg: VIT })).undantag, ["Typsnittet finns inte längre."]);
  await query("DELETE FROM club_fonts WHERE hash = 'ff00ff00ff00'").catch(() => null);
});

// ── Verktyget ───────────────────────────────────────────────────────────────

test("verktyget: motivet följer med ytan, och en punkt på fotot blir samma punkt på motivet också på en böjd yta", () => {
  const delar = UPPSTALLNINGAR.textblock.delar.map((d) => ({ ...d }));
  const plan = yta({ delar, plagg: "#1C2A4A", cm: 28 });
  assert.deepEqual(tillMotor(franMotor(plan, 900, 1200), 900, 1200), plan);
  const bojd = franMotor(yta({ delar, yta: { cx: 0.5, cy: 0.5, w: 0.3, h: 0.2, bend: 70 } }), 900, 1200);
  const f = avbildning(bojd, 900, 1200);
  for (const [u, v] of [[0.5, 0.5], [0.1, 0.2], [0.85, 0.9]] as const) {
    const [a, b] = paMotivet(f, f(u, v));
    assert.ok(Math.abs(a - u) < 0.01 && Math.abs(b - v) < 0.01, `${u},${v} blev ${a},${b}`);
  }
  const [mitt, kant] = [f(0.55, 0.5)[0] - f(0.45, 0.5)[0], f(1, 0.5)[0] - f(0.9, 0.5)[0]];
  assert.ok(kant < mitt * 0.95, "kanten är smalare än mitten på en böjd yta");
});

test("körningen frågar bara efter wordmark när någon yta tar det, och heter annars efter mallens motiv", () => {
  const yta = (mer: Partial<Yta> = {}) => ({ motiv: "wordmark" as const, metod: "tryck" as const, ...mer });
  const [marke, wordmark] = [nyDel("marke", []), nyDel("wordmark", [])];
  assert.equal(tarKorningensVal([yta()]), true);
  assert.equal(tarKorningensVal([yta({ motiv: "marke" }), yta({ delar: [wordmark] })]), true);
  assert.equal(tarKorningensVal([yta({ delar: [{ ...wordmark, mall: "kapsel" }, marke] })]), false, "ett fast wordmark");
  assert.deepEqual([[yta({ motiv: "marke" })], [yta({ metod: "stick" })], [yta({ delar: [marke] })]].map((y) => [tarKorningensVal(y), mallensMotiv(y)]), [[false, "Märket"], [false, "Halsduken"], [false, "Eget motiv"]]);
});

test("kopierade ytor: platsen följer med, och plagget mäts på det nya fotot", async () => {
  const [ljus] = await kopieradeYtor([yta({ mork: true, plagg: "#1C2A4A" })], await foto("#EFEFEF"));
  assert.deepEqual([ljus.mork, ljus.plagg, ljus.yta], [false, undefined, yta().yta]);
  assert.equal((await kopieradeYtor([yta({ mork: false })], await foto("#1A1A1C")))[0].mork, true);
});

// ── Friläggningen och gruppen ───────────────────────────────────────────────

test("friläggningen: kanten utan ljus rand, hålet i handtaget öppnas, och en miljö eller en beskuren produkt nekas", async () => {
  const kasse = await foto("", 900, 1200, `<path d="M300 420 v-120 a150 150 0 0 1 300 0 v120" fill="none" stroke="#B3202C" stroke-width="46"/><rect x="220" y="400" width="460" height="600" fill="#B3202C"/>`);
  const f = await frilagg(kasse);
  const { data, info } = await sharp(f.png).raw().toBuffer({ resolveWithObject: true });
  const vid = (x: number, y: number) => data.subarray((Math.round(y - f.ruta.y * 1200) * info.width + Math.round(x - f.ruta.x * 900)) * 4).subarray(0, 4);
  assert.equal(vid(450, 330)[3], 0, "hålet i handtaget");
  assert.equal(vid(450, 700)[3], 255);
  let ljusa = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40 && data[i + 1] > 120) ljusa++;
  assert.ok(ljusa < 40, `${ljusa} ljusa bildpunkter i kanten`);
  await assert.rejects(frilagg(await sharp({ create: { width: 600, height: 600, channels: 3, background: "#888888", noise: { type: "gaussian", mean: 120, sigma: 60 } } }).jpeg().toBuffer()), IngenBotten);
  await assert.rejects(frilagg(await foto("", 900, 1200, `<rect x="200" y="300" width="500" height="900" fill="#B3202C"/>`)), IngenBotten);
});

test("friläggningen: skuggan på bottnen följer med som skugga, inte som en vit platta, och en vit mudd är inte en skugga", async () => {
  // Som i en riktig studio: en mjuk skugga under produkten, och lite brus i fotot.
  const studio = async (hex: string, mudd: string, styrka = 0.55) => {
    const [w, h] = [900, 1200];
    const skugga = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: svg(`<ellipse cx="450" cy="900" rx="270" ry="22" fill="#000" fill-opacity="${styrka}"/>`) }]).png().toBuffer().then((b) => sharp(b).blur(12).png().toBuffer());
    const bild = await sharp({ create: { width: w, height: h, channels: 3, background: VIT } })
      .composite([{ input: skugga }, { input: svg(`<rect x="220" y="250" width="460" height="650" rx="14" fill="${hex}"/>${mudd}`) }])
      .removeAlpha()
      .raw()
      .toBuffer();
    for (let i = 0; i < bild.length; i++) bild[i] = Math.max(0, Math.min(255, bild[i] + ((i * 7919) % 5) - 2));
    const f = await frilagg(await sharp(bild, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 92 }).toBuffer(), { skugga: true });
    const { data, info } = await sharp(f.png).raw().toBuffer({ resolveWithObject: true });
    const rad = (y: number) => Math.round(y * h - f.ruta.y * h);
    let platta = 0;
    // Det som är ljust och täcker under produktens nederkant.
    for (let y = rad(0.76); y < info.height; y++) for (let x = 0; x < info.width; x++) { const i = (y * info.width + x) * 4; if (data[i + 3] > 200 && data[i] > 130) platta++; }
    const vid = (x: number, y: number) => [...data.subarray((Math.round(y - f.ruta.y * h) * info.width + Math.round(x - f.ruta.x * w)) * 4).subarray(0, 4)];
    return { f, platta, vid };
  };
  for (const [hex, styrka] of [["#141416", 0.55], ["#1C2A4A", 0.55], ["#8E9196", 0.2], ["#C8A878", 0.25]] as const) {
    const { f, platta, vid } = await studio(hex, "", styrka);
    assert.ok(f.skugga, hex);
    assert.ok(platta < 60, `${hex}: ${platta} ljusa bildpunkter under produkten`);
    assert.equal(vid(450, 600)[3], 255, "produkten är hel");
    const under = vid(450, 915);
    assert.ok(under[0] < 40 && under[3] > 8 && under[3] < 220, `${hex}: skuggan är genomskinligt svart, inte ${under}`);
  }
  // En vit mudd längst ner har en skarp kant mot bottnen: den hör till produkten.
  const medMudd = await studio("#141416", `<rect x="220" y="850" width="460" height="50" fill="#E9E9E6"/>`);
  assert.equal(medMudd.vid(450, 875)[3], 255, "mudden är kvar");
  assert.ok(medMudd.vid(450, 875)[0] > 200);
});

test("uppställningen: rätt storlek mot varandra, allt ryms, och den mittersta står främst när de överlappar", () => {
  const p = [{ mall: "a", cm: 80, kvot: 0.7 }, { mall: "b", cm: 80, kvot: 0.7 }, { mall: "c", cm: 20, kvot: 1 }];
  for (const form of ["rad", "overlapp", "trappa"] as const)
    for (const format of ["liggande", "kvadrat", "staende"] as const) {
      const u = stallUpp(p, form, { format, bakgrund: VIT, skugga: "golv" });
      assert.deepEqual(u.delar.map((d) => d.cm).sort(), [20, 80, 80]);
      for (const d of u.delar) assert.ok(d.x > 0 && d.x < 1 && d.y > 0 && d.y <= 1, `${form} ${format}`);
    }
  assert.equal(stallUpp(p, "overlapp", { format: "liggande", bakgrund: VIT, skugga: "golv" }).delar.at(-1)!.mall, "b");
});

test("gruppen: motivet ligger på varje produkt, det som står framför täcker det bakom, och fotona är bolagets egna", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const [a, b] = [await mall({ namn: "Hoodie · Marin" }), await mall({ hex: "#B3202C", namn: "Hoodie · Röd" })];
  const deras = await mall({ bolag: MM });
  const upp = { format: "liggande" as const, bakgrund: "#EFEFEC", skugga: "golv" as const, breddCm: 160, delar: [{ mall: a.id, x: 0.42, y: 0.85, cm: 80 }, { mall: b.id, x: 0.58, y: 0.85, cm: 80 }] };
  const g = await byggGrupp({ companyId: "craft", namn: "Två", upp }, "test");
  assert.deepEqual([g.typ, g.ytor.length, g.ytor.map((y) => y.etikett), Boolean(g.grupp)], ["grupp", 2, ["Marin", "Röd"], true]);
  assert.ok(g.ytor.every((y) => y.delar?.length === 1 && y.plagg && y.lager), "motivet, färgen och platsen följer med varje produkt");
  assert.equal(Number((await query("SELECT count(*) AS n FROM image_template_layers WHERE template_id = $1", [g.id]))[0].n), 2);
  // Den bakre produktens yta sticker in under den främre: där syns den främre produkten, inte motivet.
  const vita = g.ytor.map((y) => ({ ...y, delar: [text({ farg: "vit" as const, text: "MMMMMMMM" })] }));
  const f = (await mallFoto(g.id, "craft"))!.data;
  const r = await renderaForKlubb({ ...g, ytor: [vita[0]] }, f, KLUBB, {});
  const under = [0.545, 0.6];
  const [fore, efter] = [await punkt(f, under[0], under[1]), await punkt(r.png!, under[0], under[1])];
  assert.ok(fore[0] > 120 && fore.every((v, i) => Math.abs(v - efter[i]) < 6), `röda produkten är orörd: ${fore} mot ${efter}`);
  await assert.rejects(byggGrupp({ companyId: "craft", namn: "Deras", upp: { ...upp, delar: [{ mall: deras.id, x: 0.5, y: 0.8, cm: 80 }] } }, "test"));
  await sparaRatt(b.id, "craft", { till: igar });
  await assert.rejects(byggGrupp({ companyId: "craft", namn: "Utgången", upp }, "test"), new RegExp(UTGANGEN.slice(0, 20)));
  assert.equal(await produktensCm({ companyId: "craft", kalla: undefined, bredd: 900, hojd: 1200, ytor: [] }, { ruta: { x: 0, y: 0, w: 1, h: 1 } }), null, "okänt mått gissas inte");
});

test("ett wordmark i en grupp ritas för plaggets färg", async (t) => {
  const u = await underlagFor(KLUBB, "craft");
  if (!u) return t.skip("klubben finns inte här");
  const m = await mall({ ytor: [yta({ plagg: "#1C2A4A" })] });
  const r = await renderaForKlubb(m, (await mallFoto(m.id, "craft"))!.data, KLUBB, { wordmark: "kapsel" });
  assert.ok(r.png);
  // Klubbens marinblå hade inte synts på det marinblå plagget.
  const { data } = await sharp(r.png!).removeAlpha().extract({ left: 315, top: 360, width: 270, height: 240 }).raw().toBuffer({ resolveWithObject: true });
  let ljusa = 0;
  for (let i = 0; i < data.length; i += 3) if (0.3 * data[i] + 0.6 * data[i + 1] + 0.1 * data[i + 2] > 110) ljusa++;
  assert.ok(ljusa > 800, `${ljusa} bildpunkter syns mot plagget`);
});

// ── Närbilden ───────────────────────────────────────────────────────────────

test("närbilden: nekas när fotot är för litet, annars följer ytan med och bara formaten som räcker till tas ut", async () => {
  const liten = await mall();
  await assert.rejects(nyDetalj({ companyId: "craft", mall: liten.id, namn: "", ruta: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } }, "test"), /för litet/);
  const stor = await mall({ w: 2400, h: 3000 });
  await assert.rejects(nyDetalj({ companyId: MM, mall: stor.id, namn: "", ruta: { x: 0, y: 0, w: 1, h: 1 } }, "test"), /finns inte/);
  await assert.rejects(nyDetalj({ companyId: "craft", mall: stor.id, namn: "", ruta: { x: 0.5, y: 0.6, w: 0.45, h: 0.38 } }, "test"), /ytor syns/);
  const d = await nyDetalj({ companyId: "craft", mall: stor.id, namn: "", ruta: { x: 0.25, y: 0.2, w: 0.5, h: 0.4 } }, "test");
  assert.deepEqual([d.typ, d.bredd, d.hojd, d.ytor.length], ["detalj", 1200, 1200, 1]);
  assert.deepEqual(ytorIUtsnitt([yta()], 2400, 3000, { x: 0.25, y: 0.2, w: 0.5, h: 0.4 })[0].yta, d.ytor[0].yta);
  await assert.rejects(nyDetalj({ companyId: "craft", mall: d.id, namn: "", ruta: { x: 0, y: 0, w: 1, h: 1 } }, "test"));
  assert.ok(!formatFor(d, FORMATEN).includes("affisch"), "en liten närbild räcker inte till en affisch");
  assert.deepEqual(formatFor(liten, FORMATEN), FORMATEN, "för alla andra mallar är valen som förut");
  assert.deepEqual(formatFor({ ...liten, typ: "detalj" }, FORMATEN), FORMATEN, "också för en detalj som laddades upp före närbilderna");
  // En ny närbild som laddas upp för sig har samma gräns.
  const ladda = async (w: number, h: number) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ namn: "Närbild", typ: "detalj", ratt: "1" })) form.set(k, v);
    form.set("foto", new File([new Uint8Array(await foto("#1C2A4A", w, h))], "nara.jpg", { type: "image/jpeg" }));
    const r = await uppladdning(new Request("http://x", { method: "POST", headers: { cookie: kaka }, body: form }));
    return [r.status, ((await r.json()) as { fel?: string }).fel ?? ""] as const;
  };
  const kaka = await inloggadSom("designer");
  const [status, fel] = await ladda(900, 1200);
  assert.equal(status, 400);
  assert.match(fel, /för litet för en närbild: 900 × 1200/);
  assert.equal((await ladda(1000, 1200))[0], 200);
});

test("verktygets förhandsbild av en del av fotot är samma bild som den färdiga, fast nära", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const m = await mall({ w: 1500, h: 2000, ytor: [yta({ delar: [text({ farg: "vit", text: "HH" })] })] });
  const f = (await mallFoto(m.id, "craft"))!.data;
  const del = { x: 0.3, y: 0.25, w: 0.4, h: 0.3 };
  const [hel, nara] = [await renderaForKlubb(m, f, KLUBB, {}), await forhandsbild(m, f, KLUBB, {}, { liten: 900, del })];
  const { width: W, height: H } = await sharp(hel.png!).metadata();
  const ur = await sharp(hel.png!).extract({ left: Math.round(del.x * W!), top: Math.round(del.y * H!), width: Math.round(del.w * W!), height: Math.round(del.h * H!) }).resize(60, 60, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const litet = await sharp(nara.png!).resize(60, 60, { fit: "fill" }).removeAlpha().raw().toBuffer();
  let skillnad = 0;
  for (let i = 0; i < ur.length; i++) skillnad += Math.abs(ur[i] - litet[i]);
  assert.ok(skillnad / ur.length < 9, `medelskillnad ${skillnad / ur.length}`);
});

// ── Rätten, körningen och exporten ──────────────────────────────────────────

test("en utgången rätt stoppar nya bilder, körningen, exporten och portalen, och en ändrad rätt gör inte mallen till ett utkast", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const m = await mall({ till: imorgon });
  await sparaMall(m.id, "craft", { status: "godkand" });
  const id = await skapaKorning("craft", m.id, {}, [KLUBB], "test");
  await korOmgang(id, "craft");
  assert.equal(await godkann(id, "craft", "test", { clubIds: [KLUBB] }), 1);
  assert.equal((await godkandaBilder("craft", [KLUBB])).length, 1);
  assert.deepEqual(await godkandaBilder(MM, [KLUBB]), []);
  const designer = await inloggadSom("designer");
  const prov = () => provRoute(anrop(designer, { ytor: m.ytor, clubId: KLUBB }), med({ id: m.id }));
  assert.equal((await prov()).status, 200);
  assert.equal((await zipRoute(anrop(designer, undefined, "http://localhost/?format=kvadrat"), med({ id }))).status, 200);

  const efter = (await sparaRatt(m.id, "craft", { fotograf: "Prov Fotograf", kalla: "Egen", till: igar }))!;
  assert.deepEqual([efter.status, efter.ratt], ["godkand", { fotograf: "Prov Fotograf", kalla: "Egen", till: igar }]);
  assert.equal(await sparaRatt(m.id, MM, {}), null);
  assert.equal((await prov()).status, 410);
  assert.equal((await zipRoute(anrop(designer, undefined, "http://localhost/?format=kvadrat"), med({ id }))).status, 410);
  assert.deepEqual(await godkandaBilder("craft", [KLUBB]), []);
  await assert.rejects(skapaKorning("craft", m.id, {}, [KLUBB], "test"), /rätten/i);
  assert.ok((await sparaRatt(m.id, "craft", { till: idag() }))!.ratt, "sista dagen räknas med");
  assert.equal((await prov()).status, 200);
});

test("filerna säger att de är till för visning: i namnet, i metadata, och med tryckets upplösning bara på affischen", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  assert.match(filnamn("Åby IF", "Hoodie · Marin", "webbshop"), /^aby-if-hoodie-marin-webbshop-\d+x\d+-visning\.jpg$/);
  assert.match(filnamn("Åby IF", undefined), /-visning\.png$/);
  const m = await mall();
  const id = await skapaKorning("craft", m.id, {}, [KLUBB], "test");
  await korOmgang(id, "craft");
  await godkann(id, "craft", "test", { clubIds: [KLUBB] });
  const z = await JSZip.loadAsync((await zip(id, "craft", [...FORMATEN]))!);
  const namn = Object.values(z.files).filter((f) => !f.dir).map((f) => f.name);
  assert.equal(namn.length, FORMATEN.length);
  for (const n of namn) assert.match(n, /^aik-friidrott\/hoodie-fram-[a-z]+-\d+x\d+-visning\.jpg$/);
  for (const n of namn) {
    const data = await z.file(n)!.async("nodebuffer");
    const md = await sharp(data).metadata();
    assert.equal(`${md.width}x${md.height}`, n.match(/(\d+x\d+)-visning/)![1], n);
    assert.ok(md.exif?.includes("ej tryckunderlag") && md.xmp?.toString("utf8").includes("inte underlag för tryck"), n);
    assert.equal(md.density === 300, n.includes("affisch"), `${n}: ${md.density}`);
  }
  assert.ok((await sharp((await bild(id, "craft", KLUBB))!).metadata()).exif?.includes("ej tryckunderlag"));
});

test("tryckfilen byggs aldrig ur en bildmall: koden som bygger produktionsfiler läser varken mallarna eller bilderna", async () => {
  // Mallbilderna av de egna produkterna och databasens tabeller är undantagen: de bygger ingen fil.
  const byggare = /^lib\/(poc|egna|nwg|delar|newwave|scarf[^/]*|zakeke|merch[^/]*)(\/|\.ts)|^app\/api\/v1\/(scarf|nwg)\//;
  const undantag = ["lib/egna/bildmallar.ts", "lib/poc/db.ts"];
  const filer = async (dir: string): Promise<string[]> => (await Promise.all((await readdir(dir, { withFileTypes: true })).map((d) => (d.isDirectory() ? filer(path.join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [path.join(dir, d.name)] : [])))).flat();
  const deras = (await Promise.all(["app", "lib"].map(filer))).flat().filter((f) => byggare.test(f) && !undantag.includes(f));
  for (const f of ["lib/nwg/filer.ts", "lib/egna/filer.ts", "lib/poc/build.ts"]) assert.ok(deras.includes(f), `${f} har bytt namn: rätta mönstret`);
  for (const f of deras) assert.doesNotMatch(await readFile(f, "utf8"), /(from|import\()\s*["'][^"']*bildmallar/, f);
});

// ── Vem som når vad ─────────────────────────────────────────────────────────

test("verktygets API:er: fel roll och utloggad nekas, och ett annat bolags mall finns inte", async () => {
  const m = await mall({ w: 1500, h: 2000 });
  const [lasare, saljare, deras, designer] = [await inloggadSom("lasare"), await inloggadSom("saljare", "craft", [KLUBB]), await inloggadSom("admin", MM), await inloggadSom("designer")];
  const upp = { format: "liggande", bakgrund: "#EFEFEC", skugga: "golv", breddCm: 120, delar: [{ mall: m.id, x: 0.5, y: 0.9, cm: 80 }] };
  const alla: [string, (c: string) => Promise<Response>, number, number][] = [
    ["frilagd", (c) => frilagdRoute(anrop(c), med({ id: m.id })), 404, 200],
    ["ytor", (c) => ytorRoute(anrop(c), med({ id: m.id })), 404, 200],
    ["prov", (c) => provRoute(anrop(c, { ytor: m.ytor, clubId: KLUBB }), med({ id: m.id })), 404, 200],
    ["detalj", (c) => detaljRoute(anrop(c, { ruta: { x: 0, y: 0, w: 1, h: 0.7 } }), med({ id: m.id })), 422, 200],
    ["grupp", (c) => gruppRoute(anrop(c, { upp, prov: true })), 422, 200],
    ["grafiklistan", (c) => grafiklistan(anrop(c)), 200, 200],
    ["wordmark", (c) => wordmarkRoute(anrop(c, { mall: "kapsel", klubb: "Ogiltig!", plagg: "#111111" })), 400, 400],
  ];
  const finns = await klubbenFinns();
  for (const [namn, kor, hosDem, hosOss] of alla) {
    for (const c of ["", lasare, saljare]) assert.equal((await kor(c)).status, 401, namn);
    if (!finns && namn === "prov") continue;
    const s = (await kor(deras)).status;
    assert.ok(s === hosDem || (namn === "prov" && s === 403), `${namn} hos ett annat bolag: ${s}`);
    assert.equal((await kor(designer)).status, hosOss, namn);
  }
});

test("grafiken laddas upp med bekräftad rätt, som PNG eller SVG utan skript, och bara det egna bolaget når den", async () => {
  const [designer, deras] = [await inloggadSom("designer"), await inloggadSom("admin", MM)];
  const skicka = (fil: Blob, namn: string, ratt?: string, cookie = designer) => {
    const form = new FormData();
    form.set("file", fil, namn);
    if (ratt) form.set("ratt", ratt);
    return grafikRoute(new Request("http://localhost/", { method: "POST", headers: { cookie }, body: form }));
  };
  const rent = new Blob([new Uint8Array(svg(`<rect width="80" height="80" fill="#C00"/>`, 100, 100))], { type: "image/svg+xml" });
  assert.equal((await skicka(rent, "ruta.svg")).status, 400, "utan bekräftelse");
  const r = await skicka(rent, "ruta.svg", new Date().toISOString());
  assert.equal(r.status, 200);
  const { grafik } = (await r.json()) as { grafik: { id: string; namn: string } };
  assert.equal(grafik.namn, "ruta");
  assert.ok((await query<{ ratt: string }>("SELECT ratt FROM image_graphics WHERE id = $1", [grafik.id]))[0].ratt);
  assert.equal((await grafikfilRoute(anrop(designer), med({ grafik: grafik.id }))).status, 200);
  assert.equal((await grafikfilRoute(anrop(deras), med({ grafik: grafik.id }))).status, 404);
  assert.equal((await skicka(new Blob(["inte en bild"], { type: "image/png" }), "x.png", new Date().toISOString())).status >= 400, true);
});

test("portalen: säljare och partner når de godkända bilderna för sina klubbar, och inget annat", async (t) => {
  if (!(await klubbenFinns()) || !(await pocClub(ANNAN))) return t.skip("klubbarna finns inte här");
  const m = await mall();
  const id = await skapaKorning("craft", m.id, {}, [KLUBB, ANNAN], "test");
  await korOmgang(id, "craft");
  const [saljare, partner, tom, deras] = [await inloggadSom("saljare", "craft", [KLUBB]), await inloggadSom("partner", "craft", [KLUBB]), await inloggadSom("klubb", "craft", [ANNAN]), await inloggadSom("admin", MM)];
  const zipen = (c: string, klubb = KLUBB) => portalensZip(anrop(c, undefined, "http://localhost/?format=kvadrat"), med({ klubb }));
  const bilden = (c: string, klubb = KLUBB, q = "?format=kvadrat&ladda") => portalensBild(anrop(c, undefined, `http://localhost/${q}`), med({ klubb, run: id }));
  for (const c of [saljare, partner]) assert.deepEqual([(await zipen(c)).status, (await bilden(c)).status], [404, 404], "inget är godkänt än");
  await godkann(id, "craft", "test", { clubIds: [KLUBB] });
  for (const c of [saljare, partner]) {
    const r = await zipen(c);
    assert.equal(r.status, 200);
    const z = await JSZip.loadAsync(await r.arrayBuffer());
    assert.deepEqual(Object.keys(z.files).map((n) => n.replace(/\d+x\d+/, "")), ["hoodie-fram-kvadrat--visning.jpg"]);
    const b = await bilden(c);
    assert.deepEqual([b.status, b.headers.get("content-type")], [200, "image/jpeg"]);
    assert.match(b.headers.get("content-disposition") ?? "", /aik-friidrott-hoodie-fram-kvadrat-.*visning\.jpg/);
    assert.deepEqual([(await zipen(c, ANNAN)).status, (await bilden(c, ANNAN)).status], [404, 404], "en klubb som inte är deras");
  }
  assert.deepEqual([(await zipen("")).status, (await bilden("")).status], [401, 401]);
  assert.deepEqual([(await zipen(tom)).status, (await zipen(deras)).status, (await bilden(deras)).status], [404, 404, 404]);
});

// ── Det gamla ───────────────────────────────────────────────────────────────

test("en mall utan de nya fälten får inga nya fält, och ritas av motorn direkt ur märket utan mellansteg", async (t) => {
  if (!(await klubbenFinns())) return t.skip("klubben finns inte här");
  const f = await foto("#EDEAE6");
  const gammal: Yta = { id: "brost", etikett: "Bröstet", yta: { quad: [[0.4, 0.3], [0.6, 0.3], [0.6, 0.45], [0.4, 0.45]] }, metod: "tryck", mork: false, mjuk: true, motiv: "marke" };
  const m = await nyMall({ companyId: "craft", namn: "Gammal", typ: "studio", foto: f, ytor: [gammal] }, "test");
  assert.deepEqual((await hamtaMall(m.id, "craft"))!.ytor, [gammal], "inget nytt fält läggs till");
  const { marke } = await import("@/lib/bildmallar/motiv");
  const u = (await pocClub(KLUBB))!;
  const sparat = (await mallFoto(m.id, "craft"))!.data;
  const [ny, rak] = [await renderaForKlubb(m, sparat, KLUBB, {}), await rendera(sparat, [gammal], { brost: await marke(KLUBB, u.logo) })];
  assert.deepEqual(await sharp(ny.png!).raw().toBuffer(), await sharp(rak.png).raw().toBuffer());
  assert.equal(rak.bredd, 900, "fotot förstoras inte");
});
