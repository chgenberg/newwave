import "./hjalp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { GET as materialFil } from "@/app/api/v1/material/[token]/[fil]/route";
import { POST as godkannRoute } from "@/app/api/v1/craft/innehall/[id]/godkann/route";
import { GET as crafFil } from "@/app/api/v1/craft/innehall/[id]/filer/[fil]/route";
import { glomAiBolag, markningFor, sattBolagsMarkning } from "@/lib/ai/bolag";
import { AI_ETIKETT } from "@/lib/ai/etikett";
import { marktBild } from "@/lib/ai/etikettBild";
import { MARKNING_STANDARD, sattMarkning } from "@/lib/ai/lage";
import { arAiMarkt, filmMarkning, KALLTYP, markeraAi, markeraFilm } from "@/lib/ai/markning";
import { aiXmp, pngMedXmp } from "@/lib/ai/xmp";
import { newsletterHtml } from "@/lib/newwave/newsletterHtml";
import { SITE } from "@/lib/newwave/site";
import { aiBilderna, draftImage, draftNewsletter, getDraft, setDraftStatus } from "@/lib/poc/content";
import { query } from "@/lib/poc/db";
import { bildlank, delningslank, lasBildlank, lasDelning } from "@/lib/poc/delning";
import { __sattTransport, byggKlubbmejl, skickaDesign, skickaKlubbmejl, utskickKo } from "@/lib/poc/klubbmejl";
import { aiBildFormat, aiVantar, godkannMaterial, godkantMaterial } from "@/lib/poc/material";
import { paketNamn, paketZip } from "@/lib/poc/materialPaket";
import { stamplar } from "@/lib/poc/stampel";
import type { Mail } from "@/lib/mail";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { aiBild, bildfil, kaka, stadaFiler, tomMaterial, utkast, UTAN_SERVER } from "./aihjalp";

/** AI-märkningen hela vägen och klubbmaterialets godkännande (New Waves riktlinjer för AI, krav 8.2–8.4). */

// AI-bilderna krävs inte här: proven gäller godkännandet, och inget modellanrop får gå.
process.env.KLUBBFOTON = "0";

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tomMaterial();
  await query("DELETE FROM ai_lage");
  glomAiBolag();
});
after(async () => {
  __sattTransport(null);
  await query("DELETE FROM ai_lage");
  await stadaFiler();
  await stang();
});

const vem = { userId: "test", companyId: "craft" };
/** Hur mycket två bilder skiljer sig i en ruta (medelvärdet per kanal). */
async function skillnad(a: Buffer, b: Buffer, ruta: { left: number; top: number; width: number; height: number }) {
  const [x, y] = await Promise.all([a, b].map((d) => sharp(d).extract(ruta).removeAlpha().raw().toBuffer()));
  let s = 0;
  for (let i = 0; i < x.length; i++) s += Math.abs(x[i] - y[i]);
  return s / x.length;
}

test("EU:s ikoner är kommissionens egna filer, oförändrade", () => {
  const VANTAT: Record<string, string> = JSON.parse(readFileSync("tests/fixtures/eu-ikoner.json", "utf8"));
  for (const [fil, hash] of Object.entries(VANTAT)) assert.equal(createHash("sha256").update(readFileSync(`public/ai-ikoner/${fil}`)).digest("hex"), hash, fil);
});

test("märkningen per bolag: eget val går före det gemensamma, och ett annat bolag påverkas inte", async () => {
  assert.deepEqual(await markningFor("craft"), MARKNING_STANDARD);
  await sattMarkning({ text: "Gemensam", ikon: true, placering: "i" }, vem);
  glomAiBolag();
  assert.equal((await markningFor("craft")).text, "Gemensam");
  await sattBolagsMarkning("craft", { text: "Gjord med AI", placering: "under" }, "test");
  assert.deepEqual(await markningFor("craft"), { text: "Gjord med AI", ikon: true, placering: "under" });
  assert.equal((await markningFor("merch-mechanics")).text, "Gemensam");
  const [h] = await query<{ company_id: string; action: string }>("SELECT company_id, action FROM audit_events WHERE target = 'ai' ORDER BY id DESC LIMIT 1");
  assert.deepEqual([h.company_id, h.action], ["craft", "ai_markning"]);
});

