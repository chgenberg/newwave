import type { OutboxItem, OutboxStatus } from "@/lib/poc/hub/types";
import type { EventActor, JobStatus, OrderStatus, Producer } from "@/lib/poc/types";

/** Gemensamt för Crafts ordervy och ordersida: statusfärger, namn och datum. */

export const ORDER_STATUSES: OrderStatus[] = ["mottagen", "bekräftad", "i produktion", "delvis skickad", "skickad", "avbruten"];

// Mallens märken (app/globals.css): grått, blått, gult, grönt och rött.
const GREY = "m-gra";
const BLUE = "m-bla";
const AMBER = "m-gul";
const GREEN = "m-gron";
const RED = "m-rod";

const ORDER_PILL: Record<OrderStatus, string> = { mottagen: GREY, bekräftad: BLUE, "i produktion": "m-orange", "delvis skickad": AMBER, skickad: GREEN, avbruten: RED };
const JOB_PILL: Record<JobStatus, string> = { ny: GREY, accepterad: BLUE, "i produktion": "m-orange", skickad: GREEN, fel: RED };

export const PRODUCER_NAME: Record<Producer, string> = { tryckeri: "Tryckeriet", stickeri: "Stickeriet" };

export const ACTOR_NAME: Record<EventActor, string> = { butik: "Intersport", affärssystem: "Crafts affärssystem", tryckeri: "Tryckeriet", stickeri: "Stickeriet", craft: "Craft", plattform: "Plattformen" };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function OrderPill({ status }: { status: OrderStatus }) {
  return <span className={`m-marke ${ORDER_PILL[status] ?? GREY}`}>{cap(status)}</span>;
}

export function JobPill({ status }: { status: JobStatus }) {
  return <span className={`m-marke ${JOB_PILL[status] ?? GREY}`}>{cap(status)}</span>;
}

const HUB_PILL: Record<OutboxStatus, string> = { väntar: AMBER, skickad: GREEN, misslyckad: RED, stoppad: GREY };

/** Läget för en post i utkorgen mot New Waves hubb. */
export function HubPill({ item }: { item: Pick<OutboxItem, "status" | "sending"> }) {
  return <span className={`m-marke ${item.sending ? BLUE : (HUB_PILL[item.status] ?? GREY)}`}>{item.sending ? "Skickas" : cap(item.status)}</span>;
}

/**
 * Var posten är, i en rad: när den skickades och hubbens ordernummer, när nästa försök görs, eller varför den inte
 * skickas. `erpRef` är orderns ordernummer från affärssystemet, `maxAttempts` hur många försök utkorgen gör.
 */
export function hubLine(item: OutboxItem, erpRef: string | undefined, maxAttempts: number): string {
  const ref = item.erpRef ?? erpRef;
  if (item.sending) return `Skickas just nu (försök ${item.attempts})`;
  if (item.status === "skickad") {
    const when = item.sentAt ? `Mottagen i hubben ${fmtWhen(item.sentAt)}` : "Mottagen i hubben";
    if (item.kind === "order.cancel") return when;
    return ref ? `${when} · hubbens ordernummer ${ref}` : `${when} · väntar på bekräftelse med ordernummer`;
  }
  if (item.status === "väntar") return item.attempts ? `Försök ${item.attempts} av ${maxAttempts} gick inte · nästa försök ${fmtWhen(item.nextAttemptAt)}` : item.lastError ? `Väntar på att hubben går att nå · provas igen ${fmtTime(item.nextAttemptAt)}` : "Skickas strax";
  if (item.status === "misslyckad") return item.attempts >= maxAttempts ? `Kom inte fram efter ${item.attempts} försök – skicka igen när hubben svarar` : "Nekad av hubben – rätta felet och skicka igen";
  return item.kind === "order.submit" ? "Skickas inte – ordern avbröts innan den gick iväg" : "Skickas inte";
}

const TZ = "Europe/Stockholm";
export const fmtWhen = (iso: string) => new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
export const fmtTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TZ }).format(new Date(iso));
export const fmtDay = (iso: string) => new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(new Date(iso));
