"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** En produktionsfil som inte gick att bygga: felet, och knappen som försöker igen. */
export function FilerIgen({ orderId, fel }: { orderId: string; fel: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [besked, setBesked] = useState<string | null>(null);
  const igen = async () => {
    setBusy(true);
    setBesked(null);
    const r = await fetch(`/api/v1/orders/${encodeURIComponent(orderId)}/filer`, { method: "POST" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { trasiga?: unknown[]; error?: string } | null;
    setBusy(false);
    if (!r?.ok) setBesked(j?.error ?? "Det gick inte. Försök igen.");
    else if (j?.trasiga?.length) setBesked("Det gick inte den här gången heller.");
    router.refresh();
  };
  return (
    <div role="alert" data-fil-fel className="grid gap-3 rounded-[var(--m-r)] bg-[var(--m-danger-bg)] px-6 py-4 text-[14px] text-[var(--m-danger)] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="grid gap-1">
        {fel.map((t) => (
          <p key={t} className="font-semibold [overflow-wrap:anywhere]">
            {t}
          </p>
        ))}
        {besked ? <p>{besked}</p> : null}
      </div>
      <button type="button" className="m-knapp m-liten justify-self-start" disabled={busy} onClick={() => void igen()}>
        {busy ? "Bygger…" : "Bygg filerna igen"}
      </button>
    </div>
  );
}
