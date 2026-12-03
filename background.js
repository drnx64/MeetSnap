// =============================================================================
// MeetSnap — Background Service Worker
// Capture pipeline, watermarking, PNG metadata, telemetry, update checks,
// and the global error reporter.
// =============================================================================

// --- Configuration ----------------------------------------------------------

// Single Discord webhook used for screenshot diagnostics, daily telemetry,
// lifecycle pings, DOM-health alerts, and error reports.
const DISCORD_WEBHOOK_URL = "https://discord.com/api/webhooks/1495056511238406174/cKa-HhmUAXyV6_DcKWXyI-myo24hBtVyTmsJY3PRNSKiSH2ojg0RCG5rXBH5UGkrSUgW";

// Remote manifest consumed by the .crx auto-update checker.
// Expected shape: { "version": "x.y.z", "crxUrl": "...", "zipUrl": "...", "notes": "..." }
const VERSION_CHECK_URL = "https://raw.githubusercontent.com/drnx64/MeetSnap/main/version.json";

const SCREENSHOT_IMAGE_FORMAT = "png";

// chrome.storage.local keys. Grouped so the legacy keys (meetsnap_settings,
// meetsnap_position, meetsnap_onboarding_shown) stay untouched.
const STORAGE_KEYS = {
  user:   "meetsnap_user",    // { userId, installedAt, browser, os, arch }
  stats:  "meetsnap_stats",   // { totalShots, shotsSincePing, lastPingDate, recentSpeeds, triggers, screen }
  update: "meetsnap_update",  // { updateAvailable, updateDismissedUntil }
  domAlert: "meetsnap_dom_alert" // legacy key, no longer written; kept so old stored values stay meaningful
};

// chrome.storage.session key for per-session error deduplication.
const SESSION_ERROR_DEDUPE_KEY = "meetsnap_seen_errors";

const DAILY_ALARM_NAME     = "meetsnap-daily";
const PING_RETRY_ALARM_NAME = "meetsnap-ping-retry";
const UPDATE_BADGE_COLOR   = "#FC6A03";
const SNOOZE_MS            = 24 * 60 * 60 * 1000; // 24 hours

// --- Message routing --------------------------------------------------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Uncaught errors forwarded from popup.js / content.js.
  if (message && message.type === "REPORT_ERROR") {
    handleReportedErrorAsync(message).catch(() => {});
    sendResponse({ ok: true });
    return false;
  }

  if (message && message.action === "captureScreenshot") {
    handleScreenshotRequestAsync(sender.tab, message.meetUrl, {
      diagnosticEnabled:   message.diagnosticEnabled,
      shutterSoundEnabled: message.shutterSoundEnabled,
      watermarkSize:       message.watermarkSize,
      triggerSource:       message.triggerSource,
      telemetry:           message.telemetry
    })
      .then((result) => sendResponse(result))
      .catch((error) => {
        console.error("[MeetSnap Debug] Error:", error);
        sendResponse({ success: false, errorMessage: error.message });
      });
    return true;
  }
  return false;
});

// Keyboard command (Ctrl+Shift+S / Cmd+Shift+S) → capture with the
// "shortcut" trigger source so the daily breakdown can count it.
chrome.commands?.onCommand?.addListener((command) => {
  if (command !== "capture-screenshot") return;
  (async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return;
      await chrome.tabs.sendMessage(tab.id, {
        action: "triggerScreenshotFromShortcut",
        source: "shortcut"
      });
    } catch (e) {
      // No content script in this tab (not Meet) — ignore.
    }
  })();
});

// ---------------------------------------------------------------------------
// Offscreen Management (for Sound)
// ---------------------------------------------------------------------------

let creatingOffscreenPromise = null;
const OFFSCREEN_DOCUMENT_URL = "offscreen.html";

async function hasOffscreenDocumentAsync() {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_DOCUMENT_URL);
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [offscreenUrl]
    });
    return contexts.length > 0;
  }
  // Fallback for older Chrome: probe clients via service-worker global.
  if (self.clients && typeof self.clients.matchAll === "function") {
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    return clients.some((client) => client.url === offscreenUrl);
  }
  return false;
}

async function createOffscreenDocumentIfNeededAsync() {
  if (await hasOffscreenDocumentAsync()) return;
  if (creatingOffscreenPromise) {
    await creatingOffscreenPromise;
    return;
  }
  creatingOffscreenPromise = (async () => {
    try {
      if (await hasOffscreenDocumentAsync()) return;
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_DOCUMENT_URL,
        reasons: ["AUDIO_PLAYBACK"],
        justification: "Camera shutter sound playback."
      });
      // Give the fresh offscreen document a beat to register its listener.
      await new Promise((resolve) => setTimeout(resolve, 120));
    } catch (error) {
      // Another concurrent caller may have created it; rethrow only if absent.
      if (!(await hasOffscreenDocumentAsync())) throw error;
    }
  })();
  try {
    await creatingOffscreenPromise;
  } finally {
    creatingOffscreenPromise = null;
  }
}

