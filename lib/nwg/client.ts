import { korrelationUr, loggaAnrop, type LoggMal } from "./anropslogg";
import { nwgHemlighet, nwgInstallning, nwgLage } from "./config";
import { type Mal, pausKvar, sattPaus } from "./paus";

/**
 * Klienten mot New Waves Merch API (docs/merch-api-plan.md, avsnitt 2). Token hämtas med klientens hemlighet, gäller
 * en timme och sparas i processen tills den nästan gått ut. Varje anrop har en tidsgräns, följer aldrig en
 * omdirigering (så att token inte skickas vidare till en annan adress) och får nya försök vid nätfel, tidsgräns, 5xx,
 * 408 och 429.
 *
 * Vi hämtar bara, tills `NWG_SEND` sätts. Det som skriver är `nwgPutStyle` (ladda upp en stil, eller låta New Wave
 * kontrollera den med `dryRun`) och `nwgSetActive` (stänga av och slå på en uppladdad produkt). `NWG_SEND=dryrun`
 * släpper bara igenom kontrollen, där inget sparas hos New Wave; `NWG_SEND=1` släpper igenom allt. Det finns ingen
 * testbutik: en produkt som laddas upp utan `dryRun` syns för Intersport direkt, om den inte laddas upp avstängd
 * (`"active": false` i JSON:en) – så laddar vi upp allt nytt.
 *
 * New Waves gränser hålls här, för alla anrop: högst två skrivande samtidigt och högst 120 i minuten. Anger New Wave
 * en väntetid i ett svar vilar alla anrop så länge (paus.ts), också efter en omstart. Ett anrop görs högst fyra gånger;
 * den som skickar en stil håller räkningen över flera omgångar med en `Raknare`.
 *
 * Varje anrop står i loggen (anropslogg.ts) med väg, svarskod och tid.
 *
 * Varken hemligheten eller token hamnar i ett felmeddelande eller i loggen.
 */

const USER_AGENT = "NextWave-Merch/1.0";
/** Längsta tid ett läsande anrop får ta, svaret inräknat. */
const TIMEOUT_MS = 20_000;
/** En uppladdning är upp till 90 MB. */
const SKICKA_TIMEOUT_MS = 180_000;
/** Så många gånger görs ett anrop som mest, det första inräknat, innan felet läggs fram. */
export const MAX_FORSOK = 4;
/**
 * New Waves gränser per konto (3 december 2026): högst 2 skrivande anrop samtidigt – allt som inte är GET – och högst
 * 120 anrop i minuten, läsande och skrivande tillsammans. Vi håller oss en bit under minutgränsen, så att ett prov
 * från utvecklingsdatorn ryms bredvid produktionen.
 */
const SKRIVANDE_SAMTIDIGT = 2;
const PER_MINUT = 100;
/** Så länge väntar ett anrop självt på att få gå. Ber New Wave om mer kastas felet, och kön kommer tillbaka när tiden är ute. */
const MAX_VANTA_MS = 60_000;
/** Token byts så här långt innan den går ut. */
const MARGINAL_MS = 60_000;
/** Bilderna ligger öppet hos New Waves bildvärd; inget annat hämtas som bild. */
const BILDVARD = "nwgmedia.com";
/** Originalen är 1–3 MB. */
const MAX_BILD_BYTE = 60 * 1024 * 1024;

