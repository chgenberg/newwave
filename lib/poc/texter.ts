import { type ContentDraft, ContentError, type ContentTexts, type ForHand, getDraft, standardTexter, utkastFraga, varorAvtryck } from "./content";
import { stamplaAldre } from "./material";
import type { Bolag } from "./store";

/**
 * Texterna och mejlet i ett utkast, ändrade för hand (krav 8.3). Det en person skrivit står kvar när materialet görs om
 * (createDrafts i lib/poc/content.ts), och plattformens egna texter går att få tillbaka. Texternas godkännande gäller
 * innehållet och faller därför av sig självt när de ändras (lib/poc/stampel.ts). Var texterna omskrivna med AI står
 * AI-märkningen kvar, också när en person ändrat i dem.
 */

export const TEXT_MAX = { instagram: 2200, facebook: 5000, amne: 200, brev: 10_000, mejl: 10_000 } as const;

export type TextAndring = { texts?: ContentTexts; mail?: { subject: string; body: string } };

const rad = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const text = (s: string, max: number) => s.replace(/\r\n/g, "\n").trim().slice(0, max);

async function skriv(id: string, draft: ContentDraft, ny: { texts?: ContentTexts; mail?: ContentDraft["mail"]; ai?: null; forHand: ForHand | null }): Promise<ContentDraft | null> {
  // Den nya tiden ska inte fälla godkännanden av bilder som inte ändrats.
  await stamplaAldre(id);
  await utkastFraga(
    `UPDATE poc_content_drafts SET texts = $2::jsonb, mail = $3::jsonb, for_hand = $4::jsonb, ai = CASE WHEN $5 THEN NULL ELSE ai END, updated_at = now() WHERE id = $1`,
    [id, JSON.stringify(ny.texts ?? draft.texts), JSON.stringify(ny.mail ?? draft.mail), ny.forHand && (ny.forHand.texter || ny.forHand.mejl) ? JSON.stringify(ny.forHand) : null, ny.ai === null],
  );
  return getDraft(id, null);
}

/** Sparar det en person skrivit. Null när utkastet inte finns i bolaget. */
export async function sparaTexter(id: string, bolag: Bolag, a: TextAndring, namn: string): Promise<ContentDraft | null> {
  const draft = await getDraft(id, bolag);
  if (!draft) return null;
  if (a.mail && draft.status === "skickat") throw new ContentError("Mejlet är redan skickat.", 409);
  const texts = a.texts
    ? {
        instagram: text(a.texts.instagram, TEXT_MAX.instagram),
        facebook: text(a.texts.facebook, TEXT_MAX.facebook),
        newsletter: { subject: rad(a.texts.newsletter.subject, TEXT_MAX.amne), body: text(a.texts.newsletter.body, TEXT_MAX.brev) },
      }
    : undefined;
  const mail = a.mail ? { ...draft.mail, subject: rad(a.mail.subject, TEXT_MAX.amne), body: text(a.mail.body, TEXT_MAX.mejl) } : undefined;
  if ((texts && (!texts.instagram || !texts.facebook || !texts.newsletter.subject || !texts.newsletter.body)) || (mail && (!mail.subject || !mail.body))) throw new ContentError("Fyll i alla texter.", 400);
  // Är inget ändrat räknas det inte som ändrat för hand.
  const nyaTexter = texts && JSON.stringify([texts.instagram, texts.facebook, texts.newsletter.subject, texts.newsletter.body]) !== JSON.stringify([draft.texts.instagram, draft.texts.facebook, draft.texts.newsletter.subject, draft.texts.newsletter.body]) ? texts : undefined;
  const nyttMejl = mail && (mail.subject !== draft.mail.subject || mail.body !== draft.mail.body) ? mail : undefined;
  if (!nyaTexter && !nyttMejl) return draft;
  const forHand: ForHand = {
    ...draft.forHand,
    ...(nyaTexter ? { texter: true, varor: varorAvtryck(draft) } : {}),
    ...(nyttMejl ? { mejl: true } : {}),
    namn: namn.slice(0, 120),
    at: new Date().toISOString(),
  };
  return skriv(id, draft, { texts: nyaTexter, mail: nyttMejl, forHand });
}

/** Tar tillbaka plattformens egna texter, eller mejlet. Texter som skrivits om med AI byts också ut, och märkningen försvinner med dem. */
export async function aterstallTexter(id: string, bolag: Bolag, vad: "texter" | "mejl"): Promise<ContentDraft | null> {
  const draft = await getDraft(id, bolag);
  if (!draft) return null;
  if (vad === "mejl" && draft.status === "skickat") throw new ContentError("Mejlet är redan skickat.", 409);
  const standard = await standardTexter(draft);
  const f = draft.forHand;
  const kvar: ForHand | null = f ? { ...f, ...(vad === "texter" ? { texter: false, varor: undefined } : { mejl: false }) } : null;
  return skriv(id, draft, vad === "texter" ? { texts: standard.texts, ai: null, forHand: kvar } : { mail: standard.mail, forHand: kvar });
}