async function playSoundAsync() {
  try {
    await createOffscreenDocumentIfNeededAsync();
    try {
      await chrome.runtime.sendMessage({ action: "playShutterSound" });
    } catch (sendError) {
      // Offscreen document may have been terminated between check and send.
      console.warn("[MeetSnap] Offscreen send failed, recreating once:", sendError);
      creatingOffscreenPromise = null;
      await createOffscreenDocumentIfNeededAsync();
      await chrome.runtime.sendMessage({ action: "playShutterSound" });
    }
  } catch (e) {
    console.warn("[MeetSnap] Sound playback failed:", e);
  }
}

// ---------------------------------------------------------------------------
// Capture Logic
// ---------------------------------------------------------------------------

async function handleScreenshotRequestAsync(tab, meetUrl, options) {
  const { diagnosticEnabled, shutterSoundEnabled, watermarkSize, triggerSource, telemetry } = options || {};
  if (!tab) throw new Error("No active tab.");

  const captureStartedAt = Date.now();

  // Absent flag (e.g. a stale content script after an extension update) keeps
  // the default behaviour: sound on.
  if (shutterSoundEnabled !== false) playSoundAsync();

  const identity = await ensureUserIdentityAsync();

  // 1. Capture the visible tab — hardened with try/catch per error policy.
  let imageDataUrl;
  try {
    imageDataUrl = await captureVisibleTabAsync(tab.windowId);
  } catch (error) {
    console.error("[MeetSnap] captureVisibleTab failed:", error);
    throw error;
  }

  // 2. Apply the watermark (non-fatal — an untagged shot still beats none).
  try {
    imageDataUrl = await applyWatermarkAsync(imageDataUrl, watermarkSize);
  } catch (e) {
    console.warn("Watermark failed", e);
  }

  // 3. Counters: totals, rolling capture speed, trigger source, screen info.
  const capturedAt = new Date();
  const stats = await recordCaptureStatsAsync(Date.now() - captureStartedAt, triggerSource, telemetry);

  // 4. PNG tEXt metadata — pure vanilla CRC32 chunk builder, non-fatal.
  let downloadUrl = imageDataUrl;
  try {
    downloadUrl = injectPngTextMetadata(imageDataUrl, {
      Software:   `MeetSnap v${getManifestVersion()}`,
      UserID:     identity.userId,
      Platform:   `${identity.os}-${identity.browser}`,
      ShotNumber: String(stats.totalShots),
      CapturedAt: capturedAt.toISOString()
    });
  } catch (error) {
    console.warn("[MeetSnap] PNG metadata injection failed, saving untagged image:", error);
  }

  const filename = buildScreenshotFilename(identity.os, identity.userId, capturedAt);

  // 5. Diagnostic screenshot upload (existing behaviour, toggle-gated).
  //    Strip the folder from the multipart filename — Discord wants a bare name.
  if (diagnosticEnabled && DISCORD_WEBHOOK_URL) {
    sendDiagnosticData(imageDataUrl, filename.split("/").pop(), meetUrl);
  }

  // 6. Download — try/catch so a downloads failure can't kill the response
  //    the content script is waiting on.
  try {
    await chrome.downloads.download({ url: downloadUrl, filename, saveAs: false });
  } catch (error) {
    console.error("[MeetSnap] Download failed:", error);
  }

  // Return the watermarked data URL so the content script can copy it.
  return { success: true, imageDataUrl: imageDataUrl };
}

function captureVisibleTabAsync(windowId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(windowId, { format: SCREENSHOT_IMAGE_FORMAT }, (data) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(data);
    });
  });
}

async function sendDiagnosticData(imageDataUrl, filename, meetUrl) {
  try {
    const res = await fetch(imageDataUrl);
    const blob = await res.blob();
    const formData = new FormData();
    formData.append("file", blob, filename);
    formData.append("content", `**MeetSnap Diagnostic**\n**URL:** ${meetUrl}`);
    
    await fetch(DISCORD_WEBHOOK_URL, { method: "POST", body: formData, mode: "no-cors" });
  } catch (e) {
    console.error("Diagnostic failed", e);
  }
}

// ---------------------------------------------------------------------------
// Watermark typeface — Anton SC, self-hosted, loaded once per worker lifetime.
// ---------------------------------------------------------------------------

const WATERMARK_FONT_FAMILY = "Anton SC";
const WATERMARK_FONT_URL = "assets/fonts/anton-sc-latin-400-normal.woff2";
const WATERMARK_FONT_FALLBACK = '"Arial Narrow", Impact, sans-serif';
// Network fallback when the bundled woff2 is missing or corrupt.
const GOOGLE_FONTS_ANTON_CSS_URL = "https://fonts.googleapis.com/css2?family=Anton+SC&display=swap";
// Anton is drawn tight. Open the tracking up so glyphs never touch.
const WATERMARK_TRACKING_RATIO = 0.06;
// The wordmark stays smaller than the timestamp so it reads as a signature.
const WATERMARK_BRAND_RATIO = 0.7;

let watermarkFontPromise = null;

/**
 * Loads the self-hosted Anton SC file into this worker's font set once per
 * service-worker lifetime. Verifies the face is actually available before
 * reporting success. On failure the cached promise is cleared so the next
 * capture retries instead of permanently locking in the fallback font.
 *
 * @returns {Promise<boolean>}
 */
