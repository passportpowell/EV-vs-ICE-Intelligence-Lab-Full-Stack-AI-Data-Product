import { type NextRequest, NextResponse } from "next/server";

import { dataset } from "@/lib/data";
import { clampNumber } from "@/lib/http";
import { buildRagAnswer, retrieveDocuments } from "@/lib/rag";

export function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 300);
  const rawLimit = Number(request.nextUrl.searchParams.get("limit") ?? 5);
  const limit = Math.round(clampNumber(rawLimit, 1, 25, 5));
  const hits = retrieveDocuments(dataset, query, limit);

  return NextResponse.json({
    query,
    count: hits.length,
    answer: buildRagAnswer(query, hits),
    hits,
  });
}
