import { inloggad } from "@/lib/konto/session";
import { LARM_RATT, oppnaLarm } from "@/lib/koppling/larm";
import { LarmLista } from "./LarmLista";

/** Öppna larm i bolaget, överst på sidan. Ingenting när allt är som det ska. */
export async function Larm({ bolag }: { bolag: string }) {
  const { larm, antal } = await oppnaLarm(bolag, 20).catch(() => ({ larm: [], antal: 0 }));
  if (!larm.length) return null;
  const inne = await inloggad();
  return <LarmLista larm={larm} antal={antal} kvittera={!inne || LARM_RATT.some((b) => inne.behorigheter.includes(b))} />;
}
