"use client";

import { OrbitControls, useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, type ComponentRef, type ReactNode, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BASE_COLOR, isHex } from "@/lib/newwave/colors";
import type { Ruta, Vinkel } from "@/lib/nwg/types";
import { geometriAv, lappForTryck, lappIVy, type Mask, rutaIVy, texturAv, VYER, type Yta, ytaAv } from "./projektion";

/**
 * Ett av New Waves blankplagg i 3D, i vald färg och med klubbens tryck i sin yta, att vrida på.
 * Ytorna och hindren kommer ur lib/nwg/plagg.json: rutor i andelar av plaggets ruta i en vy (se `NwgZon`).
 */

type Zon = Ruta & { vy: Vinkel };

export type Plagg3DTryck = {
  /** Bildens adress (PNG eller SVG med genomskinlig bakgrund, samma ursprung). */
  url: string;
  /** Ytan trycket läggs i: trycket ryms i rutan med bevarade proportioner, centrerat (överst i rutan om `overst`). */
  zon: Zon;
  overst?: boolean;
};

export type Plagg3DProps = {
  /** T.ex. "/newwave/models/nwg-3440010.glb". */
  modell: string;
  /** Plaggets färg som hex. */
  farg: string;
  tryck?: Plagg3DTryck[];
  /** Ritar de tillåtna ytornas ramar på plagget (tunna linjer), som stöd när man placerar. */
  visaZoner?: (Zon & { farg?: string })[];
  /** Ritar hindren (framifrån) som randiga röda rutor, för granskning. */
  visaHinder?: Ruta[];
  /** Startvy. Standard "fram". Ändras den vrids plagget dit. */
  vy?: Vinkel;
  /** Snurrar långsamt tills man tar i den. Standard av. */
  snurra?: boolean;
  /**
   * Vrider startvyn så många grader runt plagget (positivt åt höger sett från kameran), så att en stillbild syns vara
   * 3D. Standard 0: plagget rakt framifrån (eller rakt från `vy`). Används av 3D-bilderna till klubbens mejl.
   */
  vrid?: number;
  /** Bestämmer storleken (t.ex. "absolute inset-0" eller "h-full w-full"). Utan den: en ruta i 3:4 med full bredd. */
  className?: string;
  /**
   * Behåller den ritade bilden i duken, så att vyn går att spara som bild (`canvas.toBlob`). Läses när vyn skapas.
   * Standard av: det kostar lite minne och behövs bara där bilden ska gå att ladda ner.
   */
  fangbar?: boolean;
};

/** En vy som ska gå att spara ritas tätare, så att bilden blir drygt 1 000 punkter bred också på en vanlig skärm. */
const FANGBAR_DPR: [number, number] = [2.6, 3];

const INGA_TRYCK: Plagg3DTryck[] = [];
const INGA_ZONER: (Zon & { farg?: string })[] = [];
const INGA_HINDER: Ruta[] = [];

/** Kamerans öppningsvinkel, hur högt över horisonten den står och hur mycket luft plagget får. */
const SYNFALT = 28;
const HOJD = 0.07;
const LUFT = 1.1;

type Ton = { farg: { value: THREE.Color }; andel: { value: number } };
const tonade = new WeakMap<THREE.Material, Ton>();

/**
 * Infärgningen, på samma sätt som i designstudion (ProductScene): modellens textur är det svarta plagget, och
 * skuggaren färgar om det mörka tyget men låter ljusa detaljer (etiketter, metall) vara. Färgbyte ändrar bara två värden.
 *
 * Två saker skiljer, för att plagget ska få den färg som beställts (ljuset är ställt därefter, se `RUM`):
 * – Texturen får väga mindre (0,96 + l i stället för 0,62 + 2,4 l). Den bär fotots skuggor, olika i olika fält av
 *   modellen, och de syns som fläckar i ljusa färger.
 * – Alla färger får ett litet golv (0,014). Tonkurvan drar bort mer blänk än matt tyg har, och utan golvet blir svart
 *   och marinblått en mörk siluett.
 */
