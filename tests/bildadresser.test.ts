import "./hjalp";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { glomEgnaKlubbar } from "@/lib/koppling/bildatkomst";
import { pocClub } from "@/lib/poc/build";
import { pocCatalog } from "@/lib/poc/catalog";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { glomProfiler } from "@/lib/register/profil";
import { godkannKlubb, laggTillKlubb } from "@/lib/register/klubbar";
import { stang, testdatabas, tomKonton } from "./hjalp";
import { inloggadSom } from "./konton";

/** Varje bildadress som tar en klubbs id: ett annat bolags egen klubb syns inte, varken namnet, färgerna eller märket. */

const ROT = path.resolve(import.meta.dirname, "..");
let egen = "";
const tom = () => query("TRUNCATE designs, club_products, club_registry CASCADE");

before(async () => {
  await testdatabas();
  await tom();
  await tomKonton();
  egen = (await laggTillKlubb({ namn: "Hemliga Provklubben", farger: ["#123456", "#FEDCBA"] }, "u1", "manuell", undefined, "merch-mechanics")).id;
  assert.equal(await godkannKlubb(egen, "u1"), true);
  glomEgnaKlubbar();
  glomProfiler();
  assert.ok(await pocClub(egen), "klubben går att rita");
});
after(async () => {
  await tom();
  glomEgnaKlubbar();
  glomProfiler();
  await stang();
});

