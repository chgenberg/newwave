import JSZip from "jszip";
import { type BildDel, type Bildkalla, bildnyckel, bilderna, FORMAT, type RutDel, type TabellDel, type TextDel, type Yta } from "./yta";

/**
 * En presentation som PowerPoint (.pptx): en zip med XML enligt Office Open XML (ECMA-376), skriven här utan något extra
 * paket. Varje sida får riktiga textrutor, bilder, former och tabeller, så att texten går att ändra i PowerPoint, Keynote
 * och LibreOffice. Rubriken ligger i layoutens rubrikplats och syns då i dispositionen. Typsnittet är Arial, som finns
 * överallt; sidorna är uppmätta för det (./matt.ts).
 */

const EMU = 9525;
const e = (v: number) => Math.round(v * EMU);
const x = (s: string) =>
  s
    // Styrtecken är inte tillåtna i XML: PowerPoint skulle vilja reparera filen.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const HUVUD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const FONT = "Arial";
const TYP = "application/vnd.openxmlformats-officedocument";

/** `#RRGGBB` eller `rgba(r,g,b,a)` som en fyllning. */
function fyllning(farg: string): string {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(farg);
  if (m) {
    const hex = [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("").toUpperCase();
    return `<a:solidFill><a:srgbClr val="${hex}">${m[4] !== undefined ? `<a:alpha val="${Math.round(Number(m[4]) * 100_000)}"/>` : ""}</a:srgbClr></a:solidFill>`;
  }
  return `<a:solidFill><a:srgbClr val="${farg.replace("#", "").toUpperCase()}"/></a:solidFill>`;
}

const xfrm = (d: { x: number; y: number; w: number; h: number }, tag = "a") => `<${tag}:xfrm><a:off x="${e(d.x)}" y="${e(d.y)}"/><a:ext cx="${e(d.w)}" cy="${e(d.h)}"/></${tag}:xfrm>`;
const form = (d: { w: number; h: number }, radie?: number) =>
  radie ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.min(50_000, Math.round((radie / Math.min(d.w, d.h)) * 100_000))}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';

/** Storleken i hundradels punkt (96 bildpunkter = 72 punkter). */
const pt = (px: number) => Math.max(100, Math.round(px * 0.75 * 100));
const lang = (y: Yta) => (y.sprak === "de" ? "de-DE" : "sv-SE");

function text(d: TextDel, id: number, y: Yta, lankRel?: string): string {
  const stycken = d.stycken.flatMap((s) => {
    const px = s.storlek ?? d.storlek;
    const rPr = (tag: string) =>
      `<a:${tag} lang="${lang(y)}" sz="${pt(px)}" b="${(s.fet ?? d.fet) ? 1 : 0}"${d.sparr ? ` spc="${Math.round(d.sparr * px * 0.75 * 100)}"` : ""} dirty="0">${fyllning(s.farg ?? d.farg)}<a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:${tag}>`;
    const indrag = s.punkt ? ` marL="${e(px * 1.1)}" indent="-${e(px * 1.1)}"` : ' marL="0" indent="0"';
    const pPr = `<a:pPr${indrag} algn="${{ v: "l", m: "ctr", h: "r" }[d.just ?? "v"]}"><a:lnSpc><a:spcPct val="${Math.round((d.rad ?? 1.35) * 87_000)}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="${Math.round((s.efter ?? 0) * 75)}"/></a:spcAft>${s.punkt ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : "<a:buNone/>"}</a:pPr>`;
    const rader = s.t.split("\n");
    return [`<a:p>${pPr}${rader.map((r, i) => `${i ? `<a:br>${rPr("rPr")}</a:br>` : ""}${r ? `<a:r>${rPr("rPr")}<a:t>${x(r)}</a:t></a:r>` : ""}`).join("")}${s.t ? "" : rPr("endParaRPr")}</a:p>`];
  });
  const namn = d.rubrik ? `Rubrik ${id}` : `Text ${id}`;
  const nv = d.rubrik ? `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr>` : '<p:cNvSpPr txBox="1"/><p:nvPr/>';
  // Länken sitter på rutan, inte på texten: annars får texten temats länkfärg i stället för sin egen.
  const nr = lankRel ? `<p:cNvPr id="${id}" name="${namn}"><a:hlinkClick r:id="${lankRel}"/></p:cNvPr>` : `<p:cNvPr id="${id}" name="${namn}"/>`;
  return `<p:sp><p:nvSpPr>${nr}${nv}</p:nvSpPr><p:spPr>${xfrm(d)}${form(d)}<a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${{ u: "t", m: "ctr", n: "b" }[d.lodrat ?? "u"]}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${stycken.join("") || "<a:p/>"}</p:txBody></p:sp>`;
}

