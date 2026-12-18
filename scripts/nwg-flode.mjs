// Provar hela flödet mot New Waves Merch API utan att ladda upp något: hämtar sortimentet, publicerar en design på
// New Waves blankplagg för några klubbar, kontrollerar mockuperna, förbereder stilarna (tryckfil, placeringsbild,
// produktbilder, JSON), läser filerna och tittar på sidorna – också produkten i 3D.
//
//   node scripts/nwg-flode.mjs --base http://localhost:3300 --ut <mapp>
//   CRAFT_PASSWORD=… DEMO_PASSWORD=… node scripts/nwg-flode.mjs --base https://www.nextwaveproduction.se --ut <mapp>
//
// Skriptet skapar riktig data där det körs: en design som heter "Prov New Wave …" och dess klubbprodukter.
// Lösenorden läses ur miljön och skrivs aldrig ut. Inget anrop går till New Wave härifrån: det gör servern (bara GET).
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg("base", "http://localhost:3300").replace(/\/$/, "");
const UT = arg("ut", "nwg-flode-ut");
const CLUBS = arg("klubbar", "linghems-sportklubb,stangebro-united,ik-ostria-lambohov").split(",");
const SKUS = arg("plagg", "3410010,3440010,120282,3450010,3420010").split(",");
const MALL = arg("mall", "retro-skript");
const SYNKA = process.argv.includes("--synka");
const local = /localhost|127\.0\.0\.1/.test(BASE);
const CRAFT = process.env.CRAFT_PASSWORD || (local ? "demo-craft" : "");
if (!CRAFT) throw new Error("Sätt CRAFT_PASSWORD i miljön");

await mkdir(UT, { recursive: true });
const rader = [];
let fel = 0;
const ok = (text) => (rader.push(`ok    ${text}`), console.log(`ok    ${text}`));
const miss = (text) => (fel++, rader.push(`FEL   ${text}`), console.log(`FEL   ${text}`));
const kolla = (villkor, text, annars = "") => (villkor ? ok(text) : miss(`${text}${annars ? ` – ${annars}` : ""}`));

const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" });
if (process.env.DEMO_PASSWORD) {
  const token = createHash("sha256").update(`nw-access:${process.env.DEMO_PASSWORD}`).digest("hex");
  await ctx.addCookies([{ name: "nw-access", value: token, domain: new URL(BASE).hostname, path: "/" }]);
}
const page = await ctx.newPage();
const sidfel = [];
page.on("pageerror", (e) => sidfel.push(e.message));
const bild = (namn) => page.screenshot({ path: path.join(UT, `${namn}.png`) });

// ── Inloggning som Craft ──────────────────────────────────────────────────────────────────────────────────────
await page.goto(`${BASE}/logga-in?roll=craft&next=/newwave/craft/integration`, { waitUntil: "domcontentloaded" });
const field = page.locator("input[type=password]");
if (await field.count()) {
  await field.fill(CRAFT);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/logga-in"), { timeout: 60_000 }), field.press("Enter")]);
}
kolla(page.url().includes("/newwave/craft/integration"), "Inloggad som Craft", page.url());

