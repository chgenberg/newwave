import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { GET as valbild } from "@/app/api/v1/b2b/forslag/bild/route";
import { POST as nyKundRoute } from "@/app/api/v1/b2b/forslag/kund/route";
import { GET as bildRoute } from "@/app/api/v1/forslag/[token]/bild/[nr]/route";
import { GET as halsduksbild } from "@/app/api/v1/craft/halsduk/route";
import { GET as pdfRoute } from "@/app/api/v1/forslag/[token]/pdf/route";
import { POST as svarRoute } from "@/app/api/v1/forslag/[token]/svar/route";
import { forslagsvalen } from "@/components/forslag/val";
import { productOptions } from "@/components/poc/craft/catalogOptions";
import { gallraForslag } from "@/lib/b2b/gallring";
import type { Insyn } from "@/lib/b2b/insyn";
import { sattPris } from "@/lib/b2b/order";
import { andraForslag, aterkallaForslag, farForslag, type Forslag, forslagetsUnderlag, forslagsvisning, forslagslank, hamtaForslag, listaForslag, oppnaForslag, skapaForslag, taBortForslag } from "@/lib/forslag/forslag";
import { farNyKund, flodetsAdress, hamtaNyKund, goraMockuper, klubbTillKollektion, markeraKollektion, MAX_MOCKUPER, nastaSteg, type NyKund, nyaKunder, skapaMockupforslag, skapaNyKund, taBortNyKund } from "@/lib/forslag/nykund";
import { lasNyttSvar, markeraSedda, MAX_SVAR, olastaSvar, sparaSvar, svarPa } from "@/lib/forslag/svar";
import { dashboard } from "@/lib/oversikt/dashboard";
import { pocClub, scarfPreviewUrl } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { purgeExpired } from "@/lib/poc/privacy";
import { insertDesign } from "@/lib/poc/store";
import { rensaPaket, sattVal, sparaPaket } from "@/lib/halsduk/paket";
import { laggMarke } from "@/lib/register/marke";
import { godkannKlubb, laggTillKlubb } from "@/lib/register/klubbar";
import { glomProfiler } from "@/lib/register/profil";
import { dokumentUrForslag, innehallet } from "@/lib/salj/dokument";
import { sparaUppgifter } from "@/lib/salj/uppgifter";
import type { Yta } from "@/lib/salj/yta";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Förslag till klubbar utan produkter och nya kunder, kundens svar och gallringen (New Waves krav 14.3). */

process.env.NWG_GRANSKA = "0";
process.env.KLUBBFOTON = "0";
createRequire(import.meta.url)("playwright-core");
const SKOLD = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240"><path d="M10 10H190V130C190 190 140 220 100 235C60 220 10 190 10 130Z" fill="#7A1230"/><path d="M40 40H160V80H40Z" fill="#F2C230"/></svg>`);
const AV = { userId: "s1", namn: "Sara Säljare", epost: "sara@exempel.se" };
const SKUS = () => pocCatalog().filter((p) => p.kind === "plagg").slice(0, 2).map((p) => p.sku);
const val = () => ({ mallar: ["kapsel"], designer: [], skus: SKUS() });

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, proposals, proposal_customers, proposal_replies, sales_docs, sales_links, sales_arguments, club_registry, club_registry_log, register_meta, club_marks, design_events, orders, b2b_prices, b2b_settings, b2b_orders CASCADE");
  glomProfiler();
});
after(stang);

