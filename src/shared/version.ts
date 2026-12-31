/** Version numbers as semver.org defines them, without build metadata. */
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9a-z-]+(?:\.[0-9a-z-]+)*))?$/i;

export function isVersion(text: unknown): text is string {
  return typeof text === 'string' && text.length <= 64 && VERSION.test(text);
}

/** An alpha, a beta or a release candidate. */
export function isPreview(version: string): boolean {
  return version.includes('-');
}

function comparePart(a: string, b: string): number {
  const [numberA, numberB] = [/^\d+$/.test(a), /^\d+$/.test(b)];
  if (numberA && numberB) return Number(a) - Number(b);
  // Numbers come before words.
  if (numberA !== numberB) return numberA ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Above zero if `a` is newer than `b`. */
export function compareVersions(a: string, b: string): number {
  const [partsA, partsB] = [VERSION.exec(a) ?? [], VERSION.exec(b) ?? []];
  for (const i of [1, 2, 3]) {
    const difference = Number(partsA[i] ?? 0) - Number(partsB[i] ?? 0);
    if (difference) return difference;
  }
  const [previewA, previewB] = [partsA[4], partsB[4]];
  // A stable version is newer than its own alphas and betas.
  if (!previewA || !previewB) return Number(!previewA) - Number(!previewB);
  const [wordsA, wordsB] = [previewA.split('.'), previewB.split('.')];
  for (let i = 0; i < Math.min(wordsA.length, wordsB.length); i++) {
    const difference = comparePart(wordsA[i] as string, wordsB[i] as string);
    if (difference) return difference;
  }
  return wordsA.length - wordsB.length;
}

/** Whether a system version such as 13.6 is at least the one needed. */
export function isAtLeast(system: string, needed: string): boolean {
  const [has, needs] = [system.split('.').map(Number), needed.split('.').map(Number)];
  for (let i = 0; i < needs.length; i++) {
    const difference = (has[i] ?? 0) - (needs[i] ?? 0);
    if (difference) return difference > 0;
  }
  return true;
}