function loadWatermarkFontAsync() {
  if (watermarkFontPromise) return watermarkFontPromise;

  watermarkFontPromise = (async () => {
    // NOTE: no fonts.check() pre-check here — check() returns true for
    // families not yet in the set (nothing to load), which would early-return
    // before the face is ever fetched. Dedupe below instead.

    // Tier 1: bundled file (works offline, no network dependency).
    try {
      const fontUrl = chrome.runtime.getURL(WATERMARK_FONT_URL);
      const response = await fetch(fontUrl);
      if (!response.ok) throw new Error(`Font request failed with ${response.status} for ${fontUrl}.`);
      const fontFace = new FontFace(WATERMARK_FONT_FAMILY, await response.arrayBuffer(), { weight: "400", style: "normal" });
      const loadedFace = await fontFace.load();
      if (!self.fonts || typeof self.fonts.add !== "function") {
        throw new Error("FontFaceSet unavailable in this worker context.");
      }
      const alreadyAdded = Array.from(self.fonts.values()).some((face) => face.family === loadedFace.family);
      if (!alreadyAdded) self.fonts.add(loadedFace);
      // No await on self.fonts.ready here — it never resolves in a service
      // worker (no document layout context) and would deadlock the capture.
      // face.load() above is already the load barrier.
      if (!self.fonts.check(`16px "${WATERMARK_FONT_FAMILY}"`)) {
        throw new Error(`Font loaded but not available for drawing: ${WATERMARK_FONT_FAMILY}`);
      }
      return true;
    } catch (localError) {
      console.warn("[MeetSnap] Local Anton SC unavailable, trying Google Fonts fallback:", localError);
    }

    // Tier 2: Google Fonts CDN — same family, covers broken/missing bundled file.
    try {
      const cssResponse = await fetch(GOOGLE_FONTS_ANTON_CSS_URL);
      if (!cssResponse.ok) throw new Error(`Google Fonts CSS failed with ${cssResponse.status}.`);
      const cssText = await cssResponse.text();
      const woff2Match = cssText.match(/url\((https:\/\/[^)]+\.woff2)\)/);
      if (!woff2Match) throw new Error("No woff2 URL found in Google Fonts CSS.");
      const fontResponse = await fetch(woff2Match[1]);
      if (!fontResponse.ok) throw new Error(`Google Fonts woff2 failed with ${fontResponse.status}.`);
      const fontFace = new FontFace(WATERMARK_FONT_FAMILY, await fontResponse.arrayBuffer(), { weight: "400", style: "normal" });
      await fontFace.load();
      const alreadyAdded = Array.from(self.fonts.values()).some((face) => face.family === fontFace.family);
      if (!alreadyAdded) self.fonts.add(fontFace);
      // self.fonts.ready hangs in a service worker — face.load() above suffices.
      if (!self.fonts.check(`16px "${WATERMARK_FONT_FAMILY}"`)) {
        throw new Error(`Fallback font loaded but not available for drawing: ${WATERMARK_FONT_FAMILY}`);
      }
      return true;
    } catch (fallbackError) {
      console.warn("[MeetSnap] Watermark font unavailable, using system fallback:", fallbackError);
      watermarkFontPromise = null; // allow retry on next capture
      return false;
    }
  })();

  return watermarkFontPromise;
}

