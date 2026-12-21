import { oppnaLarm } from "@/lib/koppling/larm";
import { LarmLista } from "./LarmLista";

/** Öppna larm i bolaget, överst på sidan. Ingenting när allt är som det ska. */
export async function Larm({ bolag }: { bolag: string }) {
  const { larm, antal } = await oppnaLarm(bolag, 20).catch(() => ({ larm: [], antal: 0 }));
  return larm.length ? <LarmLista larm={larm} antal={antal} /> : null;
}
