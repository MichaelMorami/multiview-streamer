// The buttons of a stream: in its corner while it shows only its video, or in a strip above its whole page.
import type { Rect } from './layout';
import type { Pins } from './pins';

/** The address is always in the strip, and never in the corner. */
export const STREAM_BUTTONS = [
  'back',
  'forward',
  'reload',
  'address',
  'sound',
  'star',
  'whole',
  'ads',
] as const;
export type StreamButton = (typeof STREAM_BUTTONS)[number];
export type StreamControlName = Exclude<StreamButton, 'address'>;

export const DEFAULT_STREAM_BUTTONS: Pins<StreamButton> = {
  order: STREAM_BUTTONS,
  shown: ['back', 'forward', 'reload', 'sound', 'star', 'whole'],
};

/** Between the corner of a stream and its buttons. */
export const CORNER_GAP = 8;
export const STRIP_HEIGHT = 30;

/** What the strip above a whole page leaves of its place. */
export const belowStrip = (rect: Rect): Rect => {
  const height = Math.max(1, rect.height - STRIP_HEIGHT);
  return { ...rect, y: rect.y + rect.height - height, height };
};
export const withStrip = (rect: Rect): Rect => ({
  ...rect,
  y: rect.y - STRIP_HEIGHT,
  height: rect.height + STRIP_HEIGHT,
});

/** The widths of what is in both, with the gap after it. See src/ui/stream-bar.css. */
const BUTTON = 29;
const PERCENT = 33;
const AROUND_VOLUME = 8;
const LEAST_ADDRESS = 120;
const EDGES = { corner: 5, strip: 9 };
/** The volume bar of a small stream is shorter, and then without its number, which its tooltip says too. */
const SOUNDS = [
  { volume: 66, percent: true },
  { volume: 40, percent: true },
  { volume: 40, percent: false },
  { volume: 0, percent: false },
];

export interface StreamBar {
  buttons: StreamButton[];
  /** How wide the volume bar is. 0 is without one. */
  volume: number;
  percent: boolean;
  /** Of everything, with the menu's button at the end. */
  width: number;
}

/**
 * What there is room for. The volume bar gets shorter, then its number goes, then the bar, and then the last
 * buttons. All of them are in the menu, whose button always stays.
 */
export function fitStreamBar(
  { order, shown }: Pins<StreamButton>,
  room: number,
  kind: 'corner' | 'strip',
): StreamBar {
  const strip = kind === 'strip';
  const wanted = order.filter((b) => (b === 'address' ? strip : shown.includes(b)));
  for (;;) {
    const count = wanted.filter((b) => b !== 'address').length + 1;
    const plain = EDGES[kind] + count * BUTTON + (strip ? LEAST_ADDRESS : 0);
    for (const { volume, percent } of wanted.includes('sound') ? SOUNDS : SOUNDS.slice(-1)) {
      const width = plain + (percent ? PERCENT : 0) + (volume > 0 ? volume + AROUND_VOLUME : 0);
      if (width <= room || (count === 1 && !percent))
        return { buttons: wanted, volume, percent, width };
    }
    const last = wanted.findLastIndex((b) => b !== 'address');
    wanted.splice(last, 1);
  }
}
