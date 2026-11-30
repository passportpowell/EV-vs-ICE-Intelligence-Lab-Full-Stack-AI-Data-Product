import { NextResponse } from "next/server";

import {
  classifyConnectorImage,
  classifySampleByName,
  InvalidConnectorImageError,
  MAX_PNG_BYTES,
} from "@/lib/connector-classifier";
import {
  BodyTooLargeError,
  checkRateLimit,
  clientKey,
  readBodyWithLimit,
} from "@/lib/http";

export const dynamic = "force-dynamic";
// onnxruntime-node is a native binding — must run on Node, not Edge.
export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sample = url.searchParams.get("sample");
  if (!sample) {
    return NextResponse.json(
      {
        error:
          "Provide ?sample=<filename without extension>, or POST a PNG body.",
        available_samples_path: "/images/cv/samples/",
      },
      { status: 400 }
    );
  }

  try {
    const prediction = await classifySampleByName(sample);
    return NextResponse.json(prediction, {
      headers: {
        "Cache-Control": "s-maxage=600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    if (err instanceof InvalidConnectorImageError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Connector classification unavailable." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const limit = checkRateLimit(clientKey(request, "cv"), 20, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many classification requests. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("image/png")) {
    return NextResponse.json(
      {
        error:
          "POST a PNG image with Content-Type: image/png. The CNN was trained on 64x64 RGB inputs.",
      },
      { status: 415 }
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_PNG_BYTES) {
      return NextResponse.json(
        { error: `PNG exceeds ${MAX_PNG_BYTES / (1024 * 1024)} MB upload limit.` },
        { status: 413 }
      );
    }
  }

  try {
    const buffer = await readBodyWithLimit(request, MAX_PNG_BYTES);
    const prediction = await classifyConnectorImage(buffer);
    return NextResponse.json(prediction);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return NextResponse.json(
        { error: `PNG exceeds ${MAX_PNG_BYTES / (1024 * 1024)} MB upload limit.` },
        { status: 413 }
      );
    }
    if (err instanceof InvalidConnectorImageError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Connector classification failed." },
      { status: 500 }
    );
  }
}
