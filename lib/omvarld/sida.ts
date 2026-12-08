import { assertPublicUrl, fetchHtml } from "@/lib/news";

/**
 * Läser en träffs sida: rubrik, ingress, publiceringsdatum, brödtext, antal ord och utdrag runt sökordet – som i en
 * pressbevakning. Adressen kontrolleras först (inga interna adresser), och sidan hämtas med vanlig webbläsarsträng.
 */

export type Sida = { url: string; rubrik: string; ingress: string; sajt: string; publicerad: string | null; text: string; ord: number };

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
const strip = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** ÅÅÅÅ-MM-DD ur ett datum i valfritt rimligt format, eller null. */
export function somDatum(s: string | null | undefined): string | null {
  if (!s) return null;
  const iso = s.match(/(20\d\d)-(\d\d)-(\d\d)/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 2000 ? null : d.toISOString().slice(0, 10);
}

export async function lasSida(raw: string): Promise<Sida> {
  const { html, finalUrl } = await fetchHtml(await assertPublicUrl(raw));
  const meta: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const key = tag.match(/(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const content = tag.match(/content\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/content\s*=\s*'([^']*)'/i)?.[1];
    if (key && content && !meta[key]) meta[key] = decode(content);
  }
  let body = "";
  let ldDatum = "";
  for (const [, json] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const b = json.match(/"articleBody"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (b && !body) {
      try {
        body = JSON.parse(`"${b[1]}"`);
      } catch {
        /* trasig JSON – brödtexten tas ur sidan i stället */
      }
    }
    ldDatum ||= json.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1] ?? "";
  }
  if (!body) {
    const del = html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html;
    body = [...del.replace(/<(script|style|nav|footer|header)[\s\S]*?<\/\1>/gi, " ").matchAll(/<(p|li|h2|h3)[^>]*>([\s\S]*?)<\/\1>/gi)]
      .map(([, , p]) => strip(p))
      .filter((p) => p.length > 30 && !/cookie|samtycke|consent|prenumer|logga in|inloggad|användarvillkor/i.test(p))
      .join("\n");
  }
  body = body.replace(/[ \t]+/g, " ").trim();
  const tid = html.match(/<time[^>]+datetime\s*=\s*["']([^"']+)["']/i)?.[1];
  const publicerad = somDatum(meta["article:published_time"] || meta["og:published_time"] || meta["datepublished"] || ldDatum || meta["pubdate"] || meta["publish-date"] || meta["date"] || meta["dc.date"] || meta["dcterms.created"] || tid);
  const rubrik = meta["og:title"] || strip(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "") || strip(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  return {
    url: finalUrl.toString(),
    rubrik,
    ingress: (meta["og:description"] || meta["description"] || "").slice(0, 400),
    sajt: meta["og:site_name"] || finalUrl.hostname.replace(/^www\./, ""),
    publicerad,
    text: body.slice(0, 20_000),
    ord: body ? body.split(/\s+/).length : 0,
  };
}

/** Sökordet som ord – också i genitiv och sammansättningar (Crafts, Craft-tröjan) men inte inne i andra ord (Minecraft). */
export function sokordRegex(sokord: string, flaggor = "iu"): RegExp {
  const ord = sokord.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${ord}(?:s|['’:]s)?(?![\\p{L}\\p{N}])`, flaggor);
}

/** Högst två utdrag runt sökordet ur texten, med "…" där texten är avkortad – som i en pressbevakning. */
export function utdrag(text: string, sokord: string, max = 2): string {
  const re = sokordRegex(sokord, "giu");
  const delar: string[] = [];
  let sista = -1;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i < sista) continue;
    let a = Math.max(0, i - 90);
    let b = Math.min(text.length, i + m[0].length + 110);
    if (a > 0) a = text.indexOf(" ", a) + 1 || a;
    if (b < text.length) b = text.lastIndexOf(" ", b) > i ? text.lastIndexOf(" ", b) : b;
    delar.push(`${a > 0 ? "…" : ""}${text.slice(a, b).replace(/\s+/g, " ").trim()}${b < text.length ? "…" : ""}`);
    sista = b;
    if (delar.length >= max) break;
  }
  return delar.join(" ");
}
