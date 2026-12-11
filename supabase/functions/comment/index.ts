// POST /functions/v1/comment  leave an encouragement message (permanent account).
import { json, readJson, serve } from "../_shared/http.ts";
import { fromPostgrestError, HttpError } from "../_shared/errors.ts";
import { commentCreateSchema, issuePaths } from "../_shared/schemas.ts";
import { isBlocked } from "../_shared/filter.ts";
import { countLinks } from "../_shared/urls.ts";
import { requireCaller } from "../_shared/auth.ts";
import { admin } from "../_shared/supabase-admin.ts";

const METHODS = "POST";
const MAX_BODY = 4 * 1024;
const MAX_PER_WINDOW = 10;
const WINDOW_MS = 10 * 60 * 1000;

serve("comment", ["POST"], async (req) => {
  const [caller, raw] = await Promise.all([requireCaller(req), readJson(req, MAX_BODY)]);
  if (caller.isAnonymous) throw new HttpError("errors.unauthorized");

  const parsed = commentCreateSchema.safeParse(raw);
  if (!parsed.success) throw new HttpError("errors.validation", issuePaths(parsed.error));
  const input = parsed.data;

  if (isBlocked(input.body, input.display_name)) throw new HttpError("errors.content_rejected");
  if (input.display_name && countLinks(input.display_name) > 0) throw new HttpError("errors.too_many_links");
  if (countLinks(input.body) > 1) throw new HttpError("errors.too_many_links");

  const db = admin();
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const [tomb, recent] = await Promise.all([
    db.from("tombs").select("id").eq("id", input.tomb_id).neq("moderation_status", "hidden").maybeSingle(),
    db.from("comments").select("id", { count: "exact", head: true }).eq("author_id", caller.id).gte(
      "created_at",
      since,
    ),
  ]);
  if (tomb.error || recent.error) throw new HttpError("errors.internal");
  if (!tomb.data) throw new HttpError("errors.not_found");
  if ((recent.count ?? 0) >= MAX_PER_WINDOW) throw new HttpError("errors.rate_limited");

  const { data, error } = await db
    .from("comments")
    .insert({
      tomb_id: input.tomb_id,
      author_id: caller.id,
      display_name: input.display_name ?? null,
      body: input.body,
      encouragement: input.encouragement ?? null,
      locale: input.locale,
    })
    .select("id, tomb_id, display_name, body, encouragement, locale, moderation_status, created_at")
    .single();
  if (error) throw fromPostgrestError(error);

  return json(req, METHODS, 201, data);
});
