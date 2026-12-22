"use client";

import { createContext, useContext } from "react";

/** Vad den inloggade får göra, för knapparna i dashboarden. Servern kontrollerar alltid själv (lib/konto/atkomst.ts). */
export type Far = { publicera: boolean; godkanna: boolean; /** Ändra i klubbregistret och ladda upp märken. */ register: boolean };

const Sammanhang = createContext<Far>({ publicera: true, godkanna: true, register: true });

export function BehorighetGivare({ far, children }: { far: Far; children: React.ReactNode }) {
  return <Sammanhang.Provider value={far}>{children}</Sammanhang.Provider>;
}

export const useFar = () => useContext(Sammanhang);

/** Raden där en knapp annars hade stått, för den som inte får publicera. */
export const INTE_PUBLICERA = "En granskare eller administratör publicerar.";