async function kund(o: Partial<Parameters<typeof skapaNyKund>[0]> = {}): Promise<NyKund> {
  const k = await skapaNyKund({ companyId: "craft", typ: "forening", namn: "Prövningslundens Friluftsförening", land: "SE", farger: ["#7A1230", "#F2C230"], skapadAv: "s1", ...o });
  assert.ok(!("fel" in k), "fel" in k ? k.fel : "");
  return k as NyKund;
}
async function forslag(k: NyKund, priser = true): Promise<Forslag> {
  const r = await skapaMockupforslag("craft", { kund: k }, val(), AV, priser);
  assert.ok("forslag" in r, JSON.stringify(r));
  return (r as { forslag: Forslag }).forslag;
}
const text = (ytor: Yta[]) => ytor.flatMap((y) => y.delar.flatMap((d) => (d.t === "text" ? d.stycken.map((s) => s.t) : d.t === "tabell" ? [...d.huvud, ...d.rader.flat()] : []))).join("\n");
const insyn = (roll: Insyn["roll"], userId: string, klubbar: string[] = [], kundId: string | null = null): Insyn => ({ roll, userId, klubbar, kundId });
const oversikten = async () => (await dashboard({ bolag: "craft", period: { fran: new Date("2026-01-01"), till: new Date("2026-12-31") } } as unknown as Parameters<typeof dashboard>[0])).shop;
const antal = async (tabell: string) => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM ${tabell}`))[0].n;

test("en ny kund: namnet krävs, märket bara med bekräftad rätt, och färgerna kommer ur märket", async () => {
  assert.deepEqual(await skapaNyKund({ companyId: "craft", typ: "klubb", namn: " ", land: "SE", farger: [], skapadAv: "s1" }), { fel: "Skriv kundens namn." });
  const utan = await skapaNyKund({ companyId: "craft", typ: "klubb", namn: "Prov", land: "SE", farger: [], marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: false }, skapadAv: "s1" });
  assert.ok("fel" in utan);
  assert.equal(await antal("club_marks"), 0, "inget sparas utan rätten");
  const k = await kund({ farger: [], marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: true } });
  assert.ok(k.farger.includes("#7A1230"), k.farger.join());
  assert.equal(await antal("club_registry"), 0, "kunden finns inte i klubbregistret");
  const [m] = await query<{ rights_by: string }>("SELECT rights_by FROM club_marks WHERE club_id = $1", [k.id]);
  assert.equal(m.rights_by, "s1");
});

test("kunderna och förslagen: säljarens egna, företagets och personalens, aldrig en annan säljares", async () => {
  const k = await kund({ kundId: "foretag-1" });
  assert.deepEqual([farNyKund(k, undefined), farNyKund(k, insyn("saljare", "s1")), farNyKund(k, insyn("saljare", "s2")), farNyKund(k, insyn("partner", "p2", [], "foretag-1"))], [true, true, false, true]);
  assert.equal((await nyaKunder("craft", insyn("saljare", "s2"))).length, 0);
  assert.equal((await nyaKunder("merch-mechanics", undefined)).length, 0);
  assert.equal(await hamtaNyKund(k.id, "merch-mechanics"), null);
  const f = await forslag(k);
  assert.deepEqual([farForslag(f, undefined), farForslag(f, insyn("saljare", "s1")), farForslag(f, insyn("saljare", "s2", [k.id]))], [true, true, false]);
  assert.equal((await listaForslag({ companyId: "craft", insyn: insyn("saljare", "s2", [k.id]) })).length, 0);
  assert.equal((await listaForslag({ companyId: "craft", insyn: insyn("saljare", "s1") })).length, 1);
});

test("mockuperna är bara ett förslag: inga klubbprodukter, inget i översikten och inget till New Wave", async () => {
  const fore = await oversikten();
  const underlag = async () => ((await query("SELECT to_regclass('nwg_styles')::text AS t"))[0].t ? antal("nwg_styles") : 0);
  const underlagFore = await underlag();
  const f = await forslag(await kund());
  assert.equal(f.varor!.length, SKUS().length);
  assert.deepEqual([await antal("club_products"), await antal("designs")], [0, 0]);
  assert.deepEqual(await oversikten(), fore);
  assert.equal(await underlag(), underlagFore);
  await sattPris("craft", SKUS()[0], 187, 12);
  const pris = new Map((await forslagetsUnderlag(f, AV)).klubbar[0].varor.map((v) => [v.sku, v.pris]));
  assert.match(pris.get(SKUS()[0])!, /^187\skr$/, "priset ur prislistan");
  assert.equal(pris.get(SKUS()[1]), null, "ett pris som saknas utelämnas");
  // Allt som görs av förslaget är märkt som förslag.
  const d = await dokumentUrForslag("craft", f.id, "presentation", AV);
  const { ytor } = await innehallet(d);
  for (const y of ytor) assert.match(text([y]), /förslag/i, `${y.sida} är märkt`);
  await assert.rejects(dokumentUrForslag("merch-mechanics", f.id, "blad", AV), /finns inte/);
  await assert.rejects(skapaMockupforslag("craft", { kund: await kund() }, { mallar: ["kapsel"], designer: [], skus: [] }, AV, true), /minst ett plagg/);
  await assert.rejects(skapaMockupforslag("craft", { kund: await kund() }, { mallar: pocMallar(), designer: [], skus: pocCatalog().map((p) => p.sku) }, AV, true), new RegExp(`Högst ${MAX_MOCKUPER}`));
});
const pocMallar = () => ["kapsel", "hjalmen", "retro-skript"];

test("halsduken stickas med kundens märke: utan märke finns den inte att välja, med märke går den att visa", async () => {
  const halsduk = pocCatalog().find((p) => p.kind === "halsduk")!.sku;
  const visar = async (url: string) => (await halsduksbild(new Request(`http://x${url}`))).status;
  const utan = await kund();
  const valbara = async (k: NyKund) => (await forslagsvalen("craft", { kund: k.id, profil: k.profil })).plagg.some((p) => p.sku === halsduk);
  assert.equal(await valbara(utan), false);
  await assert.rejects(goraMockuper("craft", { kund: utan }, { ...val(), skus: [halsduk] }), /kundens märke, som saknas/);
  const r = await goraMockuper("craft", { kund: utan }, { ...val(), skus: [halsduk, SKUS()[0]] });
  assert.deepEqual([r.varor.map((v) => v.sku), r.stoppade.map((x) => x.sku)], [[SKUS()[0]], [halsduk]]);
  const med = await kund({ marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: true } });
  // Listan i valet följer flödets egen omkopplare för halsduken.
  assert.equal(await valbara(med), (await productOptions({ bara: "nwg", bolag: "craft" })).some((p) => p.sku === halsduk));
  const [v] = (await goraMockuper("craft", { kund: med }, { ...val(), skus: [halsduk] })).varor;
  assert.deepEqual([await visar(v.mockupUrl), await visar(scarfPreviewUrl(med.id, 480, undefined, undefined, med.profil!))], [200, 200], "mockupen och bilden i valet");
});

