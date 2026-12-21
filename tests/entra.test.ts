import "./hjalp";
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { entraStart, entraSvar } from "@/lib/konto/entra";
import { anvandareMedEpost, medlemskap, sattRoll, skapaAnvandare } from "@/lib/konto/repo";
import { query } from "@/lib/poc/db";
import { stang, testdatabas, tomKonton } from "./hjalp";

/**
 * Inloggningen med Entra prövas mot en egen utfärdare på den lokala datorn: samma steg som mot Microsoft
 * (upptäckt, auktoriseringskod, PKCE, signerat id-token med nonce), men med tokens som testet själv ger ut.
 */

const NYCKEL = "testnyckel";
const CLIENT = "klient-123";
const SVARSADRESS = "http://localhost:3210/konto/entra/svar";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: "jwk" }) as Record<string, string>), kid: "nyckel-1", alg: "RS256", use: "sig" };

let server: Server;
let issuer = "";
/** Det nästa id-token ska innehålla (utöver iss, aud, nonce och tider). */
let nasta: Record<string, unknown> = {};
const nonces = new Map<string, string>();

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(claims: Record<string, unknown>) {
  const head = b64({ alg: "RS256", typ: "JWT", kid: "nyckel-1" });
  const body = b64(claims);
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}

before(async () => {
  await testdatabas();
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const json = (o: unknown) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(o));
    };
    if (url.pathname.endsWith("/.well-known/openid-configuration"))
      return json({ issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, response_types_supported: ["code"], subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"], code_challenge_methods_supported: ["S256"] });
    if (url.pathname.endsWith("/jwks")) return json({ keys: [jwk] });
    if (url.pathname.endsWith("/token")) {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const p = new URLSearchParams(body);
        const nonce = nonces.get(p.get("code") ?? "");
        if (!nonce || !p.get("code_verifier")) {
          res.statusCode = 400;
          return json({ error: "invalid_grant" });
        }
        const nu = Math.floor(Date.now() / 1000);
        json({ access_token: "at", token_type: "Bearer", expires_in: 3600, id_token: jwt({ iss: issuer, aud: CLIENT, nonce, iat: nu, exp: nu + 600, ...nasta }) });
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  issuer = `http://127.0.0.1:${port}/tenant-1/v2.0`;
  process.env.ENTRA_ISSUER = issuer;
  process.env.ENTRA_CLIENT_ID = CLIENT;
  process.env.ENTRA_CLIENT_SECRET = "hemligt";
});
beforeEach(tomKonton);
after(async () => {
  server.close();
  await stang();
});

/** Startar en inloggning och ger svaret som Microsoft skulle skicka tillbaka, med koden kopplad till inloggningens nonce. */
async function logga(claims: Record<string, unknown>, till: string | null = "/newwave/craft") {
  const { url, tillstand } = await entraStart(NYCKEL, SVARSADRESS, till);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), SVARSADRESS);
  const kod = `kod-${Math.random().toString(36).slice(2)}`;
  nonces.set(kod, url.searchParams.get("nonce")!);
  nasta = claims;
  const tillbaka = new URL(`http://intern-värd:8080/konto/entra/svar?code=${kod}&state=${url.searchParams.get("state")}`);
  return { tillbaka, tillstand };
}

test("en ny medarbetare med approllen craft.designer får ett konto och rollen", async () => {
  const { tillbaka, tillstand } = await logga({ sub: "sub-anna", email: "anna@craft.se", name: "Anna Berg", roles: ["craft.designer"] });
  const ut = await entraSvar(NYCKEL, tillbaka, tillstand, SVARSADRESS);
  assert.equal(ut.ok, true);
  const anna = await anvandareMedEpost("anna@craft.se");
  assert.equal(anna?.name, "Anna Berg");
  assert.deepEqual(
    (await medlemskap(anna!.id)).map((m) => [m.companyId, m.role, m.source]),
    [["craft", "designer", "entra"]],
  );
  assert.equal(ut.ok && ut.till, "/newwave/craft");
});

