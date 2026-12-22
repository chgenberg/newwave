import { NextResponse } from "next/server";
import { loginPath, producerRequestOk } from "@/components/poc/producer/access";
import { jobbzip } from "@/lib/poc/jobbzip";
import { filernaBorttagna, isProducer } from "@/lib/poc/orders";
import { getJob } from "@/lib/poc/store";

export const maxDuration = 300;

/** Alla jobbets produktionsfiler i en zip, från producentens kö. */
export async function GET(req: Request, ctx: { params: Promise<{ producer: string; jobId: string }> }) {
  const { producer, jobId } = await ctx.params;
  if (!isProducer(producer)) return new NextResponse("Finns inte.", { status: 404 });
  if (!(await producerRequestOk(req, producer))) return new NextResponse(`Logga in först: ${loginPath(producer)}`, { status: 401 });
  const job = await getJob(jobId);
  if (!job || job.producer !== producer) return new NextResponse("Jobbet finns inte.", { status: 404 });
  if (filernaBorttagna(job)) return new NextResponse("Filerna är borttagna med kundens uppgifter.", { status: 410 });
  return jobbzip(job);
}
