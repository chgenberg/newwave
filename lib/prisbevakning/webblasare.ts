import { existsSync } from "node:fs";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { iTur, robotsTillater } from "./hamta";
import { LANDER, type Land } from "./typer";

/**
 * En riktig Chrome för sajter som behöver JavaScript: sidan laddas som för en besökare, cookiebannern godkänns,
 * sidan får lugna sig och skrollas, och resultatet läses som HTML. Högst två flikar samtidigt, samma kö per sajt som
 * vanlig hämtning, och robots.txt följs. En utmaning (Cloudflare, CAPTCHA, "Access denied") kringgås inte: sidan
 * rapporteras som blockerad. Byggd på samma grund som Merchins läsare (delad webbläsare, ett fönster per uppgift).
 */

const LAUNCH_ARGS = ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"];
/** En vanlig Chrome på skrivbordet, som i Merchins läsare. */
const CHROME_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const vila = (min: number, max: number) => new Promise((r) => setTimeout(r, min + Math.random() * (max - min)));
const MAX_FLIKAR = 2;
const GOTO_MS = 30_000;
const LUGN_MS = 6_000;
const UTMANING = /just a moment|vänta\.\.\.|please wait|attention required|checking your browser|captcha|access denied|request blocked|är du en robot|are you a robot|ddos-guard|cf-chl|verify you are human|bot detection|pardon our interruption|you have been blocked|security checkpoint/i;

/** Knappar som godkänner cookies, på sajternas språk. Klickas som en besökare gör; inget annat på sidan rörs. */
const GODKANN = /^(godkänn|acceptera|tillåt|jag godkänner|godta|aksepter|tillat|accepter|tillad|akzeptieren|zustimmen|einverstanden|accept|allow|agree|i agree|ok, jag förstår)( alla| alle| all)?( cookies| kakor| informasjonskapsler| cookies akzeptieren)?$|^alle (cookies )?akzeptieren$/i;
const GODKANN_ID = ["#onetrust-accept-btn-handler", "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll", "#CybotCookiebotDialogBodyButtonAcceptAll", "#CybotCookiebotDialogBodyLevelButtonAcceptAll", "#CybotCookiebotDialogBodyButtonAccept", "button[data-testid='uc-accept-all-button']", "#didomi-notice-agree-button", ".cmpboxbtnyes", "button#accept-all"];

const CHROME = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"];

let webblasare: Promise<Browser> | null = null;
let aktiva = 0;
const vantar: (() => void)[] = [];

async function starta(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  const sokvag = process.env.CHROMIUM_PATH || CHROME.find((p) => existsSync(p));
  const b = await (sokvag ? chromium.launch({ executablePath: sokvag, args: LAUNCH_ARGS }) : chromium.launch({ channel: "chrome", args: LAUNCH_ARGS }));
  b.on("disconnected", () => (webblasare = null));
  return b;
}

async function plats(): Promise<void> {
  if (aktiva < MAX_FLIKAR) {
    aktiva++;
    return;
  }
  await new Promise<void>((r) => vantar.push(r));
  aktiva++;
}
function slapp() {
  aktiva--;
  vantar.shift()?.();
}

const kontexter = new Map<Land, Promise<BrowserContext>>();
/** Ett fönster per land, med landets språk och tidszon – så att butikerna visar landets priser och valuta. */
async function kontext(land: Land): Promise<BrowserContext> {
  let k = kontexter.get(land);
  if (!k) {
    webblasare ??= starta();
    const sprak = LANDER[land].sprak;
    const tidszon = { se: "Europe/Stockholm", no: "Europe/Oslo", dk: "Europe/Copenhagen", de: "Europe/Berlin" }[land];
    k = webblasare.then((b) => b.newContext({ locale: sprak, timezoneId: tidszon, userAgent: CHROME_UA, viewport: { width: 1366, height: 900 }, extraHTTPHeaders: { "accept-language": `${sprak},${sprak.slice(0, 2)};q=0.9,en;q=0.5` } }));
    kontexter.set(land, k);
  }
  return k;
}