test("halsdukens ruta i plaggvalet visar samma garner och samma klubb som mockupen", async (t) => {
  await query("TRUNCATE halsduk_val, garnpaket CASCADE");
  const cookie = await inloggadSom("admin");
  // Halsduken ritas av sin egen route, som rutan hämtar från servern själv: här svarar routen direkt.
  const riktig = globalThis.fetch;
  globalThis.fetch = (async (url: string, o?: RequestInit) => halsduksbild(new Request(url, o))) as typeof fetch;
  t.after(() => void (globalThis.fetch = riktig));
  const rutan = async (q: string) => {
    const r = await valbild(new Request(`http://x/?halsduk=1&${q}`, { headers: { cookie } }));
    return { status: r.status, bild: Buffer.from(await r.arrayBuffer()), spara: r.headers.get("cache-control") };
  };
  /** Andelen av bilden som ligger nära färgen. Halsduken själv fyller en tiondel, resten är bakgrund. */
  const andel = async (bild: Buffer, hex: string) => {
    const { data, info } = await sharp(bild).resize(120).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let nara = 0;
    for (let i = 0; i < data.length; i += info.channels) if (rgb.every((v, j) => Math.abs(v - data[i + j]) < 40)) nara++;
    return nara / (data.length / info.channels);
  };
  // En klubb som bara finns i registret, med sitt eget märke.
  const k = await laggTillKlubb({ namn: "Registerlundens IF", land: "SE", farger: ["#7A1230", "#F2C230"] }, "elin", "manuell", undefined, "craft");
  await laggMarke(k.id, SKOLD, "image/svg+xml", { userId: "u1", ratt: true });
  await godkannKlubb(k.id, "elin");
  const med = await kund({ marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: true } });
  const [VINROTT, GRONT] = ["#7A1230", "#1E8A7A"];
  for (const q of [`klubb=${k.id}`, `kund=${med.id}`]) {
    const r = await rutan(q);
    assert.equal(r.status, 200, q);
    assert.ok((await andel(r.bild, VINROTT)) > 0.03, `${q}: i klubbens färger utan färgpaket`);
  }
  const paket = rensaPaket({ namn: "Provgarner", garner: [{ namn: "Provgrönt", kod: "P-1", hex: GRONT }, { namn: "Provvitt", kod: "P-2", hex: "#E8E4D8" }] });
  assert.ok(!("fel" in paket));
  assert.deepEqual(await sattVal("craft", { paket: (await sparaPaket("craft", paket, "u1"))!.id, niva: null }, "u1"), { ok: true });
  for (const q of [`klubb=${k.id}`, `kund=${med.id}`, ...((await pocClub("aik-friidrott")) ? ["klubb=aik-friidrott"] : [])]) {
    const r = await rutan(q);
    assert.equal(r.status, 200, q);
    assert.ok((await andel(r.bild, GRONT)) > 0.02, `${q}: i paketets garner`);
    assert.equal(await andel(r.bild, VINROTT), 0, `${q}: inte i klubbens färger`);
    assert.match(r.spara ?? "", /no-cache/, "byts paketet byts bilden");
  }
  await query("TRUNCATE halsduk_val, garnpaket CASCADE");
});

