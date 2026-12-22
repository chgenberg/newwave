import { CLUBS } from "@/lib/club";
import { VisaFel } from "@/lib/fel";
import { CRAFT, kontoBolag } from "@/lib/konto/bolag";
import { registryWordmarkClub } from "@/lib/newwave/clubRegistry";
import { craftClub } from "@/lib/newwave/craft";
import { readBrand } from "@/lib/newwave/store";
import { readData, updateJson, writeData } from "@/lib/newwave/workspace";
import { sanitizeArt } from "./art";
import { type ClubPrefs, readPrefs } from "./clubPrefs";
import type { WordmarkClub } from "./render";
import { type Template, TemplateSchema } from "./schema";
import { TEMPLATES } from "./templates";

/** Mallar som Craft har importerat eller godkänt från mallagenten; de inbyggda ligger i templates.ts. */
const FILE = "newwave/wordmarks/templates.json";
/** Mallar som publicerats i någon klubbs shop. Klubbarnas val delas av alla, så mallarna de pekar på måste också göra det. */
const PUBLISHED = "newwave/wordmarks/published.json";
/**
 * Designer som ett bolag tilldelat alla klubbar: de kommer först i varje shop, efter klubbens egna favoriter. En lista
 * per bolag, så att det ena bolagets val inte ändrar det andras; Crafts ligger kvar i den ursprungliga filen.
 */
const featuredFil = (bolag: string) => (bolag === CRAFT ? "newwave/wordmarks/featured.json" : `newwave/wordmarks/featured-${bolag.replace(/[^a-z0-9-]/gi, "")}.json`);
/**
 * Vilket bolag som äger varje publicerad mall (mallens id → bolag). Listan över publicerade mallar delas av alla,
 * eftersom klubbarnas shoppar och tryckeriet ritar med dem, men i dashboarden ser varje bolag bara sina egna. En mall
 * utan ägare publicerades innan kontona och är Crafts.
 */
const AGARE = "newwave/wordmarks/agare.json";
const MAX_SAVED = 60;
const MAX_PUBLISHED = 500;
const MAX_FEATURED = 24;

const parseList = (raw: unknown): Template[] =>
  (Array.isArray(raw) ? raw : []).flatMap((t) => {
    const r = TemplateSchema.safeParse(t);
    return r.success ? [r.data] : [];
  });

async function readList(rel: string, shared: boolean, bolag?: string): Promise<Template[]> {
  try {
    return parseList(JSON.parse((await readData(rel, { shared, bolag })) ?? "[]"));
  } catch {
    return [];
  }
}

const saved = () => readList(FILE, false);
const published = () => readList(PUBLISHED, true);

async function agare(): Promise<Record<string, string>> {
  try {
    const raw = JSON.parse((await readData(AGARE, { shared: true })) ?? "{}") as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
  } catch {
    return {};
  }
}

/** Bolaget som arbetar just nu: kontots, annars Craft (demots lösenord och Crafts gamla inloggning). */
const mittBolag = async () => (await kontoBolag()) ?? CRAFT;

/** De publicerade mallarna som hör till bolaget som arbetar just nu. */
async function egnaPublicerade(): Promise<Template[]> {
  const [lista, ag, bolag] = await Promise.all([published(), agare(), mittBolag()]);
  return lista.filter((t) => (ag[t.id] ?? CRAFT) === bolag);
}

/**
 * Alla mallar: de inbyggda, sedan de egna i den ordning de sparades (äldst först). De delade står i sparordning; en
 * besökares egen version av en delad mall gäller före den delade, och egna som aldrig delats (sparade före 2 december
 * 2026) räknas som äldst.
 */
export async function allTemplates(): Promise<Template[]> {
  const [own, shared] = [await saved(), await egnaPublicerade()];
  const egen = new Map(own.map((t) => [t.id, t]));
  const delade = new Set(shared.map((t) => t.id));
  return [...TEMPLATES, ...own.filter((t) => !delade.has(t.id)), ...shared.map((t) => egen.get(t.id) ?? t)];
}

export async function findTemplate(id: string) {
  return TEMPLATES.find((t) => t.id === id) ?? (await saved()).find((t) => t.id === id) ?? (await published()).find((t) => t.id === id);
}