const AVSTANGD = "Uppladdningen till New Wave är avstängd (NWG_SEND).";
const KONTROLL_AVSTANGD = "Kontrollen hos New Wave är avstängd (NWG_SEND).";
/** Det enda skrivande anropet som bara kontrollerar: en stil med `dryRun`. */
const BARA_KONTROLL = /^\/styles\/[^/?#]+\/[^/?#]+\?dryRun=true$/;

export class NwgFel extends Error {
  /** Svarskoden, när New Wave svarade. Saknas vid nätfel, tidsgräns och när kopplingen inte är inställd. */
  status?: number;
  /** New Waves svar vid ett fel (tolkad JSON, annars texten), t.ex. kontrollens fel per fält. */
  svar?: unknown;
  /** Felet kan gå över av sig självt: nätfel, tidsgräns, 5xx, 408 och 429. */
  igen: boolean;
  /** New Waves Retry-After, i millisekunder. */
  pausMs?: number;
  /** Anropet gjordes aldrig: New Wave har bett oss vänta. Räknas inte som ett försök. */
  vilar?: boolean;
  constructor(message: string, status?: number, mer: { svar?: unknown; igen?: boolean; pausMs?: number; vilar?: boolean } = {}) {
    super(message);
    this.name = "NwgFel";
    this.status = status;
    this.svar = mer.svar;
    this.igen = mer.igen ?? false;
    this.pausMs = mer.pausMs;
    this.vilar = mer.vilar;
  }
}

/** Svarskoderna som är värda ett nytt försök. Övriga 4xx betyder att New Wave nekat just det här anropet. */
const IGEN = (s: number) => s >= 500 || s === 408 || s === 429;

/** Retry-After i sekunder eller som datum, i millisekunder. */
function retryAfter(v: string | null): number | undefined {
  if (!v) return undefined;
  const s = Number(v);
  const ms = Number.isFinite(s) ? s * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

const orsakAv = (e: unknown) => {
  const c = (e as { cause?: { code?: string; message?: string } })?.cause;
  return c?.code ?? c?.message ?? (e instanceof Error ? e.message : String(e));
};

/** Texten utan hemligheten och token, om New Wave mot förmodan skulle skicka tillbaka dem. */
function utanHemligheter(text: string, token?: string): string {
  let ut = text;
  for (const h of [nwgHemlighet(), token, sparad?.varde]) if (h && h.length >= 8) ut = ut.split(h).join("***");
  return ut;
}

/** Felet när ett anrop inte gav något svar: tidsgräns, omdirigering eller nätfel. */
function utanSvar(vem: string, e: unknown, timeoutMs: number, token?: string): NwgFel {
  const name = (e as { name?: string })?.name;
  if (name === "TimeoutError" || name === "AbortError") return new NwgFel(`${vem} svarade inte inom ${Math.round(timeoutMs / 1000)} s`, undefined, { igen: true });
  const orsak = utanHemligheter(orsakAv(e), token);
  if (/redirect/i.test(orsak)) return new NwgFel(`${vem} svarade med en omdirigering, som inte följs – kontrollera adressen`);
  return new NwgFel(`${vem} gick inte att nå (${orsak})`, undefined, { igen: true });
}

/** Räknar försöken för en sändning. `kvar` minskar med ett för varje misslyckat försök. */
export type Raknare = { kvar: number };

const vila = (ms: number) => new Promise((r) => setTimeout(r, ms));
const klockan = (ms: number) => new Date(Date.now() + ms).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

/** Väntar tills New Waves väntetid är ute. Är den längre än ett anrop väntar kastas felet, utan att något har skickats. */
async function vantaUtPausen(mal: Mal): Promise<void> {
  for (let kvar = await pausKvar(mal); kvar > 0; kvar = await pausKvar(mal)) {
    if (kvar > MAX_VANTA_MS) throw new NwgFel(`New Wave har bett oss vänta till ${klockan(kvar)}.`, undefined, { igen: true, pausMs: kvar, vilar: true });
    await vila(kvar + 20);
  }
}

/**
 * Efter ett misslyckat försök nummer `n`: väntar inför nästa, eller kastar felet vidare när försöken är slut, när ett
 * nytt inte hjälper eller när väntan blir för lång. Väntetiden som New Wave angav gäller alla anrop till värden.
 */
async function inforNasta(e: unknown, n: number, r: Raknare, mal: Mal): Promise<void> {
  if (!(e instanceof NwgFel) || e.vilar) throw e;
  r.kvar--;
  // 429 utan angiven tid: gränsen gäller hela kontot, så alla anrop vilar en stund.
  const begard = e.pausMs ?? (e.status === 429 ? 5_000 * 2 ** (n - 1) : undefined);
  if (begard) {
    await sattPaus(mal, begard);
    e.pausMs = begard;
  }
  if (!e.igen || r.kvar <= 0 || (begard ?? 0) > MAX_VANTA_MS) throw e;
  await vila(begard ?? (e.status === 503 ? 2_000 * 2 ** (n - 1) : 400 * 3 ** (n - 1)));
}

/** Ett anrop med tidsgräns, utan omdirigering. Ger svarskoden och kroppen som text, eller kastar när inget svar kom. Varje anrop loggas. */
async function hamta(mal: LoggMal, vem: string, url: string, init: RequestInit, timeoutMs: number, token?: string): Promise<{ status: number; text: string; pausMs?: number }> {
  const fran = Date.now();
  const rad = { mal, metod: init.method ?? "GET", url };
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
    const text = await res.text();
    loggaAnrop({ ...rad, status: res.status, ms: Date.now() - fran, korrelation: korrelationUr(res.headers), ...(res.status >= 400 ? { fel: mal === "token" ? tokenfel(text) : feltext(tolka(utanHemligheter(text, token)).varde) } : {}) });
    return { status: res.status, text, pausMs: retryAfter(res.headers.get("retry-after")) };
  } catch (e) {
    const fel = utanSvar(vem, e, timeoutMs, token);
    loggaAnrop({ ...rad, ms: Date.now() - fran, fel: fel.message });
    throw fel;
  }
}

/** Inloggningstjänstens korta felkod ("invalid_client"), aldrig hela svaret. */
function tokenfel(text: string): string {
  const svar = tolka(text).varde as { error?: unknown } | undefined;
  return svar && typeof svar === "object" && typeof svar.error === "string" && /^[a-z_]{1,40}$/.test(svar.error) ? svar.error : "";
}

function tolka(text: string): { json: boolean; varde: unknown } {
  if (!text) return { json: false, varde: undefined };
  try {
    return { json: true, varde: JSON.parse(text) };
  } catch {
    return { json: false, varde: text };
  }
}

const kort = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 300);

