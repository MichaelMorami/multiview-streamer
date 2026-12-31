# MultiView Streamer

Watch several streams in one window, from any site that plays video in a web page.

Paste a link and it joins the others. The app arranges them to use the space, enlarges the video
and hides the page around it, blocks adverts and pop-ups, and reloads streams that crash or freeze. One stream
is the main one, large and at full volume, while the rest stay small and quiet until you switch.

![Six matches in one window: one large, five small around it, and a slim bar with a tab for each](docs/pictures/one-large.png)

_The app on Linux, playing drawn matches with invented teams._

- **Any site.** The app needs no support from a site, only a page with a video. Copy-protected services [are the exception](#limits).
- **Your arrangement.** Drag streams to trade places, resize them, give a page the full height, or use several screens.
- **Scores at hand.** A page of your choice slides out at the right edge, or stays open beside the streams.
- **Free and private.** No account, no tracking and no server of ours. [What the app connects to](docs/security.md#data).

## Install

Open the [latest release](https://github.com/MichaelMorami/multiview-streamer/releases/latest), and under **Assets** take
the file for your computer. You do not need a terminal.

| Your computer                                           | File                           |
| ------------------------------------------------------- | ------------------------------ |
| Windows 10 or 11                                        | `MultiView-Streamer-Setup.exe` |
| Mac with an Apple chip (M1 or later), macOS 13 or later | `MultiView-Streamer-arm64.pkg` |
| Mac with an Intel processor, macOS 13 or later          | `MultiView-Streamer-x64.pkg`   |
| Ubuntu, Debian, Mint and the like                       | `MultiView-Streamer.deb`       |

For which chip a Mac has, see the Apple menu → **About This Mac**.

To try what is coming next, look among [all releases](https://github.com/MichaelMorami/multiview-streamer/releases) for
an alpha, beta or release candidate (`rc`), marked **Pre-release**.

**Your computer will warn you.** Apple and Microsoft vouch only for developers who are registered with them, and this
project is not. The warning says that they do not know the app, not that they found something. Get it only from
the page above.

- **Windows:** open the file. At "Windows protected your PC", click **More info**, then **Run anyway**. The app installs
  itself and opens, without an administrator. If Windows 11 says that **Smart App Control** blocked it, there is no such
  choice: the app runs only on computers where that is off.
- **Mac:** open the file. macOS says that it could not verify it: click **Done**. Then open **System Settings → Privacy &
  Security**, scroll down, and click **Open Anyway**. macOS asks for the password of an administrator of
  the Mac. The installer puts the app in the **Applications** folder inside your home folder.
- **Linux:** open the file with your software center, or run `sudo apt install ./MultiView-Streamer.deb`.

**Mac without an administrator password.** In Terminal, this installs the newest version, alphas included, and
macOS does not ask anything. For one version, end the line with `| bash -s 0.6.0`.

```sh
curl -fsSL https://raw.githubusercontent.com/MichaelMorami/multiview-streamer/main/scripts/install-mac.sh | bash
```

**Updates.** The toolbar shows **Update** when a newer version is out, and the **i** in it says what is new. If you hide
the toolbar, its mark at the edge is green then. On Windows and the Mac, click it, go on
watching, and restart when it suits you, or let it happen the next time you quit. On Linux it opens the download page.
To look for one yourself, choose **Check for Updates…**, in the **MultiView Streamer** menu on a Mac and in **Help** on
Windows and Linux, where the Alt key shows the menus. The app never speaks of updates inside a stream, so an "update"
there is a trick.

**Uninstall.** On Windows, use **Settings → Apps**. On a Mac, quit the app and drag it from the **Applications** folder inside
your home folder to the Bin. On Linux, run `sudo apt remove multiview-streamer`. Your streams and settings stay in the
folder `MultiView Streamer` in `%APPDATA%` (Windows), `~/Library/Application Support` (Mac) or `~/.config` (Linux).
Delete that folder too if you do not want to keep them.

## Use

A new installation offers a tour of two minutes, on four drawn practice matches. To see it again, choose
**Help → Take the Tour**. Your own streams step aside for it and come back at the end.

On Windows and Linux, press Ctrl where this says Cmd.

**Streams**

| To do this                                                 | Click                                | Or press                  |
| ---------------------------------------------------------- | ------------------------------------ | ------------------------- |
| Add a stream                                               | **+**                                | Cmd+N                     |
| Open one of your sites again                               | **+**, then its icon                 | a part of its name, Enter |
| Keep a site as a favourite, before the others              | the star in the corner of its stream |                           |
| Take a site off the list                                   | the **×** on its icon                |                           |
| Make a stream the main one                                 | its tab                              | Cmd+1 to Cmd+9            |
| Mute or reload one stream                                  | the corner of the stream             | Cmd+Shift+M, Cmd+R (main) |
| Change the volume of one stream                            | the bar in its corner                | scroll on the stream      |
| Go back, or forward again, after a link in the page        | the corner of the stream             | Cmd+[ and Cmd+] (main)    |
| Show the whole page, to log in or use the site's controls  | the corner of the stream             | Cmd+E (main)              |
| Open another address in the place of a stream              | the address in its menu              |                           |
| Allow adverts, if a player needs them, or block them again | the stream's menu                    | Cmd+Shift+A (main)        |
| Reload all streams                                         | ⋯                                    | Cmd+Shift+R               |
| Bring back the last stream you closed                      | ⋯                                    | Cmd+Shift+T               |

Your favourites, up to 50, and the last 30 sites you visited are also on the start page, which shows while nothing plays. If
there are more than fit, **Show all** lists them.

![The start page: a field for a site or a link, and under it large icons of the user's sites](docs/pictures/start-page.png)

**Layout, sound and screens**

| To do this                                                  | Click              | Or press    |
| ----------------------------------------------------------- | ------------------ | ----------- |
| Switch between one large and equal tiles                    | Layout             | Cmd+L       |
| Drag streams to other places, or drag their edges to resize | Arrange            | Cmd+D       |
| Change what you hear                                        | Sound              | Cmd+Shift+S |
| Choose which connected screens the app uses                 | Screens            | Cmd+Shift+F |
| Move the main stream to the next screen                     | drag it in Arrange | Cmd+Shift+D |

**Stats page and toolbar**

| To do this                                              | Click                         | Or press    |
| ------------------------------------------------------- | ----------------------------- | ----------- |
| Show a stats page, such as live scores                  | the right edge                | Cmd+I       |
| Go to another of your pages there                       | its icon, or the four squares |             |
| Keep that page as a favourite, apart from the streams   | its star                      |             |
| Keep the stats page open beside the streams, or hide it | its pin                       | Cmd+Shift+I |
| Put the tabs at the side or at the top                  | ⋯                             | Cmd+Shift+B |
| Hide the toolbar when not in use, or keep it in view    | ⋯                             | Cmd+B       |

![The same window with tabs at the side and a page with live scores kept open at the right](docs/pictures/side-tabs-stats.png)

**A stream's buttons** are in its corner while the pointer moves over it. While it shows its whole page, they are in a strip
above the page, together with its address. Click the address to go somewhere else in the same place.

**A stream's menu** opens with the three dots there or on its tab, or with a right click on the tab. The pins choose which
buttons all streams have. You can drag those buttons to reorder them, and one that you take out comes back to its old place.

![A stream that shows its whole page, with the strip above it and the menu open](docs/pictures/stream-menu.png)

**A tab** shows a round arrow when its stream is dead. Click that to reload it at once. Each tab has the icon of its site, or the site's first letter.

**Volume.** Each stream keeps two volumes, one as the main stream and one as a quiet one beside it. How loud the quiet ones
usually are is under **Sound**. The Sound button then says that it is
custom, and picking a choice there sets all streams back. On a page shown whole, scrolling moves the page, so use the bar in the strip above it.

**The toolbar** has the buttons you want. The three dots at its end list them all: the pin puts one in the toolbar or
takes it out, and you can drag those in the toolbar to reorder them. Each keeps its place while it is out. Tabs at the side can be made wider or narrower at
their edge. A grey button cannot do anything now, and its tooltip says why. A hidden toolbar slides out when the pointer rests at its edge, where a faint mark shows.

With several screens, the main stream first stays in the app's window and the others share the rest.
In **Arrange**, drag a stream to another screen to add it there, or onto the middle of a stream to
trade places. Each screen has its own toolbar and layout.

A page with scores or line-ups can use the full height of the screen beside the streams. In
**Arrange**, drag any stream to the left or right side for a column of its own, or onto the upper or lower part of one
in a column to stack them. Drag the green lines to change the sizes.

Streams, layout and sound are remembered between runs.

**If a stream does not play**, try these in order:

1. Reload it.
2. Show the whole page. Some players need a click or a login first. Start the video, and switch back.
3. Allow adverts for that stream. Some players do not start without them.
4. Open the page in Chrome. If it plays there and not in the app, [report it](https://github.com/MichaelMorami/multiview-streamer/issues)
   with your system, the app's version and what you see. Leave out private links.

**Passwords.** Before you type a password or card details into a page, the app shows you the site's address and asks
whether you trust it. **Ask About Passwords Again**, in the **Streams** menu, forgets your answers.

## Limits

- Services with copy protection (DRM), such as most paid sports and film services, will probably
  not play yet ([#11](https://github.com/MichaelMorami/multiview-streamer/issues/11)).
- The app plays pages you can already open. It does not find streams or get around paywalls,
  logins or copy protection.
- It opens at most 16 streams and uses at most eight screens.
- There is no installer for Linux on ARM processors, or for distributions that cannot use `.deb` files.

What is known to be broken in each version is in the [changelog](CHANGELOG.md). Report anything else in the
[issue tracker](https://github.com/MichaelMorami/multiview-streamer/issues), without private links, and security
problems [as described here](.github/SECURITY.md).

## Develop

Needs Node 22.12 or later.

```sh
npm install
npm start            # build and run
npm run check        # lint, types, unused code, unit and fuzz tests
npm run test:e2e     # drives the real app against local test pages
npm run dist:others  # packages the app for Windows and Linux
```

On Linux, run the end-to-end tests as `xvfb-run -a npm run test:e2e` to keep their windows off your screen.

Only on a Mac:

```sh
npm run dist         # packages the app for both kinds of Mac
npm run test:mac     # all tests, then packages and starts the app
npm run test:update  # whether the packaged app updates itself, after npm run dist
npm run try:update   # opens an older trial copy, to click through an update yourself
npm run test:install # installs a published version in a temporary folder and opens it
npm run release      # tests, packages and publishes the version (maintainer)
```

[Principles](docs/principles.md) · [Design](docs/design.md) · [Security](docs/security.md) ·
[Contributing and releases](CONTRIBUTING.md) · [Work log](docs/worklog.md) · [Changelog](CHANGELOG.md)

## License

Copyright (C) 2026 MichaelMorami. MultiView Streamer is free software under the
[GNU General Public License, version 3](LICENSE) only: you may use, study, change and share it, and what
you pass on must stay under the same license, with its source. It comes without any warranty.

Versions up to 0.5.0-alpha.8, and source code that was public before the change, stay available under the MIT License.
The copyright holder may offer later versions under other terms, including paid ones.
[Contributing](CONTRIBUTING.md#license-of-contributions) says what that means for code you send.
