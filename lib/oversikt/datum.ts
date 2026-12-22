const TZ = "Europe/Stockholm";

/** Midnatt svensk tid den dagen (YYYY-MM-DD), som perioderna börjar och slutar på. */
export function svenskMidnatt(dag: string): Date {
  const utc = new Date(`${dag}T00:00:00Z`);
  const del = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" }).formatToParts(utc).find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const tim = Number(/GMT([+-]\d+)/.exec(del)?.[1] ?? 1);
  return new Date(utc.getTime() - tim * 3_600_000);
}

export const svenskDag = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
