import { type ContentDraft, isMediaKind, listDrafts, MED_AI_FOTO } from "./content";
import { query } from "./db";
import { aiBildFormat, type BasFormat, type GodkannFormat, lasAiBildFormat } from "./materialFormat";
import { aiStamplar, type Stamplar, stamplar } from "./stampel";

export { delningslank, lasDelning } from "./delning";
export { AI_BILD_NAMN, type AiBildFormat, aiBildFormat, FORMAT_NAMN, GODKANN_FORMAT, type GodkannFormat, isGodkannFormat, lasAiBildFormat } from "./materialFormat";
export { MATERIAL_SCHEMA } from "./materialSchema";

/**
 * Klubbmaterialets godkännande (New Waves krav 8.4). Varje format i en klubbs material godkänns för sig, och varje
 * AI-bild. Delningslänken (lib/poc/delning.ts) visar bara det som är godkänt, så att klubben (som inte har någon
 * inloggning) aldrig ser ett utkast, och mejlet till klubben går inte ut förrän AI-bilderna och AI-texterna är
 * godkända (`aiVantar`).
 *
 * Ett godkännande gäller det innehåll som godkändes (lib/poc/stampel.ts). Ändras innehållet gäller det inte längre.
 * Godkännanden från innan stämpeln fanns gäller så länge utkastet inte ändrats sedan dess.
 */

type Rad = { draft_id: string; format: GodkannFormat; approved_at: Date; stampel: string | null };

const utkasten = async (ids: string[]) => {
  const ut: ContentDraft[] = [];
  for (let i = 0; i < ids.length; i += 1000) ut.push(...(await listDrafts({ bolag: null, ids: ids.slice(i, i + 1000), limit: 1000 })));
  return ut;
};

/** Gäller godkännandet det som materialet är nu? */
function galler(r: Rad, d: ContentDraft, s: Stamplar): boolean {
  if (r.stampel) return s.format.get(r.format) === r.stampel;
  // En rad från innan stämpeln: den gäller om varken utkastet eller en AI-bild har ändrats sedan den godkändes.
  if (!s.format.has(r.format)) return false;
  const da = r.approved_at.getTime();
  return Date.parse(d.updatedAt) <= da && s.bilder.every((b) => Date.parse(b.at) <= da);
}

export type Godkannanden = Map<string, Map<GodkannFormat, string>>;

/** Godkännandena för utkast som redan är lästa: de som gäller, och formaten vars godkännande tappats för att materialet ändrats. */
export async function godkannandenFor(drafts: ContentDraft[], lasta?: Map<string, Stamplar>): Promise<{ godkant: Godkannanden; andrat: Map<string, GodkannFormat[]>; stamplar: Map<string, Stamplar> }> {
  const godkant: Godkannanden = new Map();
  const andrat = new Map<string, GodkannFormat[]>();
  if (!drafts.length) return { godkant, andrat, stamplar: new Map() };
  const [rader, s] = await Promise.all([
    query<Rad>("SELECT draft_id, format, approved_at, stampel FROM poc_material_godkant WHERE draft_id = ANY($1::text[])", [drafts.map((d) => d.id)]),
    lasta ?? stamplar(drafts),
  ]);
  const per = new Map(drafts.map((d) => [d.id, d]));
  for (const r of rader) {
    const d = per.get(r.draft_id)!;
    if (galler(r, d, s.get(d.id)!)) godkant.set(d.id, (godkant.get(d.id) ?? new Map()).set(r.format, new Date(r.approved_at).toISOString()));
    // En AI-bild som är borttagen är inte ändrad, den finns inte.
    else if (s.get(d.id)!.format.has(r.format)) andrat.set(d.id, [...(andrat.get(d.id) ?? []), r.format]);
  }
  return { godkant, andrat, stamplar: s };
}

/** Det godkända per utkast: formatet och när. Bara det som fortfarande gäller. */
export async function godkantMaterial(draftIds: string[]): Promise<Godkannanden> {
  const drafts = await utkasten(draftIds);
  const { godkant } = await godkannandenFor(drafts);
  const finns = new Set(drafts.map((d) => d.id));
  const utan = draftIds.filter((id) => !finns.has(id));
  if (utan.length) {
    // Utkast som är raderade: raderna som de står.
    for (const r of await query<Rad>("SELECT draft_id, format, approved_at FROM poc_material_godkant WHERE draft_id = ANY($1::text[])", [utan]))
      godkant.set(r.draft_id, (godkant.get(r.draft_id) ?? new Map()).set(r.format, new Date(r.approved_at).toISOString()));
  }
  return godkant;
}

/**
 * Godkänner format i flera utkast på en gång. Format som inte finns i ett utkast (en AI-bild som är borta) hoppas
 * över. `sett`: stämpeln av det som visades för den som godkänner – har innehållet ändrats sedan dess godkänns det
 * inte. Ger antalet godkännanden.
 */
