import { logga, SYSTEMET, type Vem } from "@/lib/handelser/logg";
import { SITE } from "@/lib/newwave/site";
import { type ContentDraft, createDrafts, DRAFTS_MAX_CLUBS, fotoNyckel, koUtkast, listDrafts, materialKlubb, type PhotoKind, taBortFoto, utkastFraga, utkastVara, varorAvtryck } from "./content";
import { identitetAv } from "./identitet";
import { aiStamplar, type Stamplar } from "./stampel";
import { designensBolag } from "./store";

/**
 * Material som blivit gammalt (krav 8.4): produkten, priset, klubbens namn, färger eller märke har ändrats sedan
 * materialet gjordes. Räknas ut när det visas, ur produkterna och registret som de är nu; inget schema behövs. "Gör
 * om" (`gorOmMaterial`) gör utkastet på nytt ur dagens produkter och tar bort AI-bilderna som visar det gamla – kön gör
 * nya när AI är på. Det som är ändrat för hand står kvar om man inte väljer nya texter.
 */

export type Gammalt = {
  /** Varför, i korta ord för den som läser. Tomt = materialet är som det ska. */
  skal: string[];
  /** Klubben har produkter kvar i designen, så att det går att göra om. */
  gar: boolean;
  /** AI-bilderna som visar det gamla. */
  aiBilder: { kind: PhotoKind; clubProductId: string }[];
  /** Texterna är skrivna för hand eller med AI, för produkter eller priser som inte gäller längre. */
  texter: boolean;
};

type Vara = { id: string; sku: string; clubId: string; title: string; priceSek: number; priceEur?: number; mockupUrl: string };

/** Varorna som klubbarna har nu i designerna, per design och klubb. */
async function varorNu(drafts: ContentDraft[]): Promise<Map<string, Vara[]>> {
  const rader = await utkastFraga("SELECT id, design_id, club_id, sku, title, price_sek, price_eur, mockup_url FROM club_products WHERE status = 'publicerad' AND design_id = ANY($1::text[]) AND club_id = ANY($2::text[])", [
    [...new Set(drafts.map((d) => d.designId))],
    [...new Set(drafts.map((d) => d.clubId))],
  ]);
  const ut = new Map<string, Vara[]>();
  for (const r of rader) {
    const k = `${r.design_id}:${r.club_id}`;
    ut.set(k, [...(ut.get(k) ?? []), { id: r.id as string, sku: r.sku as string, clubId: r.club_id as string, title: r.title as string, priceSek: Number(r.price_sek), ...(r.price_eur != null ? { priceEur: Number(r.price_eur) } : {}), mockupUrl: r.mockup_url as string }]);
  }
  return ut;
}

