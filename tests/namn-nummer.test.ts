import "./hjalp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { GET as LAGE, PUT } from "@/app/api/v1/craft/designs/[id]/namn/route";
import { GET as BILD } from "@/app/api/v1/namn/bild/route";
import { namnfalten, provaInstallning } from "@/lib/namn/installning";
import { kanalensFlode } from "@/lib/koppling/flode";
import { skapaKanal } from "@/lib/koppling/kanaler";
import { hojderPaYtan, lasLista, type NamnNummer, rensaNamnNummer, standardY } from "@/lib/namn/regler";
import { ritaTrycktext, tryckfargen, valbaraYtor, ytan } from "@/lib/namn/tryck";
import { produktensNamnval, provaNamn, sparaNamnval } from "@/lib/namn/val";
import { nwgBaser, nwgNr } from "@/lib/nwg/bas";
import { pdfSida } from "@/lib/nwg/pdf";
import { clubProductDrafts, godkandaUtkast, jobFiles, pocClub } from "@/lib/poc/build";
import { baseProduct, pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { hubOrderFiles } from "@/lib/poc/hub/files";
import { createOrder, PocError } from "@/lib/poc/orders";
import { purgeCustomer } from "@/lib/poc/privacy";
import { getOrderView, insertDesign, listClubProducts, setClubProducts, upsertClubProducts } from "@/lib/poc/store";
import type { ClubProduct, NewOrder } from "@/lib/poc/types";
import { innehallet, skapaDokument } from "@/lib/salj/dokument";
import type { Dokumentslag } from "@/lib/salj/sidor";
import { saljTexter } from "@/lib/salj/texter";
import { inloggadSom } from "./konton";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Namn och nummer på tryckta plagg (krav U1 2): reglerna, trycket, ordern, filerna per person och vem som får vad. */

// PDF:erna ritas av playwright-core, som laddas med Nodes egen require: genom jiti går dess inre moduler inte att länka.
createRequire(import.meta.url)("playwright-core");
process.env.NWG_GRANSKA = "0";
const KLUBB = "aik-friidrott";
const KUND = { name: "Kim", email: "kim@exempel.se" };
const VAL: NamnNummer = { namn: { yta: "rygg-hel", typsnitt: "graduate", farg: "auto", hojdCm: 5 }, nummer: { yta: "rygg-hel", typsnitt: "graduate", farg: "auto", hojdCm: 16 } };

before(testdatabas);
beforeEach(async () => {
  await query("TRUNCATE designs, club_products, orders, order_lines, production_jobs, order_events, hub_outbox, kanaler, design_events CASCADE");
  await tomKonton();
});
after(async () => {
  await new Promise((r) => setTimeout(r, 1500));
  await stang();
});

/** En t-shirt med rygg i en färg som har foto bakifrån, publicerad med pris. */
async function plagget(companyId = "craft"): Promise<ClubProduct | null> {
  if (!nwgBaser().length || !(await pocClub(KLUBB))) return null;
  const d = await insertDesign({ name: "Kapsel", source: { type: "ordmall", template: "kapsel" }, companyId });
  for (const p of pocCatalog().filter((x) => x.kind === "plagg")) {
    const base = baseProduct(p);
    if (!base || !nwgBaser().some(({ bas }) => bas.id === base.id) || !valbaraYtor(nwgNr(base.id)).some((y) => y.id === "rygg-hel")) continue;
    const { ok } = godkandaUtkast(await clubProductDrafts(d, [KLUBB], [p.sku]));
    if (!ok.length) continue;
    const [q] = await upsertClubProducts([{ ...ok[0], status: "publicerad" }]);
    const k = await provaInstallning(d.id, p.sku, VAL, companyId);
    if ("fel" in k) continue;
    await setClubProducts({ ids: [q.id], bolag: companyId }, { priceSek: 299, customPrice: true });
    return (await listClubProducts({ ids: [q.id], bolag: null }))[0];
  }
  return null;
}
const slaPa = (p: ClubProduct, val: NamnNummer | null = VAL, clubId?: string) => sparaNamnval({ designId: p.designId, sku: p.sku, clubId, val, bolag: "craft", vem: "test" });

test("reglerna: versaler, bara bokstäver, högst 20 tecken, en eller två siffror, och tomt är inget namn", () => {
  const v = { namn: VAL.namn, nummer: VAL.nummer };
  assert.deepEqual(rensaNamnNummer({ namn: "  Andersson   Ek ", nummer: " 7 " }, v), { namn: "ANDERSSON EK", nummer: "7" });
  assert.deepEqual(rensaNamnNummer({ namn: "O’Neill" }, v), { namn: "O'NEILL" });
  assert.deepEqual(rensaNamnNummer({ namn: "von Post" }, { ...v, somSkrivet: true }), { namn: "von Post" });
  assert.deepEqual(rensaNamnNummer({ nummer: "10" }, v), { namn: "", nummer: "10" });
  assert.equal(rensaNamnNummer({ namn: " ", nummer: "" }, v), null);
  assert.equal(rensaNamnNummer(null, v), null);
  const fel = (p: object, val: Parameters<typeof rensaNamnNummer>[1] = v) => (rensaNamnNummer(p, val) as { fel: string }).fel;
  assert.match(fel({ namn: "A".repeat(21) }), /Högst 20/);
  assert.match(fel({ namn: "ELLA<3" }), /bokstäver/);
  assert.match(fel({ namn: "Ella", nummer: "123" }), /två siffror/);
  assert.match(fel({ namn: "Ella", nummer: "7" }, { namn: VAL.namn }), /inget nummer/);
  assert.match(fel({ namn: "Ella" }, { nummer: VAL.nummer }), /inget namn/);
});

test("lagets lista: med och utan rubriker, tabbar, semikolon och kommatecken, och felen per rad", () => {
  const S = ["S", "M", "L", "XL"];
  const utan = (r: ReturnType<typeof lasLista>) => r.map(({ size, namn, nummer, qty, fel }) => [size, namn, nummer, qty, ...(fel ? [fel] : [])]);
  assert.deepEqual(utan(lasLista("Namn\tNr\tStorlek\nAndersson\t10\tm\nEk Berg\t\tXL", S)), [["M", "Andersson", "10", 1], ["XL", "Ek Berg", "", 1]]);
  assert.deepEqual(utan(lasLista("\uFEFFStorlek;Namn;Nummer;Antal\r\nS;Lind;4;2\r\n\r\nXXL;Öst;5;1\r\n", S)), [["S", "Lind", "4", 2], ["XXL", "Öst", "5", 1, "Storleken XXL finns inte"]]);
  assert.deepEqual(utan(lasLista("M;Andersson;10\n7;Lind;L\nEk;S", S)), [["M", "Andersson", "10", 1], ["L", "Lind", "7", 1], ["S", "Ek", "", 1]]);
  assert.deepEqual(utan(lasLista("10 Andersson M\n#7 Åsa Lind XL\nBerg", S)), [["M", "Andersson", "10", 1], ["XL", "Åsa Lind", "7", 1], ["", "Berg", "", 1, "Storlek saknas"]]);
  // Skiljetecknet inom citattecken hör till namnet, och två citattecken är ett.
  assert.deepEqual(utan(lasLista('"Namn","Nr","Storlek"\n"Ek, Per","10","M"\n"Sara ""Sessan"" Lind",,"L"', S)), [["M", "Ek, Per", "10", 1], ["L", 'Sara "Sessan" Lind', "", 1]]);
  assert.deepEqual(lasLista("  \n ", S), []);
});

test("storlekarna som ryms: namn, nummer eller båda går att slå på direkt på varje yta, tillsammans när ytan räcker", async (t) => {
  const plagg = nwgBaser().map(({ plagg: p }) => p.nr);
  if (!plagg.length) return t.skip("New Waves sortiment finns inte här");
  assert.deepEqual(hojderPaYtan(30, { namn: 5, nummer: 18 }), { namn: 5, nummer: 18 });
  assert.equal(hojderPaYtan(6, { namn: 5, nummer: 18 }), null);
  const sedda = new Set<string>();
  let tillsammans = 0;
  for (const nr of plagg)
    for (const y of valbaraYtor(nr)) {
      if (sedda.has(`${y.id} ${y.hojdCm}`)) continue;
      sedda.add(`${y.id} ${y.hojdCm}`);
      for (const vill of [{ namn: 5 }, { nummer: 18 }, { namn: 5, nummer: 18 }]) {
        const h = hojderPaYtan(y.hojdCm, vill);
        if (!h) continue;
        if (h.namn && h.nummer) tillsammans++;
        const delar = (["namn", "nummer"] as const).flatMap((vad) => (h[vad] ? [{ vad, typsnitt: "anton", farg: "#111111", hojdCm: h[vad]! }] : []));
        // En yta som är lägre än minsta storleken på ett nummer är inget att slå på numret i.
        if (delar.some((d) => d.hojdCm > y.hojdCm)) continue;
        const r = await ritaTrycktext(nr, { yta: y.id, x: 0, y: standardY(y.id), delar }, { namn: h.namn ? "ANDERSSON" : "", ...(h.nummer ? { nummer: "10" } : {}) });
        assert.ok(r && !("fel" in r), `${nr} ${y.id} ${y.hojdCm} cm ${JSON.stringify(h)}: ${JSON.stringify(r)}`);
      }
    }
  assert.ok(tillsammans >= 2);
});

test("trycket: vektor i rätt storlek, samma höjd för alla namn, och ett långt namn krymper till ytan", async (t) => {
  const nr = nwgBaser().map(({ plagg }) => plagg.nr).find((n) => valbaraYtor(n).some((y) => y.id === "rygg-hel"));
  if (!nr) return t.skip("New Waves sortiment finns inte här");
  const yta = valbaraYtor(nr).find((y) => y.id === "rygg-hel")!;
  const tr = { yta: "rygg-hel", x: 0, y: -1, delar: [{ vad: "namn" as const, typsnitt: "graduate", farg: "#FFFFFF", hojdCm: 5 }, { vad: "nummer" as const, typsnitt: "graduate", farg: "#FFFFFF", hojdCm: 16 }] };
  const rita = async (namn: string, nummer?: string) => {
    const r = await ritaTrycktext(nr, tr, { namn, ...(nummer ? { nummer } : {}) });
    assert.ok(r && !("fel" in r), JSON.stringify(r));
    return r;
  };
  const kort = await rita("EK");
  assert.ok(Math.abs(kort.hojdMm - 50) < 2, `versalhöjden är ${kort.hojdMm} mm`);
  assert.match(kort.svg, /^<svg[^>]*viewBox="[^"]+" width="[\d.]+" height="[\d.]+"><path fill="#FFFFFF"/);
  // Numret sitter på samma plats vare sig namnet är långt, kort eller tomt.
  const [a, b, c] = [await rita("EK", "10"), await rita("ANDERSSON-LINDQVIST", "10"), await rita("", "10")];
  const nederkant = (r: typeof a) => Math.round((r.ruta.y + r.ruta.h) * 1000);
  assert.deepEqual([nederkant(b), nederkant(c)], [nederkant(a), nederkant(a)]);
  assert.ok(b.breddMm <= yta.breddCm * 10 + 0.1);
  const z = ytan(nr, "rygg-hel")!;
  for (const r of [a, b, c, await rita("ÅÄÖ", "8")]) assert.ok(r.ruta.x >= z.x - 1e-3 && r.ruta.y >= z.y - 1e-3 && r.ruta.x + r.ruta.w <= z.x + z.w + 1e-3 && r.ruta.y + r.ruta.h <= z.y + z.h + 1e-3, "trycket går utanför ytan");
  const stort = await ritaTrycktext(nr, { ...tr, delar: tr.delar.map((d) => ({ ...d, hojdCm: d.vad === "namn" ? 12 : 30 })) }, { namn: "EK", nummer: "1" });
  assert.match((stort as { fel: string }).fel, /mindre storlek/);
});

test("färgen: klubbens när den syns på plagget, annars vitt eller svart", () => {
  assert.deepEqual(tryckfargen("auto", "#111111", ["#FFD400", "#000000"]), { hex: "#FFFFFF", bytt: false });
  assert.deepEqual(tryckfargen("klubb1", "#111111", ["#FFD400", "#000000"]), { hex: "#FFD400", bytt: false });
  assert.deepEqual(tryckfargen("klubb1", "#FFFFFF", ["#FFD400", "#000000"]), { hex: "#111111", bytt: true });
  assert.equal(tryckfargen("klubb3", "#FFFFFF", ["#FFD400", "#000000"]).hex, "#111111");
});

test("tillvalet: av från början, för alla klubbar, eget eller avstängt för en klubb, och utanför specifikationen", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  const finger = () => query<{ f: string }>("SELECT md5(spec::text) AS f FROM club_products WHERE id = $1", [p.id]).then((r) => r[0].f);
  const fore = await finger();
  assert.equal(await produktensNamnval(p), null);
  assert.equal((await provaNamn(p, { namn: "Ek" }, "craft"))?.ok, false);
  await slaPa(p);
  assert.deepEqual(await produktensNamnval(p), VAL);
  assert.equal(await finger(), fore, "specifikationen ändras inte, så underlaget till New Wave är detsamma");
  assert.deepEqual([...(await namnfalten([p], () => "craft")).values()], [{ namn: true, nummer: true }]);
  await slaPa(p, null, KLUBB);
  assert.equal(await produktensNamnval(p), null);
  await slaPa(p, { nummer: VAL.nummer }, KLUBB);
  assert.deepEqual(await produktensNamnval(p), { nummer: VAL.nummer });
});