test("ett utkast går inte att öppna förrän det skickats, och länken går att stänga av", async () => {
  const f = await forslag(await kund(), false);
  const { token } = forslagslank(f.id);
  assert.equal(f.lage, "utkast");
  assert.equal(await oppnaForslag(token), null);
  const anrop = async (r: typeof pdfRoute) => (await r(new Request("http://x"), { params: Promise.resolve({ token }) })).status;
  assert.equal(await anrop(pdfRoute), 404);
  const ny = await andraForslag(f, { meddelande: "Hej!", varor: [f.varor![0].id, "finns-inte"], skicka: true });
  assert.deepEqual([ny.varor!.length, ny.lage, ny.meddelande], [1, "skickat", "Hej!"]);
  assert.equal((await andraForslag(ny, { varor: [] })).varor!.length, 1, "ett skickat förslag byter inte innehåll");
  assert.equal((await oppnaForslag(token))?.id, f.id);
  assert.ok((await forslagetsUnderlag(ny, AV, "lista")).klubbar[0].varor.every((v) => v.pris === null), "utelämnade priser går inte att få fram");
  await aterkallaForslag(f.id, true);
  assert.equal(await oppnaForslag(token), null);
  const bild = async (t: string) => (await bildRoute(new Request("http://x?w=240"), { params: Promise.resolve({ token: t, nr: "marke" }) })).status;
  assert.equal(await bild(token), 404);
  await aterkallaForslag(f.id, false);
  assert.equal((await oppnaForslag(token))?.id, f.id);
  assert.equal(await oppnaForslag(forslagsvisning(f.id)), null, "den inloggades bildlänk öppnar inte sidan");
});

