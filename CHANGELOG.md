# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com), plus a section on what is broken.

## [Unreleased]

### In short

- New: You choose which versions you get: stable ones, or betas too. Alphas no longer come along with betas

### Changed

- **Versions to Get**, in the menu with **Check for Updates…**, takes the place of "Include Alpha and Beta Versions". It has **Stable**,
  which everyone starts with, and **Beta**. Whoever had the old switch on now gets betas, and no more alphas.
- **Alphas are for testers.** Installing one makes you a tester, and later ones then come through the **Update** button. The menu shows that
  you get alphas, and there you can go back to stable versions or betas.
- An update that was already downloaded is dropped if you choose versions that leave it out.

### Fixed

- **Back**, pressed at the moment that another page arrives, sometimes left you on that page.

## [0.7.0-alpha.4] - 2026-12-31

Compared with 0.6.2:

### In short

- New: The start page shows your sites as large icons. One click opens one, or type a part of its name
- Better: The list under + shows icons too, with your favourites first and the sites you visited last after them
- New: The stats panel has favourites of its own, for scores, score sheets and bets. One click switches between them
- New: A page shown whole has a strip above it with back, forward and its address, which you can change
- Better: The menu of a stream is smaller, with icons, a volume bar and pins that choose the buttons of all streams
- Better: Buttons that you unpin and pin again come back to their old place, and those of streams can be dragged too
- New: Each tab shows the icon of its site, so you find a stream without reading
- New: Every stream has its own volume. Scroll while the pointer is on it, or drag the bar in its corner
- New: Under Sound, you choose how loud the quiet streams play beside the main one
- New: The "i" in the Update button shows what is new in a version, before you get it
- New: If you hide the toolbar, its mark at the edge turns green while a new version waits
- Fixed: YouTube no longer turns black when you go back to a list or point at a thumbnail
- Fixed: FotMob works, and so can other sites that check whether you are human

### Added

- **A start page with your own sites**, while nothing plays: favourites as large icons, and under them those visited last, smaller. Its field
  takes a link or a part of a site's name, and Enter opens the site with the frame around it.
- **Search and the whole list** on the start page and under **+**. **Show all** lists your favourites and visited sites.
- **A star in the menu of each stream**, which keeps its site as a favourite without going back to **+**. Its pin
  puts it on the streams themselves.
- **A × on each icon** takes the site off the list. It shows while the pointer is on the icon.
- Icons are kept on your computer, so they show before a site is open.
- **Favourite pages for the stats panel**, apart from the sites of your streams. The star keeps the exact page.
- **Your favourites in the panel's bar**, up to five, to switch with one click.
- **A start page in the panel**, behind the button with four squares: your favourites, the pages you visited last, and a field that takes
  a link or a part of a page's name. The page that was open stays as it was, and the same button goes back to it.
- **A strip above a page shown whole**, with back, forward, reload, the address and the other buttons of the stream. It covers nothing.
- **Another address in the same place.** Click the address in the strip or in the stream's menu, then type, paste or pick a site. The
  stream keeps its volume and its place, and Back returns to the page before.
- **Pins in the stream's menu**, which choose the buttons in the corner and in the strip, for all streams at once. Drag the buttons there to
  reorder them, or take one out with a right click.
- **Buttons make room** for the one that you drag, in the toolbar and on the streams, so you see where it will land.
- **A button for the whole page** in the corner of each stream.
- **The icon of the site on every tab**, beside its number, at the top and at the side. The narrow bar at the side shows them too.
  A site without an icon gets its first letter, in a colour that stays the same.
- Icons that are too dark for the toolbar get a light background.
- **A volume for each stream.** Scroll up or down on a stream that shows only its video, or drag the bar in its corner, which
  also shows the volume in percent. The bar comes with the other buttons there and leaves by itself. A page shown whole has the bar in the
  strip above it, because scrolling still moves the page there. The stream's menu has it too.
- **Two volumes that stay with the stream:** one for when it is the main stream, and one for when it is a quiet one. So
  a second match can be louder than the rest, and a new main stream still plays in full.
- **How loud the quiet ones are:** 5% to 40% for all of them at once, in the menu under **Sound**. Before, it was always 15%.
- **The Sound button says "custom"**, with a sign of its own, while a stream plays at a volume that you set by hand.
- **What is new in a version, before you get it.** Rest the pointer on the **i** at the end of the **Update** button and a list opens. It closes
  when you move away. A click on the **i** keeps it open until you click elsewhere. Nothing pops up by itself.
