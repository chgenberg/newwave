import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { type Db, query, tx } from "@/lib/poc/db";
import { type EgenProdukt, type EgenProduktData, FORMER, formerFor, INBYGGDA_KATEGORIER, isTeknik, MOTIV, type Produktkategori, type Regel, REGELFORSLAG, REGELTEKNIKER, stickas, type Teknik, TEKNIK_NAMN, TEKNIKER, VY_NAMN, VYER, YTA_ID } from "./typer";

/**
 * Bolagens egna produkter i databasen, och läget i minnet. Katalogen (lib/poc/catalog.ts) är synkron, så produkterna,
 * deras versioner, kategorierna och reglerna hålls här: de läses när servern startar (instrumentation.ts), efter varje
 * ändring och sedan högst en gång i minuten.
 */

const TTL = 60_000;
export const EGEN_PREFIX = "egen-";
const BAS_ID = /^egen-([a-z0-9]+)\.(\d+)$/;
export const isEgenBase = (p: { id: string }) => p.id.startsWith(EGEN_PREFIX);
export const egenBasId = (p: Pick<EgenProdukt, "id" | "version">) => `${EGEN_PREFIX}${p.id}.${p.version}`;
export const lasBasId = (id: string) => {
  const m = BAS_ID.exec(id);
  return m ? { id: m[1], version: Number(m[2]) } : null;
};

export type Regelrad = { companyId: string; kategori: string; teknik: Teknik; data: Regel; bekraftadAv?: string; bekraftadAt?: string };
type Lage = { produkter: EgenProdukt[]; versioner: Map<string, EgenProduktData>; kategorier: (Produktkategori & { companyId: string })[]; regler: Regelrad[]; stamp: string; at: number };

const TOMT: Lage = { produkter: [], versioner: new Map(), kategorier: [], regler: [], stamp: "", at: 0 };
const g = globalThis as unknown as { egnaProdukter?: Lage; egnaLaddar?: Promise<void> };

/** Läget som det senast lästes. Är det gammalt läses det om i bakgrunden. */
export function egnaLage(): Lage {
  if (process.env.DATABASE_URL && (!g.egnaProdukter || Date.now() - g.egnaProdukter.at > TTL)) void laddaEgna().catch(() => {});
  return g.egnaProdukter ?? TOMT;
}
/** Ändras när en egen produkt, en kategori eller en regel ändras, så att katalogens cache byggs om. */
export const egnaStamp = () => egnaLage().stamp;

type Rad = { id: string; company_id: string; sku: string; data: EgenProduktData; version: number; dold: boolean; andrad_at: Date };
const tillProdukt = (r: Rad): EgenProdukt => ({ id: r.id, companyId: r.company_id, sku: r.sku, version: Number(r.version), dold: r.dold, data: r.data, andradAt: new Date(r.andrad_at).toISOString() });

export async function laddaEgna(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  g.egnaLaddar ??= (async () => {
    try {
      const [produkter, versioner, kategorier, regler] = await Promise.all([
        query<Rad>("SELECT id, company_id, sku, data, version, dold, andrad_at FROM egna_produkter ORDER BY skapad_at, id"),
        query<{ produkt_id: string; version: number; data: EgenProduktData }>("SELECT produkt_id, version, data FROM egna_produkt_versioner"),
        query<{ id: string; company_id: string; namn: string; grupp: string; tekniker: string[] }>("SELECT id, company_id, namn, grupp, tekniker FROM produktkategorier ORDER BY namn"),
        query<{ company_id: string; kategori: string; teknik: string; data: Regel; bekraftad_av: string | null; bekraftad_at: Date | null }>("SELECT company_id, kategori, teknik, data, bekraftad_av, bekraftad_at FROM teknikregler"),
      ]);
      const lage = {
        produkter: produkter.map(tillProdukt),
        versioner: new Map(versioner.map((v) => [`${v.produkt_id}.${v.version}`, v.data])),
        kategorier: kategorier.map((k) => ({ id: k.id, companyId: k.company_id, namn: k.namn, grupp: k.grupp as Produktkategori["grupp"], tekniker: k.tekniker.filter(isTeknik), egen: true })),
        regler: regler.flatMap((r) => (isTeknik(r.teknik) ? [{ companyId: r.company_id, kategori: r.kategori, teknik: r.teknik, data: teknikensRegel(r.teknik, { ...REGELFORSLAG[r.teknik], ...r.data }), ...(r.bekraftad_av ? { bekraftadAv: r.bekraftad_av } : {}), ...(r.bekraftad_at ? { bekraftadAt: new Date(r.bekraftad_at).toISOString() } : {}) }] : [])),
      };
      const stamp = lage.produkter.length || lage.kategorier.length || lage.regler.length ? createHash("sha256").update(JSON.stringify([lage.produkter, [...lage.versioner.keys()].sort(), lage.kategorier, lage.regler])).digest("hex").slice(0, 16) : "";
      g.egnaProdukter = { ...lage, stamp, at: Date.now() };
    } finally {
      g.egnaLaddar = undefined;
    }
  })();
  return g.egnaLaddar;
}
/** Läser om efter en ändring i den här processen; en läsning som redan är igång kan ha börjat före ändringen. */
async function laddaOm(): Promise<void> {
  await g.egnaLaddar?.catch(() => {});
  await laddaEgna();
}

