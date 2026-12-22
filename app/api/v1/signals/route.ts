import { upcomingOccasions, seasonFor } from "@/lib/calendar";
import { CLUBS } from "@/lib/club";
import { feltext } from "@/lib/fel";
import { matchSignals, weatherSignal } from "@/lib/sources";
import { clubTrends } from "@/lib/trends";
import type { Signal, SourceStatus } from "@/lib/types";
import { aiSparr } from "@/lib/aiSparr";

export const maxDuration = 60;

export async function GET(req: Request) {
  const clubId = new URL(req.url).searchParams.get("clubId") ?? "";
  const club = CLUBS[clubId];
  if (!club) return Response.json({ error: "Okänd klubb" }, { status: 404 });
  const sparrad = aiSparr(req, "text");
  if (sparrad) return sparrad;

  const now = new Date();
  const [trendRes, matchRes, weatherRes] = await Promise.allSettled([clubTrends(club), matchSignals(club, now), weatherSignal(club)]);

  const trends = trendRes.status === "fulfilled" ? trendRes.value.trends : [];
  const matches: Signal[] = matchRes.status === "fulfilled" ? matchRes.value : [];
  const weather = weatherRes.status === "fulfilled" ? weatherRes.value : null;
  const sources: SourceStatus[] = [
    ...(trendRes.status === "fulfilled" ? trendRes.value.status : []),
    ...(!club.sources.sportsDbTeamId
      ? []
      : [
          matchRes.status === "fulfilled"
            ? { id: "match", name: "Allsvenskan", ok: true, count: matches.length }
            : { id: "match", name: "Allsvenskan", ok: false, count: 0, note: feltext(matchRes.reason, "signals", "Svarade inte.") },
        ]),
    weather
      ? { id: "weather", name: "SMHI", ok: true, count: 1 }
      : { id: "weather", name: "SMHI", ok: false, count: 0, note: weatherRes.status === "rejected" ? feltext(weatherRes.reason, "signals", "Svarade inte.") : undefined },
  ];

  return Response.json({
    today: now.toISOString().slice(0, 10),
    season: seasonFor(now, club.kind === "brand"),
    occasions: upcomingOccasions(now, 60, club.kind === "brand"),
    trends,
    matches,
    weather,
    sources,
    trendError: trendRes.status === "rejected" ? feltext(trendRes.reason, "signals", "Svarade inte.") : null,
  });
}
