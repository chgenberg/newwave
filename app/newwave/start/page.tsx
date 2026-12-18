import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { HubRam } from "@/components/newwave/HubFooter";
import { FilmDialogButton } from "@/components/newwave/landing/FilmDialog";
import { HubMapButton } from "@/components/newwave/landing/HubMap";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { ShareDemo } from "@/components/newwave/ShareDemo";
import { MERCH_VIDEO, PORTALS, type PortalId } from "@/lib/newwave/hub";

export const metadata: Metadata = { title: "Välj ingång · Next Wave" };

/** En rad per ingång på kortet; hela beskrivningen står kvar som kortets namn för skärmläsare. */
const RAD: Partial<Record<PortalId, string>> = {
  klubb: "Brandbook, material och butik.",
  craft: "Alla klubbar och allt material.",
  merch: "All klubbmerch i en lista.",
  shop: "Webbshoppen med agenterna.",
};

const Ikon = ({ d }: { d: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {d}
  </svg>
);
const PIL = <path d="M5 12h14M13 6l6 6-6 6" />;

/** Dela demon har egen knapp (components/newwave/ShareDemo); här får den mallens form, och på telefon bara symbolen. */
const DELA =
  "[&>div>button]:h-11 [&>div>button]:px-[18px] [&>div>button]:font-bold [&>div>button]:text-[14px] [&>div>button]:text-[var(--m-ink)] [&>div>button]:shadow-[inset_0_0_0_1px_var(--m-line-2)] [&>div>button:hover]:bg-[var(--m-hov)] max-sm:[&>div>button]:w-11 max-sm:[&>div>button]:justify-center max-sm:[&>div>button]:px-0 max-sm:[&>div>button>span]:sr-only";

/** Efter filmen: de fyra ingångarna som kort (mallen); filmen och kartan över hubben står vid rubriken. */
export default function StartPage() {
  return (
    <HubRam
      knappar={
        <>
          <Link href="/newwave/klubbregistret" aria-label="Klubbregistret" className="m-knapp-tyst max-sm:w-11 max-sm:px-0">
            <Ikon
              d={
                <>
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </>
              }
            />
            <span className="max-sm:sr-only">Klubbregistret</span>
          </Link>
          <div className={DELA}>
            <ShareDemo />
          </div>
          <Link href="/newwave/demo" aria-label="Guidad demo av hela flödet" className="m-pill max-sm:w-11 max-sm:px-0">
            <Ikon d={PIL} />
            <span className="max-sm:sr-only">Guidad demo</span>
          </Link>
        </>
      }
    >
      <div className="m-sida">
        <Sidhuvud
          oga="Fyra ingångar · samma motor"
          titel={
            <>
              Välj <em>ingång.</em>
            </>
          }
        >
          <FilmDialogButton film={MERCH_VIDEO} className="m-knapp-tyst">
            <Ikon
              d={
                <>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M10 8.5v7l5.5-3.5L10 8.5Z" fill="currentColor" />
                </>
              }
            />
            Merchfilmen
          </FilmDialogButton>
          <HubMapButton className="m-knapp-tyst">
            <Ikon
              d={
                <>
                  <circle cx="12" cy="12" r="2.5" />
                  <circle cx="5" cy="6" r="1.8" />
                  <circle cx="19" cy="6" r="1.8" />
                  <circle cx="5" cy="18" r="1.8" />
                  <circle cx="19" cy="18" r="1.8" />
                  <path d="M6.5 7.2 10 10.3M17.5 7.2 14 10.3M6.5 16.8 10 13.7M17.5 16.8 14 13.7" />
                </>
              }
            />
            <span className="sm:hidden">Hubben</span>
            <span className="max-sm:hidden">Hubben och New Wave</span>
          </HubMapButton>
        </Sidhuvud>

        <ul className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {PORTALS.map((p, i) => (
            <li key={p.id} className="m-upp" style={{ "--i": i } as React.CSSProperties}>
              <Link href={p.start} aria-label={`${p.short} – ${p.description}`} className="m-kort m-kort-lyft group flex h-full flex-col p-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--m-ink)]">
                <span className="relative block aspect-video overflow-hidden rounded-[var(--m-r-sm)] bg-[var(--m-tint)]">
                  <Image src={p.poster} alt="" fill sizes="(min-width: 1280px) 25vw, (min-width: 640px) 45vw, 100vw" className="object-cover object-top transition-transform duration-500 ease-[var(--m-ease)] group-hover:scale-[1.03]" />
                </span>
                <span className="flex flex-1 items-end justify-between gap-3 px-3.5 pb-3 pt-4">
                  <span className="min-w-0">
                    <span className="m-oga-utan block">
                      {String(i + 1).padStart(2, "0")} · {p.who}
                    </span>
                    <span className="m-rubrik2 mt-2 block text-[22px]">{p.short}</span>
                    <span className="m-dam mt-1 block">{RAD[p.id] ?? p.who}</span>
                  </span>
                  <span className="m-rund group-hover:bg-[var(--m-ink)] group-hover:text-[var(--m-on-ink)] group-hover:shadow-none">
                    <Ikon d={PIL} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </HubRam>
  );
}
