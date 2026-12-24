"use client";

import { useEffect } from "react";
import { oversatt } from "@/lib/oversatt/nu";

/** Det webbläsaren själv visar översätts här: flikens titel och frågorna i confirm, alert och prompt. Behövs inte på svenska. */
export function Webblasaren() {
  useEffect(() => {
    const titel = () => {
      const ny = oversatt(document.title);
      if (ny !== document.title) document.title = ny;
    };
    titel();
    // Titeln byts när man går till en annan sida.
    const vakt = new MutationObserver(titel);
    vakt.observe(document.head, { childList: true, subtree: true, characterData: true });
    const { confirm, alert, prompt } = window;
    window.confirm = (s) => confirm.call(window, s && oversatt(s));
    window.alert = (s) => alert.call(window, typeof s === "string" ? oversatt(s) : s);
    window.prompt = (s, v) => prompt.call(window, s && oversatt(s), v);
    return () => {
      vakt.disconnect();
      Object.assign(window, { confirm, alert, prompt });
    };
  }, []);
  return null;
}
