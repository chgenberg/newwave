import "./hjalp";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { POST as nyMallAdress } from "@/app/api/v1/bildmallar/route";
import { POST as omgang } from "@/app/api/v1/bildmallar/korning/[id]/omgang/route";
import { POST as raderaAdress } from "@/app/api/v1/craft/radera/route";
import { POST as publiceraPlan } from "@/app/api/v1/craft/sasong/[id]/publicera/route";
import { skapaKorning } from "@/lib/bildmallar/korning";
import { nyMall, ytaMitt } from "@/lib/bildmallar/mallar";
import { registryClubs } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { createPlan, listPlans } from "@/lib/poc/seasons";
import { insertDesign } from "@/lib/poc/store";
import { raderingsplan } from "@/lib/radering";
import { stadaBilder } from "./bildmapp";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { inloggadSom } from "./konton";

/** Felen som visas: våra egna svenska texter når användaren, databasens och bibliotekens loggas och byts mot en fast text. */

const ROT = path.resolve(import.meta.dirname, "..");
const stada = async () => {
  await stadaBilder();
  await query("TRUNCATE image_templates, image_runs, image_results, designs, club_products CASCADE");
};
const loggat: string[] = [];
const vanlig = console.error;

before(async () => {
  await testdatabas();
  // Utkastens och New Waves tabeller skapas av sina egna moduler vid första frågan.
  await (await import("@/lib/poc/content")).modelCosts();
  await (await import("@/lib/nwg/stil")).stil("finns-inte");
  await listPlans(null);
  await stada();
  await tomKonton();
  console.error = (...a: unknown[]) => void loggat.push(a.join(" "));
});
after(async () => {
  console.error = vanlig;
  await stada();
  await stang();
});

const foto = () => sharp({ create: { width: 900, height: 1200, channels: 3, background: "#ECEAE6" } }).jpeg().toBuffer();
/** Kör `gor` medan tabellen heter något annat, så att databasen svarar med ett fel. */
async function utanTabell<T>(tabell: string, gor: () => Promise<T>): Promise<T> {
  await query(`ALTER TABLE ${tabell} RENAME TO ${tabell}_undan`);
  try {
    return await gor();
  } finally {
    await query(`ALTER TABLE ${tabell}_undan RENAME TO ${tabell}`);
  }
}

test("en ny bildmall: databasens fel visas inte, våra egna gör det", async () => {
  const cookie = await inloggadSom("admin");
  const skicka = async (falt: Record<string, string>, fil: Buffer) => {
    const form = new FormData();
    form.set("foto", new File([new Uint8Array(fil)], "foto.jpg", { type: "image/jpeg" }));
    for (const [k, v] of Object.entries({ namn: "Hoodie", ratt: "1", ...falt })) form.set(k, v);
    const r = await nyMallAdress(new Request("http://localhost/api/v1/bildmallar", { method: "POST", headers: { cookie }, body: form }));
    return [r.status, ((await r.json()) as { fel?: string }).fel];
  };
  // Databasen tar inte emot nolltecknet: "invalid byte sequence for encoding".
  assert.deepEqual(await skicka({ namn: "Hood\u0000ie" }, await foto()), [400, "Mallen gick inte att spara. Försök igen."]);
  assert.match(loggat.at(-1) ?? "", /bildmallar.*invalid byte sequence/, "felet står i loggen");
  assert.deepEqual(await skicka({ till: "2026-13-40" }, await foto()), [400, "Datumet är fel."]);
  assert.deepEqual(await skicka({}, Buffer.from("inte ett foto")), [400, "Fotot ska vara JPEG, PNG eller WEBP."]);
});

