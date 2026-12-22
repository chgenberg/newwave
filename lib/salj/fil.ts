import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { giltigaKorningar } from "@/lib/bildmallar/korning";
import { htmlTillBilder, htmlToPdf } from "@/lib/pdf";
import { saljbild } from "./bild";
import { type Filbild, skrivPptx } from "./pptx";
import { type Bildkalla, bilderna, bildnyckel, FORMAT, type Yta, ytaHtml } from "./yta";

/**
 * Säljmaterialet som filer: PDF för utskrift, bilder för skärm och en redigerbar PowerPoint. Alla görs av samma sidor
 * (./rita.ts), så att filen är det som visas. En fil görs en gång per innehåll och ligger sedan på disk, så att en delad
 * länk inte startar en webbläsare vid varje klick.
 */
export const FILER = { pdf: "application/pdf", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", zip: "application/zip" } as const;
export type Filslag = keyof typeof FILER;
export const isFilslag = (v: unknown): v is Filslag => typeof v === "string" && v in FILER;

const MAPP = path.join(process.cwd(), ".data", "salj");
/** Höjs när sidorna ritas annorlunda, så att sparade filer görs om. */
const VERSION = 3;

/** Tar bort de sparade filerna. De görs om när någon hämtar dem, så det går alltid att göra. */
export const glomFiler = () => rm(MAPP, { recursive: true, force: true });

/** Filer som är äldre än så tas bort: en ny görs varje gång materialet ändrats, och görs om när någon hämtar den. */
const DAGAR_KVAR = 14;
async function stadaGamla(): Promise<void> {
  const grans = Date.now() - DAGAR_KVAR * 86_400_000;
  for (const f of await readdir(MAPP).catch(() => [] as string[])) {
    const s = await stat(path.join(MAPP, f)).catch(() => null);
    if (s && s.mtimeMs < grans) await rm(path.join(MAPP, f), { force: true });
  }
}

/** Bilderna till sidorna, några åt gången. */
async function hamtaBilder(ytor: Yta[], companyId: string, storlek: (b: Bildkalla) => number, land?: string): Promise<Map<string, Filbild>> {
  const ut = new Map<string, Filbild>();
  const lista = bilderna(ytor);
  for (let i = 0; i < lista.length; i += 6)
    await Promise.all(
      lista.slice(i, i + 6).map(async (b) => {
        const f = await saljbild(b, companyId, storlek(b), land).catch((e) => (console.error("salj/bild", e instanceof Error ? e.message : e), null));
        if (f) ut.set(bildnyckel(b), f);
      }),
    );
  return ut;
}

/** Den största bredden bilden visas i, gånger två, så att den är skarp i utskrift. */
function storlekar(ytor: Yta[]): (b: Bildkalla) => number {
  const w = new Map<string, number>();
  for (const y of ytor) for (const d of y.delar) if (d.t === "bild") w.set(bildnyckel(d.kalla), Math.max(w.get(bildnyckel(d.kalla)) ?? 0, d.w));
  return (b) => Math.min(1920, Math.max(200, Math.round((w.get(bildnyckel(b)) ?? 400) * 2)));
}

const TOM = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
let typsnitt: Promise<string> | null = null;
const typsnittet = () => (typsnitt ??= readFile(path.join(process.cwd(), "app", "fonts", "schibsted-grotesk.woff2")).then((b) => `@font-face{font-family:"Schibsted Grotesk";src:url(data:font/woff2;base64,${b.toString("base64")}) format("woff2");font-weight:400 900}`, () => ""));

async function html(ytor: Yta[], bilder: Map<string, Filbild>, titel: string): Promise<string> {
  const { w, h } = FORMAT[ytor[0].format];
  const src = (b: Bildkalla) => {
    const f = bilder.get(bildnyckel(b));
    return f ? `data:image/${f.typ};base64,${f.data.toString("base64")}` : TOM;
  };
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
  return `<!doctype html><html lang="${ytor[0].sprak}"><head><meta charset="utf-8"><title>${esc(titel)}</title><style>${await typsnittet()}@page{size:${w}px ${h}px;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.sida{break-after:page;break-inside:avoid;width:${w}px;height:${h}px;overflow:hidden}.sida:last-child{break-after:auto}</style></head><body>${ytor.map((y) => `<div class="sida">${ytaHtml(y, src)}</div>`).join("")}</body></html>`;
}

const pagaende = new Map<string, Promise<Buffer>>();
/** Webbläsaren startas för en fil åt gången: en katalog kan ta mycket minne. */
let ko: Promise<unknown> = Promise.resolve();
const iKo = <T>(gor: () => Promise<T>): Promise<T> => {
  const p = ko.then(gor, gor);
  ko = p.catch(() => undefined);
  return p;
};

export type Dokumentfil = { ytor: Yta[]; companyId: string; titel: string; av: string; farger: string[]; land?: string };

/** Körningarna i bildmallarna vars bilder står på sidorna men inte får visas i dag: rätten till fotot har gått ut, eller så är de borttagna. */
async function utgangna(d: Dokumentfil): Promise<string[]> {
  const korningar = [...new Set(bilderna(d.ytor).flatMap((b) => (b.k === "mall" ? [b.run] : [])))];
  if (!korningar.length) return [];
  const giltiga = await giltigaKorningar(d.companyId);
  return korningar.filter((k) => !giltiga.has(k));
}

/**
 * Filen i ett slag, ur disken när samma innehåll redan är gjort. Rätten till fotona prövas varje gång: har den gått ut
 * sedan sidorna ritades blir nyckeln en annan, så att den färdiga filen inte lämnas ut och den nya görs utan bilden.
 */
export async function saljfil(d: Dokumentfil, slag: Filslag): Promise<Buffer> {
  if (!d.ytor.length) throw new Error("Det finns inga sidor.");
  const ute = await utgangna(d);
  const nyckel = createHash("sha256").update(JSON.stringify([VERSION, slag, d, ...(ute.length ? [ute] : [])])).digest("hex").slice(0, 40);
  const fil = path.join(MAPP, `${nyckel}.${slag}`);
  const finns = await readFile(fil).catch(() => null);
  if (finns) return finns;
  let p = pagaende.get(nyckel);
  if (!p) {
    p = iKo(async () => {
      const bilder = await hamtaBilder(d.ytor, d.companyId, storlekar(d.ytor), d.land);
      const data =
        slag === "pptx"
          ? await skrivPptx(d.ytor, async (b) => bilder.get(bildnyckel(b)) ?? null, { titel: d.titel, av: d.av, farger: d.farger })
          : slag === "pdf"
            ? await htmlToPdf(await html(d.ytor, bilder, d.titel))
            : await bildzip(await htmlTillBilder(await html(d.ytor, bilder, d.titel), ".sida", FORMAT[d.ytor[0].format]), d.titel);
      // Saknas en bild som ska vara med sparas inte filen: nästa gång kan den finnas. Filen utan ett foto vars rätt gått ut
      // sparas aldrig: förlängs rätten medan filen väntar på sin tur är fotot med, och då låg det kvar här när den går ut igen.
      if (!ute.length && bilder.size === bilderna(d.ytor).length) {
        // Disken är bara ett mellanlager: går det inte att skriva dit lämnas filen ut ändå.
        await (async () => {
          await mkdir(MAPP, { recursive: true });
          await writeFile(`${fil}.tmp`, data);
          await rename(`${fil}.tmp`, fil);
          await stadaGamla();
        })().catch((e) => console.error("salj/fil", e instanceof Error ? e.message : e));
      }
      return data;
    });
    pagaende.set(nyckel, p);
    void p.finally(() => pagaende.delete(nyckel)).catch(() => undefined);
  }
  return p;
}

const bildzip = (sidor: Buffer[], titel: string) => {
  const z = new JSZip();
  sidor.forEach((b, i) => z.file(`${filnamn(titel)}-${String(i + 1).padStart(2, "0")}.jpg`, b));
  return z.generateAsync({ type: "nodebuffer", compression: "STORE" });
};

export const filnamn = (s: string) =>
  s
    .toLocaleLowerCase("sv-SE")
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70) || "saljmaterial";
