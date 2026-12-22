import "./egendata";
import "./hjalp";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { GET as zipRoute } from "@/app/api/v1/bildmallar/korning/[id]/zip/route";
import { nyDetalj } from "@/lib/bildmallar/detalj";
import { frilagg, MAX_FRILAGD } from "@/lib/bildmallar/frilagg";
import { byggGrupp } from "@/lib/bildmallar/grupp";
import { bild, bildensNamn, filnamn, KLUBBAR_PER_ZIP, korningensMapp, skapaKorning, taBortKorning, taBortMallen, zip, zipnamn } from "@/lib/bildmallar/korning";
import { gemensamRatt, hamtaMall, mallFoto, nyMall, sparaMall, sparaRatt } from "@/lib/bildmallar/mallar";
import { UPPSTALLNINGAR, faltI, type MotivDel } from "@/lib/bildmallar/motivdel";
import type { Yta } from "@/lib/bildmallar/motor";
import { query } from "@/lib/poc/db";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Bildmallarna i stor skala och över tid: hundratals klubbar i en zip, rätten som följer med bilderna, och grupper som byggs om. */

const MM = "merch-mechanics";
before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE image_templates, image_runs, image_results, image_template_layers CASCADE");
  await tomKonton();
});
after(stang);

const foto = (hex = "#1C2A4A", w = 900, h = 1200) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#FFFFFF" } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${w * 0.2}" y="${h * 0.15}" width="${w * 0.6}" height="${h * 0.7}" rx="${w / 30}" fill="${hex}"/></svg>`) }])
    .jpeg({ quality: 96 })
    .toBuffer();
const yta = (o: Partial<Yta> = {}): Yta => ({ id: "brost", etikett: "Bröstet", yta: { quad: [[0.35, 0.3], [0.65, 0.3], [0.65, 0.5], [0.35, 0.5]] }, metod: "tryck", mork: true, mjuk: false, motiv: "wordmark", ...o });
const text = (t: string): MotivDel => ({ id: "del-1", slag: "text", x: 0, y: 0, w: 1, h: 1, text: t, typsnitt: "anton" });
const mall = async (o: { namn?: string; hex?: string; w?: number; h?: number; till?: string; bolag?: string } = {}) =>
  nyMall({ companyId: o.bolag ?? "craft", namn: o.namn ?? "Hoodie", typ: "studio", foto: await foto(o.hex, o.w, o.h), ytor: [yta()], ...(o.till ? { ratt: { till: o.till, fotograf: "Prov Fotograf" } } : {}) }, "test");
/** En körning där bilderna redan är ritade och godkända: raderna i databasen och filerna på disk. */
async function klar(mallId: string, klubbar: [string, string][], status = "godkand", bolag = "craft") {
  const id = await skapaKorning(bolag, mallId, {}, klubbar.map((k) => k[0]), "test");
  await mkdir(korningensMapp(id), { recursive: true });
  const png = await sharp({ create: { width: 90, height: 120, channels: 3, background: "#1C2A4A" } }).png().toBuffer();
  for (const [klubb, namn] of klubbar) {
    await writeFile(path.join(korningensMapp(id), `${klubb}.png`), png);
    await query("INSERT INTO image_results (run_id, club_id, club_name, status, fil) VALUES ($1, $2, $3, $4, $5)", [id, klubb, namn, status, `${klubb}.png`]);
  }
  return id;
}
const filerna = async (b: Buffer) => Object.values((await JSZip.loadAsync(b)).files).filter((f) => !f.dir).map((f) => f.name);