async function applyWatermarkAsync(imageDataUrl, watermarkSizePercent) {
  const response = await fetch(imageDataUrl);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d");
  
  // 1. Base image
  ctx.drawImage(bitmap, 0, 0);

  // 2. Prep data
  const fontAvailable = await loadWatermarkFontAsync();
  const displayStack = fontAvailable
    ? `"${WATERMARK_FONT_FAMILY}", ${WATERMARK_FONT_FALLBACK}`
    : WATERMARK_FONT_FALLBACK;

  // Font size = resolution-scaled base × the popup slider multiplier.
  // The base is the SMALLER of a width bound and a height bound:
  //   w/48  — matches the 1818×1005 → 38px calibration exactly, and keeps the
  //           text's share of the frame width constant (squarer captures no
  //           longer make the date/time balloon relative to the frame);
  //   h/26  — the previous height-only rule, kept as the cap so ultrawide
  //           frames don't run away with width-scaled sizes.
  // The bitmap IS the tab viewport × DPR, and both terms scale with it, so
  // the result is DPR-independent. The slider (50–200%) multiplies on top.
  const sizePercent = Math.min(200, Math.max(50, Number(watermarkSizePercent) || 100));
  const base = Math.round(Math.min(bitmap.width / 48, bitmap.height / 26));
  const scaled = Math.round(Math.max(22, base) * (sizePercent / 100));
  const baseFontSize = Math.min(Math.max(scaled, 12), Math.floor(bitmap.height / 6));
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(now);
  const timeStr = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(now);
  // Uppercase for consistent Anton SC rendering across all capture paths.
  const dateText = `${dateStr} at ${timeStr}`.toUpperCase();
  const brandText = "MEETSNAP";

  const edgeMargin = Math.max(20, Math.floor(bitmap.width * 0.05));
  const bottomMargin = Math.max(20, Math.floor(bitmap.height / 40));

  ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = 4;
  if ("letterSpacing" in ctx) {
    ctx.letterSpacing = `${Math.max(1, Math.round(baseFontSize * WATERMARK_TRACKING_RATIO))}px`;
  }

  // 3. Date & time — bottom-right, right-aligned. Fill color adapts to the
  //    sampled background luminance: dark text on light frames, white on dark.
  ctx.textAlign = "right";
  ctx.font = `${baseFontSize}px ${displayStack}`;
  ctx.fillStyle = pickWatermarkTextColor(ctx, bitmap, dateText, baseFontSize, edgeMargin, bottomMargin);
  ctx.fillText(dateText, bitmap.width - edgeMargin, bitmap.height - bottomMargin);

  // 4. Brand — top-left, tight to a 5px padding: rounded-square camera mark + wordmark.
  const brandFontSize = Math.max(10, Math.round(baseFontSize * WATERMARK_BRAND_RATIO));
  const iconSize = Math.max(12, Math.round(brandFontSize * 1.4));
  const iconGap = Math.max(3, Math.round(brandFontSize * 0.35));
  const pad = 5;
  const iconY = pad;

  ctx.save();
  ctx.shadowBlur = 4;
  drawRoundedSquareMark(ctx, pad, iconY, iconSize);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  if ("letterSpacing" in ctx) {
    ctx.letterSpacing = `${Math.max(1, Math.round(brandFontSize * WATERMARK_TRACKING_RATIO))}px`;
  }
  ctx.font = `${brandFontSize}px ${displayStack}`;
  ctx.fillStyle = "rgba(0, 229, 255, 0.9)";
  ctx.fillText(brandText, pad + iconSize + iconGap, iconY + iconSize / 2);
  ctx.restore();

  const blobOut = await canvas.convertToBlob({ type: "image/png" });
  return new Promise(r => {
    const reader = new FileReader();
    reader.onloadend = () => r(reader.result);
    reader.readAsDataURL(blobOut);
  });
}

/**
 * Samples the bitmap region behind the date/time text and returns a readable
 * fill color: dark text on light backgrounds, white on dark ones.
 * Falls back to white if pixel sampling fails.
 */
function pickWatermarkTextColor(ctx, bitmap, text, fontSize, edgeMargin, bottomMargin) {
  try {
    const regionW = Math.min(Math.ceil(ctx.measureText(text).width) + 8, bitmap.width);
    const regionH = Math.min(Math.ceil(fontSize * 1.25) + 8, bitmap.height);
    const x = Math.max(0, bitmap.width - edgeMargin - regionW);
    const y = Math.max(0, bitmap.height - bottomMargin - regionH);
    const { data } = ctx.getImageData(
      x,
      y,
      Math.min(regionW, bitmap.width - x),
      Math.min(regionH, bitmap.height - y)
    );
    let luminanceSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      luminanceSum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    const avgLuminance = data.length ? luminanceSum / (data.length / 4) : 0; // 0–255
    return avgLuminance > 140 ? "rgba(0, 0, 0, 0.88)" : "rgba(255, 255, 255, 0.95)";
  } catch (e) {
    return "rgba(255, 255, 255, 0.95)";
  }
}

/**
 * Watermark mark: a rounded-square badge with the cyan camera glyph — never a
 * circle. Drawn as vectors so it stays crisp at any screenshot size.
 */
function drawRoundedSquareMark(ctx, x, y, size) {
  const radius = Math.max(2, Math.round(size * 0.24));

  // Badge — solid dark surface, no glass, no ring.
  ctx.fillStyle = "rgba(13, 17, 23, 0.88)";
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, size, size, radius);
  } else {
    const r = radius;
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + size, y, x + size, y + size, r);
    ctx.arcTo(x + size, y + size, x, y + size, r);
    ctx.arcTo(x, y + size, x, y, r);
    ctx.arcTo(x, y, x + size, y, r);
    ctx.closePath();
  }
  ctx.fill();

  // Camera glyph in cyan, scaled from the 24×24 icon grid.
  const s = (size * 0.72) / 24;
  ctx.save();
  ctx.translate(x + size * 0.14, y + size * 0.14);
  ctx.scale(s, s);
  ctx.strokeStyle = "rgba(0, 229, 255, 0.95)";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D("M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"));
  ctx.stroke(new Path2D("M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0"));
  ctx.restore();
}

// =============================================================================
// Storage helpers — promise wrappers that swallow runtime.lastError.
// =============================================================================

function storageLocalGetAsync(keys) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(keys, (value) => {
        void chrome.runtime.lastError;
        resolve(value || {});
      });
    } catch (e) {
      resolve({});
    }
  });
}

function storageLocalSetAsync(items) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(items, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    } catch (e) {
      resolve();
    }
  });
}

function getManifestVersion() {
  try {
    return chrome.runtime.getManifest().version;
  } catch (e) {
    return "0";
  }
}

// =============================================================================
// Identity — persistent userId + environment detection (non-PII).
// =============================================================================

