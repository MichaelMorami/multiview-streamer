export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function contains({ x, y, width, height }: Rect, atX: number, atY: number): boolean {
  return atX >= x && atX < x + width && atY >= y && atY < y + height;
}

const ASPECT = 16 / 9;
/** In the focus layout, small tiles should stay at least this share of the window's width. */
const MIN_SMALL_SHARE = 0.22;

/** Tiles side by side are easier to watch than stacked, so they may be this much narrower. */
const SIDE_BY_SIDE_SLACK = 0.02;

/** Neighbours compute a shared edge by different sums, so drop float noise before rounding. */
const pixel = (value: number) => Math.round(Number(value.toFixed(4)));

export function place(x: number, y: number, width: number, height: number): Rect {
  // Round the edges, not the size, so that neighbouring tiles never overlap or leave a seam.
  const left = pixel(x);
  const top = pixel(y);
  return { x: left, y: top, width: pixel(x + width) - left, height: pixel(y + height) - top };
}

/** Equal tiles: the column count that gives the largest 16:9 tile wins, and more columns a tie. */
export function gridLayout(count: number, area: Rect): Rect[] {
  if (count <= 0 || area.width <= 0 || area.height <= 0) return [];
  const widths = Array.from({ length: count }, (_, i) =>
    Math.min(area.width / (i + 1), (area.height / Math.ceil(count / (i + 1))) * ASPECT),
  );
  const enough = Math.max(...widths) * (1 - SIDE_BY_SIDE_SLACK);
  const cols = widths.findLastIndex((width) => width >= enough) + 1;
  const tileWidth = widths[cols - 1] as number;
  const tileHeight = tileWidth / ASPECT;
  const rows = Math.ceil(count / cols);
  const top = area.y + (area.height - rows * tileHeight) / 2;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? count - row * cols : cols;
    const left = area.x + (area.width - inRow * tileWidth) / 2;
    return place(left + (i % cols) * tileWidth, top + row * tileHeight, tileWidth, tileHeight);
  });
}

interface Candidate {
  /** Unscaled tiles; the first is the main one. */
  tiles: Rect[];
  width: number;
  height: number;
}

function sideCandidate(others: number, columns: number): Candidate {
  const rows = Math.ceil(others / columns);
  const small = { width: ASPECT / rows, height: 1 / rows };
  const tiles: Rect[] = [{ x: 0, y: 0, width: ASPECT, height: 1 }];
  for (let i = 0; i < others; i++) {
    tiles.push({
      x: ASPECT + Math.floor(i / rows) * small.width,
      y: (i % rows) * small.height,
      ...small,
    });
  }
  return { tiles, width: ASPECT + columns * small.width, height: 1 };
}

function bottomCandidate(others: number, rows: number): Candidate {
  const cols = Math.ceil(others / rows);
  const small = { width: ASPECT / cols, height: 1 / cols };
  const tiles: Rect[] = [{ x: 0, y: 0, width: ASPECT, height: 1 }];
  for (let i = 0; i < others; i++) {
    tiles.push({
      x: (i % cols) * small.width,
      y: 1 + Math.floor(i / cols) * small.height,
      ...small,
    });
  }
  return { tiles, width: ASPECT, height: 1 + rows * small.height };
}

/** Main tile covers all but the last row and column of an n by n grid; the rest wrap around it. */
function wrapCandidate(others: number, n: number): Candidate {
  const small = { width: ASPECT, height: 1 };
  const tiles: Rect[] = [{ x: 0, y: 0, width: ASPECT * (n - 1), height: n - 1 }];
  for (let i = 0; i < others; i++) {
    const cell = i < n ? { col: n - 1, row: i } : { col: n - 2 - (i - n), row: n - 1 };
    tiles.push({ x: cell.col * small.width, y: cell.row * small.height, ...small });
  }
  return { tiles, width: ASPECT * n, height: n };
}

/** One large tile with the others around it. The first rectangle belongs to the main stream. */
export function focusLayout(count: number, area: Rect): Rect[] {
  if (count <= 1) return gridLayout(count, area);
  if (area.width <= 0 || area.height <= 0) return [];
  const others = count - 1;
  const candidates: Candidate[] = [];
  for (let k = 1; k <= Math.min(others, 3); k++) {
    // One small stream beside the main one at full size is just an even split.
    if (Math.ceil(others / k) > 1) {
      candidates.push(sideCandidate(others, k), bottomCandidate(others, k));
    }
  }
  if (others <= 2) {
    for (const share of [1 / 3, 1 / 2]) candidates.push(...slimCandidates(others, share));
  }
  for (let n = 3; 2 * n - 1 <= others + 4; n++) {
    if (2 * n - 1 >= others) candidates.push(wrapCandidate(others, n));
  }

  let best: { tiles: Rect[]; score: number } | undefined;
  for (const c of candidates) {
    const scale = Math.min(area.width / c.width, area.height / c.height);
    const main = c.tiles[0] as Rect;
    const small = c.tiles[1] as Rect;
    const covered = c.tiles.reduce((sum, t) => sum + t.width * t.height, 0);
    const total = (area.width * area.height) / (scale * scale);
    // Used space counts most; the main tile's own size breaks near-ties.
    let score = (covered + 0.5 * main.width * main.height) / total;
    if ((small.width * scale) / area.width < MIN_SMALL_SHARE) score -= 1;
    if (!best || score > best.score + 1e-9) {
      const dx = area.x + (area.width - c.width * scale) / 2;
      const dy = area.y + (area.height - c.height * scale) / 2;
      best = {
        score,
        tiles: c.tiles.map((t) =>
          place(dx + t.x * scale, dy + t.y * scale, t.width * scale, t.height * scale),
        ),
      };
    }
  }
  return best?.tiles ?? [];
}

/** For one or two small streams: a strip whose tiles do not need to fill the main tile's side. */
function slimCandidates(others: number, share: number): Candidate[] {
  const small = { width: ASPECT * share, height: share };
  const main = { x: 0, y: 0, width: ASPECT, height: 1 };
  const strip = Array.from({ length: others }, (_, i) => i);
  if (others * share > 1) return [];
  return [
    {
      tiles: [main, ...strip.map((i) => ({ x: ASPECT, y: i * share, ...small }))],
      width: ASPECT + small.width,
      height: 1,
    },
    {
      tiles: [main, ...strip.map((i) => ({ x: i * small.width, y: 1, ...small }))],
      width: ASPECT,
      height: 1 + share,
    },
  ];
}
