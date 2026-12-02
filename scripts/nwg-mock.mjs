// En låtsasserver som svarar som New Waves Merch API, för att prova uppladdningen utan att röra New Wave.
// Kontrollen (dryRun) svarar med samma form och samma feltexter som New Wave gav 2 december 2026
// (.data/nwg/prov-2026-12-02/dryrun-felprov.json). Det som inte är iakttaget – svaret på en riktig uppladdning och på
// avstängningen – är antaget efter Robins beskrivning.
//
//   node scripts/nwg-mock.mjs [--port 3399] [--garments .data/nwg/prov-2026-12-02/garments-alla.json]
//
// Peka appen eller ett skript hit med NWG_TOKEN_URL=http://127.0.0.1:3399/connect/token och
// NWG_MERCH_URL=http://127.0.0.1:3399 (http godtas bara mot den egna datorn, och aldrig i produktion).
//
// För prov: POST /_mock/nasta { "svar": [503, 503] } låter de följande anropen till /styles svara så,
// GET /_mock/lage visar det som är sparat, POST /_mock/rensa tömmer.

import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const arg = (namn, annars) => {
  const i = process.argv.indexOf(`--${namn}`);
  return i >= 0 ? process.argv[i + 1] : annars;
};
const PORT = Number(arg("port", 3399));
const garments = (() => {
  try {
    const d = JSON.parse(readFileSync(arg("garments", ".data/nwg/prov-2026-12-02/garments-alla.json"), "utf8"));
    return Array.isArray(d) ? d : (d.items ?? []);
  } catch {
    return [];
  }
})();

/** Sparade stilar: "referens/produktnummer" → { data, active, source, filer }. */
const stilar = new Map();
/** Svarskoder som de följande anropen till /styles ska ge, i tur och ordning. */
let nasta = [];
const logg = [];

const json = (res, status, body) => {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) });
  res.end(text);
};
const kropp = (req) =>
  new Promise((resolve, reject) => {
    const delar = [];
    req.on("data", (d) => delar.push(d));
    req.on("end", () => resolve(Buffer.concat(delar)));
    req.on("error", reject);
  });

/** Formulärets delar: namn, filnamn och innehåll. */
function formular(buf, contentType) {
  const gr = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType ?? "");
  if (!gr) return null;
  const grans = Buffer.from(`--${gr[1] ?? gr[2]}`);
  const delar = [];
  let i = buf.indexOf(grans);
  while (i >= 0) {
    const start = i + grans.length;
    const slut = buf.indexOf(grans, start);
    if (slut < 0) break;
    const del = buf.subarray(start + 2, slut - 2);
    const huvudSlut = del.indexOf("\r\n\r\n");
    if (huvudSlut >= 0) {
      const huvud = del.subarray(0, huvudSlut).toString("utf8");
      delar.push({ namn: /name="([^"]*)"/.exec(huvud)?.[1] ?? "", fil: /filename="([^"]*)"/.exec(huvud)?.[1], data: del.subarray(huvudSlut + 4) });
    }
    i = slut;
  }
  return delar;
}

