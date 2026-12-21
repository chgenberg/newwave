import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { NoCopy } from "@/components/NoCopy";
import { VisitTracker } from "@/components/VisitTracker";
import "./globals.css";

const inter = localFont({ src: "./fonts/inter.woff2", weight: "100 900", variable: "--font-inter" });
const brand = localFont({ src: "./fonts/source-sans-3.woff2", weight: "200 900", variable: "--font-brand" });
// Next Waves typsnitt (mallen i globals.css): Schibsted Grotesk till allt, JetBrains Mono till etiketterna, Fragment Mono
// där sidorna redan använder den. Laddas här så att också sidorna utanför /newwave (kontot, producenterna) har dem.
const nw = localFont({
  src: [
    { path: "./fonts/schibsted-grotesk.woff2", weight: "400 900", style: "normal" },
    { path: "./fonts/schibsted-grotesk-italic.woff2", weight: "400 900", style: "italic" },
  ],
  variable: "--font-nw",
});
const nwMono = localFont({ src: "./fonts/fragment-mono.woff2", weight: "400", variable: "--font-nw-mono" });
const mallMono = localFont({
  src: [
    { path: "./fonts/jetbrains-mono-latin.woff2", weight: "100 800", style: "normal" },
    { path: "./fonts/jetbrains-mono-latin-ext.woff2", weight: "100 800", style: "normal" },
  ],
  variable: "--font-mall-mono",
  preload: false,
});

export const metadata: Metadata = {
  title: "Craft Content Engine – klubbmerch på beställning",
  description: "Klubbens egna kläder i klubbens färger: mönster, produkter, beställningar och material att dela. En del bilder och texter görs med AI och är märkta.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

/** Text och bilder går inte att markera, kopiera eller spara i produktion; under utveckling går det som vanligt. */
const PROTECT = process.env.NODE_ENV === "production";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="sv" className={`${inter.variable} ${brand.variable} ${nw.variable} ${nwMono.variable} ${mallMono.variable}`} data-protect={PROTECT ? "" : undefined}>
      <body className="min-h-screen bg-white font-sans text-[#1D1D1F] antialiased">
        {children}
        <VisitTracker />
        {PROTECT ? <NoCopy /> : null}
      </body>
    </html>
  );
}