test("i bilden bränns märkningen in, under bilden gör den det inte – och uppgiften i filen finns i båda", async () => {
  const bild = await sharp({ create: { width: 1024, height: 1536, channels: 3, background: "#BBDDEE" } }).jpeg({ quality: 95 }).toBuffer();
  const hornet = { left: 28, top: 1536 - 28 - 53, width: 200, height: 50 };
  const i = await marktBild(bild, MARKNING_STANDARD);
  assert.ok((await skillnad(bild, i, hornet)) > 60, "märkningen syns nere till vänster");
  assert.ok((await skillnad(bild, i, { left: 600, top: 100, width: 300, height: 300 })) < 3, "resten av bilden är orörd");
  assert.equal(await arAiMarkt(i), "ai");
  const under = await marktBild(bild, { ...MARKNING_STANDARD, placering: "under" });
  assert.ok((await skillnad(bild, under, hornet)) < 3);
  assert.equal(await arAiMarkt(under), "ai");
  assert.ok((await skillnad(bild, await marktBild(bild, { ...MARKNING_STANDARD, ikon: false }), hornet)) > 60, "utan ikon står texten kvar");
});

test("formaten: med en AI-bild syns märkningen i varje format, utan AI-bild finns ingen märkning alls", async () => {
  const d = await utkast();
  for (const kind of ["story", "affisch", "saljblad"] as const) assert.equal(await arAiMarkt(await draftImage(d, kind, UTAN_SERVER)), null, kind);
  await aiBild(d);
  for (const kind of ["story", "inlagg", "kvadrat", "banner", "affisch"] as const) {
    await sattBolagsMarkning("craft", { placering: "i" }, "test");
    const i = await draftImage(d, kind, UTAN_SERVER);
    await sattBolagsMarkning("craft", { placering: "under" }, "test");
    const under = await draftImage(d, kind, UTAN_SERVER);
    assert.equal(await arAiMarkt(i), "komposit", kind);
    assert.equal(await arAiMarkt(under), "komposit", kind);
    assert.notDeepEqual(i, under, `${kind} ritas om med märkningen`);
  }
  assert.equal(await arAiMarkt(await draftImage(d, "saljblad", UTAN_SERVER)), null, "säljbladet har ingen AI-bild");
});

test("filmens och 3D-bildens uppgift: i en egen låda i mp4, och i PNG från webbläsaren", async () => {
  const lada = (typ: string, data: Buffer) => {
    const h = Buffer.alloc(8);
    h.writeUInt32BE(8 + data.length, 0);
    h.write(typ, 4, "latin1");
    return Buffer.concat([h, data]);
  };
  const mp4 = Buffer.concat([lada("ftyp", Buffer.from("isom0000")), lada("moov", Buffer.alloc(40)), lada("mdat", Buffer.alloc(100, 7))]);
  assert.equal(filmMarkning(mp4), null);
  const markt = markeraFilm(mp4);
  assert.equal(filmMarkning(markt), "komposit");
  assert.deepEqual(markt.subarray(0, mp4.length), mp4, "filmen själv är orörd");
  assert.deepEqual(markeraFilm(markt), markt, "märks bara en gång");
  assert.deepEqual(markeraFilm(Buffer.from("inte en film")), Buffer.from("inte en film"));
  const png = await sharp({ create: { width: 20, height: 20, channels: 4, background: "#FF000080" } }).png().toBuffer();
  const p = Buffer.from(pngMedXmp(new Uint8Array(png), aiXmp("komposit", "AI-gjord 3D-modell")));
  assert.equal(await arAiMarkt(p), "komposit");
  assert.deepEqual([(await sharp(p).metadata()).width, (await sharp(p).metadata()).hasAlpha], [20, true]);
});

test("0 kr skrivs aldrig: nyhetsbrevet utelämnar priset, och säljbladet ändras när priset sätts", async () => {
  const bas = { origin: "https://x.se", club: { name: "AIK", logo: "", website: "https://aik.se" }, colors: { primary: "#000", accent: "#ff0", onAccent: "#000" }, subject: "Ä", body: "Hej", slogan: "S", shopUrl: "https://x.se/shop" };
  const html = newsletterHtml({ ...bas, products: [{ name: "Tröja", priceSek: 0, mockupUrl: "/a.png" }, { name: "Halsduk", priceSek: 399, mockupUrl: "/b.png" }] });
  assert.doesNotMatch(html, />0 kr</);
  assert.match(html, />399 kr</);
  const d = await utkast();
  const utan = await draftImage(d, "saljblad", UTAN_SERVER);
  const med = await draftImage({ ...d, products: d.products.map((p) => ({ ...p, priceSek: 299 })) }, "saljblad", UTAN_SERVER);
  assert.notDeepEqual(utan, med, "priset ingår i bildens nyckel");
});

