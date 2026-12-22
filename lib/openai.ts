import OpenAI, { toFile } from "openai";
import { type AiFunktion, aiPa } from "@/lib/ai/lage";
import { aiVem, loggaAi } from "@/lib/ai/logg";
import { markeraAi } from "@/lib/ai/markning";
import { aiSammanhang } from "@/lib/ai/sammanhang";
import { VisaFel } from "@/lib/fel";

/**
 * Den enda vägen till AI-modellerna. Varje anrop anger sin funktion (lib/ai/funktioner.ts): omkopplaren prövas för
 * bolaget bakom anropet, och användningen loggas (lib/ai/logg.ts), också när anropet misslyckas. Ett anrop utan namn
 * är halsduksagentens: dess filer (lib/scarf*, app/api/v1/scarf) ändras inte, och tests/ai-omkopplare.test.ts vakar
 * över att inget annat anropar utan namn.
 */
const UTAN_NAMN: AiFunktion = "halsduk";

export const TEXT_MODEL = process.env.OPENAI_TEXT_MODEL || "gpt-6-astra";
export const IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.5-sunburst";
export const IMAGE_QUALITY = (process.env.OPENAI_IMAGE_QUALITY || "medium") as "low" | "medium" | "high";

/** Finns nyckeln, och är funktionen påslagen (lib/ai/lage.ts) i bolaget? Allt som använder AI frågar här först. Utan bolag gäller sammanhangets, annars Craft. */
export const hasOpenAIKey = (funktion: AiFunktion = UTAN_NAMN, bolag?: string | null) => Boolean(process.env.OPENAI_API_KEY) && aiPa(funktion, bolag ?? aiSammanhang()?.companyId);

export class AiAvstangd extends VisaFel {
  constructor() {
    super("AI-funktionen är avstängd.");
  }
}

const GRENAR = { responses: ["create"], images: ["generate", "edit"], moderations: ["create"] } as const;
/** Det av klienten som används. Allt annat är stängt, så att inget anrop går förbi omkopplaren och loggen. */
export type AiKlient = Pick<OpenAI, keyof typeof GRENAR>;

/** Ett fel från modellen som en kort kod i loggen. Texten kan citera det som skickades och står därför inte där. */
const felkod = (e: unknown) => (e instanceof OpenAI.APIError ? { status: e.status ?? null, kod: e.code ?? e.name } : { kod: e instanceof Error ? e.name : "fel" });

async function anropa<T>(funktion: AiFunktion, modell: string, kor: () => Promise<T>): Promise<T> {
  const vilka = await aiVem();
  if (!aiPa(funktion, vilka.companyId)) throw new AiAvstangd();
  const start = Date.now();
  try {
    const svar = await kor();
    await loggaAi({ funktion, modell, utfall: "klart", ms: Date.now() - start }, vilka);
    return svar;
  } catch (e) {
    await loggaAi({ funktion, modell, utfall: "fel", ms: Date.now() - start, detalj: felkod(e) }, vilka);
    throw e;
  }
}

/** Klienten med omkopplaren och loggen runt varje anrop. Egen funktion, så att testerna kan ge en låtsad klient. */
export function vaktad(klient: AiKlient, funktion: AiFunktion): AiKlient {
  const gren = (namn: keyof typeof GRENAR) =>
    Object.fromEntries(
      GRENAR[namn].map((metod) => [
        metod,
        (...args: unknown[]) => {
          const del = klient[namn] as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
          return anropa(funktion, String((args[0] as { model?: unknown } | undefined)?.model ?? "okänd"), () => del[metod](...args));
        },
      ]),
    );
  return { responses: gren("responses"), images: gren("images"), moderations: gren("moderations") } as unknown as AiKlient;
}

const g = globalThis as unknown as { nwOpenAi?: AiKlient };
/** Byter klient (testerna). Null = den riktiga. */
export const sattAiKlient = (k: AiKlient | null) => {
  g.nwOpenAi = k ?? undefined;
};

/** Modellerna för en AI-funktion. Kastar när funktionen är avstängd, också för anrop som inte frågade hasOpenAIKey() först. */
export function openai(funktion: AiFunktion = UTAN_NAMN): AiKlient {
  if (!aiPa(funktion, aiSammanhang()?.companyId)) throw new AiAvstangd();
  g.nwOpenAi ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return vaktad(g.nwOpenAi, funktion);
}

export async function generateJson<T>(opts: {
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
  /** Bilder (JPG eller PNG) som modellen får se efter texten, i den här ordningen. */
  images?: Buffer[];
  /** AI-funktionen anropet hör till (lib/ai/funktioner.ts). */
  ai?: AiFunktion;
}): Promise<T> {
  const picture = (buf: Buffer) => ({ type: "input_image" as const, detail: "high" as const, image_url: `data:image/${buf[0] === 0x89 ? "png" : "jpeg"};base64,${buf.toString("base64")}` });
  const res = await openai(opts.ai).responses.create({
    model: TEXT_MODEL,
    input: [
      { role: "system", content: opts.system },
      { role: "user", content: opts.images?.length ? [{ type: "input_text" as const, text: opts.user }, ...opts.images.map(picture)] : opts.user },
    ],
    text: {
      format: { type: "json_schema", name: opts.schemaName, schema: opts.schema, strict: true },
    },
  });
  return JSON.parse(res.output_text) as T;
}

export async function generateTransparentPng(prompt: string, ai: AiFunktion): Promise<Buffer> {
  const res = await openai(ai).images.generate({
    model: IMAGE_MODEL,
    prompt,
    size: "1024x1024",
    quality: IMAGE_QUALITY,
    background: "transparent",
    output_format: "png",
  });
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) throw new VisaFel("Bildmodellen returnerade ingen bild");
  return markeraAi(Buffer.from(b64, "base64"));
}

export async function generatePhoto(prompt: string, ai: AiFunktion, size: "1024x1536" | "1024x1024" = "1024x1536") {
  const res = await openai(ai).images.generate({ model: IMAGE_MODEL, prompt, size, quality: IMAGE_QUALITY, output_format: "jpeg" });
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) throw new VisaFel("Bildmodellen returnerade ingen bild");
  return markeraAi(Buffer.from(b64, "base64"));
}

export async function editWithMask(image: Buffer, mask: Buffer, prompt: string, ai: AiFunktion, size: "1024x1536" | "1024x1024" = "1024x1536") {
  const res = await openai(ai).images.edit({
    model: IMAGE_MODEL,
    image: await toFile(image, "photo.png", { type: "image/png" }),
    mask: await toFile(mask, "mask.png", { type: "image/png" }),
    prompt,
    size,
    quality: IMAGE_QUALITY,
    output_format: "png",
  });
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) throw new VisaFel("Bildmodellen returnerade ingen bild");
  return markeraAi(Buffer.from(b64, "base64"));
}

export async function editWithReference(prompt: string, reference: Buffer, ai: AiFunktion, size: "1024x1536" | "1024x1024" = "1024x1536") {
  const res = await openai(ai).images.edit({
    model: IMAGE_MODEL,
    image: await toFile(reference, "reference.png", { type: "image/png" }),
    prompt,
    size,
    quality: IMAGE_QUALITY,
    output_format: "jpeg",
  });
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) throw new VisaFel("Bildmodellen returnerade ingen bild");
  return markeraAi(Buffer.from(b64, "base64"));
}

export function errorMessage(err: unknown) {
  if (err instanceof OpenAI.APIError) return `OpenAI ${err.status ?? ""}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}
