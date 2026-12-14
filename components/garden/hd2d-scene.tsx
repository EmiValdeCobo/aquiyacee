'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Component, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import * as THREE from 'three';
import type { GardenAmbience } from '@/lib/garden/ambience';
import type { GardenTomb } from './types';
import styles from './hd2d-scene.module.css';

export type ScenePosition = { x: number; z: number };
export type SceneDirection = 'north' | 'north-east' | 'east' | 'south-east' | 'south' | 'south-west' | 'west' | 'north-west';
export type GardenEmote = 'wave' | 'heart' | 'flower' | 'sparkles';
export type SceneVisitor = ScenePosition & {
  visitorId: string;
  direction: SceneDirection;
  tone: number;
  emote: GardenEmote | null;
};
export type SceneEncounter = ScenePosition & {
  kind: 'ghost' | 'fireflies' | 'mist' | 'message' | 'mourner' | 'watcher';
  focus?: ScenePosition;
};
export type HD2DSceneProps = {
  tombs: GardenTomb[];
  roomSlug?: string;
  player: ScenePosition;
  direction?: SceneDirection;
  tone?: number;
  emote?: GardenEmote | null;
  visitors?: SceneVisitor[];
  ambience?: GardenAmbience;
  showAvatar?: boolean;
  paused?: boolean;
  touchDirections?: readonly SceneDirection[];
  selectedId?: string | null;
  encounter?: SceneEncounter | null;
  flowerMomentId?: string | null;
  onMove: (position: ScenePosition, direction: SceneDirection) => void;
  onSelect: (id: string) => void;
  onInteract: (id: string) => void;
  onNearbyChange?: (id: string | null) => void;
  onUnavailable?: () => void;
};

const KEY_DIRECTIONS: Record<string, SceneDirection | undefined> = {
  w: 'north', arrowup: 'north', s: 'south', arrowdown: 'south',
  a: 'west', arrowleft: 'west', d: 'east', arrowright: 'east',
};
const INTERACTION_DISTANCE = 0.79;
const SPRITE_FEET = new THREE.Vector2(0.5, 0);

function noise(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function paint(width: number, height: number, draw: (pen: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('Canvas 2D unavailable');
  pen.imageSmoothingEnabled = false;
  draw(pen);
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function rect(pen: CanvasRenderingContext2D, color: string, x: number, y: number, width: number, height: number) {
  pen.fillStyle = color;
  pen.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
}

function palette(css: CSSStyleDeclaration, name: string) {
  const entries = css.getPropertyValue('--' + name).trim().split(/\s+/);
  return (index = 0) => entries[index] ?? entries[0]!;
}

function turfTexture(css: CSSStyleDeclaration) {
  const grass = palette(css, 'turf');
  const gravel = palette(css, 'trail');
  const random = noise(4329);
  const tex = paint(256, 256, (pen) => {
    // Four plots per texture. Paths run between plots, including the entrance row.
    for (let y = 0; y < 256; y += 2) {
      for (let x = 0; x < 256; x += 2) {
        const edge = Math.sin(x * Math.PI / 64) * 2 + Math.sin(y * Math.PI / 32);
        const path = Math.abs((y % 128) - 32) < 10 + edge ||
          Math.abs((x % 256) - 96) < 8 + Math.cos(y * Math.PI / 64) * 2;
        const patch = Math.sin(x * Math.PI / 64) * Math.cos(y * Math.PI / 32) + random() * 0.48;
        rect(pen, path ? gravel(patch > .55 ? 2 : patch > -.2 ? 1 : 0) : grass(patch > .55 ? 2 : patch > -.28 ? 1 : 0), x, y, 2, 2);
      }
    }
    for (let i = 0; i < 1600; i++) {
      const x = Math.floor(random() * 256);
      const y = Math.floor(random() * 256);
      const onPath = Math.abs((y % 128) - 32) < 12 || Math.abs((x % 256) - 96) < 10;
      if (onPath) {
        rect(pen, gravel(random() > .4 ? 4 : 3), x, y, 1 + random() * 2, 1);
      } else {
        rect(pen, grass(4), x, y, 2, 1);
        rect(pen, grass(random() > .87 ? 5 : 3), x + 1, y - 1, 1, 2);
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  return tex;
}

// Hand-pixelled trees: light from the upper left, four leaf tones with ordered
// dithering between them, a dark rim on the shadow side and wood that shows
// through the gaps. Layers are composed in a grid first, then written once.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function treeTexture(css: CSSStyleDeclaration, variant: number, willow: boolean) {
  const leaf = palette(css, 'woods');
  const bark = palette(css, 'bark');
  const petal = palette(css, 'blossom');
  const random = noise(173 + variant * 273 + (willow ? 911 : 0));
  const W = 80, H = 96;
  // Per pixel: colour plus what painted it, so later layers can sit behind.
  const color: (string | undefined)[] = new Array(W * H);
  const kind = new Uint8Array(W * H); // 0 empty, 1 leaves, 2 pocket, 3 wood, 4 strand
  const inside = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H;
  const get = (x: number, y: number) => inside(x, y) ? kind[y * W + x]! : 0;
  const put = (x: number, y: number, c: string, k: number, behind = false) => {
    x = Math.round(x); y = Math.round(y);
    if (!inside(x, y)) return;
    const i = y * W + x;
    if (behind && kind[i] !== 0 && kind[i] !== 2) return;
    color[i] = c; kind[i] = k;
  };
  const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)]! + .5) / 16 - .5;
  // Value 0..1 to one of four leaf tones; the dither spreads each step over a few pixels.
  const tone = (value: number, x: number, y: number, spread = .7) =>
    Math.max(0, Math.min(3, Math.floor(value * 4 + dither(x, y) * spread)));
  const leafTone = (t: number) => leaf(t + 1);

  // Crown made of bumpy clumps, painted back to front so lower ones overlap.
  const crown = (clumps: { x: number; y: number; r: number; phase: number }[], cx: number, cy: number, rx: number, ry: number) => {
    clumps.sort((a, b) => a.y - b.y);
    for (const clump of clumps) {
      for (let y = Math.floor(clump.y - clump.r - 2); y <= clump.y + clump.r + 2; y++) {
        for (let x = Math.floor(clump.x - clump.r - 2); x <= clump.x + clump.r + 2; x++) {
          const dx = x + .5 - clump.x, dy = y + .5 - clump.y;
          const angle = Math.atan2(dy, dx);
          const edge = clump.r * (1 + .1 * Math.sin(angle * 5 + clump.phase) + .06 * Math.sin(angle * 9 + clump.phase * 2));
          const d = Math.hypot(dx, dy);
          if (d > edge) continue;
          const nx = dx / edge, ny = dy / edge;
          // Local light on the clump plus the whole crown's light, both from the upper left.
          const local = -(nx * .62 + ny * .78);
          const gx = (x - cx) / rx, gy = (y - cy) / ry;
          const global = -(gx * .55 + gy * .8);
          let value = .5 + local * .36 + global * .28;
          // A thin shadow where this clump's underside meets the one behind it.
          if (d > edge - 1.6 && ny > .25) value -= .28;
          put(x, y, leafTone(tone(value, x, y)), 1);
        }
      }
    }
  };

  const ring = (cx: number, cy: number, rx: number, ry: number, count: number, rMin: number, rMax: number) => {
    const clumps: { x: number; y: number; r: number; phase: number }[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + random() * .5;
      const reach = .55 + random() * .3;
      clumps.push({ x: cx + Math.cos(a) * rx * reach, y: cy + Math.sin(a) * ry * reach, r: rMin + random() * (rMax - rMin), phase: random() * 6 });
    }
    for (let i = 0; i < 4; i++) {
      clumps.push({ x: cx + (random() - .5) * rx * .6, y: cy + (random() - .6) * ry * .6, r: rMax - 1 + random() * 2, phase: random() * 6 });
    }
    return clumps;
  };

  // Rim on the shadow side: leaf pixels with open air to the right or below.
  const rim = () => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = get(x, y);
        if (k !== 1 && k !== 4) continue;
        if (get(x + 1, y) === 0 || get(x, y + 1) === 0 || get(x + 1, y + 1) === 0) color[y * W + x] = leaf(0);
      }
    }
  };

  // Wood: a trunk with root flare and bark streaks, lit from the left.
  const trunk = (top: number, half: number) => {
    for (let y = top; y < H; y++) {
      const flare = y > 87 ? Math.pow(y - 87, 1.4) * .42 : 0;
      const w = half + flare + (y < top + 6 ? -1 : 0);
      const left = Math.round(40 - w), right = Math.round(40 + w * .9);
      for (let x = left; x <= right; x++) {
        const u = (x - left) / Math.max(1, right - left);
        let t = u < .22 ? 3 : u < .55 ? 2 : u < .82 ? 1 : 0;
        // Vertical bark furrows, broken every few rows.
        if ((x * 7 + Math.floor(y / 5) * 3) % 5 === 0 && t > 0 && x !== left) t -= 1;
        if (x === right || (y === H - 1 && x > left)) t = 0;
        put(x, y, bark(t), 3, true);
      }
    }
    // Root toes poking into the ground.
    put(40 - half - 7, H - 1, bark(2), 3); put(40 - half - 8, H - 1, bark(1), 3);
    put(40 + half + 7, H - 1, bark(0), 3); put(40 + half + 8, H - 1, bark(0), 3);
  };
  const branch = (x0: number, y0: number, x1: number, y1: number, thick: number) => {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      const w = Math.max(1, Math.round(thick * (1 - t * .6)));
      for (let i = 0; i < w; i++) put(x + i, y, bark(i === 0 ? 2 : i === w - 1 ? 0 : 1), 3, true);
    }
  };
  // Dark hollows inside the crown where branches show through.
  const pocket = (cx: number, cy: number, rx: number, ry: number) => {
    for (let y = cy - ry; y <= cy + ry; y++) {
      for (let x = cx - rx; x <= cx + rx; x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + random() * .35;
        if (d < 1 && get(x, y) === 1) put(x, y, leaf(d < .55 ? 0 : 1), 2);
      }
    }
  };

  return paint(W, H, (pen) => {
    if (variant === 1 && !willow) {
      // Conifer: stacked drooping tiers, the lowest widest, a single lit tip.
      const tiers = 6;
      for (let i = 0; i < tiers; i++) {
        const top = 3 + i * 10.5;
        const bottom = top + 18 + i * 1.6;
        const wide = 9 + i * 5.2;
        for (let y = Math.floor(top); y <= bottom + 5; y++) {
          for (let x = 0; x < W; x++) {
            const dx = x + .5 - 40 - (i % 2 ? 1 : -1) * (i > 0 ? 1.5 : 0);
            const p = Math.min(1, (y - top) / (bottom - top));
            const w = wide * Math.pow(Math.max(0, p), .8);
            // Branch tips droop below the tier line, in little scallops.
            const scallop = Math.abs(Math.sin((dx + i * 3) * .55)) * 2.2;
            const edge = bottom + (Math.abs(dx) / wide) ** 2 * 4 - scallop;
            if (Math.abs(dx) > w + 1 || y > edge) continue;
            const side = dx / Math.max(1, wide);
            const under = (y - top) / (edge - top);
            let value = .78 - side * .55 - under * .55 + (1 - i / tiers) * .1;
            if (y > edge - 2.5) value -= .3;
            put(x, y, leafTone(tone(value, x, y)), 1);
          }
        }
        // Needle flicks catching the light on the left of each tier.
        for (let n = 0; n < 6 + i * 2; n++) {
          const x = 40 - random() * wide * .8, y = top + 6 + random() * (bottom - top - 6);
          if (get(Math.round(x), Math.round(y)) !== 1) continue;
          put(x, y, leaf(4), 1); put(x - 1, y + 1, leaf(3), 1);
        }
      }
      put(40, 2, leaf(5), 1); put(39, 3, leaf(5), 1); put(40, 3, leaf(4), 1);
      rim();
      trunk(76, 3);
    } else if (willow) {
      const clumps = ring(40, 30, 30, 17, 11, 9, 13);
      crown(clumps, 40, 30, 32, 20);
      pocket(31, 41, 4, 2); pocket(50, 40, 4, 2);
      rim();
      // Back strands sit behind the trunk, front strands in front of it.
      const strand = (x: number, y: number, length: number, front: boolean, shade: number) => {
        for (let j = 0; j < length; j++) {
          const sx = x + Math.round(Math.sin((y + j) / 9 + x) * 1.2);
          const c = j > length - 3 ? leaf(Math.min(5, shade + 1)) : j % 4 === 0 ? leaf(Math.max(0, shade - 1)) : leaf(shade);
          put(sx, y + j, c, 4, !front);
          if (j < length * .6) put(sx + 1, y + j, leaf(Math.max(1, shade - 1)), 4, !front);
          if (j % 5 === 2 && j < length - 4) put(sx - 1, y + j + 1, leaf(Math.min(5, shade + 1)), 4, !front);
        }
      };
      for (let i = 0; i < 40; i++) {
        const x = 7 + random() * 66;
        strand(x, 34 + random() * 8, 26 + random() * 24, false, x > 45 ? 1 : 2);
      }
      trunk(40, 3.5);
      branch(40, 46, 27, 38, 3); branch(41, 44, 53, 37, 3);
      for (let i = 0; i < 46; i++) {
        const x = 6 + random() * 68;
        const lit = x < 40 ? 4 : 3;
        strand(x, 38 + random() * 8, 18 + random() * 28 - Math.abs(x - 40) * .2, true, random() > .7 ? lit - 1 : lit);
      }
      // Re-rim the strands' right edges so curtains separate.
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (get(x, y) === 4 && get(x + 1, y) === 0 && x > 40) color[y * W + x] = leaf(1);
      }
    } else {
      const clumps = ring(40, 36, 29, 24, 9, 10, 14);
      crown(clumps, 40, 36, 31, 28);
      pocket(29, 55, 5, 2); pocket(52, 53, 5, 2); pocket(40, 47, 2, 2);
      rim();
      trunk(52, 4);
      branch(38, 64, 26, 52, 3); branch(42, 62, 55, 50, 3); branch(40, 56, 40, 44, 2);
      // A few sunlit leaf sprigs on the upper-left of the crown.
      for (let n = 0; n < 26; n++) {
        const x = 12 + random() * 40, y = 6 + random() * 30;
        if (get(Math.round(x), Math.round(y)) !== 1 || get(Math.round(x) - 2, Math.round(y) - 2) !== 1) continue;
        put(x, y, leaf(5), 1); put(x + 1, y, leaf(4), 1);
      }
      if (variant === 2) {
        // Sparse blossom sprays, more on the lit side.
        let placed = 0;
        for (let n = 0; n < 200 && placed < 11; n++) {
          const x = Math.round(14 + random() * 52), y = Math.round(8 + random() * 44);
          if (get(x, y) !== 1 || get(x + 1, y + 1) !== 1 || get(x - 1, y - 1) !== 1) continue;
          if (x > 48 && random() > .4) continue;
          put(x, y, petal(2), 1); put(x - 1, y, petal(1), 1); put(x, y - 1, petal(3), 1);
          put(x + 1, y, petal(1), 1); put(x, y + 1, petal(0), 1);
          placed++;
        }
      }
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = color[y * W + x];
      if (c) rect(pen, c, x, y, 1, 1);
    }
  });
}

