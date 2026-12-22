import { bildadress, bredden } from "@/lib/salj/delning";
import { type Yta, ytaHtml } from "@/lib/salj/yta";

/** Sidorna som HTML i sin rutas bredd, med bilderna genom länken `token`. Texterna är kodade i `ytaHtml`. */
export const sidhtml = (ytor: Yta[], o: { token: string; dokument: string; utgar: number; land?: string }): { sida: string; html: string; format: Yta["format"] }[] =>
  ytor.map((y) => ({ sida: y.sida, format: y.format, html: ytaHtml(y, (b, w) => `${bildadress(o.token, o.dokument, b, bredden(w * (y.format === "a4" ? 1.6 : 1.3)), o.utgar)}${o.land ? `&land=${o.land}` : ""}`, true) }));
