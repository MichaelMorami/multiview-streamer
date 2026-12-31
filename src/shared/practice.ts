// The matches that the tour is played on. Their pages are in src/practice and come from the app itself.
import { DEFAULT_BAR } from './bar';
import { DEFAULT_PANEL } from './panel';
import { pin } from './pins';
import { type AppState, EMPTY_STATE, MAX_FAVOURITES, type Stream } from './state';
import { hostname, siteOf } from './url';

/** Nobody can own this name, so it cannot be mistaken for a real site. */
export const PRACTICE_HOST = 'matchday.example';
export const SPORTS = ['football', 'basketball', 'tennis', 'hockey'] as const;

const address = (page: string) => `https://${PRACTICE_HOST}/${page}`;

/** A page whose video waits for a click. */
export const waitingPage = (url: string) => `${url.replace(/[?#].*/, '')}?wait`;
/** The page puts this at the end of its address when its video starts. */
export const isPlaying = (url: string) => url.endsWith('#playing');

/** Why the user cannot star the site of a stream now, or null if they can. */
export function whyNoStar({ favourites }: AppState, url: string): string | null {
  if (hostname(url) === PRACTICE_HOST) return 'This is only a practice match';
  if (favourites.length < MAX_FAVOURITES || favourites.includes(siteOf(url) ?? '')) return null;
  return `There are ${MAX_FAVOURITES} already, which is the most`;
}

/** What the app shows during the tour in place of the user's own streams. */
export function practiceState(own: AppState): AppState {
  const streams = SPORTS.map(
    (sport): Stream => ({
      id: `practice-${sport}`,
      url: address(sport),
      fill: true,
      muted: false,
      volume: 1,
      quiet: null,
      blockAds: true,
      screen: '',
      column: null,
    }),
  );
  // The tour points at these, so they have to be there.
  return {
    ...EMPTY_STATE,
    streams,
    mainId: streams[0]?.id ?? null,
    welcome: false,
    favourites: own.favourites,
    recent: own.recent,
    trusted: own.trusted,
    channel: own.channel,
    ran: own.ran,
    home: own.home,
    buttons: pin(pin(own.buttons, 'sound', true), 'arrange', true),
    streamButtons: own.streamButtons,
    bar: { ...(own.bar ?? DEFAULT_BAR), hiding: false },
    panel: { ...DEFAULT_PANEL, url: address('scores') },
  };
}
