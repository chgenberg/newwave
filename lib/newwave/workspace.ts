import { mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { cookies } from "next/headers";
import { CRAFT, kontoBolag } from "@/lib/konto/bolag";
import { isWorkspaceId, WS_COOKIE, WS_MAX_AGE } from "./workspaceId";

/**
 * Varje besökare får en egen kopia av demodatan. Läsning tar besökarens fil om den finns, annars grunddatan;
 * skrivning hamnar bara i besökarens kopia. Anrop utan cookie (webhooks, externa API-anrop) använder grunddatan.
 * `rel` är alltid en sökväg som anroparen byggt av rensade id:n. Med `shared` gäller grunddatan för alla, t.ex. det
 * klubbar svarat via sin personliga länk.
 *
 * Den som är inloggad med ett personligt konto (lib/konto) arbetar i sitt bolags filer, `.data/bolag/<bolag>/`, som
 * alla i bolaget delar. För Craft är grunddatan reserv, eftersom allt som fanns innan kontona är Crafts; andra bolag
 * börjar tomma. Delade filer som hör till bolaget (`perBolag`, t.ex. de publicerade wordmarken) blir också bolagets.
 */

const ROOT = path.join(process.cwd(), ".data");
const WS_ROOT = path.join(ROOT, "ws");
const BOLAG_ROOT = path.join(ROOT, "bolag");
const STALE_MS = WS_MAX_AGE * 1000;

export async function workspaceId() {
  try {
    const id = (await cookies()).get(WS_COOKIE)?.value;
    return isWorkspaceId(id) ? id : null;
  } catch {
    return null;
  }
}

/** `bolag`: läs eller skriv det bolagets filer, för arbete i bakgrunden där ingen är inloggad (exporten, raderingen). */
type Opts = { shared?: boolean; perBolag?: boolean; bolag?: string };
type Omfang = { bolag: string } | { ws: string } | null;

async function omfang(opts: Opts): Promise<Omfang> {
  if (opts.bolag && /^[a-z0-9-]{1,60}$/.test(opts.bolag)) return { bolag: opts.bolag };
  if (!opts.shared || opts.perBolag) {
    const bolag = await kontoBolag();
    if (bolag) return { bolag };
  }
  if (opts.shared) return null;
  const ws = await workspaceId();
  return ws ? { ws } : null;
}

/** Var filen läses, i tur och ordning. */
function lasplatser(rel: string, om: Omfang): string[] {
  if (om && "bolag" in om) return [path.join(BOLAG_ROOT, om.bolag, rel), ...(om.bolag === CRAFT ? [path.join(ROOT, rel)] : [])];
  if (om && "ws" in om) return [path.join(WS_ROOT, om.ws, rel), path.join(ROOT, rel)];
  return [path.join(ROOT, rel)];
}

/** Var filen skrivs. */
function skrivplats(rel: string, om: Omfang): string {
  if (om && "bolag" in om) return path.join(BOLAG_ROOT, om.bolag, rel);
  if (om && "ws" in om) return path.join(WS_ROOT, om.ws, rel);
  return path.join(ROOT, rel);
}

const nyckel = (om: Omfang) => (om && "bolag" in om ? `b:${om.bolag}` : om && "ws" in om ? `w:${om.ws}` : "");

export async function readData(rel: string, opts: Opts = {}): Promise<string | null> {
  for (const file of lasplatser(rel, await omfang(opts))) {
    try {
      return await readFile(file, "utf8");
    } catch {}
  }
  return null;
}

export async function writeData(rel: string, data: string, opts: Opts = {}) {
  const om = await omfang(opts);
  const ws = om && "ws" in om ? path.join(WS_ROOT, om.ws) : null;
  if (ws && !(await stat(ws).catch(() => null))) void prune();
  const file = skrivplats(rel, om);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  if (ws) {
    const now = new Date();
    await utimes(ws, now, now);
  }
}

const queues = new Map<string, Promise<unknown>>();

/** Läser, ändrar och skriver en JSON-fil i tur och ordning, så att två anrop samtidigt inte skriver över varandra. */
export async function updateJson<T>(rel: string, fallback: T, change: (cur: T) => T, opts: Opts = {}): Promise<T> {
  const key = `${nyckel(await omfang(opts))}:${rel}`;
  const run = (queues.get(key) ?? Promise.resolve()).then(async () => {
    let cur = fallback;
    try {
      cur = JSON.parse((await readData(rel, opts)) ?? "null") ?? fallback;
    } catch {}
    const next = change(cur);
    await writeData(rel, JSON.stringify(next), opts);
    return next;
  });
  const tail: Promise<unknown> = run.catch(() => undefined).then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  queues.set(key, tail);
  return run;
}

/** Tar bort besökarens kopia, så att demon börjar om från grunddatan. Ett bolags filer rörs aldrig. */
export async function resetWorkspace() {
  if (await kontoBolag()) return;
  const id = await workspaceId();
  if (id) await rm(path.join(WS_ROOT, id), { recursive: true, force: true });
}

async function prune() {
  const now = Date.now();
  const dirs = await readdir(WS_ROOT).catch(() => [] as string[]);
  await Promise.all(
    dirs.map(async (d) => {
      const p = path.join(WS_ROOT, d);
      const s = await stat(p).catch(() => null);
      if (s && now - s.mtimeMs > STALE_MS) await rm(p, { recursive: true, force: true });
    }),
  );
}