test("ett stort foto friläggs i mindre storlek, med produkten på samma plats, och gruppens ytor hamnar rätt", async () => {
  const [liten, stor] = [await frilagg(await foto("#B3202C", 1500, 2000)), await frilagg(await foto("#B3202C", 4500, 6000))];
  assert.ok(stor.hojd <= MAX_FRILAGD && stor.hojd > liten.hojd, `${stor.bredd} × ${stor.hojd}`);
  for (const k of ["x", "y", "w", "h"] as const) assert.ok(Math.abs(stor.ruta[k] - liten.ruta[k]) < 0.004, `${k}: ${stor.ruta[k]} mot ${liten.ruta[k]}`);
  const upp = { format: "kvadrat" as const, bakgrund: "#FFFFFF", skugga: "vagg" as const, breddCm: 100 };
  const ytorna = [];
  for (const [w, h] of [[1500, 2000], [4500, 6000]]) {
    const m = await mall({ w, h });
    ytorna.push((await byggGrupp({ companyId: "craft", namn: "En", upp: { ...upp, delar: [{ mall: m.id, x: 0.5, y: 0.9, cm: 70 }] } }, "test")).ytor[0].yta as { quad: [number, number][] });
  }
  for (const [i, p] of ytorna[0].quad.entries()) assert.ok(Math.hypot(p[0] - ytorna[1].quad[i][0], p[1] - ytorna[1].quad[i][1]) < 0.004, `hörn ${i}`);
});

test("rätten följer med till närbilden och gruppen: går fotots rätt ut gäller det dem också, och kommer den tillbaka likaså", async () => {
  assert.deepEqual(gemensamRatt([{ till: "2030-05-01", kalla: "A" }, undefined, { till: "2029-01-01", kalla: "A, B" }]), { fotograf: undefined, kalla: "A, B", till: "2029-01-01" });
  assert.equal(gemensamRatt([undefined]), undefined);
  const [a, b] = [await mall({ w: 2000, h: 2600, till: "2099-12-31" }), await mall({ hex: "#B3202C", till: "2098-06-30" })];
  const narbild = await nyDetalj({ companyId: "craft", mall: a.id, namn: "", ruta: { x: 0.2, y: 0.2, w: 0.6, h: 0.5 } }, "test");
  const upp = { format: "liggande" as const, bakgrund: "#FFFFFF", skugga: "vagg" as const, breddCm: 160, delar: [{ mall: a.id, x: 0.3, y: 0.9, cm: 70 }, { mall: b.id, x: 0.7, y: 0.9, cm: 70 }] };
  const grupp = await byggGrupp({ companyId: "craft", namn: "Två", upp }, "test");
  await sparaMall(grupp.id, "craft", { status: "godkand" });
  assert.deepEqual([narbild.ratt?.till, grupp.ratt?.till], ["2099-12-31", "2098-06-30"]);
  const till = async (id: string) => (await hamtaMall(id, "craft"))!.ratt?.till;
  const korning = await klar(grupp.id, [["klubb-a", "Klubb A"]]);
  assert.ok(await bild(korning, "craft", "klubb-a", "nyhetsbrev"));

  await sparaRatt(a.id, "craft", { till: "2020-01-01" });
  assert.deepEqual([await till(narbild.id), await till(grupp.id), await till(b.id)], ["2020-01-01", "2020-01-01", "2098-06-30"]);
  assert.equal(await bild(korning, "craft", "klubb-a", "nyhetsbrev"), null, "bilden går inte att ta ut");
  assert.ok(await bild(korning, "craft", "klubb-a"), "men att se");
  assert.equal((await hamtaMall(grupp.id, "craft"))!.status, "godkand", "mallens läge är kvar");
  await sparaRatt(a.id, "craft", {});
  assert.deepEqual([await till(narbild.id), await till(grupp.id)], [undefined, "2098-06-30"]);
  // En borttagen mall tar inte med sig sin rätt ur gruppen.
  await sparaRatt(b.id, "craft", { till: "2030-01-01" });
  await taBortMallen(b.id, "craft");
  await sparaRatt(a.id, "craft", { till: "2050-01-01" });
  assert.equal(await till(grupp.id), "2030-01-01");
});

