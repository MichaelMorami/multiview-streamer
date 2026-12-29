// Runs in a thread of its own. See compile.ts.
import { parentPort, workerData } from 'node:worker_threads';
import { FiltersEngine } from '@ghostery/adblocker';
import { packSites } from '../shared/danger';
import { usableRules } from '../shared/rules';

const compilers = {
  // Only addresses are used. Rules that restyle pages or run scripts in them are left out.
  adverts: (text: string) =>
    FiltersEngine.parse(usableRules(text), { loadCosmeticFilters: false }).serialize(),
  dangers: (text: string) => new Uint8Array(packSites(text).buffer),
};
export type ListKind = keyof typeof compilers;

const { kind, texts } = workerData as { kind: ListKind; texts: string[] };
parentPort?.postMessage(compilers[kind](texts.join('\n')));
