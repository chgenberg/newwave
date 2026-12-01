import * as THREE from "three";
import type { Ruta, Vinkel } from "@/lib/nwg/types";

/**
 * Geometrin bakom Plagg3D: en ruta i en vy läggs som en lapp på plaggets yta. Lappen följer tyget, hamnar bara på
 * sidan som vetter mot vyn och får hål där något sticker ut framför tyget (snören, huvans kant).
 * Modellens mått: höjden är 1, så 0,01 är ungefär en centimeter på ett vuxenplagg.
 */

/** Vyns riktningar i modellen: `ut` pekar från plagget mot betraktaren, `hoger` åt höger i vyns bild. Upp är alltid +Y. */
export const VYER: Record<Vinkel, { ut: THREE.Vector3; hoger: THREE.Vector3; varv: number }> = {
  fram: { ut: new THREE.Vector3(0, 0, 1), hoger: new THREE.Vector3(1, 0, 0), varv: 0 },
  bak: { ut: new THREE.Vector3(0, 0, -1), hoger: new THREE.Vector3(-1, 0, 0), varv: Math.PI },
  vanster: { ut: new THREE.Vector3(1, 0, 0), hoger: new THREE.Vector3(0, 0, -1), varv: Math.PI / 2 },
  hoger: { ut: new THREE.Vector3(-1, 0, 0), hoger: new THREE.Vector3(0, 0, 1), varv: -Math.PI / 2 },
};

const UPP = new THREE.Vector3(0, 1, 0);

/** Plaggets alla trianglar i världens koordinater: nio tal per triangel för hörnen och nio för hörnens normaler. */
export type Yta = { pos: Float32Array; nor: Float32Array; antal: number; box: THREE.Box3 };

export function ytaAv(rot: THREE.Object3D): Yta {
  rot.updateMatrixWorld(true);
  const meshar: THREE.Mesh[] = [];
  rot.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshar.push(o as THREE.Mesh);
  });
  const horn = (m: THREE.Mesh) => Math.floor((m.geometry.index?.count ?? m.geometry.getAttribute("position").count) / 3) * 3;
  const antal = meshar.reduce((n, m) => n + horn(m), 0) / 3;
  const pos = new Float32Array(antal * 9);
  const nor = new Float32Array(antal * 9);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  let o = 0;
  for (const m of meshar) {
    const p = m.geometry.getAttribute("position");
    const n = m.geometry.getAttribute("normal");
    const index = m.geometry.index;
    nm.getNormalMatrix(m.matrixWorld);
    const start = o;
    for (let i = 0, till = horn(m); i < till; i++, o += 3) {
      const k = index ? index.getX(i) : i;
      v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld);
      pos[o] = v.x;
      pos[o + 1] = v.y;
      pos[o + 2] = v.z;
      box.expandByPoint(v);
      if (!n) continue;
      v.fromBufferAttribute(n, k).applyNormalMatrix(nm);
      nor[o] = v.x;
      nor[o + 1] = v.y;
      nor[o + 2] = v.z;
    }
    if (!n) plattaNormaler(pos, nor, start, o);
  }
  return { pos, nor, antal, box };
}

/** En modell utan normaler får triangelns egen riktning i alla tre hörnen. */
function plattaNormaler(pos: Float32Array, nor: Float32Array, fran: number, till: number) {
  for (let o = fran; o < till; o += 9) {
    const ax = pos[o + 3] - pos[o];
    const ay = pos[o + 4] - pos[o + 1];
    const az = pos[o + 5] - pos[o + 2];
    const bx = pos[o + 6] - pos[o];
    const by = pos[o + 7] - pos[o + 1];
    const bz = pos[o + 8] - pos[o + 2];
    const x = ay * bz - az * by;
    const y = az * bx - ax * bz;
    const z = ax * by - ay * bx;
    const l = Math.hypot(x, y, z) || 1;
    for (let k = 0; k < 9; k += 3) {
      nor[o + k] = x / l;
      nor[o + k + 1] = y / l;
      nor[o + k + 2] = z / l;
    }
  }
}

