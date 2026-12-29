// Plays a drawn match in a real video, so that the app treats this page like that of any other site.

interface Sport {
  name: string;
  score: string;
  field: string;
  /** Paths on a field of 320 by 180. */
  zones: string;
  zone: string;
  lines: string;
  line: string;
  ball: string;
}

const FIELD = { width: 320, height: 180 };
const PICTURE = { width: 960, height: 540 };
const FRAMES = 25;

const SPORTS: Record<string, Sport> = {
  football: {
    name: 'Football',
    score: '1 : 0',
    field: '#2f8f5b',
    zones: 'M40 0h40v180H40zM120 0h40v180h-40zM200 0h40v180h-40zM280 0h40v180h-40z',
    zone: '#2a8453',
    lines: 'M12 10h296v160H12zM160 10v160M160 62a28 28 0 1 0 .1 0M12 48h40v84H12M308 48h-40v84h40',
    line: '#d9f2e4',
    ball: '#fff',
  },
  basketball: {
    name: 'Basketball',
    score: '64 : 61',
    field: '#c9793a',
    zones: 'M12 62h58v56H12zM250 62h58v56h-58z',
    zone: '#a8551f',
    lines:
      'M12 10h296v160H12zM160 10v160M160 68a22 22 0 1 0 .1 0M12 62h58v56H12M308 62h-58v56h58M12 24h30a66 66 0 0 1 0 132H12M308 24h-30a66 66 0 0 0 0 132h30',
    line: '#fff1e2',
    ball: '#4a1d05',
  },
  tennis: {
    name: 'Tennis',
    score: '6 : 4',
    field: '#2c5aa8',
    zones: 'M40 25h240v130H40z',
    zone: '#3b6fc4',
    lines: 'M40 25h240v130H40zM40 42h240M40 138h240M160 15v150M95 42v96M225 42v96M95 90h130',
    line: '#fff',
    ball: '#e6f24a',
  },
  hockey: {
    name: 'Ice hockey',
    score: '2 : 2',
    field: '#cfe3f0',
    zones:
      'M36 10h248a24 24 0 0 1 24 24v112a24 24 0 0 1-24 24H36a24 24 0 0 1-24-24V34a24 24 0 0 1 24-24z',
    zone: '#e9f4fb',
    lines: 'M160 10v160M160 66a24 24 0 1 0 .1 0M40 10v160M280 10v160M112 10v160M208 10v160',
    line: '#c23b3b',
    ball: '#111827',
  },
};

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const sport = SPORTS[location.pathname.slice(1)] ?? (SPORTS.football as Sport);
const video = byId('video') as HTMLVideoElement;
const play = byId('play');

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = Object.assign(document.createElement('canvas'), PICTURE);
  const context = element.getContext('2d') as CanvasRenderingContext2D;
  return [element, context];
}

/** Everything that does not move. */
function drawField(): HTMLCanvasElement {
  const [element, context] = canvas();
  context.scale(PICTURE.width / FIELD.width, PICTURE.height / FIELD.height);
  context.fillStyle = sport.field;
  context.fillRect(0, 0, FIELD.width, FIELD.height);
  context.fillStyle = sport.zone;
  context.fill(new Path2D(sport.zones));
  context.strokeStyle = sport.line;
  context.lineWidth = 1.6;
  context.stroke(new Path2D(sport.lines));
  context.fillStyle = '#14171c';
  context.beginPath();
  context.roundRect(6, 6, 42, 15, 3);
  context.fill();
  context.fillStyle = '#fff';
  context.font = '600 9px system-ui, sans-serif';
  context.textAlign = 'center';
  context.fillText(sport.score, 27, 16.7);
  return element;
}

const field = drawField();
const [board, picture] = canvas();

function draw(): void {
  const time = performance.now() / 1000;
  const x = 0.5 + 0.34 * Math.sin(time * 0.9);
  const y = 0.5 + 0.28 * Math.sin(time * 1.37 + 1);
  picture.drawImage(field, 0, 0);
  picture.fillStyle = sport.ball;
  picture.beginPath();
  picture.arc(x * PICTURE.width, y * PICTURE.height, 14, 0, 2 * Math.PI);
  picture.fill();
}

function start(): void {
  play.hidden = true;
  setInterval(draw, 1000 / FRAMES);
  video.srcObject = board.captureStream(FRAMES);
  void video.play();
}

document.title = sport.name;
byId('sport').textContent = sport.name;
video.poster = field.toDataURL();
if (location.search === '?wait' && location.hash !== '#playing') {
  play.addEventListener('click', () => {
    start();
    // How the app hears of it, once the page helper has enlarged the video. That takes it a second.
    setTimeout(() => history.replaceState(null, '', '#playing'), 1500);
  });
} else {
  start();
}
