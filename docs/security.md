# Security model

The app loads pages nobody has vetted, so it treats every stream page as hostile.

## What is protected

The computer and its files, the app's own window and state, and the user's attention.

## Threats

Ranked by how likely they are and how much they would hurt:

| Threat                                                                                    | What the app does about it                                                                                          |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1. An advert or a hijacked link leads to a site nobody chose, such as a fake sign-in page | asks before a tile goes to another site, refuses pop-ups, adverts and [known dangerous sites](#dangerous-sites)     |
| 2. A page fools the user: prizes, false updates, or "paste this command"                  | asks before [passwords](#passwords), keeps pages off the clipboard, speaks of updates only outside of streams       |
| 3. A flaw in the browser engine lets a page out of its sandbox                            | every page is in the sandbox, without Node, and fixes reach users soon through [updates](#updates)                  |
| 4. A page reaches devices on the home network                                             | cancels requests from internet pages to local addresses                                                             |
| 5. Someone tampers with the app, its libraries or its releases                            | signs updates with a key that is not on GitHub, lets new libraries wait a week, runs only code from its own archive |

What remains is under [accepted risks](#accepted-risks). The app also has to protect people who take it for a full
browser, which it is not.

## Rules, and where they are enforced

| A stream page cannot                                                         | Because                                                                                                                                                                                                               | Where                                      |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| run code on the computer                                                     | sandboxed process, no Node access, isolated helper                                                                                                                                                                    | `tile.ts`                                  |
| reach the app's interface                                                    | separate view and session; commands are accepted only from the app's own pages                                                                                                                                        | `main.ts`                                  |
| open windows or pop-ups                                                      | every request for a new window is denied; a link within the site may open in the tile until a video plays                                                                                                             | `tile.ts`                                  |
| send the tile to another site                                                | navigation to a different registrable domain is stopped, also when the site's own server forwards there, and the user is asked about the address by name. Only a link that the user has just typed may forward freely | `tile.ts`                                  |
| open other apps or use `file:` and similar links                             | only `http` and `https` are accepted                                                                                                                                                                                  | `url.ts`, `tile.ts`                        |
| use the camera, microphone, location, notifications, clipboard and so on     | only fullscreen, protected media and a player's own cookies are permitted                                                                                                                                             | `main.ts`                                  |
| take a password or card details from someone who has not checked the address | fields for them stay blocked until the user trusts the site in a system window                                                                                                                                        | `password.ts` in `src/main` and `src/tile` |
| change the clipboard, print or float a video over other apps                 | the page's own functions for these are replaced                                                                                                                                                                       | `preload.ts` in `src/tile`                 |
| reach this computer's servers or the home network                            | requests to local addresses are cancelled, unless the page itself comes from there                                                                                                                                    | `home.ts`                                  |
| download files or open a file dialog                                         | every download is cancelled, and pages have no access to file dialogs for saving or whole folders                                                                                                                     | `main.ts`, `tile.ts`                       |
| block the app with dialogs                                                   | dialogs and "leave this page?" prompts are off                                                                                                                                                                        | `tile.ts`                                  |
| close its tile, or slow the app by changing its address                      | a closed page gets a new view, very long addresses are not saved, and saving waits for a pause                                                                                                                        | `main.ts`, `tile.ts`                       |

The interface pages have a strict content security policy, load nothing from the network, and show
page titles as text, never as HTML. The packaged app cannot be started as plain Node, and it only
runs code from its own integrity-checked archive.

## The page helper

It runs in an isolated world in every frame, and gives the page nothing but the size of its tile. It can send the app only
this:

- a request for its own tile's settings;
- how its video is doing: "playing", "stalled" or "still";
- whether the user already trusts this site with passwords, and a request to ask them. The app takes the site's address
  from the browser engine, not from the message;
- the pixels of its site's icon, when the app asks for them.

Frames tell their parent that they hold a video with `postMessage`. A page can fake that message or the health report.
The worst result is a wrong element enlarged in its own tile, or its own tile reloading.

The helper also passes on the turns of the wheel. The app counts them only while the pointer is on that stream, and they
change nothing but its volume. The page itself cannot send them, and turns that its scripts make up are ignored.

## Icons of sites

A tab shows the icon that the page names, or else `/favicon.ico` of its site. Either is a file from a stranger (`icon.ts` in `src/main` and `src/tile`).

- The app fetches at most eight for each page that loads, each up to 512 KB. The rules for dangerous sites and the home network hold, also
  when a server forwards the request, and no cookies are sent.
- The app itself never reads the file, because a flaw in reading pictures would then be a way out of the sandbox. The page helper
  does it, in the sandbox of the page that named it, and answers with 64 × 64 plain pixels. The app checks their number and makes
  a picture of its own from them for the toolbar and the start page.
- Those pictures are saved for favourites and visited sites. Showing them fetches nothing, and what is read back from the
  file is used only if it looks like such a picture.
- A page can still show the icon of another site, as in any browser. The real address is in the tab's tooltip, at the top of the stream's menu, and in
  the strip above a page shown whole. All three are drawn by the app, outside the page or over it, and the site's name stands out in the strip.

## The stats panel

Each screen's page is locked down like a stream and shares their browser profile, so a login there is kept.
Stream pages cannot read it, because it belongs to another site. The bar above it and the mark at the edge are pages of
the app's own, and commands are accepted from them.

## The practice matches

The tour's pages are part of the app, but are locked down like any stream. They have a browser profile of their own, in memory,
which answers every request from the app's files (`practice.ts`). So they reach neither the internet nor the cookies of
real streams, and work without a connection.

## Updates

An updater is trusted to replace the app, so it accepts little (`update.ts`):

- **Signed by us.** Each release has an `update.json` with the version, the checksums and an Ed25519
  signature. The private key is on the computer that publishes releases, never on GitHub, and the public
  half is built into the app. So someone who takes over the GitHub account cannot publish
  an update by themselves. GitHub's own checksum could not show that.
- **Never backwards.** The version is part of what is signed, and only a newer one than the running
  one is accepted, so an old version with a known weakness cannot be passed off as an update.
- **Checked before anything is replaced:** the signature, then the size and checksum of the download,
  then, on macOS, the app's own code signature. The addresses are fixed in the app, not taken from GitHub's answer.
- **Out of reach of pages.** Updates show only in the app's toolbar and menu, and in windows of the system.
  A message about an update inside a stream is never from the app.
- **Its words are signed too.** What the app says about a new version comes from `update.json`, not from the release's
  page on GitHub, and is shown as plain text.
- **Only when asked.** Nothing is downloaded or installed before the user clicks.
- The old app comes back if the new one could not be put in place.

If the key is lost, installed apps refuse everything after it, and users have to run the install command
once. If it is stolen, whoever has it still needs a way to publish a release, and the same step
replaces it. Keeping users from hearing of an update is possible for whoever controls GitHub or the network.

## Dangerous sites

`danger.ts` refuses every request to a site on
[HaGeZi's Threat Intelligence Feeds](https://github.com/hagezi/dns-blocklists), a free public list of about
260,000 sites reported for malware, phishing and scams. It is fetched once a day, and addresses are compared on this
computer, so nobody learns what is watched. If a tile was going there, it says so, and the user can open the site
anyway until the app closes. New dangerous sites are missing from any such list, and a few harmless ones are on it.

## Passwords

The question names the site of the frame that holds the field, and the page around it if that is another site. Only the
user's own click or typing leads to it, so that a page cannot nag. "Allow this time" covers one site in one tile
until that closes. "Never ask again" covers the site everywhere, but its unencrypted pages separately.
A page made to look different from any sign-in form can avoid the question, so it is a help and not a guarantee.

## Data

`streams.json`, in the app's data folder, holds the links, the favourite and visited pages of the stats panel, favourite and recent sites, sites trusted with
passwords, the last 20 removed links, the names of the screens, and the settings. On macOS and Linux only the user's
account can read it, and on Windows it is in the user's own profile. The same goes for `site-icons.json` beside it, with the icons of favourite and visited sites and pages. An icon
leaves that file when its site leaves the lists. A link can contain a personal
token, so do not post that file in an issue. Cookies stay in the app's own profile, shared between
stream tiles but not with your normal browser. The app sends nothing about you
anywhere. Its only requests of its own go to GitHub: for the lists of adverts and dangerous sites once a day, and for the list
of releases at the start and every six hours.

## Accepted risks

- The replaced page functions and the rule for the home network stop ordinary hostile pages. A page written
  against this app in particular may get around them, but not out of its sandbox.
- A public page that works with a helper program on this computer cannot reach that program.
- The signature on an update shows who published it, not that its code is good. Bad code that gets
  into `main`, a `stable/` branch or a dependency would be signed with the next release. The release script therefore
  lists the changes and asks before it starts, and new versions of dependencies other than Electron wait a week.
  Packages also run no code while they are installed, and [GitHub's settings](../CONTRIBUTING.md#settings-on-github) guard
  those branches and the tags of versions.
- The lists of adverts and dangerous sites come from others. A bad one could stop a stream from loading, but not run code.
  Before the first download of the lists, nothing is blocked.
- Pages can still show misleading content inside their tile, and can track visits across tiles.
- `nodeIntegrationInSubFrames` is on. In a sandboxed page it only loads the helper in frames; it
  does not give them Node.
- The app is not notarized by Apple or signed for Windows, because that needs paid accounts. So
  both systems warn about it, and Windows shows no publisher. Get it only from this repository's releases.
  `scripts/install-mac.sh` downloads without a browser, so macOS does not run its check of downloaded apps. The script checks GitHub's checksum instead,
  which shows that the file is the published one, not that Apple has looked at it.
- Browser engine fixes arrive only through new releases, so Electron has to be kept up to date. See
  "Dependencies" in [CONTRIBUTING.md](../CONTRIBUTING.md).

## How it is checked

- The end-to-end tests attack the app with hostile pages: pop-ups, hijacks, forwarding servers, password forms, requests
  to servers at home, pages that close themselves, and updates with a wrong signature.
- Fuzz tests feed it damaged files, lists and update descriptions, and pages that fight the page helper.
- CodeQL scans every pull request. See "Tests" in [design.md](design.md).

No outside expert has reviewed the app.

## Reporting a problem

Privately, as [SECURITY.md](../.github/SECURITY.md) says.
