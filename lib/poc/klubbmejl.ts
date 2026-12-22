import { logga } from "@/lib/handelser/logg";
import { marktBild } from "@/lib/ai/etikettBild";
import { arAiMarkt } from "@/lib/ai/markning";
import { sprakFor, texter } from "@/lib/sprak";
import { createHash } from "node:crypto";
import type { Bolag } from "./store";
import sharp from "sharp";
import { type Mail, type MailResult, sendMail } from "@/lib/mail";
import { AI_ETIKETT } from "@/lib/ai/etikett";
import { esc } from "@/lib/newwave/newsletterHtml";
import { treBilder, treBildMarkt, treProdukter } from "@/lib/nwg/trebild";
import { type ContentDraft, ContentError, draftImage, type DraftProduct, type FetchCtx, fetchImage, getDraft, klubbensMarkning, listDrafts, materialKlubb, photoFile, setDraftStatus } from "./content";
import { filmNamn, sparadFilm } from "./film";
import { fotonFor, fotonKravs } from "./fotoko";
import { aiVantar } from "./material";
import { iso, query, tx } from "./db";

/**
 * Mejlet till klubben när Craft godkänt en kollektion: texterna till Instagram och Facebook i mejlet, produkternas
 * bilder inbäddade, och storyn och affischen som bilagor. Klubbarna har ingen inloggning – mejlet är hela leveransen.
 *
 * AI-bilderna ligger överst, och under dem plaggen i 3D (lib/nwg/trebild.ts) när de bilderna finns. AI-bilderna krävs
 * för att mejlet ska skickas så länge AI är på; 3D-bilderna gör det inte – saknas de går mejlet ändå. Mejlet säger vad
 * AI har gjort, och bara det som är med: är AI avstängt och inga AI-bilder finns nämns inga.
 *
 * En person har godkänt varje AI-bild, och texterna när AI skrivit om dem, innan mejlet går (lib/poc/material.ts,
 * `aiVantar`). Det kontrolleras här, så det gäller också utskicket i klump och prov till provadressen.
 *
 * Inget går till en klubb av misstag:
 * - `RESEND_API_KEY` och `KLUBBMEJL_FROM` måste finnas, annars skickas ingenting.
 * - Först med `KLUBBMEJL_SEND=1` går mejlen till klubbarna.
 * - Med `KLUBBMEJL_PROV_TILL` går VARJE mejl till den adressen i stället, med klubbens adresser överst i mejlet. Så
 *   provas flödet, även när utskicket inte är påslaget. En provadress som inte går att läsa stänger utskicket helt.
 * - Valfritt: `KLUBBMEJL_REPLY_TO` (dit svaren går) och `KLUBBMEJL_BCC` (kopia av de skarpa mejlen).
 *
 * Det som skickats står i egna kolumner i `poc_content_drafts` (mejl_skickat_at, mejl_till, mejl_prov, mejl_fel_at).
 * Ett skarpt mejl markerar utkastet som skickat; ett prov gör det inte.
 */

// ── Kolumnerna ──────────────────────────────────────────────────────────────

const SCHEMA = `
ALTER TABLE poc_content_drafts
  ADD COLUMN IF NOT EXISTS mejl_skickat_at timestamptz,
  ADD COLUMN IF NOT EXISTS mejl_till jsonb,
  ADD COLUMN IF NOT EXISTS mejl_prov boolean,
  ADD COLUMN IF NOT EXISTS mejl_fel_at timestamptz;
`;

/** Låset för kolumnerna, och med utkastets id som andra nyckel låset för ett utkast medan dess mejl skickas. */
const LAS = 4711030;

const g = globalThis as unknown as {
  pocKlubbmejlSchema?: { sql: string; ready: Promise<void> };
  /** Kön av mejl på väg ut, och när det senaste lämnades till mejltjänsten. */
  pocKlubbmejlKo?: { sist: Promise<unknown>; senast: number };
};

/** Lägger till kolumnerna en gång per process. Tabellen skapas av lib/poc/content.ts vid dess första fråga. */
function redo(): Promise<void> {
  if (g.pocKlubbmejlSchema?.sql !== SCHEMA) {
    const run = (async () => {
      await getDraft("", null);
      await tx(async (db) => {
        await query("SELECT pg_advisory_xact_lock($1::bigint)", [LAS], db);
        await query(SCHEMA, [], db);
      });
    })();
    g.pocKlubbmejlSchema = { sql: SCHEMA, ready: run };
    run.catch(() => {
      if (g.pocKlubbmejlSchema?.ready === run) g.pocKlubbmejlSchema = undefined;
    });
  }
  return g.pocKlubbmejlSchema!.ready;
}

// ── Läget ───────────────────────────────────────────────────────────────────

export type KlubbmejlLage = { installt: boolean; pa: boolean; fran: string | null; provTill: string | null; saknas: string[] };

/** Läget som sidan får: utan adresser. */
export type MejlLage = { installt: boolean; pa: boolean; prov: boolean; saknas: string[] };

const ADRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/;
const env = (namn: string) => process.env[namn]?.trim() ?? "";
/** Adressen i "Namn <adress>", eller adressen ensam. */
const adressI = (s: string) => (/<([^<>]*)>\s*$/.exec(s)?.[1] ?? s).trim();

/**
 * Hur utskicket är inställt i miljön. `saknas` säger vad som fattas, med inställningens namn – aldrig dess värde.
 * `pa` och `provTill` gäller bara när mejltjänsten är inställd.
 */
