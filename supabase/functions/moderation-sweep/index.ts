// POST /functions/v1/moderation-sweep  (Supabase Cron only, header x-cron-secret)
//
// Classifier: Gemini REST generateContent with a strict responseSchema.
// The PLAN calls for an @google/adk LlmAgent; ADK's TypeScript package targets
// Node and could not be verified on the Deno edge runtime, so this implements
// the same contract (no tools, delimited JSON data, strict output schema, code
// applies thresholds). Swapping in ADK only requires replacing `classify()`.
import { json, serve } from "../_shared/http.ts";
import { HttpError } from "../_shared/errors.ts";
import { admin, deleteShareCards } from "../_shared/supabase-admin.ts";
import { embed, embeddingText, toVectorLiteral } from "../_shared/embeddings.ts";
import {
  applyThresholds,
  buildUserPrompt,
  type Classification,
  type ModerationItem,
  RESPONSE_SCHEMA,
  safeEqual,
  SYSTEM_INSTRUCTION,
  validateBatchOutput,
} from "../_shared/moderation.ts";

const METHODS = "POST";
const BATCH_SIZE = 25;
const CLAIM_LIMIT = 200;
const EMBED_FILL_LIMIT = 50;
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

function model(): string {
  return Deno.env.get("MODERATION_MODEL") ?? "gemini-2.5-flash";
}

async function classify(batch: ModerationItem[]): Promise<Classification[] | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  const nonce = crypto.randomUUID();
  try {
    const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model())}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION.replaceAll("{nonce}", nonce) }] },
        contents: [{ role: "user", parts: [{ text: buildUserPrompt(batch, nonce) }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      console.error("[moderation] model http", res.status);
      await res.body?.cancel();
      return null;
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string") return null;
    return validateBatchOutput(JSON.parse(text), batch);
  } catch {
    console.error("[moderation] model call failed");
    return null;
  }
}

async function fillEmbeddings(): Promise<number> {
  const db = admin();
  const { data, error } = await db
    .from("tombs")
    .select("id, project_name, description")
    .is("embedding", null)
    .neq("moderation_status", "hidden")
    .order("created_at", { ascending: true })
    .limit(EMBED_FILL_LIMIT);
  if (error || !data) return 0;
  let filled = 0;
  // Small concurrency to respect Gemini rate limits.
  for (let i = 0; i < data.length; i += 5) {
    const chunk = data.slice(i, i + 5);
    const done = await Promise.all(chunk.map(async (t) => {
      const v = await embed(embeddingText(t));
      if (!v) return 0;
      const { error: e } = await db.from("tombs").update({ embedding: toVectorLiteral(v) }).eq("id", t.id);
      return e ? 0 : 1;
    }));
    filled += done.reduce((a: number, b: number) => a + b, 0);
  }
  return filled;
}

serve("moderation-sweep", ["POST"], async (req) => {
  const expected = Deno.env.get("MODERATION_CRON_SECRET") ?? "";
  const given = req.headers.get("x-cron-secret") ?? "";
  // Always compare (constant time) even when the secret is unset.
  const ok = await safeEqual(given, expected);
  if (!ok || expected.length < 16) throw new HttpError("errors.unauthorized");

  const db = admin();
  const { data: claimed, error } = await db.rpc("claim_moderation_batch", { p_limit: CLAIM_LIMIT });
  if (error) throw new HttpError("errors.internal");
  const items = (claimed ?? []) as ModerationItem[];

  const batches: ModerationItem[][] = [];
  for (let i = 0; i < items.length; i += BATCH_SIZE) batches.push(items.slice(i, i + BATCH_SIZE));

  const stats = { claimed: items.length, approved: 0, flagged: 0, hidden: 0, failed_batches: 0, skipped: 0 };
  const m = model();

  // Batches run with limited parallelism.
  for (let i = 0; i < batches.length; i += 2) {
    await Promise.all(batches.slice(i, i + 2).map(async (batch) => {
      const results = await classify(batch);
      if (!results) {
        // Discard the whole batch: lease expires, attempts already counted;
        // claim_moderation_batch flags items on the 3rd failure.
        stats.failed_batches++;
        return;
      }
      await Promise.all(results.map(async (r) => {
        const status = applyThresholds(r);
        const { data: applied, error: e } = await db.rpc("apply_moderation_decision", {
          p_target: r.type,
          p_id: r.id,
          p_decision: status,
          p_category: r.category,
          p_confidence: r.confidence,
          p_reason: r.reason.slice(0, 300),
          p_model: m.slice(0, 60),
        });
        if (e || applied !== true) {
          stats.skipped++;
          return;
        }
        stats[status]++;
        if (status === "hidden" && r.type === "tomb") await deleteShareCards(r.id);
      }));
    }));
  }

  const embeddings_filled = await fillEmbeddings();
  return json(req, METHODS, 200, { ...stats, embeddings_filled });
});