- **The mark of a hidden toolbar turns green** while a new version waits, because the Update button is out of sight there.

### Changed

- The stream's menu is half as wide. It has icons and a volume bar, and no longer repeats the page's name. Its first line is the site.
- A button that is taken out of the toolbar keeps its place for when it comes back.
- The toolbar starts with Layout, Sound, Screens and Arrange, in this order. Buttons that you chose yourself stay as they are.
- Reload is beside Forward in the corner of a stream.
- The app remembers the last 30 sites you visited, up from 6.
- With 50 favourites, the star of other sites is grey and says why.
- The page that your panel already had is among the visited ones.
- The button for the panel's own page is gone. A click on the favourite does the same.
- Picking one of the choices under Sound gives every stream the volume that it says, and forgets those set by hand. Muted
  streams stay muted.
- Turning a stream down to nothing mutes it. When you unmute it, it is back at its usual volume.

### Fixed

- YouTube turning black before a video plays, as in 0.6.2.
- FotMob and Cloudflare's check for humans, as in 0.6.2. The alphas also no longer give the app's own name to sites.

### Broken or limited

- Going back to an older version resets the choice of buttons in the toolbar.
- A favourite gets its icon the next time you open it. Until then it has its first letter.
- A page keeps the name that it had when you first opened it, even if its title was about one match.
- Switching to another page in the panel loads it again.
- A site can still turn the app away. The app never answers a check for humans for you.
- Several streams from one site have the same icon. Their numbers and names still tell them apart.
- Sound that a page makes without a video or audio element does not follow the volume, only muting.
- Small streams have no room for the volume in percent, and the smallest none for the bar. Scrolling and the menu work there too.
- Scrolling was tested with simulated wheels on Linux, and tried on a Mac, not yet on Windows.
- If you come from 0.6.2 or older, the **i** first shows with the update after this one, because your version does not know it.
- Copies older than 0.5.0 do not look for new versions, so they cannot tell their users either.
- The update list was tested by machines on Linux and Windows, not yet by people or on a Mac.

## [0.6.2] - 2026-12-31

### Fixed

- **FotMob works**, and so can other sites that check whether you are human. The app introduced itself to sites in different
  ways: background parts of a page gave Electron's name, and the list of names in requests differed from the one that pages
  see. Cloudflare's check can take such a page for a robot, whatever you answer.
- On YouTube, the whole tile could turn black before any video played: after going back from a video to a list, and after
  the pointer rested on a thumbnail, whose preview the app enlarged.
- After going back from a video to a list, the app no longer loads the page again because the video is gone.

### Broken or limited

- A site can still turn the app away. The app never answers such a check for you.
- A video inside a link counts as a preview of another page, and is not enlarged.

## [0.6.0] - 2026-12-29

Compared with 0.5.0:

### Added

- **Windows and Linux.** An installer for Windows 10 and 11, which needs no administrator, and a package for Ubuntu, Debian
  and the like. On Windows the app updates itself as on the Mac. On Linux it says when there is a new version.
- **A Mac installer to double-click**, so that nobody needs Terminal. macOS wants one approval in System Settings.
- **A tour for new users.** A new installation offers to show you around on four drawn practice matches. You can skip it at
  any time, and **Help → Take the Tour** starts it again.
- **Back and forward for each stream**, for when a link in the page leads to a stream that does not work. They are in the
  corner of the stream and in its menu, and Cmd+[ and Cmd+] do it for the main stream. A stream that fails to load, or asks
  about another site, offers **Go back**.

### Changed

- **Buttons that cannot do anything now are grey instead of missing**, and their tooltip says why.
- The first window of a new installation shows what the app is for.
- The menu bar has **Help** on every system. On Windows and Linux, the menu bar is out of the way until you press Alt.
- The app no longer stops for a moment, up to a second in all, while it reads the lists of adverts and dangerous sites.
  That happened shortly after the start and once a day.
- Once you have this version, later updates on a Mac are a smaller download.

### Fixed