test("kundens svar: rensas, hör till förslagets produkter, är begränsade och säger inget om vem som svarade", async () => {
  assert.equal(lasNyttSvar({ svar: "kanske" }), null);
  assert.equal(lasNyttSvar(null), null);
  const f = await andraForslag(await forslag(await kund()), { skicka: true });
  const { token } = forslagslank(f.id);
  const svara = async (kropp: unknown, t = token) => (await svarRoute(new Request("http://x", { method: "POST", headers: { "user-agent": "Provläsaren/1", "x-forwarded-for": "203.0.113.9" }, body: typeof kropp === "string" ? kropp : JSON.stringify(kropp) }), { params: Promise.resolve({ token: t }) })).status;
  assert.equal(await svara({ svar: "gillar" }, "påhittad"), 404);
  assert.equal(await svara("inte json"), 400);
  assert.equal(await svara("x".repeat(200_000)), 400);
  const vara = f.varor![0];
  assert.equal(await svara({ svar: "andra", kommentar: ` Större \u0007märke ${"x".repeat(3000)}`, varor: [{ id: vara.id, svar: "gillar", kommentar: "Fin" }, { id: "någon-annans", svar: "gillar" }, { id: vara.id }] }), 201);
  const [s] = (await svarPa([f.id], undefined)).get(f.id)!;
  assert.deepEqual([s.svar, s.kommentar.slice(0, 13), s.kommentar.length, s.sedd], ["andra", "Större märke ", 1500, false]);
  assert.deepEqual(s.varor.map((v) => [v.id, v.svar, v.kommentar]), [[vara.id, "gillar", "Fin"]]);
  const [rad] = await query("SELECT * FROM proposal_replies");
  const [h] = await query("SELECT * FROM design_events WHERE handelse = 'forslag_svar'");
  assert.doesNotMatch(JSON.stringify([rad, h]), /203\.0\.113|Provläsaren/);
  assert.doesNotMatch(JSON.stringify(h), /Större/, "kundens ord finns bara i svaret");
  // Räknaren i menyn följer rätten till förslaget.
  assert.deepEqual([await olastaSvar("craft", undefined), await olastaSvar("craft", insyn("saljare", "s1")), await olastaSvar("craft", insyn("saljare", "s2")), await olastaSvar("merch-mechanics", undefined)], [1, 1, 0, 0]);
  // Att Craft har öppnat svaret betyder inte att säljaren har läst det, och tvärtom.
  const saljaren = insyn("saljare", "s1");
  await markeraSedda(f.id, undefined);
  assert.deepEqual([await olastaSvar("craft", undefined), await olastaSvar("craft", saljaren)], [0, 1]);
  assert.deepEqual([(await svarPa([f.id], undefined)).get(f.id)![0].sedd, (await svarPa([f.id], saljaren)).get(f.id)![0].sedd], [true, false]);
  await markeraSedda(f.id, saljaren);
  assert.equal(await olastaSvar("craft", saljaren), 0);
  for (let i = 0; i < 5; i++) assert.equal(await svara({ svar: "gillar" }), 201);
  assert.equal(await svara({ svar: "gillar" }), 429, "sex i timmen");
  await query("UPDATE proposal_replies SET created_at = now() - interval '2 hours'");
  const nytt = lasNyttSvar({ svar: "gillar" })!;
  while ((await antal("proposal_replies")) < MAX_SVAR) {
    assert.deepEqual(await sparaSvar(f, nytt, []), { ok: true });
    await query("UPDATE proposal_replies SET created_at = now() - interval '2 hours'");
  }
  assert.deepEqual(await sparaSvar(f, nytt, []), { fel: "fler" });
});

test("många svar på en gång: gränsen håller också när de kommer samtidigt", async () => {
  const f = await andraForslag(await forslag(await kund()), { skicka: true });
  const nytt = lasNyttSvar({ svar: "gillar" })!;
  const svar = await Promise.all(Array.from({ length: 15 }, () => sparaSvar(f, nytt, [])));
  assert.equal(svar.filter((r) => "ok" in r).length, 6);
  assert.equal(await antal("proposal_replies"), 6);
  await taBortForslag(f.id);
  assert.deepEqual(await sparaSvar(f, nytt, []), { fel: "fler" }, "ett borttaget förslag tar inte emot svar");
});

test("en ny kund går att ta bort så länge inget förslag gäller den, och märket följer med", async () => {
  const k = await kund({ marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: true } });
  const f = await forslag(k);
  assert.deepEqual([(await hamtaNyKund(k.id, "craft"))?.forslag, await taBortNyKund(k.id, "craft")], [true, false]);
  await taBortForslag(f.id);
  assert.equal((await nyaKunder("craft", undefined))[0].forslag, false);
  assert.equal(await taBortNyKund(k.id, "merch-mechanics"), false, "ett annat bolag");
  assert.equal(await taBortNyKund(k.id, "craft"), true);
  assert.deepEqual([await antal("proposal_customers"), await antal("club_marks")], [0, 0]);
});

