/** Svaret med en Excel-fil att ladda ner. */
export const excelSvar = (buf: Buffer, namn: string) =>
  new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${namn}"`, "Cache-Control": "private, no-store" },
  });
