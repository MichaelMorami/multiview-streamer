const DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 30_000, 60_000, 60_000];

const STILL_WAITS_MS = [0, 5 * 60_000, 15 * 60_000];

/**
 * Milliseconds that must pass between reloads number `count - 1` and `count` for a still picture.
 * It can be a "back soon" card, which a reload does not change, so this gets patient quickly.
 */
export function stillWait(count: number): number {
  return STILL_WAITS_MS[Math.min(count, STILL_WAITS_MS.length - 1)] as number;
}

/** Milliseconds to wait before reload number `attempt` (from 0), or null when it is time to stop. */
export function retryDelay(attempt: number): number | null {
  return DELAYS_MS[attempt] ?? null;
}
