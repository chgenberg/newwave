import type { B2bStatus } from "@/lib/b2b/order";
import type { OrderFar } from "./OrderVy";

/** Personalen sätter läget för hand från att ordern är bekräftad. */
export const satterLage = (status: B2bStatus, far: OrderFar) => far.personal && far.order && ["bekraftad", "skickad", "behandlas", "pa_vag", "avvikelse", "levererad"].includes(status);

/** Finns det något för den som tittar att göra med ordern? */
export const harSteg = (status: B2bStatus, far: OrderFar) => (far.godkanna && status === "att_godkanna") || far.andra || far.avbryt || satterLage(status, far);
