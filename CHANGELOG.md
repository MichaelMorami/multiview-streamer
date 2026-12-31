# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com), plus a section on what is broken.

## [0.7.0-alpha.5] - 2026-12-31

### In short

- Fixed: FotMob works, and so can other sites that check whether you are human

### Fixed

- FotMob and Cloudflare's check for humans, as in 0.6.2. The alphas also no longer give the app's own name to sites.

### Broken or limited

- A site can still turn the app away. The app never answers such a check for you.

## [0.7.0-alpha.4] - 2026-12-31

### In short

- New: The start page shows your sites as large icons. One click opens one, or type a part of its name
- Better: The list under + shows icons too, with your favourites first and the sites you visited last after them
- New: The stats panel has favourites of its own, for scores, score sheets and bets. One click switches between them
- Fixed: YouTube no longer turns black when you go back to a list or point at a thumbnail

### Added

- **A start page with your own sites**, while nothing plays: favourites as large icons, and under them those visited last, smaller. Its field
  takes a link or a part of a site's name, and Enter opens the site with the frame around it.
- **Search and the whole list** on the start page and under **+**. **Show all** lists your favourites and visited sites.
- **A star in the corner of each stream**, which keeps its site as a favourite without going back to **+**. The stream's menu
  has it too.
- **A × on each icon** takes the site off the list. It shows while the pointer is on the icon.
- Icons are kept on your computer, so they show before a site is open.
- **Favourite pages for the stats panel**, apart from the sites of your streams. The star keeps the exact page.
- **Your favourites in the panel's bar**, up to five, to switch with one click.
- **A start page in the panel**, behind the button with four squares: your favourites, the pages you visited last, and a field that takes
  a link or a part of a page's name. The page that was open stays as it was, and the same button goes back to it.

### Changed

- The app remembers the last 30 sites you visited, up from 6.
- With 50 favourites, the star of other sites is grey and says why.
- The page that your panel already had is among the visited ones.
- The button for the panel's own page is gone. A click on the favourite does the same.

### Fixed

- YouTube turning black before a video plays, as in 0.6.1.

### Broken or limited

- A favourite gets its icon the next time you open it. Until then it has its first letter.
- A page keeps the name that it had when you first opened it, even if its title was about one match.
- Switching to another page in the panel loads it again.

## [0.7.0-alpha.3] - 2026-12-30

### In short

- New: Each tab shows the icon of its site, so you find a stream without reading

### Added

- **The icon of the site on every tab**, beside its number, at the top and at the side. The narrow bar at the side shows them too.
  A site without an icon gets its first letter, in a colour that stays the same.
- Icons that are too dark for the toolbar get a light background.

### Changed

- The **i** that shows what is new is inside the **Update** button, at its end.

### Broken or limited

- Several streams from one site have the same icon. Their numbers and names still tell them apart.

## [0.7.0-alpha.2] - 2026-12-30

### In short

- New: Every stream has its own volume. Scroll while the pointer is on it, or drag the bar in its corner
- New: Under Sound, you choose how loud the quiet streams play beside the main one

### Added

- **A volume for each stream.** Scroll up or down on a stream that shows only its video, or drag the bar in its corner, which
  also shows the volume in percent. The bar comes with the other buttons there and leaves by itself. The stream's menu has steps from 5% to 100%, also for pages
  shown whole, where scrolling still moves the page.
- **Two volumes that stay with the stream:** one for when it is the main stream, and one for when it is a quiet one. So
  a second match can be louder than the rest, and a new main stream still plays in full.
- **How loud the quiet ones are:** 5% to 40% for all of them at once, in the menu under **Sound**. Before, it was always 15%.

- **The Sound button says "custom"**, with a sign of its own, while a stream plays at a volume that you set by hand.

### Changed

- Picking one of the choices under Sound gives every stream the volume that it says, and forgets those set by hand. Muted
  streams stay muted.
- Turning a stream down to nothing mutes it. When you unmute it, it is back at its usual volume.

### Broken or limited

- Sound that a page makes without a video or audio element does not follow the volume, only muting.
- Small streams have no room for the bar, and the smallest none for the percentage. Scrolling and the menu work there too.
- Scrolling was tested with simulated wheels on Linux, and tried on a Mac, not yet on Windows.

## [0.7.0-alpha.1] - 2026-12-30

### In short

- New: The "i" beside Update shows what is new in a version, before you get it
- New: If you hide the toolbar, its mark at the edge turns green while a new version waits

### Added

