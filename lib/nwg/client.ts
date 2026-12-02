import { nwgHemlighet, nwgInstallning, nwgLage } from "./config";

/**
 * Klienten mot New Waves Merch API (docs/merch-api-plan.md, avsnitt 2). Token hämtas med klientens hemlighet, gäller
 * en timme och sparas i processen tills den nästan gått ut. Varje anrop har en tidsgräns, följer aldrig en
 * omdirigering (så att token inte skickas vidare till en annan adress) och får nya försök vid nätfel, tidsgräns, 5xx,
 * 408 och 429.
 *
 * Vi hämtar bara, tills `NWG_SEND` sätts. Det som skriver är `nwgPutStyle` (ladda upp en stil, eller låta New Wave
 * kontrollera den med `dryRun`) och `nwgSetActive` (stänga av och slå på en uppladdad produkt). `NWG_SEND=dryrun`
 * släpper bara igenom kontrollen, där inget sparas hos New Wave; `NWG_SEND=1` släpper igenom allt. En produkt som
 * laddas upp utan `dryRun` blir säljbar direkt och syns för Intersport – det finns ingen testbutik.
 *
 * Varken hemligheten eller token hamnar i ett felmeddelande eller i loggen.
 */

const USER_AGENT = "NextWave-Merch/1.0";
/** Längsta tid ett läsande anrop får ta, svaret inräknat. */
const TIMEOUT_MS = 20_000;
/** En uppladdning är upp till 90 MB. */
const SKICKA_TIMEOUT_MS = 180_000;
const FORSOK = 3;
/** Längsta paus mellan två försök. Ber New Wave oss vänta längre (Retry-After) ger vi upp i stället. */
const MAX_PAUS_MS = 30_000;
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
  constructor(message: string, status?: number, mer: { svar?: unknown; igen?: boolean; pausMs?: number } = {}) {
    super(message);
    this.name = "NwgFel";
    this.status = status;
    this.svar = mer.svar;
    this.igen = mer.igen ?? false;
    this.pausMs = mer.pausMs;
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

/** Efter ett misslyckat försök: väntar inför nästa, eller kastar felet vidare när ett nytt försök inte hjälper. */
async function inforNasta(e: unknown, n: number, max: number): Promise<void> {
  if (!(e instanceof NwgFel) || !e.igen || n >= max) throw e;
  const paus = e.pausMs ?? 400 * 3 ** (n - 1);
  if (paus > MAX_PAUS_MS) throw e;
  await new Promise((r) => setTimeout(r, paus));
}

/** Ett anrop med tidsgräns, utan omdirigering. Ger svarskoden och kroppen som text, eller kastar när inget svar kom. */
async function hamta(vem: string, url: string, init: RequestInit, timeoutMs: number, token?: string): Promise<{ status: number; text: string; pausMs?: number }> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
    return { status: res.status, text: await res.text(), pausMs: retryAfter(res.headers.get("retry-after")) };
  } catch (e) {
    throw utanSvar(vem, e, timeoutMs, token);
  }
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
  for (let n = 1; ; n++) {
    try {
      const fran = Date.now();
      const r = await hamta(vem, k.tokenUrl, { method: "POST", headers: { accept: "application/json", "user-agent": USER_AGENT, "content-type": "application/x-www-form-urlencoded" }, body }, TIMEOUT_MS);
      const svar = tolka(r.text).varde as { access_token?: unknown; expires_in?: unknown; error?: unknown } | undefined;
      if (r.status >= 200 && r.status < 300) {
        const varde = svar && typeof svar === "object" ? svar.access_token : undefined;
        if (typeof varde !== "string" || !varde) throw new NwgFel(`${vem} gav ingen token`, r.status);
        const sekunder = svar && typeof svar.expires_in === "number" && svar.expires_in > 0 ? svar.expires_in : 300;
        return { nyckel, varde, gallerTill: fran + sekunder * 1000 };
      }
      // Bara tjänstens korta felkod återges ("invalid_client"), aldrig hela svaret.
      const kod = svar && typeof svar === "object" && typeof svar.error === "string" && /^[a-z_]{1,40}$/.test(svar.error) ? `, ${svar.error}` : "";
      if (IGEN(r.status)) throw new NwgFel(`${vem} svarade ${r.status}`, r.status, { igen: true, pausMs: r.pausMs });
      throw new NwgFel(`${vem} nekade klienten (${r.status}${kod}) – kontrollera NWG_CLIENT_ID, NWG_CLIENT_SECRET och NWG_SCOPE`, r.status);
    } catch (e) {
      await inforNasta(e, n, FORSOK);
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

// ── Anropen ─────────────────────────────────────────────────────────────────

type Svar = { status: number; body: unknown };
/** `body` är ett formulär (stilen med sina filer) eller JSON som text. */
type Anrop = { body?: FormData | string; forsok: number; timeoutMs: number };

async function ettAnrop(metod: "GET" | "PUT", url: string, token: string, o: Anrop): Promise<Svar> {
  const headers = { accept: "application/json", "user-agent": USER_AGENT, authorization: `Bearer ${token}`, ...(typeof o.body === "string" ? { "content-type": "application/json" } : {}) };
  const r = await hamta("New Wave", url, { method: metod, headers, body: o.body }, o.timeoutMs, token);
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
  let nyToken = false;
  for (let n = 1; ; ) {
    // Tokenhämtningen har egna försök; ett fel där går rakt ut.
    const token = await nwgToken();
    try {
      return await ettAnrop(metod, `${merchUrl}${path}`, token, o);
    } catch (e) {
      if (e instanceof NwgFel && e.status === 401 && !nyToken) {
        // Token kan ha dragits in i förtid: en ny hämtas, en gång.
        nyToken = true;
        if (sparad?.varde === token) sparad = null;
        continue;
      }
      await inforNasta(e, n++, o.forsok);
    }
  }
}

/** Läser ur API:et, t.ex. `nwgGet("/garments?page=1&pageSize=100")`. Ger svarets JSON, annars kastas `NwgFel` med `status`. */
export async function nwgGet<T = unknown>(path: string): Promise<T> {
  return (await anrop("GET", path, { forsok: FORSOK, timeoutMs: TIMEOUT_MS })).body as T;
}

/** Referensen och produktnumret hamnar i adressen. */
const REFERENS = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const PRODUKTNUMMER = /^[0-9]{1,20}$/;

/**
 * Laddar upp en stil: `PUT /styles/{referens}/{produktnummer}` med JSON i formulärfältet `data` och filerna bredvid.
 * `dryRun` låter New Wave kontrollera utan att spara, och går med `NWG_SEND=dryrun`. Utan `dryRun` blir produkten
 * säljbar direkt; det kräver `NWG_SEND=1`.
 *
 * Ger svaret vid 2xx. Allt annat kastas som `NwgFel` med `status` och New Waves svar i `svar` (felen per fält), så
 * att inget kast alltid betyder att New Wave tog emot stilen. Ett anrop per gång, utan nya försök: kön som skickar
 * avgör när det är dags igen (`igen` säger om felet kan gå över).
 */
export async function nwgPutStyle(referens: string, produktnummer: string, form: FormData, opts: { dryRun: boolean }): Promise<{ status: number; body: unknown }> {
  const lage = nwgLage();
  if (!lage.skickar && !(opts.dryRun && lage.kontrollerar)) throw new NwgFel(opts.dryRun ? KONTROLL_AVSTANGD : AVSTANGD);
  kontrolleraAdress(referens, produktnummer);
  return anrop("PUT", `/styles/${encodeURIComponent(referens)}/${encodeURIComponent(produktnummer)}${opts.dryRun ? "?dryRun=true" : ""}`, { body: form, forsok: 1, timeoutMs: SKICKA_TIMEOUT_MS });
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
 */
export async function nwgSetActive(referens: string, produktnummer: string, aktiv: boolean): Promise<{ status: number; body: unknown }> {
  if (!nwgLage().skickar) throw new NwgFel(AVSTANGD);
  kontrolleraAdress(referens, produktnummer);
  return anrop("PUT", `/styles/${encodeURIComponent(referens)}/${encodeURIComponent(produktnummer)}/active`, { body: JSON.stringify({ active: aktiv }), forsok: FORSOK, timeoutMs: TIMEOUT_MS });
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
  for (let n = 1; ; n++) {
    try {
      let res: Response;
      let data: ArrayBuffer;
      try {
        res = await fetch(adress, { headers: { accept: "image/*", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
        if (Number(res.headers.get("content-length")) > MAX_BILD_BYTE) {
          await res.body?.cancel().catch(() => {});
          throw new NwgFel(`${vem} gav en orimligt stor bild`, res.status);
        }
        data = await res.arrayBuffer();
      } catch (e) {
        throw e instanceof NwgFel ? e : utanSvar(vem, e, timeoutMs);
      }
      if (res.status !== 200) throw new NwgFel(`${vem} svarade ${res.status}`, res.status, { igen: IGEN(res.status), pausMs: retryAfter(res.headers.get("retry-after")) });
      if (!data.byteLength || data.byteLength > MAX_BILD_BYTE) throw new NwgFel(`${vem} gav en tom eller orimligt stor bild`, res.status);
      return Buffer.from(data);
    } catch (e) {
      await inforNasta(e, n, FORSOK);
    }
  }
}
