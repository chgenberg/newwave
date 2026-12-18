// Prov av hela vägen mot New Wave – kontroll, uppladdning (avstängd från början), påslagning, avstängning, id:n,
// avstämningen mot katalogen, gränserna för antal anrop, nya försök och fel – mot låtsasservern (scripts/nwg-mock.mjs). Ingenting går till New Wave: adresserna pekar på den egna datorn och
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
  const { begar, forberedPublicerade, korBegarda, stamAvKatalogen, stilar, stilLage } = await import("@/lib/nwg/stil");
  const { nwgGet, nwgSetActive } = await import("@/lib/nwg/client");

  let fel = 0;
  const koll = (vad: string, ok: boolean, mer = "") => {
    console.log(`${ok ? "✓" : "✗"} ${vad}${!ok && mer ? ` – ${mer}` : ""}`);
    if (!ok) fel++;
  };
  const lat = async (path: string, body?: unknown) => (await fetch(`${BAS}${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) })).json() as Promise<{ stilar: { nyckel: string; active: boolean; styleId: string; shop: { teamId: string; leagueId: string; collectionId?: string } }[]; logg: { vad: string; nyckel: string }[]; takt: { mestSamtidigt: number; nekade: number } }>;
  for (let i = 0; i < 50; i++) if (await fetch(`${BAS}/_mock/lage`).then((r) => r.ok).catch(() => false)) break; else await new Promise((r) => setTimeout(r, 100));

  // En design med några få publicerade plagg, som inte har något hos New Wave sedan förut.
  const [vald] = await query(
    `SELECT s.design_id, count(*)::int AS n FROM nwg_styles s JOIN club_products c ON c.id = s.club_product_id AND c.status = 'publicerad'
     WHERE ($1::text IS NULL OR s.design_id = $1) GROUP BY 1 HAVING count(*) BETWEEN 2 AND 6 AND bool_and(s.status = 'förberedd' AND s.sent_at IS NULL AND s.kontroll_at IS NULL) ORDER BY 2, 1 LIMIT 1`,
    [process.argv[2] ?? null],
  );
  if (!vald) throw new Error("Hittade ingen design med två till sex förberedda plagg utan något hos New Wave.");
  const designId = String(vald.design_id);
  const d = { designIds: [designId], bolag: null };
  const ids = (await query("SELECT club_product_id FROM nwg_styles WHERE design_id = $1", [designId])).map((r) => String(r.club_product_id));
  // Stilar som redan ligger hos New Wave sedan förut (t.ex. den riktiga provprodukten) är med i avstämningen. De är
  // avstängda och finns inte hos låtsasservern, så de stämmer: de räknas med i det som ska stämma.
  const [{ n: andra }] = await query("SELECT count(*)::int AS n FROM nwg_styles WHERE sent_at IS NOT NULL AND design_id <> $1 AND aktiv = false", [designId]);
  const klubbar = (await query("SELECT DISTINCT club_id FROM nwg_styles WHERE design_id = $1", [designId])).map((r) => String(r.club_id));
  console.log(`Designen ${designId}: ${ids.length} plagg, ${klubbar.length} klubb${klubbar.length === 1 ? "" : "ar"}\n`);
  const lagen = async () => (await stilar({ designId, limit: 50, bolag: null })).map((s) => s.lage).sort().join(",");
  const alla = (l: string) => Array(ids.length).fill(l).join(",");
  const kor = async () => {
    for (let n = 0; n < 20; n++) if (!(await korBegarda({ maxMs: 60_000 })).gjorda) break;
  };

  try {
    await lat("/_mock/rensa", {});
    // Stilarna byggs om med den nuvarande versionen, så att de går att begära.
    for (let kvar = 1; kvar > 0; ) kvar = (await forberedPublicerade({ designId, bara: "alla", max: 6, bolag: null })).kvar && 0;
    koll("byggda utan anmärkning", (await lagen()) === alla("förberedd"), await lagen());

    // 1. Avstängt: ingenting går att begära.
    koll("avstängt: kontroll går inte att begära", (await begar(d, "kontroll")).begarda === 0);
    koll("avstängt: uppladdning går inte att begära", (await begar(d, "uppladdning")).begarda === 0);

    // 2. Bara kontroll.
    process.env.NWG_SEND = "dryrun";
    koll("bara kontroll: uppladdning går inte att begära", (await begar(d, "uppladdning")).begarda === 0);
    koll("bara kontroll: kontroll begärs för alla", (await begar(d, "kontroll")).begarda === ids.length);
    koll("utan urval begärs ingenting", (await begar({ bolag: null }, "kontroll")).begarda === 0);
    await kor();
    koll("kontrollen: alla kontrollerade", (await lagen()) === alla("kontrollerad"), await lagen());
    let l = await lat("/_mock/lage");
    koll("kontrollen: bara dryRun gick, inget sparat hos New Wave", l.stilar.length === 0 && l.logg.length === ids.length && l.logg.every((x) => x.vad === "dryRun"));

    // 3. Uppladdning: dryRun först, sedan det riktiga anropet. Allt nytt laddas upp avstängt.
    process.env.NWG_SEND = "1";
    await lat("/_mock/rensa", {});
    koll("uppladdning begärs för alla", (await begar(d, "uppladdning")).begarda === ids.length);
    await kor();
    koll("uppladdningen: alla ligger hos New Wave, avstängda", (await lagen()) === alla("avstängd"), await lagen());
    l = await lat("/_mock/lage");
    const referenser = new Set(l.stilar.map((x) => x.nyckel.split("/")[0])).size;
    koll("uppladdningen: varje stil kontrollerad och sedan uppladdad med active: false", l.stilar.length === ids.length && l.stilar.every((x) => !x.active) && l.logg.filter((x) => x.vad === "dryRun").length === ids.length && l.logg.filter((x) => x.vad === "uppladdning").length === ids.length);
    // Två plagg under samma referens kan gå upp samtidigt och fråga var för sig; sedan räknas id:t ur referensens configId.
    const fragor = l.logg.filter((x) => x.vad === "active").length;
    koll("id:t hämtas med en fråga per referens, inte per plagg", fragor >= referenser && fragor <= referenser * 2, `${fragor} frågor för ${referenser} referenser och ${ids.length} plagg`);
    let rader = await query("SELECT referens, produktnummer, style_id, config_id, av_skal FROM nwg_styles WHERE club_product_id = ANY($1)", [ids]);
    koll("styleId är sparat för varje produkt och stämmer med New Waves", rader.every((r) => l.stilar.some((x) => x.nyckel === `${r.referens}/${r.produktnummer}` && x.styleId === r.style_id) && r.style_id === `${r.produktnummer}${r.config_id}`), JSON.stringify(rader.map((r) => r.style_id)));
    koll("skälet till att de är avstängda är att de är nya", rader.every((r) => r.av_skal === "ny"));
    koll("kollektionen följer med till New Wave", l.stilar.every((x) => x.shop.collectionId === designId.replace(/[^a-z0-9]/g, "")), l.stilar[0]?.shop.collectionId);
    koll("uppladdade avstängda syns inte i katalogen", (await nwgGet<{ totalItems: number }>("/catalog/products?shop=nextwave")).totalItems === 0);
    const lag = await query("SELECT club_id, team_id, league_id FROM nwg_lag WHERE club_id = ANY($1)", [klubbar]);
    koll("klubbarnas id:n hos New Wave är sparade", lag.length === klubbar.length && lag.every((r) => /^[a-z0-9]+$/.test(String(r.team_id)) && /^[a-z0-9]+$/.test(String(r.league_id))));
    let summor = await stilLage(null, [designId]);
    koll("summorna: avstängda och inte påslagna", summor.avstangda === ids.length && summor.ejPaslagna === ids.length && summor.uppladdade === 0 && summor.begarda === 0, JSON.stringify(summor));
    let av = await stamAvKatalogen();
    koll("avstämningen: allt stämmer medan de är avstängda", av.stammer === ids.length + Number(andra) && !av.saknas.length && !av.synliga.length && !av.utanId.length, JSON.stringify(av));
    koll("det som redan är avstängt går inte att stänga av igen", (await begar(d, "av")).begarda === 0);

    // 4. Påslagning och avstängning.
    koll("påslagning begärs för alla", (await begar(d, "pa")).begarda === ids.length);
    await kor();
    koll("påslagningen: alla uppladdade och påslagna", (await lagen()) === alla("uppladdad"), await lagen());
    const katalog = await nwgGet<{ totalItems: number; items: { styleId: string; hierarchy: { club: { id: string }; collection: { id: string } | null }; images: string[] }[] }>("/catalog/products?shop=nextwave&page=1&pageSize=100");
    koll("katalogen visar produkterna under klubbens nod och kollektionen", katalog.totalItems > 0 && katalog.items.every((x) => lag.some((r) => r.team_id === x.hierarchy.club.id) && x.hierarchy.collection?.id === designId.replace(/[^a-z0-9]/g, "")));
    av = await stamAvKatalogen();
    koll("avstämningen: allt stämmer när de är påslagna", av.stammer === ids.length + Number(andra) && !av.saknas.length && !av.synliga.length, JSON.stringify(av));
    summor = await stilLage(null, [designId]);
    koll("summorna säger samma sak", summor.uppladdade === ids.length && summor.avstangda === 0 && summor.begarda === 0);
    // Någon har stängt av en produkt hos New Wave utan att vi vet: avstämningen ser det.
    await fetch(`${BAS}/styles/${encodeURIComponent(String(rader[0].referens))}/${rader[0].produktnummer}/active`, { method: "PUT", headers: { authorization: "Bearer lat-sas-token", "content-type": "application/json" }, body: JSON.stringify({ active: false }) });
    av = await stamAvKatalogen();
    koll("avstämningen: en påslagen produkt som saknas i katalogen pekas ut", av.saknas.length === 1 && av.saknas[0].styleId === rader[0].style_id, JSON.stringify(av.saknas));
    await nwgSetActive(String(rader[0].referens), String(rader[0].produktnummer), true);

    koll("avstängning begärs för alla", (await begar(d, "av")).begarda === ids.length);
    await kor();
    koll("avstängningen: alla avstängda", (await lagen()) === alla("avstängd"), await lagen());
    koll("avstängda produkter syns inte i katalogen", (await nwgGet<{ totalItems: number }>("/catalog/products?shop=nextwave")).totalItems === 0);
    koll("oförändrade stilar laddas inte upp igen", (await begar(d, "uppladdning")).begarda === 0);
    await query("UPDATE nwg_styles SET sent_finger = 'annat-innehall' WHERE club_product_id = ANY($1)", [ids]);
    summor = await stilLage(null, [designId]);
    koll("summorna: avstängda som ändrats hos oss", summor.avstangdaAndrade === ids.length && summor.ejPaslagna === 0, JSON.stringify(summor));
    koll("ändrade stilar begärs", (await begar(d, "uppladdning")).begarda === ids.length);
    await kor();
    l = await lat("/_mock/lage");
    koll("en avstängd produkt som laddas upp igen förblir avstängd", (await lagen()) === alla("avstängd") && l.stilar.every((x) => !x.active), await lagen());
    koll("påslagning begärs för alla", (await begar(d, "pa")).begarda === ids.length);
    await kor();
    koll("påslagningen: alla uppladdade igen", (await lagen()) === alla("uppladdad"), await lagen());
    await query("UPDATE nwg_styles SET sent_finger = 'annat-innehall' WHERE club_product_id = $1", [ids[0]]);
    await begar({ ids: [ids[0]], bolag: null }, "uppladdning");
    await kor();
    l = await lat("/_mock/lage");
    koll("en påslagen produkt som laddas upp igen förblir påslagen", (await lagen()) === alla("uppladdad") && l.stilar.every((x) => x.active), await lagen());

    // 4b. Gränserna: aldrig fler än två skrivande anrop samtidigt, och 429 och 503 görs om efter New Waves väntetid.
    // Låtsasservern töms och allt laddas upp på nytt, så att räknarna där börjar om.
    await lat("/_mock/rensa", {});
    await query("UPDATE nwg_styles SET sent_finger = 'annat-innehall' WHERE club_product_id = ANY($1)", [ids]);
    await begar(d, "uppladdning");
    await kor();
    rader = await query("SELECT referens, produktnummer, style_id FROM nwg_styles WHERE club_product_id = ANY($1)", [ids]);
    await Promise.all(Array.from({ length: 8 }, (_, n) => nwgSetActive(String(rader[n % rader.length].referens), String(rader[n % rader.length].produktnummer), true)));
    l = await lat("/_mock/lage");
    koll("åtta samtidiga skrivande anrop går två åt gången, och New Wave behöver aldrig neka", l.takt.mestSamtidigt === 2 && l.takt.nekade === 0, JSON.stringify(l.takt));
    await lat("/_mock/nasta", { svar: [429, 503] });
    const fore = (await lat("/_mock/lage")).logg.length;
    const svar = await nwgSetActive(String(rader[0].referens), String(rader[0].produktnummer), true);
    koll("429 och 503 görs om efter Retry-After, och anropet går igenom", svar.status === 200 && (await lat("/_mock/lage")).logg.length === fore + 3);

    // 5. En stil som ändrats sedan uppladdningen.
    await query("UPDATE nwg_styles SET sent_finger = 'annat-innehall' WHERE club_product_id = $1", [ids[0]]);
    koll("ändrat innehåll ger läget ändrad", (await stilar({ designId, bolag: null })).find((s) => s.clubProductId === ids[0])?.lage === "ändrad");
    await begar({ ids: [ids[0]], bolag: null }, "uppladdning");
    await kor();
    koll("och laddas upp igen", (await lagen()) === alla("uppladdad"), await lagen());

    // 6. Ett tillfälligt fel: nytt försök senare, och begäran ligger kvar.
    koll("en redan godkänd stil kontrolleras inte igen", (await begar({ ids: [ids[0]], bolag: null }, "kontroll")).begarda === 0);
    await query("UPDATE nwg_styles SET kontroll_ok = NULL, kontroll_finger = NULL, kontroll_at = NULL WHERE club_product_id = $1", [ids[0]]);
    // 500 är inte ett av de fel New Wave ber oss göra om direkt: kön kommer tillbaka senare.
    await lat("/_mock/nasta", { svar: [500] });
    await begar({ ids: [ids[0]], bolag: null }, "kontroll");
    await kor();
    let [rad] = await query("SELECT begard, forsok, nasta_at > now() AS senare, nw_fel FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("tillfälligt fel: begäran ligger kvar med ett nytt försök senare", rad.begard === "kontroll" && rad.forsok === 1 && rad.senare === true && /500/.test(String(rad.nw_fel)), JSON.stringify(rad));
    await query("UPDATE nwg_styles SET nasta_at = now() WHERE club_product_id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT begard, forsok, nw_fel FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("nästa försök går igenom och felet försvinner", rad.begard === null && rad.forsok === 0 && rad.nw_fel === null, JSON.stringify(rad));

    // 7. New Wave säger nej: stilen stannar med deras text, utan nya försök.
    await query("UPDATE nwg_styles SET sent_at = NULL, sent_finger = NULL, aktiv = NULL, av_skal = NULL, kontroll_ok = NULL, kontroll_finger = NULL, kontroll_at = NULL WHERE club_product_id = $1", [ids[1]]);
    await lat("/_mock/nasta", { svar: [400] });
    await begar({ ids: [ids[1]], bolag: null }, "kontroll");
    await kor();
    const nekad = (await stilar({ designId, bolag: null })).find((s) => s.clubProductId === ids[1]);
    koll("nej från New Wave: läget nekad med deras text, ingen begäran kvar", nekad?.lage === "nekad" && /Forced validation error/.test(nekad.nwFel ?? "") && !nekad.begard, JSON.stringify({ lage: nekad?.lage, fel: nekad?.nwFel }));
    await begar({ ids: [ids[1]], bolag: null }, "uppladdning");
    await kor();
    const uppe = (await stilar({ designId, bolag: null })).find((s) => s.clubProductId === ids[1]);
    koll("efter rättning går den upp, avstängd som allt nytt", uppe?.lage === "avstängd" && uppe.avSkal === "ny" && Boolean(uppe.styleId), JSON.stringify({ lage: uppe?.lage, skal: uppe?.avSkal, id: uppe?.styleId }));
    await begar({ ids: [ids[1]], bolag: null }, "pa");
    await kor();

    // 8. En produkt som tas ur shoppen stängs av hos New Wave, och slås på igen när den publiceras på nytt.
    await query("UPDATE club_products SET status = 'borttagen' WHERE id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT aktiv, av_skal FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("tagen ur shoppen: avstängd hos New Wave", rad.aktiv === false && rad.av_skal === "borttagen", JSON.stringify(rad));
    await query("UPDATE club_products SET status = 'publicerad' WHERE id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT aktiv, av_skal FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("publicerad igen: påslagen hos New Wave", rad.aktiv === true && rad.av_skal === null, JSON.stringify(rad));
    await begar({ ids: [ids[1]], bolag: null }, "av");
    await kor();
    await kor();
    koll("en produkt som Craft stängt av för hand slås inte på av sig själv", (await stilar({ designId, bolag: null })).find((s) => s.clubProductId === ids[1])?.lage === "avstängd");

    // 9. Lås och gamla begäranden.
    await begar({ ids: [ids[0]], bolag: null }, "av");
    await query("UPDATE nwg_styles SET last_till = now() + interval '5 minutes' WHERE club_product_id = $1", [ids[0]]);
    await kor();
    koll("en låst stil lämnas åt den som arbetar med den", (await stilar({ designId, bolag: null })).find((s) => s.clubProductId === ids[0])?.aktiv === true);
    await query("UPDATE nwg_styles SET last_till = NULL, begard_at = now() - interval '25 hours' WHERE club_product_id = $1", [ids[0]]);
    await kor();
    [rad] = await query("SELECT begard, aktiv FROM nwg_styles WHERE club_product_id = $1", [ids[0]]);
    koll("en begäran som legat över ett dygn släpps utan att utföras", rad.begard === null && rad.aktiv === true, JSON.stringify(rad));
  } finally {
    // Raderna ställs tillbaka: inget i den lokala databasen ska se uppladdat ut efter provet.
    await query("UPDATE club_products SET status = 'publicerad' WHERE id = ANY($1)", [ids]);
    await query("UPDATE nwg_styles SET kontroll_ok = NULL, kontroll_finger = NULL, kontroll_at = NULL, kontroll_svar = NULL, sent_at = NULL, sent_finger = NULL, svar = NULL, aktiv = NULL, aktiv_at = NULL, av_skal = NULL, style_id = NULL, config_id = NULL, nw_fel = NULL, begard = NULL, begard_at = NULL, forsok = 0, nasta_at = NULL, last_till = NULL WHERE club_product_id = ANY($1)", [ids]);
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
