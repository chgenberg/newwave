"use client";

import { createContext, useContext } from "react";
import type { Kanal } from "@/lib/bolag/publicering";

/**
 * Vad den inloggade får göra, för knapparna i dashboarden. `hinder` säger per kanal varför det inte går att publicera
 * dit – personens rättighet eller bolagets inställning – och är null när det går. Servern kontrollerar alltid själv
 * (lib/konto/atkomst.ts).
 */
export type Far = { redigera: boolean; publicera: boolean; godkanna: boolean; /** Ändra i klubbregistret och ladda upp märken. */ register: boolean; hinder: Record<Kanal, string | null> };

const Sammanhang = createContext<Far>({ redigera: true, publicera: true, godkanna: true, register: true, hinder: { shoppar: null, newwave: null, mejl: null } });

export function BehorighetGivare({ far, children }: { far: Far; children: React.ReactNode }) {
  return <Sammanhang.Provider value={far}>{children}</Sammanhang.Provider>;
}

export const useFar = () => useContext(Sammanhang);
