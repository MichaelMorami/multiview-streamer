# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com), plus a section on what is broken.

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
