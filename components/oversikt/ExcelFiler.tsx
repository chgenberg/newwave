import { Pil } from "@/components/oversikt/delar";
import { Ruta } from "@/components/newwave/mall/Ruta";

/** Översiktens filer: hela listor med samma filter som sidan (krav U2 13.5). */
export function ExcelFiler({ filer }: { filer: { namn: string; href: string }[] }) {
  return (
    <Ruta titel="Excel" knapp={{ label: "Excel", className: "m-knapp-tyst" }}>
      <ul className="m-kort m-lista">
        {filer.map((f) => (
          <li key={f.href}>
            <a href={f.href} download className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_36px]">
              <span className="font-semibold">{f.namn}</span>
              <span className="m-rund rotate-90">
                <Pil />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Ruta>
  );
}
