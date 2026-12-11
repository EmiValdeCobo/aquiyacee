export type GardenPosition = { x: number; z: number };
export type GardenEventKind = 'ghost' | 'fireflies' | 'mist' | 'message';

export type GardenEventZone = GardenPosition & {
  id: string;
  room_slug: string;
  shape: 'circle' | 'rect';
  radius: number | null;
  half_width: number | null;
  half_depth: number | null;
  chance_per_20m: number;
  cooldown_seconds: number;
};

export type GardenEventDefinition = {
  id: string;
  zone_id: string;
  kind: GardenEventKind;
  weight: number;
  title_en: string;
  title_es: string;
  body_en: string;
  body_es: string;
  sprite_asset: string | null;
  duration_seconds: number;
};

export type GardenEncounter = {
  zone: GardenEventZone;
  event: GardenEventDefinition;
  position: GardenPosition;
};

export type EncounterState = {
  position: GardenPosition | null;
  nextEncounterAtMs: number;
  zoneReadyAtMs: ReadonlyMap<string, number>;
  previousEventId: string | null;
};

type EncounterStep = {
  position: GardenPosition;
  nowMs: number;
  zones: readonly GardenEventZone[];
  definitions: readonly GardenEventDefinition[];
  random?: () => number;
};

const REFERENCE_DISTANCE = 20;
const MIN_ENCOUNTER_GAP_MS = 20_000;

export function createEncounterState(): EncounterState {
  return {
    position: null,
    nextEncounterAtMs: 0,
    zoneReadyAtMs: new Map(),
    previousEventId: null,
  };
}

export function chanceOverDistance(chance: number, distance: number): number {
  if (distance <= 0 || chance <= 0) return 0;
  if (chance >= 1) return 1;
  return -Math.expm1(Math.log1p(-chance) * distance / REFERENCE_DISTANCE);
}

// Find the fraction of the segment inside a trigger volume, including when a
// short sample crosses one of its edges. Tangent contact contributes no distance.
function zoneInterval(zone: GardenEventZone, start: GardenPosition, end: GardenPosition) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  let entry = 0;
  let exit = 1;

  if (zone.shape === 'circle') {
    if (!zone.radius) return null;
    const x = start.x - zone.x;
    const z = start.z - zone.z;
    const lengthSquared = dx * dx + dz * dz;
    const projection = x * dx + z * dz;
    const discriminant = projection * projection
      - lengthSquared * (x * x + z * z - zone.radius * zone.radius);
    if (discriminant <= 0) return null;
    const root = Math.sqrt(discriminant);
    entry = Math.max(entry, (-projection - root) / lengthSquared);
    exit = Math.min(exit, (-projection + root) / lengthSquared);
  } else {
    if (!zone.half_width || !zone.half_depth) return null;
    const slabs = [
      { origin: start.x - zone.x, delta: dx, radius: zone.half_width },
      { origin: start.z - zone.z, delta: dz, radius: zone.half_depth },
    ];
    for (const { origin, delta, radius } of slabs) {
      if (delta === 0) {
        if (Math.abs(origin) > radius) return null;
        continue;
      }
      const a = (-radius - origin) / delta;
      const b = (radius - origin) / delta;
      entry = Math.max(entry, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
  }

  return exit > entry ? { entry, exit } : null;
}

function pickWeighted(events: readonly GardenEventDefinition[], random: () => number) {
  const last = events.at(-1);
  if (!last) return null;
  const total = events.reduce((sum, event) => sum + event.weight, 0);
  let roll = random() * total;
  for (const event of events) {
    roll -= event.weight;
    if (roll < 0) return event;
  }
  return last;
}

// Feed positions from committed movement in one room, after resolving
// collisions. Use a new state on spawn, room switch, or teleport.
export function advanceEncounter(
  state: EncounterState,
  { position, nowMs, zones, definitions, random = Math.random }: EncounterStep,
): { state: EncounterState; encounter: GardenEncounter | null } {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.z) || !Number.isFinite(nowMs)) {
    return { state, encounter: null };
  }

  const next = { ...state, position: { ...position } };
  const start = state.position;
  if (!start || nowMs < state.nextEncounterAtMs) return { state: next, encounter: null };
  const distance = Math.hypot(position.x - start.x, position.z - start.z);
  if (!distance) return { state: next, encounter: null };

  for (const zone of zones) {
    if (nowMs < (state.zoneReadyAtMs.get(zone.id) ?? 0)) continue;
    const interval = zoneInterval(zone, start, position);
    if (!interval) continue;
    const chance = chanceOverDistance(zone.chance_per_20m, (interval.exit - interval.entry) * distance);
    if (random() >= chance) continue;

    const events = definitions.filter((event) => event.zone_id === zone.id && event.weight > 0);
    const alternatives = events.filter((event) => event.id !== state.previousEventId);
    const event = pickWeighted(alternatives.length ? alternatives : events, random);
    if (!event) continue;

    const zoneReadyAtMs = new Map(state.zoneReadyAtMs);
    zoneReadyAtMs.set(zone.id, nowMs + zone.cooldown_seconds * 1000);
    const offset = interval.exit;
    return {
      state: {
        ...next,
        zoneReadyAtMs,
        previousEventId: event.id,
        nextEncounterAtMs: nowMs + Math.max(MIN_ENCOUNTER_GAP_MS, event.duration_seconds * 1000),
      },
      encounter: {
        zone,
        event,
        position: {
          x: start.x + (position.x - start.x) * offset,
          z: start.z + (position.z - start.z) * offset,
        },
      },
    };
  }

  return { state: next, encounter: null };
}
