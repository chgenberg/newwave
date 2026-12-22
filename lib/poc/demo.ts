/**
 * Den guidade demon (/newwave/demo): kärnan i flödet på en sida, med tre klubbar och tre designer. Craft väljer – eller
 * laddar upp – en design, plattformen gör den till varje klubbs egen och publicerar den i klubbarnas shoppar, en kund
 * handlar, och ordern går till tryckeriet och stickeriet. Allt går genom samma funktioner som de riktiga sidorna och
 * API:erna. Demons ordrar märks "Guidad demo".
 */
import { CRAFT } from "@/lib/konto/bolag";
import { clubProductDrafts, godkandaUtkast, pocClub } from "./build";
import { catalogProduct, GARMENT_TYPE_LABEL, garmentType, SCARF_SKU, sellable } from "./catalog";
import { runHub } from "./hub/outbox";
import { createOrder, customerStatusPath, ensureJobFiles, setJobStatus } from "./orders";
import { getDesign, getOrderView, insertDesign, listClubProducts, listDesigns, upsertClubProducts } from "./store";
import type { JobStatus, Producer } from "./types";
import { flodeslage } from "@/lib/halsduk/lage";
import { doldIFlodet, type Flodeslage } from "./urval";

/** Tre klubbar i samma kommun (Linköping, där Stefan nämnde Linghem). */
export const DEMO_CLUB_IDS = ["linghems-sportklubb", "stangebro-united", "ik-ostria-lambohov"] as const;

/** Tre av wordmarken: klubbens namn sätts in, i klubbens färger och med klubbens märke. */
export const DEMO_TEMPLATES = [
  { id: "retro-skript", name: "Retroskript" },
  { id: "kapsel", name: "Kapseln" },
  { id: "stadion", name: "Stadion" },
] as const;

/**
 * Provordern: tre av New Waves blankplagg till tryckeriet – UM-seriens t-shirt (3410010), hoodie (3440010) och crewneck
 * (3430010), artikelnumret är New Waves produktnummer – och halsduken till stickeriet. Plaggen har inget varumärke, och
 * de har tryckytor, mått och 3D-modell hos oss (lib/nwg/plagg.json).
 */
export const DEMO_SKUS = ["3410010", "3440010", "3430010", SCARF_SKU];

/**
 * Det av provordern som finns med just nu: produkterna som säljs och inte är dolda i flödet (`demolage` – så
 * länge Craft inte har slagit på halsduken följer den inte med, och då har demon inget stickeri). Är New Waves sortiment
 * inte hämtat finns plaggen inte i katalogen; listan kan då vara tom, och demon säger det i stället för att krascha.
 */
export const demoSkus = (lage?: Flodeslage) =>
  DEMO_SKUS.filter((s) => {
    const p = catalogProduct(s);
    return Boolean(p) && sellable(s) && !doldIFlodet(p!, lage);
  });
/** Demons klubbar, designer och ordrar är Crafts, så Crafts läge gäller. */
export const demolage = () => flodeslage(CRAFT);

/** Produktens korta namn i demon: plaggets typ ("T-shirt", "Hoodie", "Crewneck") eller "Halsduk". */
export function demoName(sku: string) {
  const p = catalogProduct(sku);
  if (!p) return sku;
  if (p.kind === "halsduk") return "Halsduk";
  const type = garmentType(p.name);
  return type ? GARMENT_TYPE_LABEL[type] : p.name;
}

const DESIGN_PREFIX = "Guidad demo · ";
const CUSTOMER = { name: "Guidad demo", email: "demo@example.com", phone: "0700000000" };

export class DemoError extends Error {}

// Den guidade demon visar Crafts flöde med demoklubbarna; dess designer och ordrar är Crafts (lib/konto/bolag.ts).

export async function demoClubs() {
  const clubs = await Promise.all(DEMO_CLUB_IDS.map((id) => pocClub(id)));
  return clubs.filter((c): c is NonNullable<typeof c> => Boolean(c)).map((c) => ({ id: c.id, name: c.name, municipality: c.municipality, sport: c.sport, colors: c.colors, logo: c.logo }));
}

const isDemoClub = (id: string) => (DEMO_CLUB_IDS as readonly string[]).includes(id);

/** Designen som publiceras: ett av demons wordmarks (samma design varje gång), eller en uppladdad fil. */
async function designFor(choice: { template?: string; designId?: string }) {
  if (choice.designId) {
    const d = await getDesign(choice.designId, CRAFT);
    if (!d || d.source.type !== "fil") throw new DemoError("Designen finns inte.");
    return d;
  }
  const t = DEMO_TEMPLATES.find((x) => x.id === choice.template);
  if (!t) throw new DemoError("Välj en av designerna.");
  const name = `${DESIGN_PREFIX}${t.name}`;
  const found = (await listDesigns(CRAFT)).find((d) => d.name === name && d.source.type === "ordmall" && d.source.template === t.id);
  return found ?? (await insertDesign({ name, source: { type: "ordmall", template: t.id }, companyId: CRAFT }));
}

/**
 * Publicerar designen i de valda klubbarnas shoppar: samma design, gjord till varje klubbs egen. Som i klubbkollektionen
 * går varje produkt genom bildgranskarens spärr (`godkandaUtkast`): en produkt vars tryckyta är stoppad eller ogranskad
 * i plaggets färg skapas inte, och kommer tillbaka i `stoppade`.
 */
