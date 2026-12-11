// Error contract shared by every Edge Function: { code, message }.
// `code` is an i18n key the app translates (messages/{en,es}.json).
// `message` is a short, generic English fallback. Never put internal details,
// SQL errors, user content or secrets in either field.

export const ERROR_CODES = {
  "errors.method_not_allowed": { status: 405, message: "Method not allowed." },
  "errors.origin_not_allowed": { status: 403, message: "Origin not allowed." },
  "errors.payload_too_large": { status: 413, message: "Request is too large." },
  "errors.invalid_json": { status: 400, message: "Request body is not valid JSON." },
  "errors.validation": { status: 422, message: "Some fields are not valid." },
  "errors.unauthorized": { status: 401, message: "Sign in to continue." },
  "errors.github_required": { status: 403, message: "Sign in with GitHub to continue." },
  "errors.not_found": { status: 404, message: "Not found." },
  "errors.rate_limited": { status: 429, message: "Too many requests. Try again later." },
  "errors.content_rejected": {
    status: 422,
    message: "This message can't be published. Please keep it kind.",
  },
  "errors.too_many_links": { status: 422, message: "Only one link is allowed." },
  "errors.internal": { status: 500, message: "Something went wrong. Please try again." },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export class HttpError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** Optional field paths for validation errors (no values). */
  readonly fields?: string[];

  constructor(code: ErrorCode, fields?: string[]) {
    super(code);
    this.code = code;
    this.status = ERROR_CODES[code].status;
    this.fields = fields;
  }
}

export function errorBody(code: ErrorCode, fields?: string[]) {
  const body: { code: ErrorCode; message: string; fields?: string[] } = {
    code,
    message: ERROR_CODES[code].message,
  };
  if (fields && fields.length > 0) body.fields = fields;
  return body;
}

/** Maps a Postgres error raised by the DB triggers/RPCs to an HttpError. */
export function fromPostgrestError(err: { message?: string; code?: string } | null): HttpError {
  if (err?.message === "rate_limited") return new HttpError("errors.rate_limited");
  return new HttpError("errors.internal");
}