const ruta = (d: RutDel, id: number) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Form ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(d)}${form(d, d.radie)}${fyllning(d.farg)}<a:ln>${d.kant ? fyllning(d.kant) : "<a:noFill/>"}</a:ln></p:spPr><p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:endParaRPr lang="sv-SE" dirty="0"/></a:p></p:txBody></p:sp>`;

/** Bilden: hel i sin ruta (då blir rutan bildens egen form), eller beskuren så att den fyller den. */
function bild(d: BildDel, id: number, rel: string, matt: { w: number; h: number }): string {
  const ar = matt.w / matt.h;
  let ram = { x: d.x, y: d.y, w: d.w, h: d.h };
  let skar = "";
  if (d.fyll === "fyll") {
    const rutans = d.w / d.h;
    // Så stor del av bilden som inte syns, i tusendels procent, lika mycket på båda sidor.
    const bort = ar > rutans ? 1 - rutans / ar : 1 - ar / rutans;
    const v = Math.round((bort / 2) * 100_000);
    skar = v > 0 ? (ar > rutans ? `<a:srcRect l="${v}" r="${v}"/>` : `<a:srcRect t="${v}" b="${v}"/>`) : "";
  } else {
    const [w, h] = ar > d.w / d.h ? [d.w, d.w / ar] : [d.h * ar, d.h];
    ram = { x: d.x + (d.w - w) / 2, y: d.y + (d.h - h) / 2, w, h };
  }
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Bild ${id}" descr="${x(d.alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rel}"/>${skar}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(ram)}${form(ram, d.radie)}</p:spPr></p:pic>`;
}

