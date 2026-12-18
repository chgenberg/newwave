"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/newwave/DashNav";

type Item = { href: string; label: string; icon: string; out?: boolean };

/** Sidomenyn i klubbens dashboard; på mobilen en rad överst. */
export function ClubDashNav({ base, more }: { base: string; more: Item[] }) {
  const pathname = usePathname();
  const main: Item[] = [
    { href: base, label: "Översikt", icon: "home" },
    { href: `${base}/statistik`, label: "Statistik", icon: "chart" },
    { href: `${base}/webshop`, label: "Webshop", icon: "store" },
  ];
  const link = (it: Item) => {
    const active = pathname === it.href;
    return (
      <Link
        key={it.href}
        href={it.href}
        aria-current={active ? "page" : undefined}
        className={`flex h-10 shrink-0 items-center gap-3 rounded-full px-3.5 font-[family-name:var(--m-sans)] text-[14.5px] font-semibold transition-colors duration-200 min-[900px]:h-[42px] min-[900px]:rounded-[12px] ${active ? "bg-[var(--m-ink)] text-[var(--m-on-ink)]" : "text-[var(--m-ink)] opacity-85 hover:bg-[var(--m-hov)] hover:opacity-100"}`}
      >
        <Icon name={it.icon} className="h-[18px] w-[18px] shrink-0" />
        <span className="whitespace-nowrap">{it.label}</span>
        {it.out ? (
          <span aria-hidden className="ml-auto hidden text-[var(--m-muted)] min-[900px]:inline">
            ↗
          </span>
        ) : null}
      </Link>
    );
  };
  return (
    <nav aria-label="Dashboard" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 min-[900px]:sticky min-[900px]:top-24 min-[900px]:mx-0 min-[900px]:flex-col min-[900px]:overflow-visible min-[900px]:px-0">
      {main.map(link)}
      <p className="m-oga-utan hidden px-3.5 pb-2 pt-6 min-[900px]:block">Mer</p>
      <span aria-hidden className="mx-1 w-px shrink-0 bg-[var(--m-line)] min-[900px]:hidden" />
      {more.map(link)}
    </nav>
  );
}
