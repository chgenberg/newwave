import type { Browser } from "playwright-core";

async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  const args = ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"];
  const executablePath = process.env.CHROMIUM_PATH;
  return executablePath ? chromium.launch({ executablePath, args }) : chromium.launch({ channel: "chrome", args });
}

/** A4-PDF av fristående HTML. Bara `data:`-adresser laddas, så bilderna måste vara inbäddade. */
export async function htmlToPdf(html: string): Promise<Buffer> {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.continue() : r.abort()));
    await page.setContent(html, { waitUntil: "load", timeout: 60_000 });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
  } finally {
    await browser.close();
  }
}

/** Varje element som `val` träffar som en JPG i dubbel upplösning, för skärm. Som ovan laddas bara `data:`-adresser. */
export async function htmlTillBilder(html: string, val: string, storlek: { w: number; h: number }): Promise<Buffer[]> {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: storlek.w, height: storlek.h }, deviceScaleFactor: 2 });
    await page.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.continue() : r.abort()));
    await page.setContent(html, { waitUntil: "load", timeout: 60_000 });
    const ut: Buffer[] = [];
    for (const el of await page.locator(val).all()) ut.push(await el.screenshot({ type: "jpeg", quality: 88 }));
    return ut;
  } finally {
    await browser.close();
  }
}