/** New Waves egen feltext ur svaret, kort. En webbsida (skyddet framför API:et) återges inte. */
function feltext(varde: unknown): string {
  if (typeof varde === "string") return /^\s*</.test(varde) ? "en webbsida i stället för JSON, troligen skyddet framför API:et" : kort(varde);
  if (varde && typeof varde === "object") {
    const o = varde as Record<string, unknown>;
    for (const k of ["detail", "title", "message", "error_description", "error"]) {
      const v = o[k];
      if (typeof v === "string" && v.trim()) return kort(v);
    }
  }
  return "";
}

// ── Token ───────────────────────────────────────────────────────────────────

type Installd = { tokenUrl: string; merchUrl: string; clientId: string; scope: string; hemlighet: string };
type Token = { nyckel: string; varde: string; gallerTill: number };

let sparad: Token | null = null;
let pagaende: { nyckel: string; lofte: Promise<Token> } | null = null;

/** Inställningarna med hemligheten, eller ett fel som säger vad som saknas (aldrig några värden). */
function installd(): Installd {
  const lage = nwgLage();
  const i = nwgInstallning();
  const hemlighet = nwgHemlighet();
  if (!lage.redo || !i.tokenUrl || !i.merchUrl || !hemlighet) throw new NwgFel(`Kopplingen till New Wave är inte inställd: ${lage.problem.join("; ") || "NWG_CLIENT_SECRET saknas"}`);
  return { tokenUrl: i.tokenUrl, merchUrl: i.merchUrl, clientId: i.clientId, scope: i.scope, hemlighet };
}

async function hamtaToken(k: Installd, nyckel: string): Promise<Token> {
  const vem = "New Waves inloggningstjänst";
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: k.clientId, client_secret: k.hemlighet, scope: k.scope }).toString();
  const raknare: Raknare = { kvar: MAX_FORSOK };
  for (let n = 1; ; n++) {
    try {
      await vantaUtPausen("api");
      const fran = Date.now();
      const r = await hamta("token", vem, k.tokenUrl, { method: "POST", headers: { accept: "application/json", "user-agent": USER_AGENT, "content-type": "application/x-www-form-urlencoded" }, body }, TIMEOUT_MS);
      const svar = tolka(r.text).varde as { access_token?: unknown; expires_in?: unknown } | undefined;
      if (r.status >= 200 && r.status < 300) {
        const varde = svar && typeof svar === "object" ? svar.access_token : undefined;
        if (typeof varde !== "string" || !varde) throw new NwgFel(`${vem} gav ingen token`, r.status);
        const sekunder = svar && typeof svar.expires_in === "number" && svar.expires_in > 0 ? svar.expires_in : 300;
        return { nyckel, varde, gallerTill: fran + sekunder * 1000 };
      }
      // Bara tjänstens korta felkod återges ("invalid_client"), aldrig hela svaret.
      const kod = tokenfel(r.text) ? `, ${tokenfel(r.text)}` : "";
      if (IGEN(r.status)) throw new NwgFel(`${vem} svarade ${r.status}`, r.status, { igen: true, pausMs: r.pausMs });
      throw new NwgFel(`${vem} nekade klienten (${r.status}${kod}) – kontrollera NWG_CLIENT_ID, NWG_CLIENT_SECRET och NWG_SCOPE`, r.status);
    } catch (e) {
      await inforNasta(e, n, raknare, "api");
    }
  }
}

