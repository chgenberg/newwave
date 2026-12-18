// Prov av mejlen till klubbarna (lib/poc/klubbmejl.ts), med en transport som fångar mejlen i stället för att skicka
// dem. Inget mejl lämnar datorn: mejlinställningarna i miljön nollställs, alla anrop utanför datorn stoppas och
// mottagarna byts mot påhittade adresser på example.com medan provet körs. Efteråt ställs utkasten tillbaka.
//
//   node node_modules/.bin/jiti scripts/klubbmejl-prov.ts [utkastets id] [--ut=<mapp>] [--server=http://127.0.0.1:3300]
//
// Provet läser och ändrar utkast i den lokala databasen (DATABASE_URL i .env.local) och vägrar en databas på en annan
// dator. Mockuperna hämtas från servern som redan kör (`--server`), så den ska vara igång. Med `--ut` sparas mejlet
// som sida, text och bilagor i mappen, så att det går att titta på.

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createJiti } from "jiti";
import sharp from "sharp";
import type { Mail, MailResult } from "../lib/mail";

const ROT = process.cwd();
const args = process.argv.slice(2);
const flagga = (namn: string) => args.find((a) => a.startsWith(`--${namn}=`))?.slice(namn.length + 3);
const UT = flagga("ut");
const SERVER = flagga("server") ?? "http://127.0.0.1:3300";
const VALT = args.find((a) => !a.startsWith("--"));

const KLUBBEN = ["ordforande@example.com", "kansli@example.com"];
const PROV_TILL = "prov@example.com";
const MEJL_ENV = ["RESEND_API_KEY", "KLUBBMEJL_FROM", "KLUBBMEJL_SEND", "KLUBBMEJL_PROV_TILL", "KLUBBMEJL_REPLY_TO", "KLUBBMEJL_BCC"];

