import { Constants } from '@/lib/database.types';
import type { TombDesign } from '@/lib/tomb-designs';
import styles from './tombstone.module.css';

type Design = TombDesign;
type Palette = (typeof Constants.public.Enums.tomb_palette)[number];

type TombstoneProps = {
  name: string;
  design: Design;
  palette: Palette;
  createdAt?: string;
  candleCount?: number;
  flowerCount?: number;
  size?: 'small' | 'large';
};

const SHAPES: Record<Design, string> = {
  arch: 'M28 235V95a72 72 0 0 1 144 0v140Z',
  classic: 'M28 235V95a72 72 0 0 1 144 0v140Z',
  cross: 'M78 22h44v54h47v48h-47v28h55v83H23v-83h55v-28H31V76h47Z',
  celtic: 'M78 22h44v54h47v48h-47v28h55v83H23v-83h55v-28H31V76h47Z',
  old: 'M34 235 30 112Q29 61 94 49l76 14-3 172Z',
  obelisk: 'M30 235V78L100 18l70 60v157Z',
  gothic: 'M28 235V119Q28 68 100 20q72 48 72 99v116Z',
  slab: 'M18 92Q18 76 34 76h132q16 0 16 16v143H18Z',
  pixel: 'M38 34h124v20h20v132h-20v34H38v-34H18V54h20Z',
};

const FRAMES: Partial<Record<Design, string>> = {
  arch: 'M42 222V98a58 58 0 0 1 116 0v124Z',
  classic: 'M42 222V98a58 58 0 0 1 116 0v124Z',
  old: 'M46 220 43 116q0-48 53-57l55 10-2 151Z',
  obelisk: 'M45 222V86l55-48 55 48v136Z',
  gothic: 'M43 222V119q0-38 57-77 57 39 57 77v103Z',
  slab: 'M31 217V99h138v118Z',
  pixel: 'M48 57h104v18h18v112h-18v18H48v-18H30V75h18Z',
};

function splitName(value: string): [string, string] {
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['', ''];

  let first = '';
  const rest: string[] = [];
  for (const word of words) {
    if (!first) {
      first = word;
      if (first.length > 16) {
        first = `${first.slice(0, 15)}…`;
      }
    } else if (`${first} ${word}`.length <= 16) {
      first = `${first} ${word}`;
    } else {
      rest.push(word);
    }
  }

  const second = rest.join(' ');
  return [first, second.length > 16 ? `${second.slice(0, 15)}…` : second];
}

function visibleOfferings(count: number, max: number): number {
  if (count <= 0) return 0;
  return Math.min(max, Math.max(1, Math.ceil(Math.log10(count + 1))));
}

export function Tombstone({
  name,
  design,
  palette,
  createdAt,
  candleCount = 0,
  flowerCount = 0,
  size = 'large',
}: TombstoneProps) {
  const [lineOne, lineTwo] = splitName(name);
  const burialYear = createdAt?.slice(0, 4);
  const candles = visibleOfferings(candleCount, 3);
  const flowers = visibleOfferings(flowerCount, 3);
  const frame = FRAMES[design];
  const nameY = design === 'slab' ? 151 : design === 'cross' || design === 'celtic' ? 181 : 148;
  const ripY = design === 'cross' || design === 'celtic' ? 160 : 123;

  return (
    <svg
      className={`tombstone tombstone-${size} tombstone-${design} palette-${palette}`}
      viewBox="0 0 200 260"
      aria-hidden="true"
      focusable="false"
    >
      <path className="tombstone-shadow" d={SHAPES[design]} transform="translate(0 5)" />
      <path className="tombstone-stone" d={SHAPES[design]} />
      {frame && <path className="tombstone-frame" d={frame} />}

      {(design === 'arch' || design === 'classic') && (
        <path className="tombstone-carving" d="M71 82q29-31 58 0M57 91h86" />
      )}
      {design === 'obelisk' && (
        <path className="tombstone-carving" d="M100 39l12 14-12 14-12-14Z" />
      )}
      {design === 'celtic' && <circle className="tombstone-celtic-ring" cx="100" cy="79" r="24" />}
      {design === 'old' && <path className="tombstone-crack" d="m138 79-9 14 8 5-14 19m-86 47 12 11-8 15" />}
      {design === 'pixel' && (
        <path className="tombstone-carving tombstone-pixel-mark" d="M77 79h12v12H77zm34 0h12v12h-12z" />
      )}

      <g className={styles.ghostReveal} transform="translate(153 72)" aria-hidden="true" pointerEvents="none">
        <path className={styles.ghostBody} d="M1 29V14a12 12 0 0 1 24 0v15l-4-3-4 3-4-3-4 3-4-3Z" />
        <circle className={styles.ghostFace} cx="9" cy="14" r="1.5" />
        <circle className={styles.ghostFace} cx="17" cy="14" r="1.5" />
        <path className={styles.ghostFace} d="M11 20q2 2 4 0" />
      </g>

      <text className="tombstone-rip" x="100" y={ripY} textAnchor="middle">R.I.P.</text>
      <text className="tombstone-name" x="100" y={nameY} textAnchor="middle">
        <tspan x="100">{lineOne}</tspan>
        {lineTwo && <tspan x="100" dy="17">{lineTwo}</tspan>}
      </text>
      {burialYear && <text className="tombstone-year" x="100" y={nameY + (lineTwo ? 37 : 23)} textAnchor="middle">{burialYear}</text>}

      <path className="tombstone-mound" d="M18 238q27-8 54 0 28-8 56 0 27-7 54 0v7H18Z" />
      <path className="tombstone-moss" d="M26 237q4-8 8 0m3 0q4-12 8 0m112 0q4-10 8 0m4 0q4-7 8 0" />

      {Array.from({ length: candles }, (_, index) => {
        const x = 54 + index * 12;
        return (
          <g className="tombstone-candle" key={`candle-${index}`} transform={`translate(${x} 0)`}>
            <path className="tombstone-flame" d="M0 246c-5-5 1-8 1-12 5 4 6 8 2 12Z" />
            <path className="tombstone-wax" d="M-3 247h7v10h-7z" />
          </g>
        );
      })}
      {Array.from({ length: flowers }, (_, index) => {
        const x = 138 + index * 12;
        return (
          <g className="tombstone-flower" key={`flower-${index}`} transform={`translate(${x} 0)`}>
            <path className="tombstone-stem" d="M0 255v-10m0 5-4-3m4 1 4-3" />
            <circle cx="0" cy="243" r="2.2" />
            <circle cx="-3" cy="243" r="2" />
            <circle cx="3" cy="243" r="2" />
            <circle cx="0" cy="240" r="2" />
            <circle className="tombstone-flower-center" cx="0" cy="243" r="1.2" />
          </g>
        );
      })}
    </svg>
  );
}
