import type { Metadata } from "next";
import { KanalKort, NyKanal } from "@/components/koppling/Kanaler";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { klubbarMedSortiment } from "@/lib/b2b/order";
import { aktivtBolag } from "@/lib/konto/bolag";
import { kan } from "@/lib/konto/roller";
import { inloggad } from "@/lib/konto/session";
import { type KanalLage, kanalLagen, standardbutik } from "@/lib/koppling/flode";
import { kanaler } from "@/lib/koppling/kanaler";
import { saknarShoplank } from "@/lib/koppling/shoplank";
import { requireRole } from "@/lib/poc/auth";
import { listDesigns } from "@/lib/poc/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Försäljningskanaler · Next Wave" };

const SIDA = "/newwave/craft/kanaler";
const NOLL: KanalLage = { produkter: 0, publicerade: 0, vantar: 0, fel: 0, problem: [] };

/** Vart bolagets godkända produkter går, med publiceringen och felen per kanal. Administratören ändrar kanalerna. */
export default async function Kanaler() {
  await requireRole("craft", SIDA);
  const bolag = await aktivtBolag(SIDA);
  const inne = await inloggad();
  const admin = !inne || kan(inne.role, "anvandare");
  const lista = await kanaler(bolag);
  const [lagen, designer, klubbar, saknar] = await Promise.all([kanalLagen(bolag, lista), listDesigns(bolag), admin ? klubbarMedSortiment(bolag) : [], saknarShoplank(bolag)]);
  const standard = standardbutik();
  // Standardbutiken syns så länge någon kampanj går dit.
  const visaStandard = lagen.standard.produkter > 0 || !lista.some((k) => k.typ === "newwave" && k.aktiv && k.alla);
  const val = designer.map((d) => ({ id: d.id, namn: d.name }));

  return (
    <div className="m-sida">
      <Sidhuvud oga="Försäljning" titel="Försäljningskanaler">
        {admin ? <NyKanal /> : null}
      </Sidhuvud>
      {saknar ? <p className="rounded-[var(--m-r-sm)] bg-[var(--m-gul-bg)] px-5 py-3.5 text-[13.5px] font-semibold text-[var(--m-gul)]">Klubbarnas länkar och QR-koder saknar adress. Ställ in den på en kanal.</p> : null}
      <Kort rubrik="Kanaler" slut={<span className="m-antal">{lista.length + (visaStandard ? 1 : 0)}</span>}>
        <ul>
          {visaStandard ? <KanalKort namn="Standardbutiken" lage={lagen.standard} butik={standard} /> : null}
          {lista.map((k) => (
            <KanalKort key={k.id} namn={k.namn} lage={lagen[k.id] ?? NOLL} butik={k.butikId} kanal={k} admin={admin} designer={val} klubbar={klubbar} />
          ))}
        </ul>
      </Kort>
    </div>
  );
}