test("sidan väntar inte på en prövning som tar tid, och svaret finns till nästa gång", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  // Ett typsnitt som inget annat prov har läst in än: det tar längre tid än sidan väntar.
  await slaPa(p, { nummer: { ...VAL.nummer!, typsnitt: "knewave", hojdCm: 13.5 } });
  assert.equal((await namnfalten([p], () => "craft", 0)).size, 0);
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual([...(await namnfalten([p], () => "craft", 0)).values()], [{ namn: false, nummer: true }]);
});

test("produktflödet: tillvalet syns, och produkten räknas som ändrad när det ändras", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  const { kanal } = await skapaKanal("craft", "flode", { namn: "Shoppen", alla: true }, "Elin");
  const flodet = async () => (await kanalensFlode(kanal, "https://exempel.se")).products.find((x) => x.id === p.id)!;
  const fore = await flodet();
  assert.deepEqual([fore.personalizable, fore.personalization], [false, undefined]);
  await new Promise((r) => setTimeout(r, 20));
  const url = `http://localhost/api/v1/craft/designs/${p.designId}/namn`;
  const put = async (val: NamnNummer | null) => PUT(new Request(url, { method: "PUT", headers: { cookie: await inloggadSom("admin"), "content-type": "application/json" }, body: JSON.stringify({ sku: p.sku, val }) }), { params: Promise.resolve({ id: p.designId }) });
  assert.equal((await put(VAL)).status, 200);
  const pa = await flodet();
  assert.deepEqual([pa.personalizable, pa.personalization], [true, { name: true, number: true }]);
  assert.ok(pa.updatedAt > fore.updatedAt, `${fore.updatedAt} → ${pa.updatedAt}`);
  await query("TRUNCATE users CASCADE");
  assert.equal((await put(null)).status, 200);
  const av = await flodet();
  assert.equal(av.personalizable, false);
  assert.ok(av.updatedAt > pa.updatedAt);
});