/** Första träffen för en stråle mot ytan: avståndet längs strålen och triangelns nummer. */
export function traff(yta: Yta, fran: THREE.Vector3, riktning: THREE.Vector3): { t: number; tri: number } | null {
  const { pos } = yta;
  const { x: ox, y: oy, z: oz } = fran;
  const { x: dx, y: dy, z: dz } = riktning;
  let bast = Infinity;
  let tri = -1;
  for (let i = 0; i < yta.antal; i++) {
    const o = i * 9;
    const e1x = pos[o + 3] - pos[o];
    const e1y = pos[o + 4] - pos[o + 1];
    const e1z = pos[o + 5] - pos[o + 2];
    const e2x = pos[o + 6] - pos[o];
    const e2y = pos[o + 7] - pos[o + 1];
    const e2z = pos[o + 8] - pos[o + 2];
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    const inv = 1 / det;
    const tx = ox - pos[o];
    const ty = oy - pos[o + 1];
    const tz = oz - pos[o + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const w = (dx * qx + dy * qy + dz * qz) * inv;
    if (w < 0 || u + w > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-6 && t < bast) {
      bast = t;
      tri = i;
    }
  }
  return tri < 0 ? null : { t: bast, tri };
}

/**
 * En ruta som lyser mot plagget: `mitt` är rutans mitt, `hoger`, `upp` och `ut` dess axlar (ut pekar från tyget mot
 * betraktaren). Ytan tas med från `bak` bakom mitten till `fram` framför den, om den lutar mindre än `brant`
 * (minsta cosinus mot `ut`).
 */
export type Projektor = {
  mitt: THREE.Vector3;
  hoger: THREE.Vector3;
  upp: THREE.Vector3;
  ut: THREE.Vector3;
  bredd: number;
  hojd: number;
  fram: number;
  bak: number;
  brant: number;
};

/** Ytan under en projektor, klippt efter rutan. `lokal` är hörnen i projektorns koordinater (x höger, y upp, z ut). */
export type Lapp = { lokal: Float32Array; nor: Float32Array; antal: number };

/** Klipper en månghörning (sex tal per hörn) mot halvplanet `tecken · (värde − grans) ≥ 0` längs en axel. */
function klipp(src: Float64Array, n: number, dst: Float64Array, axel: number, tecken: number, grans: number) {
  let ut = 0;
  for (let i = 0; i < n; i++) {
    const a = i * 6;
    const b = ((i + 1) % n) * 6;
    const da = tecken * (src[a + axel] - grans);
    const db = tecken * (src[b + axel] - grans);
    if (da >= 0) {
      for (let k = 0; k < 6; k++) dst[ut * 6 + k] = src[a + k];
      ut++;
    }
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      for (let k = 0; k < 6; k++) dst[ut * 6 + k] = src[a + k] + (src[b + k] - src[a + k]) * t;
      ut++;
    }
  }
  return ut;
}

