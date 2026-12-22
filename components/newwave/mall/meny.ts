/** Dashboardens meny (mallen): enskilda val och grupper med val under. */
export type MenyVal = { href: string; label: string; icon?: string; antal?: number; prick?: boolean };
export type MenyGrupp = { label: string; icon: string; barn: MenyVal[] };
export type MenyDel = MenyVal | MenyGrupp;

export const arGrupp = (d: MenyDel): d is MenyGrupp => "barn" in d;

/** Alla val i menyn, grupperna utplattade. */
export const allaVal = (meny: MenyDel[]): MenyVal[] => meny.flatMap((d) => (arGrupp(d) ? d.barn : [d]));

/** Menyn med bara de val som `behall` släpper igenom; en grupp utan val försvinner. */
export const sallaMeny = (meny: MenyDel[], behall: (v: MenyVal) => boolean): MenyDel[] =>
  meny.flatMap((d): MenyDel[] => {
    if (!arGrupp(d)) return behall(d) ? [d] : [];
    const barn = d.barn.filter(behall);
    return barn.length ? [{ ...d, barn }] : [];
  });

/**
 * Valet man står på: det vars adress är den längsta början på sidans adress. Översikten (`home`) gäller bara sig själv
 * och undersidorna i `overview` (t.ex. "godkann").
 */
export function aktivtVal(meny: MenyDel[], pathname: string, home: string, base: string, overview: string[] = []): string | null {
  let bast: string | null = null;
  for (const v of allaVal(meny)) {
    const traff = v.href === home ? pathname === home || overview.some((p) => pathname.startsWith(`${base}/${p}`)) : pathname === v.href || pathname.startsWith(`${v.href}/`);
    if (traff && (!bast || v.href.length > bast.length)) bast = v.href;
  }
  return bast;
}
