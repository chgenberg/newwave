import "./hjalp";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import ExcelJS from "exceljs";
import { GET as klubbval } from "@/app/api/v1/craft/clubs/route";
import { POST as forhandsvisa } from "@/app/api/v1/craft/preview/route";
import { POST as gorOmRoute } from "@/app/api/v1/craft/products/gor-om/route";
import { GET as lasKlubb } from "@/app/api/v1/register/[id]/route";
import { POST as granska } from "@/app/api/v1/register/[id]/granska/route";
import { POST as laddaMarke } from "@/app/api/v1/register/[id]/marke/route";
import { POST as importRoute } from "@/app/api/v1/register/import/route";
import { POST as typsnittRoute } from "@/app/api/v1/register/typsnitt/route";
import { kontoNyckel, KAKA } from "@/lib/konto/kaka";
import { sattKlubbar, sattRoll, skapaAnvandare, skapaSession, tillatnaKlubbar } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { registryClubs } from "@/lib/poc/build";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { arInre, HamtaFel, hamtaMarkesfil } from "@/lib/register/hamta";
import { importera, tolkaRader } from "@/lib/register/importera";
import { godkannKlubb, laggTillKlubb, listaRegister, regKlubb, sparaKlubb, synkaRegister, vantarPaGranskning } from "@/lib/register/klubbar";
import { glomProfiler } from "@/lib/register/profil";
import { lasCsv, lasTabell } from "@/lib/register/tabell";
import type { Granskning } from "@/lib/register/typer";
import { undantag } from "@/lib/register/undantag";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Klubbregistrets routes (New Waves krav U2 2.1–2.3 och 4.3, U1 5.4.1 och 5.4.3): vem som får ändra och vem som får
 * godkänna, att rätten till märket bekräftas på servern, att bolagen inte ser varandras klubbar, importen och listan
 * över undantag.
 */

process.env.NWG_GRANSKA = "0";
createRequire(import.meta.url)("playwright-core");

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, club_registry, club_registry_log, register_meta, club_marks, club_fonts, design_events CASCADE");
  glomProfiler();
});
after(stang);

const SKOLD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240"><path d="M10 10H190V130C190 190 140 220 100 235C60 220 10 190 10 130Z" fill="#1B4F9C"/><path d="M30 30H170V60H30Z" fill="#F2C230"/></svg>`;

