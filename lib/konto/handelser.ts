/**
 * Händelserna om konton, rättigheter och inställningar (`audit_events`, lib/konto/repo.ts) som text: "Anna ändrade en
 * roll". Ren data, så att sidan, revisionsunderlaget och historik-API:et säger samma sak.
 */
export const KONTO_HANDELSER: Record<string, string> = {
  inloggning: "loggade in",
  utloggning: "loggade ut",
  inloggningslank: "bad om en inloggningslänk",
  inbjudan: "bjöd in en användare",
  roll: "ändrade en roll",
  borttagen: "tog bort en användare",
  avstangd: "stängde av ett konto",
  avstangd_slut: "slog på ett konto igen",
  bolag: "valde bolaget",
  entra: "kopplade en roll från Microsoft",
  "entra-borttagen": "tog bort en koppling från Microsoft",
  klubbar: "kopplade klubbar till en användare",
  forsta_admin: "blev bolagets första administratör",
  rattighet: "ändrade en rättighet",
  kund: "sparade en kund",
  "kund-borttagen": "tog bort en kund",
  "kund-anvandare": "ändrade en användares företag",
  prislista: "ändrade prislistan",
  kundpriser: "sparade en kundprislista",
  "kundpriser-borttagna": "tog bort en kundprislista",
  villkor: "ändrade villkoren",
  "bolagets-klubbar": "ändrade bolagets klubbar",
  "bolagets-produkter": "ändrade bolagets produkter",
  "bolagets-publicering": "ändrade vart bolaget publicerar",
  ai_pa: "slog på AI",
  ai_av: "stängde av AI",
  ai_godkand: "skrev in ett godkännande av en AI-funktion",
  ai_markning: "ändrade AI-märkningen",
  ai_kontakt: "ändrade adressen för frågor om AI",
  kanal_ny: "lade till en försäljningskanal",
  kanal_andrad: "ändrade en försäljningskanal",
  kanal_borttagen: "tog bort en försäljningskanal",
  kanal_nyckel: "gjorde en ny nyckel till en försäljningskanal",
  nwg_tillval: "ändrade vad som skickas till New Wave",
  export: "startade en export",
  revision: "hämtade revisionsunderlaget",
  historik_nyckel: "gjorde en läsnyckel till historiken",
  historik_nyckel_bort: "tog bort en läsnyckel till historiken",
  radering: "raderade material",
};

/** Händelserna som ändrar vem som får vad, och de som ändrar en omkopplare. Egna filer i revisionsunderlaget. */
export const ROLLHANDELSER = ["inbjudan", "roll", "rattighet", "borttagen", "avstangd", "avstangd_slut", "klubbar", "forsta_admin", "entra", "entra-borttagen", "kund-anvandare"];
export const OMKOPPLARHANDELSER = ["ai_pa", "ai_av", "ai_godkand", "ai_markning", "ai_kontakt", "bolagets-publicering", "bolagets-klubbar", "bolagets-produkter", "nwg_tillval", "kanal_ny", "kanal_andrad", "kanal_borttagen", "kanal_nyckel", "historik_nyckel", "historik_nyckel_bort"];
