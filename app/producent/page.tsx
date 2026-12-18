import type { Metadata } from "next";
import Link from "next/link";
import { HubRam } from "@/components/newwave/HubFooter";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";

export const metadata: Metadata = { title: "Producenter" };

const Pil = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Ingången till stickeriets och tryckeriets köer; varje kö kräver producentens inloggning. */
export default function Producers() {
  return (
    <HubRam hem={null} fot={false} bredd={640}>
      <div className="m-sida">
        <Sidhuvud oga="Produktion" titel="Producenter" />
        <Kort>
          <ul className="[&>li:first-child>a]:border-t-0">
            {[
              ["stickeri", "Stickeriet", "Halsdukar"],
              ["tryckeri", "Tryckeriet", "Plagg"],
            ].map(([id, name, what]) => (
              <li key={id}>
                <Link href={`/producent/${id}`} className="m-rad m-rad-klick grid-cols-[minmax(0,1fr)_auto_36px]">
                  <span className="font-semibold">{name}</span>
                  <span className="m-dam">{what}</span>
                  <span className="m-rund">
                    <Pil />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Kort>
      </div>
    </HubRam>
  );
}