test("en körning och en radering: databasens fel visas inte, våra egna gör det", async () => {
  const cookie = await inloggadSom("admin");
  const mall = await nyMall({ companyId: "craft", namn: "Hoodie", typ: "studio", foto: await foto(), ytor: [ytaMitt()] }, "prov");
  const id = await skapaKorning("craft", mall.id, {}, ["aik-friidrott"], "prov");
  const kor = async (korning: string) => {
    const r = await omgang(new Request("http://localhost/x", { method: "POST", headers: { cookie } }), { params: Promise.resolve({ id: korning }) });
    return ((await r.json()) as { fel?: string }).fel;
  };
  assert.equal(await utanTabell("image_results", () => kor(id)), "Körningen stannade.");
  assert.equal(await kor("finns-inte"), "Körningen finns inte.");

  const design = (await insertDesign({ name: "Prov", source: { type: "fil", artUrl: "data:image/png;base64,AAAA" }, companyId: "craft" })).id;
  const radera = async (designId: string) => {
    const r = await raderaAdress(new Request("http://localhost/x", { method: "POST", headers: { cookie }, body: JSON.stringify({ omfang: { typ: "design", designId }, torr: true }) }));
    return ((await r.json()) as { error?: string }).error;
  };
  await raderingsplan("craft", { typ: "design", designId: design });
  assert.equal(await utanTabell("designs", () => radera(design)), "Det gick inte att radera.");
  assert.equal(await radera("finns-inte"), "Designen finns inte.");
});

test("en plan som inte går att publicera: databasens fel sparas inte på planen, våra egna gör det", async (t) => {
  const plagg = pocCatalog().find((p) => p.kind === "plagg");
  if (!plagg) return t.skip("New Waves sortiment är inte hämtat här");
  const cookie = await inloggadSom("admin");
  const design = (await insertDesign({ name: "Prov", source: { type: "fil", artUrl: "data:image/png;base64,AAAA" }, companyId: "craft" })).id;
  const plan = await createPlan({ designId: design, clubIds: [(await registryClubs())[0][0]], skus: [plagg.sku], runAt: "2027-03-01T08:00:00Z", content: false }, "craft");
  const publicera = async () => ((await (await publiceraPlan(new Request("http://localhost/x", { method: "POST", headers: { cookie } }), { params: Promise.resolve({ id: plan.id }) })).json()) as { plan?: { error?: string } }).plan?.error;
  assert.equal(await utanTabell("bolag_produkter", publicera), "Planen gick inte att publicera. Försök igen.");
  assert.match(loggat.at(-1) ?? "", /plan.*relation "bolag_produkter" does not exist/, "felet står i loggen");
  await query("UPDATE poc_season_plans SET skus = $2 WHERE id = $1", [plan.id, ["FINNS-INTE"]]);
  assert.equal(await publicera(), "Okända artikelnummer, eller produkter som inte säljs längre: FINNS-INTE.");
  await query("DELETE FROM poc_season_plans WHERE id = $1", [plan.id]);
});

/** Visar felets text på annat sätt. Klubbagentens flöde ändras inte; säljmaterialets egna fel kastas som vanliga fel. */
const UNDANTAG = ["app/api/v1/newwave/klubbagent/route.ts", "components/salj/actions.ts"];

test("ingen adress eller serveråtgärd visar ett fels text utan att veta att den är vår", () => {
  const under = (dir: string): string[] => readdirSync(path.join(ROT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? under(`${dir}/${d.name}`) : /^(?:route|actions)\.ts$/.test(d.name) ? [`${dir}/${d.name}`] : []));
  const bryter = [...under("app"), ...under("components")].filter((f) => {
    const kod = readFileSync(path.join(ROT, f), "utf8").replace(/console\.\w+\(.*$/gm, "");
    return [...kod.matchAll(/\berrorMessage\(|\b(?:e|err|error)\.message\b(?! ===|\.startsWith|\.length|\)\s*\?)/g)].some((m) => {
      if (m[0] === "errorMessage(") return true;
      // Det närmaste villkoret före texten avgör: en egen felklass eller en egen text, inte bara `Error`.
      const villkor = kod.slice(Math.max(0, m.index - 250), m.index).match(/instanceof [\w.]+|\.message ===|\.message\.startsWith|\.test\(\w+\.message/g);
      return !villkor || villkor.at(-1) === "instanceof Error";
    });
  });
  assert.deepEqual(bryter.filter((f) => !UNDANTAG.includes(f)), []);
});
