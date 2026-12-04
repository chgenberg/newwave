/**
 * Demoläget i klubbkollektionen: knappen "Demo" uppe till höger öppnar samma flöde med valen ifyllda – ett wordmark,
 * två plagg och fyra klubbar – så att det går att klicka sig igenom steg för steg. Kollektionen som skapas märks som
 * demo (`source.demo` på designen), och då återanvänds klubbarnas fotografier från förra gången samma kollektion
 * gjordes (lib/poc/content.ts) i stället för att bildmodellen gör nya. Filmerna följer med av sig själva: de sparas
 * efter sitt innehåll. Allt annat går som vanligt.
 *
 * Klubbarna har godkänt vektormärke och namn som visar hur wordmarket delar upp ett klubbnamn.
 */
export const DEMO_KOLLEKTION = {
  namn: "Vinterkollektion",
  mall: "hjalmen",
  produkter: ["3410010", "3440010"],
  klubbar: ["asa-if", "linghems-sportklubb", "solna-judoklubb", "tyreso-handboll"],
} as const;

/** Adressens tillägg som slår på demoläget (inte `demo`, som delar en besökares demomiljö). */
export const DEMOLAGE_PARAM = "demolage";

/** Adressen till klubbkollektionen i demoläget, med valen ifyllda. */
export const demoKollektionUrl = (bas = "/newwave/craft/klubbkollektion") =>
  `${bas}?${new URLSearchParams({ mall: DEMO_KOLLEKTION.mall, namn: DEMO_KOLLEKTION.namn, produkter: DEMO_KOLLEKTION.produkter.join(","), klubbar: DEMO_KOLLEKTION.klubbar.join(","), [DEMOLAGE_PARAM]: "1" })}`;
