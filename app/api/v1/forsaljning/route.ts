import { z } from "zod";
import { type Anropsfel, lasInAnrop } from "@/lib/forsaljning/inlasning";
import { kallaFran } from "@/lib/forsaljning/kallor";
import { andelIhopparat, datastatus } from "@/lib/forsaljning/status";
import { granska, ordernummer, type Saljrad, tolkaDag } from "@/lib/forsaljning/tolka";
import { svenskDag } from "@/lib/oversikt/datum";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_RADER = 5000;
const MAX_BYTES = 8_000_000;
const text = z.union([z.string(), z.number()]).nullish().transform((v) => (v === null || v === undefined ? "" : String(v)));
/** I anropen skrivs decimaler med punkt. Ett kommatecken avvisas: det kan betyda tusental hos avsändaren. */
const talet = (s: string) => (/^-?\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : null);
/** Bara de här fälten läses. Skickas något mer, till exempel kundens namn, sparas det aldrig. */
const Rad = z.object({ order: text, date: text, club: text, article: text, name: text, size: text, color: text, qty: text, amount: text, vatIncluded: z.boolean().nullish(), currency: text, status: text });
const Kropp = z.object({ rows: z.array(z.unknown()).min(1).max(MAX_RADER) });

/**
 * Försäljning från ett annat system (krav U2 13.6): en extern webbshop eller ett ordersystem skickar sina rader med
 * sin egen nyckel. Samma väg som en inläst fil: samma rad räknas aldrig två gånger, och en rättad eller avbruten order
 * skickas bara igen, hel: det som inte längre står i den räknas inte. Beskrivningen finns i docs/forsaljningsdata.md.
 */
export async function POST(req: Request) {
  const kalla = await kallaFran(req);
  if (kalla instanceof Response) return kalla;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return Response.json({ error: "Anropet är för stort. Skicka färre rader i taget." }, { status: 413 });
  const v = Kropp.safeParse(await req.json().catch(() => null));
  if (!v.success) return Response.json({ error: `Skicka { "rows": [...] } med 1–${MAX_RADER} rader.` }, { status: 400 });
  const idag = svenskDag(new Date());
  const [rader, fel]: [Saljrad[], Anropsfel[]] = [[], []];
  v.data.rows.forEach((x, i) => {
    const p = Rad.safeParse(x);
    if (!p.success) return void fel.push({ rad: i + 1, text: "raden går inte att läsa", ordernr: ordernummer(text.safeParse((x as { order?: unknown } | null)?.order).data ?? "") });
    const r = p.data;
    const s = granska(
      i + 1,
      { datum: r.date, dag: tolkaDag(r.date), ordernr: r.order, klubb: r.club, artikel: r.article || r.name, titel: r.name, storlek: r.size, farg: r.color, antal: talet(r.qty), belopp: talet(r.amount), harBelopp: Boolean(r.amount), status: r.status, valuta: r.currency },
      { per: "rad", moms: r.vatIncluded === true },
      idag,
    );
    if ("text" in s) fel.push({ ...s, ordernr: ordernummer(r.order) });
    else rader.push(s);
  });
  try {
    const r = await lasInAnrop(kalla, rader, fel);
    return Response.json(
      {
        received: v.data.rows.length,
        new: r.nya,
        updated: r.uppdaterade,
        unchanged: r.oforandrade,
        removed: r.borttagna,
        alreadyInNextWave: r.redan,
        rejected: fel.slice(0, 200).map((f) => ({ row: f.rad, error: f.text })),
        rejectedCount: fel.length,
        unmatched: { club: r.utanKlubb, article: r.utanArtikel },
      },
      { status: rader.length ? 200 : 422 },
    );
  } catch (e) {
    console.error("forsaljning", kalla.id, e instanceof Error ? e.message : e);
    return Response.json({ error: "Raderna gick inte att spara. Skicka dem igen." }, { status: 500 });
  }
}

/** Läget för bolagets inlästa data: senast uppdaterad, antal rader och hur stor del som är ihopparad. */
export async function GET(req: Request) {
  const kalla = await kallaFran(req);
  if (kalla instanceof Response) return kalla;
  const s = await datastatus(kalla.companyId);
  return Response.json({ source: kalla.namn, lastReceived: kalla.senastAt, lastUpdated: s.senast, rows: s.rader, matchedPercent: andelIhopparat(s) });
}
