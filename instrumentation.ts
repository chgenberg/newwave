/**
 * Körs en gång när servern startar (Next.js, docs: instrumentation.md). Startar timern som varje minut kör utkorgen mot
 * New Waves hubb – nya ordrar och avbokningar som väntar på ett nytt försök, larmet om obekräftade ordrar och, med
 * HUB_PULL=1, hämtningen av lager och produkter (`runHub` i lib/poc/hub/outbox.ts, samma som POST /api/v1/hub/kor).
 *
 * Bara i Node-runtime och en gång per process. Utan DATABASE_URL startar den inte, och ett fel (t.ex. att databasen inte
 * svarar) skrivs i loggen en gång tills det ändras, utan att stoppa servern. Två processer, eller timern och schemat,
 * skickar aldrig samma sak (utkorgen låser posterna). `HUB_TIMER=0` stänger av timern, t.ex. när bara schemat ska köra.
 */

const EVERY_MS = 60_000;
/** Första körningen en stund efter starten, så att servern hinner bli klar. */
const FIRST_MS = 15_000;

const g = globalThis as unknown as { pocHubTimer?: ReturnType<typeof setInterval> };

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  for (const fel of (await import("@/lib/miljo")).miljofel()) console.error(`miljön: ${fel}`);
  // AI-omkopplaren (lib/ai/lage.ts) läses innan servern tar emot anrop, så att en avstängd AI är avstängd från början.
  if (process.env.DATABASE_URL) {
    const ai = Promise.all([import("@/lib/ai/lage").then((m) => m.laddaAiLage()), import("@/lib/nwg/plaggAdmin").then((m) => m.laddaPlaggAdmin()), import("@/lib/egna/lager").then((m) => m.laddaEgna())]);
    await Promise.race([ai, new Promise((r) => setTimeout(r, 5000))]).catch((e) => console.warn("ai/läge:", e instanceof Error ? e.message : e));
  }
  if (g.pocHubTimer || process.env.HUB_TIMER === "0") return;
  if (!process.env.DATABASE_URL) {
    console.warn("poc/hubb: DATABASE_URL saknas – timern för utkorgen mot hubben startar inte");
    return;
  }

  let running = false;
  let lastError = "";
  let lastNwg = "";
  let lastB2b = "";
  let lastFoto = "";
  let lastGammalt = "";
  let lastTre = "";
  let lastFilm = "";
  let lastOmv = "";
  let lastExport = "";
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { runHub } = await import("./lib/poc/hub/outbox");
      const r = await runHub();
      const o = r.outbox;
      if (o.processed) console.log(`poc/hubb timern: ${o.sent} skickade, ${o.waiting} väntar, ${o.failed} misslyckade, ${o.stopped} stoppade${o.paused ? ` (paus: ${o.paused})` : ""}`);
      if (r.pull?.error) console.error(`poc/hubb timern: hämtningen från hubben: ${r.pull.error}`);
      lastError = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastError) console.error("poc/hubb timern:", msg);
      lastError = msg;
    }
    // Kön mot New Waves Merch API: förbereder publicerade produkter som väntar (lib/nwg/ko.ts). Egen felhantering,
    // så att den inte stoppar eller stoppas av utkorgen.
    try {
      const { korNwgKo } = await import("./lib/nwg/ko");
      await korNwgKo();
      lastNwg = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastNwg) console.error("nwg/kö timern:", msg);
      lastNwg = msg;
    }
    // Bekräftade B2B-beställningar till New Waves orderflöde (lib/b2b/flode.ts). Gör inget förrän orderflödet är inställt.
    try {
      const { korFlodet } = await import("./lib/b2b/flode");
      const r = await korFlodet();
      if (r.skickade || r.avvikelser) console.log(`b2b/flöde timern: ${r.skickade} skickade, ${r.avvikelser} avvikelser, ${r.vantar} väntar`);
      lastB2b = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastB2b) console.error("b2b/flöde timern:", msg);
      lastB2b = msg;
    }
    // Material som blivit gammalt görs om (lib/poc/gammalt.ts). Bara med MATERIAL_AUTO=1.
    try {
      const { korGammaltKo } = await import("./lib/poc/gammalt");
      await korGammaltKo();
      lastGammalt = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastGammalt) console.error("poc/gammalt timern:", msg);
      lastGammalt = msg;
    }
    // Fotografierna till klubbarnas material (lib/poc/fotoko.ts): de som saknas för utkast som inte är skickade.
    try {
      const { korFotoKo } = await import("./lib/poc/fotoko");
      await korFotoKo();
      lastFoto = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastFoto) console.error("poc/foton timern:", msg);
      lastFoto = msg;
    }
    // 3D-bilderna till klubbarnas material (lib/nwg/trebild.ts): ritas av serverns egen Chromium, utan modellanrop.
    // Går de inte att göra här vilar kön själv; inget annat väntar på dem.
    try {
      const { korTreKo } = await import("./lib/nwg/trebild");
      await korTreKo();
      lastTre = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastTre) console.error("nwg/3d-bilder timern:", msg);
      lastTre = msg;
    }
    // Filmen till Stories och TikTok (lib/poc/film.ts), en per varv, när utkastets fotografier är klara.
    try {
      const { korFilmKo } = await import("./lib/poc/fotoko");
      await korFilmKo();
      lastFilm = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastFilm) console.error("poc/film timern:", msg);
      lastFilm = msg;
    }
    // Exporten (lib/koppling/export.ts): tar upp det som en omstart avbröt, och tar bort gamla exporter. Arbetet går i
    // bakgrunden, så att köerna ovan inte väntar på det.
    try {
      const { sparka, stadaExporter } = await import("./lib/koppling/export");
      sparka();
      await stadaExporter();
      lastExport = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastExport) console.error("koppling/export timern:", msg);
      lastExport = msg;
    }
    // Omvärldsbevakningen (lib/omvarld/korning.ts): veckans webbsökning, natten mot måndag. Startas här men går i
    // bakgrunden, så att köerna ovan inte väntar på den.
    // I New Waves miljö finns den inte (lib/miljo.ts).
    try {
      const { nwgMiljo } = await import("./lib/miljo");
      const { omvarldTimer } = await import("./lib/omvarld/korning");
      if (!nwgMiljo()) await omvarldTimer();
      lastOmv = "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastOmv) console.error("omvärld timern:", msg);
      lastOmv = msg;
    } finally {
      running = false;
    }
  };

  g.pocHubTimer = setInterval(tick, EVERY_MS);
  g.pocHubTimer.unref?.();
  setTimeout(tick, FIRST_MS).unref?.();
}
