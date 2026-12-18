import type { Metadata } from "next";
import { RulesEditor } from "@/components/newwave/craft/RulesEditor";
import { Ruta } from "@/components/newwave/mall/Ruta";
import { Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { CRAFT_CLUBS } from "@/lib/newwave/craft";
import { DEFAULT_RULES, readState } from "@/lib/newwave/craftState";
import { requireRole } from "@/lib/poc/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Craft · Regler" };

const fmt = (at: string) =>
  new Intl.DateTimeFormat("sv-SE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Stockholm",
  }).format(new Date(at));

export default async function CraftRulesPage() {
  await requireRole("craft", "/newwave/craft/regler");
  const state = await readState();
  const changes = state.log.filter((l) => l.kind === "regler").slice(0, 4);

  return (
    <div className="m-sida">
      <Sidhuvud oga="Inställningar" titel="Regler">
        {changes.length ? (
          <Ruta knapp={{ label: "Historik", className: "m-knapp-tyst" }} titel="Historik">
            <ul>
              {changes.map((c) => (
                <li key={c.id} className="grid gap-1 border-t border-[var(--m-line)] py-3.5">
                  <span className="m-oga-utan">{fmt(c.at)}</span>
                  <span className="text-[14.5px]">{c.text}</span>
                </li>
              ))}
            </ul>
          </Ruta>
        ) : null}
      </Sidhuvud>
      <RulesEditor key={JSON.stringify(state.rules ?? null)} initial={state.rules ?? DEFAULT_RULES} clubs={CRAFT_CLUBS.length} />
    </div>
  );
}
