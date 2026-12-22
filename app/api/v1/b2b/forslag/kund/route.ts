import { insynFor } from "@/lib/b2b/insyn";
import { skapaNyKund } from "@/lib/forslag/nykund";
import { isKundtyp } from "@/lib/forslag/typer";
import { kravFran } from "@/lib/konto/atkomst";
import { MAX_MARKE, RATT_KRAVS } from "@/lib/register/marke";
import { isLand } from "@/lib/register/typer";
import { SALJER } from "@/lib/salj/atkomst";

export const maxDuration = 120;

/**
 * En ny kund till ett förslag (krav 14.3): formulär med `namn`, `typ`, `land`, `farger` och, om det finns, märket i
 * `fil` med `ratt=1`. Kunden hör till den som lägger in den och dess företag, och finns inte i klubbregistret.
 */
export async function POST(req: Request) {
  const v = await kravFran(req, SALJER, "Du har inte rätt att göra förslag.");
  if (v instanceof Response) return v;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_MARKE + 100_000) return Response.json({ error: "Märket är för stort (högst 10 MB)." }, { status: 413 });
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Skriv kundens namn." }, { status: 400 });
  const t = (k: string) => (typeof form.get(k) === "string" ? String(form.get(k)) : "");
  const [typ, land, fil] = [t("typ"), t("land") || "SE", form.get("fil")];
  if (!isKundtyp(typ) || !isLand(land)) return Response.json({ error: "Okänt val." }, { status: 400 });
  const marke = fil instanceof File && fil.size ? fil : null;
  if (marke && t("ratt") !== "1") return Response.json({ error: RATT_KRAVS }, { status: 400 });
  try {
    const kund = await skapaNyKund({
      companyId: v.companyId,
      typ,
      land,
      namn: t("namn"),
      farger: form.getAll("farger").filter((f): f is string => typeof f === "string").slice(0, 4),
      marke: marke ? { bytes: Buffer.from(await marke.arrayBuffer()), typ: marke.type, ratt: true } : null,
      skapadAv: v.userId,
      kundId: (await insynFor(v))?.kundId ?? null,
    });
    return "fel" in kund ? Response.json({ error: kund.fel }, { status: 422 }) : Response.json({ id: kund.id }, { status: 201 });
  } catch (e) {
    console.error("forslag/kund", e instanceof Error ? e.message : e);
    return Response.json({ error: "Kunden gick inte att spara. Försök igen." }, { status: 500 });
  }
}
