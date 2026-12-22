/**
 * Säkerhetsrubrikerna på varje svar (next.config.ts). Ingen egen import, så att konfigurationen kan läsa filen.
 *
 * Sidorna får bara köra sajtens egna skript, bara skicka data och formulär till sajten, och bara visas i en ram på
 * sajten själv. Skript i själva sidan ('unsafe-inline') behöver Next.js: flera sidor är byggda i förväg, och då finns
 * ingen engångskod att märka skripten med. 'wasm-unsafe-eval' och blob: är 3D-modellerna, som packas upp i webbläsaren.
 * Bilder får komma från andra adresser, eftersom klubbarnas och New Waves bilder gör det.
 */
const sidor = (utveckling: boolean) =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${utveckling ? " 'unsafe-eval'" : ""}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' data: blob:${utveckling ? " ws: wss:" : ""}`,
    "frame-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");

/** Bilderna, filerna och svaren från API:erna: inget i dem får köras, inte heller i en SVG som öppnas för sig. */
const API = "script-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'";

type Rubrik = { key: string; value: string };

export function sakerhetsrubriker(utveckling = process.env.NODE_ENV === "development"): { source: string; headers: Rubrik[] }[] {
  return [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
        // Bara över https; webbläsaren bortser från rubriken på en lokal http-adress.
        ...(utveckling ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
      ],
    },
    { source: "/((?!api/).*)", headers: [{ key: "Content-Security-Policy", value: sidor(utveckling) }] },
    { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: API }] },
  ];
}