/** Mallen om bolaget får se och använda den: en inbyggd, eller en av dess egna. Ett annat bolags mall finns inte för det. */
export async function bolagetsMall(id: string, bolag: string | null | undefined): Promise<Template | undefined> {
  const egna = bolag && bolag !== CRAFT ? [...TEMPLATES, ...(await bolagetsWordmarks(bolag))] : await allTemplates();
  return egna.find((t) => t.id === id);
}

export class TemplateTaken extends Error {}

/** Gör besökarens egna mallar bland `ids` synliga för alla, inför att de blir favoriter i en klubbs shop. */
export async function publishTemplates(ids: string[]) {
  const own = (await saved()).filter((t) => ids.includes(t.id));
  if (!own.length) return;
  await updateJson<unknown[]>(
    PUBLISHED,
    [],
    (cur) => {
      const list = parseList(cur);
      for (const t of own) {
        const there = list.find((x) => x.id === t.id);
        if (there && JSON.stringify(there) !== JSON.stringify(t)) throw new TemplateTaken("En annan design med samma namn är redan publicerad. Spara designen igen med ett annat namn.");
        if (!there) list.push(t);
      }
      if (list.length > MAX_PUBLISHED) throw new VisaFel("För många publicerade mallar");
      return list;
    },
    { shared: true },
  );
  // Mallen får sin ägare första gången den publiceras.
  const bolag = await mittBolag();
  await updateJson<Record<string, string>>(AGARE, {}, (cur) => {
    const ut = { ...(cur && typeof cur === "object" && !Array.isArray(cur) ? cur : {}) };
    for (const t of own) ut[t.id] ??= bolag;
    return ut;
  }, { shared: true });
}

const idList = (raw: unknown) => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []).slice(0, MAX_FEATURED);

export async function featuredTemplates(): Promise<string[]> {
  try {
    return idList(JSON.parse((await readData(featuredFil(await mittBolag()), { shared: true })) ?? "[]"));
  } catch {
    return [];
  }
}

/** Tilldelar designen alla bolagets klubbar (senast tilldelad först) eller tar bort den därifrån. */
export async function featureTemplate(id: string, on: boolean): Promise<string[]> {
  if (on) await publishTemplates([id]);
  return updateJson<unknown>(
    featuredFil(await mittBolag()),
    [],
    (cur) => {
      const ids = idList(cur).filter((x) => x !== id);
      return on ? [id, ...ids].slice(0, MAX_FEATURED) : ids;
    },
    { shared: true },
  ).then(idList);
}

/**
 * Validerar mallen, renar vektorgrafiken och sparar den med ett id som inte krockar. Mallen delas direkt: ett wordmark
 * som Craft sparat ska synas för alla hos Craft, inte bara i webbläsaren det gjordes i.
 */
export async function saveTemplate(raw: unknown, source: "import" | "agent"): Promise<Template> {
  const parsed = TemplateSchema.parse(raw);
  for (const l of parsed.layers) if (l.kind === "art" && sanitizeArt(l.svg) === null) throw new VisaFel("Grafiken i mallen innehåller något som inte är tillåtet");
  const list = await saved();
  const taken = new Set([...TEMPLATES, ...list, ...(await published())].map((t) => t.id));
  let id = parsed.id;
  for (let n = 2; taken.has(id); n++) id = `${parsed.id.slice(0, 36)}-${n}`;
  const t: Template = { ...parsed, id, source };
  if (list.length >= MAX_SAVED) throw new VisaFel(`Max ${MAX_SAVED} egna mallar – ta bort någon först`);
  await writeData(FILE, JSON.stringify([...list, t], null, 2));
  // Går delningen inte igenom finns mallen ändå kvar hos den som sparade, och delas när den används för en klubb.
  await publishTemplates([t.id]).catch((e) => console.error("wordmark: mallen kunde inte delas", e instanceof Error ? e.message : e));
  return t;
}

/** Används mallen av någon klubb eller kollektion? Då får den inte tas bort: shoppar och tryckfiler ritas med den. */
async function templateInUse(id: string): Promise<boolean> {
  if ((await featuredTemplates()).includes(id)) return true;
  const { allPrefs } = await import("./clubPrefs");
  if (Object.values(await allPrefs()).some((p) => p.favorites.includes(id))) return true;
  if ([...TEMPLATES, ...(await published())].some((t) => t.small === id)) return true;
  // Går kollektionerna inte att läsa räknas mallen som använd: hellre ligga kvar än försvinna under en kollektion.
  const { listDesigns } = await import("@/lib/poc/store");
  // Alla bolags kollektioner räknas: en mall som något bolag använder får inte tas bort.
  return listDesigns(null).then(
    (designs) => designs.some((d) => d.source.type === "ordmall" && d.source.template === id),
    () => true,
  );
}