/** En giltig token. Sparas i processen tills en minut innan den går ut; samtidiga anrop delar på en hämtning. */
export async function nwgToken(): Promise<string> {
  const k = installd();
  const nyckel = `${k.tokenUrl}|${k.clientId}|${k.scope}`;
  if (sparad?.nyckel === nyckel && Date.now() < sparad.gallerTill - MARGINAL_MS) return sparad.varde;
  if (pagaende?.nyckel !== nyckel) {
    const lofte: Promise<Token> = hamtaToken(k, nyckel)
      .then((t) => (sparad = t))
      .finally(() => {
        if (pagaende?.lofte === lofte) pagaende = null;
      });
    pagaende = { nyckel, lofte };
  }
  return (await pagaende.lofte).varde;
}

// ── Takten ──────────────────────────────────────────────────────────────────

/** Delas av hela processen, också när modulen laddas mer än en gång. */
const takt = globalThis as unknown as { nwgTakt?: { tider: number[]; skrivande: number; ko: (() => void)[] } };

/**
 * Väntar tills anropet ryms inom New Waves gränser: i minuten, och – för ett skrivande anrop – tills färre än två
 * pågår. Ger funktionen som lämnar platsen vidare; den får anropas flera gånger.
 */
async function plats(skrivande: boolean): Promise<() => void> {
  const t = (takt.nwgTakt ??= { tider: [], skrivande: 0, ko: [] });
  if (skrivande) {
    // Den som väntar får platsen överlämnad av den som blir klar, så räknaren ändras inte då.
    if (t.skrivande >= SKRIVANDE_SAMTIDIGT) await new Promise<void>((r) => t.ko.push(r));
    else t.skrivande++;
  }
  for (;;) {
    const nu = Date.now();
    while (t.tider.length && t.tider[0] <= nu - 60_000) t.tider.shift();
    if (t.tider.length < PER_MINUT) break;
    await new Promise((r) => setTimeout(r, t.tider[0] + 60_000 - nu + 5));
  }
  t.tider.push(Date.now());
  let lamnad = false;
  return () => {
    if (lamnad || !skrivande) return;
    lamnad = true;
    const nasta = t.ko.shift();
    if (nasta) nasta();
    else t.skrivande--;
  };
}

/** Takten just nu, för prov och felsökning: anrop den senaste minuten och skrivande anrop som pågår eller väntar. */
export function nwgTakt(): { senasteMinuten: number; skrivande: number; vantar: number } {
  const t = takt.nwgTakt;
  const nu = Date.now();
  return { senasteMinuten: t ? t.tider.filter((x) => x > nu - 60_000).length : 0, skrivande: t?.skrivande ?? 0, vantar: t?.ko.length ?? 0 };
}

// ── Anropen ─────────────────────────────────────────────────────────────────

type Svar = { status: number; body: unknown };
/**
 * `body` är ett formulär (stilen med sina filer) eller JSON som text. `raknare` är försöken som är kvar. Med
 * `baraVanta` görs ett nytt försök direkt bara när New Wave ber oss vänta (429) eller har ett tillfälligt fel (503).
 */
type Anrop = { body?: FormData | string; raknare?: Raknare; baraVanta?: boolean; timeoutMs: number };

async function ettAnrop(metod: "GET" | "PUT", url: string, token: string, o: Anrop): Promise<Svar> {
  const headers = { accept: "application/json", "user-agent": USER_AGENT, authorization: `Bearer ${token}`, ...(typeof o.body === "string" ? { "content-type": "application/json" } : {}) };
  const r = await hamta("api", "New Wave", url, { method: metod, headers, body: o.body }, o.timeoutMs, token);
  const text = utanHemligheter(r.text, token);
  const svar = tolka(text);
  if (r.status >= 200 && r.status < 300) {
    if (metod === "GET" && !svar.json) throw new NwgFel(`New Wave svarade ${r.status} men inte med JSON${/^\s*</.test(text) ? " (en webbsida, troligen skyddet framför API:et)" : ""}`, r.status);
    return { status: r.status, body: svar.varde };
  }
  const detalj = feltext(svar.varde);
  const vad = `New Wave svarade ${r.status}${detalj ? `: ${detalj}` : ""}`;
  if (r.status === 401) throw new NwgFel(`${vad} – token nekas, kontrollera NWG_CLIENT_ID, NWG_CLIENT_SECRET och NWG_SCOPE`, 401, { svar: svar.varde });
  throw new NwgFel(vad, r.status, { svar: svar.varde, igen: IGEN(r.status), pausMs: r.pausMs });
}