// ── Kategorierna ────────────────────────────────────────────────────────────

/** Bolagets kategorier: de inbyggda och dem administratören lagt till. */
export const kategorierFor = (companyId: string): Produktkategori[] => [...INBYGGDA_KATEGORIER, ...egnaLage().kategorier.filter((k) => k.companyId === companyId)];
export const kategoriAv = (companyId: string, id: string): Produktkategori | undefined => kategorierFor(companyId).find((k) => k.id === id);

export type Fel = { fel: string };
const forsta = (e: z.ZodError) => e.issues[0]?.message ?? "Något av fälten är fel.";

export const KategoriSchema = z.object({
  namn: z.string().trim().min(2, "Kategorin behöver ett namn.").max(40, "Namnet är för långt."),
  grupp: z.enum(["textil", "kepsar", "mossor", "halsdukar", "hardvaror", "ovrigt"], "Välj var kategorin visas i översikten."),
  tekniker: z.array(z.enum(REGELTEKNIKER as [Teknik, ...Teknik[]])).min(1, "Välj minst en teknik."),
});

export async function laggKategori(companyId: string, indata: unknown, vem: string): Promise<Produktkategori | Fel> {
  const d = KategoriSchema.safeParse(indata);
  if (!d.success) return { fel: forsta(d.error) };
  const finns = kategorierFor(companyId).some((k) => k.namn.toLocaleLowerCase("sv") === d.data.namn.toLocaleLowerCase("sv"));
  if (finns) return { fel: `Kategorin ${d.data.namn} finns redan.` };
  const id = `k${randomBytes(5).toString("hex")}`;
  const rad = await query("INSERT INTO produktkategorier (id, company_id, namn, grupp, tekniker, skapad_av) VALUES ($1, $2, $3, $4, $5::jsonb, $6) ON CONFLICT DO NOTHING RETURNING id", [id, companyId, d.data.namn, d.data.grupp, JSON.stringify([...new Set(d.data.tekniker)]), vem]);
  if (!rad.length) return { fel: `Kategorin ${d.data.namn} finns redan.` };
  await laddaOm();
  return { id, egen: true, ...d.data };
}

/** Tar bort en egen kategori. Används den av en produkt står den kvar. */
export async function taBortKategori(companyId: string, id: string): Promise<{ ok: true } | Fel> {
  const [i] = await query<{ namn: string }>("SELECT data->>'namn' AS namn FROM egna_produkter WHERE company_id = $1 AND data->>'kategori' = $2 LIMIT 1", [companyId, id]);
  if (i) return { fel: `Kategorin används av ${i.namn}.` };
  await query("DELETE FROM produktkategorier WHERE company_id = $1 AND id = $2", [companyId, id]);
  await query("DELETE FROM teknikregler WHERE company_id = $1 AND kategori = $2", [companyId, id]);
  await laddaOm();
  return { ok: true };
}

// ── Reglerna ────────────────────────────────────────────────────────────────

