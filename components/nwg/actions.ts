"use server";

import { atgardSparr } from "@/lib/konto/atkomst";
import { aktivtBolag } from "@/lib/konto/bolag";
import { har, inloggad } from "@/lib/konto/session";
import { sattTillval } from "@/lib/koppling/tillval";
import { iSammanhang } from "@/lib/nwg/anropslogg";
import { refresh } from "next/cache";
import { synkaSortiment } from "@/lib/nwg/sortiment";
import { forberedPublicerade, stamAvKatalogen } from "@/lib/nwg/stil";
import { hasRole } from "@/lib/poc/auth";
import { query } from "@/lib/poc/db";

/** Knapparna i Merch API-delen på Crafts integrationssida. Kontrollerar Crafts inloggning vid varje anrop. */

export type MerchState = { error?: string; done?: string };

/** Anropen i anropsloggen får namnet på den som tryckte på knappen, och hör till hens bolag. */
const somJag = async <T,>(anledning: string, arbete: () => Promise<T>) => {
  const inne = await inloggad().catch(() => null);
  return iSammanhang({ companyId: await aktivtBolag(), vem: inne ? inne.user.name || inne.user.email : "Craft (gemensam inloggning)", anledning }, arbete);
};

const UTLOGGAD = "Du är utloggad. Ladda om sidan och logga in som Craft igen.";

/** Hämtar New Waves blankplagg på nytt. Bara läsning hos New Wave. */
export async function synkaAction(): Promise<MerchState> {
  const nekad = await atgardSparr("design");
  if (nekad) return { error: nekad };
  try {
    const r = await somJag("Hämta sortimentet", () => synkaSortiment());
    refresh();
    const text = `Hämtade ${r.plagg} plagg med ${r.skuer.toLocaleString("sv-SE")} varianter och ${r.bilder} bilder.`;
    return r.varningar.length ? { error: `${text} ${r.varningar.join(" ")}` } : { done: text };
  } catch (e) {
    console.error("[craft] nwg synk", e instanceof Error ? e.message : e);
    return { error: e instanceof Error && e.message ? e.message.slice(0, 200) : "Sortimentet gick inte att hämta just nu." };
  }
}

/** Förbereder nästa omgång publicerade produkter: bygger och kontrollerar det som skulle skickas. Inget skickas. */
export async function forberedAction(): Promise<MerchState> {
  const nekad = await atgardSparr("design");
  if (nekad) return { error: nekad };
  try {
    const r = await somJag("Förbered", async () => forberedPublicerade({ max: 9, bolag: await aktivtBolag() }));
    refresh();
    if (!r.gjorda) return { done: "Inget väntade på att förberedas." };
    const delar = [`${r.forberedda} klara`, r.anmarkningar ? `${r.anmarkningar} med anmärkning` : "", r.fel ? `${r.fel} gick inte att bygga` : "", r.kvar ? `${r.kvar} väntar – tryck igen` : ""].filter(Boolean).join(", ");
    return r.fel ? { error: `Förberedde ${r.gjorda}: ${delar}.` } : { done: `Förberedde ${r.gjorda}: ${delar}.` };
  } catch (e) {
    console.error("[craft] nwg förbered", e instanceof Error ? e.message : e);
    return { error: "Produkterna gick inte att förbereda just nu. Försök igen." };
  }
}

/** Tillvalet att skicka designens version och tryckets färger till New Wave (lib/koppling/tillval.ts). Bara administratören. */
export async function tillvalAction(extrafalt: boolean): Promise<MerchState> {
  const inne = await inloggad().catch(() => null);
  if (inne ? !har(inne, "anvandare") : !(await hasRole("craft"))) return { error: "Bara administratören kan ändra det." };
  const bolag = await aktivtBolag();
  await sattTillval(bolag, { extrafalt }, inne ? inne.user.name || inne.user.email : "Craft (gemensam inloggning)");
  await query("INSERT INTO audit_events (user_id, company_id, action, detail) VALUES ($1, $2, 'nwg_tillval', $3)", [inne?.user.id ?? null, bolag, JSON.stringify({ extrafalt })]);
  refresh();
  return {};
}

/**
 * Stämmer av det vi laddat upp mot New Waves katalog. Bara läsning hos New Wave, så det går också när uppladdningen
 * är avstängd. Katalogen visar bara påslagna produkter: en avstängd stämmer när den inte finns där.
 */
export async function stamAvAction(): Promise<MerchState> {
  if (!(await hasRole("craft"))) return { error: UTLOGGAD };
  try {
    const a = await somJag("Stäm av", async () => stamAvKatalogen(await aktivtBolag()));
    // Det lästa läget är sparat per produkt, och anropen står i loggen på samma sida.
    refresh();
    const n = (antal: number, en: string, flera: string) => `${antal.toLocaleString("sv-SE")} ${antal === 1 ? en : flera}`;
    const visa = (rader: { referens: string; produktnummer: string }[]) => rader.slice(0, 3).map((r) => `${r.referens}/${r.produktnummer}`).join(", ") + (rader.length > 3 ? " …" : "");
    const avvikelser = [
      a.synliga.length ? `${n(a.synliga.length, "avstängd produkt syns", "avstängda produkter syns")} i katalogen (${visa(a.synliga)})` : "",
      a.saknas.length ? `${n(a.saknas.length, "påslagen produkt saknas", "påslagna produkter saknas")} i katalogen (${visa(a.saknas)})` : "",
      a.okanda.length ? `${n(a.okanda.length, "produkt", "produkter")} under våra klubbar finns inte i vår tabell (${a.okanda.slice(0, 3).map((o) => o.styleId).join(", ")}${a.okanda.length > 3 ? " …" : ""})` : "",
      a.utanId.length ? `${n(a.utanId.length, "uppladdad produkt saknar", "uppladdade produkter saknar")} id hos New Wave och går inte att stämma av` : "",
      a.olasta.length ? `butiken ${a.olasta.join(", ")} gick inte att läsa` : "",
    ].filter(Boolean);
    const text = `${a.stammer.toLocaleString("sv-SE")} av ${n(a.uppladdade, "uppladdad produkt", "uppladdade produkter")} ligger som de ska hos New Wave.`;
    return avvikelser.length ? { error: `${text} ${avvikelser.join(". ")}.` } : { done: text };
  } catch (e) {
    console.error("[craft] nwg avstämning", e instanceof Error ? e.message : e);
    return { error: e instanceof Error && e.message ? e.message.slice(0, 200) : "New Waves katalog gick inte att läsa just nu." };
  }
}
