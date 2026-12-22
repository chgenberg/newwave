import { fileSlug } from "@/lib/newwave/printFiles";
import { htmlToPdf } from "@/lib/pdf";
import { kontrolleraTryckPdf, tryckPdf } from "@/lib/nwg/pdf";
import { personligText, type PersonligtTryck } from "./regler";
import { ritaTrycktext, tryckplagg, type Persontryck } from "./tryck";

/**
 * Tryckfilerna för namn och nummer i en order: en PDF per person och yta (sidan är trycket i skala 1:1, vektor, utan
 * bakgrund), och ett blad som visar vem som får vad. Allt ritas ur det som frystes på orderraden när ordern lades.
 */

export type Namnrad = { id: string; title: string; size?: string | null; qty: number; spec: unknown; personlig: PersonligtTryck };
export type Namnfil = { name: string; label: string; data: Buffer; /** Raden filen hör till; bladet hör till alla. */ rad?: string };

const cm = (mm: number) => (Math.round(mm) / 10).toLocaleString("sv-SE", { minimumFractionDigits: 1 });
const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type Klar = { rad: Namnrad; farg: string; hex: string; tryck: (Persontryck & { fil: string })[]; fel?: string };

/** Bladet: en rad per person med plagget, storleken, namnet, numret, trycket och filen. */
function blad(rubrik: string, klara: Klar[]): string {
  const rader = klara
    .map(({ rad, farg, hex, tryck, fel }) => {
      const celler = fel ? `<b>Filen saknas: ${html(fel)}</b>` : tryck
        .map((t) => `<div class="tryck"><span class="ruta" style="background:${hex}">${t.svg.replace(/ width="[\d.]+" height="[\d.]+"/, "")}</span><span>${html(t.ytnamn)}, ${cm(t.breddMm)} × ${cm(t.hojdMm)} cm<br>${t.franOverkantCm.toLocaleString("sv-SE")} cm från överkanten<br><b>${html(t.fil)}</b></span></div>`)
        .join("");
      return `<tr><td class="stor">${html(rad.personlig.namn || "–")}</td><td class="stor">${html(rad.personlig.nummer ?? "–")}</td><td class="stor">${html(rad.size || "One size")}</td><td class="stor">${rad.qty}</td><td>${html(rad.title)}<br>${html(farg)}</td><td>${celler}</td></tr>`;
    })
    .join("");
  const antal = klara.reduce((s, k) => s + k.rad.qty, 0);
  return `<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:12mm}body{font:10pt/1.35 Helvetica,Arial,sans-serif;color:#111;margin:0}h1{font-size:15pt;margin:0 0 1mm}p{margin:0 0 5mm;color:#555}table{width:100%;border-collapse:collapse}th{font-size:8.5pt;text-align:left;color:#555;font-weight:600;border-bottom:1px solid #111;padding:1.5mm 2mm 1.5mm 0}td{border-bottom:1px solid #ddd;padding:2.5mm 2mm 2.5mm 0;vertical-align:top;font-size:9pt}tr{break-inside:avoid}.stor{font-size:11pt;font-weight:700}.tryck{display:flex;gap:3mm;align-items:center;margin-bottom:1mm;font-size:8pt}.tryck b{font-weight:600;word-break:break-all}.ruta{flex:none;display:flex;align-items:center;justify-content:center;width:26mm;height:15mm;border-radius:1mm;padding:1.5mm;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}.ruta svg{width:100%;height:100%}</style><h1>Namn och nummer</h1><p>${html(rubrik)} · ${antal} plagg</p><table><thead><tr><th>Namn</th><th>Nummer</th><th>Storlek</th><th>Antal</th><th>Plagg</th><th>Tryck</th></tr></thead><tbody>${rader}</tbody></table>`;
}

/** Tryckfilens namn för en rad (ordningen bland raderna med namn) och en yta. */
export const namnfil = (i: number, rad: Pick<Namnrad, "size" | "personlig">, yta: string) => `namn-${String(i + 1).padStart(2, "0")}-${[fileSlug(personligText(rad.personlig)), fileSlug(rad.size ?? ""), yta].filter(Boolean).join("-")}.pdf`;

/**
 * Filerna för raderna med namn eller nummer. En rad som inte går att rita får ingen fil och står i `fel` och på
 * bladet, så att ingen blir utan sitt namn i tysthet; de övriga byggs ändå.
 */
export async function namnfiler(rader: Namnrad[], rubrik: string): Promise<{ filer: Namnfil[]; fel: { rad: string; text: string }[] }> {
  const filer: Namnfil[] = [];
  const klara: Klar[] = [];
  const fel: { rad: string; text: string }[] = [];
  for (const [i, rad] of rader.entries()) {
    const vem = personligText(rad.personlig);
    const plagg = tryckplagg(rad.spec);
    const klar: Klar = { rad, farg: plagg?.farg.namn ?? "", hex: plagg?.farg.hex ?? "#FFFFFF", tryck: [] };
    klara.push(klar);
    try {
      if (!plagg || !rad.personlig.tryck?.length) throw new Error("trycket saknas på orderraden");
      const egna: Namnfil[] = [];
      for (const t of rad.personlig.tryck) {
        const r = await ritaTrycktext(plagg.nr, t, rad.personlig);
        if (!r) continue;
        if ("fel" in r) throw new Error(r.fel);
        const fil = namnfil(i, rad, r.yta);
        const data = await tryckPdf({ svg: r.svg, breddMm: r.breddMm, hojdMm: r.hojdMm });
        const koll = kontrolleraTryckPdf(data, r.breddMm, r.hojdMm);
        if (!koll.ok) throw new Error(koll.problem.join(". "));
        egna.push({ name: fil, label: `${vem}${rad.size ? `, ${rad.size}` : ""}: ${r.ytnamn.toLowerCase()}, ${cm(r.breddMm)} × ${cm(r.hojdMm)} cm`, data, rad: rad.id });
        klar.tryck.push({ ...r, fil });
      }
      if (!egna.length) throw new Error("trycket är tomt");
      filer.push(...egna);
    } catch (e) {
      const text = e instanceof Error ? e.message : "okänt fel";
      klar.fel = text;
      fel.push({ rad: rad.id, text: `${vem}: ${text}` });
    }
  }
  if (klara.length) {
    const pdf = await htmlToPdf(blad(rubrik, klara)).catch((e) => (console.error("namn/filer bladet", e instanceof Error ? e.message : e), null));
    if (pdf) filer.push({ name: "namnlista.pdf", label: "Namn och nummer: vem som får vad", data: pdf });
    else fel.push({ rad: rader[0].id, text: "bladet med namnen gick inte att göra" });
  }
  return { filer, fel };
}
