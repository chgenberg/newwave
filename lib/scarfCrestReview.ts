import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { errorMessage, generateJson, hasOpenAIKey } from "./openai";
import type { CrestText } from "./scarfCrest";

/**
 * Märkesläsaren och märkesgranskaren – det stickmotorn behöver veta om ett märke, och få bekräftat innan stickfilen lämnas.
 *
 * Läsaren ser klubbens märke en gång och säger vilken text som står i det och var, så att motorn kan rita liten rak text
 * maska för maska (årtalet i AIK:s märke). Granskaren ser märket bredvid samma märke i maskor, som stickeriet ser det,
 * och läser texten där tecken för tecken: blir en nia en nolla, eller har en detalj blivit spridda prickar, gör motorn om
 * märket och granskaren tittar igen. Det som fortfarande inte blir rätt står i stickorderns kontroll.
 *
 * Svaren sparas (`.data/halsduk/marken`), så att samma märke i samma storlek får samma svar varje gång – korrekturet,
 * granskningen och stickfilerna blir därmed lika – och så att ingen fråga ställs två gånger.
 */

const DIR = path.join(process.cwd(), ".data", "halsduk", "marken");
/** Ökas när frågorna ändras, så att gamla svar inte används. */
const VERSION = 3;

export type CrestVerdict = {
  ok: boolean;
  texts: { expected: string; read: string; ok: boolean }[];
  /** Detaljer som blivit spridda prickar, eller null. */
  dots: string | null;
  /** Annat som ser fel ut jämfört med originalet, eller null. */
  other: string | null;
  summary: string;
};

/** Det stickmotorn frågar om ett märke. Motorn frågar inga modeller själv; flödet lämnar det här när det finns en nyckel. */
export type CrestCheck = {
  texts(image: Buffer): Promise<CrestText[]>;
  review(original: Buffer, knitted: Buffer, texts: CrestText[]): Promise<CrestVerdict | null>;
};

const running = new Map<string, Promise<unknown>>();

