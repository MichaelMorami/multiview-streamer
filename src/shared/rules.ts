/** Conditions that the engine does not know. It would apply such a rule without them, or misread it. */
const UNKNOWN_OPTION = /[$,](?:ipaddress|header|requestheader|method|permissions)=/;
/** A pattern with options that end in a slash, which the engine takes for one long pattern. */
const MISREAD = /^(?:@@)?\/.*\/\$.*\/$/;

/** Leaves out the advert rules that would block things they are not meant for. */
export function usableRules(list: string): string {
  return list
    .split(/\r?\n/)
    .filter((line) => !UNKNOWN_OPTION.test(line) && !MISREAD.test(line))
    .join('\n');
}

/** Ordinary requests of a video page. Rules that block one of these are broken. */
export const ORDINARY = [
  { url: 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js', type: 'script' },
  { url: 'https://cdnjs.cloudflare.com/ajax/libs/video.js/8.10.0/video.min.js', type: 'script' },
  { url: 'https://ssl.p.jwpcdn.com/player/v/8.30.0/jwplayer.js', type: 'script' },
  { url: 'https://edge.video.example/live/index.m3u8', type: 'xhr' },
  { url: 'https://edge.video.example/live/segment-1.ts', type: 'xhr' },
  { url: 'https://player.example/embed/player.php?id=1', type: 'sub_frame' },
] as const;
