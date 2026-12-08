/**
 * Artig hämtning för prisbevakningen: robots.txt följs, varje sajt får en egen kö med paus mellan anropen (minst
 * PAUS_MS, eller sajtens Crawl-delay upp till MAX_PAUS_MS), och 429/5xx görs om med väntan. Skrapan säger vem den är.
 * Inget här kringgår ett skydd: en sajt som nekar eller blockerar markeras och lämnas.
 */

export const AGENT = "NextWavePrisbevakning";
export const USER_AGENT = `Mozilla/5.0 (compatible; ${AGENT}/1.0; +https://www.nextwaveproduction.se)`;
const PAUS_MS = 1500;
const MAX_PAUS_MS = 10_000;
const TIMEOUT_MS = 25_000;

// ── robots.txt (RFC 9309, förenklad: grupper per agent, längsta matchning vinner, * och $ i mönstren) ─────────────

type Regel = { allow: boolean; monster: string };
type Robots = { regler: Regel[]; pausMs: number | null; nekad: boolean };
const robotsCache = new Map<string, Promise<Robots>>();

function tolkaRobots(text: string): Omit<Robots, "nekad"> {
  const grupper: { agenter: string[]; regler: Regel[]; paus: number | null }[] = [];
  let aktuell: (typeof grupper)[number] | null = null;
  let senasteVarAgent = false;
  for (const rad of text.split(/\r?\n/)) {
    const ren = rad.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(ren);
    if (!m) continue;
    const [falt, varde] = [m[1].toLowerCase(), m[2].trim()];
    if (falt === "user-agent") {
      if (!aktuell || !senasteVarAgent) grupper.push((aktuell = { agenter: [], regler: [], paus: null }));
      aktuell.agenter.push(varde.toLowerCase());
      senasteVarAgent = true;
      continue;
    }
    senasteVarAgent = false;
    if (!aktuell) continue;
    if (falt === "allow" || falt === "disallow") {
      if (varde) aktuell.regler.push({ allow: falt === "allow", monster: varde });
      else if (falt === "disallow") aktuell.regler.push({ allow: true, monster: "/" });
    } else if (falt === "crawl-delay") {
      const s = Number(varde);
      if (Number.isFinite(s)) aktuell.paus = s * 1000;
    }
  }
  const egen = grupper.filter((g) => g.agenter.some((a) => a !== "*" && AGENT.toLowerCase().includes(a)));
  const valda = egen.length ? egen : grupper.filter((g) => g.agenter.includes("*"));
  return { regler: valda.flatMap((g) => g.regler), pausMs: valda.map((g) => g.paus).find((p) => p !== null) ?? null };
}

/** Ett robots-mönster som reguljärt uttryck: * är vad som helst, ett avslutande $ betyder slutet av sökvägen. */
function somRegex(monster: string): RegExp {
  const slut = monster.endsWith("$");
  const kropp = (slut ? monster.slice(0, -1) : monster).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${kropp}${slut ? "$" : ""}`);
}

function tillats(r: Robots, sokvag: string): boolean {
  if (r.nekad) return false;
  let basta: Regel | null = null;
  for (const regel of r.regler) {
    if (!somRegex(regel.monster).test(sokvag)) continue;
    if (!basta || regel.monster.length > basta.monster.length || (regel.monster.length === basta.monster.length && regel.allow)) basta = regel;
  }
  return basta ? basta.allow : true;
}

async function robots(ursprung: string): Promise<Robots> {
  let p = robotsCache.get(ursprung);
  if (!p) {
    p = (async () => {
      try {
        const r = await fetch(`${ursprung}/robots.txt`, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
        if (r.status >= 500) return { regler: [], pausMs: null, nekad: true };
        if (!r.ok) return { regler: [], pausMs: null, nekad: false };
        return { ...tolkaRobots(await r.text()), nekad: false };
      } catch {
        return { regler: [], pausMs: null, nekad: false };
      }
    })();
    robotsCache.set(ursprung, p);
  }
  return p;
}

/**
 * Om robots.txt ska följas. Craft valde 7 december 2026 att prisbevakningen läser butikernas offentliga produktsidor
 * även där robots.txt säger nej (i lugn takt, som en besökare); `foljRobots(true)` slår på regeln igen.
 */
let robotsRegeln = true;
export const foljRobots = (folj: boolean) => {
  robotsRegeln = folj;
};

/** Vad robots.txt säger om adressen, oavsett om regeln följs. */
export async function robotsSager(url: string): Promise<boolean> {
  const u = new URL(url);
  return tillats(await robots(u.origin), u.pathname + u.search);
}

/** Om skrapan får läsa adressen: alltid när robots.txt inte följs, annars det robots.txt säger. */
export async function robotsTillater(url: string): Promise<boolean> {
  return !robotsRegeln || (await robotsSager(url));
}

// ── En kö per sajt ───────────────────────────────────────────────────────────────────────────────────────────────

const kor = new Map<string, Promise<void>>();

/** Kör `fn` när sajten står på tur: ett anrop i taget per sajt, med pausen efter. */
export async function iTur<T>(url: string, fn: () => Promise<T>): Promise<T> {
  const u = new URL(url);
  const paus = Math.min(MAX_PAUS_MS, Math.max(PAUS_MS, (await robots(u.origin)).pausMs ?? 0));
  const fore = kor.get(u.host) ?? Promise.resolve();
  let klar!: () => void;
  const nasta = new Promise<void>((r) => (klar = r));
  kor.set(u.host, fore.then(() => nasta));
  await fore;
  try {
    return await fn();
  } finally {
    setTimeout(klar, paus);
  }
}

export type Svar = { status: number; url: string; text: string } | { status: "robots" | "fel"; url: string; text: string };

/** Hämtar en sida som text, i sajtens kö och om robots.txt tillåter. 429 och 5xx görs om två gånger med väntan. */
export async function hamta(url: string, sprak = "sv-SE"): Promise<Svar> {
  if (!(await robotsTillater(url))) return { status: "robots", url, text: "" };
  for (let forsok = 0; forsok < 3; forsok++) {
    const svar = await iTur(url, async (): Promise<Svar> => {
      try {
        const r = await fetch(url, { headers: { "user-agent": USER_AGENT, "accept-language": `${sprak},${sprak.slice(0, 2)};q=0.9,en;q=0.5`, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
        return { status: r.status, url: r.url, text: r.ok ? await r.text() : "" };
      } catch (e) {
        return { status: "fel", url, text: e instanceof Error ? e.message : String(e) };
      }
    });
    if (typeof svar.status === "number" && (svar.status === 429 || svar.status >= 500)) {
      await new Promise((r) => setTimeout(r, 5000 * (forsok + 1) ** 2));
      continue;
    }
    return svar;
  }
  return { status: 429, url, text: "" };
}