export function klubbmejlLage(): KlubbmejlLage {
  const fran = env("KLUBBMEJL_FROM");
  const prov = env("KLUBBMEJL_PROV_TILL");
  const saknas: string[] = [];
  if (!env("RESEND_API_KEY")) saknas.push("Mejltjänstens nyckel (RESEND_API_KEY)");
  if (!fran) saknas.push("Avsändaren (KLUBBMEJL_FROM)");
  else if (!ADRESS.test(adressI(fran))) saknas.push("En giltig avsändare (KLUBBMEJL_FROM)");
  // Ett stavfel i provadressen får inte göra att mejlen går till klubbarna: då skickas ingenting alls.
  if (prov && !ADRESS.test(prov)) saknas.push("En giltig provadress (KLUBBMEJL_PROV_TILL)");
  if (env("KLUBBMEJL_REPLY_TO") && !ADRESS.test(adressI(env("KLUBBMEJL_REPLY_TO")))) saknas.push("En giltig svarsadress (KLUBBMEJL_REPLY_TO)");
  if (env("KLUBBMEJL_BCC") && !ADRESS.test(env("KLUBBMEJL_BCC"))) saknas.push("En giltig adress för kopian (KLUBBMEJL_BCC)");
  const installt = !saknas.length;
  return { installt, pa: installt && process.env.KLUBBMEJL_SEND === "1", fran: fran || null, provTill: installt && prov ? prov : null, saknas };
}

/** Läget utan adresser, för sidan. */
export function mejlLage(): MejlLage {
  const l = klubbmejlLage();
  return { installt: l.installt, pa: l.pa, prov: Boolean(l.provTill), saknas: l.saknas };
}

// ── Mejlet ──────────────────────────────────────────────────────────────────

export type Bilaga = { filnamn: string; data: Buffer; cid?: string };
export type Klubbmejl = { till: string[]; amne: string; text: string; html: string; bilagor: Bilaga[] };

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = "#1D1D1F";
const MUTED = "#6E6E73";
const SOFT = "#F4F4F2";
const PAGE = "#F2F2F4";

/** Mejlet ska gå fram överallt: under cirka 8 MB som det skickas. */
const MAX_BYTES = 8 * 1024 * 1024;
/** Så många produktbilder följer med som mest. */
const MAX_PRODUKTER = 12;
/** Produktbildernas storlek och kvalitet. Väger mejlet för mycket provas nästa steg. */
const STEG = [
  { sida: 1200, kvalitet: 85 },
  { sida: 1000, kvalitet: 82 },
  { sida: 800, kvalitet: 80 },
  { sida: 640, kvalitet: 76 },
  { sida: 480, kvalitet: 72 },
];
/** Här sätts raden om provutskick in. */
const PROV_PLATS = "<!--prov-->";

const AVSLUT = "Vill ni inte ha fler mejl från oss? Svara på det här mejlet så tar vi bort er.";
/** Vad som är med i mejlet. `ai`: AI-bilder av plagget. `aiInne`: storyn och affischen visar en AI-bild. `tre`: plaggen i 3D. `film`: filmen till Stories och TikTok. */
type Med = { ai: boolean; aiInne: boolean; tre: boolean; film: boolean };
/** Stycket om bilagorna. */
const bilagorna = (m: Med) => {
  const delar = [...(m.ai ? ["de AI-genererade bilderna"] : []), ...(m.film ? ["filmen"] : []), "storyn (1080 × 1920)"];
  return `${stor(delar.join(", "))} och affischen (A4, att skriva ut) ligger som bilagor, tillsammans med bilderna på produkterna${m.tre ? " – också i 3D" : ""}.${m.film ? " Filmen är stående och tio sekunder lång, gjord för Instagram Stories, Reels och TikTok." : ""}`;
};
/** Upplysningen om AI: vad AI har gjort i just det här mejlet, på klubbens språk. Tom när AI inte gjort något. */
async function aiRad(draft: ContentDraft, m: Med): Promise<string> {
  const t = texter(sprakFor((await materialKlubb(draft).catch(() => null))?.land));
  const delar = [...(draft.ai ? [t.aiTexter] : []), ...(m.ai || m.aiInne ? [t.aiBilder] : []), ...(m.tre ? [t.aiTre] : [])];
  return delar.length ? [...delar, t.aiFolja].join(" ") : "";
}
/** Filmen följer med som bilaga upp till den här storleken; större filmer finns i paketet hos Craft. */
const MAX_FILM_BYTES = 2_200_000;
const TIPS = "Kopiera texterna som de är, eller ändra så att de låter som ni.";

const stor = (s: string) => s.charAt(0).toLocaleUpperCase("sv-SE") + s.slice(1);
const kr = (n: number) => `${new Intl.NumberFormat("sv-SE").format(n)} kr`;
const bildtext = (p: DraftProduct) => `${stor(p.name)}${p.priceSek > 0 ? ` · ${kr(p.priceSek)}` : ""}`;

/** Typsnittet som egna egenskaper i stället för allt i en: så läser även Outlook storlek och radavstånd. */
const stil = (storlek: number, rad: number, farg: string, vikt = 400) => `font-family:${FONT};font-size:${storlek}px;line-height:${rad}px;font-weight:${vikt};color:${farg}`;

