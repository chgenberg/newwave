import { mapp } from "./egendata";
import "./hjalp";
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { mallFoto, nyMall, renderaForKlubb, sparaMall, ytaMitt } from "@/lib/bildmallar/mallar";
import { frittMarke, marke } from "@/lib/bildmallar/motiv";
import type { Yta } from "@/lib/bildmallar/motor";
import { franMotor, nyYta, tillMotor } from "@/lib/bildmallar/redigera";
import { CLUBS_DIR } from "@/lib/newwave/clubRegistry";
import { pocClub } from "@/lib/poc/build";
import { query } from "@/lib/poc/db";
import { godkannKlubb, laggTillKlubb, synkaRegister } from "@/lib/register/klubbar";
import { glomProfiler } from "@/lib/register/profil";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Klubbens märke i bildmallarna: utan sin botten på nya mallar, och som förut på gamla. */

const [MARIN, ROSA] = ["#1C2A4A", "#E0218A"];

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE image_templates, image_runs, image_results, club_registry, club_registry_log, register_meta, club_marks CASCADE");
  glomProfiler();
  await tomKonton();
});
after(async () => {
  await query("TRUNCATE club_registry, club_registry_log, register_meta, club_marks CASCADE");
  await stang();
});

/** Ett märke på en vit ruta, som det ofta ser ut på en hemsida. */
const PA_VITT = sharp({ create: { width: 600, height: 600, channels: 3, background: "#FFFFFF" } })
  .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><circle cx="300" cy="300" r="250" fill="${ROSA}"/><circle cx="300" cy="300" r="90" fill="#FFFFFF"/></svg>`) }])
  .png()
  .toBuffer();
const plagg = (hex: string) => sharp({ create: { width: 1000, height: 1000, channels: 3, background: hex } }).jpeg({ quality: 97 }).toBuffer();
async function punkt(png: Buffer, x: number, y: number) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 4;
  return [...data.subarray(i, i + 4)];
}
const nara = (p: number[], hex: string, t = 40) => [1, 3, 5].every((i, c) => Math.abs(p[c] - parseInt(hex.slice(i, i + 2), 16)) < t);
async function klubben() {
  const k = await laggTillKlubb({ namn: "Provklubben", ort: "Provorten", farger: [ROSA, "#111111"] }, "johan");
  // Registrets bild av märket ligger som en fil, precis som den hämtades från hemsidan.
  await mkdir(path.join(CLUBS_DIR, "logos"), { recursive: true });
  assert.ok(realpathSync(CLUBS_DIR).startsWith(mapp), "skrivs bara i provets egen mapp");
  await writeFile(path.join(CLUBS_DIR, "logos", `${k.id}.png`), await PA_VITT);
  await godkannKlubb(k.id, "sara");
  await synkaRegister({ tvinga: true });
  return (await pocClub(k.id))!;
}

test("märket läggs utan sin vita ruta, och det vita inne i märket är kvar", async () => {
  const k = await klubben();
  const fritt = (await frittMarke(k.id, { logo: k.logo }))!;
  assert.equal((await punkt(fritt, 0.01, 0.01))[3], 0, "hörnet är genomskinligt");
  assert.ok(nara(await punkt(fritt, 0.15, 0.5), ROSA));
  const mitt = await punkt(fritt, 0.5, 0.5);
  assert.ok(mitt[3] > 250 && nara(mitt, "#FFFFFF"), "det vita i mitten täcker");
  const somForut = (await marke(k.id, k.logo))!;
  const orort = await punkt(somForut, 0.01, 0.01);
  assert.ok(orort[3] > 250 && nara(orort, "#FFFFFF"), "originalet är orört");
});

test("en gammal mall lägger bilden av märket som förut, en ny lägger det fritt, och valet följer med genom verktyget", async () => {
  const k = await klubben();
  const quad: Yta["yta"] = { quad: [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]] };
  const gammal: Yta = { id: "brost", etikett: "Bröstet", yta: quad, metod: "tryck", mork: true, mjuk: false, motiv: "marke" };
  const m = await nyMall({ companyId: "craft", namn: "Gammal", typ: "studio", foto: await plagg(MARIN), ytor: [gammal] }, "test");
  const rita = async (ytor: Yta[], hex = MARIN) => {
    const r = await renderaForKlubb({ ...m, ytor }, hex === MARIN ? (await mallFoto(m.id, "craft"))!.data : await plagg(hex), k.id, {});
    return { undantag: r.undantag, horn: await punkt(r.png!, 0.315, 0.315), mitt: await punkt(r.png!, 0.5, 0.5) };
  };
  assert.ok(nara((await rita([gammal])).horn, "#FFFFFF", 60), "den vita rutan syns, som den alltid har gjort");
  const ny = await rita([{ ...gammal, fritt: true }]);
  assert.ok(nara(ny.horn, MARIN), `plagget syns i hörnet: ${ny.horn}`);
  // Vitt trycks täckande på allt utom vita plagg, också när ytan inte är märkt som mörk.
  assert.ok(nara((await rita([{ ...gammal, mork: false, fritt: true }], "#9AA0A6")).mitt, "#FFFFFF", 30));
  const svagt = "Märket syns dåligt mot plagget.";
  assert.ok(!ny.undantag.includes(svagt));

  assert.equal(ytaMitt().fritt, true, "en ny mall");
  const redigerad = franMotor({ ...gammal, fritt: true }, 1000, 1000);
  assert.equal(tillMotor(redigerad, 1000, 1000).fritt, true);
  assert.equal("fritt" in tillMotor(franMotor(gammal, 1000, 1000), 1000, 1000), false, "en gammal yta ändras inte av att sparas");
  assert.equal(nyYta([redigerad], redigerad).fritt, true);
  assert.deepEqual((await sparaMall(m.id, "craft", { ytor: [{ ...gammal, fritt: true }] }))!.ytor, [{ ...gammal, fritt: true }]);
});
