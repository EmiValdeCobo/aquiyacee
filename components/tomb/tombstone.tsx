import { Constants } from '@/lib/database.types';

type Design = (typeof Constants.public.Enums.tomb_design)[number];
type Palette = (typeof Constants.public.Enums.tomb_palette)[number];

type TombstoneProps = {
  name: string;
  username: string;
  design: Design;
  palette: Palette;
  size?: 'small' | 'large';
};

const SHAPES: Record<Design, string> = {
  classic: 'M28 190V62a52 52 0 0 1 104 0v128Z',
  slab: 'M14 76h132v114H14z',
  obelisk: 'M80 10l48 52v128H32V62Z',
  pixel: 'M28 20h104v20h20v120h-20v30H28v-30H8V40h20Z',
};

function shorten(value: string, maxLength: number): string {
  const characters = [...value];
  return characters.length > maxLength
    ? `${characters.slice(0, maxLength - 1).join('')}…`
    : value;
}

export function Tombstone({ name, username, design, palette, size = 'large' }: TombstoneProps) {
  const isSlab = design === 'slab';
  const nameY = isSlab ? 128 : design === 'obelisk' ? 128 : 112;
  const usernameY = nameY + 22;

  return (
    <svg
      className={`tombstone tombstone-${size} tombstone-${design} palette-${palette}`}
      viewBox="0 0 160 200"
      aria-hidden="true"
      focusable="false"
    >
      <path className="tombstone-stone" d={SHAPES[design]} />
      <text className="tombstone-name" x="80" y={nameY} textAnchor="middle" textLength="112" lengthAdjust="spacingAndGlyphs">
        {shorten(name, 18)}
      </text>
      <text className="tombstone-username" x="80" y={usernameY} textAnchor="middle" textLength="100" lengthAdjust="spacingAndGlyphs">
        @{shorten(username, 15)}
      </text>
    </svg>
  );
}
