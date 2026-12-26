import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import type { ApiErrorResponse, ErrorCode } from "@/lib/types/playlist";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly headers?: Record<string, string>;

  constructor(params: {
    code: ErrorCode;
    status: number;
    message: string;
    details?: unknown;
    headers?: Record<string, string>;
  }) {
    super(params.message);
    this.name = "AppError";
    this.code = params.code;
    this.status = params.status;
    this.details = params.details;
    this.headers = params.headers;
  }
}

export function validationError(message: string, details?: unknown): AppError {
  return new AppError({
    code: "VALIDATION_ERROR",
    status: 400,
    message,
    details,
  });
}

export function rateLimitError(
  message = "Too many requests. Please wait a moment and try again.",
  retryAfterSeconds?: number
): AppError {
  return new AppError({
    code: "RATE_LIMITED",
    status: 429,
    message,
    details: retryAfterSeconds ? { retryAfterSeconds } : undefined,
    headers: retryAfterSeconds
      ? { "Retry-After": String(retryAfterSeconds) }
      : undefined,
  });
}

export function aiUpstreamError(
  message = "AI music curation service is temporarily unavailable.",
  details?: unknown
): AppError {
  return new AppError({
    code: "AI_UPSTREAM_ERROR",
    status: 502,
    message,
    details,
  });
}

export function aiTimeoutError(
  message = "AI music curation timed out. Please try again.",
  details?: unknown
): AppError {
  return new AppError({
    code: "AI_UPSTREAM_ERROR",
    status: 504,
    message,
    details,
  });
}

export function internalError(
  message = "An unexpected server error occurred."
): AppError {
  return new AppError({
    code: "INTERNAL_ERROR",
    status: 500,
    message,
  });
}

export function formatZodError(error: ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "root",
    message: issue.message,
  }));
}

export function errorResponse(error: unknown): NextResponse<ApiErrorResponse> {
  if (error instanceof AppError) {
    const body: ApiErrorResponse = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    };
    return NextResponse.json(body, {
      status: error.status,
      headers: error.headers,
    });
  }

  if (error instanceof ZodError) {
    const issues = formatZodError(error);
    const body: ApiErrorResponse = {
      error: {
        code: "VALIDATION_ERROR",
        message: issues[0]?.message ?? "Request validation failed.",
        details: { issues },
      },
    };
    return NextResponse.json(body, { status: 400 });
  }

  if (error instanceof SyntaxError) {
    const body: ApiErrorResponse = {
      error: {
        code: "VALIDATION_ERROR",
        message: "Request body must be valid JSON.",
      },
    };
    return NextResponse.json(body, { status: 400 });
  }

  console.error("[doktormusik] Unexpected API error:", error);
  const body: ApiErrorResponse = {
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected server error occurred.",
    },
  };
  return NextResponse.json(body, { status: 500 });
}

export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw validationError("Request body must be valid JSON.");
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = formatZodError(parsed.error);
    throw validationError(issues[0]?.message ?? "Invalid request payload.", {
      issues,
    });
  }
  return parsed.data;
}