/** Läget för varje utkast. `lasta`: stämplarna när de redan är räknade, så att AI-bilderna inte läses en gång till. */
export async function gammalt(drafts: ContentDraft[], lasta?: Map<string, Pick<Stamplar, "bilder">>): Promise<Map<string, Gammalt>> {
  if (!drafts.length) return new Map();
  const [varor, s] = await Promise.all([varorNu(drafts), lasta ?? aiStamplar(drafts)]);
  const ut = new Map<string, Gammalt>();
  await Promise.all(
    drafts.map(async (d) => {
      const klubb = await materialKlubb(d);
      // Som i utkastet: på klubbens språk och i dess valuta, annars skulle en tysk klubbs material alltid se gammalt ut.
      const nu = (varor.get(`${d.designId}:${d.clubId}`) ?? []).map((v) => ({ ...utkastVara(v, klubb), clubId: v.clubId }));
      const har = new Map(d.products.map((p) => [p.id, p]));
      const samma = nu.flatMap((v) => (har.has(v.id) ? [[har.get(v.id)!, v] as const] : []));
      const skal: string[] = [];
      if (!nu.length) skal.push("Produkterna är borttagna");
      else {
        if (nu.some((v) => !har.has(v.id))) skal.push("Nya produkter");
        if (samma.length < d.products.length) skal.push("En produkt är borttagen");
        if (samma.some(([p, v]) => p.priceSek !== v.priceSek)) skal.push("Priset är ändrat");
        if (samma.some(([p, v]) => p.title !== v.title)) skal.push("Produktens namn är ändrat");
        if (samma.some(([p, v]) => p.mockupUrl !== v.mockupUrl)) skal.push("Produktbilden är ändrad");
      }
      let nyIdentitet = false;
      /** Det texterna nämner: vilka produkter, vad de heter och kostar, och klubbens namn. */
      let nyaVaror = nu.length !== samma.length || d.products.length !== samma.length || samma.some(([p, v]) => p.priceSek !== v.priceSek || p.title !== v.title);
      if (d.identitet) {
        const i = await identitetAv(klubb);
        if (i.namn !== d.identitet.namn) {
          skal.push("Klubbens namn är ändrat");
          nyaVaror = true;
        }
        if (JSON.stringify(i.farger) !== JSON.stringify(d.identitet.farger)) skal.push("Klubbens färger är ändrade");
        if (i.marke !== d.identitet.marke) skal.push("Klubbmärket är ändrat");
        nyIdentitet = JSON.stringify(i) !== JSON.stringify({ namn: d.identitet.namn, farger: d.identitet.farger, marke: d.identitet.marke });
      } else if (klubb.name !== d.clubName) {
        // Utkast från innan identiteten sparades: namnet står på utkastet.
        skal.push("Klubbens namn är ändrat");
        nyaVaror = true;
        nyIdentitet = true;
      }
      const vara = new Map(nu.map((v) => [v.id, v]));
      const aiBilder = (s.get(d.id)?.bilder ?? [])
        .filter((b) => nyIdentitet || !vara.has(b.produkt.id) || (b.nyckel !== null && b.nyckel !== fotoNyckel(b.kind, vara.get(b.produkt.id)!)))
        .map((b) => ({ kind: b.kind, clubProductId: b.produkt.id }));
      if (aiBilder.length && !skal.length) skal.push("AI-bilden visar den gamla produkten");
      // Texter som skrivits för hand eller med AI står kvar när materialet görs om: de blir gamla när varorna i dem ändras.
      const skrivna = d.forHand?.texter ? d.forHand.varor : d.ai?.varor;
      const texter = Boolean((d.forHand?.texter || d.ai) && (nyaVaror || (skrivna && skrivna !== varorAvtryck(d))));
      if (texter && !skal.length) skal.push("Texterna är skrivna för de gamla produkterna");
      ut.set(d.id, { skal, gar: nu.length > 0, aiBilder, texter });
    }),
  );
  return ut;
}

/** Gör om utkasten som blivit gamla, med dagens produkter och klubb och samma säsong. Ger hur många som gjordes om. */
export async function gorOmMaterial(drafts: ContentDraft[], opts: { origin: string; nyaTexter: boolean; vem: Vem; companyId: string }): Promise<{ gjorda: number; aiBilder: number }> {
  const lage = await gammalt(drafts);
  const valda = drafts.filter((d) => lage.get(d.id)!.skal.length && lage.get(d.id)!.gar);
  if (opts.nyaTexter && valda.length) await utkastFraga("UPDATE poc_content_drafts SET ai = NULL, for_hand = CASE WHEN for_hand->>'mejl' = 'true' THEN for_hand - 'texter' - 'varor' END WHERE id = ANY($1::text[])", [valda.map((d) => d.id)]);
  const grupper = new Map<string, ContentDraft[]>();
  for (const d of valda) {
    const k = JSON.stringify([d.designId, d.season]);
    grupper.set(k, [...(grupper.get(k) ?? []), d]);
  }
  let gjorda = 0;
  for (const g of grupper.values())
    for (let i = 0; i < g.length; i += DRAFTS_MAX_CLUBS)
      gjorda += (await createDrafts(g[0].designId, g.slice(i, i + DRAFTS_MAX_CLUBS).map((d) => d.clubId), { origin: opts.origin, season: g[0].season })).drafts;
  // Först när materialet är omgjort: går det inte att göra om står AI-bilderna kvar.
  let aiBilder = 0;
  for (const d of valda) for (const b of lage.get(d.id)!.aiBilder) if (await taBortFoto(b.kind, b.clubProductId)) aiBilder++;
  // Texterna som behölls gäller nu för dagens produkter: den som valde det har läst dem.
  if (!opts.nyaTexter && valda.length)
    for (const d of valda.filter((x) => x.forHand?.texter || x.ai)) {
      const [r] = await utkastFraga("SELECT club_name, products FROM poc_content_drafts WHERE id = $1", [d.id]);
      const varor = varorAvtryck({ clubName: r.club_name as string, products: r.products as ContentDraft["products"] });
      await utkastFraga("UPDATE poc_content_drafts SET for_hand = CASE WHEN for_hand->>'texter' = 'true' THEN for_hand || jsonb_build_object('varor', $2::text) ELSE for_hand END, ai = CASE WHEN ai IS NOT NULL THEN ai || jsonb_build_object('varor', $2::text) END WHERE id = $1", [d.id, varor]);
    }
  for (const d of valda) await logga({ handelse: "material_gjort_om", vem: opts.vem, companyId: opts.companyId, designId: d.designId, clubId: d.clubId, detalj: { utkast: d.id, skal: lage.get(d.id)!.skal, nyaTexter: opts.nyaTexter } });
  return { gjorda, aiBilder };
}

