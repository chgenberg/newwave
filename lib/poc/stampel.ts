import { createHash } from "node:crypto";
import { type AiBildRad, aiBilderna, type ContentDraft, materialKlubb } from "./content";
import { identitetAv } from "./identitet";
import { aiBildFormat, type BasFormat, GODKANN_FORMAT, type GodkannFormat } from "./materialFormat";

/**
 * Stämpeln: ett avtryck av det som syns i varje format. Godkännandet bär stämpeln av det som godkändes, så att ett
 * material som ändras – en ny AI-bild, en omskriven text, ett nytt pris, ett nytt märke – tappar sitt godkännande av
 * sig självt, vem eller vad som än ändrade det. Hur märkningen ser ut och hur bilderna ritas ingår inte: det är
 * samma innehåll.
 */
export type Stamplar = { format: Map<GodkannFormat, string>; bilder: AiBildRad[] };

const avtryck = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32);
const bildStampel = (b: AiBildRad) => avtryck(["aibild", b.kind, b.url]);

/** Stämplarna för det AI gjort: texterna och varje AI-bild. Läser varken register eller märken, så de går att räkna för tusentals utkast. */
export async function aiStamplar(drafts: ContentDraft[]): Promise<Map<string, Stamplar>> {
  const bilder = await aiBilderna(drafts);
  return new Map(
    drafts.map((d) => {
      const egna = bilder.get(d.id) ?? [];
      return [d.id, { format: new Map<GodkannFormat, string>([["texter", avtryck(["texter", [d.texts]])], ...egna.map((b) => [aiBildFormat(b.kind, b.produkt.id), bildStampel(b)] as const)]), bilder: egna }];
    }),
  );
}

export async function stamplar(drafts: ContentDraft[]): Promise<Map<string, Stamplar>> {
  const bilder = await aiBilderna(drafts);
  const ut = new Map<string, Stamplar>();
  // Några klubbar i taget: varje märke läses från disk första gången.
  for (let i = 0; i < drafts.length; i += 50)
    await Promise.all(
      drafts.slice(i, i + 50).map(async (d) => {
        const klubb = await materialKlubb(d);
        const identitet = await identitetAv(klubb);
        const egna = bilder.get(d.id) ?? [];
        const miljo = egna.filter((b) => b.kind === "miljo").map((b) => b.url);
        const mockups = d.products.map((p) => p.mockupUrl);
        const bas = [d.clubName, identitet.farger, identitet.marke];
        const annons = [bas, d.season?.hook ?? "", d.season?.line ?? "", mockups, miljo];
        const varor = d.products.map((p) => [p.title, p.priceSek, p.mockupUrl]);
        const innehall: Record<BasFormat, unknown> = {
          story: annons,
          inlagg: annons,
          kvadrat: annons,
          banner: annons,
          affisch: [annons, d.shopUrl],
          saljblad: [bas, d.designName, varor, d.shopUrl],
          nyhetsbrev: [bas, d.texts.newsletter, varor, d.shopUrl],
          texter: [d.texts],
          produktbilder: [d.products.map((p) => [p.id, p.mockupUrl])],
          film: [annons, d.products.map((p) => p.name), egna.map((b) => b.url), d.shopUrl],
        };
        const format = new Map<GodkannFormat, string>(GODKANN_FORMAT.map((f) => [f, avtryck([f, innehall[f]])]));
        for (const b of egna) format.set(aiBildFormat(b.kind, b.produkt.id), bildStampel(b));
        ut.set(d.id, { format, bilder: egna });
      }),
    );
  return ut;
}