test("en grupp i Entra ger roll via tabellen", async () => {
  await query("INSERT INTO entra_roles (value, company_id, role) VALUES ('grupp-mm', 'merch-mechanics', 'granskare')");
  const { tillbaka, tillstand } = await logga({ sub: "sub-bo", email: "bo@mm.se", groups: ["grupp-mm", "grupp-annat"] });
  const ut = await entraSvar(NYCKEL, tillbaka, tillstand, SVARSADRESS);
  assert.ok(ut.ok);
  assert.deepEqual(
    ut.memberships.map((m) => [m.companyId, m.role]),
    [["merch-mechanics", "granskare"]],
  );
});

test("utan roll från Entra och utan inbjudan: nekad, och inget konto skapas", async () => {
  const { tillbaka, tillstand } = await logga({ sub: "sub-x", email: "x@extern.se", roles: [] });
  assert.deepEqual(await entraSvar(NYCKEL, tillbaka, tillstand, SVARSADRESS), { ok: false, fel: "ingen-roll" });
  assert.equal(await anvandareMedEpost("x@extern.se"), null);
});

test("en inbjuden användare utan roll i Entra loggar in med den roll administratören gav", async () => {
  const u = await skapaAnvandare({ email: "cecilia@craft.se", name: "Cecilia" });
  await sattRoll(u.id, "craft", "granskare");
  const { tillbaka, tillstand } = await logga({ sub: "sub-cecilia", preferred_username: "Cecilia@Craft.se", roles: [] });
  const ut = await entraSvar(NYCKEL, tillbaka, tillstand, SVARSADRESS);
  assert.ok(ut.ok);
  assert.equal(ut.userId, u.id);
  assert.deepEqual(
    ut.memberships.map((m) => [m.companyId, m.role, m.source]),
    [["craft", "granskare", "manuell"]],
  );
});

test("fel tillstånd, påhittad kaka eller saknad kaka avvisas", async () => {
  const { tillbaka, tillstand } = await logga({ sub: "sub-y", email: "y@craft.se", roles: ["craft.admin"] });
  const fel = new URL(tillbaka);
  fel.searchParams.set("state", "nagot-annat");
  assert.deepEqual(await entraSvar(NYCKEL, fel, tillstand, SVARSADRESS), { ok: false, fel: "svar" });
  assert.deepEqual(await entraSvar(NYCKEL, tillbaka, undefined, SVARSADRESS), { ok: false, fel: "tillstand" });
  assert.deepEqual(await entraSvar("annan-nyckel", tillbaka, tillstand, SVARSADRESS), { ok: false, fel: "tillstand" });
  assert.equal(await anvandareMedEpost("y@craft.se"), null);
});

test("ett id-token med fel nonce avvisas", async () => {
  const { tillbaka, tillstand } = await logga({ sub: "sub-z", email: "z@craft.se", roles: ["craft.admin"] });
  nonces.set(tillbaka.searchParams.get("code")!, "fel-nonce");
  assert.deepEqual(await entraSvar(NYCKEL, tillbaka, tillstand, SVARSADRESS), { ok: false, fel: "svar" });
});

test("den första administratören kommer in från Microsoft utan roll och utan inbjudan", async () => {
  process.env.FORSTA_ADMIN = "forsta@exempel.se:craft";
  try {
    const { tillbaka, tillstand } = await logga({ sub: "sub-forsta", email: "forsta@exempel.se", name: "Första" });
    const ut = await entraSvar(NYCKEL, tillbaka, tillstand, SVARSADRESS);
    assert.ok(ut.ok);
    assert.deepEqual(
      ut.memberships.map((m) => [m.companyId, m.role, m.source]),
      [["craft", "admin", "manuell"]],
    );
    const andra = await logga({ sub: "sub-annan", email: "annan@exempel.se", name: "Annan" });
    assert.deepEqual(await entraSvar(NYCKEL, andra.tillbaka, andra.tillstand, SVARSADRESS), { ok: false, fel: "ingen-roll" });
  } finally {
    delete process.env.FORSTA_ADMIN;
  }
});
