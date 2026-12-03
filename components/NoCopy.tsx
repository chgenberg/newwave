"use client";

import { useEffect } from "react";

/** Formulärfälten går fortfarande att markera, kopiera och klistra i. */
const FIELD = "input, textarea, select, [contenteditable='true']";
/** Med Ctrl eller Cmd: markera allt, kopiera, klipp ut, spara och skriv ut. Tangentens plats avgör, inte tecknet. */
const KEYS = new Set(["KeyA", "KeyC", "KeyX", "KeyS", "KeyP"]);
/**
 * Webbläsarnas vägar till utvecklarverktygen och sidans källkod: Ctrl + Skift + tangenten (Windows och Linux) och
 * Cmd + Alt eller Cmd + Skift + tangenten (Mac). Alt räknas bara ihop med Cmd – på Windows är Ctrl + Alt detsamma som
 * AltGr, som behövs för att skriva tecken som € och @.
 */
const TOOLS = new Set(["KeyI", "KeyJ", "KeyC", "KeyK", "KeyU", "KeyE", "KeyM"]);

const inField = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest(FIELD));

/**
 * På en pekskärm är långtrycket i ett fält sättet att klistra in, till exempel lösenordet. Webbläsare som inte säger
 * vad som tryckte får gälla som pekskärm när skärmens pekdon är grovt.
 */
const byTouch = (e: Event) => {
  const type = (e as PointerEvent).pointerType;
  return type ? type !== "mouse" : window.matchMedia("(pointer: coarse)").matches;
};

/**
 * Stoppar markering, kopiering, högerklick, att dra ut bilder, spara, skriva ut och kortkommandona till sidans källkod
 * och webbläsarens utvecklarverktyg i produktion. Högerklicket stoppas överallt, också i formulärfälten – där går det
 * fortfarande att markera, kopiera och klistra in med tangentbordet. Knapparna som kopierar en länk använder
 * urklipps-API:t och påverkas inte.
 *
 * Det här hindrar den som råkar högerklicka, inte den som vill se koden: webbläsarens egen meny öppnar verktygen ändå,
 * och sidan måste skickas till webbläsaren för att visas. Det som verkligen stänger ute är lösenordet framför sajten.
 */
export function NoCopy() {
  useEffect(() => {
    const block = (e: Event) => {
      if (!inField(e.target)) e.preventDefault();
    };
    const menu = (e: Event) => {
      if (!(inField(e.target) && byTouch(e))) e.preventDefault();
    };
    const keys = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const tools = e.key === "F12" || (mod && e.code === "KeyU") || (TOOLS.has(e.code) && ((e.ctrlKey && e.shiftKey) || (e.metaKey && (e.altKey || e.shiftKey))));
      if (tools || (mod && KEYS.has(e.code) && !inField(e.target))) e.preventDefault();
    };
    const events = ["copy", "cut", "dragstart", "selectstart"] as const;
    for (const ev of events) document.addEventListener(ev, block);
    document.addEventListener("contextmenu", menu);
    document.addEventListener("keydown", keys);
    return () => {
      for (const ev of events) document.removeEventListener(ev, block);
      document.removeEventListener("contextmenu", menu);
      document.removeEventListener("keydown", keys);
    };
  }, []);
  return null;
}