function forberedTon(material: THREE.Material): Ton {
  const m = material as THREE.MeshStandardMaterial;
  // React kan köra detta två gånger för samma material; skuggaren ska fortsätta läsa samma värden.
  const kand = tonade.get(m);
  if (kand) return kand;
  const ton: Ton = { farg: { value: new THREE.Color("#ffffff") }, andel: { value: 0 } };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.tint = ton.farg;
    shader.uniforms.tintAmount = ton.andel;
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", "uniform vec3 tint;\nuniform float tintAmount;\nvoid main() {").replace(
      "#include <map_fragment>",
      `#ifdef USE_MAP
        vec4 texel = texture2D( map, vMapUv );
        float l = dot( texel.rgb, vec3( 0.299, 0.587, 0.114 ) );
        vec3 dyed = tint * ( 0.96 + l );
        float keep = smoothstep( 0.32, 0.5, l );
        diffuseColor *= vec4( mix( texel.rgb, mix( dyed, texel.rgb, keep ), tintAmount ), texel.a );
      #else
        diffuseColor.rgb *= mix( vec3( 1.0 ), tint, tintAmount );
      #endif
      diffuseColor.rgb += vec3( 0.014 );`,
    );
  };
  m.customProgramCacheKey = () => "nwg-ton-v2";
  m.needsUpdate = true;
  tonade.set(m, ton);
  return ton;
}

function sattTon(t: Ton, hex: string) {
  // Också den korta formen (#FFF) duger; allt annat blir modellens egen svarta.
  const lang = /^#[0-9a-f]{3}$/i.test(hex) ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const farg = isHex(lang) ? lang.toUpperCase() : BASE_COLOR;
  t.farg.value.set(farg);
  t.andel.value = farg === BASE_COLOR ? 0 : 1;
}

/**
 * Modellernas kartor för blankhet och metall är gissade av modellbygget och har hela fält som blänker som metall.
 * Ett plagg är tyg överallt: matt och utan metall.
 */
function mattTyg(material: THREE.Material) {
  const m = material as THREE.MeshStandardMaterial;
  if (!m.isMeshStandardMaterial) return;
  m.roughnessMap = null;
  m.metalnessMap = null;
  m.roughness = 0.9;
  m.metalness = 0;
}

/** En egen kopia av modellen med egna material, så att samma modell kan visas i flera färger samtidigt. */
function klona(scen: THREE.Object3D) {
  const rot = scen.clone(true);
  const material: THREE.Material[] = [];
  rot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const kopia = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => x.clone());
    for (const k of kopia) mattTyg(k);
    material.push(...kopia);
    m.material = Array.isArray(m.material) ? kopia : kopia[0];
  });
  rot.updateMatrixWorld(true);
  return { rot, material };
}

/** Ljusets styrka: rummet runt om, grundljuset och lampan. Tillsammans ger de en yta vänd mot kameran drygt sin egen färg. */
const RUM = 0.48;
const GRUND = 0.2;
const LAMPA = 0.85;

/** Mjukt, jämnt ljus: ett ljust rum runt om och en lampa snett uppifrån som följer kameran, så att alla sidor syns lika bra. */
function Ljus({ mitt }: { mitt: THREE.Vector3 }) {
  const get = useThree((s) => s.get);
  const lampa = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const { gl, scene, invalidate } = get();
    const pmrem = new THREE.PMREMGenerator(gl);
    const rum = new RoomEnvironment();
    const miljo = pmrem.fromScene(rum, 0.04).texture;
    rum.dispose();
    pmrem.dispose();
    scene.environment = miljo;
    scene.environmentIntensity = RUM;
    invalidate();
    return () => {
      scene.environment = null;
      miljo.dispose();
    };
  }, [get]);
  useFrame(({ camera }) => {
    const l = lampa.current;
    if (!l) return;
    l.position.set(-0.55, 0.9, 1).applyQuaternion(camera.quaternion).multiplyScalar(4).add(mitt);
    l.target.position.copy(mitt);
    l.target.updateMatrixWorld();
  });
  return (
    <>
      <ambientLight intensity={GRUND} />
      <directionalLight ref={lampa} intensity={LAMPA} />
    </>
  );
}