// Wildflower clumps: violet, blush and cream, so beds read as planted, not scattered.
function flowerTexture(css: CSSStyleDeclaration, variant: number) {
  const leaf = palette(css, 'woods');
  const blossom = palette(css, 'blossom');
  const violet = palette(css, 'violet');
  const petals = variant === 0 ? [violet(1), violet(2)] : variant === 1 ? [blossom(1), blossom(2)] : [blossom(3), palette(css, 'light')(1)];
  const random = noise(71 + variant * 131);
  return paint(18, 16, (pen) => {
    rect(pen, leaf(1), 3, 13, 12, 3); rect(pen, leaf(2), 4, 12, 10, 2);
    for (let i = 0; i < 5; i++) {
      const x = 2 + i * 3 + Math.floor(random() * 2);
      const top = 3 + Math.floor(random() * 5);
      rect(pen, leaf(2), x, top + 1, 1, 14 - top);
      rect(pen, leaf(3), x + (i % 2 ? -1 : 1), top + 6, 1, 2);
      rect(pen, leaf(0), x - 1, top - 1, 3, 1); rect(pen, leaf(0), x - 2, top, 5, 1);
      rect(pen, petals[0]!, x - 1, top, 3, 1); rect(pen, petals[0]!, x, top - 1, 1, 3);
      rect(pen, petals[1]!, x, top, 1, 1);
    }
  });
}

function tuftTexture(css: CSSStyleDeclaration, variant: number) {
  const turf = palette(css, 'turf');
  const leaf = palette(css, 'woods');
  return paint(12, 9, (pen) => {
    const blades = variant === 0 ? [[2, 5], [4, 8], [6, 6], [8, 9], [10, 4]] : [[1, 4], [3, 7], [5, 9], [7, 5], [9, 7]];
    blades.forEach(([x = 0, h = 4], i) => {
      rect(pen, turf(4), x, 9 - h, 2, h);
      rect(pen, i % 2 ? leaf(4) : turf(5), x, 9 - h, 1, Math.max(1, h - 3));
    });
  });
}

function tint(hex: string, factor: number) {
  return '#' + new THREE.Color(hex).multiplyScalar(factor).getHexString();
}

export type PersonView = 'front' | 'back' | 'side';
// walk: -1 while standing, 0..3 through the stride. breath: 0 or 1 while standing.
export type PersonPose = { walk: number; breath: number; waving: boolean; waveFrame: number };
const PERSON_W = 22;
const PERSON_H = 30;
// World units the body travels per walk frame. The planted boot moves about 3.5 px
// per frame inside a 30 px sprite that is 0.6 units tall, so the foot stays put.
const WALK_STEP = .07;
const IDLE_POSE: PersonPose = { walk: -1, breath: 0, waving: false, waveFrame: 0 };
// 0.02 world units per texel, the same density as the trees and stones.
const PERSON_SCALE = { x: PERSON_W * .02, y: PERSON_H * .02 };

// Turns distance walked into frames. Frames follow ground covered, not time,
// so boots never slide, and standing still keeps the last facing.
class Gait {
  private travelled = 0;
  private rest = 0;
  private stopped = 0;
  advance(distance: number, dt: number, reduced: boolean, waving: boolean, waveFrame: number): PersonPose {
    if (distance > .0005 && !reduced) {
      this.travelled += distance;
      this.stopped = 0;
      return { walk: Math.floor(this.travelled / WALK_STEP) % 4, breath: 0, waving, waveFrame };
    }
    this.stopped += dt;
    // A short grace period hides the one-frame gaps between network updates.
    if (this.stopped < .09 && !reduced && this.travelled > 0) {
      return { walk: Math.floor(this.travelled / WALK_STEP) % 4, breath: 0, waving, waveFrame };
    }
    // Land on a contact frame so the next step starts from a planted foot.
    this.travelled = Math.ceil(this.travelled / (WALK_STEP * 2)) * WALK_STEP * 2;
    this.rest += reduced ? 0 : dt;
    return { walk: -1, breath: Math.floor(this.rest / 1.1) % 2, waving, waveFrame };
  }
}

function personView(direction: SceneDirection): { view: PersonView; flip: boolean } {
  if (direction === 'south') return { view: 'front', flip: false };
  if (direction === 'north') return { view: 'back', flip: false };
  // Diagonals use the side profile so the body leads the way it travels.
  return { view: 'side', flip: direction.includes('west') };
}

function personKey(tone: number, direction: SceneDirection, pose: PersonPose) {
  const { view, flip } = personView(direction);
  return `${((tone % 8) + 8) % 8}/${view}/${flip}/${pose.walk}/${pose.walk < 0 ? pose.breath : 0}/${pose.waving}/${pose.waving ? pose.waveFrame : 0}`;
}