/**
 * Det tekniken själv kräver, vad som än står i fälten: en gravyr har ingen färg att välja, och en enda färg är samma sak
 * som enfärgat.
 */
export const teknikensRegel = (teknik: Teknik, r: Regel): Regel => (teknik === "gravyr" || r.enfargat || r.maxFarger === 1 ? { ...r, enfargat: true, maxFarger: 1 } : r);

/** Regeln som gäller: kategorins egen, annars teknikens för bolaget, annars vårt förslag. */
export function regelFor(companyId: string, kategori: string, teknik: Teknik): Regel {
  const mina = egnaLage().regler.filter((r) => r.companyId === companyId && r.teknik === teknik);
  return mina.find((r) => r.kategori === kategori)?.data ?? mina.find((r) => r.kategori === "")?.data ?? REGELFORSLAG[teknik];
}
export const reglerFor = (companyId: string): Regelrad[] => egnaLage().regler.filter((r) => r.companyId === companyId);

const mm = (vad: string, max: number) => z.number(`${vad} ska vara ett tal.`).min(0, `${vad} kan inte vara mindre än 0.`).max(max, `${vad} är för stort.`);
export const RegelSchema = z.object({
  minLinjeMm: mm("Minsta linjen", 50),
  minTextMm: mm("Minsta texthöjden", 200),
  maxFarger: z.number("Antalet färger ska vara ett heltal.").int("Antalet färger ska vara ett heltal.").min(0).max(64, "Högst 64 färger."),
  enfargat: z.boolean(),
  maxBreddMm: mm("Högsta bredden", 2000).min(5, "Högsta bredden är för liten."),
  maxHojdMm: mm("Högsta höjden", 2000).min(5, "Högsta höjden är för liten."),
});

/** Sparar en tekniks regel, för alla kategorier ('') eller en. `bekraftad`: New Wave har bekräftat värdena. */
export async function sparaRegel(companyId: string, kategori: string, teknik: string, indata: unknown, bekraftad: boolean, vem: string): Promise<{ ok: true } | Fel> {
  if (!(REGELTEKNIKER as string[]).includes(teknik)) return { fel: "Okänd teknik." };
  if (kategori && !kategoriAv(companyId, kategori)) return { fel: "Kategorin finns inte." };
  const d = RegelSchema.safeParse(indata);
  if (!d.success) return { fel: forsta(d.error) };
  const data = teknikensRegel(teknik as Teknik, d.data);
  // Ett vävt emblem är alltid en lapp (lib/egna/typer.ts, `formerFor`): bottnen och kanten är två färger.
  if (teknik === "vavt" && data.enfargat) return { fel: "Ett vävt emblem behöver minst två färger: bottnen och kanten." };
  await query(
    `INSERT INTO teknikregler (company_id, kategori, teknik, data, bekraftad_av, bekraftad_at, andrad_av, andrad_at)
     VALUES ($1, $2, $3, $4::jsonb, CASE WHEN $5::boolean THEN $6 END, CASE WHEN $5::boolean THEN now() END, $6, now())
     ON CONFLICT (company_id, kategori, teknik) DO UPDATE SET data = EXCLUDED.data, bekraftad_av = EXCLUDED.bekraftad_av,
       bekraftad_at = EXCLUDED.bekraftad_at, andrad_av = EXCLUDED.andrad_av, andrad_at = now()`,
    [companyId, kategori, teknik, JSON.stringify(data), bekraftad, vem],
  );
  await laddaOm();
  return { ok: true };
}

/** Tillbaka till vårt förslag (eller, för en kategori, till teknikens regel). */
export async function aterstallRegel(companyId: string, kategori: string, teknik: string): Promise<void> {
  await query("DELETE FROM teknikregler WHERE company_id = $1 AND kategori = $2 AND teknik = $3", [companyId, kategori, teknik]);
  await laddaOm();
}

// ── Produkterna ─────────────────────────────────────────────────────────────

