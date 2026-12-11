// POST /functions/v1/share-card  { tomb_id, kind: "story"|"og", locale: "en"|"es" }
// Returns { url } of a cached PNG in share-cards/{tomb_id}/{kind}-{locale}.png.
// No user session required (visitors share too); the gateway still requires
// the publishable key. Output is bounded: at most 4 images per tomb.
import { json, readJson, serve } from "../_shared/http.ts";
import { HttpError } from "../_shared/errors.ts";
import { issuePaths, shareCardRequestSchema } from "../_shared/schemas.ts";
import { admin } from "../_shared/supabase-admin.ts";
import { CARD_COLUMNS, ensureCard } from "../_shared/share-card.ts";
import type { CardTomb } from "../_shared/tomb-types.ts";

const METHODS = "POST";

serve("share-card", ["POST"], async (req) => {
  const parsed = shareCardRequestSchema.safeParse(await readJson(req, 1024));
  if (!parsed.success) throw new HttpError("errors.validation", issuePaths(parsed.error));
  const { tomb_id, kind, locale } = parsed.data;

  const { data, error } = await admin()
    .from("tombs")
    .select(CARD_COLUMNS)
    .eq("id", tomb_id)
    .neq("moderation_status", "hidden")
    .maybeSingle();
  if (error) throw new HttpError("errors.internal");
  if (!data) throw new HttpError("errors.not_found");

  const url = await ensureCard(data as unknown as CardTomb, kind, locale);
  return json(req, METHODS, 200, { url, width: kind === "story" ? 1080 : 1200, height: kind === "story" ? 1920 : 630 });
});