// ── Av sig själv ────────────────────────────────────────────────────────────

/**
 * Med `MATERIAL_AUTO=1` görs gammalt material om av sig självt (krav 8.3): när en produkt lagts till, tagits bort,
 * bytt pris eller fått trycket justerat, och när klubbens namn, färger eller märke ändrats. Utan den visas det som
 * gammalt, och en person trycker "Gör om" – som förut. Bara utkast som inte är skickade, och aldrig dem vars texter är
 * skrivna för hand eller med AI för de gamla produkterna: där väljer en person. Det som ändras tappar sitt
 * godkännande, så inget når klubben osett.
 */
export const materialAuto = () => process.env.MATERIAL_AUTO === "1";

const AUTO_VARJE_MS = 10 * 60_000;
const AUTO_OMGANG = 200;
const auto = globalThis as unknown as { pocAutoNar?: number; pocAutoGar?: boolean; pocAutoFast?: Set<string> };

/** Ett varv: gör om det som blivit gammalt, högst var tionde minut. Null när det är avstängt, redan går eller nyss gjordes. */
export async function korGammaltKo(opts: { origin?: string; nu?: boolean } = {}): Promise<number | null> {
  if (!materialAuto() || auto.pocAutoGar || (!opts.nu && Date.now() - (auto.pocAutoNar ?? 0) < AUTO_VARJE_MS)) return null;
  auto.pocAutoGar = true;
  auto.pocAutoNar = Date.now();
  // Utkast som är gamla också efter att de gjorts om provas inte igen förrän servern startas om.
  const fast = (auto.pocAutoFast ??= new Set());
  let gjorda = 0;
  try {
    const ids = (await koUtkast(0)).map((d) => d.id).filter((id) => !fast.has(id));
    const las = async (vilka: string[]) => {
      const drafts = await listDrafts({ ids: vilka, status: "utkast", bolag: null, limit: AUTO_OMGANG });
      const lage = await gammalt(drafts);
      return drafts.filter((d) => lage.get(d.id)!.skal.length && lage.get(d.id)!.gar && !lage.get(d.id)!.texter);
    };
    for (let i = 0; i < ids.length; i += AUTO_OMGANG) {
      const per = new Map<string, ContentDraft[]>();
      for (const d of await las(ids.slice(i, i + AUTO_OMGANG))) per.set(d.designId, [...(per.get(d.designId) ?? []), d]);
      for (const [designId, drafts] of per) {
        const bolag = await designensBolag(designId);
        if (!bolag) continue;
        gjorda += (await gorOmMaterial(drafts, { origin: opts.origin ?? SITE, nyaTexter: false, vem: SYSTEMET, companyId: bolag })).gjorda;
        for (const d of await las(drafts.map((x) => x.id))) fast.add(d.id);
      }
    }
    if (gjorda || fast.size) console.log(`poc/gammalt: ${gjorda} klubbars material omgjort${fast.size ? `, ${fast.size} går inte att göra om` : ""}`);
    return gjorda;
  } finally {
    auto.pocAutoGar = false;
  }
}