function personTexture(css: CSSStyleDeclaration, tone: number, direction: SceneDirection, pose: PersonPose) {
  const p = palette(css, 'person');
  const look = ((tone % 8) + 8) % 8;
  const hairSet = palette(css, 'hair');
  const hair = (k: number) => hairSet((look % 4) * 3 + k);
  const leather = palette(css, 'leather');
  const linen = palette(css, 'linen');
  const legs = palette(css, 'trousers');
  const straw = palette(css, 'straw');
  const violet = palette(css, 'violet');
  const stem = palette(css, 'woods')(2);
  const flame = palette(css, 'light');
  const coat = palette(css, 'clothing')(look);
  const coatDark = tint(coat, .68);
  const coatLight = tint(coat, 1.18);
  const scarf = palette(css, 'clothing')((look + 3) % 8);
  const O = p(0), skin = p(4), skinShade = p(3);
  const { view, flip } = personView(direction);
  const walking = pose.walk >= 0;
  const frame = walking ? pose.walk % 4 : 0;
  // Passing frames lift the body a pixel; a settled breath lowers it a pixel.
  const lift = walking ? (frame % 2 === 1 ? -1 : 0) : pose.breath;
  const waving = pose.waving;

  return paint(PERSON_W, PERSON_H, (pen) => {
    if (flip) { pen.translate(PERSON_W, 0); pen.scale(-1, 1); }
    const r = (c: string, x: number, y: number, w: number, h: number) => rect(pen, c, x, y, w, h);
    const u = (c: string, x: number, y: number, w: number, h: number) => rect(pen, c, x, y + lift, w, h);
    const clear = (x: number, y: number) => pen.clearRect(x, y + lift, 1, 1);
    // Rounds the crown: a raised tuft and clipped corners instead of a square block.
    const crown = (left: number, color: string, shine: string) => {
      clear(left, 2); clear(left + 11, 2);
      u(O, left + 2, 1, 8, 1); u(color, left + 2, 2, 8, 1); u(shine, left + 3, 2, 3, 1);
    };

    if (view === 'side') {
      // Far leg first, near leg on top. [thigh x, shin x, boot x, raised px]
      type Leg = [number, number, number, number];
      const back: Leg = [9, 7, 6, 0], front: Leg = [11, 13, 13, 0];
      const planted: Leg = [10, 10, 10, 0], swinging: Leg = [11, 10, 10, 1];
      const still: [Leg, Leg] = [[10, 10, 9, 0], [11, 11, 11, 0]];
      const [far, near] = !walking ? still
        : frame === 0 ? [back, front]
        : frame === 1 ? [swinging, planted]
        : frame === 2 ? [front, back]
        : [planted, swinging];
      const drawLeg = ([t, s, b, up]: Leg, color: string) => {
        r(O, t - 1, 20, 5, 5 - up); r(O, s - 1, 23 - up, 5, 4); r(O, b - 1, 25 - up, 6, 5);
        r(color, t, 21, 3, 3 - up); r(color, s, 24 - up, 3, 2);
        r(leather(1), b, 26 - up, 4, 2); r(leather(2), b + 2, 26 - up, 2, 1); r(leather(0), b, 28 - up, 4, 1);
      };
      drawLeg(far, legs(0));
      drawLeg(near, legs(1));
      if (look === 4) { u(O, 4, 12, 5, 9); u(leather(1), 5, 13, 3, 7); u(leather(2), 5, 13, 3, 1); u(leather(0), 5, 17, 3, 1); }
      // Torso.
      u(O, 7, 12, 10, 10); u(coat, 8, 13, 8, 8); u(coatLight, 9, 13, 4, 1); u(coatDark, 14, 14, 2, 6);
      u(leather(0), 8, 18, 8, 1); u(coatDark, 8, 20, 8, 1);
      if (look === 6) { u(linen(1), 13, 15, 3, 6); u(linen(0), 13, 20, 3, 1); }
      if (look === 2) { u(leather(0), 12, 13, 1, 4); u(O, 8, 16, 5, 5); u(leather(1), 9, 17, 3, 3); u(leather(2), 9, 17, 3, 1); }
      // Near arm swings against the near leg.
      const ax = !walking ? 0 : frame === 0 ? -1 : frame === 2 ? 1 : 0;
      if (waving) {
        u(O, 11, 5, 4, 12); u(coat, 12, 12, 2, 4); u(linen(0), 12, 8, 2, 4); u(skin, 12 + pose.waveFrame, 6, 2, 2);
      } else {
        u(O, 10, 13, 4, 5); u(O, 10 + ax, 16, 4, 6);
        u(coat, 11, 14, 2, 3); u(linen(0), 11 + ax, 17, 2, 2); u(leather(1), 11 + ax, 19, 2, 1); u(skin, 11 + ax, 20, 2, 1);
        if (look === 0) { u(stem, 13 + ax, 17, 1, 4); u(violet(1), 12 + ax, 15, 3, 2); u(violet(2), 13 + ax, 15, 1, 1); }
        if (look === 7) { u(O, 12 + ax, 21, 1, 1); u(O, 11 + ax, 22, 4, 5); u(flame(0), 12 + ax, 23, 2, 3); u(flame(1), 12 + ax, 24, 1, 1); }
      }
      // Head in profile.
      u(O, 6, 2, 12, 12); u(skin, 10, 5, 7, 8); u(skinShade, 10, 12, 7, 1); u(skin, 17, 9, 1, 1);
      u(O, 15, 9, 1, 2); u(skinShade, 15, 11, 1, 1);
      crown(6, look === 1 ? coatDark : hair(1), look === 1 ? coat : hair(2)); clear(6, 13);
      if (look === 1) {
        u(coatDark, 7, 3, 10, 3); u(coatDark, 7, 6, 4, 7); u(coat, 8, 3, 6, 1);
      } else {
        u(hair(1), 7, 3, 9, 3); u(hair(1), 7, 6, 4, 6); u(hair(0), 7, 9, 3, 3); u(hair(1), 13, 6, 3, 1);
        u(hair(2), 9, 3, 4, 1); u(skinShade, 11, 8, 1, 2);
      }
      if (look === 3) { u(O, 9, 12, 8, 3); u(scarf, 10, 12, 6, 2); u(tint(scarf, .7), 8, 13, 2, 3); }
      if (look === 5) { u(O, 4, 4, 16, 1); u(straw(1), 5, 4, 15, 1); u(O, 7, 0, 10, 4); u(straw(2), 8, 1, 8, 2); u(coat, 8, 3, 8, 1); }
      return;
    }

    const isBack = view === 'back';
    // Legs: on contact frames the trailing boot lifts a pixel.
    for (const [leg, x] of [[0, 7], [1, 12]] as const) {
      const up = walking && ((frame === 0 && leg === 1) || (frame === 2 && leg === 0)) ? 1 : 0;
      r(O, x - 1, 20, 5, 10 - up);
      r(legs(1), x, 21, 3, 5 - up); r(legs(0), x + (leg ? 0 : 2), 21, 1, 5 - up);
      r(leather(1), x, 26 - up, 3, 2); r(leather(2), x, 26 - up, 1, 1); r(leather(0), x, 28 - up, 3, 1);
    }
    if (isBack && look === 2) { u(O, 13, 16, 5, 5); u(leather(1), 14, 17, 3, 3); }
    // Torso.
    u(O, 4, 12, 14, 10); u(coat, 5, 13, 12, 8); u(coatLight, 6, 13, 3, 1); u(coatDark, 15, 13, 2, 7);
    u(leather(0), 5, 18, 12, 1); u(coatDark, 5, 20, 12, 1);
    if (!isBack) { u(skinShade, 10, 13, 2, 2); u(coatDark, 10, 15, 2, 1); u(linen(1), 10, 18, 2, 1); }
    else u(coatDark, 8, 15, 6, 1);
    if (!isBack && look === 6) { u(linen(1), 7, 15, 8, 5); u(linen(0), 7, 20, 8, 1); u(linen(1), 10, 13, 2, 2); }
    if (look === 2) {
      for (let i = 0; i < 6; i++) u(leather(0), (isBack ? 14 - i : 6 + i), 13 + i, 1, 1);
      if (!isBack) { u(O, 13, 17, 5, 5); u(leather(1), 14, 18, 3, 3); u(leather(2), 14, 18, 3, 1); }
    }
    if (look === 4) {
      if (isBack) { u(O, 5, 12, 12, 9); u(leather(1), 6, 13, 10, 7); u(leather(2), 7, 13, 8, 1); u(leather(0), 6, 17, 10, 1); }
      else { u(leather(0), 6, 13, 1, 5); u(leather(0), 15, 13, 1, 5); }
    }
    // Arms. The far-side arm (left on screen) always hangs.
    const arm = (x: number) => {
      u(O, x - 1, 13, 4, 9); u(coat, x, 14, 2, 3); u(linen(0), x, 17, 2, 2); u(leather(1), x, 19, 2, 1); u(skin, x, 20, 2, 1);
    };
    arm(2);
    if (waving && !isBack) {
      u(O, 17, 5, 4, 10); u(coat, 18, 11, 2, 3); u(linen(0), 18, 8, 2, 3); u(skin, 18 + pose.waveFrame, 6, 2, 2);
    } else {
      arm(18);
      if (!isBack && look === 0) { u(stem, 19, 17, 1, 4); u(violet(1), 18, 15, 3, 2); u(violet(2), 19, 15, 1, 1); }
      if (look === 7) { u(O, 18, 21, 1, 1); u(O, 17, 22, 4, 5); u(flame(0), 18, 23, 2, 3); u(flame(1), 18, 24, 1, 1); }
    }
    // Head.
    u(O, 5, 2, 12, 12);
    crown(5, look === 1 ? coatDark : hair(1), look === 1 ? coat : hair(2));
    if (isBack) {
      if (look === 1) { u(coatDark, 6, 3, 10, 10); u(coat, 7, 3, 6, 2); }
      else { u(hair(1), 6, 3, 10, 9); u(hair(2), 7, 3, 5, 2); u(hair(0), 6, 10, 10, 2); u(skinShade, 9, 12, 4, 1); }
    } else {
      u(skin, 6, 5, 10, 8); u(skinShade, 6, 12, 10, 1);
      u(O, 8, 9, 1, 2); u(O, 13, 9, 1, 2); u(skinShade, 10, 11, 2, 1);
      if (look === 1) {
        u(coatDark, 6, 3, 10, 3); u(coatDark, 6, 6, 2, 7); u(coatDark, 14, 6, 2, 7); u(coat, 8, 3, 6, 1);
      } else {
        u(hair(1), 6, 3, 10, 3); u(hair(2), 7, 3, 4, 1); u(hair(0), 12, 5, 4, 1);
        u(hair(1), 6, 6, 3, 1); u(hair(1), 10, 6, 2, 1); u(hair(1), 13, 6, 3, 1);
        u(hair(1), 6, 7, 1, 4); u(hair(0), 15, 7, 1, 4);
      }
    }
    if (look === 3) { u(O, 5, 12, 12, 3); u(scarf, 6, 12, 10, 2); if (isBack) u(tint(scarf, .7), 12, 14, 2, 3); }
    if (look === 5) { u(O, 2, 4, 18, 1); u(straw(1), 3, 4, 16, 1); u(O, 5, 0, 12, 4); u(straw(2), 6, 1, 10, 2); u(coat, 6, 3, 10, 1); }
  });
}

