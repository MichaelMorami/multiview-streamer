/** Icons are kept at this width and height, twice as large as they show, for screens with small pixels. */
export const ICON_SIZE = 32;
const PIXELS = ICON_SIZE * ICON_SIZE;
const ICON_BYTES = PIXELS * 4;

/** Of 255. The toolbar is dark, and what is darker than this is hard to see on it. */
const DARK = 80;
/** An icon needs this share of brighter pixels to be told from the toolbar. */
const LEAST_BRIGHT = 0.08;
const PLATE = [232, 236, 241] as const;
const PLATE_CORNER = 7;

/** Whether the pixel at this place is on a plate with round corners. */
function onPlate(index: number): boolean {
  const beyond = (at: number) =>
    Math.max(PLATE_CORNER - at - 0.5, at + 0.5 - (ICON_SIZE - PLATE_CORNER), 0);
  return (
    Math.hypot(beyond(index % ICON_SIZE), beyond(Math.floor(index / ICON_SIZE))) <= PLATE_CORNER
  );
}

/**
 * Turns the pixels of an icon (red, green, blue, alpha) into the order that `nativeImage` takes: blue,
 * green, red, alpha, with the colours already multiplied by alpha. A dark icon gets a light plate behind it.
 * Null for one that shows nothing.
 */
export function toBitmap(pixels: Uint8Array): Uint8Array | null {
  if (pixels.length !== ICON_BYTES) return null;
  const at = (i: number) => pixels[i] as number;
  let seen = 0;
  let bright = 0;
  for (let i = 0; i < ICON_BYTES; i += 4) {
    if (at(i + 3) < 64) continue;
    seen++;
    if (0.21 * at(i) + 0.72 * at(i + 1) + 0.07 * at(i + 2) > DARK) bright++;
  }
  if (seen < PIXELS / 100) return null;
  const plate = bright < seen * LEAST_BRIGHT;
  const bitmap = new Uint8Array(ICON_BYTES);
  for (let i = 0; i < ICON_BYTES; i += 4) {
    const alpha = at(i + 3) / 255;
    const behind = plate && onPlate(i / 4) ? 1 - alpha : 0;
    for (const colour of [0, 1, 2] as const)
      bitmap[i + 2 - colour] = Math.round(at(i + colour) * alpha + PLATE[colour] * behind);
    bitmap[i + 3] = Math.round((alpha + behind) * 255);
  }
  return bitmap;
}

/** Stands for a site without an icon. A digit would look like the number of a stream, so only letters count. */
export function letterOf(site: string): string | null {
  // An address in numbers can have letters too, but they are not a name.
  if (site.startsWith('[')) return null;
  return /\p{L}/u.exec(site)?.[0].toUpperCase() ?? null;
}

/** A place on the colour wheel, always the same for a site. */
export function hueOf(site: string): number {
  let hash = 0;
  for (const letter of site) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 360_007;
  return hash % 360;
}
