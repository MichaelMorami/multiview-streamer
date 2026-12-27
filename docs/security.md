# Security model

The app loads pages nobody has vetted, so it treats every stream page as hostile.

## What is protected

The computer and its files, the app's own window and state, and the user's attention.

## Rules, and where they are enforced

| A stream page cannot                                                     | Because                                                                                                   | Where               |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------- |
| run code on the computer                                                 | sandboxed process, no Node access, isolated helper                                                        | `tile.ts`           |
| reach the app's interface                                                | separate view and session; commands are accepted only from the app's own pages                            | `main.ts`           |
| open windows or pop-ups                                                  | every request for a new window is denied; a link within the site may open in the tile until a video plays | `tile.ts`           |
| send the tile to another site                                            | navigation to a different registrable domain is stopped, and the user is offered it                       | `tile.ts`           |
| open other apps or use `file:` and similar links                         | only `http` and `https` are accepted                                                                      | `url.ts`, `tile.ts` |
| use the camera, microphone, location, notifications, clipboard and so on | only fullscreen, protected media and a player's own cookies are permitted                                 | `main.ts`           |
| download files                                                           | every download is cancelled                                                                               | `main.ts`           |
| block the app with dialogs                                               | dialogs and "leave this page?" prompts are off                                                            | `tile.ts`           |

The interface page has a strict content security policy, loads nothing from the network, and shows
page titles as text, never as HTML. The packaged app cannot be started as plain Node, and it only
runs code from its own integrity-checked archive.

## The page helper

It runs in an isolated world in every frame, gives the page nothing but the size of its tile, and can send exactly two
things: a request for its own tile's settings, and "playing" or "stalled". Frames tell their parent
that they hold a video with `postMessage`. A page can fake that message or the health report. The
worst result is a wrong element enlarged in its own tile, or its own tile reloading.

## The stats panel

Each screen's page is locked down like a stream and shares their browser profile, so a login there is kept.
Stream pages cannot read it, because it belongs to another site. The bar above it and the mark at the edge are pages of
the app's own, and commands are accepted from them.

## Data

`streams.json` holds the links, the stats page, favourite sites and the last 20 removed links, readable only by the user's account. A link can contain a personal
token, so do not post that file in an issue. Cookies stay in the app's own profile, shared between
stream tiles but not with your normal browser. The app sends nothing about you
anywhere. Its only requests of its own fetch the advert lists from GitHub, once a day.

## Accepted risks

- The advert lists come from others. A bad one could stop a stream from loading, but not run code.
- Pages can still show misleading content inside their tile, and can track visits across tiles.
- `nodeIntegrationInSubFrames` is on. In a sandboxed page it only loads the helper in frames; it
  does not give them Node.
- The app is signed ad hoc and not notarized, because notarizing needs a paid account. Get it
  only from this repository's releases. `scripts/install-mac.sh` downloads without a browser, so
  macOS does not run its check of downloaded apps. The script checks GitHub's checksum instead,
  which shows that the file is the published one, not that Apple has looked at it.
- Browser engine fixes arrive only through new releases, so Electron has to be kept up to date.

## Reporting a problem

Use **Security → Report a vulnerability** on GitHub if it is available, otherwise open an issue
without the details and ask for a private contact.
