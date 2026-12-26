import { NextRequest, NextResponse } from "next/server";
import { errorResponse, parseJsonBody } from "@/lib/http/errors";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { suggestVibes } from "@/lib/playlist/service";
import { vibeSuggestRequestSchema } from "@/lib/validation/playlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, {
      namespace: "vibes:suggest",
      limit: 20,
      windowMs: 60_000,
    });

    const input = await parseJsonBody(request, vibeSuggestRequestSchema);
    const result = await suggestVibes(input);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
