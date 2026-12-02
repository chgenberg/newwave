// Prov av hela vägen mot New Wave – kontroll, uppladdning, avstängning, påslagning, nya försök och fel – mot
// låtsasservern (scripts/nwg-mock.mjs). Ingenting går till New Wave: adresserna pekar på den egna datorn och
// hemligheten byts mot en påhittad innan något laddas.
//
//   JITI_ALIAS="{\"@\":\"$PWD\"}" node node_modules/.bin/jiti scripts/nwg-uppladdning-prov.ts [designens id]
//
// Provet använder en design i den lokala databasen (DATABASE_URL i .env.local) med två till sex publicerade plagg från
// New Wave, och vägrar en databas på en annan dator. Efteråt ställs raderna tillbaka som de var.

import { spawn } from "node:child_process";

const PORT = 3399;
const BAS = `http://127.0.0.1:${PORT}`;

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {}
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("Provet körs bara mot en databas på den egna datorn.");
  process.env.NWG_CLIENT_SECRET = "prov-hemlighet";
  process.env.NWG_TOKEN_URL = `${BAS}/connect/token`;
  process.env.NWG_MERCH_URL = BAS;
  process.env.NWG_GRANSKA = "0";
  delete process.env.NWG_SEND;

  const mock = spawn(process.execPath, ["scripts/nwg-mock.mjs", "--port", String(PORT)], { stdio: "ignore" });
  const { query } = await import("@/lib/poc/db");
  const { stangPdfMotorn } = await import("@/lib/nwg/pdf");
  const { begar, forberedPublicerade, korBegarda, stilar, stilLage } = await import("@/lib/nwg/stil");
  const { nwgGet } = await import("@/lib/nwg/client");

  let fel = 0;
  const koll = (vad: string, ok: boolean, mer = "") => {
    console.log(`${ok ? "✓" : "✗"} ${vad}${!ok && mer ? ` – ${mer}` : ""}`);
    if (!ok) fel++;
  };
  const lat = async (path: string, body?: unknown) => (await fetch(`${BAS}${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) })).json() as Promise<{ stilar: { nyckel: string; active: boolean; shop: { teamId: string; leagueId: string } }[]; logg: { vad: string; nyckel: string }[] }>;
  for (let i = 0; i < 50; i++) if (await fetch(`${BAS}/_mock/lage`).then((r) => r.ok).catch(() => false)) break; else await new Promise((r) => setTimeout(r, 100));

  // En design med några få publicerade plagg, som inte har något hos New Wave sedan förut.
  const [vald] = await query(
    `SELECT s.design_id, count(*)::int AS n FROM nwg_styles s JOIN club_products c ON c.id = s.club_product_id AND c.status = 'publicerad'
     WHERE ($1::text IS NULL OR s.design_id = $1) GROUP BY 1 HAVING count(*) BETWEEN 2 AND 6 AND bool_and(s.status = 'förberedd' AND s.sent_at IS NULL AND s.kontroll_at IS NULL) ORDER BY 2, 1 LIMIT 1`,
    [process.argv[2] ?? null],
  );
  if (!vald) throw new Error("Hittade ingen design med två till sex förberedda plagg utan något hos New Wave.");
  const designId = String(vald.design_id);
  const d = { designIds: [designId] };
  const ids = (await query("SELECT club_product_id FROM nwg_styles WHERE design_id = $1", [designId])).map((r) => String(r.club_product_id));
  const klubbar = (await query("SELECT DISTINCT club_id FROM nwg_styles WHERE design_id = $1", [designId])).map((r) => String(r.club_id));
  console.log(`Designen ${designId}: ${ids.length} plagg, ${klubbar.length} klubb${klubbar.length === 1 ? "" : "ar"}\n`);
  const lagen = async () => (await stilar({ designId, limit: 50 })).map((s) => s.lage).sort().join(",");
  const alla = (l: string) => Array(ids.length).fill(l).join(",");
  const kor = async () => {
    for (let n = 0; n < 20; n++) if (!(await korBegarda({ maxMs: 60_000 })).gjorda) break;
  };

  try {
    await lat("/_mock/rensa", {});
    // Stilarna byggs om med den nuvarande versionen, så att de går att begära.
    for (let kvar = 1; kvar > 0; ) kvar = (await forberedPublicerade({ designId, bara: "alla", max: 6 })).kvar && 0;
    koll("byggda utan anmärkning", (await lagen()) === alla("förberedd"), await lagen());

    // 1. Avstängt: ingenting går att begära.
    koll("avstängt: kontroll går inte att begära", (await begar(d, "kontroll")).begarda === 0);
    koll("avstängt: uppladdning går inte att begära", (await begar(d, "uppladdning")).begarda === 0);

    // 2. Bara kontroll.
    process.env.NWG_SEND = "dryrun";
    koll("bara kontroll: uppladdning går inte att begära", (await begar(d, "uppladdning")).begarda === 0);
    koll("bara kontroll: kontroll begärs för alla", (await begar(d, "kontroll")).begarda === ids.length);
    koll("utan urval begärs ingenting", (await begar({}, "kontroll")).begarda === 0);
    await kor();
    koll("kontrollen: alla kontrollerade", (await lagen()) === alla("kontrollerad"), await lagen());
    let l = await lat("/_mock/lage");
    koll("kontrollen: bara dryRun gick, inget sparat hos New Wave", l.stilar.length === 0 && l.logg.length === ids.length && l.logg.every((x) => x.vad === "dryRun"));

    // 3. Uppladdning: dryRun först, sedan det riktiga anropet.
    process.env.NWG_SEND = "1";
    await lat("/_mock/rensa", {});
    koll("uppladdning begärs för alla", (await begar(d, "uppladdning")).begarda === ids.length);
    await kor();
    koll("uppladdningen: alla uppladdade", (await lagen()) === alla("uppladdad"), await lagen());
    l = await lat("/_mock/lage");
    koll("uppladdningen: varje stil kontrollerad och sedan uppladdad", l.stilar.length === ids.length && l.stilar.every((s) => s.active) && ids.length * 2 === l.logg.length && l.logg.filter((x) => x.vad === "dryRun").length === ids.length);
    const lag = await query("SELECT club_id, team_id, league_id FROM nwg_lag WHERE club_id = ANY($1)", [klubbar]);
    koll("klubbarnas id:n hos New Wave är sparade", lag.length === klubbar.length && lag.every((r) => /^[a-z0-9]+$/.test(String(r.team_id)) && /^[a-z0-9]+$/.test(String(r.league_id))));
    const katalog = await nwgGet<{ totalItems: number; items: { hierarchy: { club: { id: string } }; images: string[] }[] }>("/catalog/products?shop=nextwave&page=1&pageSize=100");
    koll("katalogen visar produkterna under klubbens nod", katalog.totalItems > 0 && katalog.items.every((x) => lag.some((r) => r.team_id === x.hierarchy.club.id)));
    const summor = await stilLage([designId]);
    koll("summorna säger samma sak", summor.uppladdade === ids.length && summor.begarda === 0);

    // 4. Avstängning och påslagning.
    koll("avstängning begärs för alla", (await begar(d, "av")).begarda === ids.length);
    await kor();
    koll("avstängningen: alla avstängda", (await lagen()) === alla("avstängd"), await lagen());
    koll("avstängda produkter syns inte i katalogen", (await nwgGet<{ totalItems: number }>("/catalog/products?shop=nextwave")).totalItems === 0);
    koll("oförändrade stilar laddas inte upp igen", (await begar(d, "uppladdning")).begarda === 0);
    await query("UPDATE nwg_styles SET sent_finger = 'annat-innehall' WHERE club_product_id = ANY($1)", [ids]);
    koll("ändrade stilar begärs", (await begar(d, "uppladdning")).begarda === ids.length);
    await kor();
    l = await lat("/_mock/lage");
    koll("en avstängd produkt som laddas upp igen förblir avstängd", (await lagen()) === alla("avstängd") && l.stilar.every((s) => !s.active), await lagen());
    koll("påslagning begärs för alla", (await begar(d, "pa")).begarda === ids.length);
    await kor();
    koll("påslagningen: alla uppladdade igen", (await lagen()) === alla("uppladdad"), await lagen());

    // 5. En stil som ändrats sedan uppladdningen.
    await query("UPDATE nwg_styles SET sent_finger = 'annat-innehall' WHERE club_product_id = $1", [ids[0]]);
    koll("ändrat innehåll ger läget ändrad", (await stilar({ designId })).find((s) => s.clubProductId === ids[0])?.lage === "ändrad");
    await begar({ ids: [ids[0]] }, "uppladdning");
    await kor();
    koll("och laddas upp igen", (await lagen()) === alla("uppladdad"), await lagen());

    // 6. Ett tillfälligt fel: nytt försök senare, och begäran ligger kvar.
    koll("en redan godkänd stil kontrolleras inte igen", (await begar({ ids: [ids[0]] }, "kontroll")).begarda === 0);
    await query("UPDATE nwg_styles SET kontroll_ok = NULL, kontroll_finger = NULL, kontroll_at = NULL WHERE club_product_id = $1", [ids[0]]);
    await lat("/_mock/nasta", { svar: [503] });
    await begar({ ids: [ids[0]] }, "kontroll");
    await kor();
    let [rad] = await query("SELECT begard, forsok, nasta_at > now() AS senare, nw_fel FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("tillfälligt fel: begäran ligger kvar med ett nytt försök senare", rad.begard === "kontroll" && rad.forsok === 1 && rad.senare === true && /503/.test(String(rad.nw_fel)), JSON.stringify(rad));
    await query("UPDATE nwg_styles SET nasta_at = now() WHERE club_product_id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT begard, forsok, nw_fel FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("nästa försök går igenom och felet försvinner", rad.begard === null && rad.forsok === 0 && rad.nw_fel === null, JSON.stringify(rad));

    // 7. New Wave säger nej: stilen stannar med deras text, utan nya försök.
    await query("UPDATE nwg_styles SET sent_at = NULL, sent_finger = NULL, aktiv = NULL, kontroll_ok = NULL, kontroll_finger = NULL, kontroll_at = NULL WHERE club_product_id = $1", [ids[1]]);
    await lat("/_mock/nasta", { svar: [400] });
    await begar({ ids: [ids[1]] }, "kontroll");
    await kor();
    const nekad = (await stilar({ designId })).find((s) => s.clubProductId === ids[1]);
    koll("nej från New Wave: läget nekad med deras text, ingen begäran kvar", nekad?.lage === "nekad" && /Forced validation error/.test(nekad.nwFel ?? "") && !nekad.begard, JSON.stringify({ lage: nekad?.lage, fel: nekad?.nwFel }));
    await begar({ ids: [ids[1]] }, "uppladdning");
    await kor();
    koll("efter rättning går den upp", (await stilar({ designId })).find((s) => s.clubProductId === ids[1])?.lage === "uppladdad");

    // 8. En produkt som tas ur shoppen stängs av hos New Wave, och slås på igen när den publiceras på nytt.
    await query("UPDATE club_products SET status = 'borttagen' WHERE id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT aktiv, av_skal FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("tagen ur shoppen: avstängd hos New Wave", rad.aktiv === false && rad.av_skal === "borttagen", JSON.stringify(rad));
    await query("UPDATE club_products SET status = 'publicerad' WHERE id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT aktiv, av_skal FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("publicerad igen: påslagen hos New Wave", rad.aktiv === true && rad.av_skal === null, JSON.stringify(rad));
    await begar({ ids: [ids[1]] }, "av");
    await kor();
    await kor();
    koll("en produkt som Craft stängt av för hand slås inte på av sig själv", (await stilar({ designId })).find((s) => s.clubProductId === ids[1])?.lage === "avstängd");

    // 9. Lås och gamla begäranden.
    await begar({ ids: [ids[0]] }, "av");
    await query("UPDATE nwg_styles SET last_till = now() + interval '5 minutes' WHERE club_product_id = $1", [ids[0]]);
    await kor();
    koll("en låst stil lämnas åt den som arbetar med den", (await stilar({ designId })).find((s) => s.clubProductId === ids[0])?.aktiv === true);
    await query("UPDATE nwg_styles SET last_till = NULL, begard_at = now() - interval '25 hours' WHERE club_product_id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT begard, aktiv FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("en begäran som legat över ett dygn släpps utan att utföras", rad.begard === null && rad.aktiv === true, JSON.stringify(rad));
  } finally {
    // Raderna ställs tillbaka: inget i den lokala databasen ska se uppladdat ut efter provet.
    await query("UPDATE club_products SET status = 'publicerad' WHERE id = ANY($1)", [ids]);
    await query("UPDATE nwg_styles SET kontroll_ok = NULL, kontroll_finger = NULL, kontroll_at = NULL, kontroll_svar = NULL, sent_at = NULL, sent_finger = NULL, svar = NULL, aktiv = NULL, aktiv_at = NULL, av_skal = NULL, nw_fel = NULL, begard = NULL, begard_at = NULL, forsok = 0, nasta_at = NULL, last_till = NULL WHERE club_product_id = ANY($1)", [ids]);
    await query("DELETE FROM nwg_lag WHERE club_id = ANY($1)", [klubbar]);
    mock.kill();
    await stangPdfMotorn().catch(() => {});
  }
  console.log(fel ? `\n${fel} fel` : "\nAllt gick igenom");
  process.exit(fel ? 1 : 0);
}

main().catch((e) => {
  console.error("FEL:", e instanceof Error ? (e.stack ?? e.message).slice(0, 800) : e);
  process.exit(2);
});
