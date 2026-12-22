import sharp from "sharp";
import { VisaFel } from "@/lib/fel";
import { fargtext } from "@/lib/nwg/tryckfarger";
import { placeringsPdf, tryckPdf } from "@/lib/nwg/pdf";
import { egenAvBas, egenFarg, egenYta, iFotot } from "./bas";
import { lasFoto } from "./foto";
import { motivetsRuta } from "./mockup";
import type { Underlag } from "./motiv";
import { TEKNIK_NAMN, VY_NAMN } from "./typer";

/**
 * Produktionsfilerna för en egen produkt, efter tekniken. Transfer: tryckfilen som PDF i skala 1:1, som för New Waves
 * plagg. Broderi och vävt emblem: vektor i exakt mått (PDF och SVG) med färglista och placeringsbild. Gravyr och
 * tampongtryck: enfärgad vektor med mått. Ingen maskinfil för broderi: vektorn lämnas till den som digitaliserar den.
 */

export type EgenFil = { name: string; label: string; data: Buffer };

const cm = (mm: number) => Math.round(mm * 10) / 100;
const mmText = (v: number) => new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 }).format(v);
const FIL: Record<string, string> = { dtf: "tryck", broderi: "broderi", vavt: "emblem", gravyr: "gravyr", tampong: "tampong" };

export async function egnaFiler(input: { basId: string; zon: string; garment: string; slug: string; rubrik: string; design: string; regler: string[] }, u: Underlag): Promise<{ files: EgenFil[]; about: string[] }> {
  const e = egenAvBas(input.basId);
  const yta = e && egenYta(e.data, input.zon);
  const farg = e && egenFarg(e.data, input.garment);
  const foto = yta && farg?.foton[yta.vy];
  const fil = foto && (await lasFoto(foto.id));
  if (!e || !yta || !farg || !foto || !fil) throw new VisaFel("Produktens foto eller yta saknas");
  const { teknik } = yta;
  const namn = TEKNIK_NAMN[teknik];
  const matt = `${mmText(u.breddMm)} × ${mmText(u.hojdMm)} mm`;
  const start = `${input.slug}-${FIL[teknik] ?? "motiv"}`;
  const enfarg = teknik === "gravyr" || teknik === "tampong";
  const farger = u.fargerna;
  const fargrad = farger.length ? (teknik === "gravyr" ? "Enfärgad: svart graveras" : `Färger: ${fargtext(farger)}`) : "";
  const pdf = await tryckPdf({ ...(u.svg ? { svg: u.svg } : { png: u.png }), breddMm: u.breddMm, hojdMm: u.hojdMm });
  const files: EgenFil[] = [{ name: `${start}.pdf`, label: `${teknik === "dtf" ? "Tryckfil" : namn}, ${matt}${u.svg ? ", vektor" : ""}`, data: pdf }];
  if (u.svg && teknik !== "dtf") files.push({ name: `${start}.svg`, label: `${namn}, ${matt}, vektor (SVG)`, data: Buffer.from(u.svg) });
  if (!enfarg || teknik === "tampong") {
    const rader = farger.map((f, i) => [i + 1, f.hex, f.pms, f.avvikelse, `${mmText(f.andel * 100)} %`, "roll" in f && f.roll ? f.roll : ""].join(";"));
    files.push({ name: `${start}-farger.csv`, label: "Färglista, hex och närmaste PMS", data: Buffer.from(`\uFEFFNr;Hex;PMS;Avvikelse (ΔE2000);Andel;Del\r\n${rader.join("\r\n")}\r\n`) });
  }
  const ruta = iFotot(motivetsRuta(yta, u), foto.ruta);
  const placering = await placeringsPdf({
    foto: fil.data,
    tryck: await sharp(u.png).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).png().toBuffer(),
    ruta,
    breddCm: cm(u.breddMm),
    hojdCm: cm(u.hojdMm),
    rubrik: input.rubrik,
    rader: [
      `Teknik: ${namn.toLocaleLowerCase("sv")}`,
      `Yta: ${yta.namn.toLocaleLowerCase("sv")}, ${VY_NAMN[yta.vy].toLocaleLowerCase("sv")}, ${mmText(yta.breddMm)} × ${mmText(yta.hojdMm)} mm – motivet ligger mitt i ytan`,
      `Produkt: ${e.sku}, ${farg.namn} (${farg.hex})`,
      `Fil: ${start}.pdf, ${matt}`,
      `Design: ${input.design}`,
      ...(fargrad ? [fargrad] : []),
    ],
    fot: teknik === "dtf" ? undefined : "Bilden visar placeringen. Motivet i exakt storlek står i filen ovan.",
  });
  files.push({ name: `${start}-placering.pdf`, label: "Placeringsbild", data: placering });
  return {
    files,
    about: [[namn, yta.namn.toLocaleLowerCase("sv") === namn.toLocaleLowerCase("sv") ? null : yta.namn.toLocaleLowerCase("sv"), matt].filter(Boolean).join(", "), ...(u.lapp ? [`Emblem: ${u.lapp.form === "rektangel" ? "rektangel" : u.lapp.form === "rund" ? "rund" : "formen följer motivet"}, botten ${u.lapp.botten}, kant ${u.lapp.kant}`] : []), ...(fargrad ? [fargrad] : []), ...u.anpassat, ...input.regler],
  };
}
