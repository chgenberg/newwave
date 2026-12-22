import { Readable } from "node:stream";
import JSZip from "jszip";
import { AI_FUNKTIONSLISTA, AI_LEVERANTOR, AI_REGISTER } from "@/lib/ai/funktioner";
import { aiLage } from "@/lib/ai/lage";
import { OMKOPPLARHANDELSER, ROLLHANDELSER } from "@/lib/konto/handelser";
import { bolagetsAnvandare } from "@/lib/konto/repo";
import { harRatt, justerbara, RATT_NAMN, ROLL_NAMN, rollensRatt } from "@/lib/konto/roller";
import { query } from "@/lib/poc/db";
import { csvHuvud, csvRad } from "./csv";
import { type AiRad, allAiAnvandning, allaHandelser, type HistorikRad, type Period } from "./rader";

/**
 * Revisionsunderlaget för hela bolaget (leverantörssvaret 5.6, AI-riktlinjerna §12): händelserna och AI-användningen i
 * perioden, vem som har vilken roll, och hur rollerna och omkopplarna har ändrats. En ZIP med tabellfiler som skrivs
 * medan den laddas ner, så att den inte har något tak: varje rad i perioden är med, och las-mig.txt säger hur många.
 */

const HANDELSEKOLUMNER = ["tid_utc", "id", "slag", "handelse", "text", "vem_id", "vem", "design", "klubb", "produkt", "galler", "ai_funktion", "ai_modell", "detalj"] as const;
const handelseceller = (r: HistorikRad) => [r.at, r.id, r.typ === "design" ? "design" : "konto", r.handelse, r.text, r.vemId, r.vem, r.design, r.klubb, r.produkt, r.galler, r.ai?.funktion, r.ai?.modell, Object.keys(r.detalj).length ? r.detalj : ""];

const AIKOLUMNER = ["tid_utc", "id", "funktion", "namn", "leverantor", "modell", "utfall", "antal", "vem_id", "vem", "design", "klubb", "produkt", "wordmark", "godkand_av", "godkand_utc", "harledd", "detalj"] as const;
const aiceller = (r: AiRad) => [r.at, r.id, r.funktion, r.namn, AI_LEVERANTOR, r.modell, r.utfallText, r.antal, r.vemId, r.vem, r.design, r.klubb, r.produkt, r.wordmark, r.godkandAv, r.godkandAt, r.harledd ? "ja" : "nej", Object.keys(r.detalj).length ? r.detalj : ""];

const jaNej = (v: boolean) => (v ? "ja" : "nej");
const lokal = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" });

export type Revisionsval = Period & { bolag: string; vem: string };

/** Filens namn: bolaget och perioden. */
export const revisionsnamn = (v: Revisionsval, nu = new Date()) => `revision-${v.bolag}-${v.fran ? v.fran.toISOString().slice(0, 10) : "start"}-${(v.till ? new Date(v.till.getTime() - 1) : nu).toISOString().slice(0, 10)}.zip`;

