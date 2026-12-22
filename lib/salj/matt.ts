/**
 * Textens bredd i säljmaterialet, så att varje rubrik och rad får plats innan sidan ritas: samma mått gäller i
 * webbläsaren, i PDF:en och i PowerPoint. Bredderna är Arials (tusendelar av storleken); sajtens typsnitt är högst sex
 * procent bredare, och det räknas in. Ren räkning, utan server.
 */

const TECKEN = ` !"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_\`abcdefghijklmnopqrstuvwxyz{|}~`;
const VANLIG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const FET = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const OVRIGA: Record<string, number> = { "\u00a0": 278, "–": 556, "—": 1000, "’": 278, "”": 500, "“": 500, "„": 500, "…": 1000, "·": 333, "•": 350, "×": 584, "€": 556, "ß": 611 };
/** Sajtens typsnitt är något bredare än Arial. */
const MARGINAL = 1.06;

function tecken(c: string, fet: boolean): number {
  const i = TECKEN.indexOf(c);
  if (i >= 0) return (fet ? FET : VANLIG)[i];
  if (c in OVRIGA) return OVRIGA[c];
  // Å, é och de andra: bokstaven utan sitt tecken.
  const bas = c.normalize("NFD")[0];
  const j = TECKEN.indexOf(bas);
  return j >= 0 ? (fet ? FET : VANLIG)[j] : fet ? 722 : 667;
}

/** Radens bredd i samma enhet som storleken. `sparr`: extra luft per tecken, i delar av storleken. */
export function bredd(text: string, storlek: number, o: { fet?: boolean; sparr?: number } = {}): number {
  let w = 0;
  for (const c of text) w += tecken(c, Boolean(o.fet)) / 1000 + (o.sparr ?? 0);
  return w * storlek * MARGINAL;
}

/** Så många av ordets tecken som ryms på en rad, minst ett. Räknas framifrån en gång: ett ord kan vara tusentals tecken långt. */
function ryms(ord: string, w: number, storlek: number, o: { fet?: boolean; sparr?: number }): number {
  let [n, b] = [0, 0];
  for (const c of ord) {
    b += tecken(c, Boolean(o.fet)) / 1000 + (o.sparr ?? 0);
    if (n && b * storlek * MARGINAL > w) break;
    n += c.length;
  }
  return n;
}

/** Texten på rader inom bredden. Ett ord som är längre än raden delas; ett hårt mellanslag bryts aldrig. */
export function radbryt(text: string, w: number, storlek: number, o: { fet?: boolean; sparr?: number } = {}): string[] {
  const ut: string[] = [];
  for (const stycke of text.split("\n")) {
    let rad = "";
    for (const ord of stycke.split(/[ \t\r]+/).filter(Boolean)) {
      const med = rad ? `${rad} ${ord}` : ord;
      if (bredd(med, storlek, o) <= w) {
        rad = med;
        continue;
      }
      if (rad) ut.push(rad);
      rad = ord;
      while (bredd(rad, storlek, o) > w && rad.length > 1) {
        const n = ryms(rad, w, storlek, o);
        ut.push(rad.slice(0, n));
        rad = rad.slice(n);
      }
    }
    ut.push(rad);
  }
  return ut;
}

/** Texten så stor som får plats på högst `rader` rader inom bredden, utan att dela något ord när det går att undvika. */
export function passa(text: string, o: { w: number; max: number; min: number; rader: number; fet?: boolean; sparr?: number }): { storlek: number; rader: string[]; text: string } {
  const delat = (s: number) => text.split(/[ \t\r\n]+/).some((ord) => bredd(ord, s, o) > o.w);
  let s = o.max;
  while (s > o.min && (delat(s) || radbryt(text, o.w, s, o).length > o.rader)) s = Math.max(o.min, s - Math.max(1, s * 0.03));
  s = Math.floor(s * 2) / 2;
  const rader = radbryt(text, o.w, s, o);
  if (rader.length <= o.rader) return { storlek: s, rader, text };
  const kort = korta(text, o.w, s, o.rader, o);
  return { storlek: s, rader: radbryt(kort, o.w, s, o), text: kort };
}

/** Texten på högst `rader` rader; det som inte får plats tas bort vid ett ord, och tre punkter visar att det är kortat. */
export function korta(text: string, w: number, storlek: number, rader: number, o: { fet?: boolean; sparr?: number } = {}): string {
  if (radbryt(text, w, storlek, o).length <= rader) return text;
  const ord = text.split(/([ \t\r\n]+)/);
  while (ord.length > 1) {
    ord.pop();
    const t = `${ord.join("").replace(/[\s,.;:–-]+$/, "")}…`;
    if (radbryt(t, w, storlek, o).length <= rader) return t;
  }
  let t = text;
  while (t.length > 1 && radbryt(`${t}…`, w, storlek, o).length > rader) t = t.slice(0, -1);
  return `${t}…`;
}

/** Texten i bitar om högst `rader` rader, delad mellan orden: det som inte får plats fortsätter på nästa sida. `forsta`: raderna i den första biten. */
export function delaText(text: string, w: number, storlek: number, rader: number, forsta = rader, o: { fet?: boolean; sparr?: number } = {}): string[] {
  const ut: string[] = [];
  let rest = text.trim();
  while (rest) {
    const max = Math.max(1, ut.length ? rader : forsta);
    if (radbryt(rest, w, storlek, o).length <= max) return [...ut, rest];
    // Hellre ett helt stycke på nästa sida än ett som delas, när det ändå blir en rimligt full sida.
    const delar = rest.split(/([ \t\r\n]+)/);
    let [lag, hog] = [1, delar.length];
    while (lag < hog) {
      const mitt = Math.ceil((lag + hog) / 2);
      if (radbryt(delar.slice(0, mitt).join("").trimEnd(), w, storlek, o).length <= max) lag = mitt;
      else hog = mitt - 1;
    }
    let bit = delar.slice(0, lag).join("");
    const stycke = bit.lastIndexOf("\n\n");
    if (stycke > bit.length * 0.6) bit = bit.slice(0, stycke);
    // Ett enda ord som är längre än hela sidan: då delas ordet, så att texten alltid tar slut.
    if (!bit.trim() || radbryt(bit.trimEnd(), w, storlek, o).length > max) {
      let n = rest.length;
      while (n > 1 && radbryt(rest.slice(0, n), w, storlek, o).length > max) n = Math.floor(n * 0.9);
      bit = rest.slice(0, n);
    }
    ut.push(bit.trim());
    rest = rest.slice(bit.length).trim();
  }
  return ut;
}
