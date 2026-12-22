import type { Sprak } from "@/lib/sprak";
import { AI_ETIKETT_KOMPOSIT, AI_ETIKETT_TEXT, AI_UPPLYSNING } from "@/lib/ai/etikett";
import type { BasFormat } from "@/lib/poc/materialFormat";

/**
 * De fasta orden på sidorna som öppnas med en delad länk – klubbens material, förslaget och säljmaterialet – och i
 * filerna som följer med, på klubbens språk (New Waves krav 2.4, lib/sprak.ts). Den svenska texten är den som stod där
 * innan. Det som en person har skrivit översätts inte. Ren data: klientdelarna läser den också.
 */
export type DelatTexter = {
  datum: string;
  material: string;
  kollektionen: string;
  lankSlut: string;
  nyLank: string;
  laddaNer: string;
  laddaNerAllt: string;
  laddaNerPdf: string;
  inteKlart: string;
  texter: string;
  amne: string;
  kopiera: string;
  kopierad: string;
  minst: (n: number) => string;
  perSt: (pris: string) => string;
  exkl: string;
  prisSaknas: string;
  prisFran: string;
  format: Partial<Record<BasFormat, string>>;
  aiBild: { miljo: string; plagg: string };
  aiKomposit: string;
  aiText: string;
  aiUpplysning: string;
  anmalKnapp: string;
  anmalVad: string;
  anmalEpost: string;
  skicka: string;
  skickar: string;
  anmalTack: string;
  stang: string;
  /** Anmälans felbesked (lib/ai/anmalan.ts), med det svenska som nyckel. Saknas ett visas det svenska. */
  fel: Record<string, string>;
  /** Kundens svar på ett förslag. */
  svar: { rubrik: string; gillar: string; andra: string; kommentar: string; perProdukt: string; skicka: string; tack: string; tackAndra: string; igen: string; fler: string; stund: string; fel: string; ditt: string };
  /** Presentationen i webbläsaren. */
  visa: string;
  nasta: string;
  forra: string;
  sida: (n: number, av: number) => string;
  /** Läs-mig-filen i klubbens paket (lib/poc/materialPaket.ts). */
  paket: { rubrik: (klubb: string) => string; inledning: string; ai: string; aiFolja: string; shoppen: string; om: Record<string, string>; mappar: [string, string][] };
};

