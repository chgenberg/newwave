import "./hjalp";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { KONTO_HANDELSER } from "@/lib/konto/handelser";
import { inloggadSom } from "./konton";

/**
 * Varje adress som ändrar något (POST, PUT, PATCH, DELETE) kontrollerar själv vem som anropar. En ny route utan
 * kontroll fäller testet. Att bara fråga efter rollen "craft" räcker inte: den har varje konto i personalen, också
 * läsaren. Behöver en ny route ingen kontroll skrivs den in i UNDANTAG med skälet.
 */

const METODER = ["POST", "PUT", "PATCH", "DELETE"] as const;

/** Kontrollerna av personens egna rättigheter, klubbens länk, eller ett systems nyckel eller signatur. */
const KONTROLL = /\b(?:kravFran|behorigFran|behorighetsSparr|redigeringsSparr|publiceringsSparr|demoSparr|klubbSparr|farAndra|farGodkanna|producerAccess|kanalFran|kallaFran|butikFran|halsdukFran|verifySignature|keyOk)\(/;

const INTE_RORT = "Halsduksagenten: ska fungera exakt som i dag, ligger bakom sajtens lösenord och är stängd i New Waves miljö.";
const UNDANTAG: Record<string, string> = {
  "app/api/mock-intersport/v1/club-shops/[shopId]/products/route.ts": "Den låtsade butiken: egen nyckel, i minnet, och 404 i New Waves miljö.",
  "app/api/v1/besok/route.ts": "Räknar en besökares sidvisning; adressen och rollen läses på servern och inget kan ändras.",
  "app/api/v1/craft/preview/route.ts": "Räknar fram en förhandsvisning och sparar inget. Kräver personalens inloggning och bolagets klubbar.",
  "app/api/v1/forslag/[token]/svar/route.ts": "Kundens svar på ett förslag: den signerade länken avgör vilket, och antalet svar är begränsat (lib/forslag/svar.ts).",
  "app/api/v1/newwave/clubshop/[id]/event/route.ts": "Räknar en besökares visning i den publika butiken, med gräns per besökare.",
  "app/api/v1/newwave/demo/route.ts": "Börjar om besökarens egen demokopia, som bara den besökaren når.",
  "app/api/v1/newwave/klubbagent/route.ts": "Klubbflödets agent: ska fungera exakt som i dag, ligger bakom sajtens lösenord och är stängd i New Waves miljö.",
  "app/api/v1/newwave/wordmark/check/route.ts": "Kontrollerar ett wordmark och sparar inget. Ett annat bolags klubb syns inte.",
  "app/api/v1/newwave/wordmark/preview/route.ts": "Ritar ett wordmark och sparar inget. Ett annat bolags klubb syns inte.",
  "app/api/v1/personalize/route.ts": "Kontrollerar ett namn och nummer och sparar inget.",
  "app/api/v1/poc/logga-ut/route.ts": "Loggar ut den som anropar.",
  "app/producent/[producer]/logga-in/route.ts": "Tar emot producentens lösenord och skickar vidare till inloggningen.",
  ...Object.fromEntries(["agent/club", "agent/content", "agent/content/zip", "agent/ideas", "agent/knit", "agent/package", "agent/review", "agent/sketch", "agent/upload", "export", "order", "photos"].map((n) => [`app/api/v1/scarf/${n}/route.ts`, INTE_RORT])),
};

const ROT = process.cwd();
const filer = (dir: string): string[] => readdirSync(path.join(ROT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? filer(`${dir}/${d.name}`) : d.name === "route.ts" || d.name === "route.tsx" ? [`${dir}/${d.name}`] : []));

const utanKommentarer = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** Metoderna i en route som ändrar något men saknar kontroll, i sin egen kod och i filens egna funktioner som den anropar. */
function oskyddade(kod: string, kontroll = KONTROLL): { andrar: string[]; utan: string[]; utanAlla: string[] } {
  const ren = utanKommentarer(kod);
  const delar = ren.split(/^(?=(?:export\s+)?(?:async\s+)?(?:function|const|let|class|type|interface)\s)/m);
  const namn = (d: string) => /^(?:export\s+)?(?:async\s+)?(?:function|const|let|class)\s+(\w+)/.exec(d)?.[1];
  const egna = new Map(delar.flatMap((d) => (namn(d) ? [[namn(d)!, d] as const] : [])));
  const kontrollerar = (n: string, sett = new Set<string>()): boolean => {
    if (sett.has(n)) return false;
    sett.add(n);
    const d = egna.get(n) ?? "";
    return kontroll.test(d) || [...egna.keys()].some((k) => k !== n && new RegExp(`\\b${k}\\b`).test(d) && kontrollerar(k, sett));
  };
  // Också "export { GET as POST }" och "export { POST } from": de räknas som utan kontroll tills någon skriver ut dem.
  const andrar = METODER.filter((m) => new RegExp(`^export\\s+(?:async\\s+)?(?:function|const)\\s+${m}\\b`, "m").test(ren) || new RegExp(`^export\\s*\\{[^}]*\\b${m}\\b[^}]*\\}`, "m").test(ren));
  const alla = [...ren.matchAll(/^export\s+(?:async\s+)?(?:function|const)\s+(\w+)/gm)].map((m) => m[1]);
  return { andrar, utan: andrar.filter((m) => !kontrollerar(m)), utanAlla: alla.filter((n) => !kontrollerar(n)) };
}

const ROUTES = filer("app").map((fil) => ({ fil, ...oskyddade(readFileSync(path.join(ROT, fil), "utf8")) })).filter((r) => r.andrar.length);

process.env.DEMO_PASSWORD = "sajtens-losenord-i-testet";
process.env.HUB_WEBHOOK_SECRET = "hubbens-hemlighet-i-testet";
before(testdatabas);
beforeEach(tomKonton);
after(stang);

test("varje route som ändrar något kontrollerar vem som anropar", () => {
  assert.ok(ROUTES.length > 90, `hittade ${ROUTES.length} routes`);
  const nya = ROUTES.filter((r) => r.utan.length && !UNDANTAG[r.fil]).map((r) => `${r.fil}: ${r.utan.join(", ")}`);
  assert.deepEqual(nya, [], "Lägg till en kontroll (lib/konto/atkomst.ts), eller skriv in routen i UNDANTAG med skälet.");
});

test("undantagen stämmer: filerna finns, saknar kontroll och har ett skäl", () => {
  for (const [fil, skal] of Object.entries(UNDANTAG)) {
    const r = ROUTES.find((x) => x.fil === fil);
    assert.ok(r, `${fil} finns inte längre, eller ändrar inget: ta bort undantaget`);
    assert.ok(r.utan.length, `${fil} har fått en kontroll: ta bort undantaget`);
    assert.ok(skal.length > 20, fil);
  }
});

test("genomgången ser skillnad på en rollkontroll och en rättighet", () => {
  const utan = (kod: string) => oskyddade(kod).utan;
  assert.deepEqual(utan(`export async function POST(req: Request) {\n  if (!(await roleFromRequest(req, "craft"))) return nej();\n}`), ["POST"]);
  assert.deepEqual(utan(`export async function POST(req: Request) {\n  const nej = await redigeringsSparr(req);\n}\nexport async function DELETE() {\n  await rensa();\n}`), ["DELETE"]);
  assert.deepEqual(utan(`async function med(req: Request) {\n  return behorigFran(req, "design");\n}\nexport const PATCH = (req: Request) => med(req);`), []);
  assert.deepEqual(utan(`export async function GET(req: Request) {\n  await behorigFran(req, "design");\n}\n// redigeringsSparr(\nexport async function PUT() {}`), ["PUT"]);
  assert.deepEqual(utan(`export { GET as POST } from "./annan";`), ["POST"]);
});

/** Sidornas serveråtgärder nås också utan sidan: varje åtgärd kontrollerar rättigheten själv. `saljare` är säljmaterialets och förslagens (lib/salj/atkomst.ts). */
const ATGARDSKONTROLL = /\b(?:saljare|behorig|behorigPersonal|kravBehorighet|kravRapport|atgardSparr|har|hasProducerAccess|dropProducerAccess)\(/;
const OPPNA_ATGARDER: Record<string, string> = {
  "app/konto/actions.ts": "Inloggningen, valet av bolag och utloggningen; bolaget prövas mot personens medlemskap.",
  "app/logga-in/actions.ts": "Inloggningen med lösenord per roll, och utloggningen.",
  "app/newwave/las/actions.ts": "Sajtens lösenord.",
  "components/newwave/ai/anmal.ts": "Vem som helst som ser AI-material ska kunna anmäla det; med gräns per besökare.",
  "components/nwg/actions.ts: stamAvAction": "Läser New Waves katalog och ändrar inget; kräver personalens inloggning.",
  "components/poc/shop/actions.ts": "Kundens varukorg och order i den publika shoppen; priset räknas på servern.",
};

test("varje serveråtgärd kontrollerar rättigheten själv", () => {
  assert.match(readFileSync(path.join(ROT, "lib/salj/atkomst.ts"), "utf8"), /export const saljare = .*await behorig\(SALJER, till\)/);
  const under = (dir: string): string[] => readdirSync(path.join(ROT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? under(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : []));
  const atgarder = ["app", "components", "lib"].flatMap(under).map((fil) => ({ fil, kod: readFileSync(path.join(ROT, fil), "utf8") })).filter((x) => /^"use server"/.test(x.kod));
  assert.ok(atgarder.length > 15, `hittade ${atgarder.length} filer`);
  assert.deepEqual(atgarder.filter((x) => !OPPNA_ATGARDER[x.fil]).flatMap((x) => oskyddade(x.kod, ATGARDSKONTROLL).utanAlla.map((n) => `${x.fil}: ${n}`)).filter((n) => !OPPNA_ATGARDER[n]), []);
});

/** Anropar routen på riktigt, med tom kropp och påhittade id:n. */
async function anropa(fil: string, metod: string, cookie?: string): Promise<number> {
  const m = (await import(path.join(ROT, fil))) as Record<string, (req: Request, ctx: unknown) => Promise<Response>>;
  const adress = `http://localhost/${fil.replace(/^app\//, "").replace(/\/route\.tsx?$/, "").replace(/\[\w+\]/g, "finns-inte")}`;
  const param = Object.fromEntries([...fil.matchAll(/\[(\w+)\]/g)].map((x) => [x[1], x[1] === "producer" ? "stickeri" : "finns-inte"]));
  const req = new Request(adress, { method: metod, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: "{}" });
  return (await m[metod](req, { params: Promise.resolve(param) })).status;
}

/** Svarar 400 på en tom kropp innan den vet vad som ska göras; prövas för sig i sina egna tester. */
const LASER_FORST = new Set(["app/api/v1/poc/demo/route.ts"]);
/** En läsare får göra det här: exporten av en design läser bara, och ligger i bolaget. */
const LASAREN_FAR = new Set(["app/api/v1/craft/export/route.ts", "app/api/v1/craft/export/[id]/route.ts"]);

test("en läsare, ett klubbkonto och den som inte är inloggad nekas i varje route som ändrar något", async () => {
  const lasare = await inloggadSom("lasare");
  const klubb = await inloggadSom("klubb", "craft", ["aik"]);
  const slappta: string[] = [];
  for (const r of ROUTES) {
    if (UNDANTAG[r.fil] || LASER_FORST.has(r.fil)) continue;
    for (const metod of r.andrar)
      for (const [vem, kaka] of [["utan inloggning", undefined], ["läsare", lasare], ["klubb", klubb]] as const) {
        if (vem === "läsare" && LASAREN_FAR.has(r.fil)) continue;
        const status = await anropa(r.fil, metod, kaka).catch((e) => `fel: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
        if (status !== 401 && status !== 403) slappta.push(`${metod} ${r.fil} ${vem}: ${status}`);
      }
  }
  assert.deepEqual(slappta, []);
});

/**
 * Namnen på händelserna som koden skriver i `audit_events`: med `logga({ …, action: … })`, direkt i databasen, eller
 * genom en egen funktion i filen som tar händelsen som parametern `action`.
 */
function kontohandelser(kod: string): string[] {
  const ren = utanKommentarer(kod);
  const uttryck = [...ren.matchAll(/\blogga\(\s*\{([\s\S]*?)\}\s*(?:,\s*\w+\s*)?\)/g)].map((m) => /\baction:\s*([\s\S]*?)(?:,\s*(?:target|detail|userId|companyId)\b|$)/.exec(m[1])?.[1] ?? "");
  for (const [, kolumner, varden] of ren.matchAll(/INSERT INTO audit_events \(([^)]*)\) VALUES \(([^)]*)/g)) uttryck.push(varden.split(",")[kolumner.split(",").findIndex((k) => k.trim() === "action")] ?? "");
  for (const [, namn, parametrar] of ren.matchAll(/(?:function|const)\s+(\w+)\s*(?:=\s*(?:async\s*)?)?\(([^)]*\baction: string[^)]*)\)/g)) {
    const plats = parametrar.split(/,(?![^{<]*[}>])/).findIndex((p) => /\baction: string/.test(p));
    for (const a of ren.matchAll(new RegExp(`\\b${namn}\\(`, "g"))) uttryck.push(argument(ren.slice(a.index + a[0].length))[plats] ?? "");
  }
  return [...new Set(uttryck.flatMap((u) => [...u.matchAll(/["']([a-z]+(?:[_-][a-z]+)*)["'](?!\s+in\b)/g)].map((m) => m[1])))];
}

/** Argumenten i ett anrop, från tecknet efter dess första parentes. Kommatecken i text och i inre parenteser räknas inte. */
function argument(rest: string): string[] {
  const ut = [""];
  let djup = 0;
  let citat = "";
  for (const c of rest) {
    if (citat) citat = c === citat ? "" : citat;
    else if (/["'`]/.test(c)) citat = c;
    else if (/[([{]/.test(c)) djup++;
    else if (/[)\]}]/.test(c) && --djup < 0) break;
    else if (c === "," && !djup) {
      ut.push("");
      continue;
    }
    ut[ut.length - 1] += c;
  }
  return ut;
}

test("varje händelse om konton och inställningar har en text på Historik", () => {
  assert.deepEqual(kontohandelser('await logga({ userId: a, companyId: b, action: "aktiv" in d ? (d.aktiv ? "kalla_pa" : "kalla-av") : "ny", target: "mal" }, db);'), ["kalla_pa", "kalla-av", "ny"]);
  assert.deepEqual(kontohandelser(`query("INSERT INTO audit_events (user_id, action) VALUES ($1, 'export')", [x])`), ["export"]);
  assert.deepEqual(kontohandelser('const skriv = (v: Vem, action: string, id: string) => query("INSERT INTO audit_events (user_id, action, target) VALUES ($1, $2, \'mal\')", [v, action]); await skriv(v, av ? "kanal-av" : "kanal_pa", "annat");'), ["kanal-av", "kanal_pa"]);
  const alla = (dir: string): string[] => readdirSync(path.join(ROT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? alla(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : []));
  const skrivs = new Map<string, string>();
  for (const fil of [...alla("lib"), ...alla("app")]) {
    const kod = readFileSync(path.join(ROT, fil), "utf8");
    if (/audit_events|lib\/konto\/repo"|from "\.\/repo"/.test(kod)) for (const h of kontohandelser(kod)) skrivs.set(h, fil);
  }
  assert.ok(skrivs.size > 25, `hittade bara ${skrivs.size}`);
  const utan = [...skrivs].filter(([h]) => !Object.hasOwn(KONTO_HANDELSER, h)).map(([h, fil]) => `${h} (${fil})`);
  assert.deepEqual(utan, [], "skriv in händelsens text i lib/konto/handelser.ts, annars visas dess interna namn");
});