- On YouTube, the picture could turn black while the sound went on, until the next video started.
- On YouTube, a video could jump to the left and shrink when its tile changed size. It was easiest to see with Shorts.
- While arranging, a stream other than the dragged one could be moved out of place and stay there, so that later drags failed.
- The stats panel or a hidden toolbar could stay in when the pointer came back to the edge right after it went in.
- Streams that you had all moved back to the main window were spread over the other screens again at the next start.
- After the page of a stream crashed, changing the sound or the main stream before it was back could fail with an error.
- An error window could appear when the page of a dead stream closed itself.
- A full disk no longer keeps the app from showing a new stream. It only cannot remember it.
- When the lists of adverts or dangerous sites could not be saved, they were downloaded more and more often.

### Broken or limited

- Neither Microsoft nor Apple knows this project, so both warn at the installation. The README says what to click. Windows
  computers with Smart App Control on refuse the app altogether.
- Windows and Linux were tested by machines, not yet by people, and several screens only on a Mac.
- Linux with ARM processors, and distributions that cannot use `.deb` files, have no installer.
- People who update are not offered the tour. It is in the Help menu.
- The tour uses one screen only, and its matches have no sound. Your own streams load again afterwards.
- On YouTube, the picture can still be black for up to a second after its tile changes size.
- Back and forward start afresh when the app is restarted or a closed stream is reopened.
- Everything listed under 0.5.0 still applies, except how to install.

## [0.5.0] - 2026-12-29

Compared with 0.4.0:

### Added

- **Several screens.** **Screens** (Cmd+Shift+F) chooses which connected screens the app uses. Each has its own streams,
  toolbar, layout and sizes, and in **Arrange** you can drag a stream from one to another. When a screen is unplugged, its
  streams move to the app's window, and they return with the screen.
- **Full-height columns** for pages such as live scores and line-ups: in **Arrange**, drag a stream to the left or right
  side of a screen.
- **A stats panel** (Cmd+I) for a page of your choice. It slides out at the right edge of the screen, like the Dock, or stays
  open beside the streams.
- **Updates inside the app.** When a newer version is out, the toolbar shows **Update**. Only updates that carry this
  project's signature are accepted. The app menu has **Check for Updates…** and **Include Alpha and Beta Versions**.
- **A check before you type a password or card details into a page**, so that you look at the site's address first.
  **Streams → Ask About Passwords Again** forgets the sites that you trusted.
- **Known dangerous sites are refused**, from a free public list that is fetched once a day. What you watch is compared
  on your computer and sent nowhere.

### Changed

- **A new, slimmer toolbar**, with tabs at the top or at the side, chosen for each screen. The tabs are calm: a name,
  and signs only when a stream is muted or dead. The rest is in the stream's menu, by right-click or the three dots.
- **Hiding works like the Dock.** A hidden toolbar takes no room and slides over the streams from its edge.
- **Mute, reload and the menu appear in the corner of a stream** while the pointer moves over it.
- **Choose your buttons** with the pins behind the three dots of the toolbar. Dragging reorders them.
- **+** lists your favourite sites first, and then sites you used lately.
- On a screen with **one large**, choosing a stream as the main one makes it large there.
- **The license is now the GNU GPL, version 3**, instead of MIT. The app stays free and open source, and
  copies that others pass on must stay so too. Versions up to 0.5.0-alpha.8, and source code that was public
  before this change, remain under MIT.

### Fixed

- A drag in **Arrange** that the system interrupts no longer leaves the streams stuck out of place.

### Security

- A tile asks before it goes to another site in more cases than before, with the name of the site.
- Pages can no longer change your clipboard, open the print or file dialogs, or float a video over other apps.
- Pages from the internet cannot reach your router, other devices at home, or programs on your computer.
- A page that closes itself gets a new view, and one that keeps changing its address no longer slows the app.

### Broken or limited

- Coming from 0.4.0, install this version with the command in the README. It can update itself to later ones, but not
  from a folder that your account cannot change.
- If a new version does not open, go back with the install command and the number of an older one.
- On macOS, **Displays have separate Spaces** (System Settings → Desktop & Dock) has to be on to use several screens, as
  it is by default. At most eight screens are used.
- The stats panel is always at the right side, always silent, and begins at the page you chose after a restart.
- A stream in a column cannot be the main one until it is put back.
- No list knows every dangerous site, and a harmless one can be on it by mistake. On the very first start, nothing is
  refused until the list has arrived.
- A page can draw something that looks like a password field in ways that the app does not recognise. When the app does
  not ask, that says nothing about the site.