/** Ett anrop till API:et med token, nya försök och en ny token en gång vid 401. Ger svaret vid 2xx, annars kastas `NwgFel`. */
async function anrop(metod: "GET" | "PUT", path: string, o: Anrop): Promise<Svar> {
  // Dubbel spärr: inget annat än läsning lämnar oss medan uppladdningen är avstängd – och med bara kontrollen
  // påslagen ingenting annat än en stil med `dryRun`.
  if (metod !== "GET") {
    const lage = nwgLage();
    if (!lage.skickar && !(lage.kontrollerar && BARA_KONTROLL.test(path))) throw new NwgFel(BARA_KONTROLL.test(path) ? KONTROLL_AVSTANGD : AVSTANGD);
  }
  if (!path.startsWith("/")) throw new NwgFel("Sökvägen till New Wave ska börja med ett snedstreck.");
  const { merchUrl } = installd();
  const raknare = o.raknare ?? { kvar: MAX_FORSOK };
  let nyToken = false;
  for (let n = 1; ; ) {
    await vantaUtPausen("api");
    // Tokenhämtningen har egna försök; ett fel där går rakt ut och räknas som ett försök för sändningen.
    let token: string;
    try {
      token = await nwgToken();
    } catch (e) {
      if (e instanceof NwgFel && !e.vilar) raknare.kvar--;
      throw e;
    }
    const lamna = await plats(metod !== "GET");
    // Medan vi väntade på vår tur kan New Wave ha bett oss vila.
    if ((await pausKvar("api")) > 0) {
      lamna();
      continue;
    }
    try {
      return await ettAnrop(metod, `${merchUrl}${path}`, token, o);
    } catch (e) {
      // Platsen lämnas innan vi väntar, så att ett annat anrop kan gå under tiden.
      lamna();
      if (e instanceof NwgFel && e.status === 401 && !nyToken && raknare.kvar > 1) {
        // Token kan ha dragits in i förtid: en ny hämtas, en gång.
        nyToken = true;
        raknare.kvar--;
        if (sparad?.varde === token) sparad = null;
        continue;
      }
      // 429: vi gick över en gräns, och ingenting av anropet är utfört. 503: ett tillfälligt fel hos New Wave, och
      // samma anrop ger samma resultat hur många gånger det än görs. Båda görs om här efter den tid New Wave anger –
      // också en uppladdning, som för andra fel går tillbaka till kön.
      if (e instanceof NwgFel && o.baraVanta && e.status !== 429 && e.status !== 503) {
        raknare.kvar--;
        if (e.pausMs) await sattPaus("api", e.pausMs);
        throw e;
      }
      await inforNasta(e, n++, raknare, "api");
    } finally {
      lamna();
    }
  }
}

/** Läser ur API:et, t.ex. `nwgGet("/garments?page=1&pageSize=100")`. Ger svarets JSON, annars kastas `NwgFel` med `status`. */
export async function nwgGet<T = unknown>(path: string): Promise<T> {
  return (await anrop("GET", path, { timeoutMs: TIMEOUT_MS })).body as T;
}

/** Referensen och produktnumret hamnar i adressen. */
const REFERENS = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const PRODUKTNUMMER = /^[0-9]{1,20}$/;

/**
 * Laddar upp en stil: `PUT /styles/{referens}/{produktnummer}` med JSON i formulärfältet `data` och filerna bredvid.
 * `dryRun` låter New Wave kontrollera utan att spara, och går med `NWG_SEND=dryrun`. Utan `dryRun` sparas produkten,
 * vilket kräver `NWG_SEND=1`: med `"active": false` i JSON:en avstängd, annars säljbar direkt.
 *
 * Ger svaret vid 2xx. Allt annat kastas som `NwgFel` med `status` och New Waves svar i `svar` (felen per fält), så
 * att inget kast alltid betyder att New Wave tog emot stilen. Nya försök görs bara när New Wave ber oss vänta (429)
 * eller har ett tillfälligt fel (503); för allt annat avgör kön som skickar när det är dags igen (`igen` säger om
 * felet kan gå över). `raknare` är försöken som sändningen har kvar.
 */