/** Anrop från sidan, med Crafts session. */
const api = (method, url, body) =>
  page.evaluate(
    async ([m, u, b]) => {
      const res = await fetch(u, { method: m, ...(b ? { headers: { "content-type": "application/json" }, body: JSON.stringify(b) } : {}) });
      const type = res.headers.get("content-type") ?? "";
      if (type.includes("json")) return { status: res.status, type, json: await res.json().catch(() => null) };
      const buf = new Uint8Array(await res.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { status: res.status, type, bytes: buf.length, b64: btoa(bin) };
    },
    [method, url, body ?? null],
  );
const fil = async (url) => {
  const r = await api("GET", url);
  return { ...r, data: r.b64 ? Buffer.from(r.b64, "base64") : null };
};

// ── 1. Sortimentet ───────────────────────────────────────────────────────────────────────────────────────────
let lage = await api("GET", "/api/v1/nwg/synk");
kolla(lage.status === 200 && lage.json?.lage?.redo, "Merch API:et är inställt", JSON.stringify(lage.json?.lage?.problem ?? lage.status));
kolla(lage.json?.lage?.skickar === false, "Uppladdningen är avstängd (bara hämtning)");
if (SYNKA || !lage.json?.plagg) {
  const t0 = Date.now();
  const s = await api("POST", "/api/v1/nwg/synk");
  kolla(s.status === 200 && s.json?.plagg > 0, `Sortimentet hämtat från New Wave: ${s.json?.plagg} plagg, ${s.json?.skuer} varianter, ${s.json?.bilder} bilder på ${Math.round((Date.now() - t0) / 1000)} s`, s.json?.error ?? String(s.status));
  lage = await api("GET", "/api/v1/nwg/synk");
}
kolla(lage.json?.plagg >= 14, `Sortimentet har ${lage.json?.plagg} plagg, hämtat ${lage.json?.synkadAt}`);
const katalog = (await api("GET", "/api/v1/catalog")).json;
const nwg = (katalog?.products ?? []).filter((p) => /^\d+$/.test(p.sku));
kolla(nwg.length >= 14, `Katalogen har ${nwg.length} av New Waves plagg`, `av ${katalog?.products?.length}`);
for (const sku of SKUS) kolla(nwg.some((p) => p.sku === sku), `Plagget ${sku} finns i katalogen`);

// ── 2. Designen blir klubbarnas ──────────────────────────────────────────────────────────────────────────────
const namn = `Prov New Wave ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
const d = await api("POST", "/api/v1/craft/designs", { name: namn, template: MALL });
const designId = d.json?.design?.id;
kolla(Boolean(designId), `Designen "${namn}" skapad`, d.json?.error);
const pub = await api("POST", `/api/v1/craft/designs/${designId}/publish`, { clubIds: CLUBS, skus: SKUS });
kolla(pub.status === 200 && pub.json?.published === CLUBS.length * SKUS.length, `Publicerad: ${pub.json?.published} klubbprodukter för ${pub.json?.clubs} klubbar`, pub.json?.error ?? String(pub.status));
// Bildgranskaren ser varje plagg i sin färg innan något skapas; det den stoppar skapas inte och redovisas här.
kolla(!pub.json?.stoppadeAntal, "Bildgranskaren stoppade ingen produkt", (pub.json?.stoppade ?? []).map((s) => `${s.title}: ${s.skal ?? s.besked}`).join(" | "));

// ── 3. Stilarna förbereds för New Wave ───────────────────────────────────────────────────────────────────────
let kvar = 1;
const t0 = Date.now();
for (let varv = 0; kvar > 0 && varv < 12; varv++) {
  const f = await api("POST", "/api/v1/craft/nwg/forbered", { designId, max: 9 });
  if (f.status !== 200) {
    miss(`Förberedelsen svarade ${f.status}: ${f.json?.error}`);
    break;
  }
  kvar = f.json.kvar;
}
const stilar = (await api("GET", `/api/v1/craft/nwg/forbered?designId=${designId}`)).json?.stilar ?? [];
kolla(stilar.length === CLUBS.length * SKUS.length, `${stilar.length} stilar förberedda på ${Math.round((Date.now() - t0) / 1000)} s`);
const per = (s) => stilar.filter((x) => x.status === s).length;
kolla(per("fel") === 0, `Ingen stil gick fel att bygga (${per("förberedd")} förberedda, ${per("anmärkning")} med anmärkning)`, stilar.filter((x) => x.status === "fel").map((x) => x.problem.join("; ")).join(" | "));
for (const s of stilar.filter((x) => x.problem.length)) console.log(`      anmärkning ${s.referens}/${s.produktnummer}: ${s.problem.join("; ")}`);

// ── 4. Filerna som skulle skickas ────────────────────────────────────────────────────────────────────────────
const sida = (pdf) => {
  const text = pdf.toString("latin1");
  const m = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(text);
  const sidor = (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  return m ? { b: ((+m[3] - +m[1]) * 25.4) / 72, h: ((+m[4] - +m[2]) * 25.4) / 72, sidor } : null;
};
let storst = 0;
for (const s of stilar.filter((x) => x.status !== "fel")) {
  const id = encodeURIComponent(s.clubProductId);
  const tryck = await fil(`/api/v1/craft/nwg/stil/${id}/fil/tryck`);
  const m = tryck.data ? sida(tryck.data) : null;
  const diff = m ? Math.max(Math.abs(m.b - s.matt.breddCm * 10), Math.abs(m.h - s.matt.hojdCm * 10)) : 99;
  storst = Math.max(storst, diff);
  if (!(tryck.status === 200 && tryck.type.includes("pdf") && m && diff <= 1)) miss(`Tryckfilen för ${s.referens}/${s.produktnummer}: ${tryck.status} ${tryck.type}, sidan ${m ? `${m.b.toFixed(1)} × ${m.h.toFixed(1)} mm` : "går inte att läsa"} mot ${s.matt.breddCm * 10} × ${s.matt.hojdCm * 10} mm`);
  const skus = s.data?.skus ?? [];
  if (!skus.length || !s.data?.prints?.[0]?.printFile || s.data.prints[0].widthCm !== s.matt.breddCm) miss(`JSON:en för ${s.referens}/${s.produktnummer} är ofullständig`);
}
kolla(storst <= 1, `Alla tryckfiler är PDF med sidan i tryckets storlek (största avvikelse ${storst.toFixed(2)} mm)`);
const en = stilar.find((x) => x.produktnummer === "3440010" && x.status !== "fel") ?? stilar.find((x) => x.status !== "fel");
if (en) {
  const id = encodeURIComponent(en.clubProductId);
  // New Wave får tryckfilen, placeringsbilden och en enda bild: plagget med trycket. Ingen annan bild följer med.
  kolla((en.filer ?? []).filter((f) => f.typ === "produktbild").length === 1, `Paketet har en enda produktbild (plagget med trycket)`, (en.filer ?? []).map((f) => f.namn).join(", "));
  for (const [vad, typ] of [["tryck", "pdf"], ["placering", "pdf"], ["front", "jpeg"]]) {
    const f = await fil(`/api/v1/craft/nwg/stil/${id}/fil/${vad}`);
    kolla(f.status === 200 && f.type.includes(typ) && f.bytes > 2000, `Filen ${vad} för ${en.referens}/${en.produktnummer}: ${f.type}, ${Math.round(f.bytes / 1024)} kB`, String(f.status));
    if (f.data) await writeFile(path.join(UT, `${en.produktnummer}-${vad}.${typ === "pdf" ? "pdf" : "jpg"}`), f.data);
  }
  const paket = await fil(`/api/v1/craft/nwg/stil/${id}/paket`);
  kolla(paket.status === 200 && paket.type.includes("zip") && paket.bytes > 10_000, `Paketet för ${en.referens}/${en.produktnummer}: zip, ${Math.round(paket.bytes / 1024)} kB`, String(paket.status));
  if (paket.data) await writeFile(path.join(UT, `${en.produktnummer}-paket.zip`), paket.data);
  await writeFile(path.join(UT, `${en.produktnummer}-data.json`), JSON.stringify(en.data, null, 2));
  console.log(`      ${en.matt.yta}, ${en.matt.breddCm} × ${en.matt.hojdCm} cm, ${en.matt.farg}, ${en.matt.vektor ? "vektor" : "bild"}, ${en.matt.granskad} · ${en.data.skus.length} SKU:er · PUT /styles/${en.referens}/${en.produktnummer}`);
}

// ── 5. Sidorna ───────────────────────────────────────────────────────────────────────────────────────────────
await page.goto(`${BASE}/newwave/craft/integration`, { waitUntil: "networkidle" });
kolla(await page.getByText("New Waves Merch API").first().isVisible(), "Integrationssidan visar Merch API:et");
await bild("1-integration");
await page.goto(`${BASE}/newwave/craft/klubbkollektion`, { waitUntil: "networkidle" });
await bild("2-klubbkollektion");
const klubb = CLUBS[0];
await page.goto(`${BASE}/intersport/${klubb}`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await bild("3-klubbens-shop");
// Produktsidan: fotot, och samma produkt i 3D.
const egna = (await api("GET", `/api/v1/craft/nwg/forbered?clubId=${klubb}`)).json?.stilar ?? [];
for (const nr of ["3440010", "3410010"]) {
  const s = egna.find((x) => x.produktnummer === nr && x.designId === designId);
  if (!s) continue;
  await page.goto(`${BASE}/intersport/${klubb}/${s.clubProductId}`, { waitUntil: "networkidle" });
  await bild(`4-produkt-${nr}-foto`);
  const knapp = page.getByRole("button", { name: "Vrid i 3D" });
  // Butiken visar bara plagget med trycket – ingen 3D (f280920). 3D finns i klubbkollektionen och sociala medier.
  kolla((await knapp.count()) === 0, `Produktsidan för ${nr} visar bara plagget med trycket`);
  if (await knapp.count()) {
    await knapp.click();
    const klar = await page.locator('[data-klar="1"]').first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await page.waitForTimeout(800);
    kolla(klar, `3D-vyn för ${nr} är ritad med trycket`);
    await bild(`5-produkt-${nr}-3d`);
  }
}

// ── 6. Innehållet till klubben ───────────────────────────────────────────────────────────────────────────────
const inn = await api("POST", "/api/v1/craft/innehall", { designId, clubIds: CLUBS });
kolla(inn.status === 200 && inn.json?.drafts > 0, `Innehåll och mejlutkast skapade: ${inn.json?.drafts} utkast`, inn.json?.error ?? String(inn.status));
await page.goto(`${BASE}/newwave/craft/utskick?design=${designId}`, { waitUntil: "networkidle" });
const text = await page.locator("main").innerText().catch(() => "");
kolla(!/\(0 kr\)/.test(text), "Texterna till klubben nämner inget pris för New Waves plagg");
await bild("6-utskick");

kolla(sidfel.length === 0, "Inga skriptfel på sidorna", sidfel.slice(0, 3).join(" | "));
await writeFile(path.join(UT, "resultat.txt"), `${BASE}\n${new Date().toISOString()}\nDesign: ${namn} (${designId})\n\n${rader.join("\n")}\n`);
await browser.close();
console.log(`\n${fel ? `${fel} FEL` : "Allt gick igenom"} · ${rader.length} kontroller · bilder och filer i ${UT}`);
process.exit(fel ? 1 : 0);
