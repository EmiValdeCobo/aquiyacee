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

function treeTexture(css: CSSStyleDeclaration, variant: number, willow: boolean) {
  const leaf = palette(css, 'woods');
  const bark = palette(css, 'bark');
  const petal = palette(css, 'blossom');
  const random = noise(173 + variant * 273);
  return paint(80, 96, (pen) => {
    // Stepped clusters keep the silhouette intact at both phone and desktop zoom.
    const cluster = (x: number, y: number, rx: number, ry: number, color: string) => {
      for (let row = -ry; row <= ry; row += 2) {
        const span = Math.ceil(rx * Math.sqrt(Math.max(0, 1 - (row / ry) ** 2)) / 2) * 2;
        rect(pen, color, x - span, y + row, span * 2, 2);
      }
    };
    rect(pen, bark(0), 34, 48, 12, 46);
    rect(pen, bark(1), 36, 60, 7, 32);
    rect(pen, bark(2), 36, 75, 2, 17);
    rect(pen, bark(0), 31, 91, 18, 3);
    for (let i = 0; i < 14; i++) {
      rect(pen, bark(1), 24 + i, 55 + i, 3, 3);
      rect(pen, bark(2), 53 - i, 51 + i, 3, 3);
    }
    if (variant === 1) {
      for (let level = 0; level < 5; level++) {
        const base = 72 - level * 12;
        const radius = 26 - level * 4;
        for (let j = 0; j < 27; j += 2) {
          const w = Math.floor((j + 2) / 28 * radius);
          rect(pen, leaf(1), 40 - w, base - 25 + j, w * 2, 3);
          rect(pen, leaf(2 + Number(j < 13)), 40 - w, base - 25 + j, Math.max(1, w * 1.22), 2);
          if (j > 18) rect(pen, leaf(3), 40 - w + 2, base - 25 + j, 3, 2);
        }
      }
    } else {
      const lobes = [[18, 52, 16], [42, 54, 23], [61, 49, 16], [15, 40, 14],
        [56, 35, 19], [26, 31, 20], [41, 23, 19], [42, 42, 20]];
      for (const [cx = 40, cy = 35, r = 18] of lobes) {
        cluster(cx, cy + 3, r, r, leaf(0));
        cluster(cx, cy, r, r - 1, leaf(1));
        cluster(cx - 2, cy - 3, r - 2, r - 4, leaf(2));
        cluster(cx - 4, cy - 6, r - 5, r - 7, leaf(3));
        for (let i = 0; i < 42; i++) {
          const x = (random() * 2 - 1) * r;
          const y = (random() * 2 - 1) * r;
          if (x * x + y * y > (r - 2) ** 2) continue;
          const c = variant === 2 && random() > .48 ? petal(Math.floor(random() * 3)) : leaf(y < 0 ? 4 : 2);
          rect(pen, c, cx + x, cy + y, 2 + random() * 3, 2);
          rect(pen, c, cx + x + 1, cy + y - 1, 2, 1);
        }
      }
      if (willow) {
        for (let i = 0; i < 39; i++) {
          const x = 7 + random() * 65;
          const y = 42 + random() * 11;
          const length = 9 + random() * 25;
          const shade = leaf(i % 3 + 2);
          for (let j = 0; j < length; j += 3) {
            rect(pen, shade, x + Math.sin(j / 11) * 2, y + j, j + 5 < length ? 3 : 1, 3);
          }
        }
      }
    }
  });
}

