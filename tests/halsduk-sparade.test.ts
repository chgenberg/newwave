import "./egendata";
import "./klubbdata";
import "./hjalp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { PATCH as andra, DELETE as taBort, GET as oppna } from "@/app/api/v1/craft/halsdukar/[id]/route";
import { GET as bild } from "@/app/api/v1/craft/halsdukar/[id]/bild/[sida]/route";
import { POST as koppla } from "@/app/api/v1/craft/halsdukar/[id]/koppla/route";
import { GET as stickfiler } from "@/app/api/v1/craft/halsdukar/[id]/stickfiler/route";
import { POST as laddaUpp } from "@/app/api/v1/craft/halsdukar/filer/route";
import { GET as lista, POST as spara } from "@/app/api/v1/craft/halsdukar/route";
import { POST as publicera } from "@/app/api/v1/craft/designs/[id]/publish/route";
import { POST as nyVersion } from "@/app/api/v1/craft/designs/[id]/version/route";
import { POST as laggTill } from "@/app/api/v1/craft/products/route";
import { POST as forhandsvisa } from "@/app/api/v1/craft/preview/route";
import { POST as agentensPaket } from "@/app/api/v1/scarf/agent/package/route";
import { POST as generatornsPaket } from "@/app/api/v1/scarf/export/route";
import { sattHalsduken } from "@/lib/halsduk/lage";
import type { SparadRad } from "@/lib/halsduk/lager";
import { sparaOrd } from "@/lib/halsduk/ord";
import { rensaPaket, sattVal, sparaPaket } from "@/lib/halsduk/paket";
import { packa } from "@/lib/halsduk/sparad";
import { pocClub, type ProductSpec, produktionsfiler, readSpec } from "@/lib/poc/build";
import { SCARF_SKU } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { exportDel, exporten, startaExport, taBortExport, vantaExporter } from "@/lib/koppling/export";
import { radera, raderingsplan } from "@/lib/radering";
import { CELLS, SCARF } from "@/lib/scarf";
import { deleteFile, loadFile, saveFile } from "@/lib/store";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Halsdukarna ur halsduksagenten och generatorn, sparade på servern under bolaget (krav U1 2.4, U2 12): öppna, ändra,
 * döpa om, kopiera och ta bort, och hela vägen till klubbens shop med samma stickfil som agentens och generatorns egna.
 */

createRequire(import.meta.url)("playwright-core");
const KLUBB = "aik-friidrott";

const IDE = {
  id: "ide-1",
  title: "Läktaren",
  why: "Klubbens namn på ena sidan och Solna på den andra.",
  signal: "",
  recipe: "klassisk",
  front: { main: "AIK FRIIDROTT", sub: "" },
  back: { main: "SOLNA", sub: "SEDAN 1891" },
  font: "block",
  colors: { ground: "#0A0A0A", ink: "#FFFFFF", accent: "#F5C400" },
  icon: null,
  art: null,
  number: "",
  roster: [],
};
const agent = (idea: Record<string, unknown> = {}, mer: Record<string, unknown> = {}) => ({ sort: "agent", klubb: `reg:${KLUBB}`, idea: { ...IDE, ...idea }, ...mer });

/** Generatorns maskor: ränder tvärs och ett fält, med lugna ändar som maskinen vill ha. */
const PALETT = ["#0A0A0A", "#FFFFFF", "#F5C400"];
const maskor = (bred = 40) => {
  const m = new Uint8Array(CELLS);
  for (let rad = 0; rad < SCARF.rows; rad++) for (let n = 0; n < SCARF.needles; n++) m[rad * SCARF.needles + n] = rad < 60 || rad >= SCARF.rows - 60 ? 0 : Math.floor(rad / bred) % 3;
  return Buffer.from(m).toString("base64");
};
const SIDA = { template: "klassisk", bg: 0, ink: 1, accent: 2, line1: "AIK FRIIDROTT", line2: "SEDAN 1891", number: "", roster: "", strokes: [], crest: true };
const studio = (rutor = maskor()) => ({ sort: "studio", klubb: `reg:${KLUBB}`, palette: PALETT, rutor, framsida: "AIK FRIIDROTT / SEDAN 1891", baksida: "AIK / SOLNA", utkast: { v: 1, font: "block", front: SIDA, back: SIDA, portraitColor: false, portraitUrl: "/demo/portrait.jpg" } });

