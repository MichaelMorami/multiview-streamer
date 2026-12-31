// The tour for new users: what it says, and which step follows from what the user did.

/** What the user did. Only things that the tour waits for. */
export type TourEvent =
  | 'switched'
  | 'soundMenu'
  | 'soundChosen'
  | 'played'
  | 'wholePage'
  | 'videoOnly'
  | 'arranging'
  | 'moved'
  | 'resized'
  | 'arranged'
  | 'statsOut'
  | 'moreOpen';

/** What is highlighted. The app's pages find these in their style sheets. */
type Wanted =
  | 'tabs'
  | 'sound'
  | 'tab-menu'
  | 'stream-menu'
  | 'strip-menu'
  | 'arrange'
  | 'tile'
  | 'edge'
  | 'done'
  | 'stats'
  | 'more';

interface Part {
  title: string;
  /** `{X}` stands for a shortcut with Cmd or Ctrl. */
  text: string;
  wanted?: Wanted[];
  /** Where each of these leads, as an index in the step. */
  on?: Partial<Record<TourEvent, number>>;
  /** The step can be left from here. */
  next?: boolean;
}

const STEPS = {
  switch: [
    {
      title: 'Make another match the main one',
      text: 'Click any other tab. {1} to {9} do the same.',
      wanted: ['tabs'],
      on: { switched: 1 },
    },
    {
      title: 'They traded places',
      text: 'The new main match is large now. With real streams, the sound moves along with it.',
      next: true,
    },
  ],
  sound: [
    {
      title: 'Choose what you hear',
      text: 'Click the sound button to see the options.',
      wanted: ['sound'],
      on: { soundMenu: 1, soundChosen: 2 },
    },
    {
      title: 'Pick one',
      text: 'Main loud, others quiet is the usual choice. You still notice a goal in another match.',
      wanted: ['sound'],
      on: { soundChosen: 2 },
    },
    {
      title: 'You can change this at any time',
      text: '{Shift+S} goes to the next option. Each stream also has a volume of its own: scroll while the pointer is on it. The practice matches are silent.',
      next: true,
    },
  ],
  page: [
    {
      title: 'This page waits for a click',
      text: 'Until its video plays, you see the page as in a browser. Press Play on its player.',
      on: { played: 1 },
    },
    {
      title: 'Now only the video is left',
      text: 'To log in or use something else on the page, click the three dots on the stream or on its tab, and choose Show the whole page.',
      wanted: ['tab-menu', 'stream-menu'],
      on: { wholePage: 2 },
    },
    {
      title: 'Here is the whole page again',
      text: 'You can use everything on it, and the strip above it has back, forward and its address. To leave it, click the three dots there and choose Show only the video.',
      wanted: ['strip-menu'],
      on: { videoOnly: 3 },
    },
    {
      title: 'Only the video again',
      text: 'For the main stream, {E} switches between the two.',
      next: true,
    },
  ],
  arrange: [
    {
      title: 'Put the matches where you want them',
      text: 'Click the Arrange button, or press {D}.',
      wanted: ['arrange'],
      on: { arranging: 1 },
    },
    {
      title: 'Drag the highlighted match',
      text: 'Drop it on another match, and they trade places.',
      wanted: ['tile'],
      on: { moved: 2, resized: 3, arranged: 0 },
    },
    {
      title: 'Now drag the green edge',
      text: 'It makes the main match larger or smaller. Every edge works like this.',
      wanted: ['edge'],
      on: { resized: 3, arranged: 3 },
      next: true,
    },
    {
      title: 'That is your layout',
      text: 'The app remembers how you arrange your own streams. Done, Esc or {D} ends arranging.',
      wanted: ['done'],
      next: true,
    },
  ],
  stats: [
    {
      title: 'Scores wait at the right edge',
      text: 'Rest the pointer at the mark on the right edge, or press {I}.',
      wanted: ['stats'],
      on: { statsOut: 1 },
    },
    {
      title: 'Any page can live here',
      text: 'Choose a page with scores or line-ups. It slides away when you leave it.',
      next: true,
    },
  ],
  more: [
    {
      title: 'Everything else is behind the three dots',
      text: 'Click them at the end of the toolbar.',
      wanted: ['more'],
      on: { moreOpen: 1 },
    },
    {
      title: 'Look around here later',
      text: 'Tabs at the side, a toolbar that hides, and more. The pins choose which buttons stay in the toolbar.',
      next: true,
    },
  ],
} satisfies Record<string, Part[]>;

type StepName = keyof typeof STEPS;
export const STEP_NAMES = Object.keys(STEPS) as StepName[];

/** First a welcome, then the steps on practice matches, and at last the user's own first link. */
export type Tour =
  | { phase: 'welcome' | 'add' }
  | {
      phase: 'steps';
      step: StepName;
      part: number;
      /** The practice match that this step is about, if it is about one. */
      stream: string | null;
    };

export const partOf = (tour: Tour): Part | undefined =>
  tour.phase === 'steps' ? STEPS[tour.step][tour.part] : undefined;

/** Where the tour is after the user did something. The same object if that changes nothing. */
export function follow(tour: Tour, event: TourEvent): Tour {
  const part = partOf(tour)?.on?.[event];
  return part === undefined || tour.phase !== 'steps' ? tour : { ...tour, part };
}

/** The next step, or the end of the practice. A step that is not done yet stays. */
export function onward(tour: Tour): Tour {
  if (tour.phase === 'add' || (tour.phase === 'steps' && !partOf(tour)?.next)) return tour;
  const done = tour.phase === 'steps' ? STEP_NAMES.indexOf(tour.step) : -1;
  const step = STEP_NAMES[done + 1];
  return step ? { phase: 'steps', step, part: 0, stream: null } : { phase: 'add' };
}
