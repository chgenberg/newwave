"use server";

import { atgardSparr } from "@/lib/konto/atkomst";
import { aktivtBolag } from "@/lib/konto/bolag";
import { refresh } from "next/cache";
import { cancelOrder, PocError } from "@/lib/poc/orders";

/** Knapparna i Crafts ordervy. Varje anrop kontrollerar Crafts inloggning på nytt. */

export type OrderActionState = { error?: string; done?: string };

const REASON_MAX = 300;

async function craft(): Promise<OrderActionState | null> {
  const fel = await atgardSparr("order");
  return fel ? { error: fel } : null;
}

function failed(e: unknown, what: string): OrderActionState {
  if (!(e instanceof PocError)) console.error(`[craft] ${what}`, e);
  const det = what.charAt(0).toUpperCase() + what.slice(1);
  return { error: e instanceof PocError ? e.message : `${det} gick inte. Försök igen.` };
}

/** Avbryter ordern med Crafts orsak, så länge inget jobb börjat tillverkas (annars förklarar felet varför). */
export async function cancelOrderAction(_prev: OrderActionState, form: FormData): Promise<OrderActionState> {
  const denied = await craft();
  if (denied) return denied;
  const id = String(form.get("orderId") ?? "");
  const reason = String(form.get("reason") ?? "").trim().slice(0, REASON_MAX);
  if (!reason) return { error: "Skriv varför ordern avbryts – kunden och producenterna ser orsaken." };
  try {
    const order = await cancelOrder(id, await aktivtBolag(), reason);
    refresh();
    return { done: `Order ${order.number} är avbruten.` };
  } catch (e) {
    return failed(e, "att avbryta ordern");
  }
}
