"use client";

import dynamic from "next/dynamic";

/**
 * Plagg3D för sidor som renderas på servern: three.js och modellen laddas först i webbläsaren.
 * (`ssr: false` får bara stå i en klientkomponent, därav den här mellanhanden.)
 */
export const Plagg3DLat = dynamic(() => import("./Plagg3D").then((m) => m.Plagg3D), {
  ssr: false,
  loading: () => <div className="aspect-[3/4] w-full animate-pulse bg-[#F1F0EC]" aria-hidden />,
});
