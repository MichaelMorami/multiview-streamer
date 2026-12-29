import { once } from 'node:events';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ListKind } from './worker';

/**
 * Turns lists into the form that the app uses and saves. That takes up to a second, so it happens beside
 * the main process, which has to answer every request of the streams and every click meanwhile.
 */
export async function compile(kind: ListKind, texts: string[]): Promise<Uint8Array> {
  const worker = new Worker(join(__dirname, 'worker.cjs'), { workerData: { kind, texts } });
  const [compiled] = await once(worker, 'message');
  return compiled;
}
