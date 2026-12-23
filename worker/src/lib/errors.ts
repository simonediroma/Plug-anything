export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type ErrorShape = "ard";
// ARD v1.0 Appendix B codes, by HTTP status.
const ARD_CODES: Record<number, string> = { 401: "UNAUTHENTICATED", 404: "NOT_FOUND", 429: "RATE_LIMIT_EXCEEDED", 500: "INTERNAL_ERROR", 501: "NOT_IMPLEMENTED" };

// `shape` adds the members a route's own standard requires next to ours (CR-10: ARD wants `errorCode` and `message`).
export function errorResponse(code: string, message: string, status: number, shape?: ErrorShape): Response {
  const extra = shape === "ard" ? { errorCode: ARD_CODES[status] ?? "INVALID_ARGUMENT", message } : {};
  return Response.json({ error: { code, message }, ...extra }, { status });
}
