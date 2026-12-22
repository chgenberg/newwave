import { rm } from "node:fs/promises";
import { korningensMapp } from "@/lib/bildmallar/korning";
import { query } from "@/lib/poc/db";

/** Tar bort bilderna som testdatabasens körningar har skrivit på disken. Körs före tömningen, medan raderna finns kvar. */
export async function stadaBilder() {
  for (const { id } of await query<{ id: string }>("SELECT id FROM image_runs")) await rm(korningensMapp(id), { recursive: true, force: true });
}
