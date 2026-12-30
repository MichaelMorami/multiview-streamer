// The key that proves that an update is ours. It never leaves the computer that publishes releases.
//   public [--new]                    print the public half; --new makes a key if there is none
//   sign <version> <system> <folder> [news]
//                                     write update.json for the files in the folder. <system> is the oldest macOS,
//                                     and [news] is what the app says about the version, one thing on each line
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const [command, ...args] = process.argv.slice(2);
const file =
  process.env.MV_UPDATE_KEY_FILE ?? join(homedir(), '.config/multiview-streamer/update-key.pem');

if (command === 'public') {
  if (!existsSync(file) && args[0] === '--new') {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const { privateKey } = generateKeyPairSync('ed25519');
    // "wx" never overwrites a key.
    writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
      mode: 0o600,
      flag: 'wx',
    });
    console.error(`Made the key that updates are signed with: ${file}`);
  }
  const key = createPublicKey(readFileSync(file));
  console.log(key.export({ type: 'spki', format: 'der' }).toString('base64'));
} else if (command === 'sign') {
  const [version, system, folder, news = ''] = args;
  const describe = (name) => {
    const data = readFileSync(join(folder, name));
    return { name, size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  };
  const forMac = (type) =>
    Object.fromEntries(
      ['arm64', 'x64'].map((arch) => [
        arch,
        describe(`MultiView-Streamer-${version}-${arch}.${type}`),
      ]),
    );
  const files = forMac('zip');
  // Versions up to 0.5.0 had only Mac files, and release.sh checks that the others are there now.
  const others = {
    win32: ['10.0', 'MultiView-Streamer-Setup.exe'],
    linux: ['0', 'MultiView-Streamer.deb'],
  };
  const systems = Object.fromEntries(
    Object.entries(others)
      .filter(([, [, name]]) => existsSync(join(folder, name)))
      .map(([platform, [oldest, name]]) => [
        platform,
        { system: oldest, files: { x64: describe(name) } },
      ]),
  );
  if (existsSync(join(folder, `MultiView-Streamer-${version}-arm64.tar.xz`)))
    systems.darwin = { system, files: forMac('tar.xz') };
  // Signed as text, so that the app checks exactly these bytes.
  const signed = JSON.stringify({
    version,
    system,
    files,
    news: news.split('\n').filter(Boolean),
    systems,
  });
  const signature = sign(null, Buffer.from(signed), createPrivateKey(readFileSync(file)));
  const manifest = { signed, signature: signature.toString('base64') };
  writeFileSync(join(folder, 'update.json'), JSON.stringify(manifest, null, 2));
} else {
  console.error('Usage: update-key.mjs public [--new] | sign <version> <system> <folder> [news]');
  process.exit(1);
}