test("tecken som typsnittet saknar, och en yta som klubbens tryck ligger i, nekas", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  await slaPa(p);
  const r = await provaNamn(p, { namn: "Ωmega" }, "craft");
  assert.ok(r && !r.ok && /saknar Ω/.test(r.fel), JSON.stringify(r));
  const zon = (p.spec as { print: { zone: string } }).print.zone;
  const over = await provaInstallning(p.designId, p.sku, { nummer: { yta: zon as "brost", typsnitt: "graduate", farg: "auto", hojdCm: 4 } }, "craft");
  assert.ok("fel" in over && /klubbens tryck|ytan/i.test(over.fel), JSON.stringify(over));
});

test("ordern: namnen prövas, fryses och ger en tryckfil per person och ett blad med vem som får vad", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  const storlek = pocCatalog().find((x) => x.sku === p.sku)!.sizes[0];
  const order = (rader: { namn?: string; nummer?: string }[], ref = "N-1"): NewOrder => ({ clubId: KLUBB, externalRef: ref, customer: KUND, lines: rader.map((personlig) => ({ clubProductId: p.id, size: storlek, qty: 1, personlig })) });
  // Utan tillvalet nekas namnet, och tomma fält är ett plagg utan namn.
  await assert.rejects(createOrder(order([{ namn: "Ek" }], "N-0")), (e: PocError) => e.status === 400 && /personifiera/.test(e.issues?.[0].message ?? ""));
  assert.equal((await createOrder(order([{ namn: "" }], "N-0"))).order.lines[0].personlig, undefined);
  await slaPa(p);
  await assert.rejects(createOrder(order([{ namn: "Ek" }, { namn: "Ωmega" }])), (e: PocError) => e.status === 400 && e.message === "Namnet går inte att trycka" && e.issues?.[0].path === "lines.1.personlig");

  const { order: o } = await createOrder(order([{ namn: "Andersson", nummer: "10" }, { namn: "Öst" }, { nummer: "7" }, {}]));
  assert.deepEqual(o.lines.map((l) => [l.personlig?.namn, l.personlig?.nummer]), [["ANDERSSON", "10"], ["ÖST", undefined], ["", "7"], [undefined, undefined]]);
  assert.equal(o.lines[0].personlig?.tryck?.[0].delar.length, 2);
  // Tillvalet ändras efteråt: ordern trycks ändå som den lades.
  await slaPa(p, { namn: { ...VAL.namn!, hojdCm: 3, typsnitt: "anton" } });

  const filer = await jobFiles({ id: "job-prov", orderNumber: o.number, producer: "tryckeri", lineIds: [], createdAt: o.createdAt }, o.lines, [p]);
  const namn = filer.filter((f) => f.name.startsWith("namn-"));
  assert.deepEqual(namn.map((f) => f.name), [`namn-01-andersson-10-${storlek.toLowerCase()}-rygg-hel.pdf`, `namn-02-ost-${storlek.toLowerCase()}-rygg-hel.pdf`, `namn-03-7-${storlek.toLowerCase()}-rygg-hel.pdf`]);
  const [forsta, andra] = namn.map((f) => pdfSida(f.data));
  assert.equal(forsta.sidor, 1);
  assert.ok(forsta.hojdMm > 200 && forsta.hojdMm < 260, `${forsta.hojdMm} mm`);
  assert.ok(andra.hojdMm > 50 && andra.hojdMm < 75, `${andra.hojdMm} mm`);
  assert.equal(filer.filter((f) => f.name === "namnlista.pdf").length, 1);
  // Klubbens eget tryck byggs en gång, inte en gång per person.
  assert.equal(new Set(filer.filter((f) => /^\d\d-/.test(f.name)).map((f) => f.name.slice(0, 2))).size, 1);
  const arbetsorder = filer[0].data.toString();
  assert.match(arbetsorder, /ANDERSSON 10/);
  assert.match(arbetsorder, /namnlista\.pdf/);
  assert.equal(filer[0].fel, undefined);

  // Hubben får varje persons fil på personens rad.
  const { byLine, missing } = await hubOrderFiles(o);
  assert.deepEqual(missing, []);
  const for0 = byLine.get(o.lines[0].id)!.map((f) => f.name);
  assert.ok(for0.includes(namn[0].name) && for0.includes("namnlista.pdf") && !for0.includes(namn[1].name));
  assert.ok(!byLine.get(o.lines[3].id)!.some((f) => f.name.startsWith("namn")));
});

