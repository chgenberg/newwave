/** En produktionsfil som nedladdning: rätt filtyp, filnamnet med å, ä och ö, och aldrig sparad av en delad mellanhand. */

const TYPER: Record<string, string> = {
  bmp: "image/bmp",
  png: "image/png",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  zip: "application/zip",
  json: "application/json",
  csv: "text/csv; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

export function produktionsfilSvar(namn: string, data: Uint8Array): Response {
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": TYPER[namn.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${namn.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(namn)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