/** Godkänner cookiedialogen om den finns. Med `vanta` väntar den en stund på en dialog som dyker upp sent. */
async function godkannCookies(page: Page, vanta = false): Promise<void> {
  if (vanta) await page.locator([...GODKANN_ID, "[id*='cookie' i] button", "[class*='consent' i] button", "dialog button"].join(", ")).first().waitFor({ state: "visible", timeout: 3500 }).catch(() => {});
  for (const sel of GODKANN_ID) {
    const k = page.locator(sel).first();
    if (await k.isVisible().catch(() => false)) {
      await k.click({ timeout: 2000 }).catch(() => {});
      return;
    }
  }
  const knappar = page.getByRole("button", { name: GODKANN });
  if (await knappar.first().isVisible().catch(() => false)) await knappar.first().click({ timeout: 2000 }).catch(() => {});
}

/** Som en besökare: sidan får ladda klart, skrollas nedåt i några steg med korta pauser, och tillbaka upp. */
async function lugna(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: LUGN_MS }).catch(() => {});
  for (const andel of [0.25, 0.5, 0.8]) {
    await page.mouse.wheel(0, 0).catch(() => {});
    await page.evaluate((a) => window.scrollTo({ top: document.body.scrollHeight * a, behavior: "smooth" }), andel).catch(() => {});
    await vila(400, 1100);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await vila(300, 700);
}

/** Butikerna vi redan besökt i den här körningen (startsidan och cookiebannern är avklarade). */
const besokta = new Set<string>();

/** Första gången en butik besöks: startsidan först, cookies godkända, en stund på sidan – som när man går in själv. */
async function borjaPaStartsidan(page: Page, url: string): Promise<void> {
  const host = new URL(url).host;
  if (besokta.has(host)) return;
  besokta.add(host);
  await page.goto(new URL(url).origin, { waitUntil: "domcontentloaded", timeout: GOTO_MS }).catch(() => {});
  await godkannCookies(page, true);
  await lugna(page);
  await godkannCookies(page);
  await vila(1500, 3500);
}

export type Lasning = { status: "ok"; url: string; html: string; titel: string; lankar: Lank[] } | { status: "blockerad" | "robots" | "fel"; url: string; orsak: string };

/** "Visa fler" på butikernas språk. */
const VISA_FLER = /\b(visa|ladda|vis|se|last|indlæs|hent) (fler|flere|mere|mer)\b|mehr (laden|anzeigen|produkte|artikel)|weitere (produkte|artikel)|alle (produkte|artikel) anzeigen|load more|show more|view more/i;

type Lank = { href: string; text: string; rel?: string };
const lasLankar = (page: Page) =>
  page.$$eval("a[href], link[rel=next][href]", (as) => as.slice(0, 3000).map((a) => ({ href: (a as HTMLAnchorElement).href, text: ((a.textContent ?? "").trim() || a.getAttribute("aria-label") || "").slice(0, 160), rel: a.getAttribute("rel") ?? undefined }))).catch(() => [] as Lank[]);

/**
 * Som en besökare på en produktlista: skrolla till botten och klicka "visa fler" tills inga nya produkter kommer, och
 * har listan sifferknappar (1, 2, 3 …) klicka sig igenom dem. Länkarna från varje steg samlas, eftersom en sidnumrering
 * byter ut produkterna i stället för att lägga till.
 */