test("samma ordernummer: samma namn är samma order, ett ändrat namn eller nummer ger 409", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  await slaPa(p);
  const size = pocCatalog().find((x) => x.sku === p.sku)!.sizes[0];
  const order = (personlig?: { namn?: string; nummer?: string }): NewOrder => ({ clubId: KLUBB, externalRef: "N-2", customer: KUND, lines: [{ clubProductId: p.id, size, qty: 1, ...(personlig ? { personlig } : {}) }] });
  const forsta = await createOrder(order({ namn: "Andersson-Lindqvist", nummer: "10" }));
  const igen = await createOrder(order({ namn: " andersson-lindqvist ", nummer: "10" }));
  assert.deepEqual([igen.existing, igen.order.id], [true, forsta.order.id]);
  for (const andrad of [order({ namn: "Andersson", nummer: "10" }), order({ namn: "Andersson-Lindqvist", nummer: "11" }), order({ nummer: "10" }), order()])
    await assert.rejects(createOrder(andrad), (e: PocError) => e.status === 409 && /annat namn eller nummer/.test(e.message) && /Ordern har ANDERSSON-LINDQVIST 10/.test(e.issues?.[0].message ?? ""));
  // Tas kundens uppgifter bort försvinner också namnet, och samma beställning är ändå samma order.
  await query("UPDATE orders SET status = 'skickad' WHERE id = $1", [forsta.order.id]);
  assert.equal((await purgeCustomer(KUND.email)).orders, 1);
  assert.equal((await getOrderView(forsta.order.id, null))?.lines[0].personlig, undefined);
  const sen = await createOrder(order({ namn: "Andersson-Lindqvist", nummer: "10" }));
  assert.deepEqual([sen.existing, sen.order.id], [true, forsta.order.id]);
});