function personTexture(css: CSSStyleDeclaration, tone: number, direction: SceneDirection, waving: boolean, stride: number, waveFrame: number) {
  const p = palette(css, 'person');
  const look = ((tone % 8) + 8) % 8;
  const coat = palette(css, 'clothing')(look);
  const facesWest = direction === 'west' || direction.endsWith('-west');
  const side = direction === 'east' || direction === 'west' || direction.endsWith('-east') || direction.endsWith('-west');
  const back = direction === 'north' || direction.startsWith('north-');
  return paint(20, 28, (pen) => {
    if (facesWest) { pen.translate(20, 0); pen.scale(-1, 1); }
    if (direction.includes('-')) pen.transform(1, 0, direction.endsWith('east') ? .07 : -.07, 1, 0, 0);
    // Boots, coat, satchel, face and hair, ordered from back to front.
    const leftStep = stride === 1 ? -1 : stride === 2 ? 1 : 0;
    const rightStep = stride === 1 ? 1 : stride === 2 ? -1 : 0;
    rect(pen, p(0), 5 + leftStep, 22 + (leftStep < 0 ? 0 : leftStep), 4, 5);
    rect(pen, p(0), 11 + rightStep, 22 + (rightStep < 0 ? 0 : rightStep), 4, 5);
    rect(pen, p(7), 6 + leftStep, 23 + (leftStep < 0 ? 0 : leftStep), 2, 2);
    rect(pen, p(7), 12 + rightStep, 23 + (rightStep < 0 ? 0 : rightStep), 2, 2);
    rect(pen, p(0), 4, 14, 12, 9); rect(pen, p(0), 3, 20, 14, 3);
    rect(pen, coat, 5, 15, 10, 7); rect(pen, coat, 4, 19, 12, 2);
    rect(pen, p(2), 5, 16, 2, 5);
    for (let j = 0; j < 6; j++) rect(pen, p(2), 7 + j, 20 - j, 2, 2);
    rect(pen, p(1), 4, 20, 5, 4); rect(pen, p(2), 4, 20, 5, 2);
    rect(pen, p(0), 2, 15, 3, 6); rect(pen, coat, 2, 16, 3, 3); rect(pen, p(4), 3, 19, 2, 2);
    const raisedHand = waving ? (waveFrame % 2 === 0 ? 9 : 7) : 19;
    rect(pen, p(0), 15, waving ? raisedHand : 15, 3, 7);
    rect(pen, p(4), 15, raisedHand, 2, 3); rect(pen, coat, 15, waving ? raisedHand + 3 : 15, 2, 4);
    if (side) {
      rect(pen, p(0), 5, 4, 11, 10);
      rect(pen, p(4), 9, 7, 7, 7);
      rect(pen, p(1), 5, 5, 5, 8);
      rect(pen, p(0), 13, 8, 1, 2);
      rect(pen, p(4), 15, 9, 2, 2);
      rect(pen, p(3), 10, 12, 3, 1);
    } else {
      rect(pen, p(0), 5, 4, 10, 10); rect(pen, p(0), 7, 12, 6, 3);
      rect(pen, back ? p(1) : p(4), 6, 6, 9, 7);
      if (!back) {
        rect(pen, p(5), 7, 8, 7, 3);
        rect(pen, p(0), direction === 'south' ? 7 : 12, 9, 1, 2);
        if (direction === 'south') rect(pen, p(0), 12, 9, 1, 2);
        rect(pen, p(3), 9, 12, 3, 1);
      }
      rect(pen, p(0), 7, 2, 6, 2); rect(pen, p(1), 5, 4, 10, 3);
      rect(pen, p(2), 6, 4, 5, 1); rect(pen, p(1), 5, 7, 2, 4);
      if (back) rect(pen, p(2), 7, 10, 5, 1);
    }
    rect(pen, p(5), 7, 14, 6, 1);
    if (look === 0) {
      rect(pen, palette(css, 'blossom')(2), 14, 5, 2, 2);
      rect(pen, palette(css, 'blossom')(3), 15, 4, 1, 1);
    } else if (look === 1) {
      rect(pen, p(1), 5, 2, 10, 2); rect(pen, coat, 6, 1, 8, 2);
    } else if (look === 2) {
      rect(pen, p(1), 3, 16, 3, 5); rect(pen, coat, 3, 17, 2, 3);
    } else if (look === 3) {
      rect(pen, palette(css, 'blossom')(2), 5, 13, 2, 2);
      rect(pen, palette(css, 'blossom')(3), 6, 12, 1, 1);
    } else if (look === 4) {
      rect(pen, palette(css, 'woods')(2), 5, 13, 10, 3);
      rect(pen, palette(css, 'woods')(3), 13, 14, 2, 4);
    } else if (look === 5) {
      rect(pen, p(1), 5, 2, 10, 3); rect(pen, coat, 6, 1, 8, 3);
      rect(pen, p(2), 6, 4, 8, 1);
    } else if (look === 6) {
      rect(pen, palette(css, 'blossom')(2), 5, 4, 10, 2);
      rect(pen, coat, 7, 2, 6, 2);
    } else {
      rect(pen, palette(css, 'blossom')(2), 5, 4, 2, 2);
      rect(pen, palette(css, 'blossom')(3), 7, 3, 2, 2);
      rect(pen, palette(css, 'blossom')(2), 9, 4, 2, 2);
      rect(pen, palette(css, 'blossom')(3), 12, 3, 2, 2);
    }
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
    person(tone: number, direction: SceneDirection, waving: boolean, stride = 0, waveFrame = 0) {
      const key = `${tone % 8}/${direction}/${waving}/${stride}/${waveFrame}`;
      let texture = people.get(key);
      if (!texture) { texture = keep(personTexture(css, tone, direction, waving, stride, waveFrame)); people.set(key, texture); }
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

function Lamp({ art, height = .84 }: { art: Art; height?: number }) {
  const metal = palette(art.css, 'metal')();
  const light = palette(art.css, 'light');
  return <group>
    <Block at={[0, height / 2, 0]} size={[.055, height, .055]} color={metal} />
    <Block at={[0, height - .03, 0]} size={[.19, .045, .16]} color={metal} />
    <mesh position-y={height + .075}><boxGeometry args={[.13, .17, .11]} /><meshBasicMaterial color={light(0)} /></mesh>
    <Block at={[0, height + .18, 0]} size={[.2, .045, .17]} color={metal} />
    <sprite position-y={height + .075} scale={[.53, .53, 1]}>
      <spriteMaterial map={art.glow} transparent depthWrite={false} opacity={.68} />
    </sprite>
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

const Gravestone = memo(function Gravestone({ tomb, art, marked, flowerMoment, reduced, onClick }: {
  tomb: GardenTomb; art: Art; marked: boolean; flowerMoment: boolean; reduced: boolean; onClick: (id: string) => void;
}) {
  const body = art.stone(tomb.palette, 'stone');
  const edge = art.stone(tomb.palette, 'edge');
  const ink = art.stone(tomb.palette, 'engrave');
  const slab = tomb.design === 'slab';
  const pillar = tomb.design === 'obelisk';
  const width = slab ? .56 : pillar ? .24 : .4;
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
    <group rotation-y={(tomb.rotation % 4 - 1.5) * .07} rotation-z={tomb.design === 'old' ? .065 : 0}>
      <InstancedBlocks blocks={blocks} />
      {pillar && <mesh position-y={height + .16} rotation-y={Math.PI / 4}><coneGeometry args={[width * .7, .16, 4]} /><meshLambertMaterial color={edge} /></mesh>}
    </group>
    {tomb.candle_count > 0 && <group position={[-.19, 0, .2]}>
      <Block at={[0, .055, 0]} size={[.062, .11, .062]} color={palette(art.css, 'paper')()} />
      <mesh position-y={.133}><octahedronGeometry args={[.026, 0]} /><meshBasicMaterial color={palette(art.css, 'light')(1)} /></mesh>
      <sprite position-y={.14} scale={[.31, .31, 1]}><spriteMaterial map={art.glow} transparent depthWrite={false} /></sprite>
    </group>}
    {(tomb.flower_count > 0 || flowerMoment) && (
      <FlowerOffering art={art} count={Math.max(1, tomb.flower_count)} highlighted={flowerMoment} reduced={reduced} />
    )}
    {marked && <StoneName art={art} name={tomb.project_name} height={height + .14} />}
  </group>;
});

// Only decorate the part of the garden around the camera. Coordinates seed the
// art so trees and landmarks remain the same when guests reconnect or walk back.
const Landscape = memo(function Landscape({ art, cellX, cellZ, maxX, maxZ }: {
  art: Art; cellX: number; cellZ: number; maxX: number; maxZ: number;
}) {
  const trees: ReactNode[] = [];
  const border: BlockSpec[] = [];
  const bark = palette(art.css, 'bark');
  const petals = palette(art.css, 'blossom'), stems = palette(art.css, 'woods');
  const addTree = (x: number, z: number, seed: number, size = 1.5) => {
    const random = noise(seed);
    const height = size + random() * .45;
    const texture = art.trees[Math.floor(random() * 3)]!;
    trees.push(<group key={`tree-${x}-${z}`} position={[x, 0, z]}>
      <Shade art={art} width={height * .73} depth={height * .52} />
      <sprite center={SPRITE_FEET} scale={[height * 80 / 96, height, 1]}>
        <spriteMaterial map={texture} alphaTest={.42} />
      </sprite>
    </group>);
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
      if (r() > .19) continue;
      for (let i = 0; i < 10; i++) {
        const bx = x + .23 + r() * .16, bz = z - .23 + r() * .14, h = .04 + r() * .07;
        border.push({ at: [bx, h / 2, bz], size: [.014, h, .014], color: stems(1) });
        border.push({ at: [bx, h, bz], size: [.032, .023, .031], color: petals(Math.floor(r() * 4)) });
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
    {trees}<InstancedBlocks blocks={border} />
    <group position={[1.51, 0, -.59]}>
      <Lamp art={art} />
      <group position-x={.46}><Lamp art={art} /></group>
      <Block at={[.23, 1.13, 0]} size={[.78, .095, .14]} color={bark(2)} />
      <Block at={[.23, 1.22, 0]} size={[.61, .08, .18]} color={bark(1)} />
    </group>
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
  const phase = useRef(0);
  const emotePhase = useRef(0);
  const pose = useRef('');
  useEffect(() => { emotePhase.current = 0; }, [emote]);
  useFrame((_, delta) => {
    if (!group.current || !sprite.current) return;
    const pos = group.current.position;
    const distance = Math.hypot(pos.x - x, pos.z - z);
    const a = distance > 2 || !initialized.current ? 1 : 1 - Math.exp(-18 * delta);
    initialized.current = true;
    pos.x += (x - pos.x) * a;
    pos.z += (z - pos.z) * a;
    const moving = distance > .025 && !reduced;
    if (moving) phase.current += Math.min(delta, .05) * 10;
    if (emote && !reduced) emotePhase.current += Math.min(delta, .05);
    else if (!emote) emotePhase.current = 0;
    const stride = moving ? 1 + (Math.floor(phase.current / Math.PI) % 2) : 0;
    const waveFrame = emote === 'wave' && !reduced ? Math.floor(emotePhase.current * 8) % 2 : 0;
    const nextPose = `${tone}/${direction}/${emote === 'wave'}/${stride}/${waveFrame}`;
    if (pose.current !== nextPose) {
      (sprite.current.material as THREE.SpriteMaterial).map = art.person(tone, direction, emote === 'wave', stride, waveFrame);
      pose.current = nextPose;
    }
    const stepBounce = moving ? Math.abs(Math.sin(phase.current * 2)) * .035 : 0;
    const gesture = emoteMotion(emote, reduced ? 0 : emotePhase.current);
    sprite.current.position.y = stepBounce + gesture.lift;
    sprite.current.scale.set(.39 * gesture.scale, .546 * gesture.scale, 1);
  });
  return <group ref={group}>
    <Shade art={art} width={.31} depth={.2} />
    <sprite ref={sprite} center={SPRITE_FEET} scale={[.39, .546, 1]}>
      <spriteMaterial map={art.person(tone, direction, emote === 'wave')} alphaTest={.4} />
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
  const walk = useRef(0);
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
  const actions = useRef({ onInteract, onSelect });
  useLayoutEffect(() => { actions.current = { onInteract, onSelect }; }, [onInteract, onSelect]);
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
        return !occupied.has(`${cx},${cz}`) || Math.abs(cx - x) >= .255 || Math.abs(cz - z) >= .17;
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
      const walking = moved && !reducedMotion;
      if (walking) walk.current += dt * 10;
      const stride = walking ? 1 + (Math.floor(walk.current / Math.PI) % 2) : 0;
      const waveFrame = props.emote === 'wave' && !reducedMotion ? Math.floor(selfEmotePhase.current * 8) % 2 : 0;
      const gesture = emoteMotion(props.emote ?? null, reducedMotion ? 0 : selfEmotePhase.current);
      const stepBounce = walking ? Math.abs(Math.sin(walk.current * 2)) * .035 : 0;
      selfSprite.current.position.y = gesture.lift + stepBounce;
      selfSprite.current.scale.set(.4 * gesture.scale, .56 * gesture.scale, 1);
      const nextPose = `${props.tone ?? 0}/${facing}/${props.emote === 'wave'}/${stride}/${waveFrame}`;
      if (selfPose.current !== nextPose) {
        (selfSprite.current.material as THREE.SpriteMaterial).map = art.person(props.tone ?? 0, facing, props.emote === 'wave', stride, waveFrame);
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
    <Landscape art={art} cellX={cellX} cellZ={cellZ} maxX={bounds.x} maxZ={bounds.z} />
    {visible.map((tomb) => <Gravestone key={tomb.id} tomb={tomb} art={art}
      marked={tomb.id === closest || tomb.id === props.selectedId}
      flowerMoment={tomb.id === props.flowerMomentId}
      reduced={reducedMotion}
      onClick={clickStone} />)}
    {props.showAvatar !== false && <group ref={self}><Shade art={art} width={.34} depth={.21} />
      <sprite ref={selfSprite} center={SPRITE_FEET} scale={[.4, .56, 1]}>
        <spriteMaterial map={art.person(props.tone ?? 0, props.direction ?? 'south', props.emote === 'wave')} alphaTest={.4} />
      </sprite>
      {props.emote && <EmoteBubble art={art} emote={props.emote} reduced={reducedMotion} />}
    </group>}
    {(props.visitors ?? []).filter((v) => Math.abs(v.x - cellX) < 10 && Math.abs(v.z - cellZ) < 8).map((v) =>
      <VisitorSprite key={v.visitorId} art={art} x={v.x} z={v.z} direction={v.direction}
        tone={v.tone} emote={v.emote} reduced={reducedMotion} />)}
    {props.encounter && <Encounter art={art} encounter={props.encounter} reduced={reducedMotion} />}
    {particleKind && !reducedMotion && <AmbientParticles key={particleKind} kind={particleKind} center={props.player} />}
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
