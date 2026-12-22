import "./hjalp";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { kontoNyckel, KAKA } from "@/lib/konto/kaka";
import { sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { nwgBaser, nwgFarg, nwgNr, nwgZon } from "@/lib/nwg/bas";
import { granskaZon, granskningsnyckel } from "@/lib/nwg/granska";
import { forberedPublicerade, forberedStil, stil, stilLage } from "@/lib/nwg/stil";
import { clubProductDrafts, type GarmentSpec, godkandaUtkast, pocClub, readSpec } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { havStopp } from "@/lib/poc/havStopp";
import { medSparadeJusteringar, sparaJustering } from "@/lib/poc/justering";
import { type ClubProductDraft, insertDesign, listClubProducts, setClubProducts, upsertClubProducts } from "@/lib/poc/store";
import type { Design } from "@/lib/poc/types";
import { ersattIShopparna, nyVersion } from "@/lib/poc/versioner";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Klubbflödet från publiceringen till New Waves underlag: justeringen, hävda stopp, versionerna och behörigheten. */

// Inga modellanrop: ytorna gäller efter måtten och grundfotot, och de sparade beskeden som testerna lägger in.
process.env.NWG_GRANSKA = "0";
// PDF:erna ritas av playwright-core. Den laddas med Nodes egen require här: genom jiti går dess inre moduler inte att länka.
createRequire(import.meta.url)("playwright-core");
const KLUBB = "aik-friidrott";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  // Tabellerna för stilarna och granskningen skapas av sina moduler första gången de används.
  await stilLage(null);
  await query("TRUNCATE designs, club_products, nwg_styles, design_events CASCADE");
  await query("DELETE FROM nwg_granskningar").catch(() => null);
});
after(stang);

const design = () => insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });

/** Ett utkast på ett av New Waves plagg, eller null när sortimentet eller klubben inte finns på datorn. */
async function utkast(d: Design, zon?: "mitt" | "vanster" | "rygg"): Promise<ClubProductDraft | null> {
  if (!nwgBaser().length || !(await pocClub(KLUBB))) return null;
  for (const p of pocCatalog().filter((x) => x.kind === "plagg")) {
    const [u] = godkandaUtkast(await clubProductDrafts(d, [KLUBB], [p.sku], zon ? { zones: { [p.sku]: zon } } : {})).ok;
    const s = u && readSpec(u.spec);
    if (s?.kind === "plagg" && s.product.baseId.startsWith("nwg-")) return u;
  }
  return null;
}
const publicera = async (u: ClubProductDraft) => (await upsertClubProducts([{ ...u, status: "publicerad" }]))[0];
const spec = (p: { spec: Record<string, unknown> }) => readSpec(p.spec) as GarmentSpec;

test("en sparad justering når underlaget: stilen byggs om, och bara när produkten är ändrad", async (t) => {
  const u = await utkast(await design());
  if (!u) return t.skip("New Waves sortiment eller klubben finns inte här");
  const p = await publicera(u);
  await forberedPublicerade({ bolag: "craft" });
  const forut = (await stil(p.id))!;
  assert.equal((await stilLage("craft")).vantar, 0);
  assert.equal((await forberedPublicerade({ bolag: "craft" })).gjorda, 0, "oförändrat byggs inte om");
  // Som uppladdad till New Wave med det innehåll den har nu.
  await query("UPDATE nwg_styles SET sent_at = now(), sent_finger = fingeravtryck, aktiv = true");
  assert.equal((await stil(p.id))!.lage, "uppladdad");
  // Priset och läget hör inte till underlaget.
  await setClubProducts({ ids: [p.id], bolag: "craft" }, { priceSek: 499, customPrice: true });
  assert.equal((await stilLage("craft")).vantar, 0);

  const r = await sparaJustering(p.id, "craft", { skala: 0.5 });
  assert.ok("product" in r, JSON.stringify(r));
  assert.equal((await stilLage("craft")).vantar, 1);
  assert.equal((await forberedPublicerade({ bolag: "craft" })).gjorda, 1);
  const nu = (await stil(p.id))!;
  assert.ok(Math.abs(nu.matt!.breddCm - forut.matt!.breddCm / 2) < 0.1, `${nu.matt!.breddCm} mot ${forut.matt!.breddCm}`);
  assert.equal(nu.lage, "ändrad", "en uppladdad produkt visas som ändrad och kan laddas upp igen");
  assert.equal((await stilLage("craft")).vantar, 0);
});