test("gruppen byggs om: det som ändrats på ytorna följer med produkten, också när samma plagg står två gånger", async () => {
  const [a, b] = [await mall({ namn: "Hoodie · Marin" }), await mall({ namn: "Hoodie · Röd", hex: "#B3202C" })];
  const upp = { format: "liggande" as const, bakgrund: "#FFFFFF", skugga: "vagg" as const, breddCm: 200, delar: [{ mall: a.id, x: 0.25, y: 0.9, cm: 70 }, { mall: a.id, x: 0.75, y: 0.9, cm: 70 }] };
  const g = await byggGrupp({ companyId: "craft", namn: "Två", upp }, "test");
  assert.deepEqual(g.ytor.map((y) => y.id), ["p1-brost", "p2-brost"]);
  // Vänster får eget motiv och en flyttad yta, höger ett annat motiv och en yta till.
  const flyttad = (y: Yta, dx: number): Yta["yta"] => ({ quad: (y.yta as { quad: [number, number][] }).quad.map(([x, v]) => [x + dx, v]) as never });
  await sparaMall(g.id, "craft", { ytor: [{ ...g.ytor[0], yta: flyttad(g.ytor[0], 0.02), delar: [text("Vänster")] }, { ...g.ytor[1], delar: [text("Höger")] }, { ...g.ytor[1], id: "yta-3", etikett: "Ärmen", yta: { cx: 0.8, cy: 0.5, w: 0.05, h: 0.05, bend: 40 }, motiv: "marke", delar: undefined }] });
  // Den högra ställs bakom och blir mindre, och en ny produkt kommer till: ordningen och platserna ändras.
  const ny = { ...upp, format: "kvadrat" as const, delar: [{ mall: a.id, x: 0.7, y: 0.8, cm: 35 }, { mall: b.id, x: 0.5, y: 0.9, cm: 70 }, { mall: a.id, x: 0.25, y: 0.9, cm: 70 }] };
  const om = await byggGrupp({ companyId: "craft", id: g.id, namn: "Tre", upp: ny }, "test");
  assert.deepEqual(om.ytor.map((y) => [y.id, y.lager!.nr, y.delar?.[0].text ?? y.motiv]), [["p1-brost", 0, "Höger"], ["yta-3", 0, "marke"], ["p2-brost", 1, "wordmark"], ["p3-brost", 2, "Vänster"]]);
  /** Ytans plats på sin produkt, i andelar av produktens eget foto. */
  const paProdukten = (y: Yta, W: number, H: number) => {
    const p = "quad" in y.yta ? y.yta.quad[0] : ([y.yta.cx, y.yta.cy] as const);
    return [(p[0] - y.lager!.x) / y.lager!.s, ((p[1] - y.lager!.y) * H) / (y.lager!.s * W)];
  };
  const fore = (await query<{ ytor: Yta[] }>("SELECT ytor FROM image_templates WHERE id = $1", [g.id]))[0].ytor;
  assert.equal(fore.length, 4);
  const [vFore, vEfter] = [paProdukten({ ...g.ytor[0], yta: flyttad(g.ytor[0], 0.02) }, g.bredd, g.hojd), paProdukten(om.ytor[3], om.bredd, om.hojd)];
  assert.ok(Math.hypot(vFore[0] - vEfter[0], vFore[1] - vEfter[1]) < 0.002, `${vFore} mot ${vEfter}`);
  const [aFore, aEfter] = [paProdukten({ ...g.ytor[1], yta: { cx: 0.8, cy: 0.5, w: 0.05, h: 0.05 } }, g.bredd, g.hojd), paProdukten(om.ytor[1], om.bredd, om.hojd)];
  assert.ok(Math.hypot(aFore[0] - aEfter[0], aFore[1] - aEfter[1]) < 0.002, `${aFore} mot ${aEfter}`);
  // Den tillagda ytan krymper med produkten: hälften så hög produkt, hälften så stor yta i bildpunkter.
  const w = (om.ytor[1].yta as { w: number }).w * om.bredd;
  assert.ok(Math.abs(w / (0.05 * g.bredd) - (35 / 70) * (om.bredd / g.bredd)) < 0.03, `${w}`);
  assert.equal(Number((await query("SELECT count(*) AS n FROM image_template_layers WHERE template_id = $1", [g.id]))[0].n), 3);
  await assert.rejects(byggGrupp({ companyId: MM, id: g.id, namn: "Deras", upp: ny }, "test"), "ett annat bolag bygger inte om den");
  assert.ok((await mallFoto(g.id, "craft"))!.data.length > 0);
});