function makeArt(element: HTMLElement, roomSlug?: string) {
  const css = getComputedStyle(element);
  const ghost = palette(css, 'ghost');
  const light = palette(css, 'light');
  const textures: THREE.Texture[] = [];
  const keep = (texture: THREE.Texture) => { textures.push(texture); return texture; };
  const people = new Map<string, THREE.Texture>();
  const emotes = new Map<GardenEmote, THREE.Texture>();
  const stone = (key: GardenTomb['palette'], part: string) => css.getPropertyValue(`--palette-${key}-${part}`).trim();
  return {
    css, stone,
    ground: keep(turfTexture(css)),
    trees: [0, 1, 2].map((variant) => keep(treeTexture(css, variant, roomSlug === 'willow-grove'))),
    ghost: keep(paint(20, 24, (pen) => {
      rect(pen, ghost(0), 5, 5, 10, 15); rect(pen, ghost(0), 3, 10, 14, 11);
      rect(pen, ghost(1), 5, 7, 10, 13); rect(pen, ghost(1), 6, 3, 8, 9);
      rect(pen, ghost(2), 7, 3, 6, 9); rect(pen, ghost(2), 5, 8, 10, 6);
      rect(pen, ghost(3), 7, 9, 1, 2); rect(pen, ghost(3), 12, 9, 1, 2);
      rect(pen, ghost(1), 4, 17, 3, 5); rect(pen, ghost(1), 11, 18, 3, 4);
    })),
    watcher: keep(paint(20, 24, (pen) => {
      rect(pen, ghost(0), 5, 5, 10, 15); rect(pen, ghost(0), 3, 10, 14, 11);
      rect(pen, ghost(1), 5, 7, 10, 13); rect(pen, ghost(1), 6, 3, 8, 9);
      rect(pen, ghost(2), 6, 4, 7, 8); rect(pen, ghost(2), 5, 9, 10, 5);
      // The lowered eye and turned hood make the spirit appear to watch the stone.
      rect(pen, ghost(3), 11, 10, 2, 1); rect(pen, ghost(0), 11, 11, 2, 1);
      rect(pen, ghost(1), 4, 17, 3, 5); rect(pen, ghost(1), 11, 18, 3, 4);
    })),
    mourner: keep(paint(20, 28, (pen) => {
      const coat = palette(css, 'clothing')(1);
      const petal = palette(css, 'blossom')(2);
      rect(pen, palette(css, 'person')(0), 6, 3, 8, 8);
      rect(pen, palette(css, 'person')(1), 5, 5, 10, 5);
      rect(pen, palette(css, 'person')(4), 7, 7, 6, 5);
      rect(pen, palette(css, 'person')(0), 5, 3, 10, 3);
      rect(pen, palette(css, 'person')(1), 4, 5, 3, 7);
      rect(pen, palette(css, 'ink')(), 12, 8, 1, 2);
      rect(pen, palette(css, 'haze')(), 13, 10, 1, 3);
      rect(pen, palette(css, 'haze')(), 14, 12, 1, 1);
      rect(pen, palette(css, 'person')(0), 7, 12, 6, 2);
      rect(pen, palette(css, 'person')(0), 5, 14, 10, 9);
      rect(pen, coat, 6, 14, 8, 8);
      rect(pen, coat, 4, 16, 3, 5); rect(pen, coat, 13, 16, 3, 5);
      rect(pen, palette(css, 'person')(0), 6, 22, 4, 4);
      rect(pen, palette(css, 'person')(0), 10, 22, 4, 4);
      rect(pen, petal, 15, 20, 2, 2); rect(pen, palette(css, 'woods')(2), 16, 22, 1, 3);
      rect(pen, palette(css, 'woods')(2), 14, 23, 2, 1);
    })),
    bouquet: keep(paint(24, 24, (pen) => {
      const stem = palette(css, 'woods');
      const flower = palette(css, 'blossom');
      rect(pen, stem(1), 6, 15, 2, 8); rect(pen, stem(2), 11, 13, 2, 10); rect(pen, stem(1), 16, 15, 2, 8);
      rect(pen, stem(2), 7, 18, 4, 2); rect(pen, stem(1), 12, 17, 4, 2); rect(pen, stem(2), 14, 19, 4, 2);
      rect(pen, flower(1), 4, 7, 6, 6); rect(pen, flower(2), 5, 5, 4, 10); rect(pen, flower(3), 3, 8, 8, 4);
      rect(pen, flower(3), 6, 8, 3, 3);
      rect(pen, flower(0), 9, 4, 6, 6); rect(pen, flower(2), 10, 3, 4, 8); rect(pen, flower(3), 8, 6, 8, 4);
      rect(pen, flower(1), 10, 6, 3, 3);
      rect(pen, flower(1), 14, 8, 6, 6); rect(pen, flower(2), 15, 7, 4, 8); rect(pen, flower(3), 13, 9, 8, 4);
      rect(pen, flower(3), 16, 9, 3, 3);
    })),
    glow: keep(paint(48, 48, (pen) => {
      const grad = pen.createRadialGradient(24, 24, 0, 24, 24, 24);
      grad.addColorStop(0, light(1)); grad.addColorStop(.15, light(0) + 'c0'); grad.addColorStop(1, light(0) + '00');
      pen.fillStyle = grad; pen.fillRect(0, 0, 48, 48);
    })),
    shadow: keep(paint(32, 32, (pen) => {
      const c = palette(css, 'shadow')();
      const grad = pen.createRadialGradient(16, 16, 1, 16, 16, 16);
      grad.addColorStop(0, c + 'bd'); grad.addColorStop(.62, c + '85'); grad.addColorStop(1, c + '00');
      pen.fillStyle = grad; pen.fillRect(0, 0, 32, 32);
    })),
    mist: keep(paint(40, 40, (pen) => {
      const c = palette(css, 'haze')();
      const grad = pen.createRadialGradient(20, 20, 1, 20, 20, 20);
      grad.addColorStop(0, c + 'cf'); grad.addColorStop(.4, c + '8a'); grad.addColorStop(1, c + '00');
      pen.fillStyle = grad; pen.fillRect(0, 0, 40, 40);
    })),
    flowers: [0, 1, 2].map((variant) => keep(flowerTexture(css, variant))),
    tufts: [0, 1].map((variant) => keep(tuftTexture(css, variant))),
    chevron: keep(paint(9, 6, (pen) => {
      const ink = palette(css, 'ink')(), paper = palette(css, 'paper')();
      rect(pen, ink, 0, 0, 9, 2); rect(pen, ink, 1, 2, 7, 2); rect(pen, ink, 3, 4, 3, 2);
      rect(pen, paper, 1, 1, 7, 1); rect(pen, paper, 2, 2, 5, 1); rect(pen, paper, 3, 3, 3, 1); rect(pen, paper, 4, 4, 1, 1);
    })),
    person(tone: number, direction: SceneDirection, pose: PersonPose = IDLE_POSE) {
      const key = personKey(tone, direction, pose);
      let texture = people.get(key);
      if (!texture) { texture = keep(personTexture(css, tone, direction, pose)); people.set(key, texture); }
      return texture;
    },
    emote(emote: GardenEmote) {
      let texture = emotes.get(emote);
      if (!texture) {
        const glyph = { wave: '👋', heart: '💚', flower: '🌼', sparkles: '✨' }[emote];
        texture = keep(paint(36, 32, (pen) => {
          rect(pen, '#263732', 4, 2, 28, 23);
          rect(pen, '#f5edd8', 5, 3, 26, 21);
          rect(pen, '#f5edd8', 10, 24, 5, 3);
          rect(pen, '#263732', 10, 25, 4, 2);
          pen.font = '17px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
          pen.textAlign = 'center';
          pen.textBaseline = 'middle';
          pen.fillText(glyph, 18, 13);
        }));
        emotes.set(emote, texture);
      }
      return texture;
    },
    dispose() { textures.forEach((t) => t.dispose()); },
  };
}

type Art = ReturnType<typeof makeArt>;

function emoteMotion(emote: GardenEmote | null, elapsed: number) {
  if (!emote) return { lift: 0, scale: 1 };
  if (emote === 'wave') return { lift: Math.sin(Math.min(1, elapsed / .7) * Math.PI) * .075, scale: 1 };
  if (emote === 'heart') {
    const beat = Math.max(0, Math.sin(elapsed * 9));
    return { lift: beat * .018, scale: 1 + beat * .055 };
  }
  if (emote === 'flower') return { lift: Math.sin(elapsed * 3.5) * .028, scale: 1 + Math.sin(elapsed * 3.5) * .025 };
  const twinkle = Math.abs(Math.sin(elapsed * 10));
  return { lift: twinkle * .05, scale: 1 + twinkle * .035 };
}

function Shade({ art, width, depth }: { art: Art; width: number; depth: number }) {
  return <mesh rotation-x={-Math.PI / 2} position={[.07, .004, .04]} scale={[width, depth, 1]}>
    <planeGeometry /><meshBasicMaterial map={art.shadow} transparent depthWrite={false} />
  </mesh>;
}