export function projicera(yta: Yta, p: Projektor): Lapp {
  const { pos, nor } = yta;
  const { x: mx, y: my, z: mz } = p.mitt;
  const { x: hx, y: hy, z: hz } = p.hoger;
  const { x: ux, y: uy, z: uz } = p.upp;
  const { x: nx, y: ny, z: nz } = p.ut;
  const hw = p.bredd / 2;
  const hh = p.hojd / 2;
  const lokal: number[] = [];
  const normal: number[] = [];
  let a = new Float64Array(72);
  let b = new Float64Array(72);
  const byt = () => {
    const c = a;
    a = b;
    b = c;
  };
  for (let t = 0; t < yta.antal; t++) {
    const o = t * 9;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const dx = pos[o + k * 3] - mx;
      const dy = pos[o + k * 3 + 1] - my;
      const dz = pos[o + k * 3 + 2] - mz;
      const x = dx * hx + dy * hy + dz * hz;
      const y = dx * ux + dy * uy + dz * uz;
      const z = dx * nx + dy * ny + dz * nz;
      a[k * 6] = x;
      a[k * 6 + 1] = y;
      a[k * 6 + 2] = z;
      a[k * 6 + 3] = nor[o + k * 3];
      a[k * 6 + 4] = nor[o + k * 3 + 1];
      a[k * 6 + 5] = nor[o + k * 3 + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    if (x1 < -hw || x0 > hw || y1 < -hh || y0 > hh || z1 > p.fram || z0 < -p.bak) continue;
    // Bara det som vetter mot projektorn: triangeln själv (moturs sedd utifrån) och hörnens normaler.
    if ((a[6] - a[0]) * (a[13] - a[1]) - (a[7] - a[1]) * (a[12] - a[0]) <= 0) continue;
    if (((a[3] + a[9] + a[15]) * nx + (a[4] + a[10] + a[16]) * ny + (a[5] + a[11] + a[17]) * nz) / 3 < p.brant) continue;
    let n = 3;
    if (x0 < -hw) {
      n = klipp(a, n, b, 0, 1, -hw);
      byt();
    }
    if (x1 > hw) {
      n = klipp(a, n, b, 0, -1, hw);
      byt();
    }
    if (y0 < -hh) {
      n = klipp(a, n, b, 1, 1, -hh);
      byt();
    }
    if (y1 > hh) {
      n = klipp(a, n, b, 1, -1, hh);
      byt();
    }
    for (let k = 1; k < n - 1; k++) {
      for (const h of [0, k, k + 1]) {
        lokal.push(a[h * 6], a[h * 6 + 1], a[h * 6 + 2]);
        normal.push(a[h * 6 + 3], a[h * 6 + 4], a[h * 6 + 5]);
      }
    }
  }
  return { lokal: new Float32Array(lokal), nor: new Float32Array(normal), antal: lokal.length / 9 };
}

/** Höjdkarta över rutan: den yttersta ytan i varje cell, sedd från projektorn. −∞ där plagget saknas. */
type Karta = { h: Float32Array; nx: number; ny: number; cell: number };

/** Cellens sida: 2,5 mm på ett vuxenplagg, större för riktigt stora rutor. */
const CELL = 0.0025;
const STORST = 320;

function hojdkarta(lapp: Lapp, p: Projektor): Karta {
  const cell = Math.max(CELL, p.bredd / STORST, p.hojd / STORST);
  const nx = Math.max(1, Math.ceil(p.bredd / cell));
  const ny = Math.max(1, Math.ceil(p.hojd / cell));
  const h = new Float32Array(nx * ny).fill(-Infinity);
  const l = lapp.lokal;
  const satt = (x: number, y: number, z: number) => {
    const cx = Math.min(nx - 1, Math.max(0, Math.floor(x)));
    const cy = Math.min(ny - 1, Math.max(0, Math.floor(y)));
    if (z > h[cy * nx + cx]) h[cy * nx + cx] = z;
  };
  for (let t = 0; t < lapp.antal; t++) {
    const o = t * 9;
    const ax = (l[o] + p.bredd / 2) / cell;
    const ay = (l[o + 1] + p.hojd / 2) / cell;
    const bx = (l[o + 3] + p.bredd / 2) / cell;
    const by = (l[o + 4] + p.hojd / 2) / cell;
    const cx = (l[o + 6] + p.bredd / 2) / cell;
    const cy = (l[o + 7] + p.hojd / 2) / cell;
    // Små trianglar kan hamna mellan cellernas mittpunkter; hörnen sätts därför alltid.
    satt(ax, ay, l[o + 2]);
    satt(bx, by, l[o + 5]);
    satt(cx, cy, l[o + 8]);
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    const xa = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const xb = Math.min(nx - 1, Math.ceil(Math.max(ax, bx, cx)));
    const ya = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const yb = Math.min(ny - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const l0 = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / d;
        const l1 = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / d;
        const l2 = 1 - l0 - l1;
        if (l0 < -1e-4 || l1 < -1e-4 || l2 < -1e-4) continue;
        const z = l0 * l[o + 2] + l1 * l[o + 5] + l2 * l[o + 8];
        if (z > h[y * nx + x]) h[y * nx + x] = z;
      }
    }
  }
  return { h, nx, ny, cell };
}

