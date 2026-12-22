"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFar } from "@/components/newwave/Behorighet";
import { Kryss } from "@/components/newwave/mall/Ruta";

/** "Publicera nu" och "Ta bort" för en plan som inte publicerats. */
export function PlanActions({ id, canRun: gar, canDelete }: { id: string; canRun: boolean; canDelete: boolean }) {
  const router = useRouter();
  const canRun = !useFar().hinder.shoppar && gar;
  const [busy, setBusy] = useState<"" | "run" | "delete">("");
  const [error, setError] = useState("");
  if (!canRun && !canDelete) return null;

  const call = async (kind: "run" | "delete") => {
    setBusy(kind);
    setError("");
    try {
      const res = await fetch(kind === "run" ? `/api/v1/craft/sasong/${id}/publicera` : `/api/v1/craft/sasong/${id}`, { method: kind === "run" ? "POST" : "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string; plan?: { error?: string } };
      if (!res.ok) throw new Error(json.error ?? json.plan?.error ?? "Något gick fel.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Något gick fel.");
      router.refresh();
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {canRun ? (
          <button type="button" disabled={!!busy} onClick={() => call("run")} className="m-knapp-tyst m-liten">
            {busy === "run" ? "Publicerar…" : "Publicera nu"}
          </button>
        ) : null}
        {canDelete ? (
          <button type="button" disabled={!!busy} onClick={() => call("delete")} className="m-rund m-kryss disabled:opacity-50" aria-label={busy === "delete" ? "Tar bort…" : "Ta bort planen"} title="Ta bort planen">
            <Kryss />
          </button>
        ) : null}
      </div>
      {error ? <p className="m-fel max-w-[36ch] text-right">{error}</p> : null}
    </div>
  );
}
