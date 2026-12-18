"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ApprovalStatus } from "@/lib/newwave/store";

export function ApprovalActions({
  clubId,
  id,
  status,
  note,
  shopCount,
  weekly,
  delivery,
}: {
  clubId: string;
  id: string;
  status: ApprovalStatus;
  note?: string;
  shopCount: number;
  /** Veckans paket: neka ger näst bästa motivet i stället för en ändring. */
  weekly?: boolean;
  /** Produktionsfilerna som gick till New Waves hubb när materialet godkändes. */
  delivery?: { files: number; products: number };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [published, setPublished] = useState<number | null>(null);

  const decide = async (decision: "godkänd" | "ändring") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/newwave/approvals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubId, decision, note: decision === "ändring" ? text : undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Något gick fel");
      setPublished(json.published ?? 0);
      setAsking(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (status === "godkänd") {
    return (
      <div className="m-kort flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <span className="m-marke m-gron">Godkänd</span>
          <p className="m-dam mt-2">
            {published ? `${published} produkter ligger nu i klubbens butik. ` : ""}
            {delivery
              ? `${delivery.files} produktionsfiler för ${delivery.products} produkter är skickade till New Waves hubb via API.`
              : published
                ? ""
                : "Materialet är skickat vidare till New Wave via API."}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/newwave/craft" className="m-lank">
            Så ser Craft det →
          </Link>
          {shopCount ? (
            <Link href="/newwave/klubb/webshop" className="m-knapp">
              Se i butiken
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-[14px]">
      {status === "ändring" && note ? (
        <p className="m-kort p-5 text-[14.5px]">
          <span className="font-semibold">{weekly ? "Ni nekade:" : "Ni bad om ändring:"}</span> {note}
        </p>
      ) : null}
      {asking ? (
        <div className="m-kort m-falt p-5">
          <label htmlFor="note">{weekly ? "Varför passar det inte?" : "Vad ska ändras?"}</label>
          <textarea
            id="note"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder={weekly ? "T.ex. för likt förra veckan, eller fel sektion" : "T.ex. mer gult, nämn innebandyn också"}
            className="resize-none text-[16px] sm:text-[14.5px]"
          />
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" className="m-knapp" disabled={busy || text.trim().length < 3} onClick={() => decide("ändring")}>
              {weekly ? "Neka" : "Skicka till agenten"}
            </button>
            <button type="button" className="m-knapp-tyst" onClick={() => setAsking(false)}>
              Avbryt
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="m-knapp" disabled={busy} onClick={() => decide("godkänd")}>
            {busy ? "Godkänner…" : shopCount ? "Godkänn och lägg i butiken" : "Godkänn"}
          </button>
          <button type="button" className="m-knapp-tyst" disabled={busy} onClick={() => setAsking(true)}>
            {weekly ? "Neka med motivering" : "Begär ändring"}
          </button>
        </div>
      )}
      {error ? (
        <p role="alert" className="m-fel">
          {error}
        </p>
      ) : null}
    </div>
  );
}
