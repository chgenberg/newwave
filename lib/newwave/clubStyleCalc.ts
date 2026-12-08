import sharp from "sharp";

/**
 * Klubbens bildstil uträknad ur bilderna, utan AI (Christopher 7 december 2026: "gör det gratis"). Ljuset, kontrasten,
 * mättnaden och färgtonen mäts i klubbens bilder från webbplatsen; klubbfärgerna kommer från registret och sätts ord på;
 * stämningen följer sporten. Texten byggs av samma delar på engelska (till bildmodellen) och svenska (till registret).
 */

export type Matt = { ljus: number; kontrast: number; mattnad: number; varme: number };

/** Medelvärden över bilderna: ljus 0–255, kontrast (spridningen i ljus), mättnad 0–1 och värme (röd minus blå, −1–1). */
export async function matBilder(bilder: Buffer[]): Promise<Matt | null> {
  const per: Matt[] = [];
  for (const b of bilder) {
    try {
      const { data, info } = await sharp(b).resize(64, 64, { fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const n = info.width * info.height;
      let sumL = 0, sumL2 = 0, sumS = 0, sumW = 0;
      for (let i = 0; i < data.length; i += 3) {
        const [r, g, bl] = [data[i], data[i + 1], data[i + 2]];
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
        const max = Math.max(r, g, bl), min = Math.min(r, g, bl);
        sumL += l;
        sumL2 += l * l;
        sumS += max ? (max - min) / max : 0;
        sumW += (r - bl) / 255;
      }
      const ljus = sumL / n;
      per.push({ ljus, kontrast: Math.sqrt(Math.max(0, sumL2 / n - ljus * ljus)), mattnad: sumS / n, varme: sumW / n });
    } catch {}
  }
  if (!per.length) return null;
  const snitt = (k: keyof Matt) => per.reduce((a, m) => a + m[k], 0) / per.length;
  return { ljus: snitt("ljus"), kontrast: snitt("kontrast"), mattnad: snitt("mattnad"), varme: snitt("varme") };
}

/** En färg med ord, på engelska och svenska, ur nyans, mättnad och ljushet. */
export function fargNamn(hex: string): { en: string; sv: string } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (l < 0.13) return { en: "black", sv: "svart" };
  if (l > 0.9 && s < 0.5) return { en: "white", sv: "vitt" };
  if (s < 0.15) return l > 0.6 ? { en: "light grey", sv: "ljusgrått" } : { en: "grey", sv: "grått" };
  let h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const mork = l < 0.32;
  if (h < 12 || h >= 345) return mork ? { en: "dark red", sv: "mörkrött" } : { en: "red", sv: "rött" };
  if (h < 40) return mork ? { en: "brown", sv: "brunt" } : { en: "orange", sv: "orange" };
  if (h < 52) return mork ? { en: "brown", sv: "brunt" } : s < 0.6 && l < 0.55 ? { en: "gold", sv: "guld" } : { en: "yellow", sv: "gult" };
  if (h < 68) return { en: "yellow", sv: "gult" };
  if (h < 165) return mork ? { en: "dark green", sv: "mörkgrönt" } : { en: "green", sv: "grönt" };
  if (h < 200) return mork ? { en: "petrol blue", sv: "petroleumblått" } : { en: "turquoise", sv: "turkost" };
  if (h < 250) return mork ? { en: "navy blue", sv: "marinblått" } : l > 0.65 ? { en: "light blue", sv: "ljusblått" } : { en: "blue", sv: "blått" };
  if (h < 290) return mork ? { en: "dark purple", sv: "mörklila" } : { en: "purple", sv: "lila" };
  if (h < 345) return l > 0.65 ? { en: "pink", sv: "rosa" } : { en: "magenta", sv: "cerise" };
  return { en: "red", sv: "rött" };
}

/** Sporten ur klubbens namn, för klubbar där registret saknar sport. Bara säkra förkortningar och ord. */
const NAMN_SPORT: [RegExp, string][] = [
  [/\b(ibk|ibf|ik innebandy)\b|innebandy/i, "Innebandy"],
  [/\bhandboll|\bhbk\b|\bhk\b/i, "Handboll"],
  [/\bbtk\b|bordtennis|pingis/i, "Bordtennis"],
  [/\b(hc|hf)\b|hockey/i, "Ishockey"],
  [/bandy/i, "Bandy"],
  [/\b(ff|fk|fc|bois)\b|fotboll/i, "Fotboll"],
  [/\bgk\b|golf/i, "Golf"],
  [/ridklubb|ryttar|ridsällskap|ridsport|\brk\b/i, "Ridsport"],
  [/orientering|\bok\b/i, "Orientering"],
  [/skytte(?!.*båg)|pistolklubb|skf\b/i, "Sportskytte"],
  [/bågskytte|\bbsk\b/i, "Bågskytte"],
  [/tennis|\btk\b/i, "Tennis"],
  [/padel/i, "Padel"],
  [/simklubb|simsällskap|\bsimning|\bss\b/i, "Simning"],
  [/bowling/i, "Bowling"],
  [/basket|\bbbk\b/i, "Basket"],
  [/volley|\bvk\b/i, "Vollyboll"],
  [/badminton|\bbmk\b/i, "Badminton"],
  [/gymnastik|\bgf\b/i, "Gymnastik"],
  [/brottning/i, "Brottning"],
  [/judo/i, "Judo"],
  [/karate/i, "Karate"],
  [/taekwondo/i, "Taekwondo"],
  [/boxning|boxing/i, "Boxning"],
  [/curling/i, "Curling"],
  [/konståkning|skridsko/i, "Konståkning"],
  [/motorklubb|\b(mk|mck|msk)\b|motocross/i, "Motorcykel"],
  [/racing|bilsport|rally/i, "Bilsport"],
  [/cykel|\bck\b/i, "Cykel"],
  [/kanot|\bkk\b|paddling/i, "Kanot"],
  [/segel|segling|båtklubb|\bsk segling/i, "Segling"],
  [/rodd/i, "Rodd"],
  [/skidklubb|skidor|längdskid|\bslk\b/i, "Skidor"],
  [/friidrott|\bfik\b|löparklubb|löpar/i, "Friidrott"],
  [/dans/i, "Danssport"],
  [/klätter/i, "Klättring"],
  [/boule|pétanque/i, "Boule"],
  [/flygklubb|flygsport/i, "Flygsport"],
];
export const sportUrNamn = (namn: string) => NAMN_SPORT.find(([re]) => re.test(namn))?.[1] ?? null;

/** Stämningen efter sporten. */
function stamning(sport: string): { en: string; sv: string } {
  const s = sport.toLocaleLowerCase("sv-SE");
  if (/fotboll|innebandy|handboll|ishockey|bandy|basket|voll|rugby|amerikansk|baseboll|futsal/.test(s)) return { en: "Match-day energy with a close-knit club feeling", sv: "matchdagskänsla och laganda" };
  if (/orientering|skidor|golf|ridsport|segling|kanot|rodd|friidrott|cykel|flyg/.test(s)) return { en: "Relaxed, outdoorsy club feeling", sv: "avslappnad känsla med naturen nära" };
  if (/brottning|judo|budo|karate|taekwondo|boxning|fäktning|styrkelyft|tyngdlyft/.test(s)) return { en: "Focused, disciplined training atmosphere", sv: "fokuserad och disciplinerad träningsstämning" };
  if (/motor|bilsport|racerbåt/.test(s)) return { en: "Race-day buzz", sv: "tävlingsdagens puls" };
  if (/gymnastik|dans|cheer|konståkning/.test(s)) return { en: "Joyful, expressive atmosphere", sv: "glad och uttrycksfull stämning" };
  return { en: "Warm grassroots club feeling", sv: "varm föreningskänsla" };
}

const lista = (ord: string[], och: string) => (ord.length <= 1 ? (ord[0] ?? "") : `${ord.slice(0, -1).join(", ")} ${och} ${ord.at(-1)}`);

/** Stilen som text: engelska till bildmodellen och svenska till registret. Utan mått bygger den på färgerna och sporten. */
export function stilText(m: Matt | null, farger: string[], sport: string): { stil: string; beskrivning: string } {
  // Grått är oftast märkets kontur, inte en klubbfärg – det räknas bara när det inte finns något annat.
  const alla = [...new Map(farger.map((f) => fargNamn(f)).map((n) => [n.en, n])).values()];
  const fargade = alla.filter((n) => !/grey/.test(n.en));
  const namn = (fargade.length ? fargade : alla).slice(0, 3);
  const en: string[] = [];
  const sv: string[] = [];
  if (m) {
    const ljus = m.ljus > 150 ? ["Bright, airy light", "ljust och luftigt ljus"] : m.ljus < 105 ? ["Darker, dramatic light with bright highlights", "mörkare, dramatiskt ljus med starka högdagrar"] : ["Even, natural light", "jämnt, naturligt ljus"];
    const kontrast = m.kontrast > 70 ? ["high contrast", "hög kontrast"] : m.kontrast < 48 ? ["soft contrast", "mjuk kontrast"] : ["moderate contrast", "måttlig kontrast"];
    const mattnad = m.mattnad > 0.45 ? ["saturated, vivid colours", "mättade, starka färger"] : m.mattnad < 0.22 ? ["muted, understated colours", "dova, stillsamma färger"] : ["natural colours", "naturliga färger"];
    const ton = m.varme > 0.08 ? ["a warm tone", "varm ton"] : m.varme < -0.04 ? ["a cool tone", "kall ton"] : ["a neutral tone", "neutral ton"];
    en.push(`${ljus[0]}. ${mattnad[0][0].toUpperCase()}${mattnad[0].slice(1)}, ${kontrast[0]} and ${ton[0]}.`);
    sv.push(`${ljus[1][0].toUpperCase()}${ljus[1].slice(1)}, ${mattnad[1]}, ${kontrast[1]} och ${ton[1]}.`);
  } else {
    en.push("Natural light and natural colours.");
    sv.push("Naturligt ljus och naturliga färger.");
  }
  if (namn.length) {
    en.push(`${lista(namn.map((n) => n.en), "and")[0].toUpperCase()}${lista(namn.map((n) => n.en), "and").slice(1)} accents in the surroundings – seats in the stand, flags, training bibs and spectators' scarves.`);
    sv.push(`Inslag av ${lista(namn.map((n) => n.sv), "och")} i omgivningen – läktarstolar, flaggor, västar och halsdukar.`);
  }
  const st = stamning(sport);
  en.push(`${st.en}. Candid documentary sports photography, medium-close framing and a softly blurred background.`);
  sv.push(`${st.sv[0].toUpperCase()}${st.sv.slice(1)}, i spontana bilder med lätt oskarp bakgrund.`);
  return { stil: en.join(" "), beskrivning: sv.join(" ") };
}