/** Mejlets storlek som det skickas: bilagorna växer med drygt en tredjedel när de kodas. */
export function mejlStorlek(m: Pick<Klubbmejl, "text" | "html" | "bilagor">) {
  return Buffer.byteLength(m.text) + Buffer.byteLength(m.html) + m.bilagor.reduce((n, b) => n + Math.ceil(b.data.length * 1.37), 0);
}

/** Löptext med radbrytningar och länkar. */
const rik = (s: string) =>
  esc(s)
    .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}" target="_blank" style="color:${INK};text-decoration:underline">${u}</a>`)
    .replace(/\n/g, "<br>");

/** Står i styckena där länken till klubbshoppen ska in. */
const LANK = "\u0000klubbshoppen";

/**
 * Styckena ur utkastets mejl. Stycket med länken till klubbshoppen byts mot `LANK` (en knapp i mejlet, och alltid
 * utkastets nuvarande länk), och stycket om innehållspaketet mot ett som stämmer med det här mejlet: texterna står i
 * mejlet, nyhetsbrevet är inte med och inget ligger i en zip.
 */
function stycken(draft: ContentDraft, m: Med) {
  const alla = draft.mail.body
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  const slut = alla.findIndex((s, i) => i > 0 && /^(Hör av er|Hälsningar|Vänliga hälsningar|Med vänlig)/i.test(s));
  const infor = draft.season ? ` nu inför ${draft.season.label.toLocaleLowerCase("sv-SE")}` : "";
  const material = `Vi har gjort färdigt material som ni gärna får använda${infor}: ${m.ai ? "AI-genererade bilder (märkta som AI), " : ""}${m.film ? "en film till Stories och TikTok, " : ""}bilder på produkterna${m.tre ? " (också i 3D)" : ""}, texter till Instagram och Facebook, en story och en affisch med QR-kod till klubbshoppen.`;
  const gammalt = /^Vi har gjort (?:ett innehållspaket|färdigt material)/;
  const fore = (slut < 0 ? alla : alla.slice(0, slut)).map((s) => (s.includes(draft.shopUrl) || /^Er klubbshop:\s*\S+$/i.test(s) ? LANK : gammalt.test(s) ? material : s));
  const halsning = fore.length && fore[0] !== LANK && fore[0].length <= 80 && !fore[0].includes("\n") ? fore.shift()! : null;
  if (!fore.includes(LANK)) fore.push(LANK);
  return { halsning, fore, efter: slut < 0 ? [] : alla.slice(slut) };
}

function mejlText(draft: ContentDraft, m: Med, ai: string) {
  const s = stycken(draft, m);
  const del = (rubrik: string, text: string) => `${rubrik}\n${"-".repeat(rubrik.length)}\n${text.trim()}`;
  return [
    ...(s.halsning ? [s.halsning] : []),
    ...s.fore.map((x) => (x === LANK ? `Er klubbshop: ${draft.shopUrl}` : x)),
    `\nFÄRDIGT ATT LÄGGA UPP\n${TIPS}`,
    del("Instagram", draft.texts.instagram),
    del("Facebook", draft.texts.facebook),
    `\n${bilagorna(m)}`,
    ...(ai ? [`AI: ${ai}`] : []),
    ...s.efter,
    `\n${AVSLUT}`,
  ].join("\n\n");
}

function mejlHtml(draft: ContentDraft, bilder: { cid: string; produkt: DraftProduct }[], fler: number, foton: { cid: string; alt: string; etikett?: string }[] = [], tre: { cid: string; text: string }[] = [], m: Med = { ai: false, aiInne: false, tre: false, film: false }, ai = "") {
  const s = stycken(draft, m);
  const p = (text: string, top = 14) => `<p style="margin:${top}px 0 0;${stil(16, 25, INK)}">${rik(text)}</p>`;
  // Luften i knappen ligger på länken, så att hela knappen går att trycka på; Outlook läser den från cellen.
  const knapp = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 4px"><tr><td bgcolor="${INK}" style="border-radius:999px;background:${INK};mso-padding-alt:13px 24px"><a href="${esc(draft.shopUrl)}" target="_blank" style="display:inline-block;padding:13px 24px;${stil(15, 20, "#FFFFFF", 600)};text-decoration:none;border-radius:999px">Till klubbshoppen</a></td></tr></table>`;
  const inledning = s.fore.map((x) => (x === LANK ? knapp : p(x))).join("");

  const celler = bilder.map(
    (b) => `<td width="50%" valign="top" style="padding:6px">
<img src="cid:${b.cid}" width="264" alt="${esc(b.produkt.title)}" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:12px;background:${SOFT}">
<p style="margin:8px 2px 0;${stil(13, 18, MUTED)}">${esc(bildtext(b.produkt))}</p>
</td>`,
  );
  // AI-bilderna: plagget på en person i klubbens miljö, och plagget för sig. Störst i mejlet, med märkningen under.
  const fotorad = foton.length
    ? `<tr><td style="padding:18px 18px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${foton
        .map((f) => `<td width="${Math.round(100 / foton.length)}%" valign="top" style="padding:6px"><img src="cid:${f.cid}" width="${foton.length > 1 ? 264 : 552}" alt="${esc(f.alt)}" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:12px;background:${SOFT}"><p style="margin:6px 2px 0;font:600 11px/1.4 Arial,Helvetica,sans-serif;color:#6F6B63">${esc(f.etikett ?? AI_ETIKETT)}</p></td>`)
        .join("")}</tr></table></td></tr>`
    : "";
  // Plaggen i 3D, på en rad under AI-bilderna: lika breda, med plaggets namn under.
  const trerad = tre.length
    ? `<tr><td style="padding:10px 18px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${tre
        .map((b) => {
          const andel = Math.round(100 / Math.max(2, tre.length));
          return `<td width="${andel}%" valign="top" style="padding:6px"><img src="cid:${b.cid}" width="${Math.round((552 * andel) / 100) - 12}" alt="${esc(b.text)}" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:12px;background:${SOFT}"><p style="margin:8px 2px 0;${stil(13, 18, MUTED)}">${esc(b.text)}</p></td>`;
        })
        .join("")}${tre.length === 1 ? '<td width="50%" style="padding:6px">&nbsp;</td>' : ""}</tr></table></td></tr>`
    : "";
  const rader: string[] = [];
  for (let i = 0; i < celler.length; i += 2) rader.push(`<tr>${celler[i]}${celler[i + 1] ?? '<td width="50%" style="padding:6px">&nbsp;</td>'}</tr>`);

  const ruta = (rubrik: string, text: string) => `<tr><td style="padding:20px 24px 0">
