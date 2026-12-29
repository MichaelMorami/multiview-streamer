import { configureGlobal } from 'fast-check';
import { vi } from 'vitest';

/**
 * Pull requests always try the same cases, so that one never fails for something it did not change.
 * The nightly run sets a new seed each time, and tries many more.
 */
const seed = Number(process.env.FUZZ_SEED);
configureGlobal(seed ? { seed, numRuns: 5_000 } : { seed: 1, numRuns: 200 });
if (seed) vi.setConfig({ testTimeout: 5 * 60_000 });