export async function godkannFlera(val: { draft: ContentDraft; format: GodkannFormat[]; sett?: Partial<Record<GodkannFormat, string>> }[], anvandare: string): Promise<number> {
  const s = await stamplar(val.map((v) => v.draft));
  const rader = val.flatMap((v) =>
    [...new Set(v.format)].flatMap((f) => {
      const st = s.get(v.draft.id)?.format.get(f);
      return st && (!v.sett?.[f] || v.sett[f] === st) ? [{ id: v.draft.id, f, st }] : [];
    }),
  );
  if (!rader.length) return 0;
  await query(
    `INSERT INTO poc_material_godkant (draft_id, format, approved_by, stampel)
     SELECT id, f, $4, st FROM unnest($1::text[], $2::text[], $3::text[]) AS t(id, f, st)
     ON CONFLICT (draft_id, format) DO UPDATE SET approved_by = EXCLUDED.approved_by, stampel = EXCLUDED.stampel, approved_at = now()`,
    [rader.map((r) => r.id), rader.map((r) => r.f), rader.map((r) => r.st), anvandare],
  );
  return rader.length;
}

/** Godkänner ett format. Ger false när innehållet ändrats sedan det visades (`sett`), eller när det inte finns. */
export async function godkannMaterial(draftId: string, format: GodkannFormat, anvandare: string, sett?: string): Promise<boolean> {
  const [draft] = await utkasten([draftId]);
  if (draft) return (await godkannFlera([{ draft, format: [format], ...(sett ? { sett: { [format]: sett } } : {}) }], anvandare)) > 0;
  await query("INSERT INTO poc_material_godkant (draft_id, format, approved_by) VALUES ($1, $2, $3) ON CONFLICT (draft_id, format) DO UPDATE SET approved_by = $3, approved_at = now(), stampel = NULL", [draftId, format, anvandare]);
  return true;
}

export async function aterkallaMaterial(draftId: string, format: GodkannFormat) {
  await query("DELETE FROM poc_material_godkant WHERE draft_id = $1 AND format = $2", [draftId, format]);
}

/**
 * Sätter stämpeln på utkastets äldre godkännanden som gäller nu. Görs innan utkastet får en ny tid av något som inte
 * ändrar innehållet (att det skickats), så att de inte tappas för det.
 */
export async function stamplaAldre(draftId: string): Promise<void> {
  const rader = await query<Rad>("SELECT draft_id, format, approved_at, stampel FROM poc_material_godkant WHERE draft_id = $1 AND stampel IS NULL", [draftId]);
  if (!rader.length) return;
  const [draft] = await utkasten([draftId]);
  if (!draft) return;
  const s = (await stamplar([draft])).get(draftId)!;
  for (const r of rader) if (galler(r, draft, s)) await query("UPDATE poc_material_godkant SET stampel = $3 WHERE draft_id = $1 AND format = $2 AND stampel IS NULL", [draftId, r.format, s.format.get(r.format)]);
}

/** AI-innehållet i utkastet som en person måste godkänna innan mejlet kan skickas: varje AI-bild, och texterna när AI skrivit om dem. */
export const aiAttGodkanna = (draft: ContentDraft, s: Stamplar): GodkannFormat[] => [...s.bilder.map((b) => aiBildFormat(b.kind, b.produkt.id)), ...(draft.ai ? (["texter"] as const) : [])];

/** Det AI-innehåll som ännu inte är godkänt (eller som ändrats efter godkännandet), per utkast. Tomt = mejlet får gå. */
export async function aiVantar(drafts: ContentDraft[]): Promise<Map<string, GodkannFormat[]>> {
  const { godkant, stamplar: s } = await godkannandenFor(drafts, await aiStamplar(drafts));
  return new Map(drafts.map((d) => [d.id, aiAttGodkanna(d, s.get(d.id)!).filter((f) => !godkant.get(d.id)?.has(f))]));
}

/**
 * Går formatet att godkänna för en klubb utan att det visats? Inte texterna när AI skrivit om dem, och inte bilder
 * eller film med en AI-bild som ingen godkänt. `vantar`: det av utkastets AI-innehåll som väntar.
 */
export function utanAttVisas(format: BasFormat, draft: Pick<ContentDraft, "ai">, vantar: GodkannFormat[]): boolean {
  if (format === "texter" || format === "nyhetsbrev") return !draft.ai;
  const slag = vantar.flatMap((f) => lasAiBildFormat(f)?.kind ?? []);
  return format === "film" ? !slag.length : !(isMediaKind(format) && MED_AI_FOTO.includes(format) && slag.includes("miljo"));
}
