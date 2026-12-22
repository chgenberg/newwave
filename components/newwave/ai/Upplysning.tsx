import { aiKontakt, type AnmalanSida } from "@/lib/ai/bolag";
import { delatTexter } from "@/lib/delat/texter";
import type { Sprak } from "@/lib/sprak";
import { Anmalan } from "./Anmalan";

/** Upplysningen om AI längst ner på sidorna klubbar och kunder ser, med adressen för frågor och vägen att anmäla fel, på klubbens språk. */
export async function Upplysning({ sida, nyckel, bolag, epost, sprak = "sv" }: { sida: AnmalanSida; nyckel?: string; bolag: string | null; epost?: string; sprak?: Sprak }) {
  const kontakt = await aiKontakt(bolag);
  return (
    <footer className="m-dam flex flex-wrap items-center gap-x-4 gap-y-1 pt-6">
      <span>{delatTexter(sprak).aiUpplysning}</span>
      <Anmalan sida={sida} nyckel={nyckel} epost={epost} sprak={sprak} />
      {kontakt ? (
        <a href={`mailto:${kontakt}`} className="m-lank underline">
          {kontakt}
        </a>
      ) : null}
    </footer>
  );
}
