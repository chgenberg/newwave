/** Svaret med en film, med stöd för `Range` så att Safari och mobilernas spelare kan spola i den. */
export function filmSvar(req: Request, film: Buffer, huvuden: Record<string, string>): Response {
  const total = film.length;
  const headers: Record<string, string> = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", ...huvuden };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    // "bytes=a-b", "bytes=a-" eller "bytes=-n" (de sista n).
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (!(start <= end) || start >= total) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
    return new Response(new Uint8Array(film.subarray(start, end + 1)), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(new Uint8Array(film), { headers: { ...headers, "Content-Length": String(total) } });
}
