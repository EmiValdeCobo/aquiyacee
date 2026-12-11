export type GardenRoom = {
  slug: string;
  name_en: string;
  name_es: string;
  sort_order: number;
  enabled: boolean;
};

export const DEFAULT_GARDEN_ROOM_SLUG = 'lantern-walk';

export function isGardenRoomSlug(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= 48
    && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value);
}

function isRoom(value: unknown): value is GardenRoom {
  if (!value || typeof value !== 'object') return false;
  const room = value as Record<string, unknown>;
  return isGardenRoomSlug(room.slug)
    && typeof room.name_en === 'string'
    && room.name_en.trim().length > 0
    && typeof room.name_es === 'string'
    && room.name_es.trim().length > 0
    && typeof room.sort_order === 'number'
    && Number.isSafeInteger(room.sort_order)
    && typeof room.enabled === 'boolean';
}

export function parseGardenRooms(value: unknown): GardenRoom[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRoom)
    .filter((room) => room.enabled)
    .sort((left, right) => left.sort_order - right.sort_order || left.slug.localeCompare(right.slug, 'en'));
}