test("stilar från före avtrycket byggs om bara när produkten har ändrats senare", async (t) => {
  const u = await utkast(await design());
  if (!u) return t.skip("New Waves sortiment eller klubben finns inte här");
  const p = await publicera(u);
  await forberedPublicerade({ bolag: "craft" });
  await query("UPDATE nwg_styles SET spec_finger = NULL");
  assert.equal((await stilLage("craft")).vantar, 0);
  await query("UPDATE club_products SET updated_at = now() + interval '1 second' WHERE id = $1", [p.id]);
  assert.equal((await stilLage("craft")).vantar, 1);
});

test("justeringen följer med när designen publiceras om i samma yta, men inte till en annan yta", async (t) => {
  const d = await design();
  const u = await utkast(d);
  if (!u) return t.skip("New Waves sortiment eller klubben finns inte här");
  const p = await publicera(u);
  await sparaJustering(p.id, "craft", { skala: 0.6, x: 0.2 });
  const { utkast: igen, tappade } = await medSparadeJusteringar([u]);
  assert.equal(tappade, 0);
  const om = await publicera(igen[0]);
  assert.equal(om.id, p.id);
  assert.deepEqual(spec(om).print.justering, { skala: 0.6, x: 0.2 });
  assert.match(om.mockupUrl, /[?&]j=0\.6/);

  const [rygg] = godkandaUtkast(await clubProductDrafts(d, [KLUBB], [u.sku], { zones: { [u.sku]: "rygg" } })).ok;
  if (!rygg) return;
  const annan = await medSparadeJusteringar([rygg]);
  assert.equal(annan.tappade, 1);
  assert.equal(spec(annan.utkast[0]).print.justering, undefined);
});

test("en ny version behåller justeringen, Crafts pris och klubbens alla texter", async (t) => {
  const v1 = await design();
  const u = await utkast(v1);
  if (!u) return t.skip("New Waves sortiment eller klubben finns inte här");
  const bada = await clubProductDrafts(v1, [KLUBB], [u.sku], { variants: { [KLUBB]: [{ main: { from: "mall" }, sub: { from: "mall" } }, { main: { from: "egen", text: "Gnaget" }, sub: { from: "mall" } }] } });
  assert.equal(bada.length, 2);
  const rader = await upsertClubProducts(bada.map((x) => ({ ...x, status: "publicerad" as const })));
  const std = rader.find((r) => !r.variant)!;
  await sparaJustering(std.id, "craft", { skala: 0.5 });
  await setClubProducts({ ids: [std.id], bolag: "craft" }, { priceSek: 349, customPrice: true });

  const v2 = await nyVersion(v1.id, "craft", {});
  const r = (await ersattIShopparna(v1.id, v2!.id, "craft"))!;
  assert.deepEqual([r.publicerade, r.borttagna, r.omjusteras], [2, 2, undefined]);
  const nya = await listClubProducts({ bolag: "craft", designId: v2!.id, status: "publicerad" });
  assert.deepEqual(nya.map((n) => n.variant ?? "").sort(), rader.map((n) => n.variant ?? "").sort());
  const ny = nya.find((n) => !n.variant)!;
  assert.deepEqual(spec(ny).print.justering, { skala: 0.5 });
  assert.match(ny.mockupUrl, /[?&]j=0\.5/);
  assert.deepEqual([ny.priceSek, ny.customPrice], [349, true]);
  assert.equal(spec(nya.find((n) => n.variant)!).print.justering, undefined);
});

test("ett hävt stopp stoppar inte underlaget; utan hävning gör det det", async (t) => {
  const u = await utkast(await design());
  if (!u) return t.skip("New Waves sortiment eller klubben finns inte här");
  const p = await publicera(u);
  const s = spec(p);
  const nr = s.product.baseId.replace(/^nwg-/, "");
  assert.ok(nwgBaser().some(({ bas }) => nwgNr(bas.id) === nr));
  const zon = nwgZon(nr, s.print.zone)!;
  const farg = nwgFarg(nr, s.product.garment)!;
  await granskaZon(nr, farg.kod, zon);
  await query("INSERT INTO nwg_granskningar (nyckel, nr, fargkod, zon, godkand, hinder, utanfor, motivering, modell) VALUES ($1, $2, $3, $4, false, '[]', false, 'Provstopp', 'prov')", [granskningsnyckel(nr, farg.kod, zon), nr, farg.kod, zon.id]);
  const stoppad = (await forberedStil(p))!;
  assert.equal(stoppad.status, "anmärkning");
  assert.match(stoppad.problem.join(" "), /Provstopp/);
  const havd = { ...s, review: { besked: "stoppad" as const, yta: zon.yta, havd: { av: "Sara", at: new Date().toISOString(), motivering: "Ser bra ut" } } };
  const efter = (await forberedStil((await upsertClubProducts([{ ...u, spec: havd, status: "publicerad" }]))[0]))!;
  assert.deepEqual([efter.status, efter.problem], ["förberedd", []]);
  assert.equal(efter.matt!.granskad, "stoppet hävt av Sara");
});