test("zipen för många klubbar: hundra i varje, ingen saknas, och två klubbar med samma namn får var sin mapp", async () => {
  const m = await mall({ namn: "Hoodie fram" });
  const klubbar: [string, string][] = Array.from({ length: KLUBBAR_PER_ZIP + 3 }, (_, i) => [`klubb-${i + 1}`, i < 2 ? "Åby IF" : `Klubb ${i + 1}`]);
  const id = await klar(m.id, klubbar);
  const designer = await inloggadSom("designer");
  const hamta = async (q: string) => {
    const r = await zipRoute(new Request(`http://localhost/?format=nyhetsbrev${q}`, { headers: { cookie: designer } }), { params: Promise.resolve({ id }) });
    return { r, namn: await filerna(Buffer.from(await r.arrayBuffer())) };
  };
  const [en, tva] = [await hamta("&del=1"), await hamta("&del=2")];
  assert.match(en.r.headers.get("content-disposition") ?? "", /hoodie-fram-visning-del-1-\d{4}-\d\d-\d\d\.zip/);
  assert.deepEqual([en.namn.length, tva.namn.length], [KLUBBAR_PER_ZIP, 3]);
  assert.equal(new Set([...en.namn, ...tva.namn]).size, klubbar.length);
  assert.deepEqual(en.namn.slice(0, 3).map((n) => n.split("/")[0]), ["klubb-1", "klubb-2", "klubb-3"], "samma namn: mappen heter som klubbens id");
  assert.deepEqual([...(await filerna((await zip(id, "craft", ["nyhetsbrev"]))!))].sort(), [...en.namn, ...tva.namn].sort(), "utan del kommer alla");
  // Filen är hel: bilden går att läsa ur zipen.
  const z = await JSZip.loadAsync((await zip(id, "craft", ["nyhetsbrev", "kvadrat"]))!);
  assert.equal((await sharp(await z.file(Object.keys(z.files).find((n) => n.startsWith("klubb-103/") && n.includes("kvadrat"))!)!.async("nodebuffer")).metadata()).width, 2160);
  assert.match(await zipnamn(id, "craft"), /^hoodie-fram-visning-\d{4}/);
});

test("en bild som inte är godkänd säger det i filnamnet", async () => {
  assert.match(filnamn("Åby IF", "Hoodie", "story", false), /^aby-if-hoodie-story-\d+x\d+-visning-ej-godkand\.jpg$/);
  assert.match(filnamn("Åby IF", "Hoodie", undefined, false), /-visning-ej-godkand\.png$/);
  const m = await mall();
  const [klara, godkanda] = [await klar(m.id, [["klubb-a", "Klubb A"]], "klar"), await klar(m.id, [["klubb-a", "Klubb A"]])];
  assert.match(await bildensNamn(klara, "craft", "klubb-a", "story"), /ej-godkand/);
  assert.doesNotMatch(await bildensNamn(godkanda, "craft", "klubb-a", "story"), /ej-godkand/);
});

test("en borttagen körning och en borttagen mall tar med sig bilderna på disken, men bara det egna bolagets", async () => {
  const m = await mall();
  const [en, tva] = [await klar(m.id, [["klubb-a", "Klubb A"]]), await klar(m.id, [["klubb-b", "Klubb B"]])];
  assert.equal(await taBortKorning(en, MM), false);
  assert.ok(existsSync(korningensMapp(en)));
  assert.equal(await taBortKorning(en, "craft"), true);
  assert.deepEqual([existsSync(korningensMapp(en)), existsSync(korningensMapp(tva))], [false, true]);
  assert.equal(await taBortMallen(m.id, MM), false);
  assert.ok(existsSync(korningensMapp(tva)));
  assert.equal(await taBortMallen(m.id, "craft"), true);
  assert.equal(existsSync(korningensMapp(tva)), false);
  assert.equal((await query("SELECT 1 FROM image_results")).length, 0);
});

test("de färdiga uppställningarna använder bara uppgifter som nästan alla klubbar har", () => {
  for (const [namn, u] of Object.entries(UPPSTALLNINGAR)) for (const d of u.delar as readonly MotivDel[]) for (const f of faltI(d.text ?? "")) assert.ok(["klubb", "ort", "sport"].includes(f), `${namn}: ${f}`);
});