test("säljmaterialet säger att plagget går att få med namn och nummer, på klubbens språk, och bara när tillvalet är påslaget", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  await query("TRUNCATE sales_docs, sales_links CASCADE");
  const AV = { userId: "s1", namn: "Sara Säljare", epost: "sara@exempel.se" };
  /** Raderna på sidorna som är med i materialet. */
  const rader = async (slag: Dokumentslag) => {
    const d = await skapaDokument({ companyId: "craft", slag, klubbar: [{ id: KLUBB, produkter: [p.id] }], pris: "inga", av: AV });
    const stycken = (await innehallet(d)).ytor.flatMap((y) => y.delar.flatMap((x) => (x.t === "text" ? x.stycken.map((s) => s.t) : [])));
    return stycken.filter((s) => /^(Med|Mit) (namn|nummer|Name|Nummer)/.test(s));
  };
  for (const slag of ["blad", "presentation"] as const) assert.deepEqual(await rader(slag), [], `${slag}: tillvalet är inte påslaget`);
  await slaPa(p);
  for (const slag of ["blad", "presentation", "katalog"] as const) assert.deepEqual(await rader(slag), ["Med namn och nummer"], slag);
  // De åtta första produkterna får egna sidor i presentationen: den nionde har sina uppgifter i tabellen.
  const [{ mockup_url: bild }] = await query<{ mockup_url: string }>("SELECT mockup_url FROM club_products WHERE id = $1", [p.id]);
  const fler = Array.from({ length: 8 }, (_, i) => `cp-utan-${i}`);
  for (const id of fler) await query("INSERT INTO club_products (id, design_id, club_id, sku, kind, title, price_sek, mockup_url, spec, status) VALUES ($1, $2, $3, $1, 'plagg', $1, 299, $4, '{}', 'publicerad')", [id, p.designId, KLUBB, bild]);
  const tabellen = async (produkter: string[]) => {
    const d = await skapaDokument({ companyId: "craft", slag: "presentation", klubbar: [{ id: KLUBB, produkter }], pris: "inga", av: AV });
    return (await innehallet(d)).ytor.flatMap((y) => y.delar.flatMap((x) => (x.t === "tabell" ? [x.huvud, ...x.rader] : []))).map((r) => r.slice(5));
  };
  assert.deepEqual(await tabellen([...fler, p.id]), [["Tillval"], ...fler.map(() => ["–"]), ["Med namn och nummer"]]);
  assert.deepEqual(await tabellen(fler), Array.from({ length: 9 }, () => []), "utan tillval finns ingen kolumn");
  await slaPa(p, { nummer: VAL.nummer });
  assert.deepEqual(await rader("blad"), ["Med nummer"]);
  await slaPa(p, null);
  assert.deepEqual(await rader("blad"), [], "avslaget igen");
  assert.deepEqual([{ namn: true, nummer: true }, { namn: true, nummer: false }, { namn: false, nummer: true }].map(saljTexter("de").medNamn), ["Mit Name und Nummer", "Mit Name", "Mit Nummer"]);
});