/** Kameran: hela plagget i bild, dra för att vrida, nyp eller rulla för att komma närmare. Byts vyn vrids plagget dit. */
function Kamera({ box, vy, snurra, vrid }: { box: THREE.Box3; vy: Vinkel; snurra: boolean; vrid: number }) {
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const bredd = useThree((s) => s.size.width);
  const hojd = useThree((s) => s.size.height);
  const styr = useRef<ComponentRef<typeof OrbitControls>>(null);
  const mitt = useMemo(() => box.getCenter(new THREE.Vector3()), [box]);
  const avstand = useMemo(() => {
    const s = box.getSize(new THREE.Vector3());
    const tan = Math.tan((SYNFALT * Math.PI) / 360);
    // Plagget ska rymmas från alla håll: bredden räknas som diagonalen sedd uppifrån.
    const radie = Math.hypot(s.x, s.z) / 2;
    return Math.max(s.y / 2 / tan, radie / (tan * (bredd / Math.max(1, hojd)))) * LUFT + radie * 0.5;
  }, [box, bredd, hojd]);

  // Den som tar i plagget, eller byter vy, stoppar snurrandet.
  const [rord, setRord] = useState(false);
  const [sedd, setSedd] = useState(vy);
  if (sedd !== vy) {
    setSedd(vy);
    setRord(true);
  }

  const stall = useCallback(
    (varv: number, lutning: number, r: number) => {
      const { camera } = get();
      camera.position.set(mitt.x + r * Math.sin(varv) * Math.cos(lutning), mitt.y + r * Math.sin(lutning), mitt.z + r * Math.cos(varv) * Math.cos(lutning));
      camera.lookAt(mitt);
      styr.current?.update();
      invalidate();
    },
    [get, mitt, invalidate],
  );

  const vridning = useRef<{ start: number; fran: [number, number]; till: [number, number] } | null>(null);
  const visat = useRef<{ box: THREE.Box3; avstand: number; vy: Vinkel } | null>(null);
  /** Vyns håll runt plagget, med den extra vridningen. */
  const hall = VYER[vy].varv + (vrid * Math.PI) / 180;
  useLayoutEffect(() => {
    const forr = visat.current;
    visat.current = { box, avstand, vy };
    if (!forr || forr.box !== box) {
      vridning.current = null;
      stall(hall, HOJD, avstand);
      return;
    }
    const d = get().camera.position.clone().sub(mitt);
    const r = d.length() || avstand;
    const nu: [number, number] = [Math.atan2(d.x, d.z), Math.asin(THREE.MathUtils.clamp(d.y / r, -1, 1))];
    // Ny storlek på ytan: samma håll och samma inzoomning som nyss.
    if (forr.avstand !== avstand) stall(nu[0], nu[1], (r * avstand) / forr.avstand);
    if (forr.vy !== vy) {
      const kortast = THREE.MathUtils.euclideanModulo(hall - nu[0] + Math.PI, Math.PI * 2) - Math.PI;
      vridning.current = { start: performance.now(), fran: nu, till: [nu[0] + kortast, HOJD] };
      invalidate();
    }
  }, [box, avstand, vy, hall, mitt, get, stall, invalidate]);

  useFrame(() => {
    const v = vridning.current;
    if (!v) return;
    const k = Math.min(1, (performance.now() - v.start) / 650);
    const e = 1 - Math.pow(1 - k, 3);
    if (k >= 1) vridning.current = null;
    stall(v.fran[0] + (v.till[0] - v.fran[0]) * e, v.fran[1] + (v.till[1] - v.fran[1]) * e, get().camera.position.distanceTo(mitt));
  });

  return (
    <>
      <Ljus mitt={mitt} />
      <OrbitControls
        ref={styr}
        makeDefault
        target={mitt}
        enablePan={false}
        enableDamping
        dampingFactor={0.1}
        rotateSpeed={0.85}
        zoomSpeed={0.7}
        minPolarAngle={Math.PI / 2 - 0.6}
        maxPolarAngle={Math.PI / 2 + 0.35}
        minDistance={avstand * 0.45}
        maxDistance={avstand * 1.25}
        autoRotate={snurra && !rord}
        autoRotateSpeed={1.2}
        onStart={() => {
          vridning.current = null;
          setRord(true);
        }}
      />
    </>
  );
}