test("gick märket inte att lägga in första gången görs det nästa, och kollektionen är klar först när den finns", async () => {
  const k = await kund({ marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: true } });
  const f = await forslag(k);
  const { klubb } = await klubbTillKollektion(f, "d1");
  // Som om märket aldrig kom med: ett avbrott mellan klubben och märket.
  await query("DELETE FROM club_marks WHERE club_id = $1", [klubb]);
  assert.deepEqual(await klubbTillKollektion(f, "d1"), { klubb, ny: false });
  assert.equal((await query("SELECT 1 FROM club_marks WHERE club_id = $1", [klubb])).length, 1);
  await markeraKollektion(f.id, "d1");
  const lage = async () => { const x = (await hamtaForslag(f.id))!; return [Boolean(x.kollektionAt), x.kollektionKlar]; };
  assert.deepEqual(await lage(), [true, false], "bara påbörjad");
  const produkt = async (bolag: string, status: string) => {
    const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: bolag });
    await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ($1, $2, $3, 'F1', 'plagg', 'T-shirt', 299, '{}', $4)", [`cp-${bolag}-${status}`, d.id, klubb, status]);
  };
  await produkt("merch-mechanics", "publicerad");
  await produkt("craft", "utkast");
  assert.deepEqual(await lage(), [true, false]);
  await produkt("craft", "publicerad");
  assert.deepEqual(await lage(), [true, true]);
  assert.equal((await listaForslag({ companyId: "craft" }))[0].kollektionKlar, true);
});

test("plaggens färger följer med till flödet, och kontakten i ett förslag är säljaren", async () => {
  const [sku, annan] = SKUS();
  const r = await skapaMockupforslag("craft", { kund: await kund() }, { ...val(), farger: { [sku]: "#1C2A4A", [annan]: "#FFFFFF" } }, AV, false);
  assert.ok("forslag" in r, JSON.stringify(r));
  const f = (r as { forslag: Forslag }).forslag;
  const q = (x: Forslag) => new URL(`http://x${flodetsAdress(x, "provklubben")}`).searchParams.get("farg");
  assert.equal(q(f), `${sku}:1C2A4A,${annan}:FFFFFF`);
  assert.equal(q({ ...f, varor: f.varor!.filter((v) => v.sku === sku) }), `${sku}:1C2A4A`, "bara plaggen som är kvar");
  assert.equal(q({ ...f, val: { mallar: [], designer: [], skus: [] } }), null);
  await sparaUppgifter("craft", { kontakt: "Crafts kundtjänst", epost: "order@exempel.se", telefon: "", leveranstid: "", leveranstidDe: "", villkorDe: "" }, "u1");
  assert.equal((await forslagetsUnderlag(f, AV)).bestallning.sv.kontakt.namn, AV.namn);
  assert.equal((await forslagetsUnderlag({ ...f, epost: "" }, AV)).bestallning.sv.kontakt.namn, "Crafts kundtjänst", "ett äldre förslag har ingen adress");
  await query("TRUNCATE sales_settings");
});

