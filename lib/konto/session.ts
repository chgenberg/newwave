import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { type Bolag, type Inloggning, inloggning } from "./repo";
import { arKlubbsparr, arPersonal, arPersonalMed, type Behorighet, type Roll } from "./roller";
import { KAKA, kontoNyckel } from "./kaka";
import { lasSessionskaka, sessionskaka } from "./token";

export { KAKA, kontonKravs, giltigKaka } from "./kaka";

/**
 * Inloggningen i Next: sessionskakan, kontrollen nära datan och omdirigeringarna. Proxyn (proxy.ts) gör bara en
 * snabb förhandskontroll av kakans signatur; här avgör databasen om sessionen fortfarande gäller och vilken roll
 * användaren har i bolaget.
 */

export const LOGIN_SIDA = "/konto/logga-in";
export const VALJ_BOLAG = "/konto/valj-bolag";
export const INGEN_BEHORIGHET = "/konto/ingen-behorighet";
/** Dit personalen kommer efter inloggningen när ingen annan sida anges. */
export const HEM = "/newwave/craft";
/** Portalen för säljare, partner och klubbanvändare (roller med klubbspärr): bara deras klubbar. */
export const PORTAL = "/portal";

/** Startsidan för den som inte arbetar i klubbflödet (läsaren): översikten. */
export const OVERSIKT = "/newwave/craft/oversikt";

/**
 * Startsidan för en roll i bolaget: portalen för den med klubbspärr, översikten för läsaren och annars dashboarden.
 * `egna` är personens behörigheter när de skiljer sig från rollens.
 */
export function hemFor(roll: Roll | null | undefined, egna?: readonly Behorighet[]) {
  if (arKlubbsparr(roll)) return PORTAL;
  return !roll || (egna ? arPersonalMed(egna) : arPersonal(roll)) ? HEM : OVERSIKT;
}

const PROD = process.env.NODE_ENV === "production";

export async function sattSessionskaka(id: string, utgar: Date) {
  (await cookies()).set(KAKA, sessionskaka(kontoNyckel(), id, utgar.getTime()), { httpOnly: true, sameSite: "lax", secure: PROD, expires: utgar, path: "/" });
}

export async function rensaSessionskaka() {
  (await cookies()).set(KAKA, "", { httpOnly: true, sameSite: "lax", secure: PROD, maxAge: 0, path: "/" });
}

/** Sessionens id ur kakan, om signaturen stämmer. */
export async function sessionsId(): Promise<string | null> {
  return lasSessionskaka(kontoNyckel(), (await cookies()).get(KAKA)?.value)?.id ?? null;
}

async function ur(id: string | null): Promise<Inloggning | null> {
  if (!id) return null;
  try {
    return await inloggning(id);
  } catch (e) {
    console.error("konto/session", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Den inloggade användaren, en gång per rendering. */
export const inloggad = cache(async (): Promise<Inloggning | null> => ur(await sessionsId()));

/** En sökväg på den här sajten, eller null. Hindrar öppna omdirigeringar. */
export function intern(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.length > 1000) return null;
  const base = "http://sajten.invalid";
  try {
    const url = new URL(raw, base);
    return url.origin === base ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}

const med = (sida: string, till?: string | null) => {
  const t = intern(till);
  return t ? `${sida}?${new URLSearchParams({ till: t })}` : sida;
};
export const loginSida = (till?: string | null) => med(LOGIN_SIDA, till);
export const valjBolagSida = (till?: string | null) => med(VALJ_BOLAG, till);

/** Vart en nyss inloggad användare ska: valet av bolag när det behövs, annars sidan användaren var på väg till. */
export function efterInloggning(inne: Pick<Inloggning, "company" | "memberships">, till: string | null) {
  if (!inne.memberships.length) return INGEN_BEHORIGHET;
  if (!inne.company) return valjBolagSida(till);
  const m = inne.memberships.find((x) => x.companyId === inne.company?.id);
  return intern(till) ?? hemFor(m?.role, m?.behorigheter);
}

export type IBolag = Inloggning & { company: Bolag; role: Roll };

/** För serversidor: den inloggade användaren i ett valt bolag, annars till inloggningen eller valet av bolag. */
export async function kravInloggning(till: string): Promise<IBolag> {
  const inne = await inloggad();
  if (!inne) redirect(loginSida(till));
  if (!inne.memberships.length) redirect(INGEN_BEHORIGHET);
  if (!inne.company || !inne.role) redirect(valjBolagSida(till));
  return inne as IBolag;
}

/** Vad som krävs: en behörighet, eller någon av flera. */
export type Krav = Behorighet | readonly Behorighet[];
const lista = (b: Krav): readonly Behorighet[] => (typeof b === "string" ? [b] : b);

/** Har användaren behörigheten i det valda bolaget? Rollens, med det administratören har ändrat för personen. */
export const har = (inne: Pick<Inloggning, "behorigheter"> | null | undefined, b: Krav) => Boolean(inne && lista(b).some((x) => inne.behorigheter.includes(x)));

/** För serversidor: som `kravInloggning`, och användaren ska ha behörigheten (eller någon av flera). */
export async function kravBehorighet(b: Krav, till: string): Promise<IBolag> {
  const inne = await kravInloggning(till);
  if (!har(inne, b)) redirect(`${INGEN_BEHORIGHET}?${new URLSearchParams({ behov: lista(b)[0] })}`);
  return inne;
}

function kakaUr(req: Request, namn: string) {
  for (const del of (req.headers.get("cookie") ?? "").split(";")) {
    const i = del.indexOf("=");
    if (i > 0 && del.slice(0, i).trim() === namn) return del.slice(i + 1).trim();
  }
}

/** För routes: inloggningen bakom anropets kaka, eller null. */
export async function inloggningFran(req: Request): Promise<Inloggning | null> {
  return ur(lasSessionskaka(kontoNyckel(), kakaUr(req, KAKA))?.id ?? null);
}

/** För routes: inloggningen om användaren har ett valt bolag och behörigheten, annars null. */
export async function behorighetFran(req: Request, b: Krav): Promise<IBolag | null> {
  const inne = await inloggningFran(req);
  return inne?.company && har(inne, b) ? (inne as IBolag) : null;
}

/** Personal i det valda bolaget, alltså det som den gamla rollen "craft" gav. */
export const personal = (inne: Inloggning | null): inne is IBolag => Boolean(inne?.company && arPersonalMed(inne.behorigheter));
