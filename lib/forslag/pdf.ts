import { villkor } from "@/lib/b2b/order";
import { fetchImage, internCtx } from "@/lib/poc/content";
import { htmlToPdf } from "@/lib/pdf";
import { type Forslag, forslagetsRader } from "./forslag";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE")} kr`;

/** Förslaget som PDF i A4, i mallens form: rubriken, meddelandet, produkterna med bild och pris, och villkoren. */
export async function forslagPdf(f: Forslag): Promise<Buffer> {
  const [rader, v, at] = await Promise.all([forslagetsRader(f), villkor(f.companyId), internCtx()]);
  const bilder = await Promise.all(rader.map(async (r) => (r.mockupUrl ? await fetchImage(r.mockupUrl, at).catch(() => null) : null)));
  const kort = rader
    .map((r, i) => {
      const b = bilder[i];
      const src = b ? `data:${b[0] === 0x89 ? "image/png" : "image/jpeg"};base64,${b.toString("base64")}` : "";
      return `<div class="kort"><div class="bild">${src ? `<img src="${src}">` : ""}</div><p class="namn">${esc(r.title)}</p>${f.visaPriser ? `<p class="pris">${r.pris === null ? (r.egen ? "Pris saknas" : "Pris från New Wave") : `${kr(r.pris)} / st`}</p>` : ""}<p class="dam">Minst ${r.minQty} st${f.visaPriser ? " · exkl. moms" : ""}</p></div>`;
    })
    .join("");
  const datum = new Date().toLocaleDateString("sv-SE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Stockholm" });
  const html = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><style>
@page { size: A4; margin: 18mm 16mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 400 11pt/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #111; }
.oga { font: 600 8pt/1.4 ui-monospace, Menlo, monospace; letter-spacing: .2em; text-transform: uppercase; color: #6F6B63; }
.oga::before { content: ""; display: inline-block; width: 18px; height: 2px; background: #111; vertical-align: middle; margin-right: 8px; }
h1 { margin: 8px 0 0; font: 800 26pt/1.05 -apple-system, "Helvetica Neue", Arial, sans-serif; letter-spacing: -.04em; }
.medd { margin: 14px 0 0; white-space: pre-line; max-width: 150mm; }
.meta { margin: 6px 0 0; color: #6F6B63; font-size: 9.5pt; }
.rutnat { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-top: 18px; }
.kort { border: 1px solid rgba(17,17,17,.12); border-radius: 12px; padding: 10px; break-inside: avoid; }
.bild { height: 46mm; display: flex; align-items: center; justify-content: center; background: #fff; }
.bild img { max-width: 100%; max-height: 100%; object-fit: contain; }
.namn { margin: 8px 0 0; font-weight: 700; }
.pris { margin: 2px 0 0; font-weight: 700; }
.dam { margin: 2px 0 0; color: #6F6B63; font-size: 9pt; }
.villkor { margin-top: 18px; color: #6F6B63; font-size: 8.5pt; }
</style></head><body>
<p class="oga">${esc(f.clubName)}</p>
<h1>${esc(f.rubrik)}</h1>
<p class="meta">${esc(f.saljare)} · ${datum}</p>
${f.meddelande ? `<p class="medd">${esc(f.meddelande)}</p>` : ""}
<div class="rutnat">${kort}</div>
<p class="villkor">${esc(v.villkor)}</p>
</body></html>`;
  return htmlToPdf(html);
}
