// Multilingual 768-d embeddings via the Gemini REST API.
// Any failure returns null: the moderation sweep fills missing embeddings.

const DIM = 768;
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export function embeddingText(t: { project_name: string; description?: string | null }): string {
  return t.description ? `${t.project_name}\n${t.description}` : t.project_name;
}

export async function embed(text: string, timeoutMs = 6000): Promise<number[] | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  const model = Deno.env.get("EMBEDDING_MODEL") ?? "gemini-embedding-001";
  try {
    const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:embedContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        content: { parts: [{ text: text.slice(0, 2000) }] },
        taskType: "SEMANTIC_SIMILARITY",
        outputDimensionality: DIM,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.error("[embeddings] http", res.status);
      await res.body?.cancel();
      return null;
    }
    const data = await res.json();
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length !== DIM || !values.every((v) => Number.isFinite(v))) {
      return null;
    }
    // Truncated (MRL) outputs are not unit length: normalize for cosine.
    const norm = Math.sqrt(values.reduce((s: number, v: number) => s + v * v, 0));
    if (!norm) return null;
    return values.map((v: number) => v / norm);
  } catch {
    console.error("[embeddings] request failed");
    return null;
  }
}

/** pgvector/halfvec text literal. */
export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => x.toFixed(6)).join(",")}]`;
}
