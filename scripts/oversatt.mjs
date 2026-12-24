/**
 * Texterna i gränssnittet och deras översättningar (lib/oversatt).
 *
 *   node scripts/oversatt.mjs saknas [fil …]   texter i koden som inte finns i ordboken, som JSON på standard ut
 *   node scripts/oversatt.mjs bygg             lägger ihop lib/oversatt/texter/*.json till ordböckerna per språk
 *   node scripts/oversatt.mjs alla             alla texter i koden, med var de står
 *
 * Källan är lib/oversatt/texter/*.json: { "svensk text": ["norska", "danska", "tyska"] }, eller null för en text som
 * inte ska översättas (en instruktion till en modell, en rad i serverns logg, något som står på en produkt). I
 * ord.json står det som skriptet inte kan se i koden: ord som kommer ur en lista eller databasen ("hoodie", "skickad").
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const rot = path.resolve(import.meta.dirname, "..");
const TEXTER = path.join(rot, "lib/oversatt/texter");
const ORDBOK = path.join(rot, "lib/oversatt/ordbok");
const SPRAK = ["nb", "da", "de"];

/**
 * Filer utan text som visas i gränssnittet: instruktioner till modeller, serverns loggar, utskick och filer som laddas
 * ner.
 */
const UTAN = [
  /\.d\.ts$/,
  /^lib\/(oversatt|omvarld\/(analys|sok)|newwave\/sportshop\/(data|lang))\b/,
  /^(app|components)\/newwave\/sportshop\//,
  /^lib\/(bots|visits|demoScenes|demoBoothQa|demoMail|demoSite|logoPhotos|photos|artwork|scarfCrestReview|scarfPhoto|scarfContent|render|miljo|sakerhetsrubriker|brandVision)\.ts$/,
  /^lib\/salj\/(yta|pptx|rita|pdf)\.ts$/,
  /^lib\/poc\/(klubbmejl|klubbmejlTexter|materialPaket|auth|privacy)\.ts$/,
  /^lib\/poc\/hub\/(config|client|mapping-in|inbox)\.ts$/,
  /^lib\/newwave\/(newsletterHtml|officeMail|quoteMail|occasionScene|eventIdeas)\.ts$/,
  /^lib\/newwave\/grasrot\/package\.ts$/,
  /^lib\/newwave\/wordmark\/(agent|reader)\.ts$/,
  /^lib\/newwave\/vector\/write\.ts$/,
  /^lib\/(oversikt|b2b|prisbevakning)\/excel\.ts$/,
  /^lib\/prisbevakning\/(craft|webblasare)\.ts$/,
  /^lib\/historik\/export\.ts$/,
  /^lib\/koppling\/(export|exportfiler|flode)\.ts$/,
  /^lib\/nwg\/(pdf|client|tre|trebild)\.ts$/,
  /^lib\/konto\/epost\.ts$/,
  /^lib\/b2b\/(gallring|besked)\.ts$/,
];

/** Texter till klubbarna, deras kunder och sportbutiken finns redan på tyska i koden (DE). På sidorna översätts den svenska. */
const EGEN_TYSKA = new Set(["lib/sprak.ts", "lib/delat/texter.ts", "lib/salj/texter.ts", "lib/newwave/sportshop/i18n.ts"]);