- **What is new in a version, before you get it.** Rest the pointer on the **i** beside **Update** and a list opens. It closes
  when you move away. A click on the **i** keeps it open until you click elsewhere. Nothing pops up by itself.
- **The mark of a hidden toolbar turns green** while a new version waits, because the Update button is out of sight there.

### Broken or limited

- The **i** first shows with the update after this one, because the version that you have now does not know it.
- Copies older than 0.5.0 do not look for new versions, so they cannot tell their users either.
- Tested by machines on Linux and Windows, not yet by people or on a Mac.

## [0.6.2] - 2026-12-31

Includes the fix of 0.6.1: YouTube no longer turns black after going back to a list or pointing at a thumbnail.

### Fixed

- **FotMob works**, and so can other sites that check whether you are human. The app introduced itself to sites in different
  ways: background parts of a page gave Electron's name, and the list of names in requests differed from the one that pages
  see. Cloudflare's check can take such a page for a robot, whatever you answer.

### Broken or limited

- A site can still turn the app away. The app never answers such a check for you.

## [0.6.1] - 2026-12-31

### Fixed

- On YouTube, the whole tile could turn black before any video played: after going back from a video to a list, and after
  the pointer rested on a thumbnail, whose preview the app enlarged.
- After going back from a video to a list, the app no longer loads the page again because the video is gone.

### Broken or limited

- A video inside a link counts as a preview of another page, and is not enlarged.

## [0.6.0] - 2026-12-29

Everything from the 0.6.0 alphas, now stable. The app is the same as 0.6.0-alpha.5. Compared with 0.5.0:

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

## [0.6.0-alpha.5] - 2026-12-29

### Changed

- **Buttons that cannot do anything now are grey instead of missing**, and their tooltip says why: Arrange with a single
  stream, Screens with a single screen, Reopen before a stream was closed, and back and forward in the corner of a stream
  before you have followed a link.

### Broken or limited

- Nothing known.

## [0.6.0-alpha.4] - 2026-12-29

### Added

- **Back and forward for each stream**, for when a link in the page leads to a stream that does not work. Once you have
  followed a link, both are in the corner of the stream, beside mute and reload. They are also in the stream's menu, and
  Cmd+[ and Cmd+] do it for the main stream. A stream that fails to load, or asks about another site, offers **Go back**.

### Broken or limited

- Back and forward start afresh when the app is restarted or a closed stream is reopened.

## [0.6.0-alpha.3] - 2026-12-29

### Fixed

- On YouTube, the picture could turn black while the sound went on, until the next video started. It happened when a
  tile became narrower or wider, such as after adding or closing a stream.
- While arranging, a stream other than the dragged one could be moved out of place and stay there, so that later drags failed.

### Broken or limited

- When this happens, the picture can still be black for up to a second before it returns.

## [0.6.0-alpha.2] - 2026-12-29

### Added

- **A tour for new users.** A new installation offers to show you around: four drawn practice matches, on which you switch,
  change the sound, show the whole page, arrange, and look at the scores. It ends with your own first link, and you can skip
  it at any time.
- **Help → Take the Tour** starts it again, on every system. Your own streams step aside and come back at the end.

### Changed

- The first window of a new installation shows what the app is for.
- On a Mac, the menu bar has **Help** too.

### Fixed

- On YouTube, a video could jump to the left and shrink when its tile changed size, such as after closing the other
  streams. It was easiest to see with Shorts.

### Broken or limited

- The practice matches are drawings without sound, so the tour cannot let you hear the difference between the sound options.
- During the tour, practice matches cannot be closed, and the app uses one screen only. Your own streams load
  again afterwards.
- People who update are not offered the tour. It is in the Help menu.
- The tour was tested by machines on Linux, not yet by people or on a Mac.

## [0.6.0-alpha.1] - 2026-12-29

### Added

- **Windows and Linux.** An installer for Windows 10 and 11, which needs no administrator, and a package for Ubuntu, Debian
  and the like. On Windows the app updates itself as on the Mac. On Linux it says when there is a new version.
- **A Mac installer to double-click**, so that nobody needs Terminal. macOS wants one approval in System Settings.

### Changed

- On Windows and Linux, the menu bar is out of the way until you press Alt. It now has **Help**, with the version.
- The app no longer stops for a moment, up to a second in all, while it reads the lists of adverts and dangerous sites.
  That happened shortly after the start and once a day.
- From this version on, updates on a Mac are a smaller download.

### Fixed

