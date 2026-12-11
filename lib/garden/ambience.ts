export type GardenPeriod = 'dawn' | 'day' | 'dusk' | 'night';
export type GardenSeason = 'spring' | 'summer' | 'autumn' | 'winter';
export type GardenWeather = 'clear' | 'rain';
export type GardenAmbience = {
  period: GardenPeriod;
  season: GardenSeason;
  weather: GardenWeather;
};

export const GARDEN_TIME_ZONE = 'America/El_Salvador';

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getGardenAmbience(date: Date, roomSlug: string): GardenAmbience {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: GARDEN_TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  const year = part('year');
  const month = part('month') - 1;
  const day = part('day');
  const hour = part('hour');
  const period = hour < 5 || hour >= 20
    ? 'night'
    : hour < 7
      ? 'dawn'
      : hour < 17
        ? 'day'
        : hour < 19
          ? 'dusk'
          : 'night';
  const season: GardenSeason = month <= 1 || month === 11
    ? 'winter'
    : month <= 4
      ? 'spring'
      : month <= 7
        ? 'summer'
        : month <= 10
          ? 'autumn'
          : 'winter';
  const rainChance = { spring: 22, summer: 28, autumn: 18, winter: 14 }[season];
  const weather = stableHash(`${year}-${month + 1}-${day}:${roomSlug}`) % 100 < rainChance ? 'rain' : 'clear';

  return { period, season, weather };
}
