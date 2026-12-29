import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Session, session } from 'electron';
import { PRACTICE_HOST, SPORTS } from '../shared/practice';

const FILES: Record<string, [file: string, type: string]> = {
  ...Object.fromEntries(SPORTS.map((sport) => [`/${sport}`, ['match.html', 'text/html']])),
  '/scores': ['scores.html', 'text/html'],
  '/match.css': ['match.css', 'text/css'],
  '/match.js': ['match.js', 'text/javascript'],
};
const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:";

let practice: Session | undefined;

/**
 * The browser profile of the tour's practice matches. It answers every request itself, from the app's
 * files, so nothing in it reaches the internet. It keeps nothing, and shares nothing with real streams.
 */
export function practiceSession(): Session {
  if (practice) return practice;
  const own = session.fromPartition('practice');
  own.setSpellCheckerLanguages([]);
  own.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  own.setPermissionCheckHandler(() => false);
  const answer = async ({ url }: Request): Promise<Response> => {
    const { hostname, pathname } = new URL(url);
    const found = hostname === PRACTICE_HOST && FILES[pathname];
    if (!found) return new Response(null, { status: 404 });
    const [file, type] = found;
    const headers = { 'content-type': `${type}; charset=utf-8`, 'content-security-policy': POLICY };
    return new Response(await readFile(join(__dirname, 'practice', file), 'utf8'), { headers });
  };
  own.protocol.handle('https', answer);
  own.protocol.handle('http', answer);
  practice = own;
  return own;
}
