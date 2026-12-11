import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../lib/contrast';

/** Reads the hex tokens declared in :root of app/globals.css (the single source of truth). */
function readTokens(): Record<string, string> {
  const css = readFileSync(join(__dirname, '..', 'app', 'globals.css'), 'utf8');
  const root = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? '';
  const tokens: Record<string, string> = {};
  for (const m of root.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) {
    if (m[1] && m[2]) tokens[m[1]] = m[2];
  }
  return tokens;
}

function readPalette(name: string): Record<string, string> {
  const css = readFileSync(join(__dirname, '..', 'app', 'globals.css'), 'utf8');
  const rule = new RegExp(`\\.palette-${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  const root = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? '';
  const rootTokens = new Map<string, string>();
  for (const match of root.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) {
    if (match[1] && match[2]) rootTokens.set(match[1], match[2]);
  }
  const colors: Record<string, string> = {};
  for (const match of rule.matchAll(/--grave-(stone|engrave|edge)\s*:\s*(#[0-9a-fA-F]{6}|var\(--([\w-]+)\))/g)) {
    const value = match[2]?.startsWith('var(') ? rootTokens.get(match[3] ?? '') : match[2];
    if (match[1] && value) colors[match[1]] = value;
  }
  return colors;
}

const t = readTokens();
const tok = (name: string): string => {
  const v = t[name];
  if (!v) throw new Error(`Missing token --${name} in app/globals.css`);
  return v;
};

describe('contrast helper', () => {
  it('matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 1);
    expect(contrastRatio('#123456', '#123456')).toBe(1);
  });
});

describe('design tokens (DESIGN.md §3)', () => {
  // Panels are near-opaque dark green; approximate with --grass-deep for the check.
  it.each([
    ['text', 'grass-deep'],
    ['muted', 'grass-deep'],
    ['text', 'grass'],
  ])('--%s on --%s is at least 4.5:1', (fg, bg) => {
    expect(contrastRatio(tok(fg), tok(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('engraving on new stone faces is at least 4.5:1', () => {
    for (const stone of ['stone-light', 'stone', 'marble']) {
      expect(contrastRatio(tok('engrave'), tok(stone)), stone).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('primary button text on --candle is at least 4.5:1', () => {
    expect(contrastRatio(tok('on-candle'), tok('candle'))).toBeGreaterThanOrEqual(4.5);
  });

  it('focus ring (--candle) stands out from the grass at 3:1', () => {
    expect(contrastRatio(tok('candle'), tok('grass'))).toBeGreaterThanOrEqual(3);
  });
});

describe('tombstone palettes (agent.md §5.2)', () => {
  it.each(['granite', 'marble', 'sandstone', 'slate', 'moss', 'dusk'])(
    '%s engraving and edge meet contrast requirements',
    (name) => {
      const palette = readPalette(name);
      expect(palette.engrave, `${name} engraving token`).toBeTruthy();
      expect(palette.stone, `${name} stone token`).toBeTruthy();
      expect(palette.edge, `${name} edge token`).toBeTruthy();
      expect(contrastRatio(palette.engrave!, palette.stone!), `${name} engraving on stone`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.edge!, tok('grass')), `${name} edge on grass`).toBeGreaterThanOrEqual(3);
    },
  );
});
