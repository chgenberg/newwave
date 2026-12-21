import * as oidc from "openid-client";
import { type Db, tx } from "@/lib/poc/db";
import { geForstaAdmin, vantandeBolag } from "./forstaAdmin";
import { anvandareMedEpost, anvandareMedIdentitet, bolagen, entraRoller, giltigEpost, kopplaIdentitet, logga, type Medlemskap, medlemskap, rollerUrEntra, skapaAnvandare, synkaEntra } from "./repo";
import { lasSignerad, signera, slump } from "./token";

/**
 * Inloggning med Microsoft Entra ID (OpenID Connect, auktoriseringskod med PKCE).
 *
 * Miljön: `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` och `ENTRA_CLIENT_SECRET`. `ENTRA_ISSUER` ersätter utfärdaren (för
 * prov mot en egen server). Rollerna kommer ur tokenets `roles` (approller, t.ex. `craft.designer`) och `groups`
 * (gruppernas id, som slås upp i `entra_roles`). Användaren skapas vid första inloggningen, men bara om Entra ger
 * en roll i något bolag eller adressen är den första administratören (forstaAdmin.ts); finns redan en användare med samma e-postadress (inbjuden) kopplas kontot till den.
 */

const PROD = process.env.NODE_ENV === "production";
const TILLSTAND_TTL_MS = 10 * 60 * 1000;

/** Kakan med inloggningens tillstånd (state, nonce, PKCE) tills Microsoft svarar. */
export const ENTRA_KAKA = "nw-entra";

type Inst = { issuer: string; clientId: string; secret: string };

export function entraInst(): Inst | null {
  const clientId = process.env.ENTRA_CLIENT_ID;
  const secret = process.env.ENTRA_CLIENT_SECRET;
  const issuer = process.env.ENTRA_ISSUER || (process.env.ENTRA_TENANT_ID ? `https://login.microsoftonline.com/${process.env.ENTRA_TENANT_ID}/v2.0` : "");
  return clientId && secret && issuer ? { issuer, clientId, secret } : null;
}

export const entraFinns = () => entraInst() !== null;

const konfigurationer = new Map<string, Promise<oidc.Configuration>>();

/** Utfärdarens uppgifter hämtas en gång. En lokal provserver över http godtas bara utanför produktion. */
function konfiguration(inst: Inst): Promise<oidc.Configuration> {
  const nyckel = `${inst.issuer}|${inst.clientId}`;
  let k = konfigurationer.get(nyckel);
  if (!k) {
    const lokal = !PROD && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(inst.issuer);
    k = oidc.discovery(new URL(inst.issuer), inst.clientId, inst.secret, undefined, lokal ? { execute: [oidc.allowInsecureRequests] } : undefined);
    konfigurationer.set(nyckel, k);
    k.catch(() => konfigurationer.delete(nyckel));
  }
  return k;
}

type Tillstand = { state: string; nonce: string; verifier: string; till: string | null };

/** Adressen till Microsofts inloggning, och det signerade tillståndet som ska ligga i en kaka tills svaret kommer. */
export async function entraStart(nyckel: string, redirectUri: string, till: string | null) {
  const inst = entraInst();
  if (!inst) throw new Error("Entra är inte inställt");
  const config = await konfiguration(inst);
  const t: Tillstand = { state: slump(24), nonce: slump(24), verifier: oidc.randomPKCECodeVerifier(), till };
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: "openid profile email",
    response_type: "code",
    response_mode: "query",
    state: t.state,
    nonce: t.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(t.verifier),
    code_challenge_method: "S256",
  });
  return { url, tillstand: signera(nyckel, t, Date.now() + TILLSTAND_TTL_MS) };
}

export type EntraUtfall = { ok: true; userId: string; memberships: Medlemskap[]; till: string | null } | { ok: false; fel: "tillstand" | "svar" | "epost" | "ingen-roll" };

const strangar = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * Tar emot svaret från Microsoft: kontrollerar tillståndet, byter koden mot tokens, och skapar eller hittar
 * användaren. Rollerna från Entra skrivs om vid varje inloggning.
 */
export async function entraSvar(nyckel: string, aktuell: URL, kaka: string | undefined, redirectUri: string, db?: Db): Promise<EntraUtfall> {
  const inst = entraInst();
  const t = lasSignerad<Tillstand>(nyckel, kaka);
  if (!inst || !t) return { ok: false, fel: "tillstand" };
  let claims: oidc.IDToken | undefined;
  try {
    const config = await konfiguration(inst);
    // Svaret måste komma till samma adress som inloggningen startade med.
    const svar = new URL(redirectUri);
    svar.search = aktuell.search;
    const tokens = await oidc.authorizationCodeGrant(config, svar, { pkceCodeVerifier: t.verifier, expectedState: t.state, expectedNonce: t.nonce, idTokenExpected: true });
    claims = tokens.claims();
  } catch (e) {
    console.error("konto/entra", e instanceof Error ? `${e.name}: ${e.message}` : e);
    return { ok: false, fel: "svar" };
  }
  if (!claims) return { ok: false, fel: "svar" };
  const issuer = String(claims.iss);
  const subject = String(claims.sub);
  const epost = String(claims.email ?? claims.preferred_username ?? "").trim();
  const namn = typeof claims.name === "string" ? claims.name : "";
  const varden = [...strangar(claims.roles), ...strangar(claims.groups)];

  const run = async (d: Db): Promise<EntraUtfall> => {
    let user = await anvandareMedIdentitet(issuer, subject, d);
    if (!user) {
      if (!giltigEpost(epost)) return { ok: false, fel: "epost" };
      user = await anvandareMedEpost(epost, d);
      // Ingen användare skapas för den som varken är inbjuden eller får en roll från Entra.
      if (!user) {
        const roller = rollerUrEntra(varden, await entraRoller(d), (await bolagen(d)).map((b) => b.id));
        if (!roller.size && !(await vantandeBolag(epost, d)).length) return { ok: false, fel: "ingen-roll" };
        user = await skapaAnvandare({ email: epost, name: namn }, d);
      } else if (!(await medlemskap(user.id, d)).length && !rollerUrEntra(varden, await entraRoller(d), (await bolagen(d)).map((b) => b.id)).size && !(await vantandeBolag(user.email, d)).length) {
        return { ok: false, fel: "ingen-roll" };
      }
      await kopplaIdentitet(issuer, subject, user.id, d);
    }
    if (user.status !== "aktiv") return { ok: false, fel: "ingen-roll" };
    let memberships = await synkaEntra(user.id, varden, d);
    if ((await geForstaAdmin(user.id, d)).length) memberships = await medlemskap(user.id, d);
    if (!memberships.length) return { ok: false, fel: "ingen-roll" };
    await logga({ userId: user.id, companyId: memberships.length === 1 ? memberships[0].companyId : null, action: "inloggning", detail: { via: "entra", roller: varden.length } }, d);
    return { ok: true, userId: user.id, memberships, till: t.till };
  };
  return db ? run(db) : tx(run);
}
