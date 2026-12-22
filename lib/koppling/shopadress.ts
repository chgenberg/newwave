/** Adressen till klubbarnas shop som den visas i dashboarden: ett mönster med `{klubb}`, och klubbarna med en egen adress. */
export type Shopadress = {
  monster: string | null;
  egna: Record<string, string>;
  /** Sant i New Waves miljö, där demobutikerna och klubbarnas konceptsidor inte finns att länka till. */
  utanKoncept?: boolean;
};

/** Klubbens shop, eller null när ingen adress är inställd (New Waves miljö utan kanal med adress). */
export const shopadressFor = (a: Shopadress, clubId: string): string | null => a.egna[clubId] ?? a.monster?.replaceAll("{klubb}", encodeURIComponent(clubId)) ?? null;
