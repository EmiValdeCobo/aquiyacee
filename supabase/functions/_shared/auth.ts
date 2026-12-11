// JWT verification. Uses getClaims (local JWKS verification for asymmetric
// keys, server check otherwise) for the cheap path and getUser only when
// linked identities are needed.
import { admin } from "./supabase-admin.ts";
import { HttpError } from "./errors.ts";

export interface Caller {
  id: string;
  isAnonymous: boolean;
}

export interface CallerWithGithub extends Caller {
  /** GitHub `user_name` of a linked GitHub identity, if any. */
  githubUserName: string | null;
}

function bearer(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4096})$/.exec(h);
  if (!m) throw new HttpError("errors.unauthorized");
  return m[1];
}

export async function requireCaller(req: Request): Promise<Caller> {
  const token = bearer(req);
  const { data, error } = await admin().auth.getClaims(token);
  const claims = data?.claims as Record<string, unknown> | undefined;
  // Reject the anon/service API keys themselves: a real session has a user sub.
  if (error || !claims || typeof claims.sub !== "string" || claims.role !== "authenticated") {
    throw new HttpError("errors.unauthorized");
  }
  return { id: claims.sub, isAnonymous: claims.is_anonymous === true };
}

export async function requireCallerWithGithub(req: Request): Promise<CallerWithGithub> {
  const token = bearer(req);
  const { data, error } = await admin().auth.getUser(token);
  const user = data?.user;
  if (error || !user) throw new HttpError("errors.unauthorized");
  const gh = user.identities?.find((i) => i.provider === "github");
  const name = gh?.identity_data?.user_name;
  return {
    id: user.id,
    isAnonymous: user.is_anonymous === true,
    githubUserName: typeof name === "string" ? name : null,
  };
}
