// Service-role client. SERVER ONLY: never import from app code.
// One client per isolate (reused across requests).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function supabaseUrl(): string {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("missing_env");
  return url.replace(/\/+$/, "");
}

export function admin(): SupabaseClient {
  if (client) return client;
  // New projects inject named secret keys as JSON; legacy projects inject the
  // service-role key directly. Prefer the default named secret when present.
  let key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!key) {
    const namedKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (namedKeys) {
      try {
        const parsed: unknown = JSON.parse(namedKeys);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const defaultKey = (parsed as Record<string, unknown>).default;
          if (typeof defaultKey === "string" && defaultKey.length > 0) key = defaultKey;
        }
      } catch {
        // Treat malformed or missing secret configuration like any absent key.
      }
    }
  }
  if (!key) throw new Error("missing_env");
  client = createClient(supabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-client-info": "aquiyace-edge" } },
  });
  return client;
}

export const SHARE_BUCKET = "share-cards";

/** Every share-card object a tomb can have. */
export function shareCardPaths(tombId: string): string[] {
  const out: string[] = [];
  for (const kind of ["story", "og"]) {
    for (const locale of ["en", "es"]) out.push(`${tombId}/${kind}-${locale}.png`);
  }
  return out;
}

export async function deleteShareCards(tombId: string): Promise<boolean> {
  const { error } = await admin().storage.from(SHARE_BUCKET).remove(shareCardPaths(tombId));
  if (error) {
    console.error("[storage] remove failed");
    return false;
  }
  return true;
}