test("hävningen gäller bara stoppen som visades, och aldrig New Waves egna regler", () => {
  const u = (clubId: string, farg: string, review: Record<string, unknown>) =>
    ({ designId: "d", clubId, sku: "A", kind: "plagg", title: clubId, priceSek: 0, mockupUrl: "", spec: { v: 1, kind: "plagg", club: { id: clubId }, product: { sku: "A", garment: farg }, print: {}, review: { yta: "Mitt på bröstet", ...review } } }) as unknown as ClubProductDraft;
  const alla = [
    u("visad", "#111111", { besked: "stoppad" }),
    u("utanfor-samma-farg", "#111111", { besked: "stoppad" }),
    u("utanfor-annan-farg", "#FFFFFF", { besked: "stoppad" }),
    u("annan-yta", "#111111", { besked: "stoppad", yta: "Rygg" }),
    u("regel", "#111111", { besked: "stoppad", regel: true }),
    u("ogranskad", "#111111", { besked: "ogranskad" }),
    u("godkand", "#FFFFFF", { besked: "godkänd" }),
  ];
  const { utkast: ut, havda } = havStopp(alla, { motivering: "Sett och godkänt", stopp: [{ sku: "A", farg: "#111111", yta: "Mitt på bröstet" }] }, "Sara");
  assert.equal(havda, 2);
  assert.deepEqual(godkandaUtkast(ut).ok.map((x) => x.clubId), ["visad", "utanfor-samma-farg", "godkand"]);
  // En egen produkt stoppas för klubbens motiv: hävningen gäller bara klubben som personen såg.
  const egna = [u("sedd", "#111111", { besked: "stoppad", egen: { teknik: "Broderi", matt: "55 × 55 mm" } }), u("inte-sedd", "#111111", { besked: "stoppad", egen: { teknik: "Broderi", matt: "55 × 55 mm" } })];
  const yta = { sku: "A", farg: "#111111", yta: "Mitt på bröstet" };
  assert.deepEqual(godkandaUtkast(havStopp(egna, { motivering: "Sett och godkänt", stopp: [{ ...yta, klubb: "sedd" }] }, "Sara").utkast).ok.map((x) => x.clubId), ["sedd"]);
  assert.equal(havStopp(egna, { motivering: "Sett och godkänt", stopp: [yta] }, "Sara").havda, 0, "utan klubb hävs inget");
});

const ROUTES: [string, string][] = [
  ["designs/[id]/publish", "POST"],
  ["designs/[id]/remove", "POST"],
  ["products", "POST"],
  ["products/[id]", "PATCH"],
  ["products/[id]/tryck", "PUT"],
  ["nwg/newwave", "POST"],
  ["sasong", "POST"],
  ["sasong/[id]/publicera", "POST"],
  ["sasong/kor", "POST"],
  ["innehall/skicka", "POST"],
  ["innehall/[id]/mejl", "POST"],
];

test("bara den som får publicera når shopparna, New Wave och klubbarnas mejl", async () => {
  const anropa = async (roll: Roll | null, [vag, metod]: [string, string]) => {
    let kaka = "";
    if (roll) {
      const a = await skapaAnvandare({ email: `${roll}@exempel.se`, name: roll });
      await sattRoll(a.id, "craft", roll);
      const s = await skapaSession(a.id, "test", "craft");
      kaka = `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
    }
    const modul = (await import(`@/app/api/v1/craft/${vag}/route.ts`)) as Record<string, (r: Request, c: unknown) => Promise<Response>>;
    // En tom kropp stoppas efter behörigheten, innan något ändras. NextRequest behövs inte: kakan läses ur huvudet.
    return (await modul[metod](new Request("http://localhost/x", { method: metod, headers: { cookie: kaka, "Content-Type": "application/json" }, body: "[]" }), { params: Promise.resolve({ id: "finns-inte" }) })).status;
  };
  for (const r of ROUTES) {
    assert.equal(await anropa(null, r), 401, `${r[0]} utan inloggning`);
    assert.ok([401, 403].includes(await anropa("designer", r)), `${r[0]} som designer`);
    assert.ok(![401, 403].includes(await anropa("granskare", r)), `${r[0]} som granskare`);
  }
});

test("serverns timer kör B2B-ordrarnas flöde", () => {
  assert.match(readFileSync("instrumentation.ts", "utf8"), /korFlodet\(\)/);
});