function tabell(d: TabellDel, id: number, y: Yta): string {
  const linje = (farg: string | null, tag: string) => (farg ? `<a:${tag} w="9525" cap="flat" cmpd="sng" algn="ctr">${fyllning(farg)}<a:prstDash val="solid"/></a:${tag}>` : `<a:${tag} w="0"><a:noFill/></a:${tag}>`);
  const cell = (t: string, i: number, huvud: boolean) =>
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${d.kolumner[i].just === "h" ? "r" : "l"}"/>${t ? `<a:r><a:rPr lang="${lang(y)}" sz="${pt(d.storlek)}" b="${!huvud && (i === 0 || d.kolumner[i].just === "h") ? 1 : 0}" dirty="0">${fyllning(huvud ? d.dov : d.farg)}<a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:rPr><a:t>${x(t)}</a:t></a:r>` : `<a:endParaRPr lang="${lang(y)}" sz="${pt(d.storlek)}" dirty="0"/>`}</a:p></a:txBody><a:tcPr marL="0" marR="${e(14)}" marT="0" marB="0" anchor="ctr">${linje(null, "lnL")}${linje(null, "lnR")}${linje(null, "lnT")}${linje(d.linje, "lnB")}<a:noFill/></a:tcPr></a:tc>`;
  const rad = (celler: string[], huvud: boolean) => `<a:tr h="${e(d.radh)}">${celler.map((t, i) => cell(t, i, huvud)).join("")}</a:tr>`;
  const hojd = d.radh * (d.rader.length + 1);
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Tabell ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrm({ ...d, h: hojd }, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${d.kolumner.map((k) => `<a:gridCol w="${e(k.w)}"/>`).join("")}</a:tblGrid>${rad(d.huvud, true)}${d.rader.map((r) => rad(r, false)).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

const TOM_GRUPP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const rels = (rader: { id: string; typ: string; mal: string; externt?: boolean }[]) =>
  `${HUVUD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rader.map((r) => `<Relationship Id="${r.id}" Type="${r.typ.startsWith("http") ? r.typ : `${REL}/${r.typ}`}" Target="${x(r.mal)}"${r.externt ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;

const TEMA = (accent: string[]) => {
  const c = (i: number, annars: string) => (accent[i] ?? annars).replace("#", "").toUpperCase();
  const fonter = (tag: string) => `<a:${tag}><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:${tag}>`;
  return `${HUVUD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Next Wave"><a:themeElements><a:clrScheme name="Klubben"><a:dk1><a:srgbClr val="111111"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="${c(0, "#111111")}"/></a:dk2><a:lt2><a:srgbClr val="F4F3EF"/></a:lt2><a:accent1><a:srgbClr val="${c(0, "#111111")}"/></a:accent1><a:accent2><a:srgbClr val="${c(1, "#6F6B63")}"/></a:accent2><a:accent3><a:srgbClr val="${c(2, "#A8A49B")}"/></a:accent3><a:accent4><a:srgbClr val="6F6B63"/></a:accent4><a:accent5><a:srgbClr val="A8A49B"/></a:accent5><a:accent6><a:srgbClr val="D9D6CE"/></a:accent6><a:hlink><a:srgbClr val="111111"/></a:hlink><a:folHlink><a:srgbClr val="6F6B63"/></a:folHlink></a:clrScheme><a:fontScheme name="Next Wave">${fonter("majorFont")}${fonter("minorFont")}</a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map((w) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>`).join("")}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
};

const RUBRIKPLATS = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Rubrik 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${e(72)}" y="${e(60)}"/><a:ext cx="${e(1136)}" cy="${e(90)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="sv-SE"/><a:t>Rubrik</a:t></a:r><a:endParaRPr lang="sv-SE"/></a:p></p:txBody></p:sp>`;
const TEXTPLATS = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Text 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${e(72)}" y="${e(176)}"/><a:ext cx="${e(1136)}" cy="${e(472)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="sv-SE"/><a:t>Text</a:t></a:r><a:endParaRPr lang="sv-SE"/></a:p></p:txBody></p:sp>`;
const niva = (n: number, px: number, fet: boolean) => `<a:lvl${n}pPr marL="0" indent="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/><a:defRPr sz="${pt(px)}" b="${fet ? 1 : 0}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+m${fet ? "j" : "n"}-lt"/><a:ea typeface="+m${fet ? "j" : "n"}-ea"/><a:cs typeface="+m${fet ? "j" : "n"}-cs"/></a:defRPr></a:lvl${n}pPr>`;
const niver = (px: number) => Array.from({ length: 9 }, (_, i) => niva(i + 1, px, false)).join("");
const MALLSIDA = `${HUVUD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${TOM_GRUPP}${RUBRIKPLATS}${TEXTPLATS}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${niva(1, 44, true)}</p:titleStyle><p:bodyStyle>${niver(20)}</p:bodyStyle><p:otherStyle>${niver(16)}</p:otherStyle></p:txStyles></p:sldMaster>`;
const LAYOUT = (namn: string, typ: string, platser: string) => `${HUVUD}<p:sldLayout ${NS} type="${typ}" preserve="1"><p:cSld name="${namn}"><p:spTree>${TOM_GRUPP}${platser}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

export type Filbild = { data: Buffer; typ: "png" | "jpeg"; w: number; h: number };

/** Presentationen som .pptx. `hamta` ger bildens fil; saknas en bild utelämnas den. */
export async function skrivPptx(ytor: Yta[], hamta: (b: Bildkalla) => Promise<Filbild | null>, meta: { titel: string; av: string; farger?: string[]; at?: Date }): Promise<Buffer> {
  if (!ytor.length) throw new Error("Presentationen har inga sidor.");
  const { w, h } = FORMAT[ytor[0].format];
  const zip = new JSZip();
  // Inga poster för mapparna: ett paket enligt formatet har bara filer.
  const fil = (namn: string, innehall: string) => void zip.file(namn, innehall, { createFolders: false });
  // Innehållsförteckningen ligger först i filen; den fylls i sist.
  zip.file("[Content_Types].xml", "", { createFolders: false });
  const media = new Map<string, Filbild & { fil: string }>();
  for (const b of bilderna(ytor)) {
    const f = await hamta(b);
    if (f) media.set(bildnyckel(b), { ...f, fil: `image${media.size + 1}.${f.typ}` });
  }
  for (const m of media.values()) zip.file(`ppt/media/${m.fil}`, m.data, { compression: "STORE", createFolders: false });

  ytor.forEach((y, i) => {
    const lankar: { id: string; typ: string; mal: string; externt?: boolean }[] = [{ id: "rId1", typ: "slideLayout", mal: `../slideLayouts/slideLayout${y.delar.some((d) => d.t === "text" && d.rubrik) ? 1 : 2}.xml` }];
    const rel = (typ: string, mal: string, externt = false) => {
      const finns = lankar.find((l) => l.typ === typ && l.mal === mal);
      if (finns) return finns.id;
      const id = `rId${lankar.length + 1}`;
      lankar.push({ id, typ, mal, ...(externt ? { externt } : {}) });
      return id;
    };
    let id = 1;
    let harRubrik = false;
    const former = y.delar.flatMap((d) => {
      id++;
      if (d.t === "ruta") return [ruta(d, id)];
      if (d.t === "tabell") return [tabell(d, id, y)];
      if (d.t === "text") {
        // En sida har bara en rubrikplats.
        const rubrik = d.rubrik && !harRubrik ? { rubrik: true as const } : { rubrik: undefined };
        harRubrik ||= Boolean(d.rubrik);
        return [text({ ...d, ...rubrik }, id, y, d.lank && /^(https?:|mailto:)/.test(d.lank) ? rel("hyperlink", d.lank, true) : undefined)];
      }
      const m = media.get(bildnyckel(d.kalla));
      return m ? [bild(d, id, rel("image", `../media/${m.fil}`), m)] : [];
    });
    fil(`ppt/slides/slide${i + 1}.xml`, `${HUVUD}<p:sld ${NS}><p:cSld name="${x(y.namn)}"><p:bg><p:bgPr>${fyllning(y.bakgrund)}<a:effectLst/></p:bgPr></p:bg><p:spTree>${TOM_GRUPP}${former.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    fil(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels(lankar));
  });

  const n = ytor.length;
  fil("ppt/theme/theme1.xml", TEMA(meta.farger ?? []));
  fil("ppt/slideMasters/slideMaster1.xml", MALLSIDA);
  fil("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([{ id: "rId1", typ: "slideLayout", mal: "../slideLayouts/slideLayout1.xml" }, { id: "rId2", typ: "slideLayout", mal: "../slideLayouts/slideLayout2.xml" }, { id: "rId3", typ: "theme", mal: "../theme/theme1.xml" }]));
  fil("ppt/slideLayouts/slideLayout1.xml", LAYOUT("Bara rubrik", "titleOnly", RUBRIKPLATS));
  fil("ppt/slideLayouts/slideLayout2.xml", LAYOUT("Tom", "blank", ""));
  for (const nr of [1, 2]) fil(`ppt/slideLayouts/_rels/slideLayout${nr}.xml.rels`, rels([{ id: "rId1", typ: "slideMaster", mal: "../slideMasters/slideMaster1.xml" }]));
  fil(
    "ppt/presentation.xml",
    `${HUVUD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ytor.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${e(w)}" cy="${e(h)}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="sv-SE"/></a:defPPr>${niver(18)}</p:defaultTextStyle></p:presentation>`,
  );
  fil(
    "ppt/_rels/presentation.xml.rels",
    rels([
      { id: "rId1", typ: "slideMaster", mal: "slideMasters/slideMaster1.xml" },
      ...ytor.map((_, i) => ({ id: `rId${i + 2}`, typ: "slide", mal: `slides/slide${i + 1}.xml` })),
      { id: `rId${n + 2}`, typ: "presProps", mal: "presProps.xml" },
      { id: `rId${n + 3}`, typ: "viewProps", mal: "viewProps.xml" },
      { id: `rId${n + 4}`, typ: "theme", mal: "theme/theme1.xml" },
      { id: `rId${n + 5}`, typ: "tableStyles", mal: "tableStyles.xml" },
    ]),
  );
  fil("ppt/presProps.xml", `${HUVUD}<p:presentationPr ${NS}/>`);
  fil("ppt/viewProps.xml", `${HUVUD}<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr><p:cViewPr><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr><p:guideLst/></p:cSldViewPr></p:slideViewPr><p:notesTextViewPr><p:cViewPr><p:scale><a:sx n="1" d="1"/><a:sy n="1" d="1"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:notesTextViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`);
  fil("ppt/tableStyles.xml", `${HUVUD}<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);
  const at = (meta.at ?? new Date()).toISOString().replace(/\.\d+Z$/, "Z");
  fil("docProps/core.xml", `${HUVUD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(meta.titel)}</dc:title><dc:creator>${x(meta.av)}</dc:creator><cp:lastModifiedBy>${x(meta.av)}</cp:lastModifiedBy><cp:revision>1</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">${at}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${at}</dcterms:modified></cp:coreProperties>`);
  fil("docProps/app.xml", `${HUVUD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><TotalTime>0</TotalTime><Application>Next Wave</Application><PresentationFormat>${ytor[0].format === "bred" ? "Bredbild" : "A4"}</PresentationFormat><Slides>${n}</Slides><Notes>0</Notes><HiddenSlides>0</HiddenSlides></Properties>`);
  fil("_rels/.rels", rels([{ id: "rId1", typ: "officeDocument", mal: "ppt/presentation.xml" }, { id: "rId2", typ: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", mal: "docProps/core.xml" }, { id: "rId3", typ: "extended-properties", mal: "docProps/app.xml" }]));
  const del = (fil: string, typ: string) => `<Override PartName="/${fil}" ContentType="${typ}"/>`;
  const pml = (s: string) => `${TYP}.presentationml.${s}+xml`;
  fil(
    "[Content_Types].xml",
    `${HUVUD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>${[
      del("ppt/presentation.xml", pml("presentation.main")),
      del("ppt/slideMasters/slideMaster1.xml", pml("slideMaster")),
      del("ppt/slideLayouts/slideLayout1.xml", pml("slideLayout")),
      del("ppt/slideLayouts/slideLayout2.xml", pml("slideLayout")),
      ...ytor.map((_, i) => del(`ppt/slides/slide${i + 1}.xml`, pml("slide"))),
      del("ppt/theme/theme1.xml", `${TYP}.theme+xml`),
      del("ppt/presProps.xml", pml("presProps")),
      del("ppt/viewProps.xml", pml("viewProps")),
      del("ppt/tableStyles.xml", pml("tableStyles")),
      del("docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml"),
      del("docProps/app.xml", `${TYP}.extended-properties+xml`),
    ].join("")}</Types>`,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 }, mimeType: `${TYP}.presentationml.presentation` });
}
