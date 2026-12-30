/** What the menus offer. The bar and scrolling reach everything in between. */
export const VOLUMES = [1, 0.75, 0.5, 0.25, 0.15, 0.1, 0.05];
/** How loud the others can be beside the main stream, for all of them at once. */
export const QUIET_VOLUMES = [0.05, 0.1, 0.15, 0.25, 0.4];
/** One notch of most mouse wheels is 120 pixels, which makes 5%. */
const PIXELS_PER_PERCENT = 24;
/** What is left of a movement counts for the next one, unless that comes later than this. */
const SCROLL_PAUSE_MS = 500;

export const isVolume = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value <= 1;

/** In whole percent, between silent and full. */
export const toVolume = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;

export const percent = (volume: number) => `${Math.round(volume * 100)}%`;

/** How far a wheel or two fingers moved up, in pixels. Sideways and zooming mean something else. */
export function scrolledUp({
  deltaX,
  deltaY,
  ctrlKey,
}: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'ctrlKey'>): number {
  return ctrlKey || Math.abs(deltaX) > Math.abs(deltaY) ? 0 : -deltaY;
}

/** Adds up movements on one stream, because a touchpad reports each pixel or two. */
export class Scrolling {
  private id = '';
  private rest = 0;
  private at = 0;

  /** By how much the volume of a stream changes now. */
  move(id: string, pixels: number, now: number): number {
    if (id !== this.id || now - this.at > SCROLL_PAUSE_MS) this.rest = 0;
    const moved = this.rest + pixels;
    const whole = Math.trunc(moved / PIXELS_PER_PERCENT);
    this.id = id;
    this.at = now;
    this.rest = moved - whole * PIXELS_PER_PERCENT;
    return whole / 100;
  }
}
