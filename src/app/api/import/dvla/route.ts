import { type NextRequest, NextResponse } from "next/server";

import { dataset } from "@/lib/data";
import { checkRateLimit, clientKey } from "@/lib/http";
import {
  compareDvlaWithCatalog,
  findCatalogMatches,
  normaliseDvlaVehicle
} from "@/lib/dvla";

const DVLA_URL =
  "https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles";
const REQUEST_TIMEOUT_MS = 8000;

type LookupInput = {
  registration?: string | null;
  vehicleId?: string | null;
  model?: string | null;
  trim?: string | null;
};

// Preferred: registrations travel in the body so they stay out of URLs,
// browser history and routine request logs.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as LookupInput | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Send a JSON body with a registration." }, { status: 400 });
  }
  return lookup(request, body);
}

/** @deprecated Use POST; kept so existing links and API examples still work. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const response = await lookup(request, {
    registration: params.get("registration"),
    vehicleId: params.get("vehicleId"),
    model: params.get("model"),
    trim: params.get("trim"),
  });
  response.headers.set("Deprecation", "true");
  return response;
}

async function lookup(request: NextRequest, input: LookupInput) {
  const limit = checkRateLimit(clientKey(request, "dvla"), 10, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many registration lookups. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const registration = String(input.registration ?? "")
    .replace(/\s+/g, "")
    .toUpperCase();
  const apiKey =
    process.env.DVLA_API_KEY ?? process.env.VEHICLE_ENQUIRY_API_KEY ?? "";
  const catalogVehicleId = input.vehicleId ?? null;
  const modelHint = input.model?.slice(0, 80);
  const trimHint = input.trim?.slice(0, 80);
  const catalogVehicle = dataset.vehicles.find(
    (vehicle) => vehicle.id === catalogVehicleId
  );

  if (!registration) {
    return NextResponse.json(
      { error: "registration is required" },
      { status: 400 }
    );
  }

  if (!/^[A-Z0-9]{2,8}$/.test(registration)) {
    return NextResponse.json(
      { error: "registration must be a valid UK registration-like value" },
      { status: 400 }
    );
  }

  if (!apiKey) {
    return NextResponse.json(
      {
        error: "DVLA_API_KEY is not configured",
        next_step:
          "Add DVLA_API_KEY to the deployment environment to enable live UK registration import."
      },
      { status: 503 }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;

  try {
    response = await fetch(DVLA_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey
      },
      body: JSON.stringify({ registrationNumber: registration }),
      cache: "no-store",
      signal: controller.signal
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error && error.name === "AbortError"
            ? "DVLA request timed out"
            : "DVLA request failed"
      },
      { status: upstreamUnavailableStatus(error) }
    );
  } finally {
    clearTimeout(timeout);
  }

  const payload = await response.json().catch(() => ({
    error: "DVLA returned a non-JSON response"
  }));
  if (!response.ok) {
    const safeStatus = response.status === 404 ? 404 : 502;
    return NextResponse.json(
      {
        error:
          response.status === 404
            ? "Registration was not found in DVLA Vehicle Enquiry."
            : "DVLA upstream lookup rejected or failed.",
      },
      { status: safeStatus }
    );
  }
  const vehicle = normaliseDvlaVehicle(payload);

  return NextResponse.json({
    imported_at: new Date().toISOString(),
    vehicle,
    provenance: compareDvlaWithCatalog(vehicle, catalogVehicle),
    matches: findCatalogMatches(
      vehicle,
      dataset.vehicles,
      {
        model: modelHint ?? catalogVehicle?.model,
        trim: trimHint ?? catalogVehicle?.trim
      },
      5
    )
  });
}

function upstreamUnavailableStatus(error: unknown): number {
  return error instanceof Error && error.name === "AbortError" ? 504 : 502;
}
