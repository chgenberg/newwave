import { EU_IKON, ikonFil } from "@/lib/ai/ikoner";
import type { Markning } from "@/lib/ai/lage";

/** EU:s basikon som bild. Filen saknar mått, och utan dem ritar inte alla webbläsare den på en duk: de skrivs in här. */
async function basikon(): Promise<HTMLImageElement | null> {
  try {
    const { hel } = EU_IKON.bas;
    const svg = (await (await fetch(ikonFil("bas", "vit"))).text()).replace("<svg ", `<svg width="${hel[0]}" height="${hel[1]}" `);
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const bild = new Image();
    bild.src = url;
    await bild.decode().finally(() => URL.revokeObjectURL(url));
    return bild;
  } catch {
    return null;
  }
}

/** Ritar AI-märkningen nere till vänster på duken, som serverns bilder har den (lib/ai/etikettBild.ts). */
export async function ritaMarkning(ctx: CanvasRenderingContext2D, m: Markning) {
  if (m.placering !== "i") return;
  const { width: W, height: H } = ctx.canvas;
  const sida = Math.min(W, H);
  const [h, kant] = [Math.max(22, Math.round(sida * 0.052)), Math.round(sida * 0.028)];
  const y = H - kant - h;
  const ikon = m.ikon ? await basikon() : null;
  const ikonH = h * 0.66;
  const ikonW = ikon ? ikonH * (EU_IKON.bas.ruta.w / EU_IKON.bas.ruta.h) : 0;
  const start = kant + (ikon ? h * 0.17 + ikonW + h * 0.2 : h * 0.42);
  ctx.save();
  ctx.font = `700 ${h * 0.46}px ${getComputedStyle(document.body).fontFamily || "sans-serif"}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(17, 17, 17, 0.82)";
  ctx.beginPath();
  ctx.roundRect(kant, y, start - kant + ctx.measureText(m.text).width + h * 0.42, h, h / 2);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(m.text, start, y + h * 0.53);
  if (ikon) {
    // Ikonen har luft runt om i filen: bara rutan med ikonen ritas.
    const { hel, ruta } = EU_IKON.bas;
    const [x, iy, k] = [kant + h * 0.17, y + (h - ikonH) / 2, ikonH / ruta.h];
    ctx.beginPath();
    ctx.rect(x, iy, ikonW, ikonH);
    ctx.clip();
    ctx.drawImage(ikon, x - ruta.x * k, iy - ruta.y * k, hel[0] * k, hel[1] * k);
  }
  ctx.restore();
}
