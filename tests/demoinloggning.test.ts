import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { stang, testdatabas, tomKonton } from "./hjalp";
import "next/dist/server/node-environment";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { POST } from "@/app/api/v1/poc/demo/route";
import { decodeSession, login, SESSION_COOKIE } from "@/lib/poc/auth";
import { inloggadSom } from "./konton";

/** Den guidade demons start: vem som får vilka roller i den gamla kakan (lib/poc/auth.ts). */

const fore = process.env.KONTON;
before(testdatabas);
beforeEach(tomKonton);
after(async () => {
  if (fore === undefined) delete process.env.KONTON;
  else process.env.KONTON = fore;
  await stang();
});

/** Kör som i ett anrop med kakorna, och ger det som skrevs i den gamla kakan (null när inget skrevs). */
async function med<T>(kakor: string, gor: () => Promise<T>): Promise<{ svar: T; kaka: string | null }> {
  const burk = new Map(kakor.split(";").map((k) => [k.slice(0, k.indexOf("=")).trim(), k.slice(k.indexOf("=") + 1).trim()]));
  let kaka: string | null = null;
  const jar = {
    get: (namn: string) => (burk.has(namn) ? { name: namn, value: burk.get(namn) } : undefined),
    set: (namn: string, varde: string) => {
      burk.set(namn, varde);
      if (namn === SESSION_COOKIE) kaka = varde;
    },
  };
  const svar = await workAsyncStorage.run({ route: "/prov" } as never, () => workUnitAsyncStorage.run({ type: "request", phase: "action", cookies: jar, userspaceMutableCookies: jar } as never, gor));
  return { svar, kaka };
}
const starta = async (kakor: string, password?: string) => {
  const { svar, kaka } = await med(kakor, () => POST(new Request("http://localhost/api/v1/poc/demo", { method: "POST", headers: { cookie: kakor }, body: JSON.stringify({ action: "start", ...(password === undefined ? {} : { password }) }) })));
  return { status: svar.status, roller: kaka === null ? null : decodeSession(kaka).map((s) => s.role) };
};

test("ett personligt konto får inte Crafts roll i kakan av att starta demon", async () => {
  assert.deepEqual(await starta(await inloggadSom("designer", "merch-mechanics")), { status: 404, roller: null });
  assert.deepEqual(await starta(await inloggadSom("admin", "merch-mechanics")), { status: 404, roller: null });
  for (const roll of ["designer", "granskare", "lasare", "klubb"] as const) assert.deepEqual(await starta(await inloggadSom(roll)), { status: 401, roller: null }, roll);
  assert.deepEqual(await starta(await inloggadSom("admin")), { status: 200, roller: ["stickeri", "tryckeri"] });
});

test("Crafts lösenord och den gemensamma inloggningen ger alla tre rollerna, som förut", async () => {
  assert.deepEqual(await starta("", "fel"), { status: 401, roller: null });
  assert.deepEqual(await starta(""), { status: 401, roller: null });
  assert.deepEqual(await starta("", "demo-craft"), { status: 200, roller: ["craft", "stickeri", "tryckeri"] });
  const { kaka } = await med("", () => login("craft", "demo-craft"));
  assert.deepEqual(await starta(`${SESSION_COOKIE}=${kaka}`), { status: 200, roller: ["craft", "stickeri", "tryckeri"] });
  // Bara stickeriets lösenord räcker inte.
  const { kaka: stickeriet } = await med("", () => login("stickeri", "demo-stickeri"));
  assert.deepEqual(await starta(`${SESSION_COOKIE}=${stickeriet}`), { status: 401, roller: null });
});

test("när konton krävs startar bara en administratör i Craft demon, med producenternas roller", async () => {
  const { kaka } = await med("", () => login("craft", "demo-craft"));
  process.env.KONTON = "pa";
  assert.deepEqual(await starta("", "demo-craft"), { status: 401, roller: null });
  assert.deepEqual(await starta(`${SESSION_COOKIE}=${kaka}`), { status: 401, roller: null });
  assert.deepEqual(await starta(await inloggadSom("designer")), { status: 401, roller: null });
  assert.deepEqual(await starta(await inloggadSom("admin")), { status: 200, roller: ["stickeri", "tryckeri"] });
  delete process.env.KONTON;
});