/** Minsta eller största värdet inom `r` celler åt alla håll; celler utan plagg räknas inte. */
function inom(src: Float32Array, nx: number, ny: number, r: number, storst: boolean): Float32Array {
  const start = storst ? -Infinity : Infinity;
  const valj = storst ? Math.max : Math.min;
  const rad = new Float32Array(nx * ny);
  const ut = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      let v = start;
      for (let q = Math.max(0, x - r); q <= Math.min(nx - 1, x + r); q++) {
        const s = src[y * nx + q];
        if (Number.isFinite(s)) v = valj(v, s);
      }
      rad[y * nx + x] = v;
    }
  }
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      let v = start;
      for (let q = Math.max(0, y - r); q <= Math.min(ny - 1, y + r); q++) {
        const s = rad[q * nx + x];
        if (Number.isFinite(s)) v = valj(v, s);
      }
      ut[y * nx + x] = v;
    }
  }
  return ut;
}

/** Bara det yttersta lagret: det som ligger gömt bakom ytan (kroppens sida innanför ärmen) får ingen lapp. */
function ytterst(lapp: Lapp, karta: Karta, p: Projektor, slack = 0.02): Lapp {
  const { h, nx, ny, cell } = karta;
  const behall: number[] = [];
  const l = lapp.lokal;
  for (let t = 0; t < lapp.antal; t++) {
    const o = t * 9;
    const cx = Math.min(nx - 1, Math.max(0, Math.floor(((l[o] + l[o + 3] + l[o + 6]) / 3 + p.bredd / 2) / cell)));
    const cy = Math.min(ny - 1, Math.max(0, Math.floor(((l[o + 1] + l[o + 4] + l[o + 7]) / 3 + p.hojd / 2) / cell)));
    if (Math.max(l[o + 2], l[o + 5], l[o + 8]) >= h[cy * nx + cx] - slack) behall.push(t);
  }
  if (behall.length === lapp.antal) return lapp;
  const lokal = new Float32Array(behall.length * 9);
  const nor = new Float32Array(behall.length * 9);
  behall.forEach((t, i) => {
    lokal.set(l.subarray(t * 9, t * 9 + 9), i * 9);
    nor.set(lapp.nor.subarray(t * 9, t * 9 + 9), i * 9);
  });
  return { lokal, nor, antal: behall.length };
}

/** En mask över en ruta: rad 0 nederst, 255 = inget tryck här. */
export type Mask = { data: Uint8Array; nx: number; ny: number };

/**
 * Snören: smala upphöjningar med branta sidor. Minst 4–5 mm över tyget inom en dryg centimeter åt varje håll, och en
 * flank brantare än 63° intill. Veck i tyget är lika höga men flacka (uppmätt på alla 14 modellerna: veckens flanker
 * lutar högst 1,6, snörenas minst 1,8 och oftast 3–10), så de behåller trycket.
 */
const SMAL_HOJD = 0.0053;
const SMAL_BREDD = 0.015;
const FLANK_NARA = 0.008;
const FLANK_BRANT = 2;

/**
 * Tyget utan smala upphöjningar: lägsta ytan inom `r` celler, och sedan den högsta av dem. Rutan förlängs först utåt
 * med sina kantvärden. Annars ser en remsa av tyget mellan rutans kant och ett stup (ärmens kant) själv smal ut.
 */
function utanSmalt(karta: Karta, r: number): Float32Array {
  const { h, nx, ny } = karta;
  const bx = nx + 2 * r;
  const by = ny + 2 * r;
  const stor = new Float32Array(bx * by);
  for (let y = 0; y < by; y++) {
    const fy = Math.min(ny - 1, Math.max(0, y - r));
    for (let x = 0; x < bx; x++) stor[y * bx + x] = h[fy * nx + Math.min(nx - 1, Math.max(0, x - r))];
  }
  const oppnad = inom(inom(stor, bx, by, r, false), bx, by, r, true);
  const ut = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) ut[y * nx + x] = oppnad[(y + r) * bx + x + r];
  return ut;
}

function smalt(karta: Karta, flagga: Uint8Array) {
  const { h, nx, ny, cell } = karta;
  const grund = utanSmalt(karta, Math.max(1, Math.round(SMAL_BREDD / cell)));
  const lutning = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const i = y * nx + x;
      if (!Number.isFinite(h[i])) continue;
      const v = x > 0 ? h[i - 1] : -Infinity;
      const o = x < nx - 1 ? h[i + 1] : -Infinity;
      const u = y > 0 ? h[i - nx] : -Infinity;
      const n = y < ny - 1 ? h[i + nx] : -Infinity;
      const gx = Number.isFinite(v) && Number.isFinite(o) ? (o - v) / (2 * cell) : 0;
      const gy = Number.isFinite(u) && Number.isFinite(n) ? (n - u) / (2 * cell) : 0;
      lutning[i] = Math.hypot(gx, gy);
    }
  }
  const brant = inom(lutning, nx, ny, Math.max(1, Math.round(FLANK_NARA / cell)), true);
  for (let i = 0; i < nx * ny; i++) if (Number.isFinite(h[i]) && h[i] - grund[i] > SMAL_HOJD && brant[i] > FLANK_BRANT) flagga[i] = 1;
}