function FlowerBloom({ art, size }: { art: Art; size: number }) {
  const bouquet = useRef<THREE.Sprite>(null);
  const glow = useRef<THREE.Sprite>(null);
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    if (!bouquet.current || !glow.current || elapsed.current >= 1.35) return;
    const material = glow.current.material as THREE.SpriteMaterial;
    bouquet.current.visible = true;
    glow.current.visible = true;
    elapsed.current += Math.min(delta, .05);
    const progress = Math.min(1, elapsed.current / 1.35);
    const pop = progress < .22 ? 1 + Math.sin((progress / .22) * Math.PI / 2) * .42 : 1.42 - (progress - .22) * .54;
    bouquet.current.position.y = .2 + Math.max(0, 1 - progress) * .12;
    bouquet.current.scale.set(size * pop, size * pop, 1);
    material.opacity = progress < .72 ? .5 : Math.max(0, .5 * (1 - (progress - .72) / .28));
    if (progress >= 1) {
      bouquet.current.visible = false;
      glow.current.visible = false;
    }
  });
  return <group position={[.22, 0, .3]}>
    <sprite ref={bouquet} position-y={.2} center={SPRITE_FEET} scale={[size, size, 1]}>
      <spriteMaterial map={art.bouquet} alphaTest={.2} depthWrite={false} />
    </sprite>
    <sprite ref={glow} position-y={.35} scale={[.56, .56, 1]} visible={false}>
      <spriteMaterial map={art.glow} color={palette(art.css, 'blossom')(2)} transparent opacity={0} depthWrite={false} />
    </sprite>
  </group>;
}

function FlowerOffering({ art, count, highlighted, reduced }: {
  art: Art; count: number; highlighted: boolean; reduced: boolean;
}) {
  const size = .44 + Math.min(4, Math.max(0, count - 1)) * .035;
  return <group position={[.22, 0, .3]}>
    <sprite position-y={.2} center={SPRITE_FEET} scale={[size, size, 1]}>
      <spriteMaterial map={art.bouquet} alphaTest={.2} depthWrite={false} />
    </sprite>
    {highlighted && !reduced ? <FlowerBloom art={art} size={size} /> : null}
  </group>;
}

function Block({ at, size, color }: {
  at: [number, number, number]; size: [number, number, number]; color: string;
}) {
  return <mesh position={at} scale={size}><boxGeometry /><meshLambertMaterial color={color} /></mesh>;
}

type BlockSpec = { at: [number, number, number]; size: [number, number, number]; color: string };

function InstancedBlocks({ blocks }: { blocks: BlockSpec[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    blocks.forEach(({ at, size, color: hex }, index) => {
      transform.position.set(...at); transform.scale.set(...size); transform.updateMatrix();
      target.setMatrixAt(index, transform.matrix); target.setColorAt(index, color.set(hex));
    });
    target.instanceMatrix.needsUpdate = true;
    if (target.instanceColor) target.instanceColor.needsUpdate = true;
    target.computeBoundingSphere();
  }, [blocks]);
  if (!blocks.length) return null;
  return <instancedMesh ref={mesh} args={[undefined, undefined, blocks.length]}>
    <boxGeometry /><meshLambertMaterial />
  </instancedMesh>;
}

// A small lantern hung from a short chain; `drop` is the chain length below the beam.
function HangingLantern({ art, drop = .12 }: { art: Art; drop?: number }) {
  const metal = palette(art.css, 'metal')();
  const light = palette(art.css, 'light');
  const body = -drop - .075;
  return <group>
    <Block at={[0, -drop / 2, 0]} size={[.014, drop, .014]} color={metal} />
    <Block at={[0, -drop - .008, 0]} size={[.05, .016, .05]} color={metal} />
    <Block at={[0, body + .05, 0]} size={[.105, .028, .1]} color={metal} />
    <mesh position-y={body}><boxGeometry args={[.075, .095, .07]} /><meshBasicMaterial color={light(0)} /></mesh>
    <Block at={[0, body - .058, 0]} size={[.09, .022, .085]} color={metal} />
    <sprite position-y={body} scale={[.44, .44, 1]}>
      <spriteMaterial map={art.glow} transparent depthWrite={false} opacity={.68} />
    </sprite>
  </group>;
}

// Wooden entrance arch over the fence gap (x 1..2). Posts sit on the fence line and
// carry the lintel; a little shingled roof caps it and two lanterns hang inside.
const GATE_POST = .5;
const GATE_TOP = 1.0;
function EntranceGate({ art }: { art: Art }) {
  const blocks = useMemo<BlockSpec[]>(() => {
    const bark = palette(art.css, 'bark');
    const parts: BlockSpec[] = [];
    for (const side of [-1, 1]) {
      const x = side * GATE_POST;
      parts.push(
        { at: [x, .035, 0], size: [.15, .07, .15], color: bark(0) },
        { at: [x, GATE_TOP / 2, 0], size: [.1, GATE_TOP, .1], color: bark(1) },
        // Lit face strip so the post reads as round timber.
        { at: [x - .03, GATE_TOP / 2 + .03, .051], size: [.025, GATE_TOP - .1, .002], color: bark(2) },
        // Knee braces in the inner corners.
        { at: [x - side * .085, GATE_TOP - .05, 0], size: [.07, .06, .08], color: bark(1) },
        { at: [x - side * .135, GATE_TOP - .025, 0], size: [.05, .03, .07], color: bark(1) },
        // Overhanging beam ends.
        { at: [side * .64, GATE_TOP + .04, 0], size: [.05, .1, .14], color: bark(0) },
      );
    }
    parts.push(
      { at: [0, GATE_TOP + .04, 0], size: [1.24, .08, .12], color: bark(2) },
      { at: [0, GATE_TOP + .065, .061], size: [1.2, .02, .002], color: bark(3) },
      // Shingled roof: three stepped courses, darkest at the eaves.
      { at: [0, GATE_TOP + .105, 0], size: [1.46, .05, .32], color: bark(0) },
      { at: [0, GATE_TOP + .15, 0], size: [1.32, .045, .25], color: bark(1) },
      { at: [0, GATE_TOP + .19, 0], size: [1.16, .04, .17], color: bark(0) },
      { at: [0, GATE_TOP + .222, 0], size: [1.02, .03, .07], color: bark(2) },
    );
    return parts;
  }, [art]);
  return <group position={[1.5, 0, -.62]}>
    <InstancedBlocks blocks={blocks} />
    {[-1, 1].map((side) => <group key={side} position={[side * .3, GATE_TOP, 0]}>
      <HangingLantern art={art} />
    </group>)}
  </group>;
}

