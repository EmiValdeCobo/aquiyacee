// CORS with an explicit allowlist (never "*").
// ALLOWED_ORIGINS: comma-separated exact origins, e.g.
//   "https://aquiyace.app,https://www.aquiyace.app,http://localhost:3000"

function parseOrigins(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter((s) => /^https?:\/\/[^/\s]+$/.test(s)),
  );
}

let cached: { raw: string | undefined; set: Set<string> } | null = null;

function allowedOrigins(): Set<string> {
  const raw = Deno.env.get("ALLOWED_ORIGINS");
  if (!cached || cached.raw !== raw) cached = { raw, set: parseOrigins(raw) };
  return cached.set;
}

export function isOriginAllowed(origin: string | null): boolean {
  return origin !== null && allowedOrigins().has(origin);
}

export function corsHeaders(req: Request, methods: string): Record<string, string> {
  const origin = req.headers.get("origin");
  const headers: Record<string, string> = { Vary: "Origin" };
  if (isOriginAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin!;
    headers["Access-Control-Allow-Methods"] = `${methods}, OPTIONS`;
    headers["Access-Control-Allow-Headers"] = "authorization, x-client-info, apikey, content-type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

/**
 * Browser requests carry an Origin header; reject the ones not allowlisted.
 * Server-to-server calls (no Origin) are allowed through and rely on auth.
 */
export function originRejected(req: Request): boolean {
  const origin = req.headers.get("origin");
  return origin !== null && !isOriginAllowed(origin);
}
