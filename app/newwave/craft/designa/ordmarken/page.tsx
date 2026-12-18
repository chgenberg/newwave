import type { Metadata } from "next";
import Link from "next/link";
import { WordmarkLab } from "@/components/newwave/craft/WordmarkLab";
import { Info } from "@/components/poc/craft/Info";
import { craftClub } from "@/lib/newwave/craft";
import { BARA_KLUBBFLODET } from "@/lib/poc/urval";
import { requireRole } from "@/lib/poc/auth";

export const metadata: Metadata = { title: "Craft · Wordmarks" };

/** Ett kort, ett mellanlångt och ett långt klubbnamn, så att varje mall syns i sina ytterlägen. */
const SHOWN = ["asa-if", "molndals-ibk", "hovas-billdal-if"];

export default async function CraftWordmarks({ searchParams }: { searchParams: Promise<{ flik?: string | string[] }> }) {
  await requireRole("craft", "/newwave/craft/designa/ordmarken");
  const { flik } = await searchParams;
  const clubs = SHOWN.flatMap((id) => {
    const c = craftClub(id);
    return c ? [{ id: c.id, name: c.name }] : [];
  });
  return (
    <div className="nw-page">
      <Link href={BARA_KLUBBFLODET ? "/newwave/craft/klubbkollektion" : "/newwave/craft/designa"} className="text-[13px] text-[var(--nw-muted)] hover:text-[var(--nw-ink)]">
        ← {BARA_KLUBBFLODET ? "Klubbkollektion" : "Designa"}
      </Link>
      <div className="mt-2 flex items-center gap-2.5">
        <h1 className="nw-club-heading text-[26px] leading-tight text-[var(--club)] sm:text-[30px]">Wordmarks</h1>
        <Info label="Om wordmarks">
          {BARA_KLUBBFLODET ? (
            <>
              Ett wordmark är en design som anpassar sig efter varje klubb: namnet byts mot klubbens, färgerna och märket hämtas från klubben, och långa namn krymper eller får två rader.
              <span className="mt-2 block">Ladda upp en färdig design, så läser en agent vad som är namn, text och dekor. Rätta tolkningen, finjustera i designstudion och välj sedan plagg och klubbar i klubbkollektionen.</span>
            </>
          ) : (
            <>
              Wordmarks är mallar som anpassar sig efter varje klubb: namnet delas i Namn 1 och Namn 2, färgerna och märket hämtas från klubben, och långa namn krymper eller får två rader. Ni väljer dem under Wordmarks i Designa. Granskningskön visar klubbar
              som behöver rättas, och klubbarna godkänner själva på sin förhandsvisningssida.
            </>
          )}
        </Info>
      </div>
      <WordmarkLab clubs={clubs} open={flik === "import"} enkel={BARA_KLUBBFLODET} />
    </div>
  );
}
