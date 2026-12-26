const DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 30_000, 60_000, 60_000];

/** Milliseconds to wait before reload number `attempt` (from 0), or null when it is time to stop. */
export function retryDelay(attempt: number): number | null {
  return DELAYS_MS[attempt] ?? null;
}
