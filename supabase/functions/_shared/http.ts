// Request/response helpers: method checks, bounded body reads, JSON replies.
import { corsHeaders, originRejected } from "./cors.ts";
import { errorBody, HttpError } from "./errors.ts";

const SECURITY_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function json(req: Request, methods: string, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...SECURITY_HEADERS, ...corsHeaders(req, methods) },
  });
}

/** Reads at most `maxBytes` of the body and parses it as JSON. */
export async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError("errors.payload_too_large");
  if (!req.body) throw new HttpError("errors.invalid_json");

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError("errors.payload_too_large");
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buf));
  } catch {
    throw new HttpError("errors.invalid_json");
  }
}

type Handler = (req: Request) => Promise<Response>;

/**
 * Wraps a handler with: CORS preflight, origin allowlist, method allowlist,
 * and a catch-all that never leaks internals. `name` is only used in logs.
 */
export function serve(name: string, methods: string[], handler: Handler): void {
  const allow = methods.join(", ");
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") {
      if (originRejected(req)) return json(req, allow, 403, errorBody("errors.origin_not_allowed"));
      return new Response(null, { status: 204, headers: corsHeaders(req, allow) });
    }
    if (originRejected(req)) return json(req, allow, 403, errorBody("errors.origin_not_allowed"));
    if (!methods.includes(req.method)) {
      const res = json(req, allow, 405, errorBody("errors.method_not_allowed"));
      res.headers.set("Allow", `${allow}, OPTIONS`);
      return res;
    }
    try {
      return await handler(req);
    } catch (err) {
      if (err instanceof HttpError) return json(req, allow, err.status, errorBody(err.code, err.fields));
      // Log only the error class/name, never request content or secrets.
      console.error(`[${name}] unhandled`, err instanceof Error ? err.name : typeof err);
      return json(req, allow, 500, errorBody("errors.internal"));
    }
  });
}
