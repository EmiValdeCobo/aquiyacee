import type { SupabaseClient } from '@supabase/supabase-js';
import { Constants, type Database, type Tables } from '@/lib/database.types';
import { TOMB_DESIGNS, type TombDesign } from '@/lib/tomb-designs';

export const PUBLIC_TOMB_COLUMNS =
  'id, slug, project_name, description, memorable, death_cause, death_note, github_username, github_verified, repo_url, live_url, design, palette, locale, candle_count, flower_count, revival_count, same_idea_count, moderation_status, created_at';

export const PUBLIC_COMMENT_COLUMNS =
  'id, tomb_id, display_name, body, encouragement, locale, moderation_status, created_at';

export type PublicTomb = Omit<
  Pick<
    Tables<'tombs'>,
    | 'id'
    | 'slug'
    | 'project_name'
    | 'description'
    | 'memorable'
    | 'death_cause'
    | 'death_note'
    | 'github_username'
    | 'github_verified'
    | 'repo_url'
    | 'live_url'
    | 'design'
    | 'palette'
    | 'locale'
    | 'candle_count'
    | 'flower_count'
    | 'revival_count'
    | 'same_idea_count'
    | 'moderation_status'
    | 'created_at'
  >,
  'design'
> & { design: TombDesign };

export type PublicComment = Pick<
  Tables<'comments'>,
  | 'id'
  | 'tomb_id'
  | 'display_name'
  | 'body'
  | 'encouragement'
  | 'locale'
  | 'moderation_status'
  | 'created_at'
>;

type MyTombRow = Database['public']['Functions']['my_tombs']['Returns'][number];
export type MyTomb = Omit<MyTombRow, 'design'> & { design: TombDesign };

export type SimilarTomb = {
  slug: string;
  project_name: string;
  design: TombDesign;
  palette: Database['public']['Enums']['tomb_palette'];
};

export type SimilarTombs = { similar_count: number; tombs: SimilarTomb[] };

const designs: readonly string[] = [...TOMB_DESIGNS, 'classic', 'pixel'];
const palettes: readonly string[] = Constants.public.Enums.tomb_palette;

/** Runtime-check the JSONB RPC result; generated PostgREST types expose it as Json. */
export function parseSimilarTombs(value: unknown): SimilarTombs | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result = value as Record<string, unknown>;
  if (!Number.isInteger(result.similar_count) || !Array.isArray(result.tombs)) return null;

  const tombs: SimilarTomb[] = [];
  for (const item of result.tombs) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.slug !== 'string' ||
      typeof candidate.project_name !== 'string' ||
      typeof candidate.design !== 'string' ||
      !designs.includes(candidate.design) ||
      typeof candidate.palette !== 'string' ||
      !palettes.includes(candidate.palette)
    ) {
      return null;
    }
    tombs.push({
      slug: candidate.slug,
      project_name: candidate.project_name,
      design: candidate.design as TombDesign,
      palette: candidate.palette as SimilarTomb['palette'],
    });
  }

  return { similar_count: result.similar_count as number, tombs };
}

export async function readSimilarTombs(
  supabase: SupabaseClient<Database>,
  tombId: string,
): Promise<SimilarTombs | null> {
  const { data, error } = await supabase.rpc('similar_tombs', {
    p_tomb_id: tombId,
    p_limit: 3,
  });
  if (error) throw error;
  return parseSimilarTombs(data);
}