const SKU = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const andel = z.number().min(0).max(1);
const FOTO_ID = /^[0-9a-f]{32}$/;
const Foto = z.object({ id: z.string().regex(FOTO_ID), ruta: z.object({ x: andel, y: andel, w: andel, h: andel }) });
const ProduktSchema = z.object({
  namn: z.string().trim().min(2, "Produkten behöver ett namn.").max(80, "Namnet är längre än 80 tecken."),
  kategori: z.string().min(1, "Välj en kategori.").max(40),
  prisKr: z.number("Priset ska vara hela kronor.").int("Priset ska vara hela kronor.").positive("Priset ska vara större än 0.").max(100_000, "Priset är orimligt högt.").optional(),
  storlekar: z.array(z.string().trim().min(1).max(20, "En storlek är längre än 20 tecken.")).min(1, "Ange minst en storlek, t.ex. One size.").max(30, "Fler än 30 storlekar."),
  farger: z
    .array(z.object({ namn: z.string().trim().min(1, "En färg saknar namn.").max(40, "Ett färgnamn är för långt."), hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Färgkoden ska vara #RRGGBB."), foton: z.object({ fram: Foto.optional(), bak: Foto.optional(), sida: Foto.optional() }) }))
    .max(20, "Fler än 20 färger."),
  ytor: z
    .array(
      z.object({
        id: z.string().regex(YTA_ID),
        namn: z.string().trim().min(1, "En yta saknar namn.").max(30, "Ytans namn är för långt."),
        vy: z.enum(VYER),
        x: andel,
        y: andel,
        w: z.number().min(0.01, "En yta är för liten på fotot.").max(1),
        h: z.number().min(0.01, "En yta är för liten på fotot.").max(1),
        breddMm: z.number("Ange ytans bredd i mm.").min(5, "Ytans bredd är minst 5 mm.").max(2000, "Ytans bredd är högst 2 000 mm."),
        hojdMm: z.number("Ange ytans höjd i mm.").min(5, "Ytans höjd är minst 5 mm.").max(2000, "Ytans höjd är högst 2 000 mm."),
        teknik: z.enum(TEKNIKER),
        motiv: z.enum(MOTIV),
        form: z.enum(FORMER),
        rundad: z.boolean().optional(),
      }),
    )
    .max(6, "Högst sex ytor."),
});

/** Kontrollerar produkten: fälten, och att kategorin, teknikerna, fotona och ytorna hör ihop. */
async function kontrollera(companyId: string, indata: unknown, db: Db): Promise<{ data: EgenProduktData } | Fel> {
  const p = ProduktSchema.safeParse(indata);
  if (!p.success) return { fel: forsta(p.error) };
  const d = p.data;
  const kat = kategoriAv(companyId, d.kategori);
  if (!kat) return { fel: "Kategorin finns inte." };
  const storlekar = [...new Set(d.storlekar)];
  const bas = { namn: d.namn, kategori: d.kategori, ...(d.prisKr ? { prisKr: d.prisKr } : {}), storlekar };
  // En stickad halsduk görs av stickmotorn för varje klubb: den har inga foton, färger eller ytor.
  if (stickas(kat)) return { data: { ...bas, farger: [], ytor: [] } };
  if (!d.farger.length) return { fel: "Lägg till minst en färg med ett foto." };
  if (!d.ytor.length) return { fel: "Rita minst en yta på fotot." };
  const farger = d.farger.map((f) => ({ ...f, hex: f.hex.toUpperCase() }));
  if (new Set(farger.map((f) => f.hex)).size < farger.length) return { fel: "Två färger har samma färgkod." };
  if (new Set(d.ytor.map((y) => y.id)).size < d.ytor.length) return { fel: "Samma yta finns två gånger." };
  if (new Set(d.ytor.map((y) => y.namn.toLocaleLowerCase("sv"))).size < d.ytor.length) return { fel: "Två ytor har samma namn." };
  for (const f of farger) if (!f.foton.fram) return { fel: `Foto framifrån saknas för ${f.namn}.` };
  for (const y of d.ytor) {
    if (y.x + y.w > 1.001 || y.y + y.h > 1.001) return { fel: `Ytan ${y.namn} ligger utanför produkten.` };
    if (!kat.tekniker.includes(y.teknik)) return { fel: `${TEKNIK_NAMN[y.teknik]} går inte att välja för ${kat.namn.toLocaleLowerCase("sv")}.` };
    if (!formerFor(y.teknik).includes(y.form)) return { fel: `Ytan ${y.namn} kan inte ha den formen med ${TEKNIK_NAMN[y.teknik].toLocaleLowerCase("sv")}.` };
    const utan = farger.find((f) => !f.foton[y.vy]);
    if (utan) return { fel: `Ytan ${y.namn} behöver ett foto ${VY_NAMN[y.vy].toLocaleLowerCase("sv")} för ${utan.namn}.` };
  }
  // Fotona ska vara bolagets egna, och rutan är den som mättes när fotot laddades upp.
  const ids = [...new Set(farger.flatMap((f) => Object.values(f.foton).map((x) => x!.id)))];
  const foton = new Map((await query<{ id: string; ruta: EgenProduktData["ytor"][number] }>("SELECT id, ruta FROM egna_produkt_foton WHERE company_id = $1 AND id = ANY($2)", [companyId, ids], db)).map((r) => [r.id, r.ruta]));
  if (foton.size < ids.length) return { fel: "Ett av fotona finns inte. Ladda upp det igen." };
  return {
    data: {
      ...bas,
      farger: farger.map((f) => ({ ...f, foton: Object.fromEntries(Object.entries(f.foton).map(([vy, x]) => [vy, { id: x!.id, ruta: foton.get(x!.id)! }])) })),
      ytor: d.ytor.map(({ rundad, ...y }) => ({ ...y, breddMm: Math.round(y.breddMm * 10) / 10, hojdMm: Math.round(y.hojdMm * 10) / 10, ...(rundad ? { rundad: true } : {}) })),
    },
  };
}

/** Bolagets produkter, de senast ändrade först. */
export const egnaFor = async (companyId: string): Promise<EgenProdukt[]> => (await query<Rad>("SELECT id, company_id, sku, data, version, dold, andrad_at FROM egna_produkter WHERE company_id = $1 ORDER BY andrad_at DESC, id", [companyId])).map(tillProdukt);
export const egenProdukt = async (companyId: string, id: string): Promise<EgenProdukt | null> => {
  const [r] = await query<Rad>("SELECT id, company_id, sku, data, version, dold, andrad_at FROM egna_produkter WHERE company_id = $1 AND id = $2", [companyId, id]);
  return r ? tillProdukt(r) : null;
};

/** `upptagen`: artikelnumret finns redan i katalogen (New Waves plagg, hubben eller demoplaggen). */
export async function skapaEgen(companyId: string, sku: string, indata: unknown, vem: string, upptagen: (sku: string) => boolean): Promise<{ id: string } | Fel> {
  const nr = sku.trim();
  if (!SKU.test(nr)) return { fel: "Artikelnumret får bara ha bokstäver, siffror, punkt, bindestreck och understreck (högst 40 tecken)." };
  const lika = egnaLage().produkter.some((p) => p.sku.toLowerCase() === nr.toLowerCase());
  if (lika || upptagen(nr)) return { fel: `Artikelnumret ${nr} används redan.` };
  const id = randomBytes(6).toString("hex");
  const svar = await tx(async (db): Promise<{ id: string } | Fel> => {
    const k = await kontrollera(companyId, indata, db);
    if ("fel" in k) return k;
    const rad = await query("INSERT INTO egna_produkter (id, company_id, sku, data, skapad_av, andrad_av) VALUES ($1, $2, $3, $4::jsonb, $5, $5) ON CONFLICT DO NOTHING RETURNING id", [id, companyId, nr, JSON.stringify(k.data), vem], db);
    if (!rad.length) return { fel: `Artikelnumret ${nr} används redan.` };
    await query("INSERT INTO egna_produkt_versioner (produkt_id, version, data) VALUES ($1, 1, $2::jsonb)", [id, JSON.stringify(k.data)], db);
    return { id };
  });
  await laddaOm();
  return svar;
}

/**
 * Ändrar produkten. Ändras något blir det en ny version: klubbprodukter som redan finns pekar på sin version och står
 * still, nya får den senaste. Versioner som ingen klubbprodukt använder tas bort.
 */
export async function andraEgen(companyId: string, id: string, indata: unknown, vem: string): Promise<{ version: number } | Fel> {
  const svar = await tx(async (db): Promise<{ version: number } | Fel> => {
    const [nu] = await query<Rad>("SELECT id, company_id, sku, data, version, dold, andrad_at FROM egna_produkter WHERE company_id = $1 AND id = $2 FOR UPDATE", [companyId, id], db);
    if (!nu) return { fel: "Produkten finns inte." };
    const k = await kontrollera(companyId, indata, db);
    if ("fel" in k) return k;
    const kat = kategoriAv(companyId, k.data.kategori);
    if (stickas(kat) !== stickas(kategoriAv(companyId, nu.data.kategori))) return { fel: "En stickad halsduk kan inte bli en annan sorts produkt. Lägg in en ny." };
    const [lika] = await query<{ lika: boolean }>("SELECT data = $2::jsonb AS lika FROM egna_produkter WHERE id = $1", [id, JSON.stringify(k.data)], db);
    if (lika?.lika) return { version: Number(nu.version) };
    const version = Number(nu.version) + 1;
    await query("UPDATE egna_produkter SET data = $2::jsonb, version = $3, andrad_av = $4, andrad_at = now() WHERE id = $1", [id, JSON.stringify(k.data), version, vem], db);
    await query("INSERT INTO egna_produkt_versioner (produkt_id, version, data) VALUES ($1, $2, $3::jsonb)", [id, version, JSON.stringify(k.data)], db);
    // Klubbprodukter som skapades utan pris går inte att sälja: de får priset när det sätts. Priser som finns rörs inte.
    if (k.data.prisKr && !nu.data.prisKr) await query("UPDATE club_products SET price_sek = $2, updated_at = now() WHERE sku = $1 AND price_sek = 0 AND NOT custom_price", [nu.sku, k.data.prisKr], db);
    await query(
      `DELETE FROM egna_produkt_versioner v WHERE v.produkt_id = $1 AND v.version < $2
         AND NOT EXISTS (SELECT 1 FROM club_products c WHERE c.sku = $3 AND c.spec #>> '{product,baseId}' = $4 || v.version::text)`,
      [id, version, nu.sku, `${EGEN_PREFIX}${id}.`],
      db,
    );
    return { version };
  });
  await laddaOm();
  return svar;
}

/**
 * Döljer produkten eller visar den igen. En dold produkt säljs ingenstans: den går varken att välja i klubbkollektionen
 * eller att beställa i klubbarnas shoppar, i beställningarna eller i webbshopparna. Klubbprodukterna står kvar, så att
 * det som är beställt går att tillverka och allt är tillbaka när produkten visas igen.
 */
export async function doljEgen(companyId: string, id: string, dold: boolean, vem: string): Promise<boolean> {
  const rad = await query("UPDATE egna_produkter SET dold = $3, andrad_av = $4, andrad_at = now() WHERE company_id = $1 AND id = $2 RETURNING id", [companyId, id, dold, vem]);
  await laddaOm();
  return rad.length > 0;
}

/** Hur mycket som använder produkten: klubbprodukter (som inte är borttagna) och orderrader, i alla beställningsvägar. */
export async function anvandning(sku: string, db?: Db): Promise<{ klubbprodukter: number; ordrar: number }> {
  const [r] = await query<{ klubbprodukter: string; ordrar: string }>(
    `SELECT (SELECT count(*) FROM club_products WHERE sku = $1 AND status <> 'borttagen') AS klubbprodukter,
            (SELECT count(DISTINCT order_id) FROM order_lines WHERE sku = $1)
          + (SELECT count(DISTINCT order_id) FROM b2b_order_lines WHERE sku = $1) AS ordrar`,
    [sku],
    db,
  );
  return { klubbprodukter: Number(r.klubbprodukter), ordrar: Number(r.ordrar) };
}

/**
 * Tar bort produkten. Finns den hos klubbar eller i beställningar göms den i stället: det som är beställt ska gå att
 * tillverka. Annars tas produkten och dess versioner bort, och fotona som ingen annan produkt använder.
 */
export async function taBortEgen(companyId: string, id: string, vem: string): Promise<{ borttagen: true } | { gomd: true; klubbprodukter: number; ordrar: number } | Fel> {
  const svar = await tx(async (db) => {
    const [nu] = await query<{ sku: string }>("SELECT sku FROM egna_produkter WHERE company_id = $1 AND id = $2 FOR UPDATE", [companyId, id], db);
    if (!nu) return { fel: "Produkten finns inte." };
    const a = await anvandning(nu.sku, db);
    const [rest] = await query("SELECT 1 FROM club_products WHERE sku = $1 LIMIT 1", [nu.sku], db);
    if (a.klubbprodukter || a.ordrar || rest) {
      await query("UPDATE egna_produkter SET dold = true, andrad_av = $2, andrad_at = now() WHERE id = $1", [id, vem], db);
      return { gomd: true as const, ...a };
    }
    await query("DELETE FROM egna_produkt_versioner WHERE produkt_id = $1", [id], db);
    await query("DELETE FROM egna_produkter WHERE id = $1", [id], db);
    await query("DELETE FROM bolag_produkter WHERE sku = $1", [nu.sku], db);
    await query(`DELETE FROM egna_produkt_foton f WHERE f.company_id = $1 AND f.at < now() - interval '1 day' AND ${OANVANT}`, [companyId], db);
    return { borttagen: true as const };
  });
  await laddaOm();
  return svar;
}

/** Raderingen av allt i bolaget (lib/radering.ts): produkterna som inget längre använder när klubbprodukterna `bort` är borta. */
export async function oanvandaEgna(companyId: string, bort: string[]): Promise<string[]> {
  const rader = await query<{ id: string }>(
    `SELECT p.id FROM egna_produkter p WHERE p.company_id = $1
       AND NOT EXISTS (SELECT 1 FROM club_products c WHERE c.sku = p.sku AND NOT (c.id = ANY($2)))
       AND NOT EXISTS (SELECT 1 FROM order_lines l WHERE l.sku = p.sku) AND NOT EXISTS (SELECT 1 FROM b2b_order_lines l WHERE l.sku = p.sku)`,
    [companyId, bort],
  );
  return rader.map((r) => r.id);
}
/** Raderar produkterna med sina versioner, och fotona som inget längre använder. */
export async function raderaEgna(companyId: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await tx(async (db) => {
    await query("DELETE FROM egna_produkt_versioner WHERE produkt_id IN (SELECT id FROM egna_produkter WHERE company_id = $1 AND id = ANY($2))", [companyId, ids], db);
    await query("DELETE FROM egna_produkter WHERE company_id = $1 AND id = ANY($2)", [companyId, ids], db);
    await query(`DELETE FROM egna_produkt_foton f WHERE f.company_id = $1 AND ${OANVANT}`, [companyId], db);
  });
  await laddaOm();
}

/** Fotot används inte av någon version av bolagets produkter. */
const OANVANT = "NOT EXISTS (SELECT 1 FROM egna_produkt_versioner v WHERE position(f.id in v.data::text) > 0)";

/** Produktens data i en version, eller undefined om den inte finns i minnet. */
export const versionsdata = (id: string, version: number): EgenProduktData | undefined => egnaLage().versioner.get(`${id}.${version}`);

/** Produkten är en egen produkt som bolaget har dolt (`doljEgen`). */
export const doldEgen = (sku: string): boolean => egenMedSku(sku)?.dold === true;
/** Bolagets dolda produkter, för frågor i databasen. */
export const doldaEgna = (companyId: string): string[] => egnaLage().produkter.filter((p) => p.companyId === companyId && p.dold).map((p) => p.sku);

/** Artikelnumren som hör till andra bolag än `companyId`: de får varken väljas eller publiceras där. */
export const andrasEgna = (companyId: string): string[] => egnaLage().produkter.filter((p) => p.companyId !== companyId).map((p) => p.sku);

/** Var produkten ligger i översikten: gruppen som dess kategori hör till. Undefined för allt som inte är en egen produkt. */
export function egenGrupp(sku: string): Produktkategori["grupp"] | undefined {
  const p = egenMedSku(sku);
  return p && kategoriAv(p.companyId, p.data.kategori)?.grupp;
}

/** Produkten med artikelnumret. */
export const egenMedSku = (sku: string): EgenProdukt | undefined => egnaLage().produkter.find((p) => p.sku === sku);
