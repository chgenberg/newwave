import type { Sprak } from "@/lib/sprak";

/**
 * Klubbmejlets inramning på klubbens språk (New Waves krav 2.4): allt i mejlet som inte är utkastets egna texter –
 * styckena om materialet och bilagorna, rubrikerna, knappen, bildernas beskrivningar, filnamnen och raden längst ner.
 * De svenska texterna är desamma som innan språken fanns. Mejlets ämne, text och inläggen skrivs i lib/poc/content.ts.
 */

/** Vad som är med i mejlet. `ai`: AI-bilder av plagget. `tre`: plaggen i 3D. `film`: filmen till Stories och TikTok. */
export type MejlInnehall = { ai: boolean; tre: boolean; film: boolean };

export type MejlTexter = {
  lang: Sprak;
  avslut: string;
  tips: string;
  fardigt: string;
  /** Raden som syns bredvid ämnet i inkorgen. */
  inkorg: string;
  kollektion: string;
  tillShoppen: string;
  /** Före länken i textversionen: "Er klubbshop: https://…". */
  erShop: string;
  flerIShoppen: (n: number) => string;
  bilagorna: (m: MejlInnehall) => string;
  /** Stycket om materialet. `infor`: säsongens namn, bara på svenska. */
  material: (m: MejlInnehall, infor?: string) => string;
  /** Så känns styckena i utkastets mejl igen: avslutningen, stycket om materialet och raden med länken. */
  slut: RegExp;
  gammalt: RegExp;
  lank: RegExp;
  iTreD: (plagg: string) => string;
  /** Märkningen av AI-bilderna: bolagets text, och på tyska när bolaget använder den svenska standardtexten. */
  aiMarkning: (text: string) => string;
  aiMiljo: string;
  aiPlagg: string;
  filer: { miljo: string; plagg: string; story: string; affisch: string; produkt: (n: number) => string };
  filmnamn: (svenskt: string) => string;
};

const uppraknat = (delar: string[], och: string) => (delar.length < 2 ? (delar[0] ?? "") : `${delar.slice(0, -1).join(", ")} ${och} ${delar.at(-1)}`);
const storBokstav = (s: string) => s.charAt(0).toLocaleUpperCase("sv-SE") + s.slice(1);

export const MEJLTEXTER: Record<Sprak, MejlTexter> = {
  sv: {
    lang: "sv",
    avslut: "Vill ni inte ha fler mejl från oss? Svara på det här mejlet så tar vi bort er.",
    tips: "Kopiera texterna som de är, eller ändra så att de låter som ni.",
    fardigt: "Färdigt att lägga upp",
    inkorg: "Färdiga texter och bilder till era sociala medier.",
    kollektion: "klubbkollektion",
    tillShoppen: "Till klubbshoppen",
    erShop: "Er klubbshop:",
    flerIShoppen: (n) => `Och ${n} till i klubbshoppen.`,
    bilagorna: (m) =>
      `${storBokstav(uppraknat([...(m.ai ? ["de AI-genererade bilderna"] : []), ...(m.film ? ["filmen"] : []), "storyn (1080 × 1920)", "affischen (A4, att skriva ut)"], "och"))} ligger som bilagor, tillsammans med bilderna på produkterna${m.tre ? " – också i 3D" : ""}.${m.film ? " Filmen är stående och tio sekunder lång, gjord för Instagram Stories, Reels och TikTok." : ""}`,
    material: (m, infor) =>
      `Vi har gjort färdigt material som ni gärna får använda${infor ? ` nu inför ${infor}` : ""}: ${m.ai ? "AI-genererade bilder (märkta som AI), " : ""}${m.film ? "en film till Stories och TikTok, " : ""}bilder på produkterna${m.tre ? " (också i 3D)" : ""}, texter till Instagram och Facebook, en story och en affisch med QR-kod till klubbshoppen.`,
    slut: /^(Hör av er|Hälsningar|Vänliga hälsningar|Med vänlig)/i,
    gammalt: /^Vi har gjort (?:ett innehållspaket|färdigt material)/,
    lank: /^Er klubbshop:\s*\S+$/i,
    iTreD: (plagg) => `${plagg} i 3D`,
    aiMarkning: (text) => text,
    aiMiljo: "plagget på en person i klubbens miljö",
    aiPlagg: "plagget",
    filer: { miljo: "ai-bild-i-miljo.jpg", plagg: "ai-bild-plagget.jpg", story: "story-1080x1920.jpg", affisch: "affisch-A4.jpg", produkt: (n) => `produkt-${n}.jpg` },
    filmnamn: (namn) => namn,
  },
  de: {
    lang: "de",
    avslut: "Sie möchten keine E-Mails mehr von uns erhalten? Antworten Sie einfach auf diese E-Mail, dann nehmen wir Sie aus dem Verteiler.",
    tips: "Übernehmen Sie die Texte so, wie sie sind, oder passen Sie sie an Ihren Ton an.",
    fardigt: "Fertig zum Posten",
    inkorg: "Fertige Texte und Bilder für Ihre sozialen Medien.",
    kollektion: "Vereinskollektion",
    tillShoppen: "Zum Vereinsshop",
    erShop: "Ihr Vereinsshop:",
    flerIShoppen: (n) => (n === 1 ? "Und ein weiteres Produkt im Vereinsshop." : `Und ${n} weitere Produkte im Vereinsshop.`),
    bilagorna: (m) =>
      `${uppraknat([...(m.ai ? ["Die KI-generierten Bilder"] : []), ...(m.film ? [m.ai ? "der Film" : "Der Film"] : []), `${m.ai || m.film ? "die" : "Die"} Story (1080 × 1920)`, "das Plakat (A4, zum Ausdrucken)"], "und")} finden Sie im Anhang, zusammen mit den Produktbildern${m.tre ? " – auch in 3D" : ""}.${m.film ? " Der Film ist im Hochformat und zehn Sekunden lang, gemacht für Instagram Stories, Reels und TikTok." : ""}`,
    material: (m) =>
      `Wir haben fertiges Material vorbereitet, das Sie gerne nutzen können: ${m.ai ? "KI-generierte Bilder (als KI gekennzeichnet), " : ""}${m.film ? "einen Film für Stories und TikTok, " : ""}Produktbilder${m.tre ? " (auch in 3D)" : ""}, Texte für Instagram und Facebook, eine Story und ein Plakat mit QR-Code zum Vereinsshop.`,
    slut: /^(Melden Sie sich|Viele Grüße|Mit freundlichen|Freundliche Grüße)/i,
    gammalt: /^Wir haben fertiges Material/,
    lank: /^Ihr Vereinsshop:\s*\S+$/i,
    iTreD: (plagg) => `${plagg} in 3D`,
    aiMarkning: (text) => (/^AI-genererad(?: bild)?$/i.test(text.trim()) ? "KI-generiertes Bild" : text),
    aiMiljo: "das Kleidungsstück an einer Person im Umfeld des Vereins",
    aiPlagg: "das Kleidungsstück",
    filer: { miljo: "ki-bild-im-umfeld.jpg", plagg: "ki-bild-kleidung.jpg", story: "story-1080x1920.jpg", affisch: "plakat-A4.jpg", produkt: (n) => `produkt-${n}.jpg` },
    filmnamn: (namn) => namn.replace("klubbkollektion", "vereinskollektion"),
  },
};