/** En maska breda rutor: fler lösa trådar och ensamma maskor än stickeriet godkänner. */
const prickig = () => {
  const m = Buffer.from(maskor(), "base64");
  for (let i = 0; i < m.length; i++) if (Math.floor(i / SCARF.needles) > 100 && Math.floor(i / SCARF.needles) < 1000) m[i] = ((i % SCARF.needles) + Math.floor(i / SCARF.needles)) % 3;
  return m.toString("base64");
};

let admin = "";
before(async () => {
  await testdatabas();
  await pocClub(KLUBB);
});
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, halsduk_val, halsdukar, garnpaket, sparrade_ord, bolag_produkter, bolag_publicering CASCADE");
  admin = await inloggadSom("admin");
  await sattHalsduken("craft", true, "u1");
});
after(stang);

const req = (cookie: string, method: string, body?: unknown) => new Request("http://localhost/api", { method, headers: { "Content-Type": "application/json", cookie }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const med = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const bmp = async (zip: Response) => {
  assert.equal(zip.status, 200);
  const z = await JSZip.loadAsync(await zip.arrayBuffer());
  const fil = Object.keys(z.files).find((n) => n.endsWith("-240x1210.bmp"));
  assert.ok(fil, "stickfilen finns i paketet");
  return sha(await z.files[fil].async("uint8array"));
};
const nyHalsduk = async (halsduk: unknown, namn = "Läktaren", cookie = admin) => {
  const r = await spara(req(cookie, "POST", { namn, halsduk }));
  const j = (await r.json()) as { halsduk: SparadRad; error?: string };
  assert.equal(r.status, 201, j.error);
  return j.halsduk;
};
const produkten = async () => (await query<{ id: string; design_id: string; title: string; status: string; spec: Record<string, unknown> }>("SELECT id, design_id, title, status, spec FROM club_products WHERE status = 'publicerad' ORDER BY created_at DESC"))[0];
const produktensBmp = async () => sha((await produktionsfiler(readSpec((await produkten()).spec) as ProductSpec, "2026-12-22")).find((f) => f.name.endsWith(".bmp"))!.data);
const publiceraDesign = async (designId: string) => {
  const r = await publicera(req(admin, "POST", { clubIds: [KLUBB], skus: [SCARF_SKU] }), med({ id: designId }));
  assert.equal(r.status, 200, await r.clone().text());
};
const finns = async () => Boolean(await pocClub(KLUBB));

test("agentens halsduk: sparad, kopplad till klubben och publicerad ger samma BMP som agentens eget paket", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const h = await nyHalsduk({ ...agent(), kalla: "korning-1" });
  assert.equal(h.rapport?.ok, true, h.rapport?.skal);
  assert.equal(h.kalla, "korning-1");
  // Agentens regler gäller: fler än fyra garner på ett varv går att sticka, i maskinens långsammare läge.
  assert.equal(h.rapport?.garnerPerVarv, 6);
  const facit = await bmp(await agentensPaket(new Request("http://localhost/api", { method: "POST", body: JSON.stringify({ clubId: `reg:${KLUBB}`, idea: IDE }) })));
  assert.equal(await bmp(await stickfiler(req(admin, "GET"), med({ id: h.id }))), facit, "den sparade halsdukens stickfiler");

  const { designId } = (await (await koppla(req(admin, "POST", {}), med({ id: h.id }))).json()) as { designId: string };
  const { items } = (await (await forhandsvisa(req(admin, "POST", { designId, clubIds: [KLUBB], skus: [SCARF_SKU] }))).json()) as { items: { kind: string; review: { besked: string; stickat?: boolean }; gjordFor?: string }[] };
  assert.deepEqual(items.map((i) => [i.kind, i.review.besked, i.review.stickat, i.gjordFor]), [["halsduk", "godkänd", true, undefined]]);
  await publiceraDesign(designId);
  assert.equal((await produkten()).title, "AIK Friidrott Halsduk – Läktaren");
  assert.equal(await produktensBmp(), facit, "klubbens produkt i shoppen");
  assert.ok(!JSON.stringify((await produkten()).spec).includes("korning-1"), "webbläsarens nyckel följer inte med till produkten");

  // En andra koppling utan ändring ger samma design.
  assert.equal(((await (await koppla(req(admin, "POST", {}), med({ id: h.id }))).json()) as { designId: string }).designId, designId);
});

test("generatorns halsduk: samma BMP som generatorns egen fil, och utkastet går att öppna igen", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const h = await nyHalsduk(studio(), "Ränderna");
  assert.equal(h.rapport?.ok, true, h.rapport?.skal);
  const facit = await bmp(await generatornsPaket(new Request("http://localhost/api", { method: "POST", body: JSON.stringify({ club: "AIK Friidrott", palette: PALETT, cells: maskor() }) })));
  assert.equal(await bmp(await stickfiler(req(admin, "GET"), med({ id: h.id }))), facit);
  const { halsduk } = (await (await oppna(req(admin, "GET"), med({ id: h.id }))).json()) as { halsduk: { data: { utkast: unknown; rutor: string } } };
  assert.deepEqual(halsduk.data.utkast, studio().utkast);
  const { designId } = (await (await koppla(req(admin, "POST", {}), med({ id: h.id }))).json()) as { designId: string };
  await publiceraDesign(designId);
  assert.equal(await produktensBmp(), facit);
  // Utkastet (som kan ha ett foto) följer inte med i designen eller produkten.
  const [d] = await query<{ source: unknown }>("SELECT source FROM designs");
  assert.ok(!JSON.stringify(d.source).includes("portraitUrl") && !JSON.stringify((await produkten()).spec).includes("portraitUrl"));
});

