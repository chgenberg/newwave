// Bygger om stilarna för en design och hämtar tryckfilen och placeringsbilden för varje, för att titta på dem.
//   node scripts/nwg-stil-prov.mjs --base http://localhost:3300 --design <id> --ut <mapp>
// Lösenorden läses ur miljön (CRAFT_PASSWORD, DEMO_PASSWORD) och skrivs aldrig ut. Inget laddas upp.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg("base", "http://localhost:3300").replace(/\/$/, "");
const UT = arg("ut", "nwg-stil-ut");
const designId = arg("design");
const CRAFT = process.env.CRAFT_PASSWORD || (/localhost/.test(BASE) ? "demo-craft" : "");
if (!designId || !CRAFT) throw new Error("Ange --design och sätt CRAFT_PASSWORD");
await mkdir(UT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" });
if (process.env.DEMO_PASSWORD) await ctx.addCookies([{ name: "nw-access", value: createHash("sha256").update(`nw-access:${process.env.DEMO_PASSWORD}`).digest("hex"), domain: new URL(BASE).hostname, path: "/" }]);
const page = await ctx.newPage();
await page.goto(`${BASE}/logga-in?roll=craft&next=/newwave/craft/integration`, { waitUntil: "domcontentloaded" });
const field = page.locator("input[type=password]");
if (await field.count()) {
  await field.fill(CRAFT);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/logga-in"), { timeout: 60_000 }), field.press("Enter")]);
}
const api = (method, url, body) =>
  page.evaluate(
    async ([m, u, b]) => {
      const res = await fetch(u, { method: m, ...(b ? { headers: { "content-type": "application/json" }, body: JSON.stringify(b) } : {}) });
      if ((res.headers.get("content-type") ?? "").includes("json")) return { status: res.status, json: await res.json().catch(() => null) };
      const buf = new Uint8Array(await res.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { status: res.status, b64: btoa(bin) };
    },
    [method, url, body ?? null],
  );
// Allt byggs om, en klubb i taget (ett anrop tar högst 60 stilar).
const klubbar = [...new Set(((await api("GET", `/api/v1/craft/nwg/forbered?designId=${designId}`)).json?.stilar ?? []).map((s) => s.clubId))];
for (const clubId of klubbar) {
  const f = await api("POST", "/api/v1/craft/nwg/forbered", { designId, clubId, max: 60, bara: "alla" });
  if (f.status !== 200) throw new Error(`förbered svarade ${f.status}: ${f.json?.error}`);
}
const stilar = (await api("GET", `/api/v1/craft/nwg/forbered?designId=${designId}`)).json?.stilar ?? [];
for (const s of stilar) {
  console.log(`${s.status.padEnd(10)} ${s.referens}/${s.produktnummer} · ${s.matt ? `${s.matt.yta}, ${s.matt.breddCm} × ${s.matt.hojdCm} cm, ${s.matt.farg}, ${s.matt.marke || "inget märke"}, ${s.matt.granskad}` : ""}${s.problem.length ? ` · ${s.problem.join("; ")}` : ""}`);
  for (const vad of ["tryck", "placering"]) {
    const f = await api("GET", `/api/v1/craft/nwg/stil/${encodeURIComponent(s.clubProductId)}/fil/${vad}`);
    if (f.b64) await writeFile(path.join(UT, `${s.clubId}-${s.produktnummer}-${vad}.pdf`), Buffer.from(f.b64, "base64"));
  }
}
await browser.close();
