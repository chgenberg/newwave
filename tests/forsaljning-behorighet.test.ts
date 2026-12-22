import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import { GET as portalfilen } from "@/app/api/v1/b2b/forsaljning/excel/route";
import { GET as bestallningarna } from "@/app/api/v1/b2b/ordrar/excel/route";
import { GET as oversiktfilen } from "@/app/api/v1/craft/oversikt/excel/route";
import { DELETE as angra } from "@/app/api/v1/craft/oversikt/inlasning/[id]/route";
import { PATCH as andraKalla } from "@/app/api/v1/craft/oversikt/inlasning/kallor/[id]/route";
import { POST as nyKalla } from "@/app/api/v1/craft/oversikt/inlasning/kallor/route";
import { GET as sokPar, POST as sattPar } from "@/app/api/v1/craft/oversikt/inlasning/par/route";
import { POST as lasIn } from "@/app/api/v1/craft/oversikt/inlasning/route";
import { GET as status, POST as skicka } from "@/app/api/v1/forsaljning/route";
import { isOpen } from "@/lib/access";
import { iPortalen } from "@/lib/konto/sparr";
import { sattRoll, skapaAnvandare } from "@/lib/konto/repo";
import { dashboard, svenskMidnatt } from "@/lib/oversikt/dashboard";
import { serForsaljning } from "@/lib/oversikt/portal";
import { query } from "@/lib/poc/db";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { inloggadSom } from "./konton";
import { bestallning, produkt, shoporder, tomForsaljning } from "./saljdata";

/** Vem som får se och ändra försäljningen (krav U2 13.4, 13.6): rollerna, bolagen, klubbarna och nyckeln. */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tomForsaljning();
  await query("TRUNCATE club_registry");
  await query("INSERT INTO club_registry (club_id, reg_name, reg_sport, company_id) VALUES ('aik', 'AIK', 'Fotboll', NULL), ('bik', 'Bollnäs IK', 'Bandy', NULL)");
});
after(stang);

