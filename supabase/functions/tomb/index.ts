// POST   /functions/v1/tomb          create a tomb (any session, incl. anonymous)
// DELETE /functions/v1/tomb?id=<uuid> delete own tomb (GitHub session only)
import { serve, json, readJson } from "../_shared/http.ts";
import { HttpError, fromPostgrestError } from "../_shared/errors.ts";
import { issuePaths, tombCreateSchema, uuidSchema } from "../_shared/schemas.ts";
import { isBlocked } from "../_shared/filter.ts";
import { requireCaller, requireCallerWithGithub } from "../_shared/auth.ts";
import { admin, deleteShareCards } from "../_shared/supabase-admin.ts";
import { embed, embeddingText, toVectorLiteral } from "../_shared/embeddings.ts";
import type { CardTomb } from "../_shared/tomb-types.ts";

const METHODS = "POST, DELETE";
const MAX_BODY = 8 * 1024;
const MAX_PER_HOUR = 3;
const SLUG_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-";

function nanoid(size = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  let id = "";
  for (const b of bytes) id += SLUG_ALPHABET[b & 63]; // 64-char alphabet: unbiased
  return id;
}

async function create(req: Request): Promise<Response> {
  const [caller, raw] = await Promise.all([requireCallerWithGithub(req), readJson(req, MAX_BODY)]);

  const parsed = tombCreateSchema.safeParse(raw);
  if (!parsed.success) throw new HttpError("errors.validation", issuePaths(parsed.error));
  const input = parsed.data;

  if (isBlocked(input.project_name, input.description, input.death_note, input.memorable, input.github_username)) {
    throw new HttpError("errors.content_rejected");
  }

  const db = admin();
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  // Rate limit before calling Gemini so rejected callers cost nothing.
  // The DB trigger enforces the same limit atomically on insert.
  const { count, error: countError } = await db
    .from("tombs")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", caller.id)
    .gte("created_at", since);
  if (countError) throw new HttpError("errors.internal");
  if ((count ?? 0) >= MAX_PER_HOUR) throw new HttpError("errors.rate_limited");

  const embedding = await embed(embeddingText(input));

  const githubVerified = caller.githubUserName !== null &&
    caller.githubUserName.toLowerCase() === input.github_username.toLowerCase();

  const row = {
    owner_id: caller.id,
    project_name: input.project_name,
    description: input.description ?? null,
    github_username: input.github_username,
    github_verified: githubVerified,
    repo_url: input.repo_url ?? null,
    live_url: input.live_url ?? null,
    design: input.design,
    palette: input.palette,
    locale: input.locale,
    death_cause: input.death_cause,
    death_note: input.death_note ?? null,
    memorable: input.memorable ?? null,
    embedding: embedding ? toVectorLiteral(embedding) : null,
  };

  let inserted: CardTomb | null = null;
  for (let attempt = 0; attempt < 3 && !inserted; attempt++) {
    const { data, error } = await db
      .from("tombs")
      .insert({ ...row, slug: nanoid() })
      .select(
        "id, slug, project_name, description, memorable, github_username, github_verified, design, palette, created_at",
      )
      .single();
    if (!error) inserted = data as CardTomb;
    else if (error.code !== "23505") throw fromPostgrestError(error); // retry only slug collisions
  }
  if (!inserted) throw new HttpError("errors.internal");

  const created = inserted;
  return json(req, METHODS, 201, {
    id: created.id,
    slug: created.slug,
    github_verified: created.github_verified,
    moderation_status: "pending",
  });
}

async function remove(req: Request): Promise<Response> {
  const caller = await requireCaller(req);
  if (caller.isAnonymous) throw new HttpError("errors.github_required");

  const idParam = new URL(req.url).searchParams.get("id");
  const id = uuidSchema.safeParse(idParam);
  if (!id.success) throw new HttpError("errors.validation", ["id"]);

  const db = admin();
  const { data: ownedTomb, error: ownerError } = await db
    .from("tombs")
    .select("id")
    .eq("id", id.data)
    .eq("owner_id", caller.id)
    .maybeSingle();
  if (ownerError) throw new HttpError("errors.internal");
  if (!ownedTomb) throw new HttpError("errors.not_found");

  if (!await deleteShareCards(id.data)) throw new HttpError("errors.internal");

  const { data, error } = await db
    .from("tombs")
    .delete()
    .eq("id", id.data)
    .eq("owner_id", caller.id)
    .select("id");
  if (error) throw new HttpError("errors.internal");
  if (!data || data.length === 0) throw new HttpError("errors.not_found");

  return json(req, METHODS, 200, { deleted: true, id: id.data });
}

serve("tomb", ["POST", "DELETE"], (req) => (req.method === "POST" ? create(req) : remove(req)));
