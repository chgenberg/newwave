/** `SITE_URL` i en egen miljö (New Waves, eller en lokal på en annan port): bara värden, utan sökväg. */
const egen = /^https?:\/\/[a-z0-9.-]+(?::\d+)?(?=\/*$)/i.exec(process.env.SITE_URL?.trim() ?? "")?.[0];

/** Sajtens publika adress, i mejlens länkar bland annat. Docker-bygget får inga Railway-variabler, och /newwave är statisk – därför en fast adress i produktion när `SITE_URL` inte är satt. */
export const SITE = egen ?? (process.env.NODE_ENV === "production" ? "https://www.nextwaveproduction.se" : "http://localhost:3210");

/** Äldre och alternativa adresser; sidvisningar där skickas vidare till SITE så att alla länkar som byggs i webbläsaren pekar på domänen. */
export const ALIAS_HOSTS = ["newwave-production.up.railway.app", "nextwaveproduction.se"].filter((h) => h !== new URL(SITE).host);