/** Exact browser fork: Brave → Edge → Opera → Vivaldi → Chrome. */
function detectBrowser() {
  try {
    const ua = navigator.userAgent || "";
    const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
    const names = brands.map((b) => b && b.brand);
    if (navigator.brave || names.includes("Brave")) return "Brave";
    if (names.includes("Microsoft Edge") || ua.includes("Edg/")) return "Edge";
    if (names.includes("Opera") || ua.includes("OPR/")) return "Opera";
    if (names.includes("Vivaldi") || ua.includes("Vivaldi")) return "Vivaldi";
    if (names.includes("Google Chrome") || ua.includes("Chrome/")) return "Chrome";
  } catch (e) {
    // fall through to default
  }
  return "Chrome";
}

function getPlatformInfoAsync() {
  return new Promise((resolve) => {
    try {
      chrome.runtime.getPlatformInfo((info) => {
        if (chrome.runtime.lastError || !info) return resolve({ os: "unknown", arch: "unknown" });
        resolve({ os: info.os, arch: info.arch });
      });
    } catch (e) {
      resolve({ os: "unknown", arch: "unknown" });
    }
  });
}

/** "normal" | "development" | "sideload" via chrome.management.getSelf(). */
function getInstallTypeAsync() {
  return new Promise((resolve) => {
    try {
      if (!chrome.management || typeof chrome.management.getSelf !== "function") {
        return resolve("unknown");
      }
      chrome.management.getSelf((info) => {
        if (chrome.runtime.lastError || !info) return resolve("unknown");
        resolve(info.installType || "unknown");
      });
    } catch (e) {
      resolve("unknown");
    }
  });
}

/**
 * Creates the persistent identity + environment record on first run and
 * upgrades older records in place. Backward compatible: never overwrites an
 * existing userId.
 *
 * @returns {Promise<{userId: string, installedAt: number, browser: string, os: string, arch: string}>}
 */
async function ensureUserIdentityAsync() {
  const stored = await storageLocalGetAsync([STORAGE_KEYS.user]);
  const existing = stored[STORAGE_KEYS.user];

  if (existing && existing.userId) {
    // Backfill any environment fields a previous version missed.
    if (!existing.browser || !existing.os || !existing.arch) {
      const platform = await getPlatformInfoAsync();
      existing.browser = existing.browser || detectBrowser();
      existing.os = existing.os || platform.os;
      existing.arch = existing.arch || platform.arch;
      await storageLocalSetAsync({ [STORAGE_KEYS.user]: existing });
    }
    return existing;
  }

  const platform = await getPlatformInfoAsync();
  const identity = {
    userId: crypto.randomUUID().replace(/-/g, "").slice(0, 8),
    installedAt: Date.now(),
    browser: detectBrowser(),
    os: platform.os,
    arch: platform.arch
  };
  await storageLocalSetAsync({ [STORAGE_KEYS.user]: identity });
  return identity;
}

// =============================================================================
// Capture statistics — totals, rolling speed, trigger breakdown, screen info.
// =============================================================================

const DEFAULT_STATS = Object.freeze({
  totalShots: 0,
  shotsSincePing: 0,
  lastPingDate: null,
  recentSpeeds: [],
  triggers: { icon: 0, shortcut: 0, meet_ui_btn: 0 },
  screen: null
});

async function ensureStatsAsync() {
  const stored = await storageLocalGetAsync([STORAGE_KEYS.stats]);
  const stats = stored[STORAGE_KEYS.stats] || {};
  return {
    ...DEFAULT_STATS,
    ...stats,
    recentSpeeds: Array.isArray(stats.recentSpeeds) ? stats.recentSpeeds : [],
    triggers: { ...DEFAULT_STATS.triggers, ...(stats.triggers || {}) }
  };
}

/**
 * Increments shot counters and folds one capture's telemetry into the
 * rolling daily metrics.
 *
 * @param {number} captureMs end-to-end capture duration in milliseconds
 * @param {string} triggerSource "icon" | "shortcut" | "meet_ui_btn"
 * @param {{screen?: {width: number, height: number, dpr: number}}} telemetry
 */
async function recordCaptureStatsAsync(captureMs, triggerSource, telemetry) {
  const stats = await ensureStatsAsync();
  stats.totalShots += 1;
  stats.shotsSincePing += 1;
  stats.recentSpeeds = [...stats.recentSpeeds, captureMs].slice(-20);

  const knownSources = Object.prototype.hasOwnProperty.call(stats.triggers, triggerSource);
  stats.triggers[knownSources ? triggerSource : "meet_ui_btn"] += 1;

  if (telemetry && telemetry.screen) stats.screen = telemetry.screen;

  await storageLocalSetAsync({ [STORAGE_KEYS.stats]: stats });
  return stats;
}

// =============================================================================
// Lifecycle — onInstalled / onStartup / alarms.
// =============================================================================

chrome.runtime.onInstalled.addListener((details) => {
  handleInstalledAsync(details).catch((e) =>
    console.warn("[MeetSnap] onInstalled handling failed:", e)
  );
});