type Fall = { param: Record<string, string>; fraga: string };
type Prov = { design: string; sku: string; garment: string };
/** Adressen och ett anrop som ritar klubben. Null när det inte går att göra här (New Waves plagg är inte hämtade). */
const ADRESSER: Record<string, (p: Prov) => Fall> = {
  "app/api/v1/craft/designs/[id]/art/route.ts": (p) => ({ param: { id: p.design }, fraga: `?c=${egen}` }),
  "app/api/v1/craft/designs/[id]/mockup/route.ts": (p) => ({ param: { id: p.design }, fraga: `?c=${egen}&p=${p.sku}&s=480` }),
  "app/api/v1/craft/halsduk/route.ts": () => ({ param: {}, fraga: `?c=${egen}&s=480` }),
  "app/api/v1/craft/mockup/route.ts": (p) => ({ param: {}, fraga: `?d=${p.design}&c=${egen}&p=${p.sku}&g=${p.garment}&s=480` }),
  "app/api/v1/nwg/tryck/[fil]/route.ts": (p) => ({ param: { fil: "forhandsvisning.png" }, fraga: `?spec=${Buffer.from(JSON.stringify({ v: 1, kind: "plagg", club: { id: egen }, product: { baseId: p.sku, garment: `#${p.garment}` }, print: { zone: "brost", widthCm: 20 }, design: { type: "ordmall", wordmark: { template: "kapsel" } } })).toString("base64url")}` }),
  "app/api/v1/newwave/registry/[id]/[file]/route.ts": () => ({ param: { id: egen, file: "logo.png" }, fraga: "" }),
  "app/api/v1/newwave/clubshop/[id]/foto/[file]/route.ts": () => ({ param: { id: egen, file: "0.jpg" }, fraga: "" }),
  "app/api/v1/newwave/clubshop/[id]/kollektion/[file]/route.ts": () => ({ param: { id: egen, file: "0.jpg" }, fraga: "" }),
  "app/api/v1/newwave/wordmark/route.ts": () => ({ param: {}, fraga: `?t=kapsel&c=${egen}&s=480&v=light` }),
  "app/api/v1/newwave/wordmark/social/route.ts": () => ({ param: {}, fraga: `?t=kapsel&c=${egen}&s=480&v=light&f=profil` }),
  "app/api/v1/newwave/wordmark/export/route.ts": () => ({ param: {}, fraga: `?t=kapsel&c=${egen}&s=480&v=light&p=p001&m=screentryck` }),
  "app/api/v1/newwave/mockup/route.ts": () => ({ param: {}, fraga: `?p=p001&s=480&l=${encodeURIComponent(`/api/v1/newwave/wordmark?t=kapsel&c=${egen}&v=light`)}` }),
  "app/api/v1/register/[id]/logga/route.ts": () => ({ param: { id: egen }, fraga: "" }),
};
/** Prövar klubben på ett annat sätt, eller tar inte emot en klubb utifrån. */
const ANNAN_KONTROLL: Record<string, string> = {
  "app/api/v1/b2b/bilder/[klubb]/[run]/route.ts": "Klubbarna den inloggade når (insyn och tillatnaKlubbar).",
  "app/api/v1/b2b/forslag/bild/route.ts": "Klubbarna den inloggade når (anvandarensTillatna).",
  "app/api/v1/bildmallar/korning/[id]/bild/[club]/route.ts": "Bara bilderna i bolagets egen körning.",
  "app/api/v1/brand/[clubId]/[file]/route.ts": "Demons klubbar, som står i koden.",
  "app/api/v1/newwave/grasrot/[id]/[file]/route.ts": "Föreningarna i Gräsrot 360, som står i koden.",
};

const under = (dir: string): string[] => readdirSync(path.join(ROT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? under(`${dir}/${d.name}`) : d.name === "route.ts" ? [`${dir}/${d.name}`] : []));

test("varje bildadress som tar en klubb är med i provet", () => {
  const bild = /image\/|\.type\b|\btype:/;
  const klubb = /\b(?:mockupKlubb|pocClub|farSeKlubb|farSeAdress|parseWordmarkQuery|CLUB_ID|CLUBS|grasrotClub|tillatnaKlubbar|anvandarensTillatna)\b/;
  const alla = under("app/api").filter((f) => {
    const kod = readFileSync(path.join(ROT, f), "utf8");
    return /export (?:async function|const) GET\b/.test(kod) && /new Response\(new Uint8Array\(|new Response\(fil|svar\(/.test(kod) && bild.test(kod) && klubb.test(kod);
  });
  assert.deepEqual(alla.filter((f) => !ADRESSER[f] && !ANNAN_KONTROLL[f]), []);
  for (const f of Object.keys(ADRESSER)) assert.match(readFileSync(path.join(ROT, f), "utf8"), /farSe(?:Klubb|Adress)\(req/, f);
});

test("en administratör i ett annat bolag får ingen bild av klubben, men bolaget självt får den", { timeout: 300_000 }, async (t) => {
  const plagg = pocCatalog().find((p) => p.kind === "plagg");
  if (!plagg) return t.skip("New Waves sortiment är inte hämtat här");
  const png = await sharp({ create: { width: 60, height: 60, channels: 4, background: "#111111" } }).png().toBuffer();
  const design = async (companyId: string) => (await insertDesign({ name: "Prov", source: { type: "fil", artUrl: `data:image/png;base64,${png.toString("base64")}` }, companyId })).id;
  const [craft, mm] = [await inloggadSom("admin"), await inloggadSom("admin", "merch-mechanics")];
  const garment = (plagg.colors?.[0]?.hex ?? "#1B2A4A").slice(1).toUpperCase();
  const svar = async (fil: string, cookie: string, p: Prov) => {
    const { param, fraga } = ADRESSER[fil](p);
    const { GET } = (await import(path.join(ROT, fil))) as { GET: (r: Request, c: unknown) => Promise<Response> };
    return (await GET(new Request(`http://localhost/${fil}${fraga}`, { headers: { cookie } }), { params: Promise.resolve(param) })).status;
  };
  const [deras, vara] = [{ design: await design("craft"), sku: plagg.sku, garment }, { design: await design("merch-mechanics"), sku: plagg.sku, garment }];
  for (const fil of Object.keys(ADRESSER)) assert.equal(await svar(fil, craft, deras), 404, fil);
  // Kontrollen är inte bara att allt nekas: bolaget får bilderna av sin egen klubb.
  for (const fil of ["art", "mockup"].map((x) => `app/api/v1/craft/designs/[id]/${x}/route.ts`).concat("app/api/v1/nwg/tryck/[fil]/route.ts")) assert.equal(await svar(fil, mm, vara), 200, fil);
  // Förhandsvisningen av trycket bär designens id i adressen: ett annat bolags uppladdade design ritas inte på den egna klubben.
  const tryck = async (id: string) => {
    const spec = { v: 1, kind: "plagg", club: { id: egen }, product: { sku: plagg.sku, baseId: plagg.sku, garment: `#${garment}` }, print: { zone: "brost", sizeCm: 20 }, design: { type: "fil", id, name: "Prov" } };
    const { GET } = await import("@/app/api/v1/nwg/tryck/[fil]/route");
    return (await GET(new Request(`http://localhost/x?spec=${Buffer.from(JSON.stringify(spec)).toString("base64url")}`, { headers: { cookie: mm } }), { params: Promise.resolve({ fil: "forhandsvisning.png" }) })).status;
  };
  assert.equal(await tryck(deras.design), 404);
  assert.equal(await tryck(vara.design), 200);
});
