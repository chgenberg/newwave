/** `status` och `error` är mejltjänstens svarskod och felets namn (t.ex. "validation_error"), för loggen – aldrig adresser. */
export type MailResult = { sent: true } | { sent: false; reason: "not_configured" | "failed"; status?: number; error?: string };

/** `contentId` bäddar in bilden i mejlet, så att den syns via `cid:` utan att hämtas från servern. */
export type MailAttachment = { filename: string; content: Buffer; contentId?: string };

export type Mail = {
  from: string;
  /** En adress, eller flera som alla står som mottagare i samma mejl. */
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  bcc?: string | string[];
  /** Dit svaren går, när det inte är avsändaren. */
  replyTo?: string;
  attachments?: MailAttachment[];
  /** Samma nyckel med samma innehåll inom ett dygn blir ett enda mejl hos Resend, även om anropet görs om. */
  idempotencyKey?: string;
  /** Hur länge anropet får ta. 20 sekunder om inget anges. */
  timeoutMs?: number;
};

export const mailConfigured = () => Boolean(process.env.RESEND_API_KEY);

const list = (v: string | string[]) => (Array.isArray(v) ? v : [v]);

/** Skickar via Resends REST-API; utan RESEND_API_KEY skickas inget och anroparen säger det. */
export async function sendMail(m: Mail): Promise<MailResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false, reason: "not_configured" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(m.idempotencyKey ? { "Idempotency-Key": m.idempotencyKey } : {}) },
      signal: AbortSignal.timeout(m.timeoutMs ?? 20_000),
      body: JSON.stringify({
        from: m.from,
        to: list(m.to),
        ...(m.bcc?.length ? { bcc: list(m.bcc) } : {}),
        ...(m.replyTo ? { reply_to: m.replyTo } : {}),
        subject: m.subject,
        text: m.text,
        ...(m.html ? { html: m.html } : {}),
        ...(m.attachments?.length
          ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content.toString("base64"), ...(a.contentId ? { content_id: a.contentId } : {}) })) }
          : {}),
      }),
    });
    if (res.ok) return { sent: true };
    const body = (await res.json().catch(() => null)) as { name?: unknown } | null;
    return { sent: false, reason: "failed", status: res.status, ...(typeof body?.name === "string" ? { error: body.name.slice(0, 60) } : {}) };
  } catch (e) {
    return { sent: false, reason: "failed", ...(e instanceof Error ? { error: e.name } : {}) };
  }
}
