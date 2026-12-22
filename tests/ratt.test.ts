import "./hjalp";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { POST as nyDesign } from "@/app/api/v1/craft/designs/route";
import { POST as omvandla } from "@/app/api/v1/newwave/wordmark/convert/route";
import { POST as las } from "@/app/api/v1/newwave/wordmark/read/route";
import { POST as sparaMall } from "@/app/api/v1/newwave/wordmark/templates/route";
import { kontoNyckel, KAKA } from "@/lib/konto/kaka";
import { sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { query } from "@/lib/poc/db";
import { insertDesign } from "@/lib/poc/store";
import { RATT_HUVUD, rattUr } from "@/lib/ratt";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Rätten att använda en uppladdad design bekräftas på servern (leverantörssvaret 5.4.1 och 5.4.3): innan filen omvandlas,
 * innan den läses av AI-modellen och innan den sparas. Ingen AI-modell anropas här.
 */

before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await query("TRUNCATE designs, club_products, design_events CASCADE");
});
after(stang);

const NU = () => new Date().toISOString();
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><path d="M5 5H95V55H5Z" fill="#1B4F9C"/></svg>`;
async function som(roll: Roll, bolag = "craft"): Promise<string> {
  const a = await skapaAnvandare({ email: `${roll}-${bolag}@exempel.se`, name: roll });
  await sattRoll(a.id, bolag, roll);
  const s = await skapaSession(a.id, "test", bolag);
  return `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}`;
}
const form = (falt: Record<string, string>) => {
  const f = new FormData();
  f.set("name", "Egen design");
  f.set("file", new File([SVG], "design.svg", { type: "image/svg+xml" }));
  for (const [k, v] of Object.entries(falt)) f.set(k, v);
  return f;
};
const post = (kaka: string, body: FormData | string | object, headers: Record<string, string> = {}) =>
  new Request("http://localhost/x", { method: "POST", headers: { cookie: kaka, ...headers }, body: body instanceof FormData || typeof body === "string" ? body : JSON.stringify(body) });

test("en bekräftelse är en tidpunkt, inget annat", () => {
  assert.equal(rattUr("1"), null);
  assert.equal(rattUr("ja"), null);
  assert.equal(rattUr(null), null);
  assert.equal(rattUr("2999-01-01T00:00:00.000Z"), null);
  const nu = NU();
  assert.equal(rattUr(nu), nu);
});

test("en uppladdad design utan bekräftad rätt nekas och sparas inte", async () => {
  const kaka = await som("designer");
  for (const falt of [{}, { ratt: "" }, { ratt: "1" }] as Record<string, string>[]) {
    const nej = await nyDesign(post(kaka, form(falt)));
    assert.equal(nej.status, 400);
    assert.match(((await nej.json()) as { error: string }).error, /rätt att använda/);
  }
  assert.equal((await query("SELECT 1 FROM designs")).length, 0);

  const nu = NU();
  const ja = await nyDesign(post(kaka, form({ ratt: nu })));
  assert.equal(ja.status, 200);
  const { design } = (await ja.json()) as { design: { id: string } };
  const [rad] = await query("SELECT source FROM designs WHERE id = $1", [design.id]);
  assert.equal((rad.source as { rights: string }).rights, nu);
  assert.equal((await query("SELECT detalj->>'rattBekraftad' AS r FROM design_events WHERE design_id = $1", [design.id]))[0].r, nu);
});

test("förra säsongens fil bär sin bekräftelse med sig, men bara i det egna bolaget", async () => {
  const kaka = await som("designer");
  const nu = NU();
  const { design } = (await (await nyDesign(post(kaka, form({ ratt: nu })))).json()) as { design: { id: string } };
  const igen = (await (await nyDesign(post(kaka, form({ fran: design.id })))).json()) as { design: { id: string } };
  assert.equal((((await query("SELECT source FROM designs WHERE id = $1", [igen.design.id]))[0].source) as { rights: string }).rights, nu);
  const annat = await insertDesign({ name: "Annans", source: { type: "fil", artUrl: "data:image/png;base64,AA==", rights: nu }, companyId: "merch-mechanics" });
  assert.equal((await nyDesign(post(kaka, form({ fran: annat.id })))).status, 400);
  assert.equal((await nyDesign(post(kaka, form({ fran: "ds-finns-inte" })))).status, 400);
});

test("omvandlingen och läsagenten kräver inloggning och bekräftad rätt", async () => {
  const kaka = await som("designer");
  assert.equal((await omvandla(post("", SVG, { [RATT_HUVUD]: NU() }))).status, 401);
  assert.equal((await omvandla(post(kaka, SVG))).status, 400);
  assert.equal((await omvandla(post(kaka, SVG, { [RATT_HUVUD]: "1" }))).status, 400);
  // Med rätten bekräftad är det filen som avgör: tom fil nekas av omvandlingen själv.
  assert.match(((await (await omvandla(post(kaka, "", { [RATT_HUVUD]: NU() }))).json()) as { error: string }).error, /tom/);

  const png = "data:image/png;base64,AAAA";
  const fil = { name: "a.svg", candidates: [{ i: 0, kind: "text", text: "IF", box: [0, 0, 1, 1], colors: [], shapes: 1 }], image: png, annotated: png };
  assert.equal((await las(post("", { ...fil, ratt: NU() }))).status, 401);
  const nej = await las(post(kaka, fil));
  assert.equal(nej.status, 400);
  assert.match(((await nej.json()) as { error: string }).error, /rätt att använda/);
  // Med rätten kommer frågan fram till läsagenten, som saknar nyckel här.
  if (!process.env.OPENAI_API_KEY) assert.equal((await las(post(kaka, { ...fil, ratt: NU() }))).status, 503);
});

test("ett uppladdat wordmark sparas bara med bekräftad rätt", async () => {
  const kaka = await som("designer");
  const mall = { id: "prov", name: "Prov" };
  const nej = await sparaMall(post(kaka, { template: mall, source: "import" }));
  assert.equal(nej.status, 400);
  assert.match(((await nej.json()) as { error: string }).error, /rätt att använda/);
  assert.match(((await (await sparaMall(post(kaka, { template: mall, source: "import", kopia: "finns-inte" }))).json()) as { error: string }).error, /rätt att använda/);
  // Med rätten, eller som kopia av ett sparat wordmark, är det formatet som prövas.
  for (const extra of [{ template: { ...mall, made: { rights: { at: NU() } } } }, { template: mall, kopia: "kapsel" }])
    assert.match(((await (await sparaMall(post(kaka, { source: "import", ...extra }))).json()) as { error: string }).error, /formatet/);
});