const SV: DelatTexter = {
  datum: "sv-SE",
  material: "Klubbens material",
  kollektionen: "Klubbkollektionen",
  lankSlut: "Länken har gått ut.",
  nyLank: "Be om en ny länk.",
  laddaNer: "Ladda ner",
  laddaNerAllt: "Ladda ner allt",
  laddaNerPdf: "Ladda ner PDF",
  inteKlart: "Materialet är inte klart än.",
  texter: "Texter",
  amne: "Ämne",
  kopiera: "Kopiera",
  kopierad: "Kopierad",
  minst: (n) => `minst ${n} st`,
  perSt: (pris) => `${pris} / st`,
  exkl: "exkl. moms",
  prisSaknas: "Pris saknas",
  prisFran: "Pris från New Wave",
  format: {},
  aiBild: { miljo: "AI-bild i miljö", plagg: "AI-bild av plagget" },
  aiKomposit: AI_ETIKETT_KOMPOSIT,
  aiText: AI_ETIKETT_TEXT,
  aiUpplysning: AI_UPPLYSNING,
  anmalKnapp: "Anmäl ett fel",
  anmalVad: "Vad är fel?",
  anmalEpost: "E-post, om du vill ha svar",
  skicka: "Skicka",
  skickar: "Skickar…",
  anmalTack: "Tack! Vi tittar på det.",
  stang: "Stäng",
  fel: {},
  svar: {
    rubrik: "Vad tycker ni?",
    gillar: "Gillar",
    andra: "Vill ändra",
    kommentar: "Kommentar",
    perProdukt: "Kommentar till produkten",
    skicka: "Skicka svaret",
    tack: "Tack! Svaret är skickat.",
    tackAndra: "Tack! Vi återkommer med ett nytt förslag.",
    igen: "Svara igen",
    fler: "Förslaget har redan fått många svar. Hör av er till er säljare.",
    stund: "Det kom många svar på en gång. Försök igen om en stund.",
    fel: "Det gick inte att skicka. Försök igen.",
    ditt: "Ert svar",
  },
  visa: "Visa",
  nasta: "Nästa",
  forra: "Förra",
  sida: (n, av) => `${n} av ${av}`,
  paket: {
    rubrik: (klubb) => `Innehållspaket: ${klubb} klubbkollektion`,
    inledning: "Texter och bilder att använda när ni berättar om klubbens egna kläder. Ändra gärna texterna så att de låter som er.",
    ai: "AI I MATERIALET",
    aiFolja: "Uppgiften står också i filerna och i ai.json. Låt märkningen följa med när ni publicerar.",
    shoppen: "Klubbshoppen",
    om: {
      instagram: "inlägget, med hashtaggar. Lägg upp med en bild ur mappen bilder.",
      facebook: "inlägget, med länken till klubbshoppen.",
      nyhetsbrev: "nyhetsbrevets ämnesrad och text.",
      nyhetsbrevHtml: "samma brev som e-postmall.",
      mejl: "mejlet från Craft. Följer inte med i klubbens paket.",
      film: "en stående film på tio sekunder till Instagram Stories, Reels och TikTok.",
      story: "till Instagram och Facebook som story. Lägg till en länk till klubbshoppen.",
      inlagg: "inlägg i flödet på Instagram och Facebook.",
      kvadrat: "inlägg i flödet, kvadratiskt.",
      banner: "överst på klubbens webbplats, med en länk till klubbshoppen.",
      affisch: "skriv ut i A4 och sätt upp i klubbstugan. QR-koden går till klubbshoppen.",
      saljblad: "produkterna, till klubbsäljarna och klubbens försäljning.",
    },
    mappar: [
      ["bilder/ai-bilder", "plagget på en person i klubbens miljö och plagget för sig. Bilderna är gjorda med AI."],
      ["bilder/produkter", "produkterna i klubbens färger."],
      ["bilder/3d", "plaggen i 3D, lätt vridna."],
    ],
  },
};