test("döpa om, kopiera, ändra och ta bort, och en ändring på en gammal version nekas", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const h = await nyHalsduk(agent());
  const p = med({ id: h.id });
  assert.equal(((await (await andra(req(admin, "PATCH", { namn: "  Solna   city " }), p)).json()) as { halsduk: SparadRad }).halsduk.namn, "Solna city");
  const kopia = ((await (await spara(req(admin, "POST", { kopiera: h.id }))).json()) as { halsduk: SparadRad }).halsduk;
  assert.equal(kopia.namn, "Solna city (kopia)");
  const r = await andra(req(admin, "PATCH", { version: 1, halsduk: agent({ back: { main: "RÅSUNDA", sub: "" } }) }), p);
  const ny = ((await r.json()) as { halsduk: SparadRad }).halsduk;
  assert.deepEqual([r.status, ny.version, ny.namn], [200, 2, "Solna city"]);
  assert.equal((await andra(req(admin, "PATCH", { version: 1, halsduk: agent() }), p)).status, 409, "någon annan hann före");
  assert.notEqual(await bmp(await stickfiler(req(admin, "GET"), p)), await bmp(await stickfiler(req(admin, "GET"), med({ id: kopia.id }))), "kopian är orörd");
  assert.equal((await andra(req(admin, "PATCH", { halsduk: studio() }), p)).status, 400, "en agentens halsduk byts inte mot en generatorns");
  assert.equal((await bild(req(admin, "GET"), med({ id: h.id, sida: "bak" }))).headers.get("content-type"), "image/png");
  assert.equal((await taBort(req(admin, "DELETE"), p)).status, 200);
  const kvar = ((await (await lista(req(admin, "GET"))).json()) as { halsdukar: SparadRad[] }).halsdukar;
  assert.deepEqual(kvar.map((x) => x.id), [kopia.id]);
  assert.equal((await oppna(req(admin, "GET"), p)).status, 404);
});

