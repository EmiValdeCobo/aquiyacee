export const TOMB_DESIGNS = [
  'arch',
  'cross',
  'celtic',
  'old',
  'obelisk',
  'gothic',
  'slab',
] as const;

export type TombDesign = (typeof TOMB_DESIGNS)[number] | 'classic' | 'pixel';
