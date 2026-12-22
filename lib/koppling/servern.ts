import { kontoNyckel } from "@/lib/konto/kaka";
import { lasSignerad, signera } from "@/lib/konto/token";

/**
 * Servern hämtar bilderna från sina egna adresser utan inloggning (mejlen, filmerna och PDF:erna i lib/poc, 3D-bilden i
 * lib/nwg/trebild.ts). De anropen bär en egen nyckel som bara servern kan göra och som gäller i fem minuter. Den
 * släpper in dem förbi proxyn, också i New Waves miljö där sajten inte har något lösenord. Egen fil, så att proxy.ts
 * kan läsa den.
 */
const nyckel = () => `${kontoNyckel()}:bild`;
export const SERVER_RUBRIK = "x-nw-server";
export const serverNyckel = () => signera(nyckel(), { server: true }, Date.now() + 5 * 60_000);
export const arServern = (req: Request) => lasSignerad<{ server?: boolean }>(nyckel(), req.headers.get(SERVER_RUBRIK))?.server === true;
