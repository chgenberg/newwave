/**
 * En sida i säljmaterialet som ett bord med texter, bilder och rutor på bestämda platser (lib/salj/rita.ts). Samma sida
 * visas i webbläsaren, skrivs som PDF och bild, och blir en sida i PowerPoint (./pptx.ts) med riktiga textrutor. Måtten
 * är i bildpunkter vid 96 per tum: 16:9 är 1280 × 720 och A4 794 × 1123. Ren data och HTML, utan server.
 */

export const FORMAT = { bred: { w: 1280, h: 720 }, a4: { w: 794, h: 1123 } } as const;
export type Sidformat = keyof typeof FORMAT;

/** Var bilden kommer ifrån. Adressen avgörs av den som visar sidan: en signerad adress på nätet, eller filen själv. */
export type Bildkalla =
  | { k: "mockup"; url: string; /** Ett förslag till en ny kund: bilden märks. */ forslag?: true }
  | { k: "marke"; klubb: string; /** Den nya kundens sparade uppgifter (lib/register/ritklubb.ts). */ profil?: string }
  | { k: "mall"; run: string; klubb: string; at: string }
  | { k: "ai"; utkast: string; url: string }
  | { k: "qr"; text: string };

export type Stycke = { t: string; fet?: boolean; farg?: string; storlek?: number; /** Punkt framför. */ punkt?: boolean; /** Luft efter, i bildpunkter. */ efter?: number };
type Plats = { x: number; y: number; w: number; h: number };
export type TextDel = Plats & {
  t: "text";
  stycken: Stycke[];
  storlek: number;
  farg: string;
  fet?: boolean;
  just?: "v" | "m" | "h";
  lodrat?: "u" | "m" | "n";
  sparr?: number;
  rad?: number;
  /** Sidans rubrik: blir rubrikens plats i PowerPoint, så att den syns i dispositionen. */
  rubrik?: true;
  lank?: string;
};
export type BildDel = Plats & { t: "bild"; kalla: Bildkalla; alt: string; /** "hel": hela bilden syns, "fyll": bilden fyller rutan. */ fyll?: "hel" | "fyll"; /** Bilden är högre än bred: för beskärningen i PowerPoint. */ kvot?: number; radie?: number };
export type RutDel = Plats & { t: "ruta"; farg: string; radie?: number; kant?: string };
export type TabellDel = Plats & { t: "tabell"; kolumner: { w: number; just?: "v" | "h" }[]; huvud: string[]; rader: string[][]; radh: number; storlek: number; farg: string; dov: string; linje: string };
export type Del = TextDel | BildDel | RutDel | TabellDel;
/** `sida`: innehållet som sidan ritats av (lib/salj/sidor.ts); ett innehåll kan bli flera sidor. */
export type Yta = { sida: string; format: Sidformat; bakgrund: string; sprak: "sv" | "de"; namn: string; delar: Del[] };

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Bara färgvärden får stå i stilen: färgerna kommer ur klubbregistret och ur det kunden skriver. */
const farg = (f: string) => (/^#[0-9a-f]{6}$/i.test(f) ? f : "#111111");
const lank = (l: string | undefined) => (l && /^(https?:|mailto:|tel:)/i.test(l) ? l : undefined);

/** Enkla citattecken: raden står i ett style-attribut. */
const FONT = "'Schibsted Grotesk', var(--font-nw, Arial), Arial, 'Liberation Sans', sans-serif";

/**
 * Sidan som HTML i sin egen storlek, eller i rutans med `skala` (bredden är då hundra procent av rutan, och måtten
 * räknas i den: `cqw`). `src` ger bildens adress.
 */
export function ytaHtml(y: Yta, src: (b: Bildkalla, bredd: number) => string, skala = false): string {
  const { w, h } = FORMAT[y.format];
  const m = (v: number) => (skala ? `${Math.round((v / w) * 1e5) / 1e3}cqw` : `${Math.round(v * 100) / 100}px`);
  const plats = (d: Plats) => `position:absolute;left:${m(d.x)};top:${m(d.y)};width:${m(d.w)};height:${m(d.h)}`;
  const delar = y.delar.map((d) => {
    if (d.t === "ruta") return `<div style="${plats(d)};background:${farg(d.farg)};${d.radie ? `border-radius:${m(d.radie)};` : ""}${d.kant ? `box-shadow:inset 0 0 0 1px ${farg(d.kant)};` : ""}"></div>`;
    if (d.t === "bild") return `<img src="${esc(src(d.kalla, d.w))}" alt="${esc(d.alt)}" ${skala ? 'loading="lazy" ' : ""}style="${plats(d)};max-width:none;object-fit:${d.fyll === "fyll" ? "cover" : "contain"};${d.radie ? `border-radius:${m(d.radie)};` : ""}">`;
    if (d.t === "tabell") {
      const cell = (t: string, i: number, huvud: boolean) => `<div style="flex:none;width:${m(d.kolumner[i].w)};padding-right:${m(14)};box-sizing:border-box;text-align:${d.kolumner[i].just === "h" ? "right" : "left"};${huvud ? `color:${farg(d.dov)};` : i === 0 || d.kolumner[i].just === "h" ? "font-weight:700;" : ""}">${esc(t)}</div>`;
      const rad = (celler: string[], huvud: boolean) => `<div style="display:flex;align-items:center;height:${m(d.radh)};box-sizing:border-box;border-bottom:1px solid ${farg(d.linje)};">${celler.map((t, i) => cell(t, i, huvud)).join("")}</div>`;
      return `<div style="${plats(d)};font:400 ${m(d.storlek)}/1.3 ${FONT};color:${farg(d.farg)}">${rad(d.huvud, true)}${d.rader.map((r) => rad(r, false)).join("")}</div>`;
    }
    const lodrat = { u: "flex-start", m: "center", n: "flex-end" }[d.lodrat ?? "u"];
    const stycken = d.stycken
      .map((s) => {
        const stil = `margin:0 0 ${m(s.efter ?? 0)};${s.fet !== undefined ? `font-weight:${s.fet ? 700 : 400};` : ""}${s.farg ? `color:${farg(s.farg)};` : ""}${s.storlek ? `font-size:${m(s.storlek)};` : ""}${s.punkt ? `padding-left:${m((s.storlek ?? d.storlek) * 1.1)};text-indent:-${m((s.storlek ?? d.storlek) * 1.1)};` : ""}`;
        const t = `${s.punkt ? `<span style="display:inline-block;width:${m((s.storlek ?? d.storlek) * 1.1)};text-indent:0">•</span>` : ""}${esc(s.t).replace(/\n/g, "<br>")}`;
        return `<p style="${stil}">${lank(d.lank) ? `<a href="${esc(lank(d.lank)!)}" style="color:inherit;text-decoration:none">${t}</a>` : t}</p>`;
      })
      .join("");
    return `<div${d.rubrik ? ' role="heading" aria-level="2"' : ""} style="${plats(d)};display:flex;flex-direction:column;justify-content:${lodrat};font:${d.fet ? 700 : 400} ${m(d.storlek)}/${d.rad ?? 1.35} ${FONT};color:${farg(d.farg)};text-align:${{ v: "left", m: "center", h: "right" }[d.just ?? "v"]};${d.sparr ? `letter-spacing:${d.sparr}em;` : ""}overflow-wrap:break-word">${stycken}</div>`;
  });
  return `<div lang="${y.sprak}" style="position:relative;overflow:hidden;width:${skala ? "100%" : `${w}px`};${skala ? `aspect-ratio:${w}/${h}` : `height:${h}px`};background:${farg(y.bakgrund)}">${delar.join("")}</div>`;
}

/** Alla bilder på sidorna, en gång var. */
export function bilderna(ytor: Yta[]): Bildkalla[] {
  const ut = new Map<string, Bildkalla>();
  for (const y of ytor) for (const d of y.delar) if (d.t === "bild") ut.set(bildnyckel(d.kalla), d.kalla);
  return [...ut.values()];
}
export const bildnyckel = (b: Bildkalla) => JSON.stringify(b);