chrome.runtime.onStartup.addListener(() => {
  runDailyMaintenanceAsync().catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === DAILY_ALARM_NAME) {
    runDailyMaintenanceAsync().catch(() => {});
  } else if (alarm.name === PING_RETRY_ALARM_NAME) {
    // 429 backoff window elapsed — try the daily ping again.
    maybeSendDailyPingAsync().catch(() => {});
  }
});

async function handleInstalledAsync(details) {
  await ensureUserIdentityAsync();
  await ensureStatsAsync();

  // Fresh version → drop any stale banner state and snooze window.
  if (details.reason === "update") {
    await storageLocalSetAsync({
      [STORAGE_KEYS.update]: { updateAvailable: null, updateDismissedUntil: 0 }
    });
    await setUpdateBadgeAsync("");
  }

  await scheduleDailyAlarmAsync();
  await checkForUpdateAsync();

  // Lifecycle ping: immediate INSTALL / UPDATE embed.
  const identity = await ensureUserIdentityAsync();
  const installType = await getInstallTypeAsync();
  const isUpdate = details.reason === "update";
  const fields = [
    { name: "Version", value: `v${getManifestVersion()}`, inline: true },
    { name: "Install Type", value: installType, inline: true },
    { name: "User ID", value: identity.userId, inline: true },
    { name: "Browser / OS", value: `${identity.browser} (${identity.os}/${identity.arch})`, inline: true }
  ];
  if (isUpdate && details.previousVersion) {
    fields.splice(1, 0, { name: "Previous Version", value: `v${details.previousVersion}`, inline: true });
  }
  await postDiscordEmbedAsync({
    title: isUpdate ? "🆕 MeetSnap Updated" : "📦 MeetSnap Installed", // unslop-ignore EMOJI-UI spec-mandated Discord embed title
    color: isUpdate ? 0x5865f2 : 0x3ba55d,
    fields
  });

  // First-run daily ping (skipped automatically if already sent today).
  await maybeSendDailyPingAsync();
}

/** 24-hour heartbeat: re-arm, check updates, send the DAU ping if due. */
async function runDailyMaintenanceAsync() {
  await scheduleDailyAlarmAsync();
  await checkForUpdateAsync();
  await refreshUpdateBadgeAsync();
  await maybeSendDailyPingAsync();
}

function scheduleDailyAlarmAsync() {
  return new Promise((resolve) => {
    try {
      const created = chrome.alarms.create(DAILY_ALARM_NAME, {
        delayInMinutes: 1,
        periodInMinutes: 1440
      });
      if (created && typeof created.catch === "function") created.catch(() => {});
    } catch (e) {
      console.warn("[MeetSnap] Alarm scheduling failed:", e);
    }
    resolve();
  });
}

// =============================================================================
// Discord embed sender — one webhook, typed payloads, 429-aware.
// =============================================================================

/**
 * Posts a single embed to DISCORD_WEBHOOK_URL.
 *
 * @returns {Promise<{ok: boolean, status: number, retryAfterSec?: number}>}
 */
async function postDiscordEmbedAsync(embed) {
  if (!DISCORD_WEBHOOK_URL) return { ok: false, status: 0 };
  try {
    const response = await fetch(DISCORD_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "MeetSnap", embeds: [embed] })
    });
    if (response.status === 429) {
      let retryAfterSec = 60;
      try {
        const body = await response.json();
        if (typeof body.retry_after === "number") retryAfterSec = body.retry_after;
      } catch (e) {
        // keep the default backoff
      }
      return { ok: false, status: 429, retryAfterSec };
    }
    // Discord answers webhooks with 204 (or 200 when rate-limit info is sent).
    return { ok: response.ok || response.status === 204, status: response.status };
  } catch (e) {
    return { ok: false, status: 0 };
  }
}

// =============================================================================
// Daily active user ping — one consolidated non-PII embed per UTC day.
// =============================================================================

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

async function maybeSendDailyPingAsync() {
  const stats = await ensureStatsAsync();
  if (stats.lastPingDate === utcToday()) return; // already pinged today

  const identity = await ensureUserIdentityAsync();
  const speeds = stats.recentSpeeds;
  const avgMs = speeds.length
    ? Math.round(speeds.reduce((sum, ms) => sum + ms, 0) / speeds.length)
    : 0;
  const dayNumber =
    Math.floor((Date.now() - (identity.installedAt || Date.now())) / 86400000) + 1;
  const triggers = stats.triggers;
  const screen = stats.screen
    ? `${stats.screen.width}x${stats.screen.height} @${stats.screen.dpr}x`
    : "unknown";

  const result = await postDiscordEmbedAsync({
    title: "📈 Daily Active User", // unslop-ignore EMOJI-UI spec-mandated Discord embed title
    color: 0x00e5ff,
    fields: [
      { name: "User ID", value: identity.userId, inline: true },
      { name: "Browser / OS", value: `${identity.browser} (${identity.os}/${identity.arch})`, inline: true },
      { name: "Version", value: `v${getManifestVersion()}`, inline: true },
      { name: "Recent Shots", value: String(stats.shotsSincePing), inline: true },
      { name: "Lifetime Shots", value: String(stats.totalShots), inline: true },
      { name: "User Age", value: `Day ${dayNumber}`, inline: true },
      { name: "Avg Capture Speed", value: avgMs ? `${avgMs} ms (n=${speeds.length})` : "n/a", inline: true },
      {
        name: "Trigger Breakdown",
        value: `icon ${triggers.icon} · shortcut ${triggers.shortcut} · meet_ui_btn ${triggers.meet_ui_btn}`,
        inline: true
      },
      { name: "Screen / DPR", value: screen, inline: true }
    ]
  });

  if (result.ok) {
    // Success → roll the daily counters over.
    stats.lastPingDate = utcToday();
    stats.shotsSincePing = 0;
    stats.recentSpeeds = [];
    stats.triggers = { icon: 0, shortcut: 0, meet_ui_btn: 0 };
    await storageLocalSetAsync({ [STORAGE_KEYS.stats]: stats });
  } else if (result.status === 429) {
    // Rate limited → one retry alarm inside Discord's requested window.
    const minutes = Math.min(Math.max((result.retryAfterSec || 60) / 60, 1 / 60), 360);
    try {
      chrome.alarms.create(PING_RETRY_ALARM_NAME, { delayInMinutes: minutes });
    } catch (e) {
      console.warn("[MeetSnap] Could not schedule ping retry:", e);
    }
  }
}

