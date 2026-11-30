import { NextResponse } from "next/server";

import { clampNumber } from "@/lib/http";
import { fetchChargingStations } from "@/lib/openchargemap";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawCountry = (url.searchParams.get("country") ?? "GB").trim().toUpperCase();
  // The upstream bounding box and curated seed only cover the UK, so reject
  // other countries instead of mislabelling UK data with their code.
  if (rawCountry !== "GB" && rawCountry !== "UK") {
    return NextResponse.json(
      { error: "Only UK (country=GB) charging stations are supported." },
      { status: 400 }
    );
  }
  const country = "GB";
  const minPowerParam = Number(url.searchParams.get("minPowerKw") ?? "50");
  const limitParam = Number(url.searchParams.get("limit") ?? "250");

  const snapshotOnly = url.searchParams.get("snapshot") === "1";
  const feed = await fetchChargingStations({
    snapshotOnly,
    countryCode: country,
    minPowerKw: clampNumber(minPowerParam, 0, 500, 50),
    limit: Math.round(clampNumber(limitParam, 1, 2000, 250)),
  });

  return NextResponse.json(feed, {
    headers: {
      // Do not pin a fallback snapshot at the CDN for six hours.
      "Cache-Control": snapshotOnly ? "no-store" : feed.stale
        ? "s-maxage=300, stale-while-revalidate=600"
        : "s-maxage=21600, stale-while-revalidate=86400",
    },
  });
}