const kakor = new Map<string, string>();
/** En inloggning med rollen i bolaget. */
async function som(roll: Roll, bolag = "craft"): Promise<string> {
  const nyckel = `${roll}/${bolag}`;
  const a = await skapaAnvandare({ email: `${roll}-${bolag}@exempel.se`, name: roll });
  await sattRoll(a.id, bolag, roll);
  const s = await skapaSession(a.id, "test", bolag);
  kakor.set(nyckel, `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`);
  return kakor.get(nyckel)!;
}
const req = (url: string, kaka: string | null, body?: FormData | object) =>
  new Request(`http://localhost${url}`, {
    ...(body ? { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
    headers: { ...(kaka ? { cookie: kaka } : {}), ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const markesform = (ratt: boolean) => {
  const f = new FormData();
  f.set("fil", new File([SKOLD], "marke.svg", { type: "image/svg+xml" }));
  if (ratt) f.set("ratt", "1");
  return f;
};
type Lista = { clubs: string[][]; vantar: string[][]; lage: Record<string, string> };
const lista = async (kaka: string) => (await (await klubbval(req("/api/v1/craft/clubs", kaka))).json()) as Lista;

test("från grå till vald: designern laddar upp märket, granskaren godkänner, och klubben går att välja", async () => {
  const [designer, granskare] = [await som("designer"), await som("granskare")];
  const k = await laggTillKlubb({ namn: "SV Beispielstadt", land: "DE", typ: "event" }, "johan", "manuell", undefined, "craft");
  let l = await lista(designer);
  assert.equal(l.clubs.some((r) => r[0] === k.id), false);
  assert.deepEqual(l.vantar.map((r) => [r[1], r[8], r[11], r[12]]), [["SV Beispielstadt", "", "event", "DE"]]);

  // Rätten bekräftas på servern: utan den sparas inget, oavsett vad sidan skickar.
  assert.equal((await laddaMarke(req("/x", designer, markesform(false)), ctx(k.id))).status, 400);
  assert.equal((await laddaMarke(req("/x", designer, { kalla: "registret" }), ctx(k.id))).status, 400);
  assert.equal((await query("SELECT 1 FROM club_marks")).length, 0);

  const svar = await laddaMarke(req("/x", designer, markesform(true)), ctx(k.id));
  assert.equal(svar.status, 200);
  assert.equal(((await svar.json()) as { marke: { vektor: boolean } }).marke.vektor, true);
  assert.equal((await query("SELECT rights_by FROM club_marks"))[0].rights_by !== null, true);
  l = await lista(designer);
  assert.equal(l.lage[k.id], "vantar");

  const g = (await (await lasKlubb(req("/x", granskare), ctx(k.id))).json()) as Granskning;
  assert.deepEqual([g.far, g.marke?.vektor, g.klubb.status], [{ andra: false, godkanna: true }, true, "ny"]);
  // Designern föreslår men godkänner inte.
  assert.equal((await granska(req("/x", designer, { val: "godkann" }), ctx(k.id))).status, 403);
  assert.equal((await regKlubb(k.id))?.status, "ny");
  // Granskaren godkänner men laddar inte upp.
  assert.equal((await laddaMarke(req("/x", granskare, markesform(true)), ctx(k.id))).status, 403);
  assert.equal((await granska(req("/x", granskare, { val: "godkann", sedd: g.klubb.uppdateradAt }), ctx(k.id))).status, 200);
  l = await lista(granskare);
  assert.deepEqual(l.clubs.filter((r) => r[0] === k.id).map((r) => [r[8], r[11], r[12]]), [["1", "event", "DE"]]);
  assert.deepEqual([l.vantar, l.lage], [[], {}]);
  // Listan hämtas bara om när något ändrats.
  const forsta = await klubbval(req("/api/v1/craft/clubs", granskare));
  const igen = await klubbval(new Request("http://localhost/x", { headers: { cookie: granskare, "if-none-match": forsta.headers.get("etag")! } }));
  assert.equal(igen.status, 304);
});

test("fel roll och utan inloggning nekas i varje route", async () => {
  const k = await laggTillKlubb({ namn: "Provklubben" }, "johan", "manuell", undefined, "craft");
  const tabell = () => {
    const f = new FormData();
    f.set("text", "namn\nNy klubb");
    return f;
  };
  const anrop: [string, (kaka: string | null) => Promise<Response>][] = [
    ["läs", (c) => lasKlubb(req("/x", c), ctx(k.id))],
    ["märke", (c) => laddaMarke(req("/x", c, markesform(true)), ctx(k.id))],
    ["granska", (c) => granska(req("/x", c, { val: "godkann" }), ctx(k.id))],
    ["import", (c) => importRoute(req("/x", c, tabell()))],
    ["typsnitt", (c) => typsnittRoute(req("/x", c, markesform(true)))],
    ["gör om", (c) => gorOmRoute(req("/x", c, { clubId: k.id }))],
  ];
  const [lasare, saljare, designer, granskare] = [await som("lasare"), await som("saljare"), await som("designer"), await som("granskare")];
  for (const [namn, kor] of anrop) {
    assert.equal((await kor(null)).status, 401, `${namn} utan inloggning`);
    assert.equal((await kor(lasare)).status, namn === "gör om" ? 401 : 403, `${namn} som läsare`);
    assert.equal((await kor(saljare)).status, namn === "gör om" ? 401 : 403, `${namn} som säljare`);
  }
  assert.equal((await anrop[3][1](granskare)).status, 403, "granskaren importerar inte");
  assert.equal((await anrop[4][1](granskare)).status, 403, "granskaren laddar inte upp typsnitt");
  assert.equal((await anrop[5][1](designer)).status, 403, "designern publicerar inte om");
  assert.equal((await listaRegister({})).totalt, 1, "inget lades till");
});

test("bolagen ser inte varandras klubbar, och kan inte ändra, godkänna, förhandsvisa eller välja dem", async () => {
  const [craft, mm] = [await som("admin"), await som("admin", "merch-mechanics")];
  const k = await laggTillKlubb({ namn: "Bara Crafts" }, "elin", "manuell", undefined, "craft");
  const delad = await laggTillKlubb({ namn: "Gemensam" }, "elin");
  assert.equal((await laddaMarke(req("/x", craft, markesform(true)), ctx(k.id))).status, 200);
  assert.equal((await lasKlubb(req("/x", mm), ctx(k.id))).status, 403);
  assert.equal((await laddaMarke(req("/x", mm, markesform(true)), ctx(k.id))).status, 403);
  assert.equal((await granska(req("/x", mm, { val: "godkann" }), ctx(k.id))).status, 403);
  assert.equal((await gorOmRoute(req("/x", mm, { clubId: k.id }))).status, 403);
  await godkannKlubb(k.id, "elin");
  assert.equal((await lista(craft)).clubs.some((r) => r[0] === k.id), true);
  assert.equal((await lista(mm)).clubs.some((r) => r[0] === k.id), false);
  assert.equal((await forhandsvisa(req("/x", mm, { template: "kapsel", clubIds: [k.id], skus: ["3410010"] }))).status, 403);
  assert.deepEqual(await tillatnaKlubbar("merch-mechanics", [k.id, delad.id]), [delad.id]);
  assert.deepEqual((await listaRegister({ bolag: "merch-mechanics" })).klubbar.map((x) => x.id), [delad.id]);
  assert.deepEqual((await undantag({ bolag: "merch-mechanics", slag: "granska" })).rader.map((u) => u.id), [delad.id]);
  // Ett bolag med en egen klubblista ser den, och det som bolaget själv lagt till.
  await sattKlubbar("craft", ["nagon-annan"]);
  assert.deepEqual(await tillatnaKlubbar("craft", [k.id, delad.id]), [k.id]);
  assert.deepEqual((await listaRegister({ bolag: "craft" })).klubbar.map((x) => x.id), [k.id]);
});

test("registrets eget märke ritas om i appen: en svensk klubb utan godkänt märke blir valbar", async (t) => {
  await synkaRegister({ tvinga: true });
  const id = (await registryClubs()).find((r) => r[8] !== "1" && r[0] === "ale-handbollsforening")?.[0];
  if (!id) return t.skip("registret finns inte här");
  const admin = await som("admin");
  const fore = (await (await lasKlubb(req("/x", admin), ctx(id))).json()) as Granskning;
  assert.ok(fore.registrets, "registrets märke går att rita om");
  const svar = (await (await laddaMarke(req("/x", admin, { kalla: "registret", ratt: true }), ctx(id))).json()) as { marke: { vektor: boolean; metod: string; avvikelse: number } };
  assert.deepEqual([svar.marke.vektor, svar.marke.metod], [true, "omritad"]);
  assert.ok(svar.marke.avvikelse >= 0);
  assert.equal((await granska(req("/x", admin, { val: "godkann" }), ctx(id))).status, 200);
  assert.equal((await registryClubs()).find((r) => r[0] === id)?.[8], "1");
});

test("importen: Excel med alla kolumner, svenska och tyska rubriker, och CSV i Excels gamla teckentabell", async () => {
  const bok = new ExcelJS.Workbook();
  const blad = bok.addWorksheet("Klubbar");
  blad.addRow(["Namn", "Typ", "Land", "Smeknamn", "Förkortning", "Sport", "Ort", "Webb", "Färger", "Typsnitt, rubriker", "Typsnitt, text", "Märke"]);
  blad.addRow(["TSV Musterdorf", "Verein", "Deutschland", "Die Muster", "TSV", "Handball", "Musterdorf", { text: "tsv.exempel.de", hyperlink: "https://tsv.exempel.de" }, "1b4f9c, #F2C230", "Oswald", "Barlow", "https://tsv.exempel.de/wappen.svg"]);
  blad.addRow(["Provförbundet", "förbund", "SE", "", "", "", "", "", "blå", "", "", ""]);
  const rader = await lasTabell(Buffer.from(await bok.xlsx.writeBuffer()));
  const t = tolkaRader(rader);
  assert.ok("rader" in t);
  assert.deepEqual(t.fel, [{ rad: 3, namn: "Provförbundet", skal: "färgen ska skrivas som #RRGGBB: blå" }]);
  assert.deepEqual(t.rader[0], {
    rad: 2,
    namn: "TSV Musterdorf",
    adress: "https://tsv.exempel.de/wappen.svg",
    andring: { namn: "TSV Musterdorf", typ: "klubb", land: "DE", smeknamn: "Die Muster", kortnamn: "TSV", sport: "Handball", ort: "Musterdorf", webb: "https://tsv.exempel.de", farger: ["#1B4F9C", "#F2C230"], typsnitt: { heading: "Oswald", body: "Barlow" } },
  });
  const svar = await importera(t.rader, { anvandare: "u1", bolag: "craft" });
  assert.equal(svar.nya, 1);
  assert.deepEqual(svar.adresser.map((a) => a.namn), ["TSV Musterdorf"]);
  const k = await regKlubb(svar.adresser[0].id);
  assert.deepEqual([k?.source, k?.land, k?.kortnamn, k?.typsnitt, k?.markesAdress, k?.status], ["import", "DE", "TSV", { heading: "Oswald", body: "Barlow" }, "https://tsv.exempel.de/wappen.svg", "ny"]);

  const latin = Buffer.from("namn;ort;smeknamn\r\n\"Övre; Åsen IF\";Malmö;\"De \"\"Gröna\"\"\"\r\n", "latin1");
  assert.deepEqual(await lasTabell(latin), [["namn", "ort", "smeknamn"], ["Övre; Åsen IF", "Malmö", 'De "Gröna"']]);
  assert.ok("fel" in tolkaRader(lasCsv("a;b\n1;2")));
});

test("importen fyller på klubbar som finns, lämnar tomma celler i fred och parar ihop märkena i zip-filen", async () => {
  const k = await laggTillKlubb({ namn: "Åsen IF", sport: "Fotboll", farger: ["#112233"] }, "u0");
  await laggTillKlubb({ namn: "Tvillingen", sport: "Fotboll" }, "u0");
  await laggTillKlubb({ namn: "Tvillingen", sport: "Bandy" }, "u0");
  await godkannKlubb(k.id, "u2");
  const t = tolkaRader(lasCsv("namn;smeknamn;sport;färger;märke\nåsen if;Åsarna;;;\nTvillingen;X;;;\nTvillingen;Y;Bandy;;\nNya Laget;;;;nya.png\nNya Laget;;;;\n"));
  assert.ok("rader" in t);
  const filer = ["märken/Åsen IF.svg".normalize("NFD"), "märken/nya.PNG", "__MACOSX/._nya.png", "okänd.svg", "läsmig.txt"];
  const prov = await importera(t.rader, { anvandare: "u1", filer, fel: t.fel, prov: true });
  assert.deepEqual([prov.nya, prov.andrade, prov.fel.map((f) => `${f.rad}: ${f.skal}`)], [1, 2, ["3: flera klubbar heter så – ange sport eller id", "6: står två gånger i filen"]]);
  assert.deepEqual([prov.marken.map((m) => [m.namn, m.fil.split("/").at(-1)!.normalize("NFC")]), prov.overblivna], [[["Åsen IF", "Åsen IF.svg"], ["Nya Laget", "nya.PNG"]], ["okänd.svg"]]);
  assert.equal((await regKlubb(k.id))?.smeknamn, undefined, "provet sparar inget");

  const svar = await importera(t.rader, { anvandare: "u1", filer, fel: t.fel });
  assert.deepEqual([svar.nya, svar.andrade], [1, 2]);
  const efter = await regKlubb(k.id);
  assert.deepEqual([efter?.smeknamn, efter?.sport, efter?.farger, efter?.status], ["Åsarna", "Fotboll", ["#112233"], "andrad"]);
  // Samma fil en gång till ändrar ingenting.
  const igen = await importera(t.rader, { anvandare: "u1", fel: t.fel });
  assert.deepEqual([igen.nya, igen.andrade, igen.oforandrade], [0, 0, 3]);
  // Bara en zip-fil: märkena hör till klubbarna med samma namn.
  const bara = await importera([], { anvandare: "u1", filer: ["nya-laget.svg"], prov: true });
  assert.deepEqual(bara.marken.map((m) => m.namn), ["Nya Laget"]);
});

test("importen genom routen: en designer, och märket hämtas aldrig av sig självt", async () => {
  const designer = await som("designer");
  const f = new FormData();
  f.set("tabell", new File(["namn;land;märke\nSV Beispielstadt;DE;http://127.0.0.1:9/marke.svg\n"], "klubbar.csv", { type: "text/csv" }));
  const svar = await importRoute(req("/x", designer, f));
  assert.equal(svar.status, 200);
  const j = (await svar.json()) as { nya: number; adresser: { id: string }[] };
  assert.deepEqual([j.nya, j.adresser.length], [1, 1]);
  assert.equal((await query("SELECT 1 FROM club_marks")).length, 0);
  assert.equal((await query("SELECT company_id FROM club_registry WHERE source = 'import'"))[0].company_id, "craft");
  // En adress till det egna nätet hämtas inte, och utan bekräftad rätt hämtas ingenting.
  assert.equal((await laddaMarke(req("/x", designer, { kalla: "adress" }), ctx(j.adresser[0].id))).status, 400);
  const nej = await laddaMarke(req("/x", designer, { kalla: "adress", ratt: true }), ctx(j.adresser[0].id));
  assert.equal(nej.status, 422);
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "172.20.0.1", "169.254.169.254", "100.64.1.1", "::1", "::ffff:10.0.0.1", "fd00::1", "0.0.0.0"]) assert.equal(arInre(ip), true, ip);
  for (const ip of ["93.184.216.34", "2606:4700::1111"]) assert.equal(arInre(ip), false, ip);
  for (const a of ["http://localhost/x.svg", "http://[::1]/x.svg", "file:///etc/passwd", "http://exempel.se:8080/x.svg", "http://a:b@exempel.se/x.svg"]) await assert.rejects(hamtaMarkesfil(a), HamtaFel, a);
});

test("undantagen: varje klubb står med det som saknas, och försvinner när det är åtgärdat", async (t) => {
  await synkaRegister({ tvinga: true });
  const a = await laggTillKlubb({ namn: "Klubben utan allt", typsnitt: { heading: "Okänt Typsnitt" } }, "u1", "manuell", undefined, "craft");
  const lasa = async (slag: Parameters<typeof undantag>[0]["slag"]) => undantag({ bolag: "craft", slag, q: "Klubben utan allt" });
  assert.deepEqual((await lasa("marke")).rader.map((u) => u.skal), ["Inget märke uppladdat"]);
  assert.deepEqual((await lasa("typsnitt")).rader.map((u) => u.typsnitt), ["Okänt Typsnitt"]);
  assert.deepEqual((await lasa("smeknamn")).rader.map((u) => u.id), [a.id]);
  assert.deepEqual((await lasa("farger")).rader.map((u) => u.id), [a.id]);
  assert.deepEqual((await lasa("granska")).rader.map((u) => u.skal), ["Ny i registret"]);
  const admin = await som("admin");
  await sparaKlubb(a.id, { smeknamn: "Alltarna", typsnitt: { heading: "Oswald" } }, "u1");
  await laddaMarke(req("/x", admin, markesform(true)), ctx(a.id));
  await godkannKlubb(a.id, "u2");
  for (const slag of ["marke", "typsnitt", "smeknamn", "farger", "granska"] as const) assert.deepEqual((await lasa(slag)).rader, [], slag);

  // Ett stopp i bildgranskningen står kvar tills produkten är publicerad, med vägen tillbaka till flödet.
  const d = await insertDesign({ name: "Retro", source: { type: "ordmall", template: "kapsel" }, companyId: "craft" });
  await query("INSERT INTO design_events (company_id, design_id, handelse, vem, detalj) VALUES ('craft', $1, 'stoppad', 'Sara', $2::jsonb)", [d.id, JSON.stringify({ antal: 1, exempel: [{ clubId: a.id, sku: "3410010", title: "T-shirt", besked: "stoppad", yta: "Mitt på bröstet", farg: "Svart", skal: "Snöret ligger över." }] })]);
  const s = (await lasa("stoppad")).rader;
  assert.equal(s.length, 1);
  assert.match(s[0].flode!, new RegExp(`design=${d.id}.*produkter=3410010.*klubbar=${a.id}`));
  assert.deepEqual((await undantag({ bolag: "merch-mechanics", slag: "stoppad" })).rader, []);
  await granska(req("/x", admin, { val: "avvisa", skal: "Finns inte längre" }), ctx(a.id));
  assert.ok((await lasa("stoppad")).rader.some((u) => u.avvisad && /Finns inte längre/.test(u.skal)));

  const alla = await undantag({ bolag: "craft", slag: "marke" });
  if (!(await registryClubs()).length) return t.skip("registret finns inte här");
  assert.ok(alla.antal.marke > 1000 && alla.rader.length === 50, `${alla.antal.marke} utan märke`);
  assert.ok((await undantag({ bolag: "craft", slag: "smeknamn", alla: true })).antal.smeknamn > (await undantag({ bolag: "craft", slag: "smeknamn" })).antal.smeknamn);
});

test("en uppgift som fylls i på raden godkänns bara när inget annat väntar", async () => {
  await query("INSERT INTO club_registry (club_id, reg_name) VALUES ('svensk-klubb', 'Svensk Klubb')");
  assert.equal(await vantarPaGranskning("svensk-klubb"), false, "orörd ur registret");
  const egen = await laggTillKlubb({ namn: "Egen" }, "u1");
  assert.equal(await vantarPaGranskning(egen.id), true);
  await godkannKlubb(egen.id, "u2");
  assert.equal(await vantarPaGranskning(egen.id), false);
  await sparaKlubb(egen.id, { ort: "Solna" }, "u1");
  assert.equal(await vantarPaGranskning(egen.id), true);
});
