import type { Metadata } from "next";
import { MotionRoot } from "@/components/newwave/motion/Motion";
import { ScrollToTop } from "@/components/newwave/ScrollToTop";
import { SITE } from "@/lib/newwave/site";
import "./newwave.css";

// Typsnitten (--font-nw, --font-nw-mono, --font-mall-mono) laddas i app/layout.tsx.

const SHARE = {
  title: "Next Wave – testa själv",
  description: "En motor för klubbar, Craft, New Wave och återförsäljare. Se filmen, välj din ingång och prova – du får en egen demo.",
  images: [{ url: "/newwave/og.jpg", width: 1200, height: 630, alt: "Next Wave – testa själv" }],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "Next Wave Production",
  description: SHARE.description,
  openGraph: { ...SHARE, type: "website", locale: "sv_SE", siteName: "Next Wave" },
  twitter: { card: "summary_large_image", ...SHARE },
};

export default function NewWaveLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="nw flex min-h-screen flex-col">
      <MotionRoot>
        <ScrollToTop />
        {children}
      </MotionRoot>
    </div>
  );
}
