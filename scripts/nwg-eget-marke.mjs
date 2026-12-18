// Provar vägen från ett eget märke till en godkänd kollektion, i webbläsaren som Craft gör den:
// ladda upp märket → agenten läser det → liknande design för valda klubbar → guidens steg (produkter, klubbar, texter,
// förhandsvisning med bildgranskning och 3D) → godkänn → sidan Sociala medier, där produkterna förbereds för New Wave.
// Inget laddas upp.
//
//   node scripts/nwg-eget-marke.mjs --base http://localhost:3300 --fil <märke.svg> --ut <mapp>
// Lösenorden läses ur miljön (CRAFT_PASSWORD, DEMO_PASSWORD) och skrivs aldrig ut. Skriptet skapar en mall, en design
// och klubbprodukter där det körs.
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg("base", "http://localhost:3300").replace(/\/$/, "");
const UT = arg("ut", "eget-marke-ut");
const FIL = arg("fil");
const KLUBBAR = arg("klubbar", "Linghems Sportklubb,Stångebro United").split(",");
// Utan --plagg används klubbkollektionens förval: New Waves t-shirt och hoodie.
const PLAGG = arg("plagg", "").split(",").filter(Boolean);
const CRAFT = process.env.CRAFT_PASSWORD || (/localhost/.test(BASE) ? "demo-craft" : "");
if (!FIL || !CRAFT) throw new Error("Ange --fil och sätt CRAFT_PASSWORD");
await mkdir(UT, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" });
if (process.env.DEMO_PASSWORD) await ctx.addCookies([{ name: "nw-access", value: createHash("sha256").update(`nw-access:${process.env.DEMO_PASSWORD}`).digest("hex"), domain: new URL(BASE).hostname, path: "/" }]);
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("sidfel:", e.message));
let n = 0;
const bild = async (namn) => page.screenshot({ path: path.join(UT, `${String(++n).padStart(2, "0")}-${namn}.png`) });
const steg = (t) => console.log(`·  ${t}`);

await page.goto(`${BASE}/logga-in?roll=craft&next=${encodeURIComponent("/newwave/craft/klubbkollektion")}`, { waitUntil: "domcontentloaded" });
const field = page.locator("input[type=password]");
if (await field.count()) {
  await field.fill(CRAFT);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/logga-in"), { timeout: 60_000 }), field.press("Enter")]);
}

// 1. Klubbkollektionen har ingången till det egna märket.
await page.waitForLoadState("networkidle");
const ingang = page.getByRole("link", { name: "Ladda upp eget märke" });
await ingang.waitFor({ timeout: 30_000 });
await bild("klubbkollektion-ingang");
await ingang.click();
await page.waitForURL(/designa\/ordmarken/, { timeout: 30_000 });
steg("Ingången från klubbkollektionen leder till uppladdningen");

// 2. Märket laddas upp och läses.
// Rätten bekräftas innan filen läses (DesignImport).
await page.locator("[data-ratt]").first().check().catch(() => {});
await page.locator("input[type=file]").first().setInputFiles(FIL);
await page.getByText("Tilldela klubbar").waitFor({ timeout: 240_000 });
steg("Märket är läst av agenten");
await bild("market-last");

// 3. Klubbarna väljs.
for (const namn of KLUBBAR) {
  const sok = page.getByPlaceholder(/Sök/i).first();
  await sok.fill(namn);
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: new RegExp(namn, "i") }).first().click().catch(async () => page.getByText(namn, { exact: false }).first().click());
  await page.waitForTimeout(400);
}
await page.getByText("Vi har rätt att använda designen").click();
await page.waitForTimeout(1500);
await bild("klubbar-valda");
const skapa = page.getByRole("button", { name: /Skapa liknande design/ });
await skapa.click();
const vidare = page.getByRole("link", { name: "Välj plagg och godkänn" });
await vidare.waitFor({ timeout: 180_000 });
steg(`Liknande design skapad för ${KLUBBAR.length} klubbar`);
await page.waitForTimeout(1500);
await bild("design-skapad");

// 4. Vidare till klubbkollektionen med designen och klubbarna förvalda: guiden öppnas på steget Produkter.
await vidare.click();
await page.waitForURL(/klubbkollektion\?mall=/, { timeout: 30_000 });
await page.waitForLoadState("networkidle");
const stegrad = page.getByRole("navigation", { name: "Stegen" });
// Stegraden visar bara stegens namn; det som är valt står som tips på fliken ("Klubbar – 2 klubbar").
const valda = (await stegrad.locator(`[title*="${KLUBBAR.length} klubb"]`).count()) > 0;
steg(valda ? `Klubbkollektionen öppnad med ${KLUBBAR.length} klubbar förvalda` : "OBS: klubbarna ser inte förvalda ut");
const nasta = page.getByRole("button", { name: /^Nästa/ });
for (const p of PLAGG) await page.getByRole("button", { name: new RegExp(p.replace(/[()]/g, "\\$&")) }).first().click();
await page.waitForTimeout(800);
await bild("steg-2-produkter");
await nasta.click(); // → Klubbar
await page.waitForTimeout(500);
await bild("steg-3-klubbar");
await nasta.click(); // → Texter
await page.waitForTimeout(500);
await nasta.click(); // → Förhandsvisning

// 5. Förhandsvisningen: bildgranskaren går igenom varje plagg i sin färg innan något skapas.
const besked = page.getByText(/Bildgranskaren har godkänt|skapas inte|kunde inte granskas/).first();
await besked.waitFor({ timeout: 240_000 });
steg(`Bildgranskaren: ${(await besked.innerText()).replace(/\s+/g, " ").slice(0, 110)}`);
await page.waitForLoadState("networkidle");
await page.waitForTimeout(1500);
await bild("steg-5-forhandsvisning");
// Ett plagg större, och i 3D.
await page.getByRole("button", { name: /^Visa .* större och i 3D/ }).first().click();
await page.getByRole("button", { name: "Vrid i 3D" }).click();
const ritad = await page.locator('[data-klar="1"]').first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
await page.waitForTimeout(800);
steg(ritad ? "Plagget går att vrida i 3D i förhandsvisningen" : "OBS: 3D-vyn ritades inte i förhandsvisningen");
await bild("steg-5-3d");
await page.getByRole("button", { name: "Stäng" }).click();

// 6. Godkänn: produkterna skapas och sidan Sociala medier öppnas.
await page.getByRole("button", { name: /Godkänn/ }).last().click();
await page.waitForURL(/klubbkollektion\/sociala-medier\?design=/, { timeout: 240_000 });
await page.getByText(/finns nu i/).first().waitFor({ timeout: 120_000 });
steg("Kollektionen är godkänd och steget Sociala medier är öppet");
await page.getByText(/förberedd[a]? för New Wave/).first().waitFor({ timeout: 300_000 });
await page.waitForTimeout(1000);
steg((await page.getByText(/förberedd[a]? för New Wave/).first().innerText()).split("\n")[0].trim());
await bild("steg-6-sociala-medier");
await browser.close();
console.log(`klart · bilder i ${UT}`);