test("en ändrad halsduk ligger kvar i shopparna tills den byts, och bytet ger den nya stickfilen", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const h = await nyHalsduk(agent());
  const p = med({ id: h.id });
  const { designId } = (await (await koppla(req(admin, "POST", {}), p)).json()) as { designId: string };
  await publiceraDesign(designId);
  const fore = await produktensBmp();
  await andra(req(admin, "PATCH", { halsduk: agent({ back: { main: "RÅSUNDA", sub: "" } }) }), p);
  assert.equal(await produktensBmp(), fore, "det publicerade är orört");
  const [rad] = ((await (await lista(req(admin, "GET"))).json()) as { halsdukar: SparadRad[] }).halsdukar;
  assert.deepEqual([rad.koppling?.aktuell, rad.koppling?.klubbar, rad.koppling?.gamla], [false, 1, 1]);

  // Den som designar får inte ändra shopparna.
  assert.equal((await koppla(req(await inloggadSom("designer"), "POST", { ersatt: true }), p)).status, 403);
  const r = (await (await koppla(req(admin, "POST", { ersatt: true }), p)).json()) as { designId: string; klubbar: number };
  assert.equal(r.klubbar, 1);
  assert.notEqual(r.designId, designId);
  const nya = await query<{ status: string; design_id: string }>("SELECT status, design_id FROM club_products ORDER BY created_at");
  assert.deepEqual(nya.map((x) => [x.design_id === r.designId, x.status]), [[false, "borttagen"], [true, "publicerad"]]);
  assert.equal(await produktensBmp(), await bmp(await stickfiler(req(admin, "GET"), p)));
  assert.notEqual(await produktensBmp(), fore);
  const [efter] = ((await (await lista(req(admin, "GET"))).json()) as { halsdukar: SparadRad[] }).halsdukar;
  assert.deepEqual([efter.koppling?.aktuell, efter.koppling?.klubbar, efter.koppling?.gamla], [true, 1, 0]);

  // Designen är halsduken: en fil eller ett wordmark kan inte ta dess plats.
  assert.equal((await nyVersion(req(admin, "POST", { template: "kapsel" }), med({ id: r.designId }))).status, 400);
  // Tas halsduken bort ur listan ligger produkten kvar.
  await taBort(req(admin, "DELETE"), p);
  assert.equal((await produkten()).status, "publicerad");
});

test("en annan klubb än halsdukens syns i förhandsvisningen, och en halsduk trycks aldrig på ett plagg", async (t) => {
  const annan = "storvreta-ibk";
  if (!(await finns()) || !(await pocClub(annan))) return t.skip("klubbarna finns inte här");
  const h = await nyHalsduk(agent());
  const { designId } = (await (await koppla(req(admin, "POST", {}), med({ id: h.id }))).json()) as { designId: string };
  const { items } = (await (await forhandsvisa(req(admin, "POST", { designId, clubIds: [annan], skus: [SCARF_SKU, "nwg-1905393"] }))).json()) as { items: { kind: string; gjordFor?: string }[] };
  assert.deepEqual(items.map((i) => [i.kind, i.gjordFor]), [["halsduk", "AIK Friidrott"]]);
});

test("en halsduk som inte går att sticka sparas med skälet och går inte att lägga i flödet", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const h = await nyHalsduk(studio(prickig()), "Prickig");
  assert.equal(h.rapport?.ok, false);
  assert.ok(h.rapport?.skal);
  const r = await koppla(req(admin, "POST", {}), med({ id: h.id }));
  assert.equal(r.status, 409);
  assert.match(((await r.json()) as { error: string }).error, /går inte att sticka/);
  assert.equal((await query("SELECT 1 FROM designs")).length, 0);
  // Generatorn mäter sina texter: för små bokstäver stoppas av stickeriets kontroll, som i agenten.
  const liten = await nyHalsduk({ ...studio(), minTextMm: 9 }, "Små bokstäver");
  assert.equal(liten.rapport?.ok, false);
  assert.match(liten.rapport?.skal ?? "", /15 mm/);
});

test("en halsduk som inte går att sticka stoppas i förhandsvisningen, vid publiceringen och i shoppen, och går inte att häva", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  // En design som gjordes innan stickeriets regler skärptes: den går förbi `koppla`, men aldrig förbi kontrollen i flödet.
  const halsduken = { sort: "studio" as const, klubb: `reg:${KLUBB}`, palette: PALETT, framsida: "PRICKAR", baksida: "PRICKAR" };
  const design = await insertDesign({ name: "Prickig", source: { type: "fil", artUrl: "data:image/png;base64,iVBORw0KGgo=", halsduk: { ...halsduken, rutor: packa(Buffer.from(prickig(), "base64")) } }, companyId: "craft" });
  const { items } = (await (await forhandsvisa(req(admin, "POST", { designId: design.id, clubIds: [KLUBB], skus: [SCARF_SKU] }))).json()) as { items: { review: { besked: string; skal?: string; regel?: boolean } }[] };
  assert.deepEqual([items[0].review.besked, items[0].review.regel], ["stoppad", true]);
  assert.match(items[0].review.skal ?? "", /\p{L}+.*\. ./u, "kontrollens egna ord, inte att något gick fel");
  assert.doesNotMatch(items[0].review.skal ?? "", /gick inte att sticka/);
  for (const extra of [{}, { havStopp: { stopp: [{ sku: SCARF_SKU, farg: "#000000", yta: "Halsduken", klubb: KLUBB }], motivering: "Vi stickar den ändå" } }]) {
    const r = await publicera(req(admin, "POST", { clubIds: [KLUBB], skus: [SCARF_SKU], ...extra }), med({ id: design.id }));
    const svar = (await r.json()) as { published: number; stoppade: { yta: string; besked: string; skal?: string }[] };
    assert.deepEqual([r.status, svar.published, svar.stoppade.map((s) => [s.yta, s.besked, s.skal])], [200, 0, [["Halsduken", "stoppad", items[0].review.skal]]]);
  }
  const i = await laggTill(req(admin, "POST", { clubId: KLUBB, designId: design.id, sku: SCARF_SKU }));
  assert.equal(i.status, 409);
  assert.match(((await i.json()) as { error: string }).error, /^Halsduken går inte att sticka\. ./);
  assert.equal((await query("SELECT 1 FROM club_products")).length, 0);
});

