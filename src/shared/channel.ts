import { isVersion } from './version';

/** How finished a version has to be for the user to be offered it. Each also gets what the ones before it get. */
export const CHANNELS = ['stable', 'beta', 'alpha'] as const;
export type Channel = (typeof CHANNELS)[number];

/** Null for a kind of version that nobody is to be offered, such as a preview for one person. */
export function channelOf(version: string): Channel | null {
  if (!isVersion(version)) return null;
  const [, stage] = /-([^.]*)/.exec(version) ?? [];
  if (stage === undefined) return 'stable';
  if (stage === 'beta' || stage === 'rc') return 'beta';
  return stage === 'alpha' ? 'alpha' : null;
}

export function gets(channel: Channel, version: string): boolean {
  const needed = channelOf(version);
  return needed !== null && CHANNELS.indexOf(needed) <= CHANNELS.indexOf(channel);
}

/**
 * The channel after a version has started for the first time. The app never offers more than the channel has, so
 * someone who runs more has installed it by hand. That is how testers join, and the only way to get alphas.
 */
export function joined(channel: Channel, version: string): Channel {
  return gets(channel, version) ? channel : (channelOf(version) ?? channel);
}
