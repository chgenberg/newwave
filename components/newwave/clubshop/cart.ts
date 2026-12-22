import { store } from "../shop/cart";
import { type DeliveryId, FLOCK_PRICE, MAX_QTY, type PaymentId, shipping, vatOf } from "./pricing";

/**
 * Varukorgen och senaste beställningen i klubbens butik, i webbläsaren. Inga pengar dras. Kollektionens varor stannar
 * här; Crafts klubbprodukter skickas dessutom som en order till plattformen när kunden lägger beställningen (kassan).
 */

export type Flock = { name: string; number: string };
/**
 * Raden bär med sig namn, bild och pris, så att korgen kan visas utan att fråga servern. `clubProductId` finns på Crafts
 * klubbprodukter: de raderna skickas som en riktig order till plattformen, och priset där tas från klubbprodukten.
 */
/** `personlig`: namnet och numret, eller kundens egen text, som stickas på halsduken (stick on demand, lib/poc/personlig.ts). */
export type ShopLine = { key: string; item: string; name: string; image: string; href: string; priceSek: number; size: string; qty: number; flock?: Flock; clubProductId?: string; personlig?: { namn: string; nummer?: string; text?: string } };
export type Contact = { name: string; email: string; phone: string; street: string; zip: string; city: string };
/**
 * Ordern i plattformen, när korgen hade klubbprodukter från Craft: numret, länken till kundens statussida och summan
 * som plattformen räknat, med frakten för det valda leveranssättet.
 */
export type PlatformOrder = { number: string; statusUrl: string; totalSek?: number; shipping?: { label: string; priceSek: number } };
export type ShopOrder = { number: string; at: string; lines: ShopLine[]; contact: Contact; delivery: DeliveryId; payment: PaymentId; subtotal: number; shipping: number; total: number; platform?: PlatformOrder };
export type ClubCart = { lines: ShopLine[]; contact?: Contact; order?: ShopOrder };

const EMPTY: ClubCart = { lines: [] };
const valid = (l: ShopLine) => Boolean(l && typeof l.item === "string" && typeof l.priceSek === "number" && l.qty > 0);

export const useClubCart = store<ClubCart>(
  (club) => `nw-klubbshop:${club}`,
  EMPTY,
  (saved) => ({ ...EMPTY, ...saved, lines: (saved.lines ?? []).filter(valid) }),
);

export const unitPrice = (l: Pick<ShopLine, "priceSek" | "flock">) => l.priceSek + (l.flock ? FLOCK_PRICE : 0);
const lineKey = (item: string, size: string, flock?: Flock, personlig?: ShopLine["personlig"]) => [item, size, flock?.name ?? "", flock?.number ?? "", ...(personlig ? [personlig.namn, personlig.nummer ?? "", ...(personlig.text ? [personlig.text] : [])] : [])].join("|");

export function addLine(cart: ClubCart, line: Omit<ShopLine, "key">): ClubCart {
  const key = lineKey(line.item, line.size, line.flock, line.personlig);
  const hit = cart.lines.find((l) => l.key === key);
  const lines = hit ? cart.lines.map((l) => (l.key === key ? { ...l, qty: Math.min(MAX_QTY, l.qty + line.qty) } : l)) : [...cart.lines, { ...line, key }];
  return { ...cart, lines };
}

export const setQty = (cart: ClubCart, key: string, qty: number): ClubCart => ({
  ...cart,
  lines: qty <= 0 ? cart.lines.filter((l) => l.key !== key) : cart.lines.map((l) => (l.key === key ? { ...l, qty: Math.min(MAX_QTY, qty) } : l)),
});

export function totals(lines: ShopLine[], delivery: DeliveryId) {
  const subtotal = lines.reduce((s, l) => s + unitPrice(l) * l.qty, 0);
  const ship = lines.length ? shipping(delivery, subtotal) : 0;
  const total = subtotal + ship;
  return { subtotal, shipping: ship, total, vat: vatOf(total), count: lines.reduce((s, l) => s + l.qty, 0) };
}

/**
 * Beställningen blir senaste order och korgen töms; kontaktuppgifterna finns kvar till nästa gång. Har plattformen tagit
 * emot klubbprodukterna får kvittot plattformens ordernummer, så att kunden bara ser ett.
 */
export function placeOrder(cart: ClubCart, contact: Contact, delivery: DeliveryId, payment: PaymentId, prefix: string, platform?: PlatformOrder): ClubCart {
  const sum = totals(cart.lines, delivery);
  const number = platform?.number ?? `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;
  return { lines: [], contact, order: { number, at: new Date().toISOString(), lines: cart.lines, contact, delivery, payment, subtotal: sum.subtotal, shipping: sum.shipping, total: sum.total, platform } };
}