- On Windows with enlarged text, dragging the window by the toolbar could make it grow.
- The app no longer stops with an error when another program, such as a virus scanner, holds on to its settings file.
- The stats panel or a hidden toolbar could stay in when the pointer came back to the edge right after it went in.
- Streams that you had all moved back to the main window were spread over the other screens again at the next start.
- After the page of a stream crashed, changing the sound or the main stream before it was back could fail with an error.
- An error window could appear when the page of a dead stream closed itself.
- A full disk no longer keeps the app from showing a new stream. It only cannot remember it.
- When the lists of adverts or dangerous sites could not be saved, they were downloaded more and more often.

### Security

- On Windows and Linux, the engine no longer fetches a spelling dictionary from Google.

### Broken or limited

- Neither Microsoft nor Apple knows this project, so both warn at the installation. The README says what to click. Windows
  computers with Smart App Control on refuse the app altogether.
- Windows and Linux were tested by machines, not yet by people, and several screens only on a Mac.
- Linux with ARM processors, and distributions that cannot use `.deb` files, have no installer.

## [0.5.0] - 2026-12-29

Everything from the 0.5.0 alphas, now stable. The app is the same as 0.5.0-alpha.9. Compared with 0.4.0:

### Added

- **Several screens.** **Screens** (Cmd+Shift+F) chooses which connected screens the app uses. Each has its own streams,
  toolbar, layout and sizes, and in **Arrange** you can drag a stream from one to another.
- **Full-height columns** for pages such as live scores and line-ups: in **Arrange**, drag a stream to the left or right
  side of a screen.
- **A stats panel** (Cmd+I) for a page of your choice. It slides out at the right edge of the screen, like the Dock, or stays
  open beside the streams.
- **Updates inside the app.** When a newer version is out, the toolbar shows **Update**. Only updates that carry this
  project's signature are accepted.
- **A check before you type a password or card details into a page**, so that you look at the site's address first.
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

## [0.5.0-alpha.9] - 2026-12-28

### Changed

- **A new toolbar**, slimmer than before, with small buttons that say what they do when the pointer rests on them.
- **Tabs at the top or at the side**, chosen for each screen. Tabs at the side also show the site's address, and shrink
  to numbers when you drag them narrow.
- **Hiding works like the Dock.** A hidden toolbar takes no room and slides over the streams when the pointer rests at
  its edge. The videos no longer change size for it. Cmd+B turns hiding on and off.
- **Tabs are calm.** They show the name, a sign when a stream is muted, and a round arrow when it is dead, which reloads it.
  Everything else is in the stream's menu: right-click the tab, or use the three dots on it.
- **Mute, reload and the menu appear in the corner of a stream** while the pointer moves over it.
- **Choose your buttons.** The three dots at the end of the toolbar list every control. Pins put them in the toolbar or
  take them out, and dragging reorders them.
- **+** lists your favourite sites first, and then sites you used lately.
- **Reset sizes** shows only while you arrange.

### Removed

- The buttons on tabs for the full height and for moving to the next screen. Use **Arrange** and drag the stream to a
  side, or to the other screen.

### Broken or limited

- No buttons appear on a stream that shows its whole page, because sites have their own there. Use its tab.
- In full screen on macOS, touching the top edge also brings down the system's menu bar. A toolbar hidden there comes out
  below it, and moves up when the menu bar leaves.
- Dragging the window by the toolbar does not snap it to the sides of the screen, as dragging its title bar can.
- Everything listed under 0.5.0-alpha.8 still applies.

## [0.5.0-alpha.8] - 2026-12-28

### Added

- **Known dangerous sites are refused.** The app fetches a free public list of about 260,000 sites reported for malware,
  fake sign-in pages and scams, once a day. A tile that was going to one says so, and offers **Open anyway**. What you
  watch is compared on your computer and sent nowhere.

### Broken or limited

- No list knows every dangerous site, and a harmless one can be on it by mistake. **Open anyway** lasts until you close the app.
- The stats panel refuses such sites too, without a way to open them anyway.
- On the very first start, nothing is refused until the list has arrived.
- Everything listed under 0.5.0-alpha.7 still applies.

## [0.5.0-alpha.7] - 2026-12-28

### Added

- **A check before you type a password or card details into a page.** The field takes nothing until you have looked
  at the site's address in a window of the app and said that you trust it. Choose **Allow This Time**, which lasts
  until you close the app or the stream, or **Never Ask Again** for that site.
- **Streams → Ask About Passwords Again** forgets all of those choices. Pages that are open notice when they reload.

### Broken or limited

- A page can still draw something that looks like a password field in ways that the app does not recognise. When the
  app does not ask, that says nothing about the site.
- Checked with imitation pages.
- Everything listed under 0.5.0-alpha.6 still applies, except that there was no warning before you type a password.

