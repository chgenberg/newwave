import type { Metadata } from "next";
import { WordmarkLab } from "@/components/newwave/craft/WordmarkLab";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { aktivtBolag } from "@/lib/konto/bolag";
import { craftClub } from "@/lib/newwave/craft";
import { hasOpenAIKey } from "@/lib/openai";
import { BARA_KLUBBFLODET } from "@/lib/poc/urval";
import { requireRole } from "@/lib/poc/auth";

export const metadata: Metadata = { title: "Craft · Wordmarks" };

/** Ett kort, ett mellanlångt och ett långt klubbnamn, så att varje mall syns i sina ytterlägen. */
const SHOWN = ["asa-if", "molndals-ibk", "hovas-billdal-if"];

export default async function CraftWordmarks({ searchParams }: { searchParams: Promise<{ flik?: string | string[] }> }) {
  await requireRole("craft", "/newwave/craft/designa/ordmarken");
  const [{ flik }, bolag] = await Promise.all([searchParams, aktivtBolag("/newwave/craft/designa/ordmarken")]);
  const clubs = SHOWN.flatMap((id) => {
    const c = craftClub(id);
    return c ? [{ id: c.id, name: c.name }] : [];
  });
  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Wordmarks" />
      <WordmarkLab clubs={clubs} open={flik === "import"} enkel={BARA_KLUBBFLODET} ai={{ lasning: hasOpenAIKey("lasning", bolag), wordmark: hasOpenAIKey("wordmark", bolag) }} />
    </div>
  );
}
