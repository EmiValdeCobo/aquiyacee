import { describe, expect, it } from 'vitest';
import en from '../messages/en.json';
import es from '../messages/es.json';

function keys(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object') return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    keys(v, prefix ? `${prefix}.${k}` : k),
  );
}

describe('messages', () => {
  it('en and es have exactly the same keys', () => {
    expect(keys(es).sort()).toEqual(keys(en).sort());
  });

  it('no message is empty', () => {
    for (const dict of [en, es]) {
      const flat = keys(dict);
      for (const path of flat) {
        const value = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], dict);
        expect(typeof value === 'string' && value.trim().length > 0, path).toBe(true);
      }
    }
  });
});