/** Bilderna till trycken: `undefined` medan en bild laddas, `null` om den inte gick att läsa. */
function useBilder(adresser: string[]) {
  const [bilder, setBilder] = useState<Record<string, HTMLImageElement | null>>({});
  const startade = useRef(new Set<string>());
  const nyckel = JSON.stringify(adresser);
  useEffect(() => {
    for (const url of JSON.parse(nyckel) as string[]) {
      if (startade.current.has(url)) continue;
      startade.current.add(url);
      const bild = new Image();
      bild.crossOrigin = "anonymous";
      bild.onload = () => setBilder((b) => ({ ...b, [url]: bild }));
      bild.onerror = () => setBilder((b) => ({ ...b, [url]: null }));
      bild.src = url;
    }
  }, [nyckel]);
  return bilder;
}

function rityta(bredd: number, hojd: number) {
  const yta = document.createElement("canvas");
  yta.width = Math.max(1, Math.round(bredd));
  yta.height = Math.max(1, Math.round(hojd));
  return { yta, ctx: yta.getContext("2d", { willReadFrequently: true }) };
}

/** Tryckets bild som textur, med hål där något sticker ut framför tyget. */
function trycktextur(bild: HTMLImageElement, aspekt: number, mask: Mask | null) {
  const langst = 1024;
  const { yta, ctx } = rityta(aspekt >= 1 ? langst : langst * aspekt, aspekt >= 1 ? langst / aspekt : langst);
  if (!ctx) return null;
  ctx.drawImage(bild, 0, 0, yta.width, yta.height);
  if (mask) {
    const m = rityta(mask.nx, mask.ny);
    if (m.ctx) {
      const data = m.ctx.createImageData(mask.nx, mask.ny);
      // Maskens rad 0 är nederst, bildens överst.
      for (let y = 0; y < mask.ny; y++) for (let x = 0; x < mask.nx; x++) data.data[(y * mask.nx + x) * 4 + 3] = mask.data[(mask.ny - 1 - y) * mask.nx + x];
      m.ctx.putImageData(data, 0, 0);
      ctx.globalCompositeOperation = "destination-out";
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(m.yta, 0, 0, yta.width, yta.height);
    }
  }
  return texturAv(yta);
}

/** Bildpunkter per enhet i ramarnas texturer, och linjens bredd (ungefär 4 mm på plagget). */
const RAM_SKALA = 1400;
const RAM_LINJE = 0.0045;

/** En ram (bara linjen) eller ett hinder (röda ränder) som textur, ritad i rutans proportioner. */
function ramtextur(bredd: number, hojd: number, farg: string, hinder: boolean) {
  const skala = Math.min(RAM_SKALA, 1400 / Math.max(bredd, hojd));
  const { yta, ctx } = rityta(bredd * skala, hojd * skala);
  if (!ctx) return null;
  const linje = Math.max(2, RAM_LINJE * skala);
  // Varje linje ritas två gånger: först bredare i vitt, så att den syns också på ett plagg i linjens egen färg.
  const dra = (bana: () => void, b: number, f: string) => {
    for (const [tjock, stil] of [[b * 1.9, "rgba(255, 255, 255, 0.7)"], [b, f]] as const) {
      ctx.lineWidth = tjock;
      ctx.strokeStyle = stil;
      ctx.beginPath();
      bana();
      ctx.stroke();
    }
  };
  if (hinder) {
    ctx.fillStyle = "rgba(220, 38, 38, 0.14)";
    ctx.fillRect(0, 0, yta.width, yta.height);
    const steg = 0.013 * skala;
    dra(
      () => {
        for (let x = -yta.height; x < yta.width; x += steg) {
          ctx.moveTo(x, yta.height);
          ctx.lineTo(x + yta.height, 0);
        }
      },
      linje * 0.55,
      "rgba(220, 38, 38, 0.75)",
    );
  }
  const kant = (hinder ? linje * 0.8 : linje) * 1.9;
  dra(() => ctx.rect(kant / 2, kant / 2, yta.width - kant, yta.height - kant), kant / 1.9, farg);
  return texturAv(yta);
}