/**
 * Tar bort ett eget wordmark: ur besökarens egna mallar och ur de delade, om ingen klubb eller kollektion använder
 * det. "används" = mallen ligger kvar, "saknas" = det finns ingen egen mall med det id:t.
 */
export async function removeTemplate(id: string): Promise<"borttagen" | "används" | "saknas"> {
  const list = await saved();
  const [own, shared] = [list.some((t) => t.id === id), (await egnaPublicerade()).some((t) => t.id === id)];
  if (!own && !shared) return "saknas";
  if (shared && (await templateInUse(id))) return "används";
  if (own) await writeData(FILE, JSON.stringify(list.filter((t) => t.id !== id), null, 2));
  if (shared) await updateJson<unknown[]>(PUBLISHED, [], (cur) => (Array.isArray(cur) ? cur.filter((t) => (t as { id?: unknown } | null)?.id !== id) : []), { shared: true });
  return "borttagen";
}

/** Bolagets egna wordmarks, sparade och delade, utan att någon är inloggad: för exporten och raderingen. */
export async function bolagetsWordmarks(bolag: string): Promise<Template[]> {
  const [own, shared, ag] = await Promise.all([readList(FILE, false, bolag), published(), agare()]);
  return [...new Map([...shared.filter((t) => (ag[t.id] ?? CRAFT) === bolag), ...own].map((t) => [t.id, t])).values()];
}

/**
 * Raderar bolagets egna wordmarks, vid radering av bolagets allt material (lib/radering.ts). Den som anropar har redan
 * tagit undan de wordmarks som kvarvarande kollektioner ritas med.
 */
export async function raderaWordmarks(bolag: string, ids: string[]): Promise<void> {
  const bort = new Set(ids);
  if (!bort.size) return;
  const utan = (cur: unknown[]) => (Array.isArray(cur) ? cur.filter((t) => !bort.has(String((t as { id?: unknown } | null)?.id))) : []);
  await updateJson<unknown[]>(FILE, [], utan, { bolag });
  // Mallarna från innan kontona ligger i grunddatan och är Crafts.
  if (bolag === CRAFT) await updateJson<unknown[]>(FILE, [], utan, { shared: true });
  await updateJson<unknown[]>(PUBLISHED, [], utan, { shared: true });
  await updateJson<unknown>(featuredFil(bolag), [], (cur) => idList(cur).filter((x) => !bort.has(x)), { shared: true });
  await updateJson<Record<string, string>>(AGARE, {}, (cur) => Object.fromEntries(Object.entries(cur ?? {}).filter(([id]) => !bort.has(id))), { shared: true });
}

/** Klubben som källan beskriver den, innan klubbens egna rättelser. */
export async function baseClub(id: string): Promise<WordmarkClub | null> {
  const c = craftClub(id);
  if (!c) {
    const [registry, grasrot] = await Promise.all([registryWordmarkClub(id), import("@/lib/newwave/grasrot/shop")]);
    // Gräsrot 360-föreningarna heter som i Bilaga 1 ("Hisingsbacka FC", inte registrets "Hisingsbacka Fc").
    const name = grasrot.grasrotClubName(id);
    return registry ? { ...registry, ...(name && { name }) } : grasrot.grasrotWordmarkClub(id);
  }
  const own = CLUBS[id] ? (await readBrand(id)).palette?.map((p) => p.hex) : undefined;
  return { id: c.id, name: c.name, colors: own?.length ? own : c.colors, logo: c.logo, logoDark: c.logoDark, founded: CLUBS[id]?.founded, sports: c.sports };
}

/**
 * Klubbens namn, färger, märke och grundandeår, som wordmarket ritas med: Crafts klubbar först (med färgerna kansliet
 * satt under Varumärke), annars klubbregistret, annars Gräsrot 360-föreningarna – och överst det klubben själv rättat i
 * klubbportalen.
 */
export async function wordmarkClub(id: string, known?: ClubPrefs): Promise<WordmarkClub | null> {
  const [club, prefs] = await Promise.all([baseClub(id), known ?? readPrefs(id)]);
  if (!club) return null;
  return { ...club, ...(prefs.colors ? { colors: prefs.colors } : {}), ...(prefs.names ? { names: prefs.names } : {}) };
}
