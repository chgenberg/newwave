import "./hjalp";
import { iAnrop } from "./begaran";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fyllI } from "@/app/newwave/craft/register/actions";
import { taEmotAnmalan } from "@/lib/ai/anmalan";
import { KAKA, kontoNyckel } from "@/lib/konto/kaka";
import { inloggning, sattRatt, sattRoll, skapaAnvandare, skapaSession } from "@/lib/konto/repo";
import type { Ratt, Roll } from "@/lib/konto/roller";
import { sessionskaka } from "@/lib/konto/token";
import { glomEgnaKlubbar } from "@/lib/koppling/bildatkomst";
import { query } from "@/lib/poc/db";
import { godkannKlubb, laggTillKlubb, regKlubb } from "@/lib/register/klubbar";
import { stang, testdatabas, tomKonton } from "./hjalp";

/** Det administratören ändrat för en person gäller före rollens standard (lib/konto/roller.ts). */

const tom = () => query("TRUNCATE club_registry, ai_anmalan CASCADE");
before(testdatabas);
beforeEach(async () => {
  await tomKonton();
  await tom();
  glomEgnaKlubbar();
});
after(async () => {
  await tom();
  await stang();
});

/** En inloggad person med rollen och det administratören har ändrat. */
async function person(roll: Roll, val: Partial<Record<Ratt, boolean>> = {}) {
  const u = await skapaAnvandare({ email: `${roll}-${Object.keys(val).join("-")}@exempel.se` });
  await sattRoll(u.id, "craft", roll);
  for (const [r, pa] of Object.entries(val)) assert.equal(await sattRatt(u.id, "craft", r as Ratt, pa, null), true);
  const s = await skapaSession(u.id, "test", "craft");
  return { id: s.id, kaka: `${KAKA}=${sessionskaka(kontoNyckel(), s.id, s.expiresAt.getTime())}` };
}

test("Fyll i godkänner bara när personen själv får godkänna, vad rollen än brukar få", async () => {
  const klubb = async (namn: string) => {
    const k = await laggTillKlubb({ namn }, "u1", "manuell", undefined, "craft");
    assert.equal(await godkannKlubb(k.id, "u1"), true);
    return k.id;
  };
  const fyll = async (kaka: string, id: string) => {
    const { svar } = await iAnrop(kaka, () => fyllI(id, { smeknamn: "Provet" }));
    return [svar && "ok" in svar ? svar.ok : svar, (await regKlubb(id))?.status];
  };
  assert.deepEqual(await fyll((await person("lasare", { redigera: true, godkanna: true })).kaka, await klubb("Ett")), ["Klart", "godkand"]);
  assert.deepEqual(await fyll((await person("designer", { godkanna: true })).kaka, await klubb("Två")), ["Klart", "godkand"]);
  assert.deepEqual(await fyll((await person("designer")).kaka, await klubb("Tre")), ["Väntar på granskning", "andrad"]);
  assert.deepEqual(await fyll((await person("admin")).kaka, await klubb("Fyra")), ["Klart", "godkand"]);
});

test("anmälan i portalen: den som når portalen får anmäla, andra inte", async () => {
  const anmal = async (p: { id: string }) => "ok" in (await taEmotAnmalan({ sida: "portal", meddelande: "Bilden saknar märkning" }, await inloggning(p.id)));
  assert.equal(await anmal(await person("designer")), false);
  assert.equal(await anmal(await person("designer", { bestalla: true })), true, "personal som får beställa är också i portalen");
  assert.equal(await anmal(await person("klubb")), true);
  assert.equal(await anmal(await person("klubb", { bestalla: false })), true, "ser fortfarande sina ordrar och sitt material");
});

test("ingen kontroll i appen går på rollens standard", () => {
  const ROT = path.resolve(import.meta.dirname, "..");
  const under = (dir: string): string[] => readdirSync(path.join(ROT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? under(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : []));
  const med = ["app", "components", "lib"].flatMap(under).filter((f) => f !== "lib/konto/roller.ts" && /\bkan\((?:\w+\.)*(?:roll|role)\b/.test(readFileSync(path.join(ROT, f), "utf8")));
  assert.deepEqual(med, []);
});