function StoneName({ art, name, height }: { art: Art; name: string; height: number }) {
  const texture = useMemo(() => paint(208, 32, (pen) => {
    pen.font = '600 18px system-ui';
    let title = name;
    while (title.length > 1 && pen.measureText(title + '…').width > 192) title = title.slice(0, -1);
    if (title !== name) title += '…';
    const width = Math.ceil(pen.measureText(title).width) + 16;
    rect(pen, palette(art.css, 'ink')(), (208 - width) / 2, 1, width, 29);
    pen.fillStyle = palette(art.css, 'paper')(); pen.textAlign = 'center';
    pen.fillText(title, 104, 21);
  }), [name, art]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <sprite position={[0, height + .16, .04]} scale={[1.28, .197, 1]} renderOrder={2}>
    <spriteMaterial map={texture} transparent depthWrite={false} />
  </sprite>;
}

// A small bobbing marker that says "you can tend to this one" without extra UI.
function NearMarker({ art, height, reduced }: { art: Art; height: number; reduced: boolean }) {
  const marker = useRef<THREE.Sprite>(null);
  const clock = useRef(0);
  useFrame((_, delta) => {
    if (!marker.current || reduced) return;
    clock.current += Math.min(delta, .05);
    // Snap to whole texels so the bob stays crisp.
    marker.current.position.y = height + .36 + Math.round(Math.sin(clock.current * 3.2) * 2) * .012;
  });
  return <sprite ref={marker} position={[0, height + .36, .04]} scale={[.135, .09, 1]} renderOrder={3}>
    <spriteMaterial map={art.chevron} transparent alphaTest={.3} depthWrite={false} />
  </sprite>;
}

// Stone footprint used for both drawing and collision, so they never drift apart.
function stoneFootprint(design: GardenTomb['design']) {
  const slab = design === 'slab';
  const pillar = design === 'obelisk';
  const width = slab ? .56 : pillar ? .24 : .4;
  // Half extents of the solid body plus a little room for the walker's feet.
  return { width, halfX: width / 2 + .07, halfZ: .19 };
}

const Gravestone = memo(function Gravestone({ tomb, art, marked, near, flowerMoment, reduced, onClick }: {
  tomb: GardenTomb; art: Art; marked: boolean; near: boolean; flowerMoment: boolean; reduced: boolean; onClick: (id: string) => void;
}) {
  const settle = useRef<THREE.Group>(null);
  const settleTime = useRef(1);
  const wasNear = useRef(near);
  useEffect(() => {
    // A soft hop when the visitor arrives, or when an offering lands.
    if ((near && !wasNear.current) || flowerMoment) settleTime.current = reduced ? 1 : 0;
    wasNear.current = near;
  }, [near, flowerMoment, reduced]);
  useFrame((_, delta) => {
    if (!settle.current || settleTime.current >= 1) return;
    settleTime.current = Math.min(1, settleTime.current + Math.min(delta, .05) / .42);
    const t = settleTime.current;
    const squash = Math.sin(t * Math.PI * 2) * (1 - t) * .06;
    settle.current.scale.set(1 - squash * .5, 1 + squash, 1 - squash * .5);
  });
  const body = art.stone(tomb.palette, 'stone');
  const edge = art.stone(tomb.palette, 'edge');
  const ink = art.stone(tomb.palette, 'engrave');
  const slab = tomb.design === 'slab';
  const pillar = tomb.design === 'obelisk';
  const { width } = stoneFootprint(tomb.design);
  const height = slab ? .27 : pillar ? .64 : .46;
  const blocks = useMemo(() => {
    const parts: BlockSpec[] = [
      { at: [0, .03, .02], size: [width + .15, .06, .3], color: body },
      { at: [0, .074, 0], size: [width + .07, .045, .23], color: edge },
      { at: [0, height / 2 + .08, 0], size: [width, height, .15], color: body },
      { at: [0, height * .74 + .08, .078], size: [width * .36, .017, .005], color: ink },
      { at: [0, height * .57 + .08, .078], size: [width * .57, .012, .005], color: ink },
      { at: [0, height * .47 + .08, .078], size: [width * .43, .012, .005], color: ink },
    ];
    if (!pillar) parts.push({ at: [0, height + .105, 0], size: [slab ? width : width * .78, .055, .15], color: edge });
    if (!slab && !pillar) parts.push({ at: [0, height + .145, 0], size: [width * .55, .04, .15], color: body });
    if (tomb.design === 'gothic') {
      for (const side of [-1, 1]) parts.push({ at: [side * width * .44, height * .65 + .08, .04], size: [.052, height * .91, .12], color: edge });
    }
    return parts;
  }, [body, edge, ink, height, width, pillar, slab, tomb.design]);
  return <group position={[tomb.plot_x, 0, tomb.plot_z]} onClick={(event) => {
    event.stopPropagation(); onClick(tomb.id);
  }}>
    <Shade art={art} width={.86} depth={.64} />
    <group ref={settle}><group rotation-y={(tomb.rotation % 4 - 1.5) * .07} rotation-z={tomb.design === 'old' ? .065 : 0}>
      <InstancedBlocks blocks={blocks} />
      {pillar && <mesh position-y={height + .16} rotation-y={Math.PI / 4}><coneGeometry args={[width * .7, .16, 4]} /><meshLambertMaterial color={edge} /></mesh>}
    </group></group>
    {tomb.candle_count > 0 && <group position={[-.19, 0, .2]}>
      <Block at={[0, .055, 0]} size={[.062, .11, .062]} color={palette(art.css, 'paper')()} />
      <mesh position-y={.133}><octahedronGeometry args={[.026, 0]} /><meshBasicMaterial color={palette(art.css, 'light')(1)} /></mesh>
      <sprite position-y={.14} scale={[.31, .31, 1]}><spriteMaterial map={art.glow} transparent depthWrite={false} /></sprite>
    </group>}
    {(tomb.flower_count > 0 || flowerMoment) && (
      <FlowerOffering art={art} count={Math.max(1, tomb.flower_count)} highlighted={flowerMoment} reduced={reduced} />
    )}
    {marked && <StoneName art={art} name={tomb.project_name} height={height + .14} />}
    {near && <NearMarker art={art} height={height + .14} reduced={reduced} />}
  </group>;
});

// Only decorate the part of the garden around the camera. Coordinates seed the
// art so trees and landmarks remain the same when guests reconnect or walk back.
type Swayer = { sprite: THREE.Sprite; phase: number; amount: number; speed: number };

const Landscape = memo(function Landscape({ art, cellX, cellZ, maxX, maxZ, still }: {
  art: Art; cellX: number; cellZ: number; maxX: number; maxZ: number; still: boolean;
}) {
  const trees: ReactNode[] = [];
  const plants: ReactNode[] = [];
  const border: BlockSpec[] = [];
  const bark = palette(art.css, 'bark');
  const swayers = useRef(new Map<string, Swayer>());
  const clock = useRef(0);
  // Sprites rotate around their feet, so a tiny rotation reads as wind in the crown.
  const sway = (key: string, phase: number, amount: number, speed: number) => (sprite: THREE.Sprite | null) => {
    if (sprite) swayers.current.set(key, { sprite, phase, amount, speed });
    else swayers.current.delete(key);
  };
  useFrame((_, delta) => {
    if (still) return;
    clock.current += Math.min(delta, .05);
    const t = clock.current;
    for (const { sprite, phase, amount, speed } of swayers.current.values()) {
      // Two slow waves keep neighbours from moving in lockstep.
      (sprite.material as THREE.SpriteMaterial).rotation = (Math.sin(t * speed + phase) + Math.sin(t * speed * .43 + phase * 2) * .5) * amount;
    }
  });
  const addTree = (x: number, z: number, seed: number, size = 1.5) => {
    const random = noise(seed);
    const height = size + random() * .45;
    const texture = art.trees[Math.floor(random() * 3)]!;
    const key = `tree-${x}-${z}`;
    trees.push(<group key={key} position={[x, 0, z]}>
      <Shade art={art} width={height * .73} depth={height * .52} />
      <sprite ref={sway(key, x * 1.7 + z, .012, .9)} center={SPRITE_FEET} scale={[height * 80 / 96, height, 1]}>
        <spriteMaterial map={texture} alphaTest={.42} />
      </sprite>
    </group>);
  };
  const addPlant = (x: number, z: number, texture: THREE.Texture, width: number, height: number, amount: number) => {
    const key = `plant-${x.toFixed(2)}-${z.toFixed(2)}`;
    plants.push(<sprite key={key} ref={sway(key, x * 3.1 + z * 1.3, amount, 1.6)} position={[x, 0, z]} center={SPRITE_FEET} scale={[width, height, 1]}>
      <spriteMaterial map={texture} alphaTest={.4} />
    </sprite>);
  };
  for (let x = cellX - 10; x <= cellX + 10; x++) {
    for (const z of [-1.55, maxZ + 1.45]) {
      if (Math.abs(z - cellZ) > 11) continue;
      const jitter = noise(x * 1245 + z * 210)();
      addTree(x * 1.02, z - jitter * .43, x * 564 + z * 57);
      if (x % 2 === 0) addTree(x + .74, z < 0 ? z - 1.3 : z + 1.3, x * 183, 2.05);
    }
    if (cellZ <= 8 && x >= -1 && x <= maxX + 1 && x !== 1) {
      border.push(
        { at: [x, .18, -.62], size: [.08, .36, .085], color: bark(2) },
        { at: [x + .5, .22, -.62], size: [.99, .052, .043], color: bark(1) },
        { at: [x + .5, .098, -.62], size: [.99, .033, .041], color: bark(1) },
      );
    }
    if (x < -1 || x > maxX + 1) continue;
    for (let z = Math.max(-1, cellZ - 7); z <= Math.min(maxZ + 1, cellZ + 7); z++) {
      const r = noise(Math.imul(x, 58193) ^ Math.imul(z, 128981));
      const roll = r();
      if (roll < .19) {
        // A bed of one kind of flower, tucked to the side of the plot.
        const kind = art.flowers[Math.floor(r() * art.flowers.length)]!;
        addPlant(x + .26 + r() * .12, z - .2 + r() * .1, kind, .36, .32, .045);
        if (r() > .45) addPlant(x + .4 + r() * .08, z - .1 + r() * .08, kind, .3, .27, .05);
      } else if (roll < .46) {
        addPlant(x - .32 + r() * .2, z - .34 + r() * .08, art.tufts[Math.floor(r() * 2)]!, .24, .18, .07);
      }
    }
  }
  for (let z = Math.max(0, cellZ - 8); z <= Math.min(maxZ, cellZ + 8); z++) {
    for (const x of [-1.62, maxX + 1.64]) {
      if (Math.abs(x - cellX) < 10) addTree(x - noise(z * 79)() * .42, z * 1.04, z * 435 + x * 342);
    }
  }
  return <>
    <mesh position={[Math.floor(cellX / 4) * 4, -.012, Math.floor(cellZ / 4) * 4]} rotation-x={-Math.PI / 2}>
      <planeGeometry args={[40, 40]} /><meshLambertMaterial map={art.ground} />
    </mesh>
    {trees}{plants}<InstancedBlocks blocks={border} />
    <EntranceGate art={art} />
  </>;
});

function EmoteBubble({ art, emote, reduced }: { art: Art; emote: GardenEmote; reduced: boolean }) {
  const bubble = useRef<THREE.Sprite>(null);
  const elapsed = useRef(0);
  useEffect(() => { elapsed.current = 0; }, [emote]);
  useFrame((_, delta) => {
    if (!bubble.current) return;
    if (reduced) {
      bubble.current.position.set(0, .91, 0);
      bubble.current.scale.set(.36, .32, 1);
      bubble.current.rotation.z = 0;
      (bubble.current.material as THREE.SpriteMaterial).opacity = 1;
      return;
    }
    elapsed.current = Math.min(1.8, elapsed.current + Math.min(delta, .05));
    const progress = elapsed.current / 1.8;
    const intro = progress < .16 ? .62 + progress / .16 * .48 : 1;
    let scale = 1;
    let lift = 0;
    let rotation = 0;
    const time = elapsed.current;
    if (emote === 'wave') {
      scale = 1 + Math.sin(time * 10) * .055;
      lift = Math.sin(time * 5) * .07;
      rotation = Math.sin(time * 8) * .2;
    } else if (emote === 'heart') {
      scale = 1 + Math.max(0, Math.sin(time * 9)) * .22;
      lift = Math.sin(time * 4) * .025;
      rotation = Math.sin(time * 2.5) * .045;
    } else if (emote === 'flower') {
      scale = 1 + Math.sin(time * 4) * .07;
      lift = .055 + Math.sin(time * 3) * .045;
      rotation = time * .9;
    } else {
      scale = .78 + Math.abs(Math.sin(time * 11)) * .38;
      lift = .12 + Math.sin(time * 8) * .06;
      rotation = -time * 3.5;
    }
    bubble.current.position.y = .91 + lift;
    bubble.current.scale.set(.36 * intro * scale, .32 * intro * scale, 1);
    bubble.current.rotation.z = rotation;
    (bubble.current.material as THREE.SpriteMaterial).opacity = progress > .76 ? Math.max(0, 1 - (progress - .76) / .24) : 1;
  });
  return <sprite ref={bubble} position={[0, .91, 0]} scale={reduced ? [.36, .32, 1] : [.22, .2, 1]}>
    <spriteMaterial map={art.emote(emote)} transparent alphaTest={.08} depthWrite={false} />
  </sprite>;
}

function VisitorSprite({ art, x, z, direction, tone, emote, reduced }: {
  art: Art; x: number; z: number; direction: SceneDirection; tone: number; emote: GardenEmote | null; reduced: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const sprite = useRef<THREE.Sprite>(null);
  const initialized = useRef(false);
  const gait = useRef(new Gait());
  const emotePhase = useRef(0);
  const pose = useRef('');
  useEffect(() => { emotePhase.current = 0; }, [emote]);
  useFrame((_, delta) => {
    if (!group.current || !sprite.current) return;
    const pos = group.current.position;
    const distance = Math.hypot(pos.x - x, pos.z - z);
    const jump = distance > 2 || !initialized.current;
    const a = jump ? 1 : 1 - Math.exp(-18 * delta);
    initialized.current = true;
    pos.x += (x - pos.x) * a;
    pos.z += (z - pos.z) * a;
    // Remote steps arrive in bursts; animate from the distance actually covered on screen.
    const dt = Math.min(delta, .05);
    if (emote && !reduced) emotePhase.current += dt;
    else if (!emote) emotePhase.current = 0;
    const waveFrame = emote === 'wave' && !reduced ? Math.floor(emotePhase.current * 8) % 2 : 0;
    const next = gait.current.advance(jump ? 0 : distance * a, dt, reduced, emote === 'wave', waveFrame);
    const nextPose = personKey(tone, direction, next);
    if (pose.current !== nextPose) {
      (sprite.current.material as THREE.SpriteMaterial).map = art.person(tone, direction, next);
      pose.current = nextPose;
    }
    const gesture = emoteMotion(emote, reduced ? 0 : emotePhase.current);
    sprite.current.position.y = gesture.lift;
    sprite.current.scale.set(PERSON_SCALE.x * gesture.scale, PERSON_SCALE.y * gesture.scale, 1);
  });
  return <group ref={group}>
    <Shade art={art} width={.32} depth={.2} />
    <sprite ref={sprite} center={SPRITE_FEET} scale={[PERSON_SCALE.x, PERSON_SCALE.y, 1]}>
      <spriteMaterial map={art.person(tone, direction)} alphaTest={.4} />
    </sprite>
    {emote && <EmoteBubble art={art} emote={emote} reduced={reduced} />}
  </group>;
}

function Encounter({ art, encounter, reduced }: { art: Art; encounter: SceneEncounter; reduced: boolean }) {
  const effect = useRef<THREE.Group>(null);
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    if (!effect.current || reduced) return;
    elapsed.current += Math.min(delta, .1);
    effect.current.position.y = Math.sin(elapsed.current * 1.5) * .04;
    if (encounter.kind === 'fireflies') effect.current.rotation.y = elapsed.current * .19;
  });
  const { kind, x, z } = encounter;
  const turnTowardStone = encounter.focus
    ? Math.atan2(encounter.focus.x - x, encounter.focus.z - z) * .14
    : 0;
  const color = palette(art.css, 'light')(1);
  return <group position={[x, 0, z]} rotation-y={kind === 'watcher' || kind === 'mourner' ? turnTowardStone : 0}><group ref={effect}>
    {kind === 'ghost' && <sprite position={[0, .13, 0]} center={SPRITE_FEET} scale={[.47, .57, 1]}>
      <spriteMaterial map={art.ghost} transparent opacity={.93} depthWrite={false} />
    </sprite>}
    {kind === 'watcher' && <sprite position={[0, .13, 0]} center={SPRITE_FEET} scale={[.47, .57, 1]}>
      <spriteMaterial map={art.watcher} transparent opacity={.94} depthWrite={false} />
    </sprite>}
    {kind === 'mourner' && <sprite position={[0, .13, 0]} center={SPRITE_FEET} scale={[.4, .56, 1]}>
      <spriteMaterial map={art.mourner} transparent alphaTest={.35} depthWrite={false} />
    </sprite>}
    {kind === 'fireflies' && Array.from({ length: 13 }, (_, i) => <sprite key={i}
      position={[Math.sin(i * 12.23) * .59, .13 + (i % 5) * .11, Math.cos(i * 5.123) * .54]} scale={[.14, .14, 1]}>
      <spriteMaterial map={art.glow} transparent depthWrite={false} color={color} />
    </sprite>)}
    {kind === 'mist' && [0, 1, 2].map((i) => <sprite key={i}
      position={[(i - 1) * .38, .1 + .09 * i, .14 * i]} scale={[1.85, .31, 1]}>
      <spriteMaterial map={art.mist} opacity={.65} transparent depthWrite={false} />
    </sprite>)}
    {kind === 'message' && <group position-y={.18} rotation-z={.1}>
      <Block at={[0, 0, 0]} size={[.24, .17, .034]} color={palette(art.css, 'paper')()} />
      <Block at={[0, .02, .021]} size={[.13, .014, .012]} color={palette(art.css, 'bark')(1)} />
    </group>}
  </group></group>;
}

