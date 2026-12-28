# MultiView Streamer

Watch several streams in one window, from any site that plays video in a web page.

Paste a link and it joins the others. The app arranges them to use the space, enlarges the video
and hides the page around it, blocks adverts and pop-ups, and reloads streams that crash or freeze. One stream
is the main one, large and at full volume, while the rest stay small and quiet until you switch.

## Install (macOS 13 or later)

In Terminal, run:

```sh
curl -fsSL https://raw.githubusercontent.com/MichaelMorami/multiview-streamer/main/scripts/install-mac.sh | bash
```

It installs the newest version, alphas included, in your own Applications folder (`~/Applications`),
and needs no admin account. For one version, end the line with
`| bash -s 0.3.0`.

**Updates.** From 0.5.0-alpha.5 on, the toolbar shows **Update** when a newer version is out. Click it, go on
watching, and restart when it suits you, or let it happen the next time you quit. To look for one yourself,
choose **MultiView Streamer → Check for Updates…**. Older versions update with the command above. The app
never speaks of updates inside a stream, so an "update" there is a trick.

**Why not a normal download?** The app is not notarized by Apple, because that needs a paid account.
macOS blocks such an app when a browser downloaded it, and has been seen to freeze it at the start
without any message. If you do take a `.dmg` from the
[releases](https://github.com/MichaelMorami/multiview-streamer/releases) (**arm64** for Apple silicon,
**x64** for Intel), you have to approve it under System Settings → Privacy & Security → **Open
Anyway**, which can ask for an admin password.

## Use

| To do this                                                  | Click            | Or press                        |
| ----------------------------------------------------------- | ---------------- | ------------------------------- |
| Add a stream                                                | Add stream       | Cmd+N                           |
| Keep a site as a favourite, to open from Add stream         | its star         |                                 |
| Bring back the last stream you removed                      |                  | Cmd+Shift+T                     |
| Make a stream the main one                                  | its name         | Cmd+1 to Cmd+9                  |
| Switch between one large and equal tiles                    | Layout           | Cmd+L                           |
| Drag streams to other places, or drag their edges to resize | Arrange          | Cmd+D                           |
| Choose which connected screens the app uses                 | Screens          | Cmd+Shift+F                     |
| Move a stream to the next screen                            | its screens icon | Cmd+Shift+D (main)              |
| Give a page the full height at the side, or put it back     | its column icon  |                                 |
| Show a stats page, such as live scores                      | the right edge   | Cmd+I                           |
| Keep the stats page open beside the streams, or hide it     | its pin          | Cmd+Shift+I                     |
| Change what you hear                                        | Sound            | Cmd+Shift+S                     |
| Mute one stream                                             | its speaker icon | Cmd+Shift+M (main)              |
| Show the whole page, to log in or use the site's controls   | its page icon    | Cmd+E (main)                    |
| Reload one stream, or all                                   | its reload icon  | Cmd+R (main), Cmd+Shift+R (all) |
| Allow adverts, if a player needs them, or block them again  |                  | Cmd+Shift+A (main)              |
| Hide or show the toolbar                                    | Hide             | Cmd+B                           |

A hidden toolbar shows itself while the pointer is at the top of the window.

With several screens, the main stream first stays in the app's window and the others share the rest.
In **Arrange**, drag a stream to another screen to add it there, or onto the middle of a stream to
trade places. Each screen has its own toolbar and layout.

A page with scores or line-ups can use the full height of the screen beside the streams. Its column
icon puts it at the right. In **Arrange**, drag any stream to the left or right side for a column of
its own, or onto the upper or lower part of one in a column to stack them. Drag the green lines to
change the sizes.

Streams, layout and sound are remembered between runs.

If a page needs a click before it plays, show the whole page, start the video, and switch back.

## Limits

- Services with copy protection (DRM), such as most paid sports and film services, will probably
  not play yet. See [issue tracker](https://github.com/MichaelMorami/multiview-streamer/issues).
- The app plays pages you can already open. It does not find streams or get around paywalls,
  logins or copy protection.

## Develop

Needs Node 22.12 or later.

```sh
npm install
npm start          # build and run
npm run check      # lint, types, unit tests
npm run test:e2e   # drives the real app against local test pages
npm run test:mac   # tests, packages and starts the Mac app (on a Mac)
npm run test:update # only: does the packaged app update itself (after npm run dist)
npm run try:update # opens an older trial copy, so that you can click through an update yourself
npm run release    # does that, then publishes the version (maintainer)
```

[Principles](docs/principles.md) · [Design](docs/design.md) · [Security](docs/security.md) ·
[Contributing and releases](CONTRIBUTING.md) · [Work log](docs/worklog.md) · [Changelog](CHANGELOG.md)

## License

Copyright (C) 2026 MichaelMorami. MultiView Streamer is free software under the
[GNU General Public License, version 3](LICENSE) only: you may use, study, change and share it, and what
you pass on must stay under the same license, with its source. It comes without any warranty.

Versions up to 0.5.0-alpha.8 were published under the MIT License and stay available under it.
The copyright holder may offer later versions under other terms, including paid ones.
[Contributing](CONTRIBUTING.md#license-of-contributions) says what that means for code you send.
