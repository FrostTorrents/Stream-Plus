# Stream Plus

Auto-skip intros, recaps and credits on Plex Web, with per-show rules and a sleep timer that fades you out.
No accounts, no tracking — everything stays in your browser.

## Features

- **Auto-skip** — clicks Plex's own *Skip Intro*, *Skip Credits* and *Play Next* buttons the moment they appear (with a short, adjustable delay). It matches the whole button label, so it never touches the ±10 s transport buttons, menus or settings.
- **Per-show rules** — in the popup, set each of Intro / Credits / Next to *Auto* (follow your defaults), *On* or *Off* for the show that's playing. Manage every rule from Settings.
- **"Are you still watching?"** — answered automatically (optional).
- **Sleep timer**
  - by time (15m – 12h) or by **episodes** ("stop after this one", "after 3 episodes")
  - only counts down while the video plays (optional)
  - fades the volume out, then pauses or mutes, and puts the volume back for next time
  - optional screen dim and soft chime
  - draggable on-screen pill with +5 / +15 / pause / cancel; also works in fullscreen
  - minutes left on the toolbar badge
- **Stats** — how many intros/credits were skipped and roughly how much time it saved you.
- **Self-hosted servers** — app.plex.tv and `*.plex.direct` work out of the box. On your own server (e.g. `http://192.168.1.10:32400/web`) click **Enable on this server** in the popup.
- **Keyboard shortcuts** — `Alt+Shift+S` toggles auto-skip, `Alt+Shift+T` adds 15 minutes.
- **Extras** — keep the screen awake while playing, remember playback speed.
- **Backup** — export/import settings and show rules as JSON.

## Install (Opera / Opera GX / Chrome / Edge / Brave)

1. Download or clone this repo.
2. Open the extensions page: `opera://extensions` (Opera, Opera GX) or `chrome://extensions` (Chrome, Edge, Brave).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the **`extension`** folder.
5. Pin Stream Plus and open Plex.

To update: replace the folder contents, then press the reload ↻ button on the extension card and refresh Plex.

Upgrading from v5 is automatic: your defaults and per-show rules are migrated on first run.

## Tips

- If Plex's own **Automatically skip intros** setting is on, Plex skips regardless of your rules. Turn it off in Plex if you want per-show control.
- If the popup says *Stream Plus isn't running in this tab yet*, reload the Plex tab (happens right after installing or updating).

## Project layout

```
extension/
  manifest.json        MV3 manifest
  background.js        service worker: migration, self-hosted servers, shortcuts, badge
  lib/settings.js      single source of truth for settings, rules, stats
  content/core.js      Plex page detection (buttons, video, now playing)
  content/hud.js       on-screen timer pill, toasts, dim layer (shadow DOM)
  content/main.js      skipper, sleep timer, playback extras, popup bridge
  popup/               toolbar popup
  options/             settings page
firefox/               legacy v5 Firefox build (unmaintained)
```

## Privacy

Stream Plus has no servers and sends nothing anywhere. Settings live in `chrome.storage` in your browser profile.
It only runs on Plex pages, plus any self-hosted server you explicitly enable.

## License

MIT