<p style="margin:0 0 8px;${stil(12, 16, MUTED, 600)};letter-spacing:.08em;text-transform:uppercase">${rubrik}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${SOFT}" style="padding:16px 18px;background:${SOFT};border-radius:14px;${stil(15, 23, INK)};word-break:break-word">${esc(text.trim()).replace(/\n/g, "<br>")}</td></tr></table>
</td></tr>`;

  return `<!doctype html>
<html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(draft.mail.subject)}</title></head>
<body style="margin:0;padding:0;background:${PAGE}">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${PAGE};mso-hide:all">Färdiga texter och bilder till era sociala medier.</div>
${PROV_PLATS}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE}"><tr><td align="center" style="padding:20px 10px 8px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:18px">
<tr><td style="padding:28px 24px 0">
<p style="margin:0;${stil(12, 16, MUTED, 600)};letter-spacing:.08em;text-transform:uppercase">${esc(draft.clubName)} · klubbkollektion</p>
${s.halsning ? `<h1 style="margin:10px 0 0;${stil(24, 30, INK, 700)}">${esc(s.halsning)}</h1>` : ""}
${inledning}
</td></tr>
${fotorad}
${trerad}
${rader.length ? `<tr><td style="padding:18px 18px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rader.join("")}</table>${fler > 0 ? `<p style="margin:8px 8px 0;${stil(13, 18, MUTED)}">Och ${fler} till i klubbshoppen.</p>` : ""}</td></tr>` : ""}
<tr><td style="padding:30px 24px 0">
<h2 style="margin:0;${stil(19, 25, INK, 700)}">Färdigt att lägga upp</h2>
<p style="margin:6px 0 0;${stil(14, 21, MUTED)}">${TIPS}</p>
</td></tr>
${ruta("Instagram", draft.texts.instagram)}
${ruta("Facebook", draft.texts.facebook)}
<tr><td style="padding:22px 24px 0">${p(bilagorna(m), 0)}${ai ? `<p style="margin:14px 0 0;${stil(13, 20, MUTED)}">${esc(ai)}</p>` : ""}</td></tr>
<tr><td style="padding:4px 24px 30px">${s.efter.map((x) => p(x)).join("")}</td></tr>
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td align="center" style="padding:16px 24px 20px;${stil(12.5, 19, MUTED)}">${AVSLUT}</td></tr></table>
</td></tr></table>
</body></html>`;
}

/** Mockupen i 1200 punkter när dess route har den, annars som utkastet pekar ut den (800). */
async function produktbild(url: string, ctx: FetchCtx) {
  const storre = url.replace(/([?&]s=)800(?=&|$)/, "$11200");
  return (storre !== url ? await fetchImage(storre, ctx) : null) ?? fetchImage(url, ctx);
}

/** Ett filnamn utan å, ä, ö och mellanslag: "t-shirt för barn" → "t-shirt-for-barn". */
const filnamnAv = (s: string) =>
  s
    .toLocaleLowerCase("sv-SE")
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

const somJpg = (bild: Buffer, sida: number, kvalitet: number) =>
  sharp(bild).keepXmp().rotate().resize({ width: sida, height: sida, fit: "inside", withoutEnlargement: true }).flatten({ background: "#FFFFFF" }).jpeg({ quality: kvalitet, mozjpeg: true }).toBuffer();

/**
 * Mejlet till klubben för utkastet: ämne, text, HTML och bilagor. Produkternas bilder ligger både i mejlet (via `cid:`)
 * och som filer att spara. Saknar utkastet mottagare är `till` tom, och då skickas det inte.
 */
export async function byggKlubbmejl(draft: ContentDraft, ctx: FetchCtx): Promise<Klubbmejl> {
  const valda = draft.products.slice(0, MAX_PRODUKTER);
  const [story, affisch, hamtade] = await Promise.all([draftImage(draft, "story", ctx), draftImage(draft, "affisch", ctx), Promise.all(valda.map((p) => produktbild(p.mockupUrl, ctx)))]);
  const produkter = valda.flatMap((produkt, i) => (hamtade[i] ? [{ produkt, bild: hamtade[i]! }] : []));
  if (valda.length && !produkter.length) throw new Error("produkternas bilder gick inte att hämta");
  const bilder = produkter.map((x, i) => ({ cid: `produkt${i + 1}`, filnamn: `produkt-${i + 1}.jpg`, produkt: x.produkt }));

  // AI-bilderna för klubbens första plagg, när de finns: miljöbilden först, sedan plagget för sig.
  const lage = (await fotonFor([draft])).get(draft.id);
  // Bolagets märkning (sidan Användare): i bilden, under den och i alternativtexten.
  const markning = await klubbensMarkning(draft);
  const sparade = await Promise.all([lage?.miljo, lage?.plagg].map((url) => (url ? photoFile(url) : null)));
  const foton = (
    await Promise.all(
      sparade.map(async (bild, i) => (bild ? { cid: `foto${i + 1}`, filnamn: i === 0 ? "ai-bild-i-miljo.jpg" : "ai-bild-plagget.jpg", alt: i === 0 ? `${markning.text}: plagget på en person i klubbens miljö` : `${markning.text}: plagget`, etikett: markning.text, data: await marktBild(await somJpg(bild, 1400, 86), markning) } : null)),
    )
  ).flatMap((f) => (f ? [f] : []));

  // Plaggen i 3D, de som redan är ritade (kön i lib/nwg/trebild.ts gör dem). Inget ritas här, och saknas de – eller
  // går de inte att läsa – skickas mejlet utan dem.
  const trePlagg = treProdukter(draft);
  const treAdresser = await treBilder(trePlagg.map((x) => x.id)).catch(() => new Map<string, string>());
  const namn = new Map<string, number>();
  const tre = (
    await Promise.all(
      trePlagg.map(async (produkt) => {
        const url = treAdresser.get(produkt.id);
        const fil = url ? await treBildMarkt(draft, url).catch(() => null) : null;
        return fil ? { produkt, data: await somJpg(fil, 1000, 84) } : null;
      }),
    )
  )
    .flatMap((x) => (x ? [x] : []))
    .map((x, i) => {
      // Filnamnet efter plagget ("3d-hoodie.jpg"), med en siffra när två plagg heter lika.
      const bas = filnamnAv(x.produkt.name) || "plagg";
      const n = (namn.get(bas) ?? 0) + 1;
      namn.set(bas, n);
      return { cid: `tre${i + 1}`, filnamn: `3d-${bas}${n > 1 ? `-${n}` : ""}.jpg`, text: `${stor(x.produkt.name)} i 3D`, data: x.data };
    });

  // Filmen till Stories och TikTok, om den är klippt (kön gör den när fotografierna är klara) och inte för tung.
  const sparad = await sparadFilm(draft).catch(() => null);
  const film = sparad && sparad.length <= MAX_FILM_BYTES ? sparad : null;
  const med: Med = { ai: foton.length > 0, aiInne: Boolean(await arAiMarkt(story)), tre: tre.length > 0, film: Boolean(film) };
  const ai = await aiRad(draft, med);
  const text = mejlText(draft, med, ai);
  const html = mejlHtml(draft, bilder, draft.products.length - produkter.length, foton, tre, med, ai);
  const mejl = (jpg: Buffer[], affischen: Buffer): Klubbmejl => ({
    till: [...draft.mail.to],
    amne: draft.mail.subject,
    text,
    html,
    bilagor: [
      ...foton.map((f) => ({ filnamn: f.filnamn, data: f.data, cid: f.cid })),
      ...tre.map((b) => ({ filnamn: b.filnamn, data: b.data, cid: b.cid })),
      ...(film ? [{ filnamn: filmNamn(draft), data: film }] : []),
      { filnamn: "story-1080x1920.jpg", data: story },
      { filnamn: "affisch-A4.jpg", data: affischen },
      ...bilder.map((b, i) => ({ filnamn: b.filnamn, data: jpg[i], cid: b.cid })),
    ],
  });

  let jpg: Buffer[] = [];
  for (const steg of STEG) {
    jpg = await Promise.all(produkter.map((x) => somJpg(x.bild, steg.sida, steg.kvalitet)));
    const ut = mejl(jpg, affisch);
    if (mejlStorlek(ut) <= MAX_BYTES) return ut;
  }
  // Fortfarande för tungt med de minsta produktbilderna: då packas affischen hårdare.
  // Uppgiften om AI i filen följer med (lib/ai/markning.ts).
  return mejl(jpg, await sharp(affisch).keepXmp().jpeg({ quality: 78, mozjpeg: true }).toBuffer());
}

/** Mejlet som en sida att titta på: bilderna inbäddade i sidan i stället för `cid:`. */
export function forhandsvisning(mejl: Klubbmejl): string {
  const bilder = new Map(mejl.bilagor.flatMap((b) => (b.cid ? [[b.cid, b.data] as const] : [])));
  return mejl.html.replace(/src="cid:([^"]+)"/g, (hel, cid: string) => (bilder.has(cid) ? `src="data:image/jpeg;base64,${bilder.get(cid)!.toString("base64")}"` : hel));
}

/** Samma mejl som prov: till provadressen, med klubbens adresser överst. */
function somProv(mejl: Klubbmejl, provTill: string): Klubbmejl {
  const rad = `Provutskick. Skulle ha gått till: ${mejl.till.join(", ")}`;
  const ruta = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE}"><tr><td align="center" style="padding:14px 10px 0"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFF4D6;border-radius:12px"><tr><td style="padding:12px 16px;${stil(14, 21, "#5C4400")};word-break:break-word">${esc(rad)}</td></tr></table></td></tr></table>`;
  return { ...mejl, till: [provTill], amne: `[Prov] ${mejl.amne}`, text: `${rad}\n\n\n${mejl.text}`, html: mejl.html.replace(PROV_PLATS, ruta) };
}