/**
 * Större saker som hänger framför tyget (huvans spets över ryggen, en krage).
 *
 * Tryckets egen yta är den under rutans mitt, så långt den når utan tvära steg. Ett plan läggs genom den, och det som
 * inte hör till ytan och ligger minst en centimeter framför planet får inget tryck. Tyget på andra sidan ett snöre
 * ligger i planet och behåller trycket; kroppen bakom en ärm ligger bakom det. Når ytan runt ett hinder utan tvärt
 * steg räknas hindret till ytan och behåller trycket, hellre det än hål i tyg. Skulle mer än halva rutan hamna
 * framför är det rutan som ligger fel, och då litar vi inte på måttet.
 */
const FRAMFOR_LAGST = 0.011;
const FRAMFOR_MEST = 0.5;

function framfor(karta: Karta, flagga: Uint8Array) {
  const { h, nx, ny, cell } = karta;
  let mitt = -1;
  let narmast = Infinity;
  let finns = 0;
  for (let i = 0; i < nx * ny; i++) {
    if (!Number.isFinite(h[i])) continue;
    finns++;
    const d = Math.hypot((i % nx) + 0.5 - nx / 2, Math.floor(i / nx) + 0.5 - ny / 2);
    if (d < narmast) {
      narmast = d;
      mitt = i;
    }
  }
  if (mitt < 0) return;

  const egen = new Uint8Array(nx * ny);
  const ko = [mitt];
  egen[mitt] = 1;
  // Summor för planet genom den egna ytan (minsta kvadrat).
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let sxz = 0;
  let syz = 0;
  while (ko.length) {
    const i = ko.pop()!;
    const x = i % nx;
    const y = Math.floor(i / nx);
    n++;
    sx += x;
    sy += y;
    sz += h[i];
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
    sxz += x * h[i];
    syz += y * h[i];
    for (const j of [x > 0 ? i - 1 : -1, x < nx - 1 ? i + 1 : -1, y > 0 ? i - nx : -1, y < ny - 1 ? i + nx : -1]) {
      if (j < 0 || egen[j] || !Number.isFinite(h[j]) || Math.abs(h[i] - h[j]) > FLANK_BRANT * cell) continue;
      egen[j] = 1;
      ko.push(j);
    }
  }
  if (n === finns) return;
  const a11 = sxx - (sx * sx) / n;
  const a22 = syy - (sy * sy) / n;
  const a12 = sxy - (sx * sy) / n;
  const b1 = sxz - (sx * sz) / n;
  const b2 = syz - (sy * sz) / n;
  const det = a11 * a22 - a12 * a12;
  // En yta på en enda rad eller kolumn har ingen lutning åt det andra hållet.
  const gx = det > 1e-6 ? (b1 * a22 - b2 * a12) / det : a11 > 1e-6 ? b1 / a11 : 0;
  const gy = det > 1e-6 ? (a11 * b2 - a12 * b1) / det : a22 > 1e-6 ? b2 / a22 : 0;
  const g0 = (sz - gx * sx - gy * sy) / n;

  const hit: number[] = [];
  for (let i = 0; i < nx * ny; i++) {
    if (egen[i] || !Number.isFinite(h[i])) continue;
    if (h[i] - g0 - gx * (i % nx) - gy * Math.floor(i / nx) > FRAMFOR_LAGST) hit.push(i);
  }
  if (hit.length > finns * FRAMFOR_MEST) return;
  for (const i of hit) flagga[i] = 1;
}

