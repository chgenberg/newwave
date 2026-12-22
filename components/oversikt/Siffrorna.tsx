import { Ruta } from "@/components/newwave/mall/Ruta";
import type { Dashboard } from "@/lib/oversikt/dashboard";
import { dagNamn, kr, tal } from "./delar";

/** Siffrorna bakom kurvan i det mörka kortet, som en tabell: varje dag, vecka eller månad, med perioden innan bredvid. */
export function Siffrorna({ d, belopp, titel }: { d: Pick<Dashboard, "steg" | "serie" | "serieFore">; belopp: boolean; titel: string }) {
  const matt = belopp ? "forsaljning" : "antal";
  const visa = (n: number | null | undefined) => (n === null || n === undefined ? "–" : belopp ? kr(n) : tal(n));
  return (
    <Ruta titel={titel} bred knapp={{ label: "Tabell", className: "m-lank !text-[var(--m-stor-ink)]" }}>
      <div className="m-kort overflow-x-auto">
        <table className="m-tabell">
          <thead>
            <tr>
              <th>{d.steg === "dag" ? "Dag" : d.steg === "vecka" ? "Vecka från" : "Månad"}</th>
              <th className="!text-right">Ordrar</th>
              <th className="!text-right">Sålda</th>
              {belopp ? <th className="!text-right">Försäljning</th> : null}
              <th className="!text-right">Innan</th>
            </tr>
          </thead>
          <tbody>
            {d.serie.map((s, i) => (
              <tr key={s.fran} className="[&>td]:!h-11 [&>td]:tabular-nums">
                <td className="whitespace-nowrap">{dagNamn(s.fran, d.steg)}</td>
                <td className="text-right">{tal(s.ordrar)}</td>
                <td className="text-right">{tal(s.antal)}</td>
                {belopp ? <td className="whitespace-nowrap text-right">{visa(s.forsaljning)}</td> : null}
                <td className="whitespace-nowrap text-right text-[var(--m-muted)]">{visa(d.serieFore[i]?.[matt])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Ruta>
  );
}