// ── Utskicket ───────────────────────────────────────────────────────────────

export type Skal = "avstängt" | "inte inställt" | "saknar adress" | "redan skickat" | "foton saknas" | "ai inte godkänt" | "misslyckades";
/** `vantar`: hur många AI-bilder och AI-texter i utkastet som ingen godkänt, när det är skälet. */
export type Utfall = { skickat: boolean; till: string[]; prov: boolean; skal?: Skal; vantar?: number };
export type Transport = (m: Mail) => Promise<MailResult>;

let transport: Transport | null = null;

/** För prov: fångar mejlen i stället för att skicka dem. `null` ger mejltjänsten tillbaka. */
export function __sattTransport(fn: Transport | null) {
  transport = fn;
}

/** Resend tar emot två anrop i sekunden. */
const MELLANRUM_MS = 600;
const vanta = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ko = () => (g.pocKlubbmejlKo ??= { sist: Promise.resolve(), senast: 0 });

/** Ett mejl i taget i processen: håller takten mot mejltjänsten, och högst en databasanslutning står låst. */
function iTur<T>(fn: () => Promise<T>): Promise<T> {
  const k = ko();
  const run = k.sist.then(fn, fn);
  k.sist = run.catch(() => {});
  return run;
}

/** Anropet till mejltjänsten (eller provets fångst), med minst `MELLANRUM_MS` sedan det förra. */
async function lamna(mejl: Mail): Promise<MailResult> {
  const k = ko();
  const kvar = k.senast + MELLANRUM_MS - Date.now();
  if (kvar > 0) await vanta(kvar);
  k.senast = Date.now();
  return (transport ?? sendMail)(mejl).catch((e): MailResult => ({ sent: false, reason: "failed", error: e instanceof Error ? e.name : "fel" }));
}