export async function publishDemo(choice: { template?: string; designId?: string }, clubIds: string[]) {
  const ids = clubIds.filter(isDemoClub);
  if (!ids.length) throw new DemoError("Välj minst en klubb.");
  const skus = demoSkus(await demolage());
  if (!skus.length) throw new DemoError("New Waves sortiment är inte hämtat – demon har inga plagg att publicera.");
  const design = await designFor(choice);
  const { ok: drafts, stoppade } = godkandaUtkast(await clubProductDrafts(design, ids, skus));
  if (!drafts.length) {
    if (stoppade.some((s) => s.besked === "ogranskad")) throw new DemoError("Bildgranskaren gick inte att nå just nu – försök igen om en stund.");
    throw new DemoError(stoppade.length ? "Bildgranskaren stoppade alla produkter – välj andra klubbar eller en annan design." : "Inga av klubbarna eller produkterna finns.");
  }
  const rows = await upsertClubProducts(drafts.map((d) => ({ ...d, status: "publicerad" as const })));
  return {
    designId: design.id,
    clubs: ids.map((id) => ({ clubId: id, products: rows.filter((r) => r.clubId === id).map((r) => ({ id: r.id, title: r.title, sku: r.sku, priceSek: r.priceSek, mockupUrl: r.mockupUrl })) })),
    stoppade: stoppade.map((s) => ({ clubId: s.clubId, sku: s.sku, name: demoName(s.sku), besked: s.besked, yta: s.yta, farg: s.farg, ...(s.skal ? { skal: s.skal } : {}) })),
  };
}

/**
 * Lägger provordern i klubbens shop (hämtas i butik) med designens produkter, och låter hubben bekräfta den. New Waves
 * blankplagg har inget pris här (New Wave sätter det) och går inte att beställa i shoppen eller genom API:et – bara
 * den här provordern får innehålla dem (`allowUnpriced`), så att demon kan visa vägen till tryckeriet.
 */
export async function orderDemo(clubId: string, designId: string) {
  if (!isDemoClub(clubId)) throw new DemoError("Välj en av demons klubbar.");
  // Bara det som är med i demon just nu: en halsduk från en tidigare körning följer inte med när stickat är dolt.
  const skus = demoSkus(await demolage());
  const products = (await listClubProducts({ clubId, designId, status: "publicerad", bolag: CRAFT })).filter((p) => skus.includes(p.sku));
  const lines = skus.flatMap((sku) => {
    const p = products.find((x) => x.sku === sku);
    if (!p) return [];
    const sizes = catalogProduct(sku)?.sizes ?? [];
    const size = sizes.includes("M") ? "M" : sizes.length > 1 ? sizes[0] : undefined;
    return [{ clubProductId: p.id, ...(size ? { size } : {}), qty: 1 }];
  });
  if (!lines.length) throw new DemoError("Publicera designen i klubbens shop först.");
  const { order, token } = await createOrder({ clubId, externalRef: `DEMO-${Date.now()}`, delivery: "butik", customer: CUSTOMER, lines }, { allowUnpriced: true });
  await runHub({ all: true }).catch(() => null);
  return { orderId: order.id, number: order.number, statusPath: customerStatusPath(order, token), ...(await demoStatus(order.id)) };
}

const NEXT: Partial<Record<JobStatus, JobStatus>> = { ny: "accepterad", accepterad: "i produktion", "i produktion": "skickad" };

/** För producentens jobb i ordern ett steg framåt: accepterad, i produktion, skickad (med ett spårningsnummer). */
export async function advanceDemo(orderId: string, producer: Producer) {
  const order = await getOrderView(orderId, CRAFT);
  if (!order) throw new DemoError("Ordern finns inte.");
  const job = order.jobs.find((j) => j.producer === producer);
  if (!job) throw new DemoError("Affärssystemet har inte bekräftat ordern än – vänta någon sekund.");
  const next = NEXT[job.status];
  if (next) await setJobStatus(producer, job.id, { status: next, ...(next === "skickad" ? { tracking: `DEMO${order.number.replace(/\D/g, "")}${producer === "tryckeri" ? "T" : "S"}` } : {}) });
  return demoStatus(orderId);
}

/**
 * Orderns status, affärssystemets ordernummer och varje producents jobb med filerna (som byggs första gången).
 * `unitSek` 0 betyder att priset sätts av New Wave. Filernas namn kortas: produktens titel ("Linghems Sportklubb UM
 * T-Shirt (OCS) Regular Fit") blir produktens korta namn ("T-shirt").
 */
export async function demoStatus(orderId: string) {
  const order = await getOrderView(orderId, CRAFT);
  if (!order) throw new DemoError("Ordern finns inte.");
  const jobs = await Promise.all(order.jobs.map(async (j) => (j.files.length ? j : { ...j, files: (await ensureJobFiles(j.id))?.files ?? [] })));
  // Längsta titeln först, så att en titel som börjar som en annan inte tar dess filer.
  const titles = [...order.lines].sort((a, b) => b.title.length - a.title.length);
  const short = (label: string) => {
    const l = titles.find((x) => label.startsWith(`${x.title}: `));
    return l ? `${demoName(l.sku)}: ${label.slice(l.title.length + 2)}` : label;
  };
  return {
    status: order.status,
    erpRef: order.erpRef ?? null,
    lines: order.lines.map((l) => ({ title: l.title, size: l.size ?? null, qty: l.qty, unitSek: l.unitSek, kind: l.kind })),
    totalSek: order.totalSek,
    jobs: jobs.map((j) => ({ producer: j.producer, status: j.status, tracking: j.tracking ?? null, files: j.files.map((f) => ({ name: f.name, label: short(f.label), url: f.url })) })),
  };
}