test("en sparad halsduk behåller sina garner, och förhandsvisningen säger när de inte finns i bolagets färgpaket", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const h = await nyHalsduk(studio());
  const { designId } = (await (await koppla(req(admin, "POST", {}), med({ id: h.id }))).json()) as { designId: string };
  const visat = async () => ((await (await forhandsvisa(req(admin, "POST", { designId, clubIds: [KLUBB], skus: [SCARF_SKU] }))).json()) as { items: { utanforPaketet?: string }[] }).items[0].utanforPaketet;
  assert.equal(await visat(), undefined, "utan färgpaket finns inget att säga");
  const paket = async (namn: string, hex: string[]) => (await sparaPaket("craft", rensaPaket({ namn, garner: hex.map((x, i) => ({ namn: `Garn ${i + 1}`, hex: x })) }) as Exclude<ReturnType<typeof rensaPaket>, { fel: string }>, "u1"))!.id;
  await sattVal("craft", { paket: await paket("Samma", PALETT), niva: null }, "u1");
  assert.equal(await visat(), undefined);
  await sattVal("craft", { paket: await paket("Andra garner", ["#112244", "#F0F0F0"]), niva: null }, "u1");
  assert.equal(await visat(), "Andra garner");
  await publiceraDesign(designId);
  assert.equal(await produktensBmp(), await bmp(await stickfiler(req(admin, "GET"), med({ id: h.id }))), "stickfilen är den sparade halsdukens");
  assert.ok(!("garn" in (await produkten()).spec));
});

test("ändra i dashboarden: ett eget foto och namnteckningar laddas upp av den som får ändra, och stickas", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const bild = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#C9A07A" } }).jpeg().toBuffer();
  const foto = { kind: "photo", dataUrl: `data:image/jpeg;base64,${bild.toString("base64")}` };
  const h = await nyHalsduk(agent({ recipe: "portratt" }), "Porträttet");
  const fore = await bmp(await stickfiler(req(admin, "GET"), med({ id: h.id })));
  const r = await laddaUpp(req(await inloggadSom("designer"), "POST", foto));
  assert.equal(r.status, 200);
  const { file } = (await r.json()) as { file: string };
  assert.equal((await sharp((await loadFile(file))!.data).metadata()).width, 1024);
  const { halsduk } = (await (await oppna(req(admin, "GET"), med({ id: h.id }))).json()) as { halsduk: { data: Record<string, unknown> } };
  assert.equal((await andra(req(admin, "PATCH", { version: h.version, halsduk: { ...halsduk.data, photoFile: file } }), med({ id: h.id }))).status, 200);
  assert.notEqual(await bmp(await stickfiler(req(admin, "GET"), med({ id: h.id }))), fore, "det egna fotot stickas, inte exempelfotot");
  const sign = (await (await laddaUpp(req(admin, "POST", { kind: "sign", strokes: [[[0.1, 0.1], [0.9, 0.8]]] }))).json()) as { file: string };
  assert.deepEqual(JSON.parse((await loadFile(sign.file))!.data.toString()), { v: 1, strokes: [[[0.1, 0.1], [0.9, 0.8]]] });

  for (const roll of ["lasare", "saljare"] as const) assert.equal((await laddaUpp(req(await inloggadSom(roll), "POST", foto))).status, 401, roll);
  assert.equal((await laddaUpp(req("", "POST", foto))).status, 401);
  assert.equal((await laddaUpp(req(await inloggadSom("admin", "merch-mechanics"), "POST", foto))).status, 404, "halsduken är av i det bolaget");
  assert.equal((await laddaUpp(req(admin, "POST", { kind: "photo", dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }))).status, 400);
  assert.equal((await laddaUpp(req(admin, "POST", { kind: "photo", dataUrl: "data:image/png;base64,aGVq" }))).status, 400);
  assert.ok(await deleteFile(file));
});