/** Det som sticker ut framför tyget i rutan, eller null om inget gör det. */
function utstick(karta: Karta): Mask | null {
  const { nx, ny } = karta;
  const flagga = new Uint8Array(nx * ny);
  smalt(karta, flagga);
  framfor(karta, flagga);
  if (!flagga.some((v) => v)) return null;
  // En cell till åt alla håll, så att snörets fot också blir fri.
  const vidgad = inom(Float32Array.from(flagga), nx, ny, 1, true);
  const data = new Uint8Array(nx * ny);
  for (let i = 0; i < nx * ny; i++) data[i] = vidgad[i] > 0 ? 255 : 0;
  return { data, nx, ny };
}

/**
 * Tygets egen längd längs en av rutans axlar: `tabell[i]` är sträckan längs ytan från rutans kant till cellkant `i`.
 * Lutningen är medianen över rutans andra led, så att hela trycket sträcks lika och ett snöre på tvären inte räknas.
 * Med den lindas ett tryck runt en ärm med sina rätta mått i stället för att dras ut där ärmen viker undan.
 */
type Langd = { tabell: Float32Array; cell: number; halv: number; noll: number };

/** Brantare än så räknas inte in i längden (56°): bortom det är det inte längre samma yta. */
const BRANTAST = 1.5;

function langd(karta: Karta, mask: Mask | null, axel: 0 | 1, utstrackning: number): Langd {
  const { h, nx, ny, cell } = karta;
  const n = axel === 0 ? nx : ny;
  const m = axel === 0 ? ny : nx;
  const vid = (i: number, j: number) => (axel === 0 ? j * nx + i : i * nx + j);
  const lut = new Float32Array(n);
  const prov: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    prov.length = 0;
    for (let j = 0; j < m && b > a; j++) {
      const ia = vid(a, j);
      const ib = vid(b, j);
      if (!Number.isFinite(h[ia]) || !Number.isFinite(h[ib]) || mask?.data[ia] || mask?.data[ib]) continue;
      prov.push((h[ib] - h[ia]) / ((b - a) * cell));
    }
    prov.sort((p, q) => p - q);
    lut[i] = prov.length ? Math.min(BRANTAST, Math.max(-BRANTAST, prov[prov.length >> 1])) : 0;
  }
  const tabell = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) {
    // Jämnad över fem celler, så att en enstaka kant i modellen inte ger ett hack i trycket.
    let g = 0;
    let k = 0;
    for (let q = Math.max(0, i - 2); q <= Math.min(n - 1, i + 2); q++, k++) g += lut[q];
    tabell[i + 1] = tabell[i] + cell * Math.hypot(1, g / k);
  }
  const l: Langd = { tabell, cell, halv: utstrackning / 2, noll: 0 };
  l.noll = langs(l, 0);
  return l;
}

/** Sträckan längs ytan från rutans mitt till läget `x` (rutans egna koordinater, noll i mitten). */
function langs(l: Langd, x: number) {
  const i = Math.min(l.tabell.length - 1, Math.max(0, (x + l.halv) / l.cell));
  const a = Math.min(l.tabell.length - 2, Math.floor(i));
  return l.tabell[a] + (l.tabell[a + 1] - l.tabell[a]) * (i - a) - l.noll;
}

/** Läget i rutan där sträckan längs ytan från mitten är `s`. */
function lage(l: Langd, s: number) {
  const t = l.tabell;
  const mal = s + l.noll;
  let a = 0;
  let b = t.length - 1;
  if (mal <= t[0]) return -l.halv;
  if (mal >= t[b]) return b * l.cell - l.halv;
  while (b - a > 1) {
    const c = (a + b) >> 1;
    if (t[c] <= mal) a = c;
    else b = c;
  }
  return (a + (mal - t[a]) / (t[b] - t[a])) * l.cell - l.halv;
}

/** En ruta i en vy (andelar av plaggets ruta i vyn) som mitt och mått i modellens enheter, i planet genom plaggets mitt. */
export function rutaIVy(box: THREE.Box3, vy: Vinkel, r: Ruta) {
  const { ut, hoger } = VYER[vy];
  const storlek = box.getSize(new THREE.Vector3());
  const bred = Math.abs(hoger.dot(storlek));
  const mitt = box
    .getCenter(new THREE.Vector3())
    .addScaledVector(hoger, (r.x + r.w / 2 - 0.5) * bred)
    .addScaledVector(UPP, (0.5 - r.y - r.h / 2) * storlek.y);
  return { mitt, bredd: r.w * bred, hojd: r.h * storlek.y, djup: Math.abs(ut.dot(storlek)) };
}