test("kunden säger ja: en klubb i registret som väntar på granskning, en enda gång, och sedan flödet med samma val", async () => {
  const k = await kund({ marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: true } });
  const f = await forslag(k);
  const [a, b] = await Promise.all([klubbTillKollektion(f, "d1"), klubbTillKollektion(f, "d1")]);
  assert.equal(a.klubb, b.klubb);
  assert.deepEqual([a.ny, b.ny].sort(), [false, true]);
  const rader = await query<{ name: string; status: string; company_id: string }>("SELECT name, status, company_id FROM club_registry");
  assert.equal(rader.length, 1);
  assert.deepEqual([rader[0].name, rader[0].company_id], [k.namn, "craft"]);
  assert.equal((await query("SELECT 1 FROM club_marks WHERE club_id = $1", [a.klubb])).length, 1, "märket följer med");
  assert.match(await nastaSteg(f, a.klubb), /^\/newwave\/craft\/register\?/, "granskas i registret först");
  await godkannKlubb(a.klubb, "d1");
  glomProfiler();
  const adress = await nastaSteg(f, a.klubb);
  assert.equal(adress, flodetsAdress(f, a.klubb));
  const q = new URL(`http://x${adress}`).searchParams;
  assert.deepEqual([q.get("mall"), q.get("klubbar"), q.get("produkter")], ["kapsel", a.klubb, [...new Set(f.varor!.map((v) => v.sku))].join(",")]);
  assert.equal(await antal("club_products"), 0, "inget publiceras");
});

test("en klubb ur registret utan produkter får ett förslag på samma sätt", async () => {
  const k = await laggTillKlubb({ namn: "Provstads IF", land: "SE", farger: ["#1B4F9C", "#FFFFFF"] }, "elin", "manuell", undefined, "craft");
  await assert.rejects(skapaMockupforslag("craft", { klubb: "finns-inte" }, val(), AV, false), /registret/);
  await godkannKlubb(k.id, "elin");
  const r = await skapaMockupforslag("craft", { klubb: k.id }, val(), AV, false);
  assert.ok("forslag" in r);
  const f = (r as { forslag: Forslag }).forslag;
  assert.deepEqual([f.clubId, f.clubName, f.nyKund], [k.id, "Provstads IF", null]);
  assert.deepEqual([farForslag(f, insyn("saljare", "s2", [k.id])), farForslag(f, insyn("saljare", "s2", []))], [true, false]);
  assert.deepEqual(await klubbTillKollektion(f, "d1"), { klubb: k.id, ny: false });
});

test("en tysk kund får förslaget på tyska och utan kronor", async () => {
  const f = await andraForslag(await forslag(await kund({ land: "DE", namn: "SV Beispielstadt" })), { meddelande: "Guten Tag", skicka: true });
  const u = await forslagetsUnderlag(f, AV);
  assert.equal(u.sprak, "de");
  assert.ok(u.klubbar[0].varor.every((v) => v.pris === null), "prislistan räknas inte om till euro");
  const t = text((await innehallet(await dokumentUrForslag("craft", f.id, "presentation", AV))).ytor).replace(/https?:\/\/\S+/g, "");
  assert.match(t, /Vorschlag für SV Beispielstadt/);
  assert.doesNotMatch(t, /\b(och|eller|Storlekar|Tryck|Färg|Beställ|kr|moms|Produkterna|Förslag|Bröstet|Direkttryck)\b/);
});

test("routerna: rollen, bolaget och den egna klubben prövas", async () => {
  const form = () => {
    const d = new FormData();
    for (const [n, v] of [["namn", "Provkunden"], ["typ", "foretag"], ["land", "SE"], ["farger", "#112233"]]) d.set(n, v);
    return d;
  };
  const skapa = async (cookie: string, d = form()) => nyKundRoute(new Request("http://x/", { method: "POST", headers: { cookie }, body: d }));
  for (const roll of ["klubb", "lasare"] as const) assert.equal((await skapa(await inloggadSom(roll))).status, 403, roll);
  assert.equal((await skapa("")).status, 401);
  const saljaren = await inloggadSom("saljare", "craft", ["aik"]);
  const svar = await skapa(saljaren);
  assert.equal(svar.status, 201);
  const { id } = (await svar.json()) as { id: string };
  const utanRatt = form();
  utanRatt.set("fil", new File([new Uint8Array(SKOLD)], "marke.svg", { type: "image/svg+xml" }));
  assert.equal((await skapa(saljaren, utanRatt)).status, 400, "märket kräver bekräftad rätt");
  const okand = form();
  okand.set("typ", "bank");
  assert.equal((await skapa(saljaren, okand)).status, 400);
  // Bilderna i valet av design: bara för egna kunder och klubbar.
  const bild = async (cookie: string, q: string) => (await valbild(new Request(`http://x/?${q}`, { headers: { cookie } }))).status;
  assert.equal(await bild(saljaren, `mall=kapsel&kund=${id}`), 200);
  assert.equal(await bild(await inloggadSom("saljare", "merch-mechanics", ["aik"]), `mall=kapsel&kund=${id}`), 404);
  assert.equal(await bild(await inloggadSom("partner", "craft", ["aik"]), `mall=kapsel&kund=${id}`), 404, "en annan säljares kund");
  assert.equal(await bild(saljaren, "mall=kapsel&klubb=hammarby"), 404, "inte säljarens klubb");
  assert.equal(await bild("", `mall=kapsel&kund=${id}`), 401);
  const annans = await insertDesign({ name: "Annans", source: { type: "ordmall", template: "kapsel" }, companyId: "merch-mechanics" });
  assert.equal(await bild(saljaren, `design=${annans.id}&kund=${id}`), 404);
});