## [0.5.0-alpha.6] - 2026-12-28

### Security

Update soon: this version closes gaps in how the app keeps stream pages in their place.

- A tile asks before it goes to another site in more cases than before. When there is no page to show, the question
  appears in the tile, with the name of the site.
- Pages can no longer change your clipboard, open the print or file dialogs, or float a video over other apps.
- Pages from the internet cannot reach your router, other devices at home, or programs on your computer.
- A page that closes itself gets a new view, and one that keeps changing its address no longer slows the app.

### Broken or limited

- If a site has moved to a new address, the app asks once before it follows.
- Sites that need a helper program on your computer do not work with it.
- "Copy link" buttons inside pages do nothing. Copying selected text with Cmd+C works.
- Tested with pages made for this purpose. There is no list of known dangerous sites, and no warning before you type a password.
- Everything listed under 0.5.0-alpha.5 still applies.

## [0.5.0-alpha.5] - 2026-12-27

### Added

- **Updates inside the app.** When a newer version is out, the toolbar shows **Update**. It downloads while
  you watch, and installs when you choose **Restart to update** or quit. Streams and settings are kept. A new version
  brings its libraries and browser engine along.
- **Check for Updates…** and **Include Alpha and Beta Versions** in the app menu. The second is on if you
  have used an alpha or beta.
- The app accepts only updates that carry this project's signature, and never an older version.

### Broken or limited

- This version still has to be installed with the command in the README. It can update itself to later ones.
- A copy in a folder that your account cannot change, such as `/Applications` without admin rights, cannot
  update itself. It tells you how to install one that can.
- If a new version does not open, go back with the install command and the older version's number.
- Everything listed under 0.5.0-alpha.4 still applies.

## [0.5.0-alpha.4] - 2026-12-27

### Added

- A **stats panel** on every screen, for a page of your choice such as a live scores list. It works
  like the Dock. Rest the pointer at the right edge of the screen and it slides out over the streams;
  move away and it hides. While hidden it stays loaded and keeps its place. A short, faint bar at the
  edge shows where it is.
- The pin in the panel, or Cmd+Shift+I, turns hiding off. The panel then stays open and the streams
  make room.
- Drag the panel's left edge to change its width.
- Cmd+I shows or hides the panel on the screen you are using.
- Links within the site open in the panel. Click its title to choose another page, and the house to go
  back to the one you chose.

### Broken or limited

- It is always at the right side, does not follow the match in the main stream, and is always silent.
- After a restart it begins at the page you chose, not where you left it.
- Unplugging a screen closes its panel, which then loads again when the screen returns.
- Tested with imitation pages on Linux only. A site can still refuse to work in the app.
- Everything listed under 0.5.0-alpha.3 still applies.

## [0.5.0-alpha.3] - 2026-12-27

### Added

- **Full-height columns** for pages such as live scores and line-ups. The column icon next to a
  stream's name puts it at the right side of its screen, and the other streams share the rest in the
  usual layout. It works with any number of streams, and with several columns on either side.
- In **Arrange**, drag a stream to the left or right side of a screen to make it a column. Drop it on
  the upper or lower part of a stream in a column to stack them, or on its middle to trade places.
  The place where it would land is shown.
- Drag the green lines to change a column's width and the heights in it. **Reset sizes** goes back to
  automatic sizes.

### Fixed

- A drag in **Arrange** that the system interrupts no longer leaves the streams stuck out of place.

### Broken or limited

- Tested on Linux with imitation pages only, not with real sites like Sofascore or Fotmob. If such a
  page shows only a video, use its page icon to show the whole page.
- Putting a page in a column can change its number in the toolbar, and so its Cmd+number.
- A stream in a column cannot be the main one until it is put back.
- A stream dragged to another screen cannot be stacked there in one go. Drop it at the side or among
  the streams first.
- Everything listed under 0.5.0-alpha.2 still applies.

## [0.5.0-alpha.2] - 2026-12-27

### Added

- Each screen has its own toolbar, with only the streams on that screen. Its layout, sizes and Hide
  count for that screen, and Add stream adds there. Sound, Arrange and Screens work for all of them.

### Changed

- On a screen with **one large**, choosing a stream as the main one now makes it large there. From a
  screen with equal tiles it still trades places with the main stream.
- In a window up to 1600 pixels wide, the buttons show only their setting, to leave room for the
  streams.
- Shortcuts such as Cmd+N, Cmd+L and Cmd+B work on the screen you are using.

### Broken or limited

