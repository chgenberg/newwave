import type { Metadata } from "next";
import Link from "next/link";
import { Plagg3DLat } from "@/components/nwg/Plagg3DLat";
import raw from "@/lib/nwg/plagg.json";
import { type NwgPlaggData, type NwgZon, type Vinkel, VINKLAR } from "@/lib/nwg/types";
import { requireRole } from "@/lib/poc/auth";

export const metadata: Metadata = { title: "Craft · Prov 3D" };

/**
 * Provsida för 3D-vyn: ett av New Waves blankplagg i vald färg med ett provtryck i vald yta.
 * `?nr=3440010&farg=%23FFFFFF&yta=mitt&vy=fram&ramar=1&snurra=1`
 */

const HAR = "/newwave/craft/prov-3d";
const PLAGG = raw as unknown as Record<string, NwgPlaggData>;
const FARGER = [
  { hex: "#FFFFFF", namn: "Vit" },
  { hex: "#9CA3AF", namn: "Grå" },
  { hex: "#C8102E", namn: "Röd" },
  { hex: "#1F2A44", namn: "Marin" },
  { hex: "#111111", namn: "Svart" },
];
const VY_NAMN: Record<Vinkel, string> = { fram: "Fram", bak: "Bak", vanster: "Vänster", hoger: "Höger" };
/** Ramens färg efter var ytan kommer ifrån: New Waves egen, lånad eller speglad, eller vårt förslag. */
const RAM: Record<NwgZon["kalla"], string> = { api: "#2563EB", lånad: "#38BDF8", härledd: "#38BDF8", förslag: "#F59E0B" };

type Val = { nr: string; farg: string; yta: string; vy?: string; ramar?: string; snurra?: string };

const en = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function lank(v: Val) {
  const q = new URLSearchParams({ nr: v.nr, farg: v.farg, yta: v.yta });
  if (v.vy) q.set("vy", v.vy);
  if (v.ramar) q.set("ramar", v.ramar);
  if (v.snurra) q.set("snurra", v.snurra);
  return `${HAR}?${q}`;
}

/** Är färgen mörk nog för ett ljust tryck? */
function mork(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 140;
}