- "Copy link" buttons inside pages do nothing, and sites that need a helper program on your computer do not work with it.
- No buttons appear on a stream that shows its whole page. Use its tab.
- Dragging the window by the toolbar does not snap it to the sides of the screen, as dragging its title bar can.
- Everything listed under 0.4.0 still applies.

## [0.4.0] - 2026-12-27

Compared with 0.3.0:

### Added

- **Arrange** (Cmd+D): drag a stream onto another to swap them, or drag an edge to resize. Your
  sizes are remembered for each layout and number of streams.
- Favourite sites: star a stream's site and open it later with one click. Until a video plays, links
  to the same site open in the tile, so you can browse from a favourite to a match.
- **Reopen Closed Stream** (Cmd+Shift+T) brings back the last 20 streams you removed, one by one.
- Streams also reload when the player shows an error, goes dark or stands still.

### Changed

- Failed streams reload within seconds: about 2 after an error, 5 after going dark, 8 after freezing
  and 15 when the picture stands still.

### Fixed

- The advert blocker in 0.3.0 broke many players, because it misread one rule in the public lists.
- A stream in a small tile no longer looks to its page as if developer tools were open, which can
  make a player refuse to play.

### Broken or limited

- On some Macs the app freezes at the start, without a message, when a browser downloaded it. This
  affects every version. Install it with the command in the README instead.
- Services with copy protection (DRM) will probably not play, and some other streams that work in
  Chrome may still show an error here.
- Adverts inside the video itself still show, and others can show until the video starts.
- A picture that does not move, such as a half-time card, is reloaded too: after 15 seconds, then
  after 5 more minutes, then every 15. So is a connection that needs over 8 seconds to catch up.
- Error messages are recognised in English only, and not when they cover a paused video.
- A reopened stream loads its page again, so it does not continue where it was.
- A favourite is the site's front page, not the page you were on. A link that opens a new window on
  a different site is blocked as a pop-up.
- A video is never stretched, so a tile that is not 16:9 has black bars. While arranging, clicks do
  not reach the streams.

## [0.3.0] - 2026-12-27

### Added

- Adverts are blocked by address, using the public EasyList and uBlock Origin lists. If a player
  refuses to start without its adverts, allow them for the main stream with Cmd+Shift+A.

### Fixed

- Adverts that force themselves on top no longer cover a stream whose video has started.
- A hidden toolbar comes back while the pointer is at the top of the window. **Keep** makes it stay.
- Two equal streams sit side by side, unless stacking makes them clearly larger.
- Embedded players may ask to use their own cookies, and sites are told about the browser engine
  the way Chromium browsers do it. Some streams may have failed for lack of this.

### Broken or limited

- Adverts inside the video itself still show. So do ones placed over a page that has not started
  its video yet, if their address is not on the lists.
- The first start needs a few seconds to fetch the lists, and adverts can show until then.
- Some streams that work in Chrome may still show an error here.
- Everything else listed under 0.2.0 still applies.

## [0.2.0] - 2026-12-27

### Added

- A download for Macs with an Intel processor (`x64`), next to the one for Apple silicon (`arm64`).

### Broken or limited

- The Intel app has had one short try on a real Intel Mac, where it worked. Several streams at once
  may be too much for an older one.
- Needs macOS 13 or later. That was already so in 0.1.0, but was not written down.
- Everything listed under 0.1.0 still applies, except that Intel Macs are now supported.

## [0.1.0] - 2026-12-26

First version: watch several streams in one Mac window.

### Added

- Add a stream by pasting a page link or an embed code, up to 16.
- Automatic arrangement with one large stream or equal tiles, and one-click switching.
- Only the video is shown, enlarged to fill its tile, including players in frames from other sites.
- Sound modes: others quiet, main only, all. Mute per stream.
- Pop-ups, redirects to other sites, downloads, dialogs and device access are blocked.
- Streams that fail, crash or freeze reload by themselves.
- Streams, layout and sound are remembered. The screen stays awake while streams are open.

### Broken or limited

- Tested against imitation stream pages only, not yet against real streaming sites.
- Services with copy protection (DRM) will probably not play.
- A player that replaces a crashed video with its own error message is not reloaded automatically.
- macOS asks for approval at first launch, because the app is not notarized.
- Mac with Apple silicon only.
