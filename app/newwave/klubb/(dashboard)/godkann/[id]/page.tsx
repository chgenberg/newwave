import { notFound } from "next/navigation";
import { ApprovalActions } from "@/components/newwave/ApprovalActions";
import { Kort, Sidhuvud } from "@/components/newwave/mall/Sidhuvud";
import { MerchGrid } from "@/components/newwave/MerchGrid";
import { PackView } from "@/components/newwave/PackView";
import { OfficeMail, ZipButton } from "@/components/newwave/PackZip";
import { WeeklyPick } from "@/components/newwave/WeeklyParts";
import { ASA_IF as CLUB } from "@/lib/club";
import { ASA_IF, packClub } from "@/lib/newwave/club";
import { deliveryFor, deliveryStats } from "@/lib/newwave/hubDelivery";
import { getApproval, readBrand } from "@/lib/newwave/store";
import { clubTheme } from "@/lib/newwave/theme";

export const dynamic = "force-dynamic";

export default async function ApprovalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await getApproval(ASA_IF.id, id);
  if (!a) notFound();
  const theme = clubTheme((await readBrand(ASA_IF.id)).palette ?? CLUB.palette);
  const sent = a.status === "godkänd" ? await deliveryFor(ASA_IF.id, a.id) : null;
  const delivery = sent ? deliveryStats(sent) : undefined;
  const club = packClub(ASA_IF, theme);
  const zip =
    a.content && a.assets
      ? {
          club,
          clubId: ASA_IF.id,
          slogan: a.slogan ?? a.title,
          story: a.story,
          occasion: a.occasion,
          week: a.weekly?.week,
          content: a.content,
          assets: a.assets,
          photos: a.photos ?? [],
          products: a.products ?? [],
          printFiles: a.printFiles,
          shopUrl: a.shopUrl ?? club.website,
        }
      : null;

  return (
    <div className="m-sida">
      <Sidhuvud oga={`${a.weekly ? `Vecka ${a.weekly.week}` : a.kind} · ${a.occasion}${a.from ? ` · från ${a.from}` : ""}`} titel={<span className="[overflow-wrap:anywhere]">{a.title}</span>}>
        {zip && !a.weekly ? <ZipButton pack={zip} ghost /> : null}
      </Sidhuvud>
      {a.story ? <p className="m-dam -mt-2 max-w-[680px] text-[14.5px]">{a.story}</p> : null}

      {zip && a.weekly ? <OfficeMail className="" pack={zip} agent={CLUB.agent.name} sentAt={`Måndag vecka ${a.weekly.week} kl. 07.00`} /> : null}

      {a.weekly ? <WeeklyPick run={a.weekly} /> : null}

      {a.previewUrl || a.products?.length ? (
        <MerchGrid title={a.title} printUrl={a.previewUrl} art={a.printFiles} products={a.products ?? []} target={{ kind: "approval", clubId: ASA_IF.id, approvalId: a.id }} wordmarkClub={ASA_IF} />
      ) : null}

      {a.knit ? (
        <div className="m-kort flex flex-col gap-1 p-5 sm:flex-row sm:items-baseline sm:gap-4">
          <p className="shrink-0 font-semibold">Stickad halsduk · {a.knit.priceSek} kr</p>
          <p className="m-dam min-w-0">
            ”{a.knit.front}” på framsidan och ”{a.knit.back}” på baksidan, i klubbens garner.
          </p>
        </div>
      ) : null}

      {a.content && a.assets ? (
        <PackView
          club={club}
          slogan={a.slogan ?? a.title}
          content={a.content}
          assets={a.assets}
          photos={a.photos ?? []}
          products={a.products ?? []}
          shopUrl={a.shopUrl}
          printUrl={a.printFiles?.light ?? a.previewUrl}
        />
      ) : null}

      {a.assets ? null : a.content ? (
        <Kort>
          <section className="px-6 py-5">
            <p className="m-oga-utan">Instagram</p>
            <p className="mt-2 whitespace-pre-line text-[14.5px]">{a.content.instagram.caption}</p>
            <p className="m-dam mt-2 [overflow-wrap:anywhere]">{a.content.instagram.hashtags.map((h) => `#${h}`).join(" ")}</p>
          </section>
          <section className="border-t border-[var(--m-line)] px-6 py-5">
            <p className="m-oga-utan">Facebook</p>
            <p className="mt-2 whitespace-pre-line text-[14.5px] [overflow-wrap:anywhere]">{a.content.facebook.post}</p>
          </section>
          <section className="border-t border-[var(--m-line)] px-6 py-5">
            <p className="m-oga-utan">Nyhetsbrev</p>
            <p className="mt-2 text-[14.5px] font-semibold">{a.content.newsletter.subject}</p>
            <p className="m-dam mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{a.content.newsletter.body}</p>
          </section>
        </Kort>
      ) : !a.previewUrl && !a.products?.length ? (
        <Kort>
          <p className="m-tomt border-t-0">Tryckfilen ligger hos Designagenten.</p>
        </Kort>
      ) : null}

      <ApprovalActions
        clubId={ASA_IF.id}
        id={a.id}
        status={a.status}
        note={a.note}
        shopCount={a.shopProducts?.length ?? 0}
        weekly={Boolean(a.weekly)}
        delivery={delivery}
      />
    </div>
  );
}
