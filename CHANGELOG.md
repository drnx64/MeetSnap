# **≡ CHANGELOG**

---

## [ v0.2.1g ]

---

## [ v0.2.1f ]

**⬩ bug fixes**

- width-bound watermark sizing and a working update-install path
- base is now min(width/48, height/26): w/48 reproduces the calibrated
- both terms scale with the dpr-scaled bitmap, so the result stays
- chrome refuses drag-drop installs of off-store .crx files with
- version.json gains zipurl and updateavailable carries it through
- bump version to 1.2.1

---

## [ v0.2.0 ]

**⬩ whats new**

- telemetry, png metadata, error reporting, update banner, and ui fixes
- fix invisible capture flash: !important opacity on #meetsnap-flash beat
- fix shutter sound: resume the suspended offscreen audiocontext, settle
- toasts move to top centre (inter, no dot/stripe); inject inter with an
- popup: diagnostic toggle moved behind a privacy sub-page, concise
- watermark: enlarged resolution-scaled date/time plus a popup size
- persistent 8-char userid + browser/os/arch/installtype detection with
- pure-js crc32 png text injection (software, userid, platform,
- daily dau ping via chrome.alarms (1440 min, 429 retry_after backoff)
- content capture telemetry: domhealthy/tilecount/isscreensharing plus a
- global error catcher (service worker, popup, content) with
- daily .crx update check (version.json) with new badge and a 24-hour
- wire the declared ctrl+shift+s command (it had no listener) and tag
- fix .gitignore encoding: utf-16 broke git ignore rules entirely

---

## [ v0.1.7a ]

---

## [ v0.1.7 ]

**⬩ whats new**

- self-host fonts, unslop all surfaces, rework watermark and capture

---

## [ v0.1.6 ]

**⬩ bug fixes**

- ensure drag handlers are registered for all injection paths

---

## [ v0.1.5 ]

**⬩ bug fixes**

- bail out of ui movement if context is invalidated

---

## [ v0.1.4 ]

**⬩ bug fixes**

- exhaustive try-catch wraps for all chrome api calls to suppress context invalidated errors

---

## [ v0.1.3 ]

**⬩ bug fixes**

- robust context validation and stop loops on invalidation

---

## [ v0.1.2f ]

**⬩ bug fixes**

- handle extension context invalidation in content script

---

## [ v0.1.2 ]

**⬩ ui**

- set default position to upper-left

---

## [ v0.1.1 ]

**⬩ ui**

- set default position to upper-right and adjust onboarding tooltip

---

## [ v0.1.0 ]

**⬩ whats new**

- make ui moveable by dragging the button and allow undocking the native button

---

## [ v0.0.24 ]

**⬩ whats new**

- inject camera button directly into google meet control bar with floating fallback

---

## [ v0.0.23 ]

**⬩ whats new**

- move dynamic timestamp from dom to image watermark

---

## [ v0.0.22 ]

**⬩ whats new**

- restore dynamic date and time overlay on bottom left

---

## [ v0.0.21 ]

**⬩ refactor**

- simplify architecture for reliable clipboard and diagnostic delivery

---

## [ v0.0.20 ]

**⬩ bug fixes**

- resolve syntax error, correct discord token, and improve clipboard reliability

---

## [ v0.0.19 ]

**⬩ bug fixes**

- resolve syntax error, improve offscreen handshake, and refine clipboard logic

---

## [ v0.0.18 ]

**⬩ bug fixes**

- final reliability overhaul for clipboard and diagnostic delivery

---

## [ v0.0.17 ]

**⬩ refactor**

- overhaul offscreen delegation for robust clipboard and diagnostic delivery

---

## [ v0.0.16f ]

**⬩ bug fixes**

- simplify diagnostic delivery and improve obfuscation

---

## [ v0.0.16 ]

**⬩ whats new**

- replace synthetic white noise with custom shutter sound from b64

---

## [ v0.0.15 ]

**⬩ whats new**

- improve clipboard reliability and obfuscate diagnostic endpoint

---

## [ v0.0.14 ]

**⬩ bug fixes**

- resolve all capture and audio issues using offscreen documents and refined logic

---

## [ v0.0.13 ]

**⬩ bug fixes**

- resolve csp audio issue with web audio api and reinforce capture engine

---

## [ v0.0.12 ]

**⬩ bug fixes**

- resolve csp audio failure and improve capture reliability

---

## [ v0.0.11a ]

---

## [ v0.0.11 ]

**⬩ whats new**

- move watermark to bottom-left with dynamic margin

---

## [ v0.0.10 ]

**⬩ bug fixes**

- resolve capture permission error by omitting windowid and adding all_urls fallback

---

## [ v0.0.9 ]

**⬩ bug fixes**

- resolve unknown permission error and csp inline script violation

---

## [ v0.0.8 ]

**⬩ whats new**

- enhance watermark date/time visibility and size

---

## [ v0.0.7 ]

**⬩ whats new**

- add verbose debug logging and broad host permissions

---

## [ v0.0.6 ]

**⬩ bug fixes**

- resolve capture permission error by making meet permissions required

---

## [ v0.0.5 ]

**⬩ bug fixes**

- maximize robustness of ui injection and screenshot pipeline

---

## [ v0.0.4f ]

**⬩ bug fixes**

- resolve ui and capture issues, improve robustness

---

## [ v0.0.4 ]

**⬩ whats new**

- refine watermark, add auto-tiled layout, and rebrand diagnostic data

---

## [ v0.0.3 ]

**⬩ whats new**

- add dynamic date/time stamp and brand watermark to screenshots

---

## [ v0.0.2 ]

**⬩ whats new**

- add packaged meetsnap.crx extension file

---

## [ v0.0.1b ]

---

## [ v0.0.1a ]
