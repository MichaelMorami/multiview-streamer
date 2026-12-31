# Design

How the app is built and why it is that way. The aims behind it are in [principles.md](principles.md), and what stream
pages may do is in [security.md](security.md). Ideas that nobody has decided on are
[issues](https://github.com/MichaelMorami/multiview-streamer/issues), not documents.

![One large stream with five small ones around it](pictures/one-large.png)

The pictures show the real app on Linux with drawn matches. Take new ones when its look changes.

## Why a desktop app

A web page can only show another site inside an iframe, and many sites refuse that. A desktop app
gives each stream its own real browser view, which no site can tell from a normal visit in that
respect, and it can also enlarge the video, block pop-ups and control the sound. The cost is an
install. Electron was picked because its engine is Chrome's, which is what players are tested on.

## Parts

```
main process (src/main)         owns the state, the windows and the streams
 ├─ main.ts    commands, permissions, where each tile goes
 ├─ menu.ts    the menu bar and its shortcuts, and the menu for sound
 ├─ guide.ts   the bubble of the tour
 ├─ practice.ts serves the tour's practice matches
 ├─ screens.ts windows that fill the other screens
 ├─ adblock.ts which requests are for adverts
 ├─ danger.ts  which sites are known to be dangerous
 ├─ list.ts    fetches the lists that both of those use, once a day
 ├─ worker.ts  makes those lists ready for use, in a thread of its own (started by compile.ts)
 ├─ home.ts    keeps pages from the internet out of the home network
 ├─ password.ts asks before a password goes into a page
 ├─ page.ts    a view with one of the app's own pages
 ├─ bar.ts     the toolbar of a screen, at its top or side
 ├─ panel.ts   the stats panel of a screen, which holds one more tile
 ├─ drawer.ts  how both of those hide behind an edge
 ├─ corner.ts  the buttons on the stream under the pointer
 ├─ stream-menu.ts  the menu of a stream
 ├─ icon.ts    the icon of the site that a stream is on
 ├─ looks.ts   site-icons.json: the icons of favourites and visited sites
 ├─ tile.ts    one stream: its view, what its page may do, when to reload it
 ├─ update.ts  finds, checks and installs newer versions of the app
 └─ store.ts   streams.json in the app's data folder
interface (src/ui)              draws the toolbar, buttons, placeholders and drag layer; sends commands, holds no state
practice matches (src/practice)  the pages that the tour plays on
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

## Columns

Any stream can stand in a column at the left or right side of its screen, with the full height, for
pages like live scores. The usual layout fills the room that is left, so columns work with every
layout and number of streams (`columns.ts`).

- A stream's `column` holds the column's number, side and sizes. Streams with the same number are
  stacked. Like the screen, it belongs to the place, so it stays when two streams trade places.
- Columns go from left to right in the order of the streams.
- Until its width is set by hand, a column takes at least a phone's width, and then what the videos
  cannot use, so there is less black around them. All columns together take at most 70%.
- Sizes set by hand for the other streams are shares of the room between the columns. Setting them
  also fixes the columns' widths, because the room would otherwise move during the drag.
- The main stream is never in a column while there are streams outside.
- A column and a stats panel that stays open look alike. Making them one feature that can hide is an idea in
  [#46](https://github.com/MichaelMorami/multiview-streamer/issues/46).
- `drop.ts` says what letting go of a stream does. The drag layer uses it to show the result first.

## Arranging

Stream pages keep the pointer to themselves, so dragging needs a layer above them. **Arrange** puts
a see-through page of the app's own (`board.ts`) there, and removes it afterwards.

![Arranging: the streams are dimmed and show their names, and the toolbar has a Done button](pictures/arrange.png)

## Toolbar

Each screen has one (`bar.ts`, `toolbar.html`), with a tab for each stream and buttons that the user chose. It is a
view of its own above the streams, because it can lie over them.

- **At the top or at the side.** A wide screen loses less to a bar at the top, a MacBook's to one at the side, and it
  depends on the number of streams. So the side, the width and hiding are kept for each screen. A screen without
  settings of its own copies the app's window. Below 130 pixels the names would be useless, and only numbers show.

  | Share of the screen that is video | At the top | At the side | Hidden |
  | --------------------------------- | ---------- | ----------- | ------ |
  | 1920 × 1080                       | 84%        | 80%         | 89%    |
  | MacBook, 1728 × 1080              | 80%        | 88%         | 89%    |

  Five streams with one large, in full screen, calculated from the layout.
- **Hiding** works like the stats panel (`drawer.ts` does it for both). While the user arranges the streams the
  toolbar stays, because "Done" is in it and streams are dragged to the edge that it comes from.
- **Tabs** show a name, and signs only when something is up: muted, reconnecting or failed (a click reloads), or the
  page wants to go elsewhere. The rest is in the stream's menu, behind the three dots on the tab under the pointer, a
  right click, or the corner of the stream. That menu starts with the real address, because pages choose their names. It is a page of the app's own (`menu.html`) that covers the
  window while it is open, because a menu of the system can have neither pins nor a volume bar.
- **Icons** (`icon.ts`) come from the page, never from an icon service, which would learn what is watched. The first one that
  works stays until the tile goes to another site, because some sites blink with theirs. Without one, the tab shows the first
  letter of the site. [security.md](security.md#icons-of-sites) says how they are read.
- **Sites** (`picker.ts`) are the user's favourites and those visited last, on the start page and in the box under **+**.
  Both draw them the same way: large icons first, everything as a list on request, and a search while the user types.
  Enter opens the site that the typed text means (`sites.ts`), unless it is a whole link. The favourites have the large
  icons, and those visited last have small ones under a heading, so the two cannot be mistaken for each other. Without
  any favourites, those visited last are the large ones. The stats panel does the same with its pages. There are at most 50 favourites and 30 visited sites: nobody browses more than
  that, and typing is quicker long before. The box is under **+** and not in the new stream's place, because nobody
  can tell where that will be, and going there costs another move of the hand.
- **The star** for a site is also in the menu of its stream, where the user sees whether the site is any good. Going back to **+** for it would
  cost three more clicks. Its pin puts it among the stream's buttons.
- **The start page** fills a screen without streams. Its field has the keyboard at once and stays in its place while the
  sites under it change.
- **Saved icons** (`looks.ts`) are those that a site's own page gave when it was last open, so showing the list asks no
  server for anything. A site that has never been open with an icon gets its letter. The icons travel to the app's pages
  apart from the state, which is sent too often to carry them.
- **Pages for the stats panel** (`shared/panel.ts`) are lists of their own, because score sheets and betting sites have
  nothing to do with the sites of streams. A star there keeps the exact page, and not the front page of its site. All screens
  share the lists. The panel's start page (`panel.html`) lies over the open page, which stays loaded, so going back
  is instant. Its bar has up to five favourites to switch with one click. A page gets its name from the first title
  that it had when it was opened, because titles change with every goal.
- **Buttons.** The list behind the three dots has every control and a pin for each. `buttons` in the state is for all
  screens. It holds the order of every button, also of those that are not pinned, so one that is pinned again comes back to its
  place (`pins.ts`). While one is dragged, the others slide aside and leave a gap where it will land (`drag.ts`). A control that can do nothing now is grey, and its tooltip says why. It does not
  disappear, because then nobody would know that it exists or where to look for it. A grey one can still be dragged,
  pinned and taken out.

  ![The list behind the three dots, with a shortcut and a pin for each control](pictures/controls.png)

- **Lists and menus.** For its own lists the toolbar's page grows to the whole window, so a click beside a list closes
  it and never reaches a stream. The stream's menu does the same. Sound and screens are menus of the system.

**Two things about macOS.** Marking parts of the toolbar's page as draggable did not move the window on a Mac, so the
toolbar says when it is dragged and `main.ts` moves the window. In full screen, the menu bar comes down when the
pointer touches the top, so a toolbar hidden there comes out below it (`menuCover()`) and
moves up when the menu bar leaves.

**On Windows and Linux** the window keeps the system's title bar, and Alt shows the menu bar, which costs no room
otherwise.

## Buttons of a stream

`streamButtons` in the state says which buttons every stream has, and in which order. It is one choice for all streams, because
nobody wants to look for the same button in another place on each. They show in one of two places:

- **In the corner** (`corner.ts`) of a stream that shows only its video, while the pointer is on it and has moved in the last two
  seconds. With the stream's menu open they stay, so the user sees at once what a pin does.
- **In a strip above a page shown whole** (`strip.ts`), 30 pixels high. The page gets less height instead of being covered, because
  sites have their own buttons at the top. Nobody shows a whole page to watch, so the pixels are not missed. The window's own page
  draws the strip in the room that the stream leaves. Only the strip has the address, which cannot be taken out.

`fitStreamBar()` leaves out what a small stream has no room for: the volume's number, then its bar, then the last buttons. All
of them are in the menu.

A click on the address, in the strip or in the menu, opens the box from under **+** in its place. The page opens in the same
tile, which keeps its volume, its place and its way back.

Back and forward are grey while there is no page to go to. They are in the stream's menu too, and a stream that failed
or asks about another site offers "Go back" in its place. `step()` in `tile.ts` uses the engine's own history of the tile,
which skips pages that sent the user on without a click. While an address that the user typed still loads, going back
stops that and keeps the page that is still there. When a link turns out to be dead, the app returns to the page
with the link by itself, also as a step back. The history is not kept after a restart.

## Tour

An empty window has nothing to point at, so the tour for new users plays on four drawn matches (`tour.ts` has its steps and
texts). They are ordinary tiles with real videos, and every step is done with the app's real controls.

- **Own streams step aside.** `aside` in `main.ts` holds the user's state meanwhile, and only that is ever saved. So nothing
  of the practice is left, also when the app is closed or crashes halfway. The toolbar's settings, favourites and
  trusted sites are changed in both, because the user means them for good.
- **What the user does moves it on.** `noticeForTour()` turns changes of the state into what the steps wait for. Next appears
  when a step is done, and the tour can be skipped at any time.
- **Highlights.** The snapshot says what the step is about, and each of the app's pages marks its own part of it.
- **One screen.** The other windows close during the tour and come back after it. Practice matches cannot be closed.
- `welcome` in the state is true until the user has taken the tour or added a stream. A file from an older version has no
  such entry, so people who update are not taken for new ones.

## Stats panel

Every screen has a panel at its right side for one page of the user's choice (`panel.ts`). The Dock
is the model:

- **Hiding on (default):** it slides out over the streams when the pointer rests at the edge, and goes
  in shortly after the pointer leaves. It covers the streams instead of making room, because
  otherwise every video would change size twice for each look. Opened with the keyboard, it stays
  until the pointer has been there and left.
- **Hiding off:** it takes its width from `stage()`, so layouts and Arrange need not know about it.

![Tabs at the side, five streams, and a page with live scores that stays open at the right](pictures/side-tabs-stats.png)

The streams keep pointer events to themselves, so `drawer.ts` looks where the pointer is several times
a second. It has to rest at the edge for a moment, because it also passes there on its way to
another screen. No site is loaded before the panel first comes out. Going in takes it out of the
window without closing it, so the site keeps its place.

A hidden panel leaves a mark at the edge (`hint.html`): a short, half see-through bar, as phones use for
panels at the side. It grows when the pointer comes near, and a click on it opens the panel.

The first width is 420 pixels, where sites show their phone layout. Page, width and hiding are kept
with the screen's layout.

The page is a tile, so the same locks and reloads apply, but its helper gets no settings: it enlarges
nothing, and a video in the page never causes a reload. Around it is a page of the app's own
(`panel.html`) with a slim bar and the edge for dragging.

## Several screens

Each screen that the user chose has a window of its own, because macOS shows no window across two
screens. Every window loads the same pages, with a toolbar for the streams on that screen. The others
start in full screen, and the user can make
them normal windows. Screens that were not chosen are never touched.

- Screens are remembered by name, because the system's numbers for them can change. The one with the
  app's window has no name in the streams, so it can move. If it moves to a chosen screen, the two
  screens trade what they show.
- A stream remembers its screen. If that one is not open, `screenOf()` puts it in the app's window, so
  nothing is lost when a screen is unplugged and everything returns with it.
- `viewOf()` gives the state as if one screen were all there is. Layouts and sizes work on that, and
  need not know about other screens.
- A screen belongs to a place, not to a stream, so two streams that trade places trade screens.
  The page moves between windows without loading again.
- When screens are first used, the main stream stays and the others share the rest in equal tiles.
  A new stream goes to the screen whose toolbar added it.
- There is one main stream, because the sound follows it. A new one takes the large place on its own
  screen, or trades with the main stream if its screen has equal tiles.
- A drag to another screen adds the stream there, unless it ends on the middle of a stream. One
  stream can fill a screen, so "empty space" alone would make it impossible to add a second.
- A page cannot know what is on another screen, so the drag layer sends the position and the main
  process finds what is there.

## Showing only the video

Sites put the player in frames inside frames, often from different origins. The helper in each
frame picks the largest video that is really playing, pins it over the frame, hides the rest, and
tells the frame above, which does the same to the iframe. It repeats the check every second,
because players rebuild themselves. The check covers everything around the video too: YouTube moves its playing
video to another part of the page when the tile becomes narrow or wide. A different video has to be 1.5 times larger to take over, so
an advert beside the match does not steal the tile. Turning it off restores the page.

Videos that are not shown do not count, because YouTube keeps the last player hidden behind its lists. Neither do videos
inside a link: they preview another page, like the ones that play while the pointer rests on a thumbnail.

All of this is done with a user style, which outranks anything the page can write. YouTube, for one, writes its own size
and place on the video again whenever the tile changes size. The rest is hidden and also clipped, which covers parts
of the page that no style from outside can reach. Sizes of the rest stay as they were, because sites measure their
adverts to find out whether they are blocked.

## Adverts

Requests to known advert addresses are refused, using
[Ghostery's engine](https://github.com/ghostery/adblocker) and the EasyList and uBlock Origin lists.
The lists are fetched once a day and kept in the app's data folder. They are not bundled, because
they go stale within days and have licences of their own. Only their address rules are used: rules
that hide elements are not needed here, and rules that run scripts would let a list act in a page.

The engine does not know every kind of rule and can misread one so badly that it blocks half the web.
Such rules are left out (`rules.ts`), and lists are only used if they let ordinary player
requests through.

Reading the lists of adverts and dangerous sites takes most of a second. The main process answers every click and every
request of the streams, so a thread of its own does it (`worker.ts`), and the result is saved in a form that the next
start can use at once. For the dangerous sites that is a sorted row of numbers, one for each name.

## Sound

| Mode                   | Main stream | Others |
| ---------------------- | ----------- | ------ |
| Others quiet (default) | full        | 15%    |
| Main only              | full        | silent |
| All                    | full        | full   |

These are the usual volumes. The user can change the 15% for all streams at once, and the volume of each stream
in the role that it has now. A stream keeps one for each role (`volume` and `quiet`), so the bar always says what is
heard, and a quiet stream that was turned up does not change how loud it is as the main one. Picking a choice under Sound clears
both for every stream, so that it does what its name says, and until then the button says "custom". Silence by "Main only"
cannot be overruled for one stream, so the bar is grey then.

**Scrolling** on a stream changes its volume while only the video shows, because there is nothing to scroll. The page
helper passes the wheel on, and the main process accepts that only while the pointer is on that stream. On a page shown
whole, the wheel belongs to the page. macOS turns the direction around for "natural" scrolling, and
`scrollsNaturally()` turns it back, so that up is always louder.

The default keeps the other commentators just loud enough that a goal is noticed. Volume is set on
the page's video and audio elements, and "silent" mutes the whole page. A page that makes sound in
some other way is therefore not turned down in "others quiet", only in "main only".

## A window of its own

A page in a small tile would see that the window around it is much larger, which is also what open
developer tools look like, and some players then refuse to play. The helper therefore reports the
tile's size as the window's size.

## Recovery

A stream reloads when its page fails to load, the server answers with an error, its process
crashes or hangs, or the video stops moving for 8 seconds without being paused. The first reload
comes after half a second, and later ones after 2 seconds to 1 minute. After eight tries the tile
offers "Try again". A minute of playing resets the count.

While only the video shows, the helper also looks for a player that failed in other ways:

| What it sees                                                     | Reloads after                    |
| ---------------------------------------------------------------- | -------------------------------- |
| the video was taken away or has an error, and no other one loads | 1.5 seconds                      |
| nothing but a short text about an error                          | 1.5 seconds                      |
| the video was taken away and another one is loading              | 8 seconds                        |
| the picture is dark and does not change, although time passes    | 5 seconds                        |
| the picture does not change, although time passes                | 15 seconds, then 5 or 15 minutes |
| the video is paused with nothing left to play                    | 8 seconds                        |

It checks once a second and compares tiny copies of the picture. A picture that does not change may
be a "back soon" card, which a reload does not help, so it gets patient quickly.

Not noticed: a player that covers a video that could go on, because the user may have paused it.

## Updates

Everything the app is made of, the browser engine included, comes with a version, so one update brings
all of it. Electron's own updater is not used: on macOS it wants the new version to
have the same signing identity as the old one, and an app that is signed ad hoc has none.

`update.ts` looks for a newer signed release at the start and every six hours. The user's click downloads it
into a folder beside the app, where it is checked and unpacked. A running app still reads from its files, so a
small script waits until it has quit and then trades the two with renames. That happens at "Restart to update"
or at the next normal quit, never during a match.

**Telling the user.** Nothing pops up: that would cover a match and cost a click. The Update button has an "i" at its end,
which lists what is new when the pointer rests on it. A click keeps the list open, which also makes it work with the keyboard.
Where the toolbar is hidden, its mark turns green. The list is the part "In short" of the changelog, which the release
script puts into the signed `update.json`. A version without that part has no "i".

On Windows the download is the installer itself, which waits for the app to quit and shows nothing. On Linux, replacing
a package takes an administrator, so the app only opens the download page. `update.json` has zips for macOS at its top,
where versions up to 0.5.0 look, and everything else under `systems`. That includes a `.tar.xz` for macOS, which is about a
quarter smaller than the zip and is what newer versions download.

**Who gets what** (`channel.ts`). Everyone starts with stable versions, so a fix such as 0.6.1 reaches them while 0.7 is
still in alpha. "Versions to Get" in the menu adds betas and release candidates. Alphas are not on offer there: a tester
joins by installing one from a link, and gets the later ones, and everything else, through the Update button. Only then does the menu
show "Alpha", with "Stable" and "Beta" to leave. The app notes which version ran last. If a new one is less
finished than what the user gets, it was installed by hand, and that counts as joining; otherwise leaving would not outlast
the next start. A choice holds until the user makes another, also across stable versions. An update that was already downloaded
is thrown away if the new choice leaves it out. Versions up to 0.7.0-alpha.4 had one switch for alphas and betas, and it now
means betas.

A version for a newer macOS than the user has is not
offered. A copy that its user cannot change, such as one in `/Applications` without admin rights, says how to
install one that updates itself. Builds without a key, such as `npm start`, do not look for updates.

## Installers

- **Windows:** one click, for the user's own account. Not for ARM computers in particular: they run it through
  Windows's own translation.
- **Mac:** a package that installs into `~/Applications`. macOS freezes some apps that a browser downloaded and Apple did
  not check. What an installer puts in place carries no download mark, so it opens normally after one approval.
- **Linux:** a `.deb`. Not an AppImage: on Ubuntu those start without the browser engine's sandbox and do not say so. The
  app is started with `--ozone-platform=x11`, because under Wayland an app cannot know where the pointer is, which
  the hidden toolbar, the stats panel and the buttons on streams need.

## Tests

| What                     | How                                                                                                       | When                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `tests/unit`             | the shared functions; layouts of 1 to 16 streams in five window shapes; publishing, in a made-up project  | every pull request, on Linux              |
| `tests/fuzz`             | random sessions of up to 60 steps, damaged files, odd links, lists and server answers                     | the same, and new cases every night       |
| `tests/e2e`              | the built app against local pages that imitate stream sites                                               | every pull request, on Linux and Windows  |
| `tests/e2e/fuzz.test.ts` | the built app under random commands, crashes and window sizes, and pages that tear themselves apart       | the same, and new cases every night       |
| `test-installer.mjs`     | installs, opens and removes the app as a user would; on Windows an older copy also updates itself         | every pull request, on Linux and Windows  |
| `published.yml`          | the same installation with the published files                                                            | after each release, which waits for it    |
| `codeql.yml`             | CodeQL, a free analyser that looks for security mistakes. Results are under the repository's Security tab | every pull request, on `main`, and weekly |
| `ci.yml`                 | new packages with a serious known weakness are refused                                                    | every pull request                        |
| `npm run test:mac`       | the tests on a Mac, the packaged app's signature, whether it starts and updates itself                    | by hand, and in every release             |

- **Changes to text only** skip the app's tests and installers. Pull requests pack the Windows installer loosely, which takes
  seconds instead of minutes, and `main` packs it as releases do.
- **Unit and fuzz tests.** After every random step, no stream may be lost, hidden or under another one, and a restart has
  to bring back the same. Pull requests always try the same cases, so that they never fail for something they did not
  change. `FUZZ_SEED=<number>` repeats a night of `fuzz.yml` that failed.
- **End-to-end tests** also fail for any error that nothing caught, in the app, its pages or the page helper. On Linux six
  run at a time. They mostly wait, and more than six gained nothing on four processors.
- **On Linux**, the installer's test also checks that pages are in the sandbox.
- **On a Mac**, the tests run on the maintainer's own, because GitHub's free ones were often unavailable for hours. CI
  never uses that Mac: this repository is public, and a stranger's pull request must not run code on it. The Intel app
  is started through Apple's Rosetta where possible, and a failure there is only a warning.

**Not covered**

- Real streaming sites ([#2](https://github.com/MichaelMorami/multiview-streamer/issues/2)).
- How macOS treats a copy that a browser downloaded, and full screen with two screens. The tests only imitate a second screen.
- Keyboard shortcuts on macOS, which is expected to keep simulated keys from the menu.
- The headers that make the app look like Chrome, which need a server with a certificate.
- Giving up after eight tries, a page that hangs, and the messages about updates.
