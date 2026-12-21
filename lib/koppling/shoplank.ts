import { intersportPath } from "@/lib/intersport";
import { nwgMiljo } from "@/lib/miljo";
import { SITE } from "@/lib/newwave/site";
import { query } from "@/lib/poc/db";
import { kanal, kanaler, lankUr } from "./kanaler";
import type { Shopadress } from "./shopadress";

/**
 * Adressen till klubbarnas shop i det material som redan finns. När en kanals adress ändras följer den med till QR-koden,
 * länken och texterna i bolagets utkast. Ett mejl som redan är skickat ändras inte: det är så klubben fick det.
 */
export async function uppdateraShoplankar(bolag: string): Promise<number> {
  const lista = await kanaler(bolag);
  const rader = await query<{ id: string; design_id: string; club_id: string; shop_url: string }>(
    "SELECT u.id, u.design_id, u.club_id, u.shop_url FROM poc_content_drafts u JOIN designs d ON d.id = u.design_id WHERE d.company_id = $1",
    [bolag],
  );
  const byten = rader.flatMap((r) => {
    const egen = intersportPath(r.club_id);
    // Sajtens egen adress står kvar som den är, även när den kommer från en annan miljö.
    const ny = lankUr(lista, r.design_id, r.club_id) ?? (r.shop_url.endsWith(egen) ? r.shop_url : `${SITE}${egen}`);
    return ny === r.shop_url ? [] : [{ id: r.id, gammal: r.shop_url, ny }];
  });
  for (let i = 0; i < byten.length; i += 500) {
    const del = byten.slice(i, i + 500);
    await query(
      `UPDATE poc_content_drafts u SET shop_url = b.ny, texts = replace(u.texts::text, b.gammal, b.ny)::jsonb,
         mail = CASE WHEN u.status = 'utkast' THEN replace(u.mail::text, b.gammal, b.ny)::jsonb ELSE u.mail END, updated_at = now()
       FROM unnest($1::text[], $2::text[], $3::text[]) AS b(id, gammal, ny) WHERE u.id = b.id`,
      [del.map((b) => b.id), del.map((b) => b.gammal), del.map((b) => b.ny)],
    );
  }
  return byten.length;
}

/** New Waves miljö har ingen egen butik att länka till: där behöver en kanal ha en adress. */
export const saknarShoplank = async (bolag: string): Promise<boolean> => nwgMiljo() && !(await kanaler(bolag)).some((k) => k.aktiv && (k.lank || Object.keys(k.lankar).length));

/** Klubbarnas shop som dashboarden länkar till: kanalernas adresser, annars sajtens egen (som inte finns i New Waves miljö). */
export async function shopadresser(bolag: string): Promise<Shopadress> {
  // En kanal för alla kampanjer går före en för några.
  const lista = (await kanaler(bolag)).filter((k) => k.aktiv).sort((a, b) => Number(b.alla) - Number(a.alla));
  return { monster: lista.find((k) => k.lank)?.lank ?? (nwgMiljo() ? null : intersportPath("{klubb}")), egna: Object.assign({}, ...lista.map((k) => k.lankar).reverse()), utanKoncept: nwgMiljo() };
}

/** Shoppen kunden handlade i: kanalens adress, annars sajtens egen. Null när ingen finns att gå till. */
export async function orderShop(orderId: string, clubId: string): Promise<string | null> {
  const [o] = await query<{ channel: string; company_id: string }>("SELECT channel, company_id FROM orders WHERE id = $1", [orderId]);
  const k = !o || o.channel === "intersport" ? null : await kanal(o.channel, o.company_id);
  const adress = k?.lankar[clubId] ?? k?.lank?.replaceAll("{klubb}", encodeURIComponent(clubId));
  return adress ?? (nwgMiljo() ? null : intersportPath(clubId));
}