/** En lapp färdig att bli geometri: `u` och `v` ger bildens läge (0–1, v nedåt) för ett läge i projektorns ruta. */
export type Lagd = { lapp: Lapp; projektor: Projektor; u: (x: number) => number; v: (y: number) => number; mask: Mask | null };

/**
 * En ram eller ett hinder: rutan precis som den syns i vyn, rakt projicerad på det yttersta lagret.
 * Null om rutan ligger utanför plagget.
 */
export function lappIVy(yta: Yta, vy: Vinkel, r: Ruta, utanfor = 0): Lagd | null {
  const { ut, hoger } = VYER[vy];
  const ruta = rutaIVy(yta.box, vy, r);
  if (ruta.bredd <= 0 || ruta.hojd <= 0) return null;
  // `utanfor` vidgar rutan åt alla håll, så att en ram hamnar utanför ytan den visar.
  const bredd = ruta.bredd + 2 * utanfor;
  const hojd = ruta.hojd + 2 * utanfor;
  const projektor: Projektor = { mitt: ruta.mitt, hoger, upp: UPP, ut, bredd, hojd, fram: Infinity, bak: Infinity, brant: 0.05 };
  const allt = projicera(yta, projektor);
  if (!allt.antal) return null;
  return { lapp: ytterst(allt, hojdkarta(allt, projektor), projektor), projektor, u: (x) => x / bredd + 0.5, v: (y) => 0.5 - y / hojd, mask: null };
}

/**
 * Ett tryck: bilden (med proportionen `aspekt` = bredd / höjd) ryms i zonens ruta, centrerad eller överst. Mitten
 * hittas med en stråle från vyns håll. Trycket läggs från samma håll som zonen är ritad och mäts längs tyget, så att
 * det får sina rätta mått där ytan lutar eller buktar och ändå aldrig hamnar utanför zonen sedd i vyn. Bilden blir
 * aldrig spegelvänd: höger i bilden är höger i vyn. Null om det inte finns något plagg under tryckets mitt.
 */
export function lappForTryck(yta: Yta, zon: Ruta & { vy: Vinkel }, aspekt: number, overst: boolean): Lagd | null {
  const { ut, hoger } = VYER[zon.vy];
  const ruta = rutaIVy(yta.box, zon.vy, zon);
  if (ruta.bredd <= 0 || ruta.hojd <= 0 || !(aspekt > 0)) return null;
  const bredd = Math.min(ruta.bredd, ruta.hojd * aspekt);
  const hojd = bredd / aspekt;
  const fran = ruta.mitt
    .clone()
    .addScaledVector(UPP, overst ? (ruta.hojd - hojd) / 2 : 0)
    .addScaledVector(ut, ruta.djup);
  const inat = ut.clone().negate();
  const mitt = traff(yta, fran, inat);
  if (!mitt) return null;
  const rak: Projektor = {
    mitt: fran.addScaledVector(inat, mitt.t),
    hoger,
    upp: UPP,
    ut,
    bredd,
    hojd,
    fram: Infinity,
    bak: Math.max(bredd, hojd) * 0.6 + 0.02,
    brant: 0.3,
  };

  // Först rakt på, för att mäta tyget: hur långt trycket räcker längs ytan åt varje håll.
  const forst = projicera(yta, rak);
  if (!forst.antal) return null;
  const matt = hojdkarta(forst, rak);
  const hinder = utstick(matt);
  const lx = langd(matt, hinder, 0, bredd);
  const ly = langd(matt, hinder, 1, hojd);
  const x0 = lage(lx, -bredd / 2);
  const x1 = lage(lx, bredd / 2);
  const y0 = lage(ly, -hojd / 2);
  const y1 = lage(ly, hojd / 2);
  if (!(x1 > x0) || !(y1 > y0)) return null;

  // Sedan den ruta som trycket faktiskt täcker, med bilden utlagd längs tyget.
  const xm = (x0 + x1) / 2;
  const ym = (y0 + y1) / 2;
  const projektor: Projektor = { ...rak, mitt: rak.mitt.clone().addScaledVector(hoger, xm).addScaledVector(UPP, ym), bredd: x1 - x0, hojd: y1 - y0 };
  const allt = projicera(yta, projektor);
  if (!allt.antal) return null;
  const karta = hojdkarta(allt, projektor);
  const u = (x: number) => langs(lx, x + xm) / bredd + 0.5;
  const v = (y: number) => 0.5 - langs(ly, y + ym) / hojd;
  return { lapp: ytterst(allt, karta, projektor), projektor, u, v, mask: iBilden(utstick(karta), projektor, karta.cell, lx, ly, xm, ym, bredd, hojd) };
}

