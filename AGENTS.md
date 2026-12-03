# AGENTS.md — MeetSnap

Chrome Manifest V3 extension. Vanilla JS, no build step, no dependencies.

## Response style

- Default to the `caveman` skill voice when responding to the user: answer first, no fluff, keep every technical fact. Stay in caveman until the user says "stop caveman" or "normal mode".

## Versioning

Every change — fix, minor, or major — bumps the version. Always. `manifest.json` and `version.json` move together.

- Format: `1.MINOR.PATCH`, **natural digits — no leading zeros**. `1.3.1`, `1.10.5`. Chrome parses `1.03.01` as `1.3.1` (strips zeros), so zero-padding is banned. Two digits appear only when the number is genuinely ≥10. Each counts up to `50`.
- Bump size follows the weight of the change, not the commit count:
  - **PATCH** `1`–`9`: typo, one-line fix, CSS tweak, small refactor, telemetry constant.
  - **MINOR** `1`–`9`: new setting, new UI element, new capture behavior, self-contained feature slice.
  - **MINOR `10`+**: rare. Redesign, architecture change, new subsystem (e.g. telemetry batch).
  - **MAJOR** `2`: only past `1.xx.50` when the extension breaks compat (storage format, permission set, install flow).
- Never bump once per commit just to look busy. One logical change = one bump, even across several commits; several tiny edits can share one bump if they land together.
- Stay on the `1.` line until a genuinely major rewrite. Goal: readable history like `1.2.3` → `1.2.4`, not `7.1.0` after three commits.
- Purpose: versions must be distinguishable on GitHub releases and in `chrome://extensions` at a glance.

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