/** Länkarna i ett skarpt mejl ska gå till en publik sajt, inte till en dator där utkastet råkade skapas. */
function publikLank(url: string) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") && !/^[\d.]+$/.test(u.hostname) && !/\.(local|localhost|internal|test|invalid)$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Samma mejl ger samma nyckel: görs anropet om efter ett avbrott skickar mejltjänsten det ändå bara en gång. */
function nyckel(id: string, fran: string, m: Klubbmejl) {
  const h = createHash("sha256").update(JSON.stringify([id, fran, m.till, m.amne, m.text, m.html]));
  for (const b of m.bilagor) h.update(b.filnamn).update(b.data);
  return `klubbmejl-${h.digest("hex")}`;
}

/** Skriver upp vad som skickats. Ett skarpt mejl markerar utkastet som skickat; ett prov skriver inte över ett skarpt. */
async function bokfor(id: string, till: string[], prov: boolean) {
  for (let forsok = 1; ; forsok++) {
    try {
      await query(
        `UPDATE poc_content_drafts SET mejl_skickat_at = now(), mejl_till = $2::jsonb, mejl_prov = $3, mejl_fel_at = NULL
         WHERE id = $1 AND ($3 = false OR mejl_prov IS DISTINCT FROM false)`,
        [id, JSON.stringify(till), prov],
      );
      if (!prov) await setDraftStatus(id, "skickat", null);
      // Händelseloggen: antalet mottagare, inte adresserna.
      if (!prov) {
        const [d] = await query<{ design_id: string; club_id: string }>("SELECT design_id, club_id FROM poc_content_drafts WHERE id = $1", [id]).catch(() => []);
        if (d) await logga({ handelse: "mejl_skickat", designId: d.design_id, clubId: d.club_id, detalj: { mottagare: till.length, utkast: id } });
      }
      return;
    } catch (e) {
      if (forsok >= 3) {
        console.error(`poc/klubbmejl ${id}: mejlet är skickat men gick inte att skriva upp (${e instanceof Error ? e.message : e})`);
        return;
      }
      await vanta(400 * forsok);
    }
  }
}