test("saknas halsdukens foto stickas inget annat ansikte: den sparas inte", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const r = await spara(req(admin, "POST", { namn: "Porträttet", halsduk: agent({ recipe: "portratt" }, { photoFile: "00000000-0000-4000-8000-000000000000.jpg" }) }));
  assert.equal(r.status, 409);
  assert.match(((await r.json()) as { error: string }).error, /fotot/);
});

test("fel bolag, fel roll och avslagen halsduk nekas, och en trasig halsduk sparas inte", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const h = await nyHalsduk(agent());
  const p = med({ id: h.id });
  await sattHalsduken("merch-mechanics", true, "u1");
  const andras = await inloggadSom("admin", "merch-mechanics");
  assert.deepEqual(((await (await lista(req(andras, "GET"))).json()) as { halsdukar: unknown[] }).halsdukar, []);
  assert.deepEqual(
    [
      (await oppna(req(andras, "GET"), p)).status,
      (await andra(req(andras, "PATCH", { namn: "Min" }), p)).status,
      (await taBort(req(andras, "DELETE"), p)).status,
      (await stickfiler(req(andras, "GET"), p)).status,
      (await bild(req(andras, "GET"), med({ id: h.id, sida: "fram" }))).status,
      (await koppla(req(andras, "POST", {}), p)).status,
      (await spara(req(andras, "POST", { kopiera: h.id }))).status,
    ],
    Array(7).fill(404),
  );
  for (const roll of ["lasare", "saljare", "klubb"] as const) assert.equal((await lista(req(await inloggadSom(roll), "GET"))).status, 401, roll);
  assert.equal((await lista(req("", "GET"))).status, 401);
  assert.equal((await spara(req(admin, "POST", { namn: "X", halsduk: { ...studio(), rutor: "AAAA" } }))).status, 400);
  assert.equal((await spara(req(admin, "POST", { namn: "X", halsduk: agent({ recipe: "hitte-på" }) }))).status, 400);
  assert.equal((await spara(req(admin, "POST", { namn: "X", halsduk: { ...agent(), klubb: "reg:finns-inte-alls" } }))).status, 404);
  await sattHalsduken("craft", false, "u1");
  assert.deepEqual([(await lista(req(admin, "GET"))).status, (await spara(req(admin, "POST", { namn: "X", halsduk: agent() }))).status], [404, 404]);
});

test("exporten av bolaget har de sparade halsdukarna med stickfilerna", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  await query("TRUNCATE exporter, larm CASCADE");
  const h = await nyHalsduk(agent());
  const facit = await bmp(await stickfiler(req(admin, "GET"), med({ id: h.id })));
  await sparaPaket("craft", rensaPaket({ namn: "Provgarner", garner: [{ namn: "Svart", kod: "1", hex: "#111111" }, { namn: "Vit", kod: "2", hex: "#FFFFFF" }] }) as Exclude<ReturnType<typeof rensaPaket>, { fel: string }>, "u1");
  await sparaOrd("craft", "ordet", "u1");
  await sparaOrd("merch-mechanics", "deras", "u1");
  const e = await startaExport("craft", null, { id: null, namn: "Elin" });
  await vantaExporter();
  try {
    const filer = new Map<string, Uint8Array>();
    let installningar = false;
    for (const d of (await exporten(e.id, "craft"))!.delar) {
      const zip = await JSZip.loadAsync(await readFile((await exportDel(e.id, "craft", d.nr))!.fil));
      for (const [namn, f] of Object.entries(zip.files)) if (namn === "halsdukar/installningar.json") {
        const i = JSON.parse(await f.async("string")) as { fargpaket: { namn: string; garner: { kod: string }[] }[]; sparradeOrd: string[] };
        assert.deepEqual([i.fargpaket.map((p) => [p.namn, p.garner.map((g) => g.kod)]), i.sparradeOrd], [[["Provgarner", ["1", "2"]]], ["ordet"]]);
        installningar = true;
      } else if (namn.startsWith("halsdukar/") && !f.dir) filer.set(namn.split("/").slice(2).join("/"), await f.async("uint8array"));
    }
    assert.ok(filer.has("halsduk.json") && filer.has("framsida.png") && [...filer.keys()].some((n) => n.endsWith("stickorder.pdf")), [...filer.keys()].join(", "));
    assert.ok(installningar, "färgpaketen och de spärrade orden följer med");
    const stick = [...filer].find(([n]) => n.endsWith("-240x1210.bmp"));
    assert.equal(sha(stick![1]), facit);
  } finally {
    await taBortExport(e.id, "craft");
  }
});

