import type { PublicTomb } from '@/lib/supabase/queries';

export type GardenTomb = Pick<
  PublicTomb,
  | 'id'
  | 'slug'
  | 'project_name'
  | 'description'
  | 'memorable'
  | 'design'
  | 'palette'
  | 'locale'
  | 'candle_count'
  | 'flower_count'
  | 'created_at'
> & {
  plot_x: number;
  plot_z: number;
  rotation: number;
};
