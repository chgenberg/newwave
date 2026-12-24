"use client";

import { createContext, useContext } from "react";
import { DICT, eur, type Lang } from "@/lib/newwave/sportshop/i18n";

const LangContext = createContext<Lang>("de");

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export function useLang() {
  const lang = useContext(LangContext);
  return { lang, t: DICT[lang], money: (n: number) => eur(n, lang) };
}
