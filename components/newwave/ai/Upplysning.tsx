import { aiKontakt, type AnmalanSida } from "@/lib/ai/bolag";
import { Anmalan } from "./Anmalan";

/** Upplysningen om AI längst ner på sidorna klubbar och kunder ser, med adressen för frågor och vägen att anmäla fel. */
export async function Upplysning({ sida, nyckel, bolag, epost }: { sida: AnmalanSida; nyckel?: string; bolag: string | null; epost?: string }) {
  const kontakt = await aiKontakt(bolag);
  return (
    <footer className="m-dam flex flex-wrap items-center gap-x-4 gap-y-1 pt-6">
      <span>En del bilder, texter och mönster är gjorda med AI. AI-bilderna är märkta.</span>
      <Anmalan sida={sida} nyckel={nyckel} epost={epost} />
      {kontakt ? (
        <a href={`mailto:${kontakt}`} className="m-lank underline">
          {kontakt}
        </a>
      ) : null}
    </footer>
  );
}