type Dekal = { geometri: THREE.BufferGeometry; textur: THREE.Texture; material: THREE.Material };

function slang(d: Dekal | null) {
  d?.geometri.dispose();
  d?.textur.dispose();
  d?.material.dispose();
}

/** Det som alla lappar på plagget delar: de skriver inte djup och ligger en aning framför tyget. */
const PA_TYGET = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 } as const;

function Tryck({ yta, tryck, bild }: { yta: Yta; tryck: Plagg3DTryck; bild: HTMLImageElement }) {
  const { vy, x, y, w, h } = tryck.zon;
  const overst = Boolean(tryck.overst);
  const dekal = useMemo<Dekal | null>(() => {
    const zon = { vy, x, y, w, h };
    const ruta = rutaIVy(yta.box, vy, zon);
    // En SVG utan egna mått fyller zonen.
    const aspekt = bild.naturalWidth && bild.naturalHeight ? bild.naturalWidth / bild.naturalHeight : ruta.bredd / ruta.hojd;
    const lagd = lappForTryck(yta, zon, aspekt, overst);
    const textur = lagd && trycktextur(bild, aspekt, lagd.mask);
    if (!lagd || !textur) return null;
    // Platt färg som tryckfärg på tyg: matt, och belyst som plagget så att den hör hemma på det.
    const material = new THREE.MeshStandardMaterial({ ...PA_TYGET, map: textur, roughness: 0.92, metalness: 0 });
    return { geometri: geometriAv(lagd), textur, material };
  }, [yta, vy, x, y, w, h, overst, bild]);
  useEffect(() => () => slang(dekal), [dekal]);
  return dekal ? <mesh geometry={dekal.geometri} material={dekal.material} renderOrder={2} /> : null;
}

function Ram({ yta, zon, farg, hinder = false }: { yta: Yta; zon: Zon; farg: string; hinder?: boolean }) {
  const { vy, x, y, w, h } = zon;
  const dekal = useMemo<Dekal | null>(() => {
    // Zonens ram läggs strax utanför ytan, så att den inte skymmer tryckets kant.
    const lagd = lappIVy(yta, vy, { x, y, w, h }, hinder ? 0 : RAM_LINJE * 1.9);
    const textur = lagd && ramtextur(lagd.projektor.bredd, lagd.projektor.hojd, farg, hinder);
    if (!lagd || !textur) return null;
    const material = new THREE.MeshBasicMaterial({ ...PA_TYGET, map: textur, toneMapped: false });
    return { geometri: geometriAv(lagd, 0.0008), textur, material };
  }, [yta, vy, x, y, w, h, farg, hinder]);
  useEffect(() => () => slang(dekal), [dekal]);
  return dekal ? <mesh geometry={dekal.geometri} material={dekal.material} renderOrder={hinder ? 3 : 4} /> : null;
}

type ScenProps = Required<Pick<Plagg3DProps, "modell" | "farg" | "tryck" | "visaZoner" | "visaHinder" | "vy" | "snurra" | "vrid">> & {
  nyckel: string;
  /** Modellen är ritad; `nyckel` följer med när också alla tryck och ramar är på plats. */
  onRitat: (modell: string, nyckel: string | null) => void;
};

