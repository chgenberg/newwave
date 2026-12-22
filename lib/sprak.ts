/**
 * Språkgrunden för det som går ut till klubbarna och deras medlemmar (New Waves krav 2.4): materialets bilder,
 * nyhetsbrevet, inläggen och mejlet. Sverige först, Tyskland nästa. Klubbens språk följer landet i klubbregistret
 * (lib/register); utan land är det svenska. De svenska texterna är desamma som innan språken fanns.
 *
 * Dashboarden (Crafts och Merch Mechanics arbetsyta) är på svenska och ingår inte här.
 */

export const SPRAK = ["sv", "de"] as const;
export type Sprak = (typeof SPRAK)[number];

/** Språket för ett land i klubbregistret (SE, DE, NO …). Länder utan egna texter får svenska tills vidare. */
export const sprakFor = (land?: string | null): Sprak => (land === "DE" ? "de" : "sv");

export type Texter = {
  /** Kollektionens namn i bilderna. Plaggen har inget varumärke, så Craft står aldrig i kollektionens namn. */
  kollektion: string;
  nyttIShoppen: string;
  handlaIShoppen: string;
  tillShoppen: string;
  bestallIShoppen: string;
  skannaKoden: string;
  klubbshoppen: string;
  pastaende: string;
  /** Filmens rader (lib/poc/film.ts). */
  film: { nytt: string; rubrik: string; rad: string };
  /** "Trycks på beställning – varje köp stöttar X." */
  stottar: (klubb: string) => string;
  produkter: (n: number) => string;
  /** Priset i klubbens valuta (prisIValutan). */
  kr: (pris: number) => string;
  nyhetsbrevKnapp: string;
  nyhetsbrevFot: (klubbensLista: string) => string;
  avregistrera: string;
  /** Raden under knappen i nyhetsbrevet. */
  nyhetsbrevRad: (klubb: string) => string;
  /** Raden som syns bredvid ämnet i inkorgen. */
  nyhetsbrevNytt: (klubbens: string) => string;
  /** Länkens text i löptexten. */
  nyhetsbrevLank: (klubbens: string) => string;
  /** Upplysningarna om AI (New Waves riktlinjer för AI): texterna, bilderna och 3D-plaggen. */
  aiTexter: string;
  aiBilder: string;
  aiTre: string;
  /** Uppmaningen att märkningen ska följa med när klubben publicerar. */
  aiFolja: string;
  /** Märkningen i och under AI-bilderna, när bolaget inte skrivit en egen (lib/ai/lage.ts). */
  aiMarkning: string;
  /** Märkningen i bilderna av plaggen i 3D. */
  aiMarkningTre: string;
  lang: string;
};

export const TEXTER: Record<Sprak, Texter> = {
  sv: {
    kollektion: "Klubbkollektionen",
    nyttIShoppen: "Nytt i klubbshoppen hos Intersport",
    handlaIShoppen: "Handla i klubbshoppen",
    tillShoppen: "Till klubbshoppen",
    bestallIShoppen: "Beställ i klubbshoppen",
    skannaKoden: "Skanna koden",
    klubbshoppen: "Klubbshoppen hos Intersport",
    pastaende: "Klubbens egna kläder – i klubbens färger och med klubbens märke.",
    film: { nytt: "Nytt i klubbshoppen", rubrik: "Klubbens egna kläder", rad: "Med klubbens namn, färger och märke." },
    stottar: (klubb) => `Trycks på beställning – varje köp stöttar ${klubb}.`,
    produkter: (n) => `${n} ${n === 1 ? "produkt" : "produkter"}`,
    kr: (pris) => `${pris} kr`,
    nyhetsbrevKnapp: "Till klubbens butik",
    nyhetsbrevFot: (lista) => `Du får det här mejlet för att du står på ${lista} utskickslista.`,
    avregistrera: "Avregistrera",
    nyhetsbrevRad: (klubb) => `Trycks när du beställer – varje köp stöttar ${klubb}.`,
    nyhetsbrevNytt: (klubbens) => `nytt i ${klubbens} butik`,
    nyhetsbrevLank: (klubbens) => `${klubbens} butik`,
    aiTexter: "Texterna är omskrivna med AI.",
    aiBilder: "Bilderna av plagget på en person och på galge är gjorda med AI.",
    aiTre: "Plaggen i 3D är modeller gjorda med AI.",
    aiFolja: "Låt AI-märkningen följa med när ni publicerar.",
    aiMarkning: "AI-genererad bild",
    aiMarkningTre: "AI-gjord 3D-modell",
    lang: "sv",
  },
  de: {
    kollektion: "Vereinskollektion",
    nyttIShoppen: "Neu im Vereinsshop bei Intersport",
    handlaIShoppen: "Jetzt im Vereinsshop",
    tillShoppen: "Zum Vereinsshop",
    bestallIShoppen: "Im Vereinsshop bestellen",
    skannaKoden: "Code scannen",
    klubbshoppen: "Vereinsshop bei Intersport",
    pastaende: "Die eigene Kollektion des Vereins – in Vereinsfarben und mit Vereinswappen.",
    film: { nytt: "Neu im Vereinsshop", rubrik: "Die eigene Kollektion", rad: "Mit Name, Farben und Wappen des Vereins." },
    stottar: (klubb) => `Auf Bestellung gedruckt – jeder Kauf unterstützt ${klubb}.`,
    produkter: (n) => `${n} ${n === 1 ? "Produkt" : "Produkte"}`,
    kr: (pris) => `${new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(pris)} €`,
    nyhetsbrevKnapp: "Zum Vereinsshop",
    nyhetsbrevFot: (lista) => `Du erhältst diese E-Mail, weil du im Verteiler von ${lista} stehst.`,
    avregistrera: "Abmelden",
    nyhetsbrevRad: (klubb) => `Auf Bestellung gedruckt – jeder Kauf unterstützt ${klubb}.`,
    nyhetsbrevNytt: () => "neu im Vereinsshop",
    nyhetsbrevLank: () => "Zum Vereinsshop",
    aiTexter: "Die Texte wurden mit KI überarbeitet.",
    aiBilder: "Die Bilder des Kleidungsstücks an einer Person und auf dem Bügel wurden mit KI erstellt.",
    aiTre: "Die Kleidungsstücke in 3D sind mit KI erstellte Modelle.",
    aiFolja: "Bitte übernehmen Sie die KI-Kennzeichnung, wenn Sie veröffentlichen.",
    aiMarkning: "KI-generiertes Bild",
    aiMarkningTre: "KI-generiertes 3D-Modell",
    lang: "de",
  },
};

export const texter = (sprak: Sprak = "sv") => TEXTER[sprak];

/** Valutan där klubben finns: euro i Tyskland, annars kronor. */
export const valutaFor = (land?: string | null): "SEK" | "EUR" => (land === "DE" ? "EUR" : "SEK");

/**
 * Produktens pris i klubbens valuta, 0 när det saknas (då visas inget pris). Kronor räknas aldrig om till euro här:
 * europriset sätts av en person på produkten i klubbshoppen.
 */
export const prisIValutan = (p: { priceSek: number; priceEur?: number }, land?: string | null) => (valutaFor(land) === "EUR" ? (p.priceEur ?? 0) : p.priceSek);
