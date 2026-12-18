import Link from "next/link";

const TABS = [
  { id: "eget", href: "/newwave/klubb/material", label: "Skapa eget" },
  { id: "veckan", href: "/newwave/klubb/material/veckan", label: "Varje vecka" },
] as const;

/** Materialets två vägar som mallens filter; pricken när veckans paket väntar på godkännande. */
export function MaterialTabs({ active, pending }: { active: (typeof TABS)[number]["id"]; pending?: boolean }) {
  return (
    <nav aria-label="Material" className="m-filter">
      {TABS.map((t) => {
        const on = t.id === active;
        return (
          <Link key={t.id} href={t.href} aria-current={on ? "page" : undefined}>
            {t.label}
            {t.id === "veckan" && pending ? <span aria-label="Väntar på godkännande" className={`m-prick ${on ? "bg-current" : ""}`} /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