/** Provtrycket: en sköld och ett wordmark i en färg. Sköldens plats till vänster avslöjar en spegelvänd bild. */
function provtryck(farg: string) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300" viewBox="0 0 1200 300">` +
    `<path fill="${farg}" fill-rule="evenodd" d="M20 14h220v150c0 62-52 100-110 124C72 264 20 226 20 164zM50 44v120c0 42 36 70 80 90 44-20 80-48 80-90V44z"/>` +
    `<path fill="${farg}" d="M130 70l16 40h42l-34 26 13 42-37-26-37 26 13-42-34-26h42z"/>` +
    `<text x="285" y="212" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-size="176" textLength="895" lengthAdjust="spacingAndGlyphs" fill="${farg}">KLUBBEN</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function Rad({ namn, children }: { namn: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="w-12 shrink-0 text-[12px] text-[var(--nw-muted)]">{namn}</span>
      {children}
    </div>
  );
}

function Val({ href, vald, children }: { href: string; vald: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} scroll={false} aria-current={vald ? "true" : undefined} className={vald ? "font-semibold text-[var(--nw-ink)] underline underline-offset-4" : "text-[var(--nw-muted)] hover:text-[var(--nw-ink)]"}>
      {children}
    </Link>
  );
}

export default async function Prov3D({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("craft", "/newwave/craft/prov-3d");
  const p = await searchParams;
  const allaNr = Object.keys(PLAGG);
  const nr = PLAGG[en(p.nr) ?? ""] ? en(p.nr)! : (allaNr.find((n) => n === "3440010") ?? allaNr[0]);
  const plagg = PLAGG[nr];
  const farg = FARGER.find((f) => f.hex.toLowerCase() === en(p.farg)?.toLowerCase())?.hex ?? (/^#[0-9a-f]{6}$/i.test(en(p.farg) ?? "") ? en(p.farg)! : FARGER[0].hex);
  const zon = plagg.zoner.find((z) => z.id === en(p.yta)) ?? plagg.zoner.find((z) => z.id === "mitt") ?? plagg.zoner.find((z) => z.id === "vanster") ?? plagg.zoner[0];
  const vy = VINKLAR.find((v) => v === en(p.vy));
  const ramar = en(p.ramar) === "1";
  const snurra = en(p.snurra) === "1";
  const val: Val = { nr, farg, yta: zon?.id ?? "", vy, ramar: ramar ? "1" : undefined, snurra: snurra ? "1" : undefined };
  const matt = zon?.breddCm && zon.hojdCm ? ` · ${zon.breddCm.toLocaleString("sv-SE")} × ${zon.hojdCm.toLocaleString("sv-SE")} cm` : "";

  return (
    <div className="nw-page">
      <h1 className="nw-club-heading text-[26px] leading-tight text-[var(--club)] sm:text-[30px]">Prov 3D</h1>
      <div className="mt-5 grid items-start gap-6 md:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-[20px] bg-[#F3F2EF]">
          {plagg.modell && zon ? (
            <Plagg3DLat
              modell={`/newwave/models/${plagg.modell}`}
              farg={farg}
              vy={vy ?? zon.vy}
              snurra={snurra}
              tryck={[{ url: provtryck(mork(farg) ? "#FFFFFF" : "#111111"), zon: { vy: zon.vy, x: zon.x, y: zon.y, w: zon.w, h: zon.h }, overst: zon.id === "mitt" }]}
              visaZoner={ramar ? plagg.zoner.map((z) => ({ vy: z.vy, x: z.x, y: z.y, w: z.w, h: z.h, farg: RAM[z.kalla] })) : undefined}
              visaHinder={ramar ? plagg.hinder.map(({ x, y, w, h }) => ({ x, y, w, h })) : undefined}
            />
          ) : (
            <p className="grid aspect-[3/4] place-items-center text-[13px] text-[var(--nw-muted)]">Plagget saknar 3D-modell</p>
          )}
        </div>
        <div className="flex flex-col gap-3 text-[13.5px]">
          <p className="text-[14.5px] font-semibold text-[var(--nw-ink)]">
            {plagg.namn}
            <span className="font-normal text-[var(--nw-muted)]">{zon ? ` · ${zon.yta}${matt}` : ""}</span>
          </p>
          <Rad namn="Plagg">
            {allaNr.map((n) => (
              <Val key={n} href={lank({ ...val, nr: n, vy: undefined })} vald={n === nr}>
                {n}
              </Val>
            ))}
          </Rad>
          <Rad namn="Färg">
            {FARGER.map((f) => (
              <Val key={f.hex} href={lank({ ...val, farg: f.hex })} vald={f.hex === farg}>
                {f.namn}
              </Val>
            ))}
          </Rad>
          <Rad namn="Yta">
            {plagg.zoner.map((z) => (
              <Val key={z.id} href={lank({ ...val, yta: z.id, vy: undefined })} vald={z.id === zon?.id}>
                {z.id}
              </Val>
            ))}
          </Rad>
          <Rad namn="Vy">
            {VINKLAR.map((v) => (
              <Val key={v} href={lank({ ...val, vy: v })} vald={v === (vy ?? zon?.vy)}>
                {VY_NAMN[v]}
              </Val>
            ))}
          </Rad>
          <Rad namn="Ramar">
            <Val href={lank({ ...val, ramar: ramar ? undefined : "1" })} vald={ramar}>
              {ramar ? "På" : "Av"}
            </Val>
          </Rad>
          <Rad namn="Snurra">
            <Val href={lank({ ...val, snurra: snurra ? undefined : "1" })} vald={snurra}>
              {snurra ? "På" : "Av"}
            </Val>
          </Rad>
        </div>
      </div>
    </div>
  );
}