const BAS = "http://localhost/api/v1";
const hamta = (vag: string, cookie = "") => new Request(`${BAS}${vag}`, { headers: { cookie } });
const kropp = (vag: string, cookie: string, data: unknown, method = "POST") => new Request(`${BAS}${vag}`, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
const med = (id: string) => ({ params: Promise.resolve({ id }) });
const FIL = "Datum;Klubb;Artikel;Antal;Belopp;Ordernummer;Kund\n2026-03-01;AIK;3410010;2;200;S-1;Hemlig Person\n2026-03-02;Okänd klubb;3410010;1;100;S-2;Hemlig Person\n";
const filen = (cookie: string, prov = false) => {
  const f = new FormData();
  f.set("tabell", new File([FIL], "historik.csv", { type: "text/csv" }));
  if (prov) f.set("prov", "1");
  return new Request(`${BAS}/craft/oversikt/inlasning`, { method: "POST", headers: { cookie }, body: f });
};
const bok = async (r: Response) => {
  assert.equal(r.status, 200);
  const b = new ExcelJS.Workbook();
  await b.xlsx.load(await r.arrayBuffer());
  return b;
};
const kolumn = (b: ExcelJS.Workbook, blad: string, rubrik: string) => {
  const ark = b.getWorksheet(blad)!;
  const k = (ark.getRow(1).values as unknown[]).indexOf(rubrik);
  assert.ok(k > 0, `${blad}: ${rubrik}`);
  return Array.from({ length: ark.rowCount - 1 }, (_, i) => ark.getRow(i + 2).getCell(k).value);
};

test("bara administratören läser in, rättar, ångrar och ansluter system", async () => {
  const vagar: [string, (c: string) => Promise<Response>][] = [
    ["läsa in", (c) => lasIn(filen(c))],
    ["ångra", (c) => angra(new Request(`${BAS}/x`, { method: "DELETE", headers: { cookie: c } }), med("x"))],
    ["söka", (c) => sokPar(hamta("/x?typ=klubb&q=aik", c))],
    ["rätta", (c) => sattPar(kropp("/x", c, { om: true }))],
    ["ansluta", (c) => nyKalla(kropp("/x", c, { namn: "Shop" }))],
    ["stänga av", (c) => andraKalla(kropp("/x", c, { aktiv: false }, "PATCH"), med("x"))],
  ];
  for (const [vad, kor] of vagar) assert.equal((await kor("")).status, 401, `${vad} utan inloggning`);
  for (const roll of ["designer", "granskare", "saljare", "partner", "klubb", "lasare"] as const) {
    const cookie = await inloggadSom(roll, "craft", ["saljare", "partner", "klubb"].includes(roll) ? ["aik"] : []);
    for (const [vad, kor] of vagar) assert.ok([401, 403].includes((await kor(cookie)).status), `${roll} får inte ${vad}`);
  }
  assert.equal((await query("SELECT 1 FROM salj_rader")).length + (await query("SELECT 1 FROM salj_kallor")).length, 0);
});

test("administratören läser in en fil: provet sparar inget, kunden sparas aldrig, och bara det egna bolaget kan ångra", async () => {
  const cookie = await inloggadSom("admin");
  const prov = await (await lasIn(filen(cookie, true))).json();
  assert.deepEqual([prov.saknas, prov.resultat.rader, prov.resultat.utanKlubb, prov.id], [[], 2, 1, null]);
  assert.equal((await query("SELECT 1 FROM salj_rader")).length, 0);
  const svar = await (await lasIn(filen(cookie))).json();
  assert.equal(svar.resultat.nya, 2);
  const sparat = JSON.stringify([await query("SELECT * FROM salj_rader"), await query("SELECT * FROM salj_inlasningar"), await query("SELECT * FROM audit_events")]);
  assert.ok(!sparat.includes("Hemlig"), "kundens namn finns ingenstans");
  const annan = await inloggadSom("admin", "merch-mechanics");
  assert.equal((await angra(new Request(`${BAS}/x`, { method: "DELETE", headers: { cookie: annan } }), med(svar.id))).status, 404);
  const rattat = await sattPar(kropp("/x", cookie, { typ: "klubb", nyckel: "okänd klubb", val: "par", mal: "bik" }));
  assert.deepEqual(await rattat.json(), { rader: 1 });
  assert.equal((await sattPar(kropp("/x", cookie, { typ: "klubb", nyckel: "okänd klubb", val: "par", mal: "finns-inte" }))).status, 422);
  const ar = { bolag: "craft", period: { fran: svenskMidnatt("2026-01-01"), till: svenskMidnatt("2027-01-01") } };
  assert.equal((await dashboard(ar)).nu.antal, 3);
  assert.equal((await angra(new Request(`${BAS}/x`, { method: "DELETE", headers: { cookie } }), med(svar.id))).status, 200);
  assert.equal((await dashboard(ar)).nu.antal, 0);
  assert.equal((await angra(new Request(`${BAS}/x`, { method: "DELETE", headers: { cookie } }), med(svar.id))).status, 404, "redan ångrad");
});

test("ett anslutet system: nyckeln gäller bara sitt bolag, går att stänga av och byta, och kunduppgifter läses inte", async () => {
  const cookie = await inloggadSom("admin");
  const { nyckel, kalla } = await (await nyKalla(kropp("/x", cookie, { namn: "Externa shoppen" }))).json();
  assert.match(nyckel, /^nws_/);
  assert.ok(!JSON.stringify(await query("SELECT * FROM salj_kallor")).includes(nyckel), "bara avtrycket sparas");
  const anropa = (n: string, rows: unknown = [{ order: "A1", date: "2026-03-01", club: "AIK", article: "3410010", qty: 2, amount: 250, vatIncluded: true, customer: "Hemlig Person", email: "hemlig@exempel.se" }]) =>
    skicka(new Request(`${BAS}/forsaljning`, { method: "POST", headers: { "x-api-key": n, "content-type": "application/json" }, body: JSON.stringify({ rows }) }));
  assert.equal((await anropa("nws_fel")).status, 401);
  assert.equal((await skicka(new Request(`${BAS}/forsaljning`, { method: "POST", headers: { cookie }, body: "{}" }))).status, 401, "en inloggning räcker inte");
  const r = await (await anropa(nyckel)).json();
  assert.deepEqual([r.received, r.new, r.rejectedCount, r.unmatched.club], [1, 1, 0, 0]);
  assert.equal((await (await anropa(nyckel)).json()).unchanged, 1);
  assert.equal((await anropa(nyckel, [])).status, 400);
  assert.equal((await anropa(nyckel, [{ order: "A2", date: "2026-03-01", club: "AIK", article: "x", qty: "1,5" }])).status, 422);
  const [rad] = await query("SELECT * FROM salj_rader");
  assert.deepEqual([rad.company_id, Number(rad.belopp), JSON.stringify(rad).includes("emlig")], ["craft", 200, false]);
  const lage = await (await status(new Request(`${BAS}/forsaljning`, { headers: { authorization: `Bearer ${nyckel}` } }))).json();
  assert.deepEqual([lage.source, lage.rows], ["Externa shoppen", 1]);
  // Det andra bolaget kan varken stänga av systemet eller byta dess nyckel.
  const annan = await inloggadSom("admin", "merch-mechanics");
  assert.equal((await andraKalla(kropp("/x", annan, { aktiv: false }, "PATCH"), med(kalla.id))).status, 404);
  assert.equal((await andraKalla(kropp("/x", annan, { nyNyckel: true }, "PATCH"), med(kalla.id))).status, 404);
  const ny = (await (await andraKalla(kropp("/x", cookie, { nyNyckel: true }, "PATCH"), med(kalla.id))).json()).nyckel;
  assert.deepEqual([(await anropa(nyckel)).status, (await anropa(ny)).status], [401, 200]);
  await andraKalla(kropp("/x", cookie, { aktiv: false }, "PATCH"), med(kalla.id));
  assert.equal((await anropa(ny)).status, 401);
});

test("proxyn: bara systemets adress är öppen, och klubbkonton når portalens fil men inte översiktens", () => {
  assert.ok(isOpen("/api/v1/forsaljning") && isOpen("/api/v1/forsaljning/openapi"));
  assert.ok(!isOpen("/api/v1/craft/oversikt/inlasning") && !isOpen("/api/v1/b2b/forsaljning/excel") && !isOpen("/api/v1/forsaljning/annat"));
  const q = new URLSearchParams();
  assert.ok(iPortalen("/portal/forsaljning", q, ["aik"]) && iPortalen("/api/v1/b2b/forsaljning/excel", q, ["aik"]));
  assert.ok(!iPortalen("/newwave/craft/oversikt", q, ["aik"]) && !iPortalen("/api/v1/craft/oversikt/excel", q, ["aik"]) && !iPortalen("/api/v1/craft/oversikt/inlasning", q, ["aik"]));
});

test("försäljningen i portalen: säljaren behöver se rapporter, klubben och partnern ser alltid sin egen", () => {
  const v = (roll: "saljare" | "klubb" | "partner" | "designer", behorigheter: string[]) => serForsaljning({ roll, behorigheter } as Parameters<typeof serForsaljning>[0]);
  assert.deepEqual([v("saljare", ["rapporter"]), v("saljare", ["bestalla"]), v("klubb", []), v("partner", []), v("designer", ["bestalla"])], [true, false, true, true, false]);
});

test("portalens fil: bara de egna klubbarna, en annan klubb nekas, och beloppen följer rättigheten", async () => {
  const [a, b] = [await produkt("aik", "3410010", "T-shirt"), await produkt("bik", "3410010", "T-shirt")];
  const nyss = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await shoporder("aik", nyss, [{ p: a, qty: 2, pris: 250 }]);
  await shoporder("bik", nyss, [{ p: b, qty: 9, pris: 250 }]);
  assert.equal((await portalfilen(hamta("/b2b/forsaljning/excel"))).status, 401);
  for (const roll of ["saljare", "klubb"] as const) {
    const cookie = await inloggadSom(roll, "craft", ["aik"]);
    const fil = await bok(await portalfilen(hamta("/b2b/forsaljning/excel", cookie)));
    assert.deepEqual([kolumn(fil, "Klubbar", "Klubb"), kolumn(fil, "Orderrader", "Antal"), kolumn(fil, "Orderrader", "Belopp exkl. moms")], [["AIK"], [2], [400]], roll);
    assert.equal((await portalfilen(hamta("/b2b/forsaljning/excel?klubb=bik", cookie))).status, 404, roll);
  }
  const u = await skapaAnvandare({ email: "saljare-craft@exempel.se" });
  await query("INSERT INTO member_rights (user_id, company_id, ratt, pa, for_roll) VALUES ($1, 'craft', 'priser', false, 'saljare')", [u.id]);
  const { skapaSession } = await import("@/lib/konto/repo");
  const { kontoNyckel, KAKA } = await import("@/lib/konto/kaka");
  const { sessionskaka } = await import("@/lib/konto/token");
  const s = await skapaSession(u.id, "test", "craft");
  const utan = await bok(await portalfilen(hamta("/b2b/forsaljning/excel", `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`)));
  assert.ok(!(utan.getWorksheet("Orderrader")!.getRow(1).values as unknown[]).includes("Belopp exkl. moms"));
  // Partnern ser inte shoppens försäljning, bara sina egna beställningar.
  const partner = await bok(await portalfilen(hamta("/b2b/forsaljning/excel", await inloggadSom("partner", "craft", ["aik"]))));
  assert.equal(partner.getWorksheet("Orderrader")!.rowCount, 1);
});

test("ett annat bolags översikt: bara för den som är medlem där och får se rapporter", async () => {
  await bestallning("aik", new Date().toISOString().slice(0, 10), [{ p: await produkt("aik", "MM1", "Keps", { bolag: "merch-mechanics" }), qty: 3, pris: 50 }], { bolag: "merch-mechanics" });
  const cookie = await inloggadSom("admin");
  const vag = "/craft/oversikt/excel?vad=artiklar&bolag=merch-mechanics";
  assert.equal((await oversiktfilen(hamta(vag, cookie))).status, 403);
  const u = await skapaAnvandare({ email: "admin-craft@exempel.se" });
  await sattRoll(u.id, "merch-mechanics", "designer");
  assert.deepEqual(kolumn(await bok(await oversiktfilen(hamta(vag, cookie))), "Artiklar", "Artikelnr").slice(0, 1), ["MM1"]);
  await sattRoll(u.id, "merch-mechanics", "saljare");
  assert.equal((await oversiktfilen(hamta(vag, cookie))).status, 403, "en säljare är spärrad till sina klubbar även där");
});

test("beställningarnas fil är hela listan, i samma ordning som sidan, med alla rader", async () => {
  const p = await produkt("aik", "3410010", "T-shirt");
  for (let i = 1; i <= 12; i++) await bestallning("aik", `2026-11-${String(i).padStart(2, "0")}`, [{ p, qty: i, pris: 100 }, { p, qty: 1, pris: null }], { nummer: `B-X${i}`, status: i % 2 ? "bekraftad" : "utkast" });
  await bestallning("aik", "2026-11-20", [{ p, qty: 1, pris: 100 }], { bolag: "merch-mechanics" });
  const cookie = await inloggadSom("admin");
  const alla = await bok(await bestallningarna(hamta("/b2b/ordrar/excel", cookie)));
  assert.deepEqual(kolumn(alla, "Ordrar", "Order"), Array.from({ length: 12 }, (_, i) => `B-X${12 - i}`));
  assert.equal(kolumn(alla, "Rader", "Antal").length, 24);
  assert.deepEqual(kolumn(await bok(await bestallningarna(hamta("/b2b/ordrar/excel?status=utkast", cookie))), "Ordrar", "Antal"), [13, 11, 9, 7, 5, 3]);
  const { ordrarIDelar } = await import("@/lib/b2b/order");
  const iDelar: string[] = [];
  for await (const o of (await ordrarIDelar({ companyId: "craft" }, 5)).ordrar()) iDelar.push(o.number);
  assert.deepEqual(iDelar, kolumn(alla, "Ordrar", "Order"));
});
