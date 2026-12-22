/** En ritad sida i sin rutas bredd: måtten i sidan räknas i den (`cqw`). */
export function Sidan({ html, className = "" }: { html: string; className?: string }) {
  return <div className={`overflow-hidden bg-[var(--m-surface)] ${className}`} style={{ containerType: "inline-size" }} dangerouslySetInnerHTML={{ __html: html }} />;
}