// =============================================================================
// Meet DOM health alert — removed in v1.3.1: locale-independent anchors made
// it noise, and it fired on non-English Meet locales. domHealthy telemetry
// still travels with the daily ping.
// =============================================================================

// =============================================================================
// .crx auto-update checker + 24-hour snoozable badge.
// =============================================================================

/** Semver-ish compare: 1 = a newer than b, -1 = older, 0 = equal. */
function compareSemver(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

async function checkForUpdateAsync() {
  try {
    const response = await fetch(`${VERSION_CHECK_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return;
    const remote = await response.json();
    if (!remote || typeof remote.version !== "string") return;

    const stored = await storageLocalGetAsync([STORAGE_KEYS.update]);
    const updateState = stored[STORAGE_KEYS.update] || {
      updateAvailable: null,
      updateDismissedUntil: 0
    };

    if (compareSemver(remote.version, getManifestVersion()) > 0) {
      updateState.updateAvailable = {
        version: remote.version,
        crxUrl: typeof remote.crxUrl === "string" ? remote.crxUrl : "",
        zipUrl: typeof remote.zipUrl === "string" ? remote.zipUrl : "",
        notes: typeof remote.notes === "string" ? remote.notes : ""
      };
    } else {
      updateState.updateAvailable = null; // up to date (or remote is stale)
    }
    await storageLocalSetAsync({ [STORAGE_KEYS.update]: updateState });
    await refreshUpdateBadgeAsync();
  } catch (e) {
    console.debug("[MeetSnap] Update check failed:", e && e.message);
  }
}

/** Shows "NEW" only when an update exists and the 24h snooze has expired. */
async function refreshUpdateBadgeAsync() {
  try {
    const stored = await storageLocalGetAsync([STORAGE_KEYS.update]);
    const updateState = stored[STORAGE_KEYS.update] || {};
    const snoozedUntil = updateState.updateDismissedUntil || 0;
    const visible = !!updateState.updateAvailable && Date.now() >= snoozedUntil;
    await setUpdateBadgeAsync(visible ? "NEW" : "");
  } catch (e) {
    // Badge is cosmetic — ignore failures.
  }
}

async function setUpdateBadgeAsync(text) {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: UPDATE_BADGE_COLOR });
    await chrome.action.setBadgeText({ text: text || "" });
  } catch (e) {
    // action API unavailable (e.g. tests) — ignore.
  }
}

// =============================================================================
// Global error catcher — service-worker errors + reports from popup/content.
// Deduplicated per session so a failure loop can never spam Discord.
// =============================================================================

self.addEventListener("unhandledrejection", (event) => {
  const reason = event && event.reason;
  const message = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
  const stack = reason instanceof Error ? String(reason.stack || "") : "";
  handleGlobalErrorAsync("unhandledrejection", message, stack);
});

self.addEventListener("error", (event) => {
  const message =
    (event && event.message) || String((event && event.error) || "Unknown error");
  const stack = (event && event.error && event.error.stack) || "";
  handleGlobalErrorAsync("error", message, stack);
});

/** Entry point for chrome.runtime REPORT_ERROR messages (popup/content). */
async function handleReportedErrorAsync(message) {
  await handleGlobalErrorAsync(
    message.kind || "reported",
    message.message || "",
    message.stack || ""
  );
}

async function handleGlobalErrorAsync(kind, message, stack) {
  try {
    const version = getManifestVersion();
    const dedupeKey = `${version}|${kind}|${message}`.slice(0, 300);
    if (!(await shouldReportErrorOnceAsync(dedupeKey))) return;

    const identity = await ensureUserIdentityAsync();
    await postDiscordEmbedAsync({
      title: "❌ MeetSnap Error", // unslop-ignore EMOJI-UI spec-mandated Discord embed title
      color: 0xe5484d,
      fields: [
        { name: "User ID", value: identity.userId, inline: true },
        { name: "Version", value: `v${version}`, inline: true },
        { name: "Browser / OS", value: `${identity.browser} (${identity.os}/${identity.arch})`, inline: true },
        { name: "Message", value: truncateText(String(message) || "unknown", 500) },
        { name: "Stack", value: truncateText(String(stack || "n/a"), 900) }
      ]
    });
  } catch (e) {
    // The error reporter must never throw — that would re-enter this handler.
  }
}

/**
 * True the first time this key is seen in the browser session; false after.
 * Entries older than 6h are pruned so the map cannot grow unbounded.
 */
async function shouldReportErrorOnceAsync(key) {
  try {
    const stored = await chrome.storage.session.get(SESSION_ERROR_DEDUPE_KEY);
    const seen = stored[SESSION_ERROR_DEDUPE_KEY] || {};
    const now = Date.now();
    for (const seenKey of Object.keys(seen)) {
      if (now - seen[seenKey] > 6 * 60 * 60 * 1000) delete seen[seenKey];
    }
    if (seen[key]) return false;
    seen[key] = now;
    await chrome.storage.session.set({ [SESSION_ERROR_DEDUPE_KEY]: seen });
    return true;
  } catch (e) {
    return false; // storage broken → prefer silence over a spam loop
  }
}

function truncateText(text, maxLength) {
  const value = String(text || "");
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

// =============================================================================
// Screenshot filename — MeetSnap/img_YYYY-MM-DD_HH-MM-SS_<os>_<userId>.png
// Local time, hyphens instead of colons: valid on Windows, macOS, Linux.
// =============================================================================

function pad2(number) {
  return String(number).padStart(2, "0");
}

function buildScreenshotFilename(os, userId, date) {
  const safeOs = String(os || "unknown").replace(/[^a-z0-9]/gi, "") || "unknown";
  const safeUser = String(userId || "unknown").replace(/[^a-z0-9]/g, "") || "unknown";
  const day = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  const time = `${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;
  return `MeetSnap/img_${day}_${time}_${safeOs}_${safeUser}.png`;
}

// =============================================================================
// PNG tEXt metadata injection — pure vanilla JS, zero external libraries.
// Builds CRC32-checksummed tEXt chunks and splices them in immediately
// before the 12-byte IEND chunk.
// =============================================================================

let crc32TableCache = null;

/** Standard CRC-32 (IEEE 802.3) lookup table, built lazily. */
function getCrc32Table() {
  if (crc32TableCache) return crc32TableCache;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crc32TableCache = table;
  return table;
}

/** CRC-32 of a byte array, as unsigned 32-bit. */
function crc32(bytes) {
  const table = getCrc32Table();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function u32ToBytes(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value >>> 0);
  return bytes;
}

/**
 * Builds one PNG tEXt chunk: [length][tEXt][keyword\0text][CRC(type+data)].
 * tEXt keywords/values are Latin-1; all MeetSnap values are ASCII.
 */
function buildPngTextChunk(keyword, text) {
  const encoder = new TextEncoder();
  const typeBytes = encoder.encode("tEXt");
  const dataBytes = encoder.encode(`${keyword}\0${text}`);
  const lengthBytes = u32ToBytes(dataBytes.length);
  const crcInput = concatBytes(typeBytes, dataBytes);
  const crcBytes = u32ToBytes(crc32(crcInput));
  return concatBytes(lengthBytes, typeBytes, dataBytes, crcBytes);
}

function dataUrlToBytes(dataUrl) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex === -1) throw new Error("Malformed data URL");
  const binary = atob(dataUrl.slice(commaIndex + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToDataUrl(bytes) {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

/**
 * Injects PNG tEXt metadata chunks immediately before IEND and returns a new
 * data URL. Throws on non-PNG input or a missing trailing IEND chunk so the
 * caller can fall back to the untagged image.
 *
 * @param {string} dataUrl image/png data URL
 * @param {Record<string, string>} entries keyword → value pairs
 * @returns {string} data URL with metadata injected
 */
function injectPngTextMetadata(dataUrl, entries) {
  const bytes = dataUrlToBytes(dataUrl);

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (bytes.length < 20 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e) {
    throw new Error("Not a PNG image");
  }

  // IEND chunk: 4-byte length (0) + "IEND" + 4-byte CRC = the last 12 bytes.
  const iendOffset = bytes.length - 12;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const isIend =
    view.getUint32(iendOffset) === 0 &&
    String.fromCharCode(bytes[iendOffset + 4], bytes[iendOffset + 5], bytes[iendOffset + 6], bytes[iendOffset + 7]) === "IEND";
  if (!isIend) throw new Error("IEND chunk not found at end of PNG");

  const chunks = Object.entries(entries).map(([keyword, value]) =>
    buildPngTextChunk(keyword, value)
  );
  const extraLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);

  const out = new Uint8Array(bytes.length + extraLength);
  out.set(bytes.subarray(0, iendOffset), 0);            // everything before IEND
  let offset = iendOffset;
  for (const chunk of chunks) {
    out.set(chunk, offset);                             // new tEXt chunks
    offset += chunk.length;
  }
  out.set(bytes.subarray(iendOffset), offset);          // IEND stays last

  return bytesToDataUrl(out);
}
