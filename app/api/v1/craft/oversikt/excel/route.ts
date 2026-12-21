import { behorigFran } from "@/lib/konto/atkomst";
import { arKlubbsparr } from "@/lib/konto/roller";
import { dashboard } from "@/lib/oversikt/dashboard";
import { dashboardExcel } from "@/lib/oversikt/excel";
import { isKategori, KATEGORI_NAMN } from "@/lib/oversikt/kategori";
import { isPeriodVal, period, PERIOD_NAMN } from "@/lib/oversikt/period";

export const maxDuration = 120;

const CLUB = /^[a-z0-9-]{1,80}$/;

/**
 * Dashboarden som Excel (krav 13.5), med samma period och filter som sidan. Kräver behörigheten att se rapporter.
 * Filen gäller hela bolagets försäljning, så den är spärrad för den som bara når sina egna klubbar (säljaren).
 */
export async function GET(req: Request) {
  const vem = await behorigFran(req, "rapporter");
  if (!vem) return new Response("Logga in med behörighet att se rapporter.", { status: 401 });
  if (arKlubbsparr(vem.roll)) return new Response("Översikten gäller hela bolaget. Ditt konto når bara dina klubbar.", { status: 403 });
  const q = new URL(req.url).searchParams;
  const val = isPeriodVal(q.get("period")) ? q.get("period")! : "30";
  const kategori = isKategori(q.get("kategori")) ? q.get("kategori")! : undefined;
  const klubb = CLUB.test(q.get("klubb") ?? "") ? q.get("klubb")! : undefined;
  const f = { bolag: vem.companyId, period: period(val as never), clubId: klubb, kategori: kategori as never };
  try {
    const d = await dashboard(f);
    const rubrik = [PERIOD_NAMN[val as keyof typeof PERIOD_NAMN], kategori ? KATEGORI_NAMN[kategori as keyof typeof KATEGORI_NAMN] : null, klubb].filter(Boolean).join(" · ");
    const buf = await dashboardExcel(f, d, `Next Wave · ${rubrik} · skapad ${new Date().toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" })}`);
    const namn = `oversikt-${new Date().toISOString().slice(0, 10)}.xlsx`;
    return new Response(new Uint8Array(buf), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${namn}"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    console.error("oversikt/excel", e instanceof Error ? e.message : e);
    return new Response("Kunde inte göra Excel-filen.", { status: 500 });
  }
}
