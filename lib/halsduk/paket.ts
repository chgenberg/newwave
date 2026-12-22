import { type Db, newId, query, tx } from "@/lib/poc/db";
import { SCARF } from "@/lib/scarf";
import { type Garn, type GarnVal, INGAR, type Ingar, kontrast, type Niva, type Paket, SYNS } from "./garn";

/**
 * Färgpaketen och nivåerna per bolag. New Wave lämnar garnkartan och nivåerna; inget är inlagt från början. Ett paket
 * som ändras får en ny version och den gamla ligger kvar: en produkt stickas alltid med versionen den skapades med.
 */

export const MAX_GARNER = 200;
/** Flest garner per varv som inte bromsar stickmaskinen; fler går bara i enkelsystem (lib/scarfProduction.ts). */
export const PER_VARV = 4;

export type PaketIn = { namn: string; garner: { namn: string; kod?: string; hex: string }[]; perHalsduk?: number; perVarv?: number };

/** Paketet som det sparas, eller varför det inte går. */
export function rensaPaket(p: PaketIn): Omit<Paket, "id" | "version"> | { fel: string } {
  const namn = String(p.namn ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!namn) return { fel: "Ge paketet ett namn." };
  const garner: Garn[] = [];
  for (const [i, g] of (p.garner ?? []).entries()) {
    const hex = `#${String(g.hex ?? "").trim().replace(/^#/, "").toUpperCase()}`;
    const garnnamn = String(g.namn ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const kod = String(g.kod ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
    if (!garnnamn && !kod && hex === "#") continue;
    if (!/^#[0-9A-F]{6}$/.test(hex)) return { fel: `Garn ${i + 1}${garnnamn ? ` (${garnnamn})` : ""}: färgen skrivs som #RRGGBB.` };
    if (!garnnamn) return { fel: `Garn ${i + 1}: namnet saknas.` };
    if (garner.some((x) => x.hex === hex)) return { fel: `Färgen ${hex} finns två gånger (${garnnamn}).` };
    garner.push({ namn: garnnamn, kod, hex });
  }
  if (garner.length < 2) return { fel: "Paketet behöver minst två garner." };
  if (garner.length > MAX_GARNER) return { fel: `Högst ${MAX_GARNER} garner i ett paket.` };
  if (!garner.some((a) => garner.some((b) => kontrast(a.hex, b.hex) >= SYNS))) return { fel: "Garnerna är för lika: texten på halsduken skulle inte synas." };
  const tal = (v: unknown, min: number, max: number, annars: number) => (v === undefined || v === null || v === "" ? annars : Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : null);
  const perHalsduk = tal(p.perHalsduk, 2, SCARF.maxColors, SCARF.maxColors);
  if (perHalsduk === null) return { fel: `Garner per halsduk: 2 till ${SCARF.maxColors}.` };
  const perVarv = tal(p.perVarv, 2, SCARF.maxColors, Math.min(PER_VARV, perHalsduk));
  if (perVarv === null) return { fel: `Garner per varv: 2 till ${SCARF.maxColors}.` };
  if (perVarv > perHalsduk) return { fel: "Garner per varv kan inte vara fler än garner per halsduk." };
  return { namn, garner, perHalsduk, perVarv };
}

/**
 * Garnkartan ur en fil eller inklistrad text: en rad per garn med namn, kod och färg i valfri ordning, åtskilda med
 * tabb, semikolon eller komma. En rubrikrad hoppas över; rader utan färg kommer tillbaka i `utan`.
 */
export function lasGarner(text: string): { garner: Garn[]; utan: string[] } {
  const garner: Garn[] = [];
  const utan: string[] = [];
  const rader = text.split(/\r?\n/).filter((r) => r.trim());
  const skilje = ["\t", ";", ","].find((s) => rader.some((r) => r.includes(s))) ?? "\t";
  for (const [i, rad] of rader.entries()) {
    const celler = rad.split(skilje).map((c) => c.replace(/^"|"$/g, "").replace(/\s+/g, " ").trim());
    const farg = celler.findIndex((c) => /^#[0-9A-Fa-f]{6}$/.test(c)) >= 0 ? celler.findIndex((c) => /^#[0-9A-Fa-f]{6}$/.test(c)) : celler.findIndex((c, k) => k > 0 && /^[0-9A-Fa-f]{6}$/.test(c));
    // Färgen kan också stå som RGB i tre celler ("12", "45", "88").
    const rgb = farg < 0 ? celler.findIndex((_, k) => [0, 1, 2].every((d) => /^\d{1,3}$/.test(celler[k + d] ?? "") && Number(celler[k + d]) <= 255) && k + 3 === celler.length) : -1;
    if (farg < 0 && rgb < 0) {
      if (i > 0) utan.push(rad.trim().slice(0, 80));
      continue;
    }
    const hex = farg >= 0 ? `#${celler[farg].replace("#", "").toUpperCase()}` : `#${[0, 1, 2].map((d) => Number(celler[rgb + d]).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
    const ovriga = celler.filter((c, k) => c && (farg >= 0 ? k !== farg : k < rgb));
    // Koden är cellen med en siffra i; namnet är den andra. Står bara en cell är den namnet.
    const kod = ovriga.length > 1 ? (ovriga.find((c) => /\d/.test(c)) ?? ovriga[1]) : "";
    const namn = ovriga.find((c) => c !== kod) ?? ovriga[0] ?? hex;
    garner.push({ namn, kod: kod === namn ? "" : kod, hex });
  }
  return { garner, utan };
}

type Rad = { id: string; version: number; namn: string; data: Omit<Paket, "id" | "version" | "namn"> };
const paket = (r: Rad): Paket => ({ id: r.id, version: Number(r.version), namn: r.namn, ...r.data });

/** Bolagets färgpaket i sin senaste version, utan de borttagna. */
export async function bolagetsPaket(companyId: string, db?: Db): Promise<Paket[]> {
  const rader = await query<Rad & { borttagen: boolean }>("SELECT DISTINCT ON (id) id, version, namn, data, borttagen FROM garnpaket WHERE company_id = $1 ORDER BY id, version DESC", [companyId], db);
  return rader.filter((r) => !r.borttagen).map(paket).sort((a, b) => a.namn.localeCompare(b.namn, "sv"));
}

const versioner = new Map<string, Promise<Paket | null>>();
/** Paketet i en bestämd version, också när det är ändrat eller borttaget sedan dess. En version ändras aldrig. */
export function paketversion(id: string, version: number): Promise<Paket | null> {
  const nyckel = `${id}.${version}`;
  let hit = versioner.get(nyckel);
  if (!hit) {
    hit = query<Rad>("SELECT id, version, namn, data FROM garnpaket WHERE id = $1 AND version = $2", [id, version]).then(([r]) => (r ? paket(r) : null));
    versioner.set(nyckel, hit);
    if (versioner.size > 200) versioner.delete(versioner.keys().next().value!);
    hit.then((p) => !p && versioner.delete(nyckel)).catch(() => versioner.delete(nyckel));
  }
  return hit;
}

/** Sparar ett nytt paket, eller en ny version av ett befintligt. Ger null om paketet inte är bolagets. */
export async function sparaPaket(companyId: string, p: Omit<Paket, "id" | "version">, av: string, id?: string): Promise<Paket | null> {
  const { namn, ...data } = p;
  return tx(async (db) => {
    let version = 1;
    if (id) {
      const [r] = await query<{ version: number }>("SELECT version FROM garnpaket WHERE id = $1 AND company_id = $2 ORDER BY version DESC LIMIT 1 FOR UPDATE", [id, companyId], db);
      if (!r) return null;
      version = Number(r.version) + 1;
    }
    const nytt = id ?? newId("gp");
    await query("INSERT INTO garnpaket (id, version, company_id, namn, data, satt_av) VALUES ($1, $2, $3, $4, $5, $6)", [nytt, version, companyId, namn, JSON.stringify(data), av], db);
    return { id: nytt, version, namn, ...data };
  });
}

/** Tar bort paketet ur valen. Versionerna ligger kvar för halsdukarna som redan stickas med dem. */
export async function taBortPaket(companyId: string, id: string): Promise<boolean> {
  return tx(async (db) => {
    const rader = await query("UPDATE garnpaket SET borttagen = true WHERE id = $1 AND company_id = $2 RETURNING id", [id, companyId], db);
    if (!rader.length) return false;
    await query("UPDATE halsduk_val SET paket_id = NULL WHERE company_id = $1 AND paket_id = $2", [companyId, id], db);
    return true;
  });
}

// ── Nivåerna ────────────────────────────────────────────────────────────────

export async function bolagetsNivaer(companyId: string, db?: Db): Promise<Niva[]> {
  const rader = await query<{ id: string; namn: string; data: { ingar?: string[]; paket?: string[] } }>("SELECT id, namn, data FROM halsduk_nivaer WHERE company_id = $1 ORDER BY pos, satt_at, id", [companyId], db);
  return rader.map((r) => ({ id: r.id, namn: r.namn, ingar: INGAR.filter((i) => r.data.ingar?.includes(i)), paket: r.data.paket ?? [] }));
}

export async function sparaNiva(companyId: string, n: { namn: string; ingar: readonly string[]; paket: readonly string[] }, av: string, id?: string): Promise<Niva | { fel: string } | null> {
  const namn = String(n.namn ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!namn) return { fel: "Ge nivån ett namn." };
  const egna = new Set((await bolagetsPaket(companyId)).map((p) => p.id));
  const data = { ingar: INGAR.filter((i): i is Ingar => n.ingar.includes(i)), paket: [...new Set(n.paket)].filter((p) => egna.has(p)) };
  if (!id) {
    const nytt = newId("hn");
    await query("INSERT INTO halsduk_nivaer (id, company_id, namn, data, pos, satt_av) VALUES ($1, $2, $3, $4, (SELECT coalesce(max(pos), 0) + 1 FROM halsduk_nivaer WHERE company_id = $2), $5)", [nytt, companyId, namn, JSON.stringify(data), av]);
    return { id: nytt, namn, ...data };
  }
  const rader = await query("UPDATE halsduk_nivaer SET namn = $3, data = $4, satt_av = $5, satt_at = now() WHERE id = $1 AND company_id = $2 RETURNING id", [id, companyId, namn, JSON.stringify(data), av]);
  return rader.length ? { id, namn, ...data } : null;
}

export async function taBortNiva(companyId: string, id: string): Promise<boolean> {
  return tx(async (db) => {
    const rader = await query("DELETE FROM halsduk_nivaer WHERE id = $1 AND company_id = $2 RETURNING id", [id, companyId], db);
    if (rader.length) await query("UPDATE halsduk_val SET niva_id = NULL WHERE company_id = $1 AND niva_id = $2", [companyId, id], db);
    return rader.length > 0;
  });
}

// ── Bolagets val ────────────────────────────────────────────────────────────

/** Färgpaketet och nivån som gäller för bolagets nya halsdukar. Null: inget är valt. */
export async function bolagetsVal(companyId: string): Promise<{ paket: string | null; niva: string | null }> {
  const [r] = await query<{ paket_id: string | null; niva_id: string | null }>("SELECT paket_id, niva_id FROM halsduk_val WHERE company_id = $1", [companyId]);
  return { paket: r?.paket_id ?? null, niva: r?.niva_id ?? null };
}

/** Sparar valet. Paketet ska höra till nivån när nivån har egna paket. */
export async function sattVal(companyId: string, val: { paket: string | null; niva: string | null }, av: string): Promise<{ ok: true } | { fel: string }> {
  const [paketen, nivaer] = await Promise.all([bolagetsPaket(companyId), bolagetsNivaer(companyId)]);
  const niva = val.niva ? nivaer.find((n) => n.id === val.niva) : null;
  if (val.niva && !niva) return { fel: "Nivån finns inte längre." };
  if (val.paket && !paketen.some((p) => p.id === val.paket)) return { fel: "Färgpaketet finns inte längre." };
  if (niva?.paket.length && (!val.paket || !niva.paket.includes(val.paket))) return { fel: `Välj ett färgpaket som hör till ${niva.namn}.` };
  await query(
    `INSERT INTO halsduk_val (company_id, paket_id, niva_id, satt_av) VALUES ($1, $2, $3, $4)
     ON CONFLICT (company_id) DO UPDATE SET paket_id = EXCLUDED.paket_id, niva_id = EXCLUDED.niva_id, satt_av = EXCLUDED.satt_av, satt_at = now()`,
    [companyId, val.paket, val.niva, av],
  );
  return { ok: true };
}

/**
 * Valet som en ny halsduk får i sin specifikation: bolagets, eller ett annat av bolagets paket och nivåer (`eget`).
 * Undefined när inget är valt – då stickas halsduken som förut.
 */
export async function garnvalet(companyId: string | null, eget?: { paket?: string | null; niva?: string | null }): Promise<GarnVal | undefined> {
  if (!companyId) return undefined;
  const satt = await bolagetsVal(companyId);
  const val = { paket: eget?.paket === undefined ? satt.paket : eget.paket, niva: eget?.niva === undefined ? satt.niva : eget.niva };
  if (!val.paket && !val.niva) return undefined;
  const [paketen, nivaer] = await Promise.all([val.paket ? bolagetsPaket(companyId) : [], val.niva ? bolagetsNivaer(companyId) : []]);
  const niva = nivaer.find((n) => n.id === val.niva);
  const p = paketen.find((x) => x.id === val.paket) ?? (niva?.paket.length ? (await bolagetsPaket(companyId)).find((x) => niva.paket.includes(x.id)) : undefined);
  if (!p && !niva) return undefined;
  return { ...(p ? { paket: { id: p.id, version: p.version, namn: p.namn } } : {}), ...(niva ? { niva: { id: niva.id, namn: niva.namn, ingar: niva.ingar } } : {}) };
}

/** Färgpaketet som bolagets nya halsdukar stickas i, med garnerna. Null när klubbens egna färger gäller. */
export async function valtPaket(companyId: string): Promise<Paket | null> {
  const p = (await garnvalet(companyId))?.paket;
  return p ? paketversion(p.id, p.version) : null;
}