/** Underlaget som en ström. Ett fel på vägen avbryter nedladdningen: en halv fil ser aldrig hel ut. */
export async function revisionsunderlag(v: Revisionsval): Promise<ReadableStream<Uint8Array>> {
  const [[bolaget], anvandare, ai, [start]] = await Promise.all([
    query<{ name: string }>("SELECT name FROM companies WHERE id = $1", [v.bolag]),
    bolagetsAnvandare(v.bolag),
    aiLage(v.bolag),
    query<{ at: Date | null }>("SELECT min(at) AS at FROM ai_anvandning WHERE company_id = $1", [v.bolag]),
  ]);
  const period: Period = { fran: v.fran, till: v.till };
  // Rollerna och omkopplarna behöver sin historia från början för att läget i perioden ska gå att läsa ut.
  const franBorjan: Period = { till: v.till };
  const antal: Record<string, number> = {};
  const zip = new JSZip();

  const strom = (namn: string, rader: () => AsyncGenerator<string>) =>
    zip.file(
      namn,
      Readable.from(
        (async function* () {
          for await (const del of rader()) yield Buffer.from(del, "utf8");
        })(),
        { objectMode: false },
      ),
    );
  const handelsefil = (namn: string, p: Period, bara?: readonly string[]) =>
    strom(namn, async function* () {
      antal[namn] = 0;
      yield csvHuvud(HANDELSEKOLUMNER);
      for await (const rader of allaHandelser(v.bolag, p, bara)) {
        antal[namn] += rader.length;
        yield rader.map((r) => csvRad(handelseceller(r))).join("");
      }
    });

  handelsefil("handelser.csv", period);
  strom("ai-anvandning.csv", async function* () {
    antal["ai-anvandning.csv"] = 0;
    yield csvHuvud(AIKOLUMNER);
    for await (const rader of allAiAnvandning(v.bolag, period)) {
      antal["ai-anvandning.csv"] += rader.length;
      yield rader.map((r) => csvRad(aiceller(r))).join("");
    }
  });
  handelsefil("roller-historik.csv", franBorjan, ROLLHANDELSER);
  handelsefil("omkopplare-historik.csv", franBorjan, OMKOPPLARHANDELSER);

  zip.file(
    "anvandare.csv",
    csvHuvud(["id", "namn", "epost", "roll", "kommer_fran", "avstangd", "andrade_rattigheter", "senast_inne_utc"]) +
      anvandare
        .map((u) => {
          const andrade = justerbara(u.role).filter((r) => harRatt(u.behorigheter, r) !== rollensRatt(u.role, r));
          return csvRad([u.id, u.name, u.email, ROLL_NAMN[u.role], u.source === "entra" ? "Microsoft" : "inbjudan", jaNej(u.avstangd || u.status === "avstangd"), andrade.map((r) => `${RATT_NAMN[r]}: ${jaNej(harRatt(u.behorigheter, r))}`).join(", "), u.lastLoginAt]);
        })
        .join(""),
  );
  zip.file(
    "ai-funktioner.csv",
    csvHuvud(["funktion", "namn", "pa", "gor", "far", "leverantor", "godkand_av", "godkand_utc"]) +
      AI_FUNKTIONSLISTA.map((f) => csvRad([f, AI_REGISTER[f].namn, jaNej(ai.pa && ai.funktioner[f]), AI_REGISTER[f].gor, AI_REGISTER[f].far, AI_LEVERANTOR, ai.godkanda[f]?.av, ai.godkanda[f]?.at])).join(""),
  );

  const nu = new Date();
  // Sist, när raderna är räknade.
  strom("las-mig.txt", async function* () {
    const slut = v.till && v.till < nu ? new Date(v.till.getTime() - 1) : nu;
    yield [
      `Revisionsunderlag för ${bolaget?.name ?? v.bolag}`,
      `Hämtat ${lokal(nu)} av ${v.vem} ur Next Wave.`,
      `Perioden: ${v.fran ? lokal(v.fran) : "från början"} till ${lokal(slut)}, svensk tid. Tiderna i filerna är UTC.`,
      "",
      "Inget är utelämnat i perioden: alla rader är med.",
      `- handelser.csv: ${antal["handelser.csv"] ?? 0} rader. Vad som hänt med designerna och kontona, vem och när.`,
      `- ai-anvandning.csv: ${antal["ai-anvandning.csv"] ?? 0} rader. Varje gång AI använts: funktion, modell, vem, utfall och vem som godkände.`,
      `- roller-historik.csv: ${antal["roller-historik.csv"] ?? 0} rader. Alla ändringar av roller och rättigheter, från början till periodens slut.`,
      `- omkopplare-historik.csv: ${antal["omkopplare-historik.csv"] ?? 0} rader. Alla ändringar av AI-omkopplarna, publiceringen och kanalerna, från början till periodens slut.`,
      `- anvandare.csv: ${anvandare.length} rader. Användarna och deras roller när filen hämtades.`,
      `- ai-funktioner.csv: ${AI_FUNKTIONSLISTA.length} rader. AI-funktionerna, vad de gör, om de är på och vem som godkänt dem när filen hämtades.`,
      "",
      `AI-loggen skrivs ${start?.at ? `sedan ${lokal(start.at)}` : "från första användningen"}. Rader med "ja" i kolumnen harledd är äldre och hämtade ur andra sparade uppgifter: där kan vem och godkännandet saknas.`,
      "Prompter och svar sparas inte. IP-adresser sparas inte i loggen: person, tid och händelse räcker för revisionen.",
      "",
    ].join("\r\n");
  });

  const ut = zip.generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "DEFLATE" });
  // JSZip ger en äldre sorts ström; lindad i en vanlig följer ett fel och en avbruten nedladdning med hela vägen.
  return Readable.toWeb(new Readable().wrap(ut)) as unknown as ReadableStream<Uint8Array>;
}
