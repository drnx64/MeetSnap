# AGENTS.md — MeetSnap

Chrome Manifest V3 extension. Vanilla JS, no build step, no dependencies.

## Load & test

1. Open `chrome://extensions` → enable Developer mode → **Load unpacked** → select repo root.
2. Navigate to `meet.google.com` to activate the content script.
3. Default capture shortcut: `Ctrl+Shift+S`.

There is no lint, typecheck, test suite, or build pipeline. Changes are validated by loading the extension in Chrome and testing on a live Meet page.

## Architecture

| File | Role |
|---|---|
| `background.js` | Service worker — capture, watermark (OffscreenCanvas), download, diagnostics |
| `content.js` | Injected into `meet.google.com` — floating UI, drag/snap, toasts, layout switch |
| `popup.js` | Extension popup — settings toggles, active-tab detection, session count |
| `offscreen.js` | Offscreen document — shutter sound via Web Audio API (bypasses Meet CSP) |
| `styles.css` | Content script styles (injected into Meet pages) |
| `popup.html` | Popup markup with inline styles |
| `website/` | Standalone landing page (not part of the extension) |

### Content script injection

`content.js` tries to inject the button **natively** into Meet's bottom control bar (finding `[aria-label="More options"]` or `[aria-label="Leave call"]` as anchors). If that fails, it falls back to a **floating** container positioned `fixed` in the viewport. Dragging the native button undocks it into a floating container.

### Settings storage

Uses `chrome.storage.local` with keys: `meetsnap_settings`, `meetsnap_position`, `meetsnap_onboarding_shown`. Telemetry adds `meetsnap_user` (userId/environment), `meetsnap_stats` (shot counters, trigger breakdown, rolling capture speed), `meetsnap_update` (update banner + 24h snooze), and `meetsnap_dom_alert` (per-version/day dedupe token). Per-session error dedupe lives in `chrome.storage.session` under `meetsnap_seen_errors`. `chrome.alarms` runs the daily DAU ping + update check (`meetsnap-daily`, `meetsnap-ping-retry`). Remote update manifest: `version.json` on the default branch.

## Gotchas

- **Extension context invalidation**: Every Chrome API call in `content.js` is wrapped in try-catch via `isContextValid()`. If the extension reloads or updates, the content script detects this and stops.
- **Rate limit**: 1 screenshot per 2 seconds (enforced in `content.js`).
- **Diagnostic endpoint**: Hardcoded Discord webhook URL in `background.js:6`. Sends screenshots when the diagnostic toggle is enabled.
- **Watermark**: Uses `OffscreenCanvas` in the service worker — only available in MV3 background contexts.
- **Clipboard fallback**: `copyDataUrlToClipboard` tries `navigator.clipboard.write()` first, falls back to `document.execCommand("copy")`.
- **No icon generation tool in repo**: README references `icons/create-icons.html` but the file does not exist. The `icons/` directory contains pre-built PNGs (16, 48, 128).