test("nyhetsbrevets bilder: öppna med sin egen nyckel, som inte öppnar materialet – och tvärtom", async () => {
  const d = await utkast();
  const html = await draftNewsletter(d);
  const src = /src="(https?:\/\/[^/"]+)\/api\/v1\/material\/([^/"]+)\/(produkt-[^"]+\.jpg)"/.exec(html);
  assert.ok(src, "produktens bild har en öppen adress");
  assert.equal(src![1], SITE, "bilderna ligger hos oss, också när klubbens shop har en egen adress");
  // Provklubben har inget märke: namnet står överst, inte en trasig bild.
  assert.doesNotMatch(html, /marke\.png|src=""/);
  assert.match(html, new RegExp(`<p style="[^"]*">${d.clubName}</p>`));
  assert.match(await draftNewsletter({ ...d, clubId: "aik-ishockeyforening", clubName: "AIK Ishockeyförening" }), /\/marke\.png" alt="AIK Ishockeyförening"/);
  const egen = await draftNewsletter({ ...d, shopUrl: `https://butiken.exempel.se/intersport/${d.clubId}` });
  assert.match(egen, /src="https:\/\/butiken\.exempel\.se\/api\/v1\/material\//, "är shopen vår sida används dess egen adress");
  assert.doesNotMatch(html, /\/api\/v1\/craft\//);
  const hamta = (token: string, fil: string) => materialFil(new Request(`http://localhost/api/v1/material/${token}/${fil}`), { params: Promise.resolve({ token, fil }) });
  const svar = await hamta(src![2], src![3]);
  assert.equal(svar.status, 200);
  assert.equal(svar.headers.get("content-type"), "image/jpeg");
  assert.equal((await hamta(src![2], "produkt-finns-inte.jpg")).status, 404);
  assert.equal((await hamta(src![2], "paket.zip")).status, 404, "bildnyckeln ger inget annat");
  assert.equal(lasDelning(bildlank(d.id)), null);
  assert.equal(lasBildlank(delningslank(d.id).token), null);
});

test("ändrat material tappar sitt godkännande: ny AI-bild, ny text, nytt pris", async () => {
  const d = await utkast({ antal: 2 });
  await aiBild(d);
  const bild = aiBildFormat("miljo", d.products[0].id);
  for (const f of ["story", "saljblad", "nyhetsbrev", "texter", "produktbilder", bild] as const) await godkannMaterial(d.id, f, "u1");
  const nu = async () => [...((await godkantMaterial([d.id])).get(d.id)?.keys() ?? [])].sort();
  assert.deepEqual(await nu(), [bild, "nyhetsbrev", "produktbilder", "saljblad", "story", "texter"].sort());
  await aiBild(d, "miljo", "#113355");
  assert.deepEqual(await nu(), ["nyhetsbrev", "produktbilder", "saljblad", "texter"], "storyn och AI-bilden visar en annan bild");
  await query("UPDATE poc_content_drafts SET texts = jsonb_set(texts, '{instagram}', '\"Ny text\"') WHERE id = $1", [d.id]);
  assert.deepEqual(await nu(), ["nyhetsbrev", "produktbilder", "saljblad"]);
  await query("UPDATE poc_content_drafts SET products = jsonb_set(products, '{0,priceSek}', '199') WHERE id = $1", [d.id]);
  assert.deepEqual(await nu(), ["produktbilder"]);
  // Samma innehåll igen: godkännandet gäller åter, för det är det som godkändes.
  await query("UPDATE poc_content_drafts SET products = jsonb_set(products, '{0,priceSek}', '0') WHERE id = $1", [d.id]);
  assert.deepEqual(await nu(), ["nyhetsbrev", "produktbilder", "saljblad"]);
});

test("godkännanden från innan stämpeln: gäller tills utkastet ändras, och tappas inte för att det skickats", async () => {
  const d = await utkast();
  await query("INSERT INTO poc_material_godkant (draft_id, format, approved_by) VALUES ($1, 'story', 'u1'), ($1, 'texter', 'u1')", [d.id]);
  assert.equal((await godkantMaterial([d.id])).get(d.id)?.size, 2);
  await setDraftStatus(d.id, "skickat", null);
  assert.equal((await godkantMaterial([d.id])).get(d.id)?.size, 2, "stämplade när utkastet fick ny tid");
  const e = await utkast();
  await query("INSERT INTO poc_material_godkant (draft_id, format, approved_by, approved_at) VALUES ($1, 'story', 'u1', now() - interval '1 day')", [e.id]);
  assert.equal((await godkantMaterial([e.id])).get(e.id), undefined, "utkastet är ändrat efter godkännandet");
});

test("mejlet: går inte ut förrän en person godkänt varje AI-bild och AI-texten, också i klump", async () => {
  const MILJO = { RESEND_API_KEY: "prov", KLUBBMEJL_FROM: "Prov <prov@exempel.se>", KLUBBMEJL_SEND: "1" };
  const fore = Object.fromEntries(Object.keys(MILJO).map((k) => [k, process.env[k]]));
  Object.assign(process.env, MILJO);
  const skickat: Mail[] = [];
  __sattTransport(async (m) => (skickat.push(m), { sent: true, id: "x" }) as never);
  try {
    const d = await utkast({ ai: true });
    await aiBild(d);
    await aiBild(d, "plagg");
    const utan = await utkast({ designId: d.designId });
    assert.deepEqual(await skickaKlubbmejl(d.id, UTAN_SERVER, "craft"), { skickat: false, till: [], prov: false, skal: "ai inte godkänt", vantar: 3 });
    const klump = await skickaDesign(d.designId, UTAN_SERVER);
    assert.deepEqual([klump.skickade, klump.vantarPaGodkannande, klump.kvar], [1, 1, 0], "klubben utan AI-innehåll går, den andra väntar");
    assert.equal(skickat.length, 1);
    assert.equal((await getDraft(utan.id, null))?.status, "skickat");
    await godkannMaterial(d.id, aiBildFormat("miljo", d.products[0].id), "u1");
    await godkannMaterial(d.id, aiBildFormat("plagg", d.products[0].id), "u1");
    assert.deepEqual((await aiVantar([d])).get(d.id), ["texter"]);
    assert.equal((await skickaKlubbmejl(d.id, UTAN_SERVER, "craft")).skal, "ai inte godkänt");
    await godkannMaterial(d.id, "texter", "u1");
    // En ny AI-bild efter godkännandet stoppar mejlet igen.
    await aiBild(d, "miljo", "#553311");
    assert.equal((await skickaKlubbmejl(d.id, UTAN_SERVER, "craft")).skal, "ai inte godkänt");
    await godkannMaterial(d.id, aiBildFormat("miljo", d.products[0].id), "u1");
    assert.equal((await skickaKlubbmejl(d.id, UTAN_SERVER, "craft")).skickat, true);
    assert.equal((await utskickKo(d.designId)).kvar, 0);
  } finally {
    __sattTransport(null);
    for (const [k, v] of Object.entries(fore)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test("mejlets text: AI-bilderna nämns bara när de finns, AI-texten sägs, och bilagorna är märkta", async () => {
  const d = await utkast();
  const utan = await byggKlubbmejl(d, UTAN_SERVER);
  assert.doesNotMatch(`${utan.text}${utan.html}`, /\bAI\b|AI-|[Ff]otografi/);
  assert.match(utan.text, /Storyn \(1080 × 1920\) och affischen/);
  const e = await utkast({ ai: true });
  await aiBild(e);
  const med = await byggKlubbmejl(e, UTAN_SERVER);
  assert.match(med.text, /AI-genererade bilder \(märkta som AI\)/);
  assert.match(med.text, /AI: Texterna är omskrivna med AI\. Bilderna av plagget .* Låt AI-märkningen följa med/);
  assert.match(med.html, new RegExp(`alt="${AI_ETIKETT}: plagget på en person`));
  assert.doesNotMatch(`${med.text}${med.html}`, /[Ff]otografi/);
  for (const [fil, typ] of [["ai-bild-i-miljo.jpg", "ai"], ["story-1080x1920.jpg", "komposit"], ["affisch-A4.jpg", "komposit"]] as const) assert.equal(await arAiMarkt(med.bilagor.find((b) => b.filnamn === fil)!.data), typ, fil);
});

test("paketet: bara det godkända till klubben, allt internt, och AI-uppgiften i läs-mig och ai.json", async () => {
  const d = await utkast({ ai: true });
  await aiBild(d);
  const u = { draft: d, bilder: (await aiBilderna([d])).get(d.id)! };
  const filer = async (b: Buffer) => Object.keys((await JSZip.loadAsync(b)).files).filter((f) => !f.endsWith("/")).sort();
  const internt = await paketZip(u, null, UTAN_SERVER);
  const alla = await filer(internt);
  for (const f of ["las-mig.txt", "ai.json", "instagram.txt", "mejl-till-klubben.txt", "bilder/story-1080x1920.jpg", "bilder/ai-bilder/01-t-shirt-1-i-miljo.jpg", "bilder/produkter/01-t-shirt-1.jpg"]) assert.ok(alla.includes(f), f);
  const klubbens = await paketZip(u, new Set(["texter", "produktbilder", "saljblad"]), UTAN_SERVER);
  assert.deepEqual(await filer(klubbens), ["ai.json", "bilder/produkter/01-t-shirt-1.jpg", "bilder/saljblad-A4.jpg", "facebook.txt", "instagram.txt", "las-mig.txt", "nyhetsbrev.txt"]);
  const zip = await JSZip.loadAsync(klubbens);
  const lasmig = await zip.file("las-mig.txt")!.async("string");
  assert.match(lasmig, /Texterna är omskrivna med AI: instagram\.txt, facebook\.txt, nyhetsbrev\.txt/);
  assert.ok(lasmig.includes(KALLTYP.komposit));
  assert.doesNotMatch(lasmig, /[Ff]oto/);
  const json = JSON.parse(await zip.file("ai.json")!.async("string"));
  assert.equal(json.texter.digitalSourceType, KALLTYP.komposit);
  assert.match(paketNamn(d, true), /-internt\.zip$/);
  assert.ok(!alla.some((f) => /mejl/.test(f)) || !(await filer(klubbens)).some((f) => /mejl/.test(f)), "mejlet med adressen följer aldrig med till klubben");
});

test("delningen: godkända produktbilder och AI-bilder följer med, ogodkända och andra klubbars gör det inte", async () => {
  const d = await utkast();
  await aiBild(d);
  const annan = await utkast();
  const { token } = delningslank(d.id);
  const hamta = async (fil: string) => (await materialFil(new Request(`http://localhost/api/v1/material/${token}/${fil}`), { params: Promise.resolve({ token, fil }) })).status;
  const [produkt, ai] = [`produkt-${d.products[0].id}.jpg`, `aibild-miljo-${d.products[0].id}.jpg`];
  assert.deepEqual([await hamta(produkt), await hamta(ai), await hamta("paket.zip")], [404, 404, 404]);
  await godkannMaterial(d.id, "produktbilder", "u1");
  await godkannMaterial(d.id, aiBildFormat("miljo", d.products[0].id), "u1");
  assert.deepEqual([await hamta(produkt), await hamta(ai), await hamta("paket.zip"), await hamta("story.jpg")], [200, 200, 200, 404]);
  assert.equal(await hamta(`produkt-${annan.products[0].id}.jpg`), 404);
});

test("rutterna: fel roll och fel bolag nekas", async () => {
  const d = await utkast();
  await aiBild(d);
  const sett = (await stamplar([d])).get(d.id)!.format.get(aiBildFormat("miljo", d.products[0].id));
  const godkann = async (cookie: string, format = aiBildFormat("miljo", d.products[0].id) as string, med: string | undefined = sett) =>
    (await godkannRoute(new Request("http://localhost/x", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ format, godkand: true, ...(med ? { sett: med } : {}) }) }), { params: Promise.resolve({ id: d.id }) })).status;
  assert.equal(await godkann(await kaka("designer")), 401, "designern får inte godkänna");
  assert.equal(await godkann(await kaka("granskare", "merch-mechanics")), 404, "ett annat bolags material finns inte");
  assert.equal(await godkann(await kaka("granskare"), "aibild:miljo:../x"), 400);
  assert.equal(await godkann(await kaka("granskare"), undefined, ""), 400, "en AI-bild godkänns inte av den som inte sett den");
  assert.equal(await godkann(await kaka("granskare")), 200);
  const fil = async (cookie: string, f: string) => (await crafFil(new Request(`http://localhost/x/${f}`, { headers: { cookie } }), { params: Promise.resolve({ id: d.id, fil: f }) })).status;
  assert.equal(await fil(await kaka("designer", "merch-mechanics"), "paket.zip"), 404);
  assert.equal(await fil(await kaka("klubb"), "paket.zip"), 401);
  assert.equal(await fil(await kaka("designer"), `aibild-miljo-${d.products[0].id}.jpg`), 200);
  assert.equal(await markeraAi(await sharp({ create: { width: 9, height: 9, channels: 3, background: "#000" } }).jpeg().toBuffer()).then(arAiMarkt), "ai");
  assert.ok(await bildfil("#000"));
});
