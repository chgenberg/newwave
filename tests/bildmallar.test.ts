import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { FORMAT, FORMATEN, iFormat, rendera, type Yta } from "@/lib/bildmallar/motor";

/** Bildmallarnas motor (krav 16): fotot i sitt format, ytor, mask, klippyta, brodyr och formaten. */

const foto = () => sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 236, g: 234, b: 230 } } }).png().toBuffer();
const rod = () => sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 200, g: 20, b: 30, alpha: 1 } } }).png().toBuffer();

async function pixel(png: Buffer, x: number, y: number) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.round(y) * info.width + Math.round(x)) * 3;
  return [data[i], data[i + 1], data[i + 2]];
}

const plant = (o: Partial<Yta> = {}): Yta => ({ id: "a", etikett: "Bröstet", yta: { quad: [[0.4, 0.3], [0.6, 0.3], [0.6, 0.6], [0.4, 0.6]] }, metod: "tryck", mork: false, mjuk: false, motiv: "marke", ...o });

test("motivet hamnar på ytan, fotot behåller sitt format och resten är orört", async () => {
  const r = await rendera(await foto(), [plant()], { a: await rod() });
  assert.deepEqual([r.bredd, r.hojd], [1200, 800]);
  const mitt = await pixel(r.png, 600, 360);
  assert.ok(mitt[0] > 150 && mitt[1] < 90, `mitten är röd: ${mitt}`);
  assert.deepEqual(await pixel(r.png, 100, 100), [236, 234, 230]);
});

test("masken och klippytan: motivet syns inte där något ligger ovanpå, och bara innanför klippytan", async () => {
  const mask = await rendera(await foto(), [plant({ mask: [[[0.45, 0.4], [0.55, 0.4], [0.55, 0.5], [0.45, 0.5]]] })], { a: await rod() });
  assert.deepEqual(await pixel(mask.png, 600, 360), [236, 234, 230]);
  assert.ok((await pixel(mask.png, 500, 300))[1] < 90, "utanför masken syns motivet");
  const klipp = await rendera(await foto(), [plant({ klipp: [[0.4, 0.3], [0.5, 0.3], [0.5, 0.6], [0.4, 0.6]] })], { a: await rod() });
  assert.ok((await pixel(klipp.png, 520, 360))[1] < 90, "innanför klippytan");
  assert.deepEqual(await pixel(klipp.png, 680, 360), [236, 234, 230]);
});

test("brodyren: relief och en skugga mot tyget utanför motivet", async () => {
  const tryck = await rendera(await foto(), [plant()], { a: await rod() });
  const brodyr = await rendera(await foto(), [plant({ metod: "brodyr" })], { a: await rod() });
  // Bandet precis under motivet: skuggan gör tyget mörkare än i trycket.
  const band = async (png: Buffer) => {
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let s = 0;
    let n = 0;
    for (let y = 481; y <= 486; y++)
      for (let x = 500; x <= 700; x++) {
        s += data[(y * info.width + x) * 3];
        n++;
      }
    return s / n;
  };
  const [t, b] = [await band(tryck.png), await band(brodyr.png)];
  assert.ok(b < t - 3, `skuggan: ${b.toFixed(1)} mot ${t.toFixed(1)}`);
  assert.notDeepEqual(await pixel(brodyr.png, 600, 360), await pixel(tryck.png, 600, 360));
});

test("flera ytor i samma bild, och en yta utan motiv lämnas orörd", async () => {
  const andra: Yta = { ...plant(), id: "b", yta: { quad: [[0.05, 0.1], [0.2, 0.1], [0.2, 0.3], [0.05, 0.3]] } };
  const r = await rendera(await foto(), [plant(), andra], { a: await rod(), b: null });
  assert.ok((await pixel(r.png, 600, 360))[1] < 90);
  assert.deepEqual(await pixel(r.png, 150, 160), [236, 234, 230]);
});

test("formaten: rätt mått, och en hel produkt beskärs aldrig", async () => {
  const r = await rendera(await foto(), [plant()], { a: await rod() });
  for (const f of FORMATEN) {
    const ut = await iFormat(r.png, f, { hel: true });
    const m = await sharp(ut).metadata();
    assert.deepEqual([m.width, m.height], [FORMAT[f].bredd, FORMAT[f].hojd], f);
  }
  // Hela fotot ryms: hörnen i ett högt format är fotots bakgrund.
  const story = await iFormat(r.png, "story", { hel: true, png: true });
  const hornet = await pixel(story, 5, 5);
  assert.ok(Math.abs(hornet[0] - 236) < 4, `bakgrunden: ${hornet}`);
});

test("verktygets ytor: plan, böjd (vriden) och rund blir motorns ytor och tillbaka", async () => {
  const { franMotor, nyYta, tillMotor } = await import("@/lib/bildmallar/redigera");
  const [W, H] = [1200, 1500];
  const plan = { ...nyYta([]), fill: 0.8 };
  const p = tillMotor(plan, W, H);
  assert.ok("quad" in p.yta && p.yta.fill === 0.8);
  assert.deepEqual(franMotor(p, W, H).horn, plan.horn);
  // En böjd yta vriden 10 grader: mitten, storleken och vridningen överlever vägen fram och tillbaka.
  const a = (10 * Math.PI) / 180;
  const hornet = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => {
    const [dx, dy] = [sx * 150, sy * 90];
    return [(600 + dx * Math.cos(a) - dy * Math.sin(a)) / W, (500 + dx * Math.sin(a) + dy * Math.cos(a)) / H] as [number, number];
  }) as [[number, number], [number, number], [number, number], [number, number]];
  const b = tillMotor({ ...nyYta([]), form: "bojd", horn: hornet, bend: 80 }, W, H);
  assert.ok(!("quad" in b.yta));
  if (!("quad" in b.yta)) {
    assert.ok(Math.abs(b.yta.cx - 0.5) < 1e-3 && Math.abs(b.yta.w - 300 / W) < 1e-3 && Math.abs(b.yta.h - 180 / H) < 1e-3);
    assert.equal(b.yta.rz, 10);
    assert.equal(b.yta.bend, 80);
  }
  const tillbaka = franMotor(b, W, H);
  assert.equal(tillbaka.form, "bojd");
  tillbaka.horn.forEach((h, i) => assert.ok(Math.abs(h[0] - hornet[i][0]) < 1e-3 && Math.abs(h[1] - hornet[i][1]) < 1e-3));
  const r = tillMotor({ ...nyYta([]), form: "rund", radie: 1.5, vinkel: 12 }, W, H);
  assert.ok(!("quad" in r.yta) && r.yta.round && Math.abs(r.yta.round.r - (1.5 * r.yta.w) / 2) < 1e-3 && r.yta.round.e === 12);
  assert.equal(franMotor(r, W, H).radie, 1.5);
  // Ytan ritas med motorn utan fel i alla tre former.
  for (const y of [p, b, r]) {
    const ut = await rendera(await foto(), [{ ...y, motiv: "marke" }], { [y.id]: await rod() });
    assert.equal(ut.bredd, 1200);
  }
});