const SVENSKA = /[åäöÅÄÖ]|(?:^|[^\p{L}])(och|inte|med|av|som|det|den|en|ett|till|om|kan|ska|har|hos|per|ny|nytt|nya|alla|ingen|inget|inga|klubb\p{L}*|spara\p{L}*|visa\p{L}*|namn|pris\p{L}*|order\p{L}*|bild\p{L}*|text\p{L}*|plagg\p{L}*|tryck\p{L}*|produkt\p{L}*|mejl\p{L}*|logga|logo\p{L}*|kassa|antal|storlek\p{L}*|design\p{L}*|halsduk\p{L}*|vecka\p{L}*|dag\p{L}*)(?=$|[^\p{L}])/iu;
/** Vanliga ord utan å, ä och ö som ingen annan regel ser: minst två ord, inget av dem kod. */
const MENING = (s) => /(?<![\p{L}\d_./#=-])\p{L}{3,}[ ,]+(?:\p{L}+[ ,.]*)+/u.test(s) && !/[=<>{}_;|\\]|\p{Ll}\p{Lu}|--|\/\w+\/|\bpx\b|solid|rgba?|\d(rem|em|vw|ms)\b/u.test(s);
/** Korta mallar i sidorna: "Ta bort {0}", "sida {0}", "{0} sålda". */
const KORT = (s) => /(^|[\s(,·–])\p{L}{3,}([\s:,.?!)…]|$)/u.test(s.replace(/\S*\{\d+\}\S*/g, " ")) && !/[=<>_;|\\/#&]|--|\p{Ll}\p{Lu}|\w-\w|\d(px|rem|em|vw|ms|deg)|^\w+\.|\b(solid|rgba?|var|translate|scale|url|calc|px)\b/u.test(s);
const KODORD = /^[a-z0-9_./:#@?&=%+*,;()[\]{}<>|$^~-]+$/;
const SQL = /\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|ALTER TABLE|ON CONFLICT|WHERE|IS NULL|IS NOT NULL|CASE WHEN|ANALYZE)\b|::(text|jsonb|int|date|numeric)|coalesce\(|jsonb_/;
/** Instruktionerna till bildmodellerna är på engelska. */
const ENGELSKA = /(^|[^\p{L}])(the|with|and|from|must|only|your|this|are|is)(?=$|[^\p{L}])/iu;
/** Klasser i en konstant eller ett villkor: "bg-white text-[#111]". */
const KLASSER = /(^|\s|:)!?-?(m|h|w|p|px|py|mt|mb|bg|text|font|rounded|shadow|inline|flex|border|grid|absolute|aspect)-[a-z\d[(]|var\(--/;
/** Attribut som bär kod. */
const KODATTRIBUT = new Set(["className", "style", "key", "href", "src", "id", "type", "name", "value", "defaultValue", "rel", "target", "method", "action", "accept", "htmlFor", "role", "d", "viewBox", "fill", "stroke", "sizes", "autoComplete", "inputMode", "pattern", "lang", "translate", "xmlns", "transform", "poster", "preload", "as", "icon"]);
const TEXTATTRIBUT = new Set(["title", "alt", "placeholder", "label", "aria-label", "aria-description", "aria-valuetext", "aria-roledescription"]);

function filer(dir, ut = []) {
  for (const f of readdirSync(path.join(rot, dir), { withFileTypes: true })) {
    const p = `${dir}/${f.name}`;
    if (f.isDirectory()) filer(p, ut);
    else if (/\.tsx?$/.test(f.name) && !UTAN.some((u) => u.test(p))) ut.push(p);
  }
  return ut;
}

/** Texten i JSX så som kompilatorn lämnar den: radbrytningar och indrag bort, entiteterna avkodade. */
const ENTITET = { nbsp: "\u00a0", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", hellip: "…", times: "×", middot: "·", rarr: "→", larr: "←", shy: "\u00ad" };
function jsxText(raw) {
  const rader = raw.split(/\r\n|\n|\r/);
  let sista = 0;
  rader.forEach((r, i) => /[^ \t]/.test(r) && (sista = i));
  let ut = "";
  rader.forEach((r, i) => {
    let t = r.replace(/\t/g, " ");
    if (i) t = t.replace(/^ +/, "");
    if (i !== rader.length - 1) t = t.replace(/ +$/, "");
    if (t) ut += t + (i !== sista ? " " : "");
  });
  return ut.replace(/&(#x?[\da-f]+|\w+);/gi, (h, e) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITET[e] ?? h)));
}

const TALTYP = ts.TypeFlags.NumberLike;
const TALANROP = /(?:\.toLocaleString|\.toFixed|\b(?:tal|kr|sek|mm|cm|num|pct|mb|eur))\(/;

/** Läser alla texter ur koden. */
export function hamta(bara) {
  const alla = [...filer("app"), ...filer("components"), ...filer("lib")];
  const konf = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(rot, "tsconfig.json"), ts.sys.readFile).config, ts.sys, rot);
  const program = ts.createProgram(alla.map((f) => path.join(rot, f)), { ...konf.options, noEmit: true, incremental: false });
  const typer = program.getTypeChecker();
  const ut = new Map();
  const lagg = (slag, text, nod, fil, extra) => {
    if (!/\p{L}{2}/u.test(text.replace(/\{\d+\}/g, ""))) return;
    if (KLASSER.test(text) && !/[åäö]/i.test(text)) return;
    if (text.length > 40 && ENGELSKA.test(text) && !/[åäö]/i.test(text)) return;
    if (/^(https?:|\/[a-z]|<[a-z!])|<\/[a-z]+>/i.test(text)) return;
    const id = `${slag}|${text}`;
    let p = ut.get(id);
    if (!p) ut.set(id, (p = { slag, text, var: new Set(), rad: `${fil}:${nod.getSourceFile().getLineAndCharacterOfPosition(nod.getStart()).line + 1}`, ...extra }));
    p.var.add(fil);
    if (extra?.tal && p.tal) p.tal = p.tal.filter((t) => extra.tal.includes(t));
  };
  const arTal = (e) => {
    if (TALANROP.test(e.getText().slice(0, 200)) && !/\?/.test(e.getText())) return true;
    const t = typer.getTypeAtLocation(e);
    return Boolean(t.flags & TALTYP) || (t.isUnion() && t.types.every((x) => x.flags & TALTYP));
  };
  const kort = (n) => n.getText().replace(/\s+/g, " ").slice(0, 70);

  for (const fil of alla) {
    if (bara?.length && !bara.includes(fil)) continue;
    const kalla = program.getSourceFile(path.join(rot, fil));
    if (!kalla) continue;
    const besok = (n) => {
      if (EGEN_TYSKA.has(fil) && (ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n)) && /^(DE|de|\w+_DE)$/.test(n.name.getText())) return;
      if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
        // Barnen så som de blir i den kompilerade koden: en text, eller en lista med texter och uttryck.
        const barn = [];
        for (const c of n.children) {
          if (ts.isJsxText(c)) {
            const t = jsxText(c.text);
            if (t) barn.push(t);
          } else if (ts.isJsxExpression(c)) {
            if (!c.expression) continue;
            if (ts.isStringLiteral(c.expression) || ts.isNoSubstitutionTemplateLiteral(c.expression)) barn.push(c.expression.text);
            else barn.push(c.expression);
          } else barn.push(c);
        }
        const fasta = barn.filter((b) => typeof b === "string" && /\p{L}/u.test(b));
        if (fasta.length) {
          if (barn.length === 1) lagg("x", barn[0].trim(), n, fil);
          else if (barn.some((b, i) => i && typeof b === "string" && typeof barn[i - 1] === "string")) for (const b of fasta) lagg("x", b.trim(), n, fil);
          else {
            let i = 0;
            const vad = [];
            const text = barn.map((b) => (typeof b === "string" ? b : (vad.push(kort(b)), `{${i++}}`))).join("");
            lagg("s", text, n, fil, { vad });
          }
        }
      } else if (ts.isTemplateExpression(n) && !ts.isTaggedTemplateExpression(n.parent)) {
        let i = 0;
        const text = n.head.text + n.templateSpans.map((s) => `{${i++}}${s.literal.text}`).join("");
        if (text.length < 700 && !SQL.test(text) && (SVENSKA.test(text.replace(/\{\d+\}/g, " ")) || MENING(text.replace(/\{\d+\}/g, " ")) || (/\.tsx$/.test(fil) && KORT(text))) && !kodplats(n)) {
          const tal = n.templateSpans.flatMap((s, j) => (arTal(s.expression) ? [j] : []));
          lagg("m", text.trim(), n, fil, { vad: n.templateSpans.map((s) => kort(s.expression)), tal });
        }
      } else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !ts.isTaggedTemplateExpression(n.parent)) {
        const t = n.text.trim().replace(/^[✓✔] /, "");
        if (t.length > 1 && t.length < 700 && !SQL.test(t) && !kodplats(n)) {
          const attr = ts.isJsxAttribute(n.parent) ? n.parent.name.getText() : null;
          const iJsx = attr ? TEXTATTRIBUT.has(attr) || SVENSKA.test(t) || /^\p{Lu}/u.test(t) : false;
          // Ett ensamt ord med små bokstäver är oftast en kod; i ett val (`n === 1 ? "klubb" : "klubbar"`) är det en text.
          const val = ts.isConditionalExpression(n.parent) || (ts.isCallExpression(n.parent) && /^(plural|antal|del|st)$/i.test(n.parent.expression.getText()));
          const ord = /^[a-zåäö]+$/.test(t);
          if (iJsx || (ord ? /[åäö]/.test(t) || val : KODORD.test(t) ? false : SVENSKA.test(t) || MENING(t) || (/^\p{Lu}\p{Ll}+/u.test(t) && !/^[A-Z][a-z]+([A-Z][a-z]+)+$/.test(t)))) lagg("x", t, n, fil);
        }
      }
      ts.forEachChild(n, besok);
    };
    besok(kalla);
  }
  return [...ut.values()].map((p) => ({ ...p, var: [...p.var] }));
}

/** Platser där en sträng är kod: import, jämförelse, nyckel, className, loggen. */
function kodplats(n) {
  let p = n.parent;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isExternalModuleReference(p) || ts.isCaseClause(p)) return true;
  if (ts.isPropertyAssignment(p) && p.name === n) return true;
  if (ts.isPropertyName(n) && (ts.isPropertyAssignment(p) || ts.isPropertySignature(p)) && p.name === n) return true;
  if (ts.isElementAccessExpression(p)) return true;
  if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.InKeyword].includes(p.operatorToken.kind)) return true;
  for (let q = n, i = 0; q && i < 9; q = q.parent, i++) {
    if (ts.isJsxAttribute(q)) return KODATTRIBUT.has(q.name.getText());
    if (ts.isCallExpression(q)) {
      const a = q.expression.getText();
      if (/^console\.|^require$|^fetch$|\.(includes|startsWith|endsWith|indexOf|split|has|querySelector|querySelectorAll|getItem|setItem|localeCompare|query|q|toLocaleString|toLocaleDateString|toLocaleLowerCase|toLocaleUpperCase)$/.test(a) && q.arguments.some((x) => x === n || x.pos <= n.pos && x.end >= n.end)) return true;
    }
    if (ts.isJsxElement(q) || ts.isBlock(q)) break;
  }
  return false;
}

export function lasTexter() {
  const ut = {};
  mkdirSync(TEXTER, { recursive: true });
  for (const f of readdirSync(TEXTER).filter((f) => f.endsWith(".json")).sort()) Object.assign(ut, JSON.parse(readFileSync(path.join(TEXTER, f), "utf8")));
  return ut;
}

const platser = (s) => (s.match(/\{\d+\}/g) ?? []).sort().join();

/** Texterna i koden som varken har en översättning eller null. */
export function saknas(filer) {
  const har = lasTexter();
  return hamta(filer).filter((p) => !(p.text in har) && !(p.text.trim() in har));
}

/** Ordböckerna per språk, och det som är fel i dem. */
export function ordbocker() {
  const texter = lasTexter();
  const bok = Object.fromEntries(SPRAK.map((s) => [s, { x: {}, s: {}, m: {}, tal: {} }]));
  const fel = [];
  for (const p of hamta()) {
    // "s|från {0}" gäller bara det slaget, när samma svenska text betyder två saker.
    const t = texter[`${p.slag}|${p.text}`] ?? texter[p.text] ?? texter[p.text.trim()];
    if (!t) continue;
    SPRAK.forEach((s, i) => {
      const v = t[i];
      if (typeof v !== "string" || !v.trim()) return fel.push(`${s}: tom: ${p.text}`);
      if (platser(v) !== platser(p.text)) return fel.push(`${s}: platserna stämmer inte: ${p.text} → ${v}`);
      // Mellanslagen i kanterna hör till sidan, inte till översättningen.
      const kant = p.slag === "s" ? `${/^\s*/.exec(p.text)[0]}${v.trim()}${/\s*$/.exec(p.text)[0]}` : v.trim();
      // Lika på båda språken: ett kort ord behövs ändå, för uppräkningarna, och ett mönster för det som fylls i.
      if (kant === p.text && (p.slag === "s" || (p.slag === "x" && kant.length > 40))) return;
      bok[s][p.slag][p.text] = kant;
      if (p.slag === "m" && p.tal?.length) bok[s].tal[p.text] = p.tal;
    });
  }
  // En text som finns i koden går före ordet.
  for (const [k, t] of Object.entries(JSON.parse(readFileSync(path.join(TEXTER, "ord.json"), "utf8")))) SPRAK.forEach((s, i) => (bok[s].x[k] ??= t[i]));
  return { bok, fel };
}

function bygg() {
  const { bok, fel } = ordbocker();
  for (const s of SPRAK) writeFileSync(path.join(ORDBOK, `${s}.json`), `${JSON.stringify(bok[s], null, 1)}\n`);
  console.log(SPRAK.map((s) => `${s}: ${Object.keys(bok[s].x).length} texter, ${Object.keys(bok[s].s).length} med delar, ${Object.keys(bok[s].m).length} mönster`).join("\n"));
  if (fel.length) console.log(`\n${fel.length} fel:\n${fel.slice(0, 60).join("\n")}`);
}

if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) {
  const [vad, ...rest] = process.argv.slice(2);
  if (vad === "bygg") bygg();
  else if (vad === "alla") console.log(JSON.stringify(hamta(rest), null, 1));
  else if (vad === "saknas") console.log(JSON.stringify(saknas(rest), null, 1));
  else console.log("saknas | bygg | alla");
}
