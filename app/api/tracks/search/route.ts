import { NextRequest, NextResponse } from "next/server";
import { errorResponse, formatZodError, validationError } from "@/lib/http/errors";
import { searchTracks } from "@/lib/playlist/service";
import { trackSearchQuerySchema } from "@/lib/validation/playlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const parsed = trackSearchQuerySchema.safeParse({
      q: searchParams.get("q") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    });

    if (!parsed.success) {
      const issues = formatZodError(parsed.error);
      throw validationError(issues[0]?.message ?? "Invalid search query.", {
        issues,
      });
    }

    const result = await searchTracks(parsed.data.q, parsed.data.limit);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