/** Svaret ur minnet eller från disken, annars nytt – och ett nytt svar sparas bara om `keep` godtar det. */
async function remembered<T>(key: string, make: () => Promise<T>, keep: (v: T) => boolean): Promise<T> {
  const file = path.join(DIR, `${key}.json`);
  const busy = running.get(key);
  if (busy) return busy as Promise<T>;
  const job = (async () => {
    const saved = await readFile(file, "utf8").then(
      (t) => JSON.parse(t) as T,
      () => undefined,
    );
    if (saved !== undefined) return saved;
    const fresh = await make();
    if (keep(fresh)) {
      await mkdir(DIR, { recursive: true });
      const tmp = `${file}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify(fresh));
      await rename(tmp, file);
    }
    return fresh;
  })();
  running.set(key, job);
  try {
    return await job;
  } finally {
    running.delete(key);
  }
}

const hash = (...parts: (string | Buffer)[]) => {
  const h = createHash("sha256").update(String(VERSION));
  for (const p of parts) h.update(p).update("|");
  return h.digest("hex").slice(0, 40);
};

/** Märket på en ljusgrå botten, så att vita delar syns. */
const shown = (png: Buffer, size: number) => sharp(png).resize(size, size, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#D4D4D4" }).png().toBuffer();

const TEXT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["texts"],
  properties: {
    texts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "straight", "x0", "y0", "x1", "y1"],
        properties: {
          text: { type: "string" },
          straight: { type: "boolean" },
          x0: { type: "number" },
          y0: { type: "number" },
          x1: { type: "number" },
          y1: { type: "number" },
        },
      },
    },
  },
};

async function readTexts(image: Buffer): Promise<CrestText[]> {
  const png = await shown(image, 1024);
  const r = await generateJson<{ texts: { text: string; straight: boolean; x0: number; y0: number; x1: number; y1: number }[] }>({
    system: `Du läser text i klubbmärken åt en stickmaskin. Bilden är ett märke på en ljusgrå botten.
Lista varje text och varje tal som står i märket – årtal, förkortningar, ord, också mycket små – men inte bokstäver som bara är en del av en bild.
För varje text:
- text: exakt som den står, med versaler och gemener som i märket, Å Ä Ö kvar. Ta med punkter och mittpunkter som står på samma rad tätt intill (·1891·).
- straight: true om texten står på en rak, vågrät linje och är rättvänd. false om den följer en båge, lutar eller står på högkant.
- x0, y0, x1, y1: rutan tätt runt tecknen, som andelar (0–1) av bildens bredd och höjd, räknat från övre vänstra hörnet.
Står ingen text i märket blir listan tom.`,
    user: "Vilken text står i märket, och var?",
    schemaName: "crest_texts",
    schema: TEXT_SCHEMA,
    images: [png],
  });
  const clamp = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  return r.texts
    .map((t) => ({ text: t.text.trim().slice(0, 40), straight: Boolean(t.straight), box: [clamp(t.x0), clamp(t.y0), clamp(t.x1), clamp(t.y1)] as [number, number, number, number] }))
    .filter((t) => t.text && t.box[2] > t.box[0] && t.box[3] > t.box[1])
    .slice(0, 12);
}

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["texts", "dots", "dotsWhere", "other", "otherWhat", "summary"],
  properties: {
    texts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["expected", "read", "readable"],
        properties: { expected: { type: "string" }, read: { type: "string" }, readable: { type: "boolean" } },
      },
    },
    dots: { type: "boolean" },
    dotsWhere: { type: "string" },
    other: { type: "boolean" },
    otherWhat: { type: "string" },
    summary: { type: "string" },
  },
};

const plain = (s: string) => s.toUpperCase().replace(/[^0-9A-ZÅÄÖÜ]/g, "");

async function reviewKnit(original: Buffer, knitted: Buffer, texts: CrestText[]): Promise<CrestVerdict> {
  const [a, b] = await Promise.all([shown(original, 900), sharp(knitted).resize(1100, 1100, { fit: "inside" }).png().toBuffer()]);
  const list = texts.length ? texts.map((t) => `"${t.text}"`).join(", ") : "ingen text";
  const r = await generateJson<{ texts: { expected: string; read: string; readable: boolean }[]; dots: boolean; dotsWhere: string; other: boolean; otherWhat: string; summary: string }>({
    system: `Du granskar klubbmärken innan de stickas i jacquard på en halsduk hos stickeriet. Du är noggrann, eftersom stickeriet annars måste rita om märket för hand.
Bild 1 är klubbens märke. Bild 2 är samma märke i maskor, så som stickeriet ser filen: varje ruta är en maska och varje färg ett garn. Maskorna är grova, så linjer blir trappsteg och de minsta detaljerna förenklas – det är inte fel i sig. En detalj som i originalet är smalare än en maska – tunna strålar, hårfina konturer, murstenar, små fönster, skuggning – får utelämnas helt eller bli en hel yta; det är bättre än prickar och räknas varken som prickar eller som annat fel. Märket ska kännas igen och texten läsas rätt.

Bedöm bild 2 jämfört med bild 1:
1. texts: läs varje text i det stickade märket tecken för tecken, så som den faktiskt ser ut i maskorna – också när den blir fel (en nia som ser ut som en nolla läses som 0, 1891 blir då 1801). expected är texten i originalet, read det du läser, readable om en supporter läser texten rätt utan att känna till märket. Texterna i originalet: ${list}.
2. dots: true om någon detalj har fallit sönder i spridda prickar eller lösa maskor där originalet har en sammanhängande form – en linje som blivit en rad prickar, strålar som blivit prickar, en figur som blivit brus. dotsWhere: var, kort. Korta, raka streck där originalet har korta streck är inte prickar.
3. other: true om något annat är fel – en färg på fel ställe, en form som försvunnit eller blivit en annan, ett fält som fått fel färg. otherWhat: vad, kort.
summary: en mening på svenska om märket i maskor, som stickeriet kan läsa.`,
    user: "Bild 1: märket. Bild 2: märket i maskor.",
    schemaName: "crest_review",
    schema: REVIEW_SCHEMA,
    images: [a, b],
  });
  const read = r.texts.map((t) => {
    const want = texts.find((x) => plain(x.text) === plain(t.expected)) ?? texts.find((x) => plain(x.text).includes(plain(t.expected)) || plain(t.expected).includes(plain(x.text)));
    // En rak text ska läsas exakt; en text i en båge räcker det att den går att läsa.
    const same = plain(t.read) === plain(want?.text ?? t.expected);
    return { expected: want?.text ?? t.expected, read: t.read, ok: t.readable && (want && !want.straight ? true : same) };
  });
  const dots = r.dots ? r.dotsWhere.trim() || "detaljer har blivit prickar" : null;
  const other = r.other ? r.otherWhat.trim() || "något skiljer från märket" : null;
  return { ok: read.every((t) => t.ok) && !dots && !other, texts: read, dots, other, summary: r.summary.trim() };
}

/** Läsaren och granskaren med sparade svar, eller null utan nyckel. */
export function crestCheck(): CrestCheck | null {
  if (!hasOpenAIKey()) return null;
  return {
    texts: (image) =>
      remembered(`text-${hash(image)}`, () => readTexts(image), () => true).catch((e) => {
        console.error("halsduk/märkesläsaren:", errorMessage(e));
        return [];
      }),
    review: (original, knitted, texts) =>
      remembered(`granskning-${hash(original, knitted, JSON.stringify(texts))}`, () => reviewKnit(original, knitted, texts), () => true).catch((e) => {
        console.error("halsduk/märkesgranskaren:", errorMessage(e));
        return null;
      }),
  };
}