test("raderas klubbens uppgifter försvinner dess sparade halsdukar, designerna och fotona, men inte de andras", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  const bild = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#7A6A5A" } }).jpeg().toBuffer();
  const [eget, delat] = await Promise.all([saveFile(bild, "jpg"), saveFile(bild, "jpg")]);
  const ansikte = (fil: string) => agent({ recipe: "portratt" }, { photoFile: fil });
  const h = await nyHalsduk(ansikte(eget.id), "Porträttet");
  await nyHalsduk(ansikte(delat.id), "Delat");
  await nyHalsduk({ ...ansikte(delat.id), klubb: "asa-if" }, "Åsa");
  // Klubbens halsduk är lagd i flödet men inte publicerad: då har designen bara halsduken att vara till för.
  const [d] = await query<{ id: string }>("INSERT INTO designs (id, name, source, company_id) SELECT 'dsg-portratt', namn, jsonb_build_object('type', 'fil', 'artUrl', '', 'halsduk', data), 'craft' FROM halsdukar WHERE id = $1 RETURNING id", [h.id]);
  assert.ok(d);
  const omfang = { typ: "klubb", clubId: KLUBB } as const;
  const plan = await raderingsplan("craft", omfang);
  assert.deepEqual([plan.produkter, plan.halsdukar, plan.halsduksdesigner], [0, 2, 1], "torrkörningen säger det innan");
  assert.equal((await query("SELECT 1 FROM halsdukar")).length, 3);
  await radera("craft", omfang, { id: "u1", namn: "Anna" });
  assert.deepEqual((await query<{ namn: string }>("SELECT namn FROM halsdukar")).map((r) => r.namn), ["Åsa"]);
  assert.equal((await query("SELECT 1 FROM designs")).length, 0);
  assert.deepEqual([await loadFile(eget.id), Boolean(await loadFile(delat.id))], [null, true], "fotot som en annan klubbs halsduk bär står kvar");
  await radera("craft", { typ: "allt" }, { id: "u1", namn: "Anna" });
  assert.equal((await query("SELECT 1 FROM halsdukar")).length, 0);
  assert.equal(await loadFile(delat.id), null);
});

test("en halsduk som säljs i en order står kvar med sitt foto när klubbens uppgifter raderas", async (t) => {
  if (!(await finns())) return t.skip("klubben finns inte här");
  await nyHalsduk(agent());
  const h = await nyHalsduk(agent(), "I ordern");
  const { designId } = (await (await koppla(req(admin, "POST", {}), med({ id: h.id }))).json()) as { designId: string };
  await publiceraDesign(designId);
  const p = await produkten();
  await query("INSERT INTO orders (id, number, channel, club_id, customer, total_sek, status, token, company_id) VALUES ('ord-hd', 'IS-HD', 'test', $1, '{}', 1, 'skickad', 't', 'craft')", [KLUBB]);
  await query("INSERT INTO order_lines (id, order_id, pos, club_product_id, sku, kind, title, qty, unit_sek) VALUES ('ln-hd', 'ord-hd', 0, $1, $2, 'halsduk', 'X', 1, 1)", [p.id, SCARF_SKU]);
  try {
    const plan = await radera("craft", { typ: "klubb", clubId: KLUBB }, { id: "u1", namn: "Anna" });
    assert.deepEqual([plan.produkter, plan.kvar.iOrder, plan.halsdukar, plan.halsduksdesigner], [0, 1, 2, undefined]);
    assert.deepEqual([(await query("SELECT 1 FROM designs")).length, (await query("SELECT 1 FROM club_products")).length], [1, 1]);
    assert.ok((await produktensBmp()).length, "stickfilen går fortfarande att göra");
  } finally {
    await query("DELETE FROM orders WHERE id = 'ord-hd'");
  }
});