/** Bygger och skickar mejlet för utkastet. Anroparen har redan kontrollerat läget och utkastet. */
async function sand(draft: ContentDraft, lage: KlubbmejlLage, ctx: FetchCtx): Promise<Utfall> {
  const prov = lage.provTill;
  const nej = (skal: Skal): Utfall => ({ skickat: false, till: [], prov: Boolean(prov), skal });
  if (!lage.installt || !lage.fran) return nej("inte inställt");
  const n = draft.mail.to.length;
  const rad = `poc/klubbmejl ${draft.id} ${draft.clubId}: ${prov ? `prov till provadressen i stället för ${n}` : `skarpt till ${n}`} ${n === 1 ? "adress" : "adresser"}`;
  const fel = async (vad: string): Promise<Utfall> => {
    console.error(`${rad} – misslyckades (${vad})`);
    await query("UPDATE poc_content_drafts SET mejl_fel_at = now() WHERE id = $1", [draft.id]).catch(() => {});
    return nej("misslyckades");
  };
  let byggt: Klubbmejl;
  try {
    byggt = await byggKlubbmejl(draft, ctx);
  } catch (e) {
    return fel(`mejlet gick inte att bygga: ${e instanceof Error ? e.message : e}`);
  }
  // Mejlet tar tid att bygga: har en AI-bild gjorts om under tiden är det den nya som ligger i det, och den har ingen sett.
  const osedda = (await aiVantar([draft])).get(draft.id)?.length ?? 0;
  if (osedda) return { ...nej("ai inte godkänt"), vantar: osedda };
  // Textversionen har alla länkar: den till klubbshoppen och de i texterna till Instagram och Facebook.
  if (!prov && !(byggt.text.match(/https?:\/\/[^\s<>"]+/g) ?? []).every(publikLank)) return fel("en länk i mejlet går till den här datorn, inte till den publika sajten");
  const ut = prov ? somProv(byggt, prov) : byggt;
  // Sista spärren före mejltjänsten: ett prov går bara till provadressen, ett skarpt mejl bara när utskicket är på.
  if (prov ? ut.till.length !== 1 || ut.till[0] !== prov : !lage.pa || !ut.till.length) return nej("avstängt");
  const mejl: Mail = {
    from: lage.fran,
    to: ut.till,
    subject: ut.amne,
    text: ut.text,
    html: ut.html,
    attachments: ut.bilagor.map((b) => ({ filename: b.filnamn, content: b.data, ...(b.cid ? { contentId: b.cid } : {}) })),
    timeoutMs: 60_000,
    ...(env("KLUBBMEJL_REPLY_TO") ? { replyTo: env("KLUBBMEJL_REPLY_TO") } : {}),
    // Kopian och nyckeln gäller bara skarpa mejl: ett prov går bara till provadressen och får göras om.
    ...(!prov && env("KLUBBMEJL_BCC") ? { bcc: env("KLUBBMEJL_BCC") } : {}),
    ...(!prov ? { idempotencyKey: nyckel(draft.id, lage.fran, ut) } : {}),
  };
  let svar = await lamna(mejl);
  // För många anrop på en gång: ett försök till efter en paus.
  if (!svar.sent && svar.status === 429) {
    await vanta(1500);
    svar = await lamna(mejl);
  }
  if (!svar.sent) return fel(svar.reason === "not_configured" ? "mejltjänsten är inte inställd" : `mejltjänsten svarade ${svar.status ?? "inte"}${svar.error ? ` ${svar.error}` : ""}`);
  console.info(`${rad} – skickat`);
  await bokfor(draft.id, ut.till, Boolean(prov));
  return { skickat: true, till: ut.till, prov: Boolean(prov) };
}

/**
 * Skickar utkastets mejl: till klubbens adresser när utskicket är på, eller till provadressen när den är satt. Säger
 * nej utan att röra mejltjänsten när den inte är inställd, utskicket är avstängt, klubben saknar adress eller utkastet
 * redan är skickat (ett prov går att skicka ändå). Kastar ContentError med status 404 om utkastet inte finns.
 */
export async function skickaKlubbmejl(draftId: string, ctx: FetchCtx, bolag: Bolag): Promise<Utfall> {
  const lage = klubbmejlLage();
  const prov = Boolean(lage.provTill);
  const nej = (skal: Skal): Utfall => ({ skickat: false, till: [], prov, skal });
  if (!lage.installt) return nej("inte inställt");
  if (!lage.pa && !prov) return nej("avstängt");
  await redo();
  const draft = await getDraft(draftId, bolag);
  if (!draft) throw new ContentError("Utkastet finns inte.", 404);
  if (!draft.mail.to.length) return nej("saknar adress");
  if (!prov && draft.status === "skickat") return nej("redan skickat");
  // Klubbens material har AI-bilder: ett skarpt mejl går inte ut förrän de är gjorda (lib/poc/fotoko.ts).
  if (!prov && fotonKravs() && !(await fotonFor([draft])).get(draft.id)?.klara) return nej("foton saknas");
  // En person har sett och godkänt varje AI-bild, och texterna när AI skrivit om dem. Gäller också prov.
  const aiSparr = async (d: ContentDraft) => (await aiVantar([d])).get(d.id)?.length ?? 0;
  const vantar = await aiSparr(draft);
  if (vantar) return { ...nej("ai inte godkänt"), vantar };
  if (prov) return iTur(() => sand(draft, lage, ctx));
  // Skarpt: utkastet låses i databasen och läses om, så att två anrop samtidigt inte ger klubben två mejl.
  return iTur(() =>
    tx(async (db) => {
      const [las] = await query<{ ok: boolean }>("SELECT pg_try_advisory_xact_lock($1::int, hashtext($2)) AS ok", [LAS, draftId], db);
      const nu = las?.ok ? await getDraft(draftId, bolag) : null;
      if (!nu || nu.status === "skickat") return nej("redan skickat");
      if (!nu.mail.to.length) return nej("saknar adress");
      const nya = await aiSparr(nu);
      if (nya) return { ...nej("ai inte godkänt"), vantar: nya };
      return sand(nu, lage, ctx);
    }),
  );
}

/** Hur många prov som skickas per design: nog för att se att flödet fungerar, utan att fylla provadressens inkorg. */
export const PROV_MAX = 3;

/** `vantarPaFoton`: utkast i omgången vars AI-bilder inte är gjorda än. `vantarPaGodkannande`: utkast med AI-bilder eller AI-texter som ingen godkänt. */
export type Utskick = { skickade: number; hoppade: { saknarAdress: number; redanSkickade: number }; misslyckade: number; kvar: number; vantarPaFoton?: number; vantarPaGodkannande?: number };

/** Designens utkast: hur många som väntar på att skickas, saknar adress och redan är skickade. */
export async function utskickKo(designId: string): Promise<{ kvar: number; saknarAdress: number; redanSkickade: number }> {
  await redo();
  const [r] = await query(
    `SELECT count(*) FILTER (WHERE status = 'utkast' AND jsonb_array_length(mail->'to') > 0)::int AS kvar,
       count(*) FILTER (WHERE status = 'utkast' AND jsonb_array_length(mail->'to') = 0)::int AS saknar,
       count(*) FILTER (WHERE status = 'skickat')::int AS skickade
     FROM poc_content_drafts WHERE design_id = $1`,
    [designId],
  );
  return { kvar: Number(r?.kvar ?? 0), saknarAdress: Number(r?.saknar ?? 0), redanSkickade: Number(r?.skickade ?? 0) };
}

/** Det som hindrar utkasten från att skickas nu: AI-bilderna är inte gjorda, eller AI-innehållet är inte godkänt av en person. */
export async function utskicksHinder(ids: string[], prov = false): Promise<{ foton: Set<string>; godkannande: Set<string> }> {
  const ut = { foton: new Set<string>(), godkannande: new Set<string>() };
  for (let i = 0; i < ids.length; i += 500) {
    const drafts = await listDrafts({ bolag: null, ids: ids.slice(i, i + 500), limit: 500 });
    const [vantar, foton] = await Promise.all([aiVantar(drafts), !prov && fotonKravs() ? fotonFor(drafts) : null]);
    for (const d of drafts)
      if (foton && !foton.get(d.id)?.klara) ut.foton.add(d.id);
      else if (vantar.get(d.id)?.length) ut.godkannande.add(d.id);
  }
  return ut;
}

/**
 * Skickar designens oskickade utkast, ett i taget och högst `max` per anrop (20 om inget anges, aldrig fler än 50).
 * `kvar` är hur många som återstår, så att sidan kan anropa igen; de som misslyckats provas sist. `hoppade` är läget i
 * designen: utkast utan adress och utkast som redan var skickade. Som prov skickas högst tre, och `kvar` blir 0.
 */
export async function skickaDesign(designId: string, ctx: FetchCtx, opts: { max?: number } = {}): Promise<Utskick> {
  const fore = await utskickKo(designId);
  const ut: Utskick = { skickade: 0, hoppade: { saknarAdress: fore.saknarAdress, redanSkickade: fore.redanSkickade }, misslyckade: 0, kvar: fore.kvar };
  const lage = klubbmejlLage();
  const prov = Boolean(lage.provTill);
  if (!lage.installt || (!lage.pa && !prov)) return ut;
  const max = Math.min(Math.max(1, Math.floor(opts.max ?? 20) || 1), prov ? PROV_MAX : 50);
  const rader = await query<{ id: string }>(
    `SELECT id FROM poc_content_drafts WHERE design_id = $1 AND status = 'utkast' AND jsonb_array_length(mail->'to') > 0
     ORDER BY mejl_fel_at NULLS FIRST, club_name, id`,
    [designId],
  );
  // De som väntar på AI-bilder eller på en persons godkännande sorteras bort först, så att de inte tar platserna i
  // omgången för dem som är klara. Varje mejl kontrolleras en gång till när det skickas.
  const hinder = await utskicksHinder(rader.map((r) => r.id), prov);
  let vantarPaFoton = hinder.foton.size;
  ut.vantarPaGodkannande = hinder.godkannande.size;
  for (const r of rader.filter((x) => !hinder.foton.has(x.id) && !hinder.godkannande.has(x.id)).slice(0, max)) {
    const svar = await skickaKlubbmejl(r.id, ctx, null).catch((e): Utfall => {
      console.error(`poc/klubbmejl ${r.id}: ${e instanceof Error ? e.message : e}`);
      return { skickat: false, till: [], prov, skal: "misslyckades" };
    });
    if (svar.skickat) ut.skickade++;
    else if (svar.skal === "redan skickat") ut.hoppade.redanSkickade++;
    else if (svar.skal === "saknar adress") ut.hoppade.saknarAdress++;
    else if (svar.skal === "misslyckades") ut.misslyckade++;
    else if (svar.skal === "foton saknas") vantarPaFoton++;
    else if (svar.skal === "ai inte godkänt") ut.vantarPaGodkannande++;
    else break;
  }
  // Utkast som väntar på sina AI-bilder eller på godkännande räknas inte som kvar: de går ut i en senare omgång.
  ut.kvar = prov ? 0 : Math.max(0, (await utskickKo(designId)).kvar - vantarPaFoton - ut.vantarPaGodkannande);
  ut.vantarPaFoton = vantarPaFoton;
  return ut;
}

/** Vad som skickats för utkasten: när, till hur många adresser och om det var ett prov. */
export async function mejlUtskick(ids: string[]): Promise<Map<string, { at: string; till: number; prov: boolean }>> {
  const ut = new Map<string, { at: string; till: number; prov: boolean }>();
  if (!ids.length) return ut;
  await redo();
  const rader = await query("SELECT id, mejl_skickat_at, mejl_till, mejl_prov FROM poc_content_drafts WHERE id = ANY($1::text[]) AND mejl_skickat_at IS NOT NULL", [ids]);
  for (const r of rader) ut.set(r.id as string, { at: iso(r.mejl_skickat_at as Date)!, till: Array.isArray(r.mejl_till) ? r.mejl_till.length : 0, prov: r.mejl_prov === true });
  return ut;
}