/** Masken flyttad från rutans celler till bildens: samma mått längs tyget som bilden själv. */
function iBilden(mask: Mask | null, p: Projektor, cell: number, lx: Langd, ly: Langd, xm: number, ym: number, bredd: number, hojd: number): Mask | null {
  if (!mask) return null;
  const { nx, ny } = mask;
  const kolumn = new Int32Array(nx);
  const rad = new Int32Array(ny);
  for (let i = 0; i < nx; i++) kolumn[i] = Math.min(nx - 1, Math.max(0, Math.floor((lage(lx, ((i + 0.5) / nx - 0.5) * bredd) - xm + p.bredd / 2) / cell)));
  for (let j = 0; j < ny; j++) rad[j] = Math.min(ny - 1, Math.max(0, Math.floor((lage(ly, ((j + 0.5) / ny - 0.5) * hojd) - ym + p.hojd / 2) / cell)));
  const data = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) data[j * nx + i] = mask.data[rad[j] * nx + kolumn[i]];
  return { data, nx, ny };
}

/** Lappen som geometri. Hörnen lyfts en aning ur ytan. Bildens rad 0 är överst (se `texturAv`). */
export function geometriAv({ lapp, projektor: p, u, v }: Lagd, lyft = 0.0005): THREE.BufferGeometry {
  const n = lapp.antal * 3;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = lapp.lokal[i * 3];
    const y = lapp.lokal[i * 3 + 1];
    const z = lapp.lokal[i * 3 + 2];
    const nl = Math.hypot(lapp.nor[i * 3], lapp.nor[i * 3 + 1], lapp.nor[i * 3 + 2]) || 1;
    for (let k = 0; k < 3; k++) {
      const axel = k === 0 ? "x" : k === 1 ? "y" : "z";
      pos[i * 3 + k] = p.mitt[axel] + x * p.hoger[axel] + y * p.upp[axel] + z * p.ut[axel] + (lapp.nor[i * 3 + k] / nl) * lyft;
    }
    uv[i * 2] = u(x);
    uv[i * 2 + 1] = v(y);
  }
  const geometri = new THREE.BufferGeometry();
  geometri.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometri.setAttribute("normal", new THREE.BufferAttribute(lapp.nor.slice(), 3));
  geometri.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometri;
}

/**
 * En rityta som textur. Genomskinliga bildpunkter får bildens medelfärg (ritytan nollar dem annars till svart), så att
 * kanterna inte får en mörk rand när texturen förminskas. Rad 0 är bildens överkant.
 */
export function texturAv(rityta: HTMLCanvasElement): THREE.DataTexture | null {
  const ctx = rityta.getContext("2d");
  if (!ctx) return null;
  const bild = ctx.getImageData(0, 0, rityta.width, rityta.height);
  const d = bild.data;
  let r = 0;
  let g = 0;
  let b = 0;
  let vikt = 0;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (!a) continue;
    r += d[i] * a;
    g += d[i + 1] * a;
    b += d[i + 2] * a;
    vikt += a;
  }
  if (vikt) {
    r = Math.round(r / vikt);
    g = Math.round(g / vikt);
    b = Math.round(b / vikt);
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]) continue;
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
  }
  const textur = new THREE.DataTexture(new Uint8Array(d.buffer), rityta.width, rityta.height, THREE.RGBAFormat);
  textur.colorSpace = THREE.SRGBColorSpace;
  textur.magFilter = THREE.LinearFilter;
  textur.minFilter = THREE.LinearMipmapLinearFilter;
  textur.generateMipmaps = true;
  textur.anisotropy = 8;
  textur.needsUpdate = true;
  return textur;
}