export async function nwgPutStyle(referens: string, produktnummer: string, form: FormData, opts: { dryRun: boolean; raknare?: Raknare }): Promise<{ status: number; body: unknown }> {
  const lage = nwgLage();
  if (!lage.skickar && !(opts.dryRun && lage.kontrollerar)) throw new NwgFel(opts.dryRun ? KONTROLL_AVSTANGD : AVSTANGD);
  kontrolleraAdress(referens, produktnummer);
  return anrop("PUT", `/styles/${encodeURIComponent(referens)}/${encodeURIComponent(produktnummer)}${opts.dryRun ? "?dryRun=true" : ""}`, { body: form, baraVanta: true, raknare: opts.raknare, timeoutMs: SKICKA_TIMEOUT_MS });
}

function kontrolleraAdress(referens: string, produktnummer: string): void {
  if (!REFERENS.test(referens)) throw new NwgFel("Referensen får bara ha bokstäver, siffror, punkt, bindestreck och understreck (högst 100 tecken).");
  if (!PRODUKTNUMMER.test(produktnummer)) throw new NwgFel("Produktnumret ska bara ha siffror.");
}

/**
 * Stänger av eller slår på en uppladdad produkt: `PUT /styles/{referens}/{produktnummer}/active` med
 * `{ "active": false }` eller `{ "active": true }`. En avstängd produkt syns inte i katalogen, varken för oss eller för
 * Intersport – att den finns och är avstängd vet bara vår egen tabell. Laddas en avstängd produkt upp igen förblir den
 * avstängd. Kräver `NWG_SEND=1`. Anropet ger samma resultat hur många gånger det än görs, så det får nya försök.
 * Svaret innehåller produktens `styleId` – också när läget inte ändras, vilket är sättet att få veta id:t för en
 * produkt som laddats upp avstängd (då är uppladdningens `items` tomt).
 */
export async function nwgSetActive(referens: string, produktnummer: string, aktiv: boolean, raknare?: Raknare): Promise<{ status: number; body: unknown }> {
  if (!nwgLage().skickar) throw new NwgFel(AVSTANGD);
  kontrolleraAdress(referens, produktnummer);
  return anrop("PUT", `/styles/${encodeURIComponent(referens)}/${encodeURIComponent(produktnummer)}/active`, { body: JSON.stringify({ active: aktiv }), raknare, timeoutMs: TIMEOUT_MS });
}

// ── Bilderna ────────────────────────────────────────────────────────────────

/** Bildens adress som den ska hämtas: https hos New Waves bildvärd, med mellanslag i filnamnet kodade. Annars null. */
export function nwgBildadress(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    if (u.hostname !== BILDVARD && !u.hostname.endsWith(`.${BILDVARD}`)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Hämtar ett produktfoto från New Waves bildvärd. Bilderna är öppna, så ingen token skickas med. Nya försök som för API:et. */
export async function nwgBild(url: string, timeoutMs: number = TIMEOUT_MS): Promise<Buffer> {
  const vem = "New Waves bildvärd";
  const adress = nwgBildadress(url);
  if (!adress) throw new NwgFel("Bildens adress ligger inte hos New Waves bildvärd.");
  const raknare: Raknare = { kvar: MAX_FORSOK };
  for (let n = 1; ; n++) {
    try {
      await vantaUtPausen("bild");
      const fran = Date.now();
      let res: Response;
      let data: ArrayBuffer;
      try {
        res = await fetch(adress, { headers: { accept: "image/*", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
        if (Number(res.headers.get("content-length")) > MAX_BILD_BYTE) {
          await res.body?.cancel().catch(() => {});
          throw new NwgFel(`${vem} gav en orimligt stor bild`, res.status);
        }
        data = await res.arrayBuffer();
        loggaAnrop({ mal: "bild", metod: "GET", url: adress, status: res.status, ms: Date.now() - fran, korrelation: korrelationUr(res.headers) });
      } catch (e) {
        const fel = e instanceof NwgFel ? e : utanSvar(vem, e, timeoutMs);
        loggaAnrop({ mal: "bild", metod: "GET", url: adress, status: fel.status, ms: Date.now() - fran, fel: fel.message });
        throw fel;
      }
      if (res.status !== 200) throw new NwgFel(`${vem} svarade ${res.status}`, res.status, { igen: IGEN(res.status), pausMs: retryAfter(res.headers.get("retry-after")) });
      if (!data.byteLength || data.byteLength > MAX_BILD_BYTE) throw new NwgFel(`${vem} gav en tom eller orimligt stor bild`, res.status);
      return Buffer.from(data);
    } catch (e) {
      await inforNasta(e, n, raknare, "bild");
    }
  }
}