type AmbientParticleKind = 'petal' | 'leaf';
type AmbientParticle = { originX: number; x: number; y: number; z: number; speed: number; phase: number; drift: number };

function AmbientParticles({ kind, center }: { kind: AmbientParticleKind; center: ScenePosition }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = 18;
  const geometry = useMemo(() => new THREE.BoxGeometry(.065, .035, .018), []);
  const material = useMemo(() => new THREE.MeshBasicMaterial({
    color: kind === 'leaf' ? '#dca35c' : '#efc2ce',
    transparent: true,
    opacity: .78,
    depthWrite: false,
  }), [kind]);
  const particles = useRef<AmbientParticle[] | null>(null);
  if (particles.current === null) {
    const random = noise(kind === 'leaf' ? 443 : 293);
    particles.current = Array.from({ length: count }, () => {
      const originX = (random() - .5) * 9;
      return {
        originX,
        x: originX,
        y: .25 + random() * 4.1,
        z: (random() - .5) * 9,
        speed: .2 + random() * .22,
        phase: random() * Math.PI * 2,
        drift: .16 + random() * .42,
      } satisfies AmbientParticle;
    });
  }
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  useFrame((_, delta) => {
    if (!mesh.current) return;
    const activeParticles = particles.current;
    if (!activeParticles) return;
    const dt = Math.min(delta, .05);
    for (let index = 0; index < activeParticles.length; index++) {
      const particle = activeParticles[index]!;
      particle.phase += dt;
      particle.y -= particle.speed * dt;
      particle.x = particle.originX + Math.sin(particle.phase * 1.4) * particle.drift;
      if (particle.y < .05) {
        particle.y = 4.2;
        particle.phase = 0;
        particle.x = particle.originX;
      }
      dummy.position.set(particle.x, particle.y, particle.z);
      dummy.rotation.set(0, 0, Math.sin(particle.phase) * .4);
      const scale = .7 + Math.sin(particle.phase * 2) * .2;
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(index, dummy.matrix);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  return <group position={[center.x, 0, center.z]}>
    <instancedMesh ref={mesh} args={[geometry, material, count]} frustumCulled={false} />
  </group>;
}

// Pollen by day, a few warm specks by night. Anchored to the ground grid, not the
// player, so they hang in the air as you walk through them.
function Motes({ cellX, cellZ, color, night }: { cellX: number; cellZ: number; color: string; night: boolean }) {
  const count = 28;
  const seeds = useMemo(() => {
    const random = noise(911);
    return Array.from({ length: count }, () => ({
      x: (random() - .5) * 12, z: (random() - .5) * 9, y: random() * 1.5,
      rise: .04 + random() * .07, phase: random() * Math.PI * 2, drift: .08 + random() * .18,
    }));
  }, []);
  const positions = useMemo(() => new Float32Array(count * 3), []);
  const cloud = useRef<THREE.Points>(null);
  const clock = useRef(0);
  useFrame((_, delta) => {
    const target = cloud.current;
    if (!target) return;
    clock.current += Math.min(delta, .05);
    const t = clock.current;
    const points = target.geometry.getAttribute('position') as THREE.BufferAttribute;
    seeds.forEach((seed, index) => {
      points.setXYZ(index,
        seed.x + Math.sin(t * .6 + seed.phase) * seed.drift,
        .1 + (seed.y + t * seed.rise) % 1.5,
        seed.z + Math.cos(t * .45 + seed.phase) * seed.drift * .6);
    });
    points.needsUpdate = true;
    (target.material as THREE.PointsMaterial).opacity = night ? .45 + Math.sin(t * 1.9) * .3 : .62;
  });
  return <points ref={cloud} position={[cellX, 0, cellZ]} frustumCulled={false}>
    <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
    <pointsMaterial color={color} size={2} sizeAttenuation={false} transparent opacity={.62} depthWrite={false} />
  </points>;
}

function fitGardenCamera(camera: THREE.Camera, width: number, height: number) {
  if (camera instanceof THREE.OrthographicCamera) {
    camera.zoom = Math.max(25, Math.min(width / 4.4, height / 4.8));
    camera.updateProjectionMatrix();
  }
}

function World(props: HD2DSceneProps) {
  const { gl, camera, size } = useThree();
  const art = useMemo(() => makeArt(gl.domElement, props.roomSlug), [gl, props.roomSlug]);
  useEffect(() => () => art.dispose(), [art]);
  const keys = useRef(new Set<SceneDirection>());
  const nearby = useRef<string | null>(null);
  const current = useRef({ ...props.player });
  const lastReport = useRef({ ...props.player, direction: props.direction ?? 'south' });
  const sinceReport = useRef(0);
  const cameraReady = useRef(false);
  const cameraTarget = useRef(new THREE.Vector3());
  const self = useRef<THREE.Group>(null);
  const selfSprite = useRef<THREE.Sprite>(null);
  const selfPose = useRef('');
  const gait = useRef(new Gait());
  const pulse = useRef(1);
  const selfEmotePhase = useRef(0);
  const reducedMotion = useSyncExternalStore(watchMotion, readMotion, () => true);
  const occupied = useMemo(() => new Map(props.tombs.map((t) => [`${t.plot_x},${t.plot_z}`, t])), [props.tombs]);
  const bounds = useMemo(() => props.tombs.reduce((b, t) => ({
    x: Math.max(b.x, t.plot_x + 1), z: Math.max(b.z, t.plot_z + 1),
  }), { x: 22, z: 6 }), [props.tombs]);
  const cellX = Math.round(props.player.x);
  const cellZ = Math.round(props.player.z);
  const visible = useMemo(() => {
    const result: GardenTomb[] = [];
    const radiusX = Math.max(4, Math.min(13, Math.ceil(size.width / Math.max(1, size.height) * 3.5) + 2));
    for (let z = cellZ - 7; z <= cellZ + 7; z++) {
      for (let x = cellX - radiusX; x <= cellX + radiusX; x++) {
        const tomb = occupied.get(`${x},${z}`);
        if (tomb) result.push(tomb);
      }
    }
    return result;
  }, [cellX, cellZ, occupied, size.width, size.height]);
  const closest = useMemo(() => {
    let id: string | null = null;
    let best = INTERACTION_DISTANCE;
    for (const t of visible) {
      const d = Math.hypot(t.plot_x - props.player.x, t.plot_z - props.player.z);
      if (d < best) { best = d; id = t.id; }
    }
    return id;
  }, [props.player.x, props.player.z, visible]);
  const { onNearbyChange, onInteract, onSelect, onUnavailable, paused } = props;
  const actions = useRef({ onInteract: (id: string) => { pulse.current = 0; onInteract(id); }, onSelect });
  useLayoutEffect(() => {
    // A quick dip on interaction confirms the press before any panel opens.
    actions.current = { onInteract: (id: string) => { pulse.current = 0; onInteract(id); }, onSelect };
  }, [onInteract, onSelect]);
  useEffect(() => {
    nearby.current = closest;
    onNearbyChange?.(closest);
  }, [closest, onNearbyChange]);
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = () => onUnavailable?.();
    canvas.addEventListener('webglcontextlost', lost);
    return () => canvas.removeEventListener('webglcontextlost', lost);
  }, [gl, onUnavailable]);
  useEffect(() => {
    const held = keys.current;
    held.clear();
    if (paused) return;
    function down(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable="true"],dialog[open],[role="dialog"]')) return;
      const key = event.key.toLowerCase();
      const direction = KEY_DIRECTIONS[key];
      if (direction) { event.preventDefault(); held.add(direction); }
      else if (key === 'e' && nearby.current && !event.repeat) { event.preventDefault(); actions.current.onInteract(nearby.current); }
    }
    const up = (event: KeyboardEvent) => {
      const direction = KEY_DIRECTIONS[event.key.toLowerCase()];
      if (direction) held.delete(direction);
    };
    const clear = () => held.clear();
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    window.addEventListener('blur', clear); document.addEventListener('visibilitychange', clear);
    return () => {
      window.removeEventListener('keydown', down); window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear); document.removeEventListener('visibilitychange', clear);
      clear();
    };
  }, [paused]);
  useLayoutEffect(() => {
    // A directory jump or room change is authoritative; ignore echoes of our own movement.
    if (Math.hypot(lastReport.current.x - props.player.x, lastReport.current.z - props.player.z) > .075) {
      current.current = { ...props.player };
      lastReport.current = { ...props.player, direction: props.direction ?? 'south' };
      cameraReady.current = false;
    }
  }, [props.player, props.direction]);
  useEffect(() => { selfEmotePhase.current = 0; }, [props.emote]);
  useLayoutEffect(() => {
    fitGardenCamera(camera, size.width, size.height);
  }, [camera, size]);

  const clickStone = useCallback((id: string) => {
    if (paused) return;
    if (nearby.current === id) actions.current.onInteract(id);
    else actions.current.onSelect(id);
  }, [paused]);
  useFrame(({ camera: activeCamera }, delta) => {
    const dt = Math.min(delta, .05);
    const pos = current.current;
    let dx = 0, dz = 0;
    let facing = lastReport.current.direction;
    const has = (d: SceneDirection) => keys.current.has(d) || Boolean(props.touchDirections?.includes(d));
    if (!paused) {
      dx = Number(has('east')) - Number(has('west'));
      dz = Number(has('south')) - Number(has('north'));
    }
    let moved = false;
    const before = { x: pos.x, z: pos.z };
    if (dx || dz) {
      if (dx > 0 && dz > 0) facing = 'south-east';
      else if (dx > 0 && dz < 0) facing = 'north-east';
      else if (dx < 0 && dz > 0) facing = 'south-west';
      else if (dx < 0 && dz < 0) facing = 'north-west';
      else if (dx > 0) facing = 'east';
      else if (dx < 0) facing = 'west';
      else facing = dz > 0 ? 'south' : 'north';
      const step = dt * 1.18 / Math.hypot(dx, dz);
      const nx = THREE.MathUtils.clamp(pos.x + dx * step, 0, bounds.x);
      const nz = THREE.MathUtils.clamp(pos.z + dz * step, 0, bounds.z);
      const free = (x: number, z: number) => {
        const cx = Math.round(x), cz = Math.round(z);
        const tomb = occupied.get(`${cx},${cz}`);
        if (!tomb) return true;
        const { halfX, halfZ } = stoneFootprint(tomb.design);
        return Math.abs(cx - x) >= halfX || Math.abs(cz - z) >= halfZ;
      };
      if (free(nx, pos.z)) { moved ||= nx !== pos.x; pos.x = nx; }
      if (free(pos.x, nz)) { moved ||= nz !== pos.z; pos.z = nz; }
    }
    sinceReport.current += dt;
    const x = Math.round(pos.x * 10) / 10, z = Math.round(pos.z * 10) / 10;
    const old = lastReport.current;
    if ((sinceReport.current >= .1 || !moved) && (old.x !== x || old.z !== z || old.direction !== facing)) {
      sinceReport.current = 0; lastReport.current = { x, z, direction: facing }; props.onMove({ x, z }, facing);
    }
    if (self.current) self.current.position.set(pos.x, 0, pos.z);
    if (props.emote && !reducedMotion) selfEmotePhase.current += dt;
    else if (!props.emote) selfEmotePhase.current = 0;
    if (selfSprite.current) {
      const waveFrame = props.emote === 'wave' && !reducedMotion ? Math.floor(selfEmotePhase.current * 8) % 2 : 0;
      // Frames follow the distance really covered, so pushing into a stone does not moonwalk.
      const covered = Math.hypot(pos.x - before.x, pos.z - before.z);
      const pose = gait.current.advance(covered, dt, reducedMotion, props.emote === 'wave', waveFrame);
      const gesture = emoteMotion(props.emote ?? null, reducedMotion ? 0 : selfEmotePhase.current);
      let squashX = 1, squashY = 1;
      if (pulse.current < 1) {
        pulse.current = reducedMotion ? 1 : Math.min(1, pulse.current + dt / .3);
        const dip = Math.sin(pulse.current * Math.PI) * .1;
        squashX = 1 + dip * .6; squashY = 1 - dip;
      }
      selfSprite.current.position.y = gesture.lift;
      selfSprite.current.scale.set(PERSON_SCALE.x * gesture.scale * squashX, PERSON_SCALE.y * gesture.scale * squashY, 1);
      const nextPose = personKey(props.tone ?? 0, facing, pose);
      if (selfPose.current !== nextPose) {
        (selfSprite.current.material as THREE.SpriteMaterial).map = art.person(props.tone ?? 0, facing, pose);
        selfPose.current = nextPose;
      }
    }
    const ease = !cameraReady.current || reducedMotion ? 1 : 1 - Math.exp(-8 * dt);
    const target = cameraTarget.current.set(pos.x + 1.3, 5.6, pos.z + 7.5);
    activeCamera.position.lerp(target, ease);
    activeCamera.lookAt(pos.x, .12, pos.z);
    cameraReady.current = true;
  });
  const sky = palette(art.css, 'sky')();
  const light = palette(art.css, 'light');
  const period = props.ambience?.period ?? 'day';
  const night = period === 'night';
  const lightIntensity = night ? .48 : period === 'dawn' || period === 'dusk' ? 1.08 : 1.35;
  const hemisphereIntensity = night ? .72 : period === 'dawn' || period === 'dusk' ? 1.3 : 1.7;
  const particleKind: AmbientParticleKind | null = props.ambience?.weather !== 'rain' && props.ambience?.season === 'autumn'
      ? 'leaf'
      : props.ambience?.weather !== 'rain' && props.ambience?.season === 'spring'
        ? 'petal'
        : null;
  const candle = visible.find((tomb) => tomb.id === closest && tomb.candle_count > 0);
  return <>
    <color attach="background" args={[sky]} /><fog attach="fog" args={[sky, 11, 22]} />
    <hemisphereLight args={[palette(art.css, 'paper')(), palette(art.css, 'turf')(2), hemisphereIntensity]} />
    <directionalLight color={palette(art.css, 'paper')()} intensity={lightIntensity} position={[-4, 9, 5]} />
    {candle && candle.candle_count > 0 && <pointLight position={[candle.plot_x - .19, .23, candle.plot_z + .2]} color={light(0)} intensity={.33} distance={1} />}
    <Landscape art={art} cellX={cellX} cellZ={cellZ} maxX={bounds.x} maxZ={bounds.z} still={reducedMotion} />
    {visible.map((tomb) => <Gravestone key={tomb.id} tomb={tomb} art={art}
      marked={tomb.id === closest || tomb.id === props.selectedId}
      near={tomb.id === closest && !paused}
      flowerMoment={tomb.id === props.flowerMomentId}
      reduced={reducedMotion}
      onClick={clickStone} />)}
    {props.showAvatar !== false && <group ref={self}><Shade art={art} width={.34} depth={.21} />
      <sprite ref={selfSprite} center={SPRITE_FEET} scale={[PERSON_SCALE.x, PERSON_SCALE.y, 1]}>
        <spriteMaterial map={art.person(props.tone ?? 0, props.direction ?? 'south')} alphaTest={.4} />
      </sprite>
      {props.emote && <EmoteBubble art={art} emote={props.emote} reduced={reducedMotion} />}
    </group>}
    {(props.visitors ?? []).filter((v) => Math.abs(v.x - cellX) < 10 && Math.abs(v.z - cellZ) < 8).map((v) =>
      <VisitorSprite key={v.visitorId} art={art} x={v.x} z={v.z} direction={v.direction}
        tone={v.tone} emote={v.emote} reduced={reducedMotion} />)}
    {props.encounter && <Encounter art={art} encounter={props.encounter} reduced={reducedMotion} />}
    {particleKind && !reducedMotion && <AmbientParticles key={particleKind} kind={particleKind} center={props.player} />}
    {props.ambience?.weather !== 'rain' && !reducedMotion && <Motes
      cellX={Math.floor(cellX / 4) * 4} cellZ={Math.floor(cellZ / 4) * 4}
      color={night ? light(0) : palette(art.css, 'paper')()} night={night} />}
  </>;
}

class SceneBoundary extends Component<{ onUnavailable?: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onUnavailable?.(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function watchMotion(onChange: () => void) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
function readMotion() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

export default function HD2DScene(props: HD2DSceneProps) {
  return <div
    className={styles.scene}
    data-room={props.roomSlug}
    data-period={props.ambience?.period ?? 'day'}
    data-season={props.ambience?.season ?? 'spring'}
    data-weather={props.ambience?.weather ?? 'clear'}
    aria-hidden="true"
  >
    <SceneBoundary onUnavailable={props.onUnavailable}>
      <Canvas orthographic dpr={[1, 1.25]} flat camera={{ near: .1, far: 40 }} gl={{ antialias: false, alpha: false }}>
        <World {...props} />
      </Canvas>
    </SceneBoundary>
  </div>;
}