async function visaAllt(page: Page): Promise<Lank[]> {
  const samlade = new Map<string, Lank>();
  const samla = async () => {
    for (const l of await lasLankar(page)) if (!samlade.has(l.href)) samlade.set(l.href, l);
  };
  let antal = -1;
  for (let varv = 0; varv < 40; varv++) {
    await samla();
    const nu = await page.locator("a[href]").count().catch(() => 0);
    if (nu === antal) break;
    antal = nu;
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })).catch(() => {});
    await vila(900, 1800);
    const knapp = page.getByRole("button", { name: VISA_FLER }).or(page.getByRole("link", { name: VISA_FLER })).first();
    if (await knapp.isVisible().catch(() => false)) {
      await godkannCookies(page);
      await knapp.click({ timeout: 3000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: LUGN_MS }).catch(() => {});
      await vila(800, 1600);
    }
  }
  // Sidnumrering med knappar: klicka på nästa siffra så länge den finns.
  const numrering = page.locator("nav, [class*='pagin' i], [aria-label*='pagin' i], [class*='pager' i], [aria-label*='sid' i]");
  for (let sida = 2; sida <= 60; sida++) {
    // Knappen heter "2", eller "Go to page 2" / "Gå till sida 2" för skärmläsare.
    const namn = new RegExp(`^(?:.*\\b(?:page|sida|side|seite)\\s*)?${sida}$`, "i");
    const nasta = numrering.getByRole("button", { name: namn }).or(numrering.getByRole("link", { name: namn })).first();
    if (!(await nasta.isVisible().catch(() => false))) break;
    await godkannCookies(page);
    await nasta.click({ timeout: 4000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: LUGN_MS }).catch(() => {});
    await vila(900, 1800);
    await samla();
  }
  await samla();
  return [...samlade.values()];
}

/**
 * Längsta tiden en sida får ta, allt inräknat. Flera av Playwrights anrop (evaluate, content, $$eval) väntar utan
 * gräns om sidan hänger sig – och med två flikar räcker två sådana sidor för att hela körningen ska stå still.
 */
const SIDA_MAX_MS = 2 * 60_000;
const LISTA_MAX_MS = 10 * 60_000;

/** Öppnar adressen i landets fönster och läser sidan. Med `visaFler` laddas hela produktlistan som en besökare gör. */
export async function lasMedWebblasare(url: string, land: Land, val: { visaFler?: boolean } = {}): Promise<Lasning> {
  if (!(await robotsTillater(url))) return { status: "robots", url, orsak: "robots.txt" };
  return iTur(url, async () => {
    await plats();
    let page: Page | null = null;
    const arbete = (async (): Promise<Lasning> => {
      page = await (await kontext(land)).newPage();
      await borjaPaStartsidan(page, url);
      const svar = await page.goto(url, { waitUntil: "domcontentloaded", timeout: GOTO_MS, referer: new URL(url).origin + "/" });
      await godkannCookies(page);
      await lugna(page);
      const extra = val.visaFler ? await visaAllt(page) : [];
      const titel = await page.title().catch(() => "");
      const text = await page.evaluate(() => document.body?.innerText?.slice(0, 600) ?? "").catch(() => "");
      const status = svar?.status() ?? 0;
      if (status === 403 || status === 429 || UTMANING.test(`${titel} ${text}`)) return { status: "blockerad", url, orsak: `${status} ${titel}`.trim() };
      const lankar = [...extra, ...(await lasLankar(page))];
      await vila(1200, 3000);
      return { status: "ok", url: page.url(), html: await page.content(), titel, lankar };
    })().catch((e): Lasning => ({ status: "fel", url, orsak: e instanceof Error ? e.message.split("\n")[0] : String(e) }));
    let vakt: ReturnType<typeof setTimeout> | undefined;
    const tidenUte = new Promise<Lasning>((r) => (vakt = setTimeout(() => r({ status: "fel", url, orsak: "sidan svarade inte i tid" }), val.visaFler ? LISTA_MAX_MS : SIDA_MAX_MS)));
    try {
      return await Promise.race([arbete, tidenUte]);
    } finally {
      clearTimeout(vakt);
      // Att stänga fliken avbryter det som hänger; stängningen får själv högst 10 sekunder.
      const p = page as Page | null;
      if (p) await Promise.race([p.close().catch(() => {}), vila(10_000, 10_000)]);
      slapp();
    }
  });
}

/** Stänger webbläsaren (i slutet av en körning). */
export async function stangWebblasare(): Promise<void> {
  const b = webblasare;
  webblasare = null;
  kontexter.clear();
  besokta.clear();
  await b?.then((x) => x.close()).catch(() => {});
}
