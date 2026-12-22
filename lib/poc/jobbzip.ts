import JSZip from "jszip";
import { buildJobFiles } from "./orders";
import { produktionsfilSvar } from "./produktionsfilSvar";
import type { JobView } from "./store";

/** Jobbets alla produktionsfiler i en zip: arbetsordern, och varje produkts och varje namns eget underlag ("01-…", "02-…"). */
export async function jobbzip(job: JobView): Promise<Response> {
  const zip = new JSZip();
  const datum = new Date(job.createdAt);
  for (const f of await buildJobFiles(job)) zip.file(f.name, f.data, { date: datum });
  return produktionsfilSvar(`${job.orderNumber}-${job.producer}.zip`, await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
}
