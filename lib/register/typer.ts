/** Klubbregistrets typer och namn, utan serverkod, så att sidornas klientdelar kan läsa dem (lib/register/klubbar.ts). */

export const TYPER = ["klubb", "lag", "forbund", "event"] as const;
export type Typ = (typeof TYPER)[number];
export const TYP_NAMN: Record<Typ, string> = { klubb: "Klubb", lag: "Lag", forbund: "Förbund", event: "Event" };
export const isTyp = (v: unknown): v is Typ => TYPER.includes(v as Typ);

export const LANDER = ["SE", "DE", "NO", "DK", "FI"] as const;
export type Land = (typeof LANDER)[number];
export const LAND_NAMN: Record<Land, string> = { SE: "Sverige", DE: "Tyskland", NO: "Norge", DK: "Danmark", FI: "Finland" };
export const isLand = (v: unknown): v is Land => LANDER.includes(v as Land);

export const STATUSAR = ["ny", "godkand", "andrad", "avvisad"] as const;
export type RegStatus = (typeof STATUSAR)[number];
export const STATUS_NAMN: Record<RegStatus, string> = { ny: "Att granska", godkand: "Godkänd", andrad: "Ändrad", avvisad: "Avvisad" };
export const isRegStatus = (v: unknown): v is RegStatus => STATUSAR.includes(v as RegStatus);

export type RegKlubb = {
  id: string;
  source: "register" | "manuell" | "import";
  typ: Typ;
  /** Namnet som gäller: det granskade, annars registrets. */
  namn: string;
  smeknamn?: string;
  kortnamn?: string;
  land: Land;
  sport?: string;
  ort?: string;
  lan?: string;
  webb?: string;
  farger: string[];
  typsnitt?: { heading?: string; body?: string };
  harLogga: boolean;
  anteckning?: string;
  status: RegStatus;
  godkandAv?: string;
  godkandAt?: string;
  uppdateradAt: string;
};