test("gallringen: kundens ord och bortglömda kunder tas bort efter tiden, svaret står kvar", async () => {
  const [gammal, ny] = [await kund({ marke: { bytes: SKOLD, typ: "image/svg+xml", ratt: true } }), await kund({ namn: "Nya kunden" })];
  const medForslag = await kund({ namn: "Kunden med förslag" });
  const f = await andraForslag(await forslag(medForslag), { skicka: true });
  const vara = { id: f.varor![0].id, titel: "T-shirt" };
  await sparaSvar(f, lasNyttSvar({ svar: "andra", kommentar: "Ring Kalle på 070", varor: [{ id: vara.id, svar: "gillar", kommentar: "Till Lisa" }] })!, [vara]);
  assert.equal(await gallraForslag(12, null), 0);
  await query("UPDATE proposal_replies SET created_at = now() - interval '13 months'");
  await query("UPDATE proposal_customers SET created_at = now() - interval '13 months' WHERE id <> $1", [ny.id]);
  assert.equal(await gallraForslag(12, "merch-mechanics"), 0, "bara det egna bolagets");
  assert.equal((await purgeExpired({ dryRun: true, months: 12 })).forslag, 2);
  assert.equal(await antal("proposal_customers"), 3);
  assert.equal((await purgeExpired({ months: 12 })).forslag, 2);
  const [s] = (await svarPa([f.id], undefined)).get(f.id)!;
  assert.deepEqual([s.svar, s.kommentar, s.varor], ["andra", "", [{ id: vara.id, titel: "T-shirt", svar: "gillar", kommentar: "" }]]);
  assert.deepEqual([await hamtaNyKund(gammal.id, "craft"), await antal("club_marks")], [null, 0]);
  assert.ok((await hamtaNyKund(ny.id, "craft")) && (await hamtaNyKund(medForslag.id, "craft")), "en ny kund och en med förslag står kvar");
  assert.equal((await purgeExpired({ months: 12 })).forslag, undefined);
});

test("ett förslag ur klubbens sortiment fungerar som förut, och försvinner med sitt material", async () => {
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, spec, status) VALUES ('cp-f1', $1, 'aik', 'F1', 'plagg', 'T-shirt', 299, '{}', 'publicerad')", [d.id]);
  const f = await skapaForslag({ companyId: "craft", clubId: "aik", skapadAv: "s1", saljare: "S", rubrik: "R", produkter: ["cp-f1"] });
  assert.deepEqual([f.lage, f.varor, f.aterkallad], ["skickat", null, false]);
  assert.equal((await oppnaForslag(forslagslank(f.id).token))?.id, f.id, "går att öppna direkt");
  const p = await dokumentUrForslag("craft", f.id, "presentation", AV);
  assert.deepEqual((await innehallet(p)).underlag.klubbar[0].varor.map((v) => v.id), ["cp-f1"]);
  await taBortForslag(f.id);
  assert.deepEqual([await hamtaForslag(f.id), await antal("sales_docs")], [null, 0]);
});
