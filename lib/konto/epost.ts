import { type MailResult, sendMail } from "@/lib/mail";

/**
 * Mejlen för inloggning: länken för att logga in och inbjudan till ett bolag. Länken ger en sida med en knapp;
 * den loggar inte in själv (se lankensAnvandare i lib/konto/repo.ts).
 */

const FRAN = () => process.env.NW_MAIL_FROM || "Next Wave <onboarding@resend.dev>";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function html(rubrik: string, text: string, knapp: string, url: string, efter: string) {
  return `<!doctype html><html lang="sv"><body style="margin:0;background:#F4F4F2;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:24px;padding:32px">
<tr><td style="font-size:22px;font-weight:600;letter-spacing:-0.02em">${esc(rubrik)}</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.5;color:#3A3833">${esc(text)}</td></tr>
<tr><td style="padding-top:24px"><a href="${esc(url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 24px;border-radius:999px">${esc(knapp)}</a></td></tr>
<tr><td style="padding-top:24px;font-size:13px;line-height:1.5;color:#6F6B63">${esc(efter)}</td></tr>
</table></td></tr></table></body></html>`;
}

export function inloggningsmejl(to: string, url: string) {
  const text = "Du bad om att få logga in i Next Wave. Länken gäller i 20 minuter och kan användas en gång.";
  const efter = "Bad du inte om det kan du bortse från mejlet. Ingen kan logga in utan länken.";
  return { from: FRAN(), to, subject: "Logga in i Next Wave", text: `${text}\n\n${url}\n\n${efter}`, html: html("Logga in i Next Wave", text, "Logga in", url, efter) };
}

export function inbjudan(to: string, url: string, bolag: string, avsandare: string) {
  const rubrik = `Du är inbjuden till ${bolag} i Next Wave`;
  const text = `${avsandare} har bjudit in dig till ${bolag}. Länken gäller i sju dagar och kan användas en gång. Efter det loggar du in med din e-postadress.`;
  const efter = "Väntade du dig inte inbjudan kan du bortse från mejlet.";
  return { from: FRAN(), to, subject: rubrik, text: `${text}\n\n${url}\n\n${efter}`, html: html(rubrik, text, "Gå med", url, efter) };
}

/** Ett besked om en order, till personalen eller beställaren. */
export function orderbesked(to: string | string[], rubrik: string, text: string, url: string) {
  const efter = "Beskedet kommer från Next Wave.";
  return { from: FRAN(), to, subject: rubrik, text: `${text}\n\n${url}\n\n${efter}`, html: html(rubrik, text, "Öppna ordern", url, efter) };
}

/** Skickar mejlet. Utanför produktion utan mejltjänst skrivs länken i serverns logg i stället. */
export async function skicka(m: ReturnType<typeof inloggningsmejl>): Promise<MailResult> {
  const res = await sendMail(m);
  if (!res.sent && res.reason === "not_configured" && process.env.NODE_ENV !== "production") console.info(`konto: mejlet "${m.subject}" skickades inte (ingen mejltjänst). Länken: ${m.text.split("\n\n")[1]}`);
  return res;
}