const DE: DelatTexter = {
  datum: "de-DE",
  material: "Material für den Verein",
  kollektionen: "Vereinskollektion",
  lankSlut: "Der Link ist abgelaufen.",
  nyLank: "Bitte fordern Sie einen neuen Link an.",
  laddaNer: "Herunterladen",
  laddaNerAllt: "Alles herunterladen",
  laddaNerPdf: "PDF herunterladen",
  inteKlart: "Das Material ist noch nicht fertig.",
  texter: "Texte",
  amne: "Betreff",
  kopiera: "Kopieren",
  kopierad: "Kopiert",
  minst: (n) => `mindestens ${n} Stück`,
  perSt: (pris) => `${pris} / Stück`,
  exkl: "zzgl. MwSt.",
  prisSaknas: "Preis auf Anfrage",
  prisFran: "Preis auf Anfrage",
  format: { nyhetsbrev: "Newsletter", texter: "Texte", produktbilder: "Produktbilder", film: "Film", story: "Story", inlagg: "Beitrag", kvadrat: "Beitrag, quadratisch", banner: "Webbanner", affisch: "Plakat", saljblad: "Verkaufsblatt" },
  aiBild: { miljo: "KI-Bild in der Umgebung", plagg: "KI-Bild des Kleidungsstücks" },
  aiKomposit: "Enthält KI-Bild",
  aiText: "Die Texte wurden mit KI überarbeitet",
  aiUpplysning: "Bilder, Texte und Muster können mit KI erstellt sein. Die KI-Bilder sind gekennzeichnet.",
  anmalKnapp: "Fehler melden",
  anmalVad: "Was ist falsch?",
  anmalEpost: "E-Mail, wenn Sie eine Antwort möchten",
  skicka: "Senden",
  skickar: "Wird gesendet…",
  anmalTack: "Vielen Dank! Wir kümmern uns darum.",
  stang: "Schließen",
  fel: {
    "Skriv vad som är fel.": "Bitte beschreiben Sie den Fehler.",
    "Skriv en hel e-postadress, eller lämna fältet tomt.": "Bitte geben Sie eine vollständige E-Mail-Adresse ein oder lassen Sie das Feld leer.",
    "Länken har gått ut.": "Der Link ist abgelaufen.",
    "Det kom många anmälningar just nu. Försök igen om en stund.": "Es sind gerade viele Meldungen eingegangen. Bitte versuchen Sie es später noch einmal.",
    "Det gick inte att skicka. Försök igen.": "Das Senden hat nicht geklappt. Bitte versuchen Sie es noch einmal.",
    "Tack! Vi tittar på det.": "Vielen Dank! Wir kümmern uns darum.",
  },
  svar: {
    rubrik: "Was meinen Sie?",
    gillar: "Gefällt uns",
    andra: "Bitte ändern",
    kommentar: "Kommentar",
    perProdukt: "Kommentar zum Produkt",
    skicka: "Antwort senden",
    tack: "Vielen Dank! Ihre Antwort wurde gesendet.",
    tackAndra: "Vielen Dank! Wir melden uns mit einem neuen Vorschlag.",
    igen: "Noch einmal antworten",
    fler: "Zu diesem Vorschlag gibt es schon viele Antworten. Bitte wenden Sie sich an Ihren Ansprechpartner.",
    stund: "Es sind gerade viele Antworten eingegangen. Bitte versuchen Sie es später noch einmal.",
    fel: "Das Senden hat nicht geklappt. Bitte versuchen Sie es noch einmal.",
    ditt: "Ihre Antwort",
  },
  visa: "Anzeigen",
  nasta: "Weiter",
  forra: "Zurück",
  sida: (n, av) => `${n} von ${av}`,
  paket: {
    rubrik: (klubb) => `Materialpaket: Vereinskollektion ${klubb}`,
    inledning: "Texte und Bilder, mit denen Sie über die eigene Kollektion des Vereins berichten können. Passen Sie die Texte gerne an Ihren Ton an.",
    ai: "KI IM MATERIAL",
    aiFolja: "Die Angabe steht auch in den Dateien und in ai.json. Bitte übernehmen Sie die Kennzeichnung, wenn Sie veröffentlichen.",
    shoppen: "Vereinsshop",
    om: {
      instagram: "der Beitrag mit Hashtags. Mit einem Bild aus dem Ordner bilder veröffentlichen.",
      facebook: "der Beitrag mit dem Link zum Vereinsshop.",
      nyhetsbrev: "Betreff und Text des Newsletters.",
      nyhetsbrevHtml: "derselbe Newsletter als E-Mail-Vorlage.",
      mejl: "die E-Mail von Craft. Nicht im Paket für den Verein enthalten.",
      film: "ein zehn Sekunden langer Film im Hochformat für Instagram Stories, Reels und TikTok.",
      story: "als Story für Instagram und Facebook. Fügen Sie einen Link zum Vereinsshop hinzu.",
      inlagg: "Beitrag für Instagram und Facebook.",
      kvadrat: "Beitrag im quadratischen Format.",
      banner: "oben auf der Website des Vereins, mit einem Link zum Vereinsshop.",
      affisch: "in A4 ausdrucken und im Vereinsheim aufhängen. Der QR-Code führt zum Vereinsshop.",
      saljblad: "die Produkte, für den Verkauf im Verein.",
    },
    mappar: [
      ["bilder/ai-bilder", "das Kleidungsstück an einer Person in der Umgebung des Vereins und für sich. Die Bilder wurden mit KI erstellt."],
      ["bilder/produkter", "die Produkte in den Vereinsfarben."],
      ["bilder/3d", "die Kleidungsstücke in 3D, leicht gedreht."],
    ],
  },
};

export const delatTexter = (sprak: Sprak = "sv"): DelatTexter => (sprak === "de" ? DE : SV);
/** Beskedet på språket, eller som det är när det saknas där. */
export const pa = (t: DelatTexter, besked: string) => t.fel[besked] ?? besked;
