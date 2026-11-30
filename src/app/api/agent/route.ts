import { type NextRequest, NextResponse } from "next/server";

import { runPortfolioAgent } from "@/lib/agent";
import { sanitiseOverrides } from "@/lib/calculations";
import { dataset } from "@/lib/data";
import { clampNumber } from "@/lib/http";
import type { ScenarioOverrides } from "@/lib/types";

export function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const query =
    (searchParams.get("q") ?? "Which vehicle is the best balanced choice?").slice(
      0,
      300
    );

  const overrides: Partial<ScenarioOverrides> = {};
  const maybeAssign = (
    key: keyof ScenarioOverrides,
    min: number,
    max: number
  ) => {
    const raw = searchParams.get(key);
    if (raw === null) return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      overrides[key] = clampNumber(parsed, min, max, min);
    }
  };

  maybeAssign("annualMiles", 500, 100000);
  maybeAssign("ownershipYears", 1, 20);
  maybeAssign("homeChargingSharePct", 0, 100);
  maybeAssign("homeElectricityGbpPerKwh", 0.01, 2);
  maybeAssign("petrolGbpPerLitre", 0.5, 5);
  maybeAssign("dieselGbpPerLitre", 0.5, 5);

  const hasOverrides = Object.keys(overrides).length > 0;
  return NextResponse.json(
    runPortfolioAgent(dataset, query, hasOverrides ? overrides : undefined)
  );
}

// The dashboard posts its full live assumptions so the browser does not need
// the retrieval corpus and index in its initial payload.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as
    | { q?: unknown; overrides?: unknown }
    | null;
  const query = String(body?.q ?? "").slice(0, 300);
  if (!query.trim()) {
    return NextResponse.json({ error: "q is required" }, { status: 400 });
  }
  const overrides = sanitiseOverrides(body?.overrides);
  return NextResponse.json(
    runPortfolioAgent(
      dataset,
      query,
      Object.keys(overrides).length > 0 ? overrides : undefined
    )
  );
}
