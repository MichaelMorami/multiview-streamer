# Design

## Why a desktop app

A web page can only show another site inside an iframe, and many sites refuse that. A desktop app
gives each stream its own real browser view, which no site can tell from a normal visit in that
respect, and it can also enlarge the video, block pop-ups and control the sound. The cost is an
install. Electron was picked because its engine is Chrome's, which is what players are tested on.

## Parts

```
main process (src/main)         owns the state, the window and the streams
 ├─ main.ts    commands, menu actions, permissions, where each tile goes
 ├─ adblock.ts which requests are for adverts
 ├─ tile.ts    one stream: its view, what its page may do, when to reload it
 └─ store.ts   streams.json in the app's data folder
interface (src/ui)              draws the toolbar, placeholders and drag layer; sends commands, holds no state
page helper (src/tile)          runs in every frame of a stream page, isolated from its scripts
shared (src/shared)             plain functions: layout, resizing, state changes, links, retry times
```

Everything that can be a plain function is one, in `src/shared`, where it is unit tested. This is
also the part that a later phone or TV version could reuse.

The state changes only through `reduce()`. After each change, `sync()` in `main.ts` creates,
updates or removes tiles to match and saves the state.

## Layout

- **One large (default):** tries a side strip, a bottom strip and an L around the main tile, and
  keeps the arrangement that covers the most screen. Small tiles stay at least 22% of the width
  where possible.
- **Equal:** the column count that gives the largest 16:9 tile, and more columns when it is a tie.

Choosing a new main stream swaps two tiles. In the equal layout nothing moves, only the sound.

Sizes set by hand replace the automatic layout for that layout and number of streams. They belong to
places, not to streams, and are stored as shares of the stage, so they follow the window's size.
Dragging an edge (`resize.ts`) moves everything that touches it on either side, so tiles can never
overlap.

Stream pages keep the pointer to themselves, so dragging needs a layer above them. **Arrange** puts
a see-through page of the app's own (`board.ts`) there, and removes it afterwards.

## Showing only the video

Sites put the player in frames inside frames, often from different origins. The helper in each
frame picks the largest video that is really playing, pins it over the frame, hides the rest, and
tells the frame above, which does the same to the iframe. It repeats the check every second,
because players rebuild themselves. A different video has to be 1.5 times larger to take over, so
an advert beside the match does not steal the tile. Turning it off restores the page.

The rest is hidden with a user style, which outranks anything the page can write, and clipped, which
also covers parts of the page that no style from outside can reach. Sizes stay as they were, because
sites measure their adverts to find out whether they are blocked.

## Adverts

Requests to known advert addresses are refused, using
[Ghostery's engine](https://github.com/ghostery/adblocker) and the EasyList and uBlock Origin lists.
The lists are fetched once a day and kept in the app's data folder. They are not bundled, because
they go stale within days and have licences of their own. Only their address rules are used: rules
that hide elements are not needed here, and rules that run scripts would let a list act in a page.

## Sound

| Mode                   | Main stream | Others |
| ---------------------- | ----------- | ------ |
| Others quiet (default) | full        | 15%    |
| Main only              | full        | silent |
| All                    | full        | full   |

The default keeps the other commentators just loud enough that a goal is noticed. Volume is set on
the page's video and audio elements, and "silent" mutes the whole page. A page that makes sound in
some other way is therefore not turned down in "others quiet", only in "main only".

## Recovery

A stream reloads when its page fails to load, the server answers with an error, its process
crashes or hangs, or the video stops moving for 20 seconds without being paused. Waits grow from 1
second to 1 minute over eight tries, then the tile offers "Try again". A minute of playing resets
the count.

While only the video shows, two more things cause a reload:

- **The video is gone** for 20 seconds, or never started because of an error. Players do this to show
  a message of their own.
- **The picture stands still** for a minute although time passes, such as a black screen. The helper
  compares tiny copies of the picture. It may be a "back soon" card, so the next reloads for this
  wait 5 and then 15 minutes, until the picture has moved for a minute.

Not noticed: a player that pauses its video behind a message, because the user may have paused it.

## Tests

- `tests/unit`: the shared functions. Layout is checked for 1 to 16 streams in five window shapes.
- `tests/e2e`: the built app, driven against local pages that imitate stream sites: a player in a
  cross-site frame, an overlay advert, pop-ups, hijacks, a failing server, a crash and a freeze.
- CI runs both on Linux for every pull request, in under a minute.
- `npm run test:mac` covers what only a Mac can show: the same tests there, the packaged app's
  signature, and whether it starts. The Intel app is started through Rosetta where possible, which
  only warns when it fails. It runs on the maintainer's Mac, because GitHub's free Macs were often
  unavailable for hours. `npm run release` always runs it first, and refuses to publish unless there
  are files for both Apple silicon and Intel. CI does not use that Mac: this repository is public, and a stranger's pull request must never run code on it.
