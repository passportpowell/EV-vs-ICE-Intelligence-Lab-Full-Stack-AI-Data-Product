import { NextResponse } from "next/server";

import { fetchOctopusTariffs, normaliseTariffRegion } from "@/lib/octopus";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const region = normaliseTariffRegion(url.searchParams.get("region"));
  const feed = await fetchOctopusTariffs(region);

  return NextResponse.json(feed, {
    headers: {
      // Cache fallback payloads briefly so an outage is not pinned at the CDN.
      "Cache-Control": feed.stale
        ? "s-maxage=300, stale-while-revalidate=600"
        : "s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