function Scen({ modell, farg, tryck, visaZoner, visaHinder, vy, snurra, vrid, nyckel, onRitat }: ScenProps) {
  const gltf = useGLTF(modell, false, true);
  const invalidate = useThree((s) => s.invalidate);
  const { rot, material } = useMemo(() => klona(gltf.scene), [gltf.scene]);
  useEffect(() => () => material.forEach((m) => m.dispose()), [material]);
  const yta = useMemo(() => ytaAv(rot), [rot]);

  const toner = useMemo(() => material.map(forberedTon), [material]);
  useLayoutEffect(() => {
    toner.forEach((t) => sattTon(t, farg));
    invalidate();
  }, [toner, farg, invalidate]);

  const bilder = useBilder(tryck.map((t) => t.url));
  const laddat = tryck.every((t) => t.url in bilder);
  useEffect(() => {
    invalidate();
    // Två bildrutor senare är det som nyss lades i scenen ritat.
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => onRitat(modell, laddat ? nyckel : null));
    });
    return () => cancelAnimationFrame(id);
  }, [modell, laddat, nyckel, onRitat, invalidate]);

  return (
    <>
      <primitive object={rot} />
      <Kamera box={yta.box} vy={vy} snurra={snurra} vrid={vrid} />
      {tryck.map((t, i) => {
        const bild = bilder[t.url];
        return bild ? <Tryck key={i} yta={yta} tryck={t} bild={bild} /> : null;
      })}
      {visaHinder.map((h, i) => (
        <Ram key={i} yta={yta} zon={{ ...h, vy: "fram" }} farg="rgba(220, 38, 38, 0.9)" hinder />
      ))}
      {visaZoner.map((z, i) => (
        <Ram key={i} yta={yta} zon={z} farg={z.farg ?? "#2563EB"} />
      ))}
    </>
  );
}

/** Fångar fel från modellen och från WebGL. En ny modell får ett nytt försök. */
class Felgrans extends Component<{ modell: string; children: ReactNode }, { fel: boolean; modell: string }> {
  state = { fel: false, modell: this.props.modell };
  static getDerivedStateFromError() {
    return { fel: true };
  }
  static getDerivedStateFromProps(props: { modell: string }, state: { fel: boolean; modell: string }) {
    return props.modell === state.modell ? null : { fel: false, modell: props.modell };
  }
  componentDidCatch() {
    // Felet ligger annars kvar i laddarens minne, och nästa försök med samma adress misslyckas direkt.
    useGLTF.clear(this.props.modell);
  }
  render() {
    if (!this.state.fel) return this.props.children;
    return <p className="absolute inset-0 grid place-items-center px-4 text-center text-[13px] text-[#6B7280]">3D-modellen kunde inte laddas</p>;
  }
}

export function Plagg3D({ modell, farg, tryck = INGA_TRYCK, visaZoner = INGA_ZONER, visaHinder = INGA_HINDER, vy = "fram", snurra = false, vrid = 0, className, fangbar = false }: Plagg3DProps) {
  const [ritat, setRitat] = useState<{ modell: string; nyckel: string | null } | null>(null);
  const onRitat = useCallback((m: string, n: string | null) => setRitat({ modell: m, nyckel: n }), []);
  const nyckel = JSON.stringify([modell, farg, tryck, visaZoner, visaHinder]);
  const modellRitad = ritat?.modell === modell;

  return (
    <div className={className ?? "aspect-[3/4] w-full"} data-klar={modellRitad && ritat?.nyckel === nyckel ? "1" : "0"}>
      <div className="relative h-full w-full">
        <Felgrans modell={modell}>
          {/* Ritar bara när något ändras: en stillastående vy kostar ingenting. */}
          <Canvas frameloop="demand" dpr={fangbar ? FANGBAR_DPR : [1, 2]} gl={{ antialias: true, alpha: true, toneMapping: THREE.NeutralToneMapping, preserveDrawingBuffer: fangbar }} camera={{ fov: SYNFALT, near: 0.05, far: 40, position: [0, 0.5, 3.5] }}>
            <Suspense fallback={null}>
              <Scen modell={modell} farg={farg} tryck={tryck} visaZoner={visaZoner} visaHinder={visaHinder} vy={vy} snurra={snurra} vrid={vrid} nyckel={nyckel} onRitat={onRitat} />
            </Suspense>
          </Canvas>
          {modellRitad ? null : <div className="pointer-events-none absolute inset-0 animate-pulse rounded-[inherit] bg-[#F1F0EC]" aria-hidden />}
        </Felgrans>
      </div>
    </div>
  );
}
