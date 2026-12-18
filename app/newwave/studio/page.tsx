import type { Metadata } from "next";
import { HubFooterSlim } from "@/components/newwave/HubFooter";
import { Workspace } from "@/components/newwave/workspace/Workspace";

export const metadata: Metadata = { title: "Designmotorn · Next Wave" };

/** Designmotorn på egen sida: mallens grå botten, studion fyller fönstret och raden längst ned under den. */
export default function StudioPage() {
  return (
    <main className="flex min-h-[100dvh] flex-col bg-[var(--m-bg)] text-[var(--m-ink)] [font-family:var(--m-sans)]">
      <div className="mx-auto w-full max-w-[1680px] px-[18px] pt-4 min-[901px]:px-[clamp(24px,4vw,56px)] min-[901px]:pt-[22px]">
        <Workspace role={{ kind: "studio" }} />
      </div>
      <HubFooterSlim bredd={1568} />
    </main>
  );
}
