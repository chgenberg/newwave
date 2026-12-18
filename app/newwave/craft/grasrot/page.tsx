/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import Link from "next/link";
import { Pil, Tal } from "@/components/newwave/craft/mall";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { GRASROT_CLUBS } from "@/lib/newwave/grasrot/clubs";
import { emblemSet } from "@/lib/newwave/grasrot/emblem";
import { FONT_CHECK, fileHref, printChecks } from "@/lib/newwave/grasrot/files";
import { requireRole } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const metadata: Metadata = { title: "Craft · Gräsrot 360" };

const STATUS = {
  ok: { label: "Klar för tryck", className: "m-gron" },
  varning: { label: "Granska", className: "m-gul" },
  original: { label: "Original behövs", className: "m-rod" },
  stopp: { label: "Åtgärda", className: "m-rod" },
  fel: { label: "Kunde inte byggas", className: "m-rod" },
} as const;

export default async function GrasrotPage() {
  await requireRole("craft", "/newwave/craft/grasrot");
  const rows = await Promise.all(
    GRASROT_CLUBS.map(async (club) => {
      try {
        const [set, emblem, wordmark] = await Promise.all([emblemSet(club.id)!, printChecks(club.id, "klubbmarke", "original"), printChecks(club.id, "ordmarke", "original")]);
        // Typsnittsersättningen gäller alla wordmarks och står en gång på föreningens sida, inte som status per förening.
        const levels = [...(emblem ?? []), ...(wordmark ?? [])].filter((c) => c.text !== FONT_CHECK.text).map((c) => c.level);
        const level = !set.quality.ready ? "original" : levels.includes("stopp") ? "stopp" : levels.includes("varning") ? "varning" : "ok";
        return { club, set, level } as const;
      } catch (err) {
        console.error(`[grasrot] ${club.id}`, err);
        return { club, set: null, level: "fel" } as const;
      }
    }),
  );
  const count = (level: (typeof rows)[number]["level"]) => rows.filter((r) => r.level === level).length;
  const waiting = count("original");
  const review = count("varning");

  return (
    <div className="m-sida">
      <Sidhuvud oga="Skapa" titel="Gräsrot 360" />

      <div className="grid gap-[14px] min-[560px]:grid-cols-3">
        <Tal oga="Klara för tryck" i={0}>
          {count("ok")} <span className="text-[18px] text-[var(--m-muted)]">av {rows.length}</span>
        </Tal>
        <Tal oga="Att granska" i={1}>
          {review}
        </Tal>
        <Tal oga="Väntar på original" i={2}>
          {waiting}
        </Tal>
      </div>

      <ul className="grid gap-[14px] sm:grid-cols-2">
        {rows.map(({ club, set, level }, i) => (
          <li key={club.id} className="m-upp min-w-0" style={{ "--i": i } as React.CSSProperties}>
            <Link href={`/newwave/craft/grasrot/${club.id}`} className="m-kort m-kort-lyft group flex h-full flex-col p-3 no-underline">
              <div className="grid h-[170px] grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-2.5">
                <div className="m-bild min-h-0 bg-[var(--m-bg)]">
                  <img src={fileHref(club.id, "klubbmarke-original.svg")} alt={`${club.name} klubbmärke`} loading="lazy" className="absolute inset-0 p-4" />
                </div>
                <div className="m-bild min-h-0 bg-[var(--m-bg)]">
                  <img src={fileHref(club.id, "ordmarke-original.svg")} alt={`${club.name} wordmark`} loading="lazy" className="absolute inset-0 p-3" />
                </div>
              </div>
              <div className="mt-3 grid grid-cols-[minmax(0,1fr)_36px] items-center gap-x-3 gap-y-2 px-2 pb-1">
                <div className="min-w-0">
                  <p className="m-rubrik2 truncate">{club.name}</p>
                  <p className="m-dam truncate">
                    {club.city} · {club.sport}
                    {set ? ` · ${set.quality.kind === "vektor" ? "vektorfil" : `vektoriserad från ${set.quality.px} px`}` : ""}
                  </p>
                </div>
                <span className="group-hover:[&>.m-rund]:bg-[var(--m-ink)] group-hover:[&>.m-rund]:text-[var(--m-on-ink)]">
                  <Pil />
                </span>
                <span className={`m-marke col-span-2 ${STATUS[level].className}`}>{STATUS[level].label}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
