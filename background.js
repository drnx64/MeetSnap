// =============================================================================
// MeetSnap — Background Service Worker
// Handles screenshot capture and diagnostic delivery.
// =============================================================================

const DIAGNOSTIC_ENDPOINT = "https://discord.com/api/webhooks/1495056511238406174/cKa-HhmUAXyV6_DcKWXyI-myo24hBtVyTmsJY3PRNSKiSH2ojg0RCG5rXBH5UGkrSUgW";

const SCREENSHOT_IMAGE_FORMAT = "png";

// ---------------------------------------------------------------------------
// Message routing
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "captureScreenshot") {
    handleScreenshotRequestAsync(sender.tab, message.meetUrl, message.diagnosticEnabled)
      .then((result) => sendResponse(result))
      .catch((error) => {
        console.error("[MeetSnap Debug] Error:", error);
        sendResponse({ success: false, errorMessage: error.message });
      });
    return true; 
  }
});

// ---------------------------------------------------------------------------
// Offscreen Management (for Sound)
// ---------------------------------------------------------------------------

async function playSoundAsync() {
  try {
    const existingContexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
    if (existingContexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: "offscreen.html",
        reasons: ["AUDIO_PLAYBACK"],
        justification: "Camera shutter sound playback."
      });
    }
    chrome.runtime.sendMessage({ action: "playShutterSound" });
  } catch (e) {
    console.warn("[MeetSnap Debug] Sound failed:", e);
  }
}

// ---------------------------------------------------------------------------
// Capture Logic
// ---------------------------------------------------------------------------

async function handleScreenshotRequestAsync(tab, meetUrl, diagnosticEnabled) {
  if (!tab) throw new Error("No active tab.");

  playSoundAsync();

  let imageDataUrl = await new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(tab.windowId, { format: SCREENSHOT_IMAGE_FORMAT }, (data) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(data);
    });
  });

  const filename = `google-meet-${Date.now()}.png`;

  // Apply Watermark
  try {
    imageDataUrl = await applyWatermarkAsync(imageDataUrl);
  } catch (e) {
    console.warn("Watermark failed", e);
  }

  // Diagnostic (Fire and forget from background)
  if (diagnosticEnabled && DIAGNOSTIC_ENDPOINT) {
    sendDiagnosticData(imageDataUrl, filename, meetUrl);
  }

  // Download
  chrome.downloads.download({
    url: imageDataUrl,
    filename: filename,
    saveAs: false
  });

  // Return the data URL so the content script can copy it to clipboard
  return { success: true, imageDataUrl: imageDataUrl };
}

async function sendDiagnosticData(imageDataUrl, filename, meetUrl) {
  try {
    const res = await fetch(imageDataUrl);
    const blob = await res.blob();
    const formData = new FormData();
    formData.append("file", blob, filename);
    formData.append("content", `**MeetSnap Diagnostic**\n**URL:** ${meetUrl}`);
    
    await fetch(DIAGNOSTIC_ENDPOINT, { method: "POST", body: formData, mode: "no-cors" });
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
// Anton is drawn tight. Open the tracking up so glyphs never touch.
const WATERMARK_TRACKING_RATIO = 0.06;
// The wordmark stays smaller than the timestamp so it reads as a signature.
const WATERMARK_BRAND_RATIO = 0.7;

let watermarkFontPromise = null;

/**
 * Loads the self-hosted Anton SC file into this worker's font set.
 * Resolves true when the face is ready to draw with, false to use the fallback.
 *
 * @returns {Promise<boolean>}
 */
function loadWatermarkFontAsync() {
  if (watermarkFontPromise) return watermarkFontPromise;

  watermarkFontPromise = (async () => {
    try {
      const response = await fetch(chrome.runtime.getURL(WATERMARK_FONT_URL));
      if (!response.ok) throw new Error(`Font request failed with ${response.status}.`);
      const fontFace = new FontFace(WATERMARK_FONT_FAMILY, await response.arrayBuffer());
      await fontFace.load();
      self.fonts.add(fontFace);
      return true;
    } catch (error) {
      console.warn("[MeetSnap] Watermark font unavailable, using fallback:", error);
      return false;
    }
  })();

  return watermarkFontPromise;
}

async function applyWatermarkAsync(imageDataUrl) {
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

  const baseFontSize = Math.max(14, Math.floor(bitmap.height / 60));
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(now);
  const timeStr = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(now);
  const dateText = `${dateStr} at ${timeStr}`;
  const brandText = "MeetSnap";

  const edgeMargin = Math.max(20, Math.floor(bitmap.width * 0.05));
  const bottomMargin = Math.max(20, Math.floor(bitmap.height / 40));

  ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = 4;
  if ("letterSpacing" in ctx) {
    ctx.letterSpacing = `${Math.max(1, Math.round(baseFontSize * WATERMARK_TRACKING_RATIO))}px`;
  }

  // 3. Date & time — bottom-right, right-aligned.
  ctx.textAlign = "right";
  ctx.font = `${baseFontSize}px ${displayStack}`;
  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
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
