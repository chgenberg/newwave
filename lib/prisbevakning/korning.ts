import { avslutaKorning, bevakadeProdukter, butikStatus, butiker, butiksTraffar, nyKorning, prisatIKorning, sparaButik, sparaPris, taBortTraff, type Butik } from "./db";
import { foljRobots, hamta } from "./hamta";
import { artikelIndex, matcha, type Match } from "./matcha";
import { sidtext } from "./sida";
import { LANDER, LAND_KODER, type Land, type Produkt } from "./typer";
import { lasMedWebblasare, stangWebblasare } from "./webblasare";

/**
 * Veckans körning: Crafts egna priser per land, och sedan varje butik. En butik med en Craft-sida (`marke`) bläddras
 * igenom och varje produktsida jämförs med alla artiklar på en gång; övriga söks på artikelnumret. Sidor som inte går
 * att läsa direkt läses med webbläsaren; en butik som blockerar flera gånger i rad markeras och lämnas.
 */

type Lank = { href: string; text: string; rel?: string };
type Sida = { status: "ok"; url: string; html: string; lankar: Lank[] } | { status: "blockerad" | "robots" | "fel" | "saknas"; url: string; orsak: string };

const LANKAR = /<a\b([^>]*?)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
const NASTA_TAGG = /<link\b[^>]*\brel=["']next["'][^>]*>/gi;
/** "Nästa sida" på butikernas språk, eller rel="next". */
const NASTA = /^(nästa|nästa sida|neste|næste|weiter|nächste|nächste seite|next|›|»|>)$/i;
const UTMANING = /just a moment|checking your browser|access denied|attention required|you have been blocked|sorry, you have been blocked|cf-chl|are you a robot|är du en robot|security checkpoint|verify you are human|pardon our interruption/i;
/** Sidans titel och början av den synliga texten – där en spärrsida säger vad den är (inte skript i källkoden). */
const sidhuvud = (html: string) => `${/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? ""} ${sidtext(html).slice(0, 1500)}`;

/** Läser en sida: direkt (utan JavaScript) om butiken klarar det, annars – eller om direkt nekas – med webbläsaren. */
async function las(url: string, b: Butik): Promise<Sida> {
  if (b.hamtning === "direkt") {
    const s = await hamta(url, LANDER[b.land].sprak);
    if (s.status === "robots") return { status: "robots", url, orsak: "robots.txt" };
    if (s.status === 200 && s.text && !UTMANING.test(sidhuvud(s.text))) {
      const lankar = [...s.text.matchAll(LANKAR)].map((m): Lank | null => {
        try {
          const attr = `${m[1]} ${m[3]}`;
          if (/^(javascript:|mailto:|tel:|#)/i.test(m[2])) return null;
          const rel = /rel=["']([^"']+)["']/i.exec(attr)?.[1];
          const aria = /aria-label=["']([^"']+)["']/i.exec(attr)?.[1];
          return { href: new URL(m[2].replace(/&amp;/g, "&"), s.url).href.split("#")[0], text: (m[4].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || aria || "").slice(0, 160), rel };
        } catch {
          return null;
        }
      }).filter((l): l is Lank => !!l);
      for (const t of s.text.match(NASTA_TAGG) ?? []) {
        const href = /href=["']([^"']+)["']/i.exec(t)?.[1];
        if (href) lankar.push({ href: new URL(href.replace(/&amp;/g, "&"), s.url).href, text: "", rel: "next" });
      }
      return { status: "ok", url: s.url, html: s.text, lankar };
    }
    if (s.status === 404) return { status: "saknas", url, orsak: "404" };
    // Nekad eller tom sida: prova som en besökare.
  }
  const w = await lasMedWebblasare(url, b.land);
  return w.status === "ok" ? { status: "ok", url: w.url, html: w.html, lankar: w.lankar } : w;
}

const sammaVard = (a: string, b: string) => {
  try {
    return new URL(a).hostname.replace(/^www\./, "") === new URL(b).hostname.replace(/^www\./, "");
  } catch {
    return false;
  }
};
/** Länkar som ser ut som produktsidor hos butiken (inte sökningen, kategorier, kundkorg eller konto). */
const produktlank = (href: string, bas: string) => sammaVard(href, bas) && !/\/(search|sok|sog|suche|cart|kassa|checkout|konto|account|login|wishlist|kundvagn|warenkorb|hilfe|help|kundservice)(\/|\?|$)/i.test(href) && !/[?&](page|sort|q|query)=/i.test(href);

type Stat = { lasta: number; traffar: number; blockerad: number; fel: number };

async function spara(p: Produkt, b: Butik, url: string, m: Match, korning: number, stat: Stat) {
  await sparaPris({ produkt: p.nyckel, butik: b.id, land: b.land, url, matchat: m.matchat }, { korning, pris: m.pris, valuta: m.valuta, ordinarie: m.ordinarie, iLager: m.iLager, kalla: "sida", osaker: m.osaker });
  stat.traffar++;
}

/**
 * Produktadresserna med Craft ur butikens sitemap (`marke` = "sitemap:<adress>"), för butiker vars Craft-sida bara
 * visar ett urval (XXL). Ett sitemapindex följs ett steg ner; gzip packas upp av hämtningen.
 */
async function craftUrSitemap(b: Butik, stat: Stat): Promise<Set<string>> {
  const ut = new Set<string>();
  const index = await hamta(b.marke!.slice("sitemap:".length), LANDER[b.land].sprak);
  stat.lasta++;
  const locs = (xml: string) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  const delar = /<sitemapindex/i.test(index.text) ? locs(index.text) : [];
  for (const u of delar.length ? delar.slice(0, 3000) : []) {
    const s = await hamta(u, LANDER[b.land].sprak);
    stat.lasta++;
    for (const l of locs(s.text)) if (/craft/i.test(new URL(l).pathname)) ut.add(l);
  }
  if (!delar.length) for (const l of locs(index.text)) if (/craft/i.test(new URL(l).pathname)) ut.add(l);
  return ut;
}

/** Butik med Craft-sida: bläddra igenom den, öppna varje produkt och jämför med alla artiklar. */
async function viaMarke(b: Butik, produkter: Produkt[], korning: number, stat: Stat, logg: (s: string) => void): Promise<void> {
  if (b.marke!.startsWith("sitemap:")) {
    const lankar = await craftUrSitemap(b, stat);
    logg(`${b.namn}: ${lankar.size} Craft-produkter i sitemapen`);
    return lasProduktsidor(b, lankar, produkter, korning, stat);
  }
  const lankar = new Set<string>();
  const sedda = new Set<string>();
  // Första sidan utan sidnummer (vissa butiker svarar fel på ?p=1); sidnumret används från sida 2.
  let url: string | null = b.marke!.replace(/[?&][a-z]+=\{sida\}/i, "").replace("{sida}", "1");
  for (let sida = 1; url && sida <= 60; sida++) {
    sedda.add(url);
    const s = await las(url, b);
    stat.lasta++;
    if (s.status !== "ok") {
      if (s.status === "blockerad") stat.blockerad++;
      else if (sida === 1) stat.fel++;
      break;
    }
    let sidan = s;
    if (sida === 1 && !b.marke!.includes("{sida}")) {
      // Ingen bläddring i sidan: den laddar fler när man skrollar eller klickar "visa fler" – gör det som en besökare.
      const w = await lasMedWebblasare(url, b.land, { visaFler: true });
      stat.lasta++;
      if (w.status === "ok") sidan = { status: "ok", url: w.url, html: w.html, lankar: [...s.lankar, ...w.lankar] };
    }
    const fore = lankar.size;
    const listsida = new URL(sidan.url).pathname;
    for (const l of sidan.lankar) {
      if (!produktlank(l.href, sidan.url) || !/craft/i.test(l.href + l.text)) continue;
      const ren = l.href.split("#")[0];
      // Länkar till märkessidans egna undersidor (kategorier, filter) är inga produkter – utom när sista ledet har ett
      // produktnummer (Outnorth lägger produkterna under märket: /varumarken/craft/…-FS641474).
      const vag = new URL(ren).pathname;
      if (vag.startsWith(`${listsida.replace(/\/$/, "")}/`) && !/\d{4,}/.test(vag.replace(/\/$/, "").split("/").at(-1) ?? "")) continue;
      lankar.add(ren.replace(/[?&](articleId|variantId|variant|color|colour)=[^&]*/gi, "").replace(/\?$/, ""));
    }
    // Nästa sida: mönstret med {sida}, annars rel="next" eller en "nästa"-länk.
    // Nästa sida: mönstret med {sida}, annars rel="next", en "nästa"-länk eller en länk till sidnummer + 1 (?page=2).
    const sidnr = (u: string) => Number(/[?&](?:page|p|sida|side|seite)=(\d+)/i.exec(u)?.[1] ?? 1);
    const nasta: string | null = b.marke!.includes("{sida}")
      ? b.marke!.replace("{sida}", String(sida + 1))
      : (sidan.lankar.find((l) => l.rel === "next" || NASTA.test(l.text.trim()))?.href ?? sidan.lankar.find((l) => sammaVard(l.href, sidan.url) && new URL(l.href).pathname === new URL(sidan.url).pathname && sidnr(l.href) === sidnr(sidan.url) + 1)?.href ?? null);
    url = nasta && !sedda.has(nasta) && (lankar.size > fore || !b.marke!.includes("{sida}")) ? nasta : null;
  }
  logg(`${b.namn}: ${lankar.size} Craft-produkter på märkessidan`);
  return lasProduktsidor(b, lankar, produkter, korning, stat);
}

/** Öppnar varje produktsida och jämför med alla artiklar; tre blockeringar i rad avslutar butiken. */
/** Ett index per artikellista: vilka artiklar som kan finnas på en sida (EAN eller artikelnummer står i den). */
const index = new WeakMap<Produkt[], (html: string) => Produkt[]>();
const kandidaterFor = (produkter: Produkt[]) => index.get(produkter) ?? index.set(produkter, artikelIndex(produkter)).get(produkter)!;

async function lasProduktsidor(b: Butik, lankar: Set<string>, produkter: Produkt[], korning: number, stat: Stat): Promise<void> {
  const kandidater = kandidaterFor(produkter);
  let blockIRad = 0;
  for (const url of lankar) {
    const s = await las(url, b);
    stat.lasta++;
    if (s.status !== "ok") {
      if (s.status === "blockerad" && ++blockIRad >= 3) {
        stat.blockerad++;
        return;
      }
      continue;
    }
    blockIRad = 0;
    for (const p of kandidater(s.html)) {
      const m = matcha(s.html, p, b.land, s.url);
      if (m && m.matchat !== "artikel") await spara(p, b, s.url, m, korning, stat);
    }
  }
}

/** Butik utan Craft-sida: sök på artikelnumret och öppna de bästa träffarna tills rätt artikel hittas. */
async function viaSok(b: Butik, produkter: Produkt[], korning: number, stat: Stat, logg: (s: string) => void): Promise<void> {
  let blockIRad = 0;
  for (const [i, p] of produkter.entries()) {
    let hittad = false;
    for (const q of [p.nyckel, p.artikelnr, `craft ${p.namn}`]) {
      const s = await las(b.sok!.replace("{q}", encodeURIComponent(q)), b);
      stat.lasta++;
      if (s.status === "blockerad") {
        if (++blockIRad >= 3) {
          stat.blockerad++;
          logg(`${b.namn}: blockerad tre gånger i rad – butiken lämnas den här veckan`);
          return;
        }
        break;
      }
      if (s.status !== "ok") break;
      blockIRad = 0;
      // Sökningen kan leda direkt till produktsidan.
      const direkt = matcha(s.html, p, b.land, s.url);
      if (direkt) {
        await spara(p, b, s.url, direkt, korning, stat);
        hittad = true;
        break;
      }
      const kand = [...new Map(s.lankar.filter((l) => produktlank(l.href, s.url) && (l.href.includes(p.artikelnr) || l.text.includes(p.artikelnr) || (/craft/i.test(l.href + l.text) && p.namn.split(/\s+/).slice(-2).every((w) => (l.href + l.text).toLowerCase().includes(w.toLowerCase()))))).map((l) => [l.href.split("#")[0], l])).values()].slice(0, 3);
      for (const k of kand) {
        const sida = await las(k.href, b);
        stat.lasta++;
        if (sida.status !== "ok") continue;
        const m = matcha(sida.html, p, b.land, sida.url);
        if (m) {
          await spara(p, b, sida.url, m, korning, stat);
          hittad = true;
          break;
        }
      }
      if (hittad) break;
    }
    if ((i + 1) % 20 === 0) logg(`${b.namn}: ${i + 1}/${produkter.length} artiklar, ${stat.traffar} träffar`);
  }
}

/** Crafts egen webbshop per land som en butik bland de andra, med priset och länken från katalogen. */
async function craftsEgna(produkter: Produkt[], korning: number, stat: Stat): Promise<void> {
  // Det som redan står i körningen skrivs inte igen (när Crafts priser i fler länder läses in efteråt).
  const finns = await prisatIKorning(korning);
  for (const land of LAND_KODER) {
    const b: Butik = { id: `craftsportswear.com/${LANDER[land].craft}`, land, namn: "Craft (egen webbshop)", doman: "craftsportswear.com", sok: null, marke: null, hamtning: "direkt", kalla: "craft", status: "ok", anteckning: "" };
    await sparaButik(b);
    for (const p of produkter) {
      const c = p.craft[land];
      if (!c?.pris || !c.valuta || finns.has(`${p.nyckel}|${b.id}`)) continue;
      await sparaPris({ produkt: p.nyckel, butik: b.id, land, url: c.url, matchat: "craft" }, { korning, pris: c.kampanjpris ?? c.pris, valuta: c.valuta, ordinarie: c.kampanjpris ? c.pris : null, iLager: c.iLager, kalla: "sida", osaker: false });
      stat.traffar++;
    }
  }
}

/** Crafts egna priser (ur katalogen) i en körning, för artiklar och länder som inte redan har ett där. */
export async function sparaCraftsEgna(korning: number): Promise<number> {
  const stat: Stat = { lasta: 0, traffar: 0, blockerad: 0, fel: 0 };
  await craftsEgna(await bevakadeProdukter(), korning, stat);
  return stat.traffar;
}

/**
 * Efterkontroll: varje butiksträff läses om och prövas mot dagens matchning. En träff som inte håller – sidan handlar
 * om en annan artikel, eller finns inte längre – tas bort med sina priser; en som håller får ett färskt pris i
 * körningen. För när matchningen har skärpts efter att en körning redan sparat träffar.
 */
export async function kontrollera(val: { korning: number; butik?: string; logg?: (s: string) => void }): Promise<{ lasta: number; kvar: number; borttagna: number; olasta: number }> {
  const logg = val.logg ?? (() => {});
  foljRobots(false);
  const produkter = new Map((await bevakadeProdukter()).map((p) => [p.nyckel, p]));
  const allaButiker = new Map((await butiker()).map((b) => [b.id, b]));
  const traffar = await butiksTraffar(val.butik?.split(","));
  // Per butik och sida: en läsning prövar alla artiklar som sparats på sidan.
  const perButik = new Map<string, Map<string, typeof traffar>>();
  for (const t of traffar) {
    const sidor = perButik.get(t.butik) ?? perButik.set(t.butik, new Map()).get(t.butik)!;
    (sidor.get(t.url) ?? sidor.set(t.url, []).get(t.url)!).push(t);
  }
  const sum = { lasta: 0, kvar: 0, borttagna: 0, olasta: 0 };
  const ko = [...perButik];
  try {
    await Promise.all(Array.from({ length: Math.min(4, ko.length) }, async () => {
      for (let post = ko.shift(); post; post = ko.shift()) {
        const [butikId, sidor] = post;
        const b = allaButiker.get(butikId)!;
        // Butikens egna siffror (butikerna kontrolleras parallellt); summan läggs ihop efteråt.
        const egen = { lasta: 0, kvar: 0, borttagna: 0, olasta: 0 };
        for (const [url, paSidan] of sidor) {
          const s = await las(url, b);
          egen.lasta++;
          if (s.status !== "ok" && s.status !== "saknas") {
            egen.olasta += paSidan.length;
            continue;
          }
          for (const t of paSidan) {
            const p = produkter.get(t.produkt);
            const m = s.status === "ok" && p ? matcha(s.html, p, b.land, s.url) : null;
            if (!m || m.matchat === "artikel") {
              await taBortTraff(t.id);
              egen.borttagna++;
              continue;
            }
            await sparaPris({ produkt: t.produkt, butik: b.id, land: b.land, url: t.url, matchat: m.matchat }, { korning: val.korning, pris: m.pris, valuta: m.valuta, ordinarie: m.ordinarie, iLager: m.iLager, kalla: "sida", osaker: m.osaker });
            egen.kvar++;
          }
        }
        for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += egen[k];
        logg(`${b.namn} (${LANDER[b.land].namn}): ${egen.kvar} håller, ${egen.borttagna} borttagna, ${egen.olasta} gick inte att läsa`);
      }
    }));
  } finally {
    await stangWebblasare();
  }
  return sum;
}

export type KorningsVal ={ lander?: Land[]; butik?: string; max?: number; foljRobots?: boolean; korning?: number; logg?: (s: string) => void };

export async function kor(val: KorningsVal = {}): Promise<{ korning: number; stat: Record<string, Stat> }> {
  const logg = val.logg ?? (() => {});
  foljRobots(val.foljRobots ?? false);
  // `korning`: fortsätt en befintlig körning (t.ex. för butiker som behöver köras om samma vecka).
  const korning = val.korning ?? (await nyKorning());
  const alla = (await bevakadeProdukter()).slice(0, val.max ?? Infinity);
  const statistik: Record<string, Stat> = {};
  try {
    statistik.craft = { lasta: 0, traffar: 0, blockerad: 0, fel: 0 };
    if (!val.butik && !val.korning) await craftsEgna(alla, korning, statistik.craft);
    const valda = val.butik?.split(",");
    const lista = (await butiker()).filter((b) => b.kalla !== "craft" && b.status !== "avstangd" && (!val.lander || val.lander.includes(b.land)) && (!valda || valda.includes(b.id)));
    // Butikerna körs parallellt (var och en i sin egen kö); webbläsaren tar högst två flikar åt gången.
    const ko = [...lista];
    await Promise.all(Array.from({ length: Math.min(4, ko.length) }, async () => {
      for (let b = ko.shift(); b; b = ko.shift()) {
        const stat: Stat = (statistik[b.id] = { lasta: 0, traffar: 0, blockerad: 0, fel: 0 });
        logg(`${b.namn} (${LANDER[b.land].namn}) börjar`);
        try {
          if (b.marke) await viaMarke(b, alla, korning, stat, logg);
          else if (b.sok) await viaSok(b, alla, korning, stat, logg);
          const status = stat.blockerad ? "blockerad" : stat.traffar ? "ok" : stat.fel ? "ej-nadd" : "inga-traffar";
          const anteckning = { blockerad: "Stoppade oss som besökare (spärrsida, CAPTCHA eller 403) – priset behöver en annan källa", "ej-nadd": "Sajten svarade inte eller bröt förbindelsen", ok: "", "inga-traffar": "Inga av kärnartiklarna hittades på butikens Craft-sida" }[status];
          await butikStatus(b.id, status, anteckning);
        } catch (e) {
          stat.fel++;
          logg(`${b.namn}: fel – ${e instanceof Error ? e.message : e}`);
        }
        logg(`${b.namn} klar: ${stat.traffar} priser, ${stat.lasta} sidor lästa${stat.blockerad ? ", blockerad" : ""}`);
      }
    }));
    await avslutaKorning(korning, "klar", statistik);
  } catch (e) {
    await avslutaKorning(korning, "fel", { ...statistik, fel: e instanceof Error ? e.message : String(e) });
    throw e;
  } finally {
    await stangWebblasare();
  }
  return { korning, stat: statistik };
}