- The main stream is marked only on the screen that it is on.
- Everything listed under 0.5.0-alpha.1 still applies, except that the toolbar was on one screen.

## [0.5.0-alpha.1] - 2026-12-27

### Added

- **Screens** (Cmd+Shift+F) chooses which connected screens the app uses. The others stay free for
  other work. At first the main stream stays in the app's window and the others share the rest.
- Any screen can hold any number of streams, with its own layout and sizes. In **Arrange**, drag a
  stream to another screen to add it there, or onto the middle of a stream to trade places.
- Choosing a new main stream trades it with the current one, also across screens.
- Each stream has a button that moves it to the next screen, and Cmd+Shift+D moves the main one.
- On another screen, the streams can leave full screen and be a normal window. Closing that window
  frees the screen.
- Unplugging a screen brings its streams back to the app's window without reloading them. They
  return when the screen does.

### Broken or limited

- The tests run on Linux with an imitation second screen, not on a Mac with two.
- On macOS, **Displays have separate Spaces** (System Settings → Desktop & Dock) has to be on, as it
  is by default. Otherwise a window in full screen turns the other screens black.
- At most eight screens are used, and two of the same model are told apart by their position. The toolbar is only on the screen of the app's window.
- While a stream is dragged to another screen, its picture stops at the edge. The place where it
  would land lights up.
- Everything listed under 0.4.0 still applies.

## [0.4.0] - 2026-12-27

Everything from the six 0.4.0 alphas, now stable. The app is the same as 0.4.0-alpha.6. Compared
with 0.3.0:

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

## [0.4.0-alpha.6] - 2026-12-27

### Added

- **Reopen Closed Stream** (Cmd+Shift+T) brings back the last stream you removed, then the one
  before it, up to 20. Each returns to its place with its settings, also after a restart.

### Broken or limited

- A reopened stream loads its page again, so it does not continue where it was.
- On some Macs the app freezes at the start, without a message, when a browser downloaded it. This
  affects every version. Install it with the command in the README instead.
- Everything listed under 0.4.0-alpha.5 still applies.

## [0.4.0-alpha.5] - 2026-12-27

### Fixed

- The advert blocker, since 0.3.0, blocked every request from other sites with "de" or "in" in its
  address, because it misread one rule in the public lists. That broke many players.
- A stream in a small tile no longer looks to its page as if developer tools were open, which can
  make a player refuse to play.

### Changed

- Failed streams reload much sooner: about 2 seconds after an error, 5 after going dark, 8 after
  freezing and 15 when the picture stands still.
- A player that shows an error instead of ever starting is reloaded too.

### Broken or limited

- Error messages are recognised in English only.
- A slow connection that needs more than 8 seconds to catch up now causes a reload.
- Everything else listed under 0.4.0-alpha.4 still applies.

## [0.4.0-alpha.4] - 2026-12-27

### Added

- Favourite sites: click the star on a stream to keep its site. Your favourites appear when you add
  a stream, and in the empty window. One click opens the site in a new tile.
- Until a video plays, a link that would open a new window on the same site opens in the tile, so
  you can browse from a favourite to a match.

### Broken or limited

- A link that opens a new window on a different site is still blocked as a pop-up.
- A favourite is the site's front page, not the page you were on.
- Everything listed under 0.4.0-alpha.3 still applies.

## [0.4.0-alpha.3] - 2026-12-27

### Added

- Under **Arrange**, drag the edge or corner of a stream to resize it. The streams beside it give or
  take the room, and an edge next to empty space can grow into it. **Reset sizes** goes back to the
  automatic arrangement.
- Your sizes are remembered for each layout and number of streams.

### Broken or limited

- A video is never stretched, so a tile that is not 16:9 has black bars.
- Everything listed under 0.4.0-alpha.2 still applies.

## [0.4.0-alpha.2] - 2026-12-27

### Added

- **Arrange** (Cmd+D): drag any stream onto another and the two trade places, in both layouts. In
  the one large layout, dropping a stream on the large place makes it the main one. **Done** or Esc
  goes back to watching.

### Broken or limited

- While arranging, clicks do not reach the streams.
- Everything listed under 0.4.0-alpha.1 still applies.

## [0.4.0-alpha.1] - 2026-12-27

### Added

- A stream reloads by itself when its player drops the video to show an error, and when the picture
  stands still or stays dark for a minute while the video claims to play.

### Broken or limited

- A break card that does not move, such as at half-time, is reloaded too: after 1 minute, then after
  5 more, then every 15.
- An error message shown over a paused video is not noticed.
- Everything listed under 0.3.0 still applies.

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