let felaktiga = 0;
const rad = (ok: boolean, vad: string, detalj = "") => {
  if (!ok) felaktiga++;
  console.log(`${ok ? "  ok " : "  FEL"}  ${vad}${detalj ? ` – ${detalj}` : ""}`);
};
const rubrik = (s: string) => console.log(`\n${s}`);
const samma = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Miljön för ett prov: allt om mejlen tas bort och bara det angivna sätts. */
function miljo(satt: Record<string, string> = {}) {
  for (const n of MEJL_ENV) delete process.env[n];
  Object.assign(process.env, satt);
}

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {}
  miljo();
  const db = new URL(process.env.DATABASE_URL ?? "postgres://saknas");
  if (!["localhost", "127.0.0.1", "::1"].includes(db.hostname)) {
    console.error(`Provet ändrar utkast och körs bara mot en databas på den här datorn, inte ${db.hostname}.`);
    process.exit(2);
  }

  // Inget anrop får lämna datorn: bara servern här hemma (mockuperna) släpps igenom.
  const riktigFetch = globalThis.fetch;
  let stoppade = 0;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const host = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).hostname;
    if (host !== "127.0.0.1" && host !== "localhost") {
      stoppade++;
      throw new Error(`provet stoppade ett anrop till ${host}`);
    }
    return riktigFetch(input, init);
  }) as typeof fetch;

  // jiti känner inte projektets `@/`, så modulerna laddas med aliaset satt (som i scripts/wordmark-bench.mjs).
  const jiti = createJiti(path.join(ROT, "scripts", "klubbmejl-prov.ts"), { alias: { "@/": `${ROT}/` }, fsCache: false });
  const K = await jiti.import<typeof import("../lib/poc/klubbmejl")>("../lib/poc/klubbmejl.ts");
  const C = await jiti.import<typeof import("../lib/poc/content")>("../lib/poc/content.ts");
  const D = await jiti.import<typeof import("../lib/poc/db")>("../lib/poc/db.ts");
  const T = await jiti.import<typeof import("../lib/nwg/trebild")>("../lib/nwg/trebild.ts");
  const S = await jiti.import<typeof import("../lib/store")>("../lib/store.ts");
  const ctx = { origin: SERVER, cookie: "" };

  // Transporten som fångar mejlen. `svar` styr vad den svarar, för proven av misslyckade utskick.
  const fangade: { mejl: Mail; vid: number }[] = [];
  let svar: (m: Mail) => MailResult = () => ({ sent: true });
  K.__sattTransport(async (m) => {
    fangade.push({ mejl: m, vid: Date.now() });
    return svar(m);
  });
  const tom = () => fangade.splice(0);

  // Utkastet: det angivna, annars det senaste med flera produkter – helst ur en design som heter "Prov New Wave …".
  await K.mejlUtskick(["-"]);
  const [vald] = await D.query<{ id: string; design_id: string }>(
    `SELECT id, design_id FROM poc_content_drafts WHERE ($1::text IS NULL OR id = $1) AND jsonb_array_length(products) > 1
     ORDER BY (design_name LIKE 'Prov New Wave%') DESC, updated_at DESC LIMIT 1`,
    [VALT ?? null],
  );
  if (!vald) {
    console.error("Inget utkast att prova med. Skapa ett på /newwave/craft/utskick och kör igen.");
    process.exit(2);
  }
  const id = vald.id;
  const designId = vald.design_id;

  // Designens utkast som de är nu, i den ordning de skickas, för att ställa tillbaka dem efteråt. Tiderna läses som
  // text, så att de kommer tillbaka på mikrosekunden.
  const KOLUMNER = "id, mail, texts, status, sent_at::text, updated_at::text, shop_url, mejl_skickat_at::text, mejl_till, mejl_prov, mejl_fel_at::text";
  const fore = await D.query(`SELECT ${KOLUMNER} FROM poc_content_drafts WHERE design_id = $1 ORDER BY club_name, id`, [designId]);
  // Storyn och affischen ritas om för provets länkar och sparas på disk; de filerna tas bort efteråt.
  const BILDER = path.join(ROT, ".data", "poc", "innehall");
  const bilderna = () => {
    try {
      return readdirSync(BILDER);
    } catch {
      return [];
    }
  };
  const bilderFore = new Set(bilderna());
  const aterstall = async () => {
    for (const r of fore) {
      await D.query(
        `UPDATE poc_content_drafts SET mail = $2::jsonb, status = $3, sent_at = $4::timestamptz, updated_at = $5::timestamptz, shop_url = $6, mejl_skickat_at = $7::timestamptz, mejl_till = $8::jsonb, mejl_prov = $9, mejl_fel_at = $10::timestamptz, texts = $11::jsonb WHERE id = $1`,
        [r.id, JSON.stringify(r.mail), r.status, r.sent_at, r.updated_at, r.shop_url, r.mejl_skickat_at, r.mejl_till == null ? null : JSON.stringify(r.mejl_till), r.mejl_prov, r.mejl_fel_at, JSON.stringify(r.texts)],
      );
    }
    for (const fil of bilderna()) if (!bilderFore.has(fil)) rmSync(path.join(BILDER, fil), { force: true });
  };
  process.on("SIGINT", () => void aterstall().finally(() => process.exit(130)));
  /** Sätter påhittade mottagare (eller inga) och gör utkastet oskickat igen. Med `publik` byts sajtens adress i länkarna mot en publik. */
  const PUBLIK = "https://example.com";
  const stall = (draftId: string, till: string[], publik = false) =>
    D.query(
      `UPDATE poc_content_drafts d SET mail = jsonb_set(replace(d.mail::text, o.origin, o.ny)::jsonb, '{to}', $2::jsonb), texts = replace(d.texts::text, o.origin, o.ny)::jsonb,
         shop_url = replace(d.shop_url, o.origin, o.ny), status = 'utkast', sent_at = NULL, mejl_skickat_at = NULL, mejl_till = NULL, mejl_prov = NULL, mejl_fel_at = NULL
       FROM (SELECT substring(shop_url from '^https?://[^/]+') AS origin, CASE WHEN $3 THEN $4 ELSE substring(shop_url from '^https?://[^/]+') END AS ny FROM poc_content_drafts WHERE id = $1) o
       WHERE d.id = $1`,
      [draftId, JSON.stringify(till), publik, PUBLIK],
    );
  const laget = async (draftId: string) => {
    const d = await C.getDraft(draftId, null);
    return { status: d?.status, utskick: (await K.mejlUtskick([draftId])).get(draftId) };
  };

  try {
    for (const r of fore) await stall(r.id as string, r.id === id ? KLUBBEN : []);
    const utkast = (await C.getDraft(id, null))!;
    console.log(`Utkastet ${id}: ${utkast.clubName}, ”${utkast.designName}”, ${utkast.products.length} produkter. Mottagare under provet: ${KLUBBEN.join(", ")}.`);

    rubrik("a) Ingenting inställt");
    miljo();
    let lage = K.klubbmejlLage();
    rad(!lage.installt && !lage.pa && lage.provTill === null, "läget säger att mejltjänsten inte är inställd", `saknas: ${lage.saknas.join("; ")}`);
    let ut = await K.skickaKlubbmejl(id, ctx, null);
    rad(!ut.skickat && ut.skal === "inte inställt" && fangade.length === 0, "nej utan att röra transporten", `skäl: ${ut.skal}`);
    miljo({ RESEND_API_KEY: "prov-nyckel", KLUBBMEJL_SEND: "1" });
    ut = await K.skickaKlubbmejl(id, ctx, null);
    rad(!ut.skickat && ut.skal === "inte inställt" && fangade.length === 0, "nyckel och KLUBBMEJL_SEND=1 men ingen avsändare: nej", `skäl: ${ut.skal}`);

    rubrik("b) Nyckel och avsändare, men utskicket inte påslaget och ingen provadress");
    const grund = { RESEND_API_KEY: "prov-nyckel", KLUBBMEJL_FROM: "Craft Klubbmerch <klubb@example.com>" };
    miljo(grund);
    lage = K.klubbmejlLage();
    rad(lage.installt && !lage.pa && lage.provTill === null, "inställt men inte påslaget");
    ut = await K.skickaKlubbmejl(id, ctx, null);
    rad(!ut.skickat && ut.skal === "avstängt" && fangade.length === 0, "nej utan att röra transporten", `skäl: ${ut.skal}`);
    for (const v of ["0", "true", "ja", " 1"]) {
      miljo({ ...grund, KLUBBMEJL_SEND: v });
      ut = await K.skickaKlubbmejl(id, ctx, null);
      rad(!ut.skickat && ut.skal === "avstängt" && fangade.length === 0, `KLUBBMEJL_SEND="${v}" slår inte på utskicket`);
    }
    miljo({ ...grund, KLUBBMEJL_SEND: "1", KLUBBMEJL_PROV_TILL: "prov(at)example.com" });
    ut = await K.skickaKlubbmejl(id, ctx, null);
    rad(!ut.skickat && ut.skal === "inte inställt" && fangade.length === 0, "felskriven provadress stänger utskicket, även med KLUBBMEJL_SEND=1", `saknas: ${K.klubbmejlLage().saknas.join("; ")}`);
    const batchAv = await K.skickaDesign(designId, ctx);
    rad(batchAv.skickade === 0 && fangade.length === 0, "inte heller hela designen skickas");

    rubrik("c) Provadress");
    miljo({ ...grund, KLUBBMEJL_PROV_TILL: PROV_TILL, KLUBBMEJL_BCC: "kopia@example.com" });
    ut = await K.skickaKlubbmejl(id, ctx, null);
    let [f] = fangade;
    rad(ut.skickat && ut.prov && fangade.length === 1, "ett enda mejl lämnades till transporten", `${fangade.length} mejl`);
    rad(samma(f?.mejl.to, [PROV_TILL]) && !f?.mejl.bcc, "det gick bara till provadressen, utan kopia", `till: ${JSON.stringify(f?.mejl.to)}`);
    rad(KLUBBEN.every((a) => f?.mejl.text.includes(a) && f?.mejl.html?.includes(a)) && Boolean(f?.mejl.text.startsWith("Provutskick. Skulle ha gått till:")), "klubbens adresser står överst i mejlet, i text och HTML", f?.mejl.text.split("\n")[0]);
    rad(Boolean(f?.mejl.subject.startsWith("[Prov] ")) && !f?.mejl.idempotencyKey, "ämnet är märkt [Prov]");
    let nu = await laget(id);
    rad(nu.status === "utkast" && nu.utskick?.prov === true, "utkastet är inte markerat som skickat, och provet är uppskrivet", `status ${nu.status}, uppskrivet som prov: ${nu.utskick?.prov}`);
    const provHtml = f?.mejl.html ?? "";
    tom();
    miljo({ ...grund, KLUBBMEJL_PROV_TILL: PROV_TILL, KLUBBMEJL_SEND: "1" });
    ut = await K.skickaKlubbmejl(id, ctx, null);
    nu = await laget(id);
    rad(ut.skickat && ut.prov && fangade.length === 1 && samma(fangade[0].mejl.to, [PROV_TILL]) && nu.status === "utkast", "med KLUBBMEJL_SEND=1 också: provadressen går före, utkastet är kvar som utkast");
    tom();

    rubrik("d) Skarpt: KLUBBMEJL_SEND=1 utan provadress");
    const skarpt = { ...grund, KLUBBMEJL_SEND: "1", KLUBBMEJL_REPLY_TO: "svar@example.com", KLUBBMEJL_BCC: "kopia@example.com" };
    miljo(skarpt);
    if (/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(utkast.shopUrl)) {
      ut = await K.skickaKlubbmejl(id, ctx, null);
      rad(!ut.skickat && ut.skal === "misslyckades" && fangade.length === 0, "utkast vars länkar går till den här datorn skickas inte skarpt", utkast.shopUrl);
      await stall(id, KLUBBEN, true);
    }
    ut = await K.skickaKlubbmejl(id, ctx, null);
    [f] = fangade;
    rad(ut.skickat && !ut.prov && fangade.length === 1, "ett enda mejl lämnades till transporten", `${fangade.length} mejl`);
    rad(samma(f?.mejl.to, KLUBBEN) && samma(ut.till, KLUBBEN), "det gick till klubbens adresser, alla i samma mejl", `till: ${JSON.stringify(f?.mejl.to)}`);
    rad(f?.mejl.from === grund.KLUBBMEJL_FROM && f?.mejl.replyTo === "svar@example.com" && f?.mejl.bcc === "kopia@example.com" && Boolean(f?.mejl.idempotencyKey), "avsändare, svarsadress, kopia och nyckel mot dubbla utskick är med");
    rad(!f?.mejl.text.includes("Provutskick") && !f?.mejl.html?.includes("Provutskick") && !f?.mejl.subject.includes("Prov]"), "ingen provrad i det skarpa mejlet");
    nu = await laget(id);
    rad(nu.status === "skickat" && nu.utskick?.prov === false && nu.utskick.till === KLUBBEN.length, "utkastet är markerat som skickat och utskicket uppskrivet", `status ${nu.status}, ${nu.utskick?.till} adresser, ${nu.utskick?.at}`);
    const skarptMejl = f?.mejl;
    tom();

    rubrik("e) En gång till");
    ut = await K.skickaKlubbmejl(id, ctx, null);
    rad(!ut.skickat && ut.skal === "redan skickat" && fangade.length === 0, "nej utan att röra transporten", `skäl: ${ut.skal}`);
    await C.setDraftStatus(id, "utkast", null);
    const tva = await Promise.all([K.skickaKlubbmejl(id, ctx, null), K.skickaKlubbmejl(id, ctx, null)]);
    rad(fangade.length === 1 && tva.filter((x) => x.skickat).length === 1 && tva.some((x) => x.skal === "redan skickat"), "två anrop samtidigt ger ett mejl", `${fangade.length} mejl, svar: ${tva.map((x) => (x.skickat ? "skickat" : x.skal)).join(" och ")}`);
    rad(fangade[0]?.mejl.idempotencyKey === skarptMejl?.idempotencyKey, "samma mejl får samma nyckel, så att mejltjänsten känner igen en dubblett");
    tom();

    rubrik("f) Mejlet");
    const aktuellt = (await C.getDraft(id, null))!;
    const mejl = await K.byggKlubbmejl(aktuellt, ctx);
    const storlek = K.mejlStorlek(mejl);
    rad(storlek < 8 * 1024 * 1024, "hela mejlet väger under 8 MB som det skickas", `${(storlek / 1024 / 1024).toFixed(2)} MB, varav HTML ${(Buffer.byteLength(mejl.html) / 1024).toFixed(0)} kB`);
    const namn = mejl.bilagor.map((b) => b.filnamn);
    const story = mejl.bilagor.find((b) => b.filnamn === "story-1080x1920.jpg");
    const affisch = mejl.bilagor.find((b) => b.filnamn === "affisch-A4.jpg");
    const produkter = mejl.bilagor.filter((b) => /^produkt-\d+\.jpg$/.test(b.filnamn));
    const matt = async (b?: { data: Buffer }) => (b ? await sharp(b.data).metadata() : null);
    const [ms, ma, mp] = [await matt(story), await matt(affisch), await Promise.all(produkter.map(matt))];
    rad(ms?.format === "jpeg" && ms.width === 1080 && ms.height === 1920, "storyn är med som JPG i 1080 × 1920", `${((story?.data.length ?? 0) / 1024).toFixed(0)} kB`);
    rad(ma?.format === "jpeg" && Math.abs((ma.width ?? 0) / (ma.height ?? 1) - 210 / 297) < 0.01, "affischen är med som JPG i A4", `${ma?.width} × ${ma?.height}, ${((affisch?.data.length ?? 0) / 1024).toFixed(0)} kB`);
    rad(produkter.length === Math.min(utkast.products.length, 12) && mp.every((m) => m?.format === "jpeg" && Math.max(m.width ?? 0, m.height ?? 0) <= 1200), "produkternas bilder är med, högst 1200 punkter", `${produkter.length} av ${utkast.products.length}: ${mp.map((m) => `${m?.width}×${m?.height}`).join(", ")}; ${namn.slice(2).join(", ")}`);
    const cidHtml = [...mejl.html.matchAll(/src="cid:([^"]+)"/g)].map((m) => m[1]);
    const cidBilagor = mejl.bilagor.flatMap((b) => (b.cid ? [b.cid] : []));
    rad(cidHtml.length > 0 && samma([...cidHtml].sort(), [...cidBilagor].sort()), "varje bild i mejlet (cid:) finns som bilaga, och tvärtom", cidHtml.join(", "));
    rad(samma(skarptMejl?.attachments?.map((a) => [a.filename, a.contentId ?? null]), mejl.bilagor.map((b) => [b.filnamn, b.cid ?? null])), "samma bilagor lämnades till transporten");
    rad(!/<script|<link|<style|javascript:|src="https?:|url\(/i.test(mejl.html), "HTML utan skript, stilmallar och bilder utifrån");
    const texter = [aktuellt.texts.instagram.trim(), aktuellt.texts.facebook.trim(), "Vill ni inte ha fler mejl från oss? Svara på det här mejlet så tar vi bort er."];
    rad(texter.every((t) => mejl.text.includes(t)), "textversionen har hela Instagram- och Facebooktexten och raden om att slippa fler mejl");
    const platt = (s: string) => s.replace(/<br>/g, "\n").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
    rad(texter.every((t) => platt(mejl.html).includes(t)), "HTML-versionen har samma texter");
    rad(!/nyhetsbrev|innehållspaket|\.zip|Det ligger som bilaga/i.test(mejl.text), "mejlet lovar inget som inte är med (nyhetsbrev, zip)");
    rad((mejl.text.match(/Er klubbshop: \S+/g) ?? []).length === 1 && (mejl.html.match(/Till klubbshoppen/g) ?? []).length === 1 && mejl.html.includes(`href="${PUBLIK}/`), "länken till klubbshoppen står en gång, som knapp i HTML");
    const forhands = K.forhandsvisning(mejl);
    rad(!forhands.includes("cid:") && (forhands.match(/src="data:image\/jpeg;base64,/g) ?? []).length === cidHtml.length, "förhandsvisningen har bilderna i sidan i stället för cid:");
    if (UT) {
      mkdirSync(path.join(UT, "bilagor"), { recursive: true });
      writeFileSync(path.join(UT, "mejl.html"), forhands);
      writeFileSync(path.join(UT, "mejl.txt"), mejl.text);
      writeFileSync(path.join(UT, "mejl-prov.html"), provHtml.replace(/src="cid:([^"]+)"/g, (hel, cid: string) => `src="data:image/jpeg;base64,${mejl.bilagor.find((b) => b.cid === cid)?.data.toString("base64") ?? ""}"`));
      for (const b of mejl.bilagor) writeFileSync(path.join(UT, "bilagor", b.filnamn), b.data);
      console.log(`  Sparat i ${UT}: mejl.html, mejl-prov.html, mejl.txt och bilagor/`);
    }

    rubrik("f2) Plaggen i 3D");
    // 3D-bilderna ritas av serverns kö (lib/nwg/trebild.ts). Här provas bara mejlet: utan bilder, och med påhittade
    // bilder som läggs i tabellen under provet. Det som fanns läggs tillbaka efteråt, och inget ritas.
    const plagg = T.treProdukter(aktuellt);
    if (!plagg.length) console.log("  (hoppas över: utkastet har inga plagg)");
    else {
      const plaggIds = plagg.map((x) => x.id);
      await T.treBilder(plaggIds);
      const sparade = await D.query<{ club_product_id: string; url: string; stampel: string; created_at: string }>("SELECT club_product_id, url, stampel, created_at::text FROM nwg_trebilder WHERE club_product_id = ANY($1)", [plaggIds]);
      const provfiler: string[] = [];
      try {
        await D.query("DELETE FROM nwg_trebilder WHERE club_product_id = ANY($1)", [plaggIds]);
        const utan = await K.byggKlubbmejl(aktuellt, ctx);
        rad(!utan.bilagor.some((b) => b.filnamn.startsWith("3d-")) && !/ i 3D/.test(utan.html) && !/3D/.test(utan.text), "utan 3D-bilder byggs mejlet ändå, och nämner dem inte", `${utan.bilagor.length} bilagor`);
        rad(utan.bilagor.some((b) => b.filnamn === "story-1080x1920.jpg") && utan.bilagor.some((b) => /^produkt-\d+\.jpg$/.test(b.filnamn)), "storyn och produktbilderna är kvar utan 3D-bilder");

        for (const [i, x] of plagg.entries()) {
          const bild = await sharp({ create: { width: 1200, height: 1200, channels: 3, background: ["#C8D6E5", "#E5D8C8", "#D6E5C8", "#E5C8D6"][i % 4] } }).jpeg({ quality: 85 }).toBuffer();
          const fil = await S.saveFile(bild, "jpg");
          provfiler.push(fil.id);
          await D.query("INSERT INTO nwg_trebilder (club_product_id, url, stampel) VALUES ($1, $2, 'prov')", [x.id, fil.url]);
        }
        const med = await K.byggKlubbmejl(aktuellt, ctx);
        const tre = med.bilagor.filter((b) => b.filnamn.startsWith("3d-"));
        const mt = await Promise.all(tre.map((b) => sharp(b.data).metadata()));
        rad(tre.length === Math.min(plagg.length, T.TREBILDER_PER_UTKAST) && new Set(tre.map((b) => b.filnamn)).size === tre.length, "en 3D-bild per plagg som bilaga, med egna filnamn", tre.map((b) => b.filnamn).join(", "));
        rad(mt.every((m) => m.format === "jpeg" && Math.max(m.width ?? 0, m.height ?? 0) <= 1000), "3D-bilderna är JPG, högst 1000 punkter", mt.map((m) => `${m.width} × ${m.height}`).join(", "));
        const cidMed = [...med.html.matchAll(/src="cid:([^"]+)"/g)].map((m) => m[1]);
        rad(tre.every((b) => b.cid && cidMed.includes(b.cid)) && samma([...cidMed].sort(), med.bilagor.flatMap((b) => (b.cid ? [b.cid] : [])).sort()), "3D-bilderna ligger i mejlet (cid:) och varje bild i mejlet finns som bilaga");
        rad((med.html.match(/ i 3D<\/p>/g) ?? []).length === tre.length && /också i 3D/.test(med.text) && /också i 3D/.test(med.html), "plaggens namn står under 3D-bilderna, och texten nämner dem", (med.text.match(/[^.\n]*3D[^.\n]*\./g) ?? []).map((s) => s.trim()).join(" | "));
        const ordning = med.bilagor.map((b) => b.filnamn);
        const forsta = (re: RegExp) => ordning.findIndex((n) => re.test(n));
        rad(forsta(/^3d-/) > -1 && forsta(/^3d-/) < forsta(/^story-/) && (forsta(/^foto-/) < 0 || forsta(/^foto-/) < forsta(/^3d-/)), "3D-bilderna kommer efter fotografierna och före storyn bland bilagorna", ordning.join(", "));
        rad(K.mejlStorlek(med) < 8 * 1024 * 1024, "mejlet väger under 8 MB också med 3D-bilderna", `${(K.mejlStorlek(med) / 1024 / 1024).toFixed(2)} MB`);
        if (UT) writeFileSync(path.join(UT, "mejl-med-3d-prov.html"), K.forhandsvisning(med));
      } finally {
        await D.query("DELETE FROM nwg_trebilder WHERE club_product_id = ANY($1)", [plaggIds]);
        for (const r of sparade) await D.query("INSERT INTO nwg_trebilder (club_product_id, url, stampel, created_at) VALUES ($1, $2, $3, $4::timestamptz)", [r.club_product_id, r.url, r.stampel, r.created_at]);
        for (const fil of provfiler) rmSync(path.join(ROT, ".data", "files", fil), { force: true });
      }
      const tillbaka = await D.query<{ club_product_id: string; url: string }>("SELECT club_product_id, url FROM nwg_trebilder WHERE club_product_id = ANY($1) ORDER BY 1", [plaggIds]);
      rad(samma(tillbaka, [...sparade].sort((a, b) => a.club_product_id.localeCompare(b.club_product_id)).map((r) => ({ club_product_id: r.club_product_id, url: r.url }))), `3D-bilderna som fanns före provet (${sparade.length}) ligger kvar`);
    }

    rubrik("g) Hela designen");
    const alla = fore.map((r) => r.id as string);
    if (alla.length < 3) console.log("  (hoppas över: designen har färre än tre utkast)");
    else {
      const [a, b, c] = alla;
      const nollstall = async () => {
        await stall(a, ["a@example.com"], true);
        await stall(b, ["b@example.com", "b2@example.com"], true);
        await stall(c, [], true);
        for (const x of alla.slice(3)) await stall(x, []);
        tom();
      };
      await nollstall();
      miljo(skarpt);
      let omgang = await K.skickaDesign(designId, ctx, { max: 1 });
      rad(omgang.skickade === 1 && omgang.kvar === 1 && omgang.hoppade.saknarAdress === alla.length - 2 && fangade.length === 1, "max 1: ett mejl, ett kvar, de utan adress hoppas över", JSON.stringify(omgang));
      omgang = await K.skickaDesign(designId, ctx, { max: 5 });
      rad(omgang.skickade === 1 && omgang.kvar === 0 && omgang.hoppade.redanSkickade === 1 && fangade.length === 2, "nästa anrop skickar resten och säger 0 kvar", JSON.stringify(omgang));
      rad(fangade.every((x) => (x.mejl.to as string[]).every((t) => t.endsWith("@example.com"))) && new Set(fangade.map((x) => JSON.stringify(x.mejl.to))).size === 2, "varje klubb fick sitt eget mejl");
      omgang = await K.skickaDesign(designId, ctx);
      rad(omgang.skickade === 0 && omgang.kvar === 0 && fangade.length === 2, "ett anrop till skickar ingenting");

      await nollstall();
      omgang = await K.skickaDesign(designId, ctx);
      const mellan = fangade.length === 2 ? fangade[1].vid - fangade[0].vid : 0;
      rad(omgang.skickade === 2 && mellan >= 590, "minst 600 ms mellan mejlen", `${mellan} ms`);

      await nollstall();
      const nekat: MailResult = { sent: false, reason: "failed", status: 422, error: "validation_error" };
      svar = (m) => ((m.to as string[]).includes("a@example.com") ? nekat : { sent: true });
      omgang = await K.skickaDesign(designId, ctx, { max: 1 });
      rad(omgang.skickade === 0 && omgang.misslyckade === 1 && omgang.kvar === 2 && (await laget(a)).status === "utkast", "ett mejl som mejltjänsten nekar räknas som misslyckat och utkastet är kvar som utkast", JSON.stringify(omgang));
      omgang = await K.skickaDesign(designId, ctx, { max: 1 });
      rad(omgang.skickade === 1 && omgang.kvar === 1 && (await laget(b)).status === "skickat", "nästa anrop tar de andra först: det misslyckade provas sist", JSON.stringify(omgang));
      svar = () => ({ sent: true });

      await nollstall();
      await stall(c, ["c@example.com"], true);
      for (const x of alla.slice(3)) await stall(x, [`${x}@example.com`]);
      miljo({ ...grund, KLUBBMEJL_PROV_TILL: PROV_TILL, KLUBBMEJL_SEND: "1" });
      omgang = await K.skickaDesign(designId, ctx, { max: 50 });
      const statusar = await Promise.all(alla.map(async (x) => (await laget(x)).status));
      rad(omgang.skickade === Math.min(alla.length, K.PROV_MAX) && omgang.kvar === 0 && fangade.every((x) => samma(x.mejl.to, [PROV_TILL])) && statusar.every((s) => s === "utkast"), `som prov: högst ${K.PROV_MAX} mejl, alla till provadressen, inget utkast markerat`, JSON.stringify(omgang));
      tom();
    }
  } finally {
    await aterstall();
    K.__sattTransport(null);
  }

  rubrik("Efteråt");
  const efter = await D.query(`SELECT ${KOLUMNER} FROM poc_content_drafts WHERE design_id = $1 ORDER BY club_name, id`, [designId]);
  rad(samma(efter, fore), `designens ${fore.length} utkast är tillbaka som de var`);
  rad(stoppade === 0, "inget anrop gjordes utanför datorn", `${stoppade} stoppade`);

  console.log(felaktiga ? `\n${felaktiga} fel.` : "\nAllt stämmer.");
  process.exit(felaktiga ? 1 : 0);
}

main().catch((e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : e);
  process.exit(1);
});