test("åtkomsten: rätt bolag och roll får ställa in, och bilden visas bara för den som får se produkten", async (t) => {
  const p = await plagget();
  if (!p) return t.skip("New Waves sortiment eller klubben finns inte här");
  const ctx = { params: Promise.resolve({ id: p.designId }) };
  const url = `http://localhost/api/v1/craft/designs/${p.designId}/namn`;
  const put = async (cookie: string, body: object) => PUT(new Request(url, { method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }), ctx);
  const kropp = { sku: p.sku, val: VAL };
  assert.equal((await put("", kropp)).status, 401);
  const [admin, designer, saljare, fel, klubb] = [await inloggadSom("admin"), await inloggadSom("designer"), await inloggadSom("saljare", "craft", [KLUBB]), await inloggadSom("admin", "merch-mechanics"), await inloggadSom("klubb", "craft", [KLUBB])];
  assert.equal((await put(designer, kropp)).status, 403, "produkten ligger i en shop: det kräver rätten att publicera");
  assert.ok([401, 403].includes((await put(saljare, kropp)).status));
  assert.equal((await put(fel, kropp)).status, 404);
  assert.equal((await put(admin, { sku: p.sku, val: { ...VAL, namn: { ...VAL.namn, typsnitt: "fil:0123456789abcdef" } } })).status, 422);
  assert.equal((await put(admin, { sku: p.sku, val: { ...VAL, nummer: { ...VAL.nummer, hojdCm: 99 } } })).status, 400);
  const svar = await put(admin, kropp);
  assert.equal(svar.status, 200);
  const lage = (await svar.json()) as { plagg: { sku: string; klubbar: unknown[] }[]; val: unknown[]; provning: { provade: number; problem: unknown[] } };
  assert.deepEqual([lage.plagg[0].sku, lage.plagg[0].klubbar.length, lage.val.length, lage.provning.provade, lage.provning.problem.length], [p.sku, 1, 1, 1, 0]);
  assert.equal((await query("SELECT 1 FROM design_events WHERE handelse = 'namn_nummer'")).length, 1);
  assert.equal((await LAGE(new Request(url, { headers: { cookie: designer } }), ctx)).status, 200);
  assert.equal((await LAGE(new Request(url, { headers: { cookie: fel } }), ctx)).status, 404);

  const bild = (cookie: string, q: string) => BILD(new Request(`http://localhost/api/v1/namn/bild?cp=${p.id}&${q}`, { headers: { cookie } }));
  const r = await bild(klubb, "namn=Andersson&nummer=10");
  assert.equal(r.status, 200);
  const med = Buffer.from(await r.arrayBuffer());
  assert.equal((await sharp(med).metadata()).width, 720);
  const annan = Buffer.from(await (await bild(klubb, "namn=Ek&nummer=4")).arrayBuffer());
  assert.notEqual(createHash("md5").update(med).digest("hex"), createHash("md5").update(annan).digest("hex"));
  assert.equal((await bild(klubb, "namn=Andersson123")).status, 400);
  assert.equal((await bild(fel, "namn=Ek")).status, 404);
});