/** PDF-sidans mått i cm ur MediaBox (punkter). */
function pdfCm(buf) {
  const m = /\/MediaBox\s*\[\s*([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s*\]/.exec(buf.toString("latin1"));
  if (!m) return null;
  const cm = (pt) => Math.round((pt / 72) * 2.54 * 100) / 100;
  return { b: cm(Number(m[3]) - Number(m[1])), h: cm(Number(m[4]) - Number(m[2])) };
}

const ID = /^[A-Za-z0-9]+$/;
const tal = (v) => String(Math.round(v * 100) / 100);

/** New Waves kontroll, med de feltexter som är iakttagna. */
function kontrollera(nr, data, filer) {
  const fel = [];
  const shop = data.shop ?? {};
  for (const [falt, namn] of [["leagueId", "LeagueId"], ["teamId", "TeamId"], ["shopId", "ShopId"]]) if (typeof shop[falt] !== "string" || !ID.test(shop[falt])) fel.push(`shop: ${namn} "${shop[falt] ?? ""}" must be letters and digits only.`);
  const skus = Array.isArray(data.skus) ? data.skus : [];
  const farger = [...new Set(skus.map((s) => String(s.sku ?? "").split("-")[1]).filter(Boolean))];
  skus.forEach((s, i) => (s.images ?? []).forEach((bild) => filer.has(bild) || fel.push(`skus[${i}]: Picture ${bild} was not uploaded.`)));
  const prints = Array.isArray(data.prints) ? data.prints : [];
  const harTryck = new Set();
  prints.forEach((p, i) => {
    const fil = filer.get(p.printFile);
    if (!fil) return fel.push(`prints[${i}]: Print file ${p.printFile} was not uploaded.`);
    const sida = /\.pdf$/i.test(p.printFile) ? pdfCm(fil) : null;
    if (sida && (Math.abs(sida.b - p.widthCm) > 0.1 || Math.abs(sida.h - p.heightCm) > 0.1)) fel.push(`prints[${i}]: Print file "${p.printFile}" is ${tal(sida.b)} × ${tal(sida.h)} cm; the print is ${tal(p.widthCm)} × ${tal(p.heightCm)} cm. A print file's page must be the size it is printed, within 1 mm.`);
    for (const f of p.colorCode ? [String(p.colorCode)] : farger) harTryck.add(f);
  });
  for (const f of farger) if (!harTryck.has(f)) fel.push(`Style ${nr}0 color ${f} has no print.`);
  const stickat = prints.length > 0 && prints.every((p) => p.technique === "Knit");
  const placements = Array.isArray(data.placements) ? data.placements : [];
  const harPlacering = new Set();
  placements.forEach((p, i) => {
    if (!filer.has(p.file)) return fel.push(`placements[${i}]: Placement picture ${p.file} was not uploaded.`);
    for (const f of p.colorCode ? [String(p.colorCode)] : farger) harPlacering.add(f);
  });
  if (!stickat) for (const f of farger) if (!harPlacering.has(f)) fel.push(`Color ${f} has no placement picture.`);
  return fel;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const body = await kropp(req);
  try {
    if (req.method === "POST" && url.pathname === "/connect/token") return json(res, 200, { access_token: "lat-sas-token", expires_in: 3600, token_type: "Bearer", scope: "merch" });
    if (url.pathname === "/_mock/lage") return json(res, 200, { stilar: [...stilar].map(([k, s]) => ({ nyckel: k, active: s.active, source: s.source, shop: s.data.shop, skus: s.data.skus.length, filer: s.filer })), logg });
    if (req.method === "POST" && url.pathname === "/_mock/rensa") return stilar.clear(), (nasta = []), (logg.length = 0), json(res, 200, { ok: true });
    if (req.method === "POST" && url.pathname === "/_mock/nasta") return (nasta = JSON.parse(body.toString("utf8") || "{}").svar ?? []), json(res, 200, { ok: true });
    if (req.headers.authorization !== "Bearer lat-sas-token") return json(res, 401, { error: "invalid_token" });

    if (req.method === "GET" && url.pathname === "/garments") {
      const [sida, per] = [Number(url.searchParams.get("page") ?? 1), Math.min(100, Number(url.searchParams.get("pageSize") ?? 25))];
      return json(res, 200, { page: sida, pageSize: per, totalItems: garments.length, totalPages: Math.ceil(garments.length / per), items: garments.slice((sida - 1) * per, sida * per) });
    }

    if (req.method === "GET" && url.pathname === "/catalog/products") {
      const items = [...stilar.values()].filter((s) => s.active).flatMap((s) =>
        s.data.skus.map((x) => {
          const [nr, farg, storlek] = String(x.sku).split("-");
          return { sku: `${nr}${s.configId}-${farg}-${storlek}`, styleId: `${nr}${s.configId}`, productNumber: nr, color: { code: farg }, size: { code: storlek }, hierarchy: { league: { id: s.data.shop.leagueId, name: s.data.shop.leagueName }, club: { id: s.data.shop.teamId, name: s.data.shop.teamName }, collection: null, shops: [{ id: s.data.shop.shopId, name: s.data.shop.shopName }] }, addons: [], images: s.bilder[farg] ?? [], price: null, configId: s.configId };
        }),
      );
      const [sida, per] = [Number(url.searchParams.get("page") ?? 1), Math.min(100, Number(url.searchParams.get("pageSize") ?? 25))];
      return json(res, 200, { page: sida, pageSize: per, totalItems: items.length, totalPages: Math.max(1, Math.ceil(items.length / per)), items: items.slice((sida - 1) * per, sida * per) });
    }

    const stil = /^\/styles\/([^/]+)\/([^/]+)(\/active)?$/.exec(url.pathname);
    if (req.method === "PUT" && stil) {
      const [, ref, nr, active] = stil.map((x) => (x ? decodeURIComponent(x) : x));
      const nyckel = `${ref}/${nr}`;
      const tvingat = nasta.shift();
      logg.push({ vad: active ? "active" : url.searchParams.get("dryRun") === "true" ? "dryRun" : "uppladdning", nyckel, tvingat: tvingat ?? null });
      if (tvingat && tvingat >= 500) return json(res, tvingat, { title: "Service unavailable" });
      if (active) {
        const s = stilar.get(nyckel);
        if (!s) return json(res, 404, { success: false, errors: [`Style ${nyckel} was not found.`] });
        const vill = JSON.parse(body.toString("utf8") || "{}").active;
        if (typeof vill !== "boolean") return json(res, 400, { success: false, errors: ["active must be true or false."] });
        s.active = vill;
        return json(res, 200, { success: true, active: vill });
      }
      const dryRun = url.searchParams.get("dryRun") === "true";
      const delar = formular(body, req.headers["content-type"]);
      const dataDel = delar?.find((d) => d.namn === "data");
      if (!dataDel) return json(res, 400, { success: false, dryRun, errors: ["The form field data is missing."], items: [] });
      let data;
      try {
        data = JSON.parse(dataDel.data.toString("utf8"));
      } catch {
        return json(res, 400, { success: false, dryRun, errors: ["data is not valid JSON."], items: [] });
      }
      const filer = new Map(delar.filter((d) => d.fil).map((d) => [d.fil, d.data]));
      const fel = kontrollera(nr, data, filer);
      const finns = stilar.get(nyckel);
      if (finns && finns.source !== data.source) fel.push(`Style ${nyckel} was uploaded with source "${finns.source}" and cannot be changed to "${data.source}".`);
      if (tvingat === 400) fel.push("Forced validation error from the mock.");
      if (fel.length) return json(res, 400, { success: false, dryRun, errors: fel, items: [] });
      if (dryRun) return json(res, 200, { success: true, dryRun: true, errors: [], items: [] });
      const bilder = {};
      for (const x of data.skus) if (x.images?.length) bilder[String(x.sku).split("-")[1]] = x.images;
      // En avstängd produkt som laddas upp igen förblir avstängd.
      stilar.set(nyckel, { data, source: data.source, active: finns ? finns.active : true, configId: finns?.configId ?? String(200001 + stilar.size), bilder, filer: [...filer.keys()] });
      return json(res, 200, { success: true, dryRun: false, errors: [], items: data.skus.map((x) => ({ sku: x.sku })) });
    }
    return json(res, 404, { title: "Not found" });
  } catch (e) {
    return json(res, 500, { title: e instanceof Error ? e.message : "fel" });
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`Låtsasservern för New Waves Merch API lyssnar på http://127.0.0.1:${PORT} (${garments.length} SKU:er)`));
