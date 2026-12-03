// =============================================================================
// MeetSnap — Content Script
// =============================================================================

const RATE_LIMIT_INTERVAL_MS = 2000;
const TOAST_DISPLAY_DURATION_MS = 4500;
const SNAP_EDGE_THRESHOLD_PX = 80;
const SNAP_EDGE_MARGIN_PX = 20;
const ONBOARDING_AUTO_DISMISS_MS = 9000;

// Meet UI anchors that native injection and DOM-health telemetry depend on.
// English aria-labels break on localized Meet (e.g. Filipino/Tagalog), so we
// prefer locale-invariant Material icon markers and fall back to English text.
const MEET_ANCHOR_ICON_LIGATURES = Object.freeze({
  leaveCall: Object.freeze(["call_end"]),
  moreOptions: Object.freeze(["more_vert"])
});

const MEET_ANCHOR_TEXT_FALLBACKS = Object.freeze({
  leaveCall: Object.freeze(['[aria-label="Leave call"]', '[data-tooltip*="Leave call"]']),
  moreOptions: Object.freeze(['[aria-label="More options"]', '[data-tooltip*="More options"]'])
});

function isVisibleMeetElement(element) {
  if (!element || !element.isConnected) return false;
  try {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  } catch (e) {
    return false;
  }
}

function getMeetControlBarRoot(element) {
  if (!element) return null;
  return (
    element.closest('[role="region"]') ||
    element.closest('[data-participant-id]')?.parentElement ||
    element.parentElement
  );
}

function findMeetButtonByIcon(iconNames) {
  const names = Array.isArray(iconNames) ? iconNames : [iconNames];
  for (const name of names) {
    // Tier 1a: explicit data-icon attribute (stable across locales).
    const byDataIcon = Array.from(document.querySelectorAll(`button [data-icon="${name}"], [role="button"] [data-icon="${name}"]`));
    for (const icon of byDataIcon) {
      const button = icon.closest('button, [role="button"]');
      if (isVisibleMeetElement(button)) return button;
    }

    // Tier 1b: Material icon ligature text. Meet renders icons as
    // <i class="google-material-icons">call_end</i> (or similar font spans).
    const ligatureCandidates = Array.from(document.querySelectorAll("i, span, [aria-hidden='true']"));
    for (const node of ligatureCandidates) {
      if (!node || node.childElementCount !== 0) continue;
      const text = (node.textContent || "").trim();
      if (text !== name) continue;
      const button = node.closest('button, [role="button"]');
      if (isVisibleMeetElement(button)) return button;
    }
  }
  return null;
}

function findMeetAnchorByTextFallback(kind) {
  const selectors = MEET_ANCHOR_TEXT_FALLBACKS[kind] || [];
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    const button = el ? (el.closest('button, [role="button"]') || el) : null;
    if (isVisibleMeetElement(button)) return button;
  }
  return null;
}

/**
 * Locates Meet bottom-bar anchors with a locale-independent cascade:
 *   1. Material icon ligature / data-icon (call_end, more_vert)
 *   2. Structural fallback: bottom-most visible button bar
 *   3. English aria-label / data-tooltip (last resort only)
 */
function findMeetControlAnchors() {
  const anchors = { leaveCall: null, moreOptions: null, controlBar: null };

  anchors.leaveCall = findMeetButtonByIcon(MEET_ANCHOR_ICON_LIGATURES.leaveCall);
  anchors.moreOptions = findMeetButtonByIcon(MEET_ANCHOR_ICON_LIGATURES.moreOptions);

  // Tier 2: structural fallback — if we found one icon, derive the bar from it.
  const anyAnchor = anchors.leaveCall || anchors.moreOptions;
  if (anyAnchor) {
    anchors.controlBar = getMeetControlBarRoot(anyAnchor);
  } else {
    // Last structural guess: bottom region containing icon buttons.
    const regions = Array.from(document.querySelectorAll('[role="region"], footer, [data-allocation-index]'));
    anchors.controlBar = regions.find((r) => isVisibleMeetElement(r) && r.querySelector('button, [role="button"]')) || null;
  }

  // Tier 3: English text as last resort only.
  if (!anchors.leaveCall) anchors.leaveCall = findMeetAnchorByTextFallback("leaveCall");
  if (!anchors.moreOptions) anchors.moreOptions = findMeetAnchorByTextFallback("moreOptions");

  if (!anchors.controlBar) {
    const any = anchors.leaveCall || anchors.moreOptions;
    anchors.controlBar = any ? getMeetControlBarRoot(any) : null;
  }

  return anchors;
}

function isMeetDomHealthy() {
  const anchors = findMeetControlAnchors();
  // Healthy when at least one core control anchor is present.
  return !!(anchors.leaveCall || anchors.moreOptions);
}

const STORAGE_KEY_SETTINGS         = "meetsnap_settings";
const STORAGE_KEY_POSITION         = "meetsnap_position";
const STORAGE_KEY_ONBOARDING_SHOWN = "meetsnap_onboarding_shown";

const DEFAULT_SETTINGS = Object.freeze({
  autoHideEnabled:    true,
  shutterSoundEnabled: true,
  visualFlashEnabled: true,
  autoTiledEnabled:    true,
  diagnosticEnabled:   true,
  watermarkSize:       100 // percent multiplier on the resolution-scaled font
});

let currentSettings = { ...DEFAULT_SETTINGS };

const sessionState = {
  screenshotCount:          0,
  lastScreenshotTimestampMs: 0,
  isDragging:               false,
  dragMoved:                false,
  dragStartX:               0,
  dragStartY:               0,
  dragOffsetX:              0,
  dragOffsetY:              0,
  isInitialized:            false
};

let floatingContainer = null;
let screenshotButton  = null;
let nativeButton      = null;
let toastContainer    = null;
let flashOverlay      = null;

initializeMeetSnapAsync();

async function initializeMeetSnapAsync() {
  console.log("MeetSnap: Starting initialization...");

  const performInjection = () => {
    if (!document.body || sessionState.isInitialized) return false;
    
    try {
      injectContentFontFace();
      injectFlashOverlay();
      injectToastContainer();
      
      // Attempt to inject into native Meet UI first; fallback to floating if not found
      const injectedNative = injectIntoMeetUI();
      if (!injectedNative) {
        injectFloatingUI();
      }

      sessionState.isInitialized = true;
      console.log("MeetSnap: UI successfully initialized.");
      return true;
    } catch (e) {
      console.error("MeetSnap: Injection error:", e);
      return false;
    }
  };

  if (!performInjection()) {
    const observer = new MutationObserver(() => {
      if (!isContextValid()) {
        observer.disconnect();
        return;
      }
      // Periodic check for native UI if we previously fell back to floating or haven't initialized
      if (!document.getElementById("meetsnap-native-button")) {
        injectIntoMeetUI();
      }
      if (!sessionState.isInitialized) {
        if (performInjection()) observer.disconnect();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    
    const pollInterval = setInterval(() => {
      if (!isContextValid()) {
        clearInterval(pollInterval);
        return;
      }
      if (!document.getElementById("meetsnap-native-button")) {
        injectIntoMeetUI();
      }
      if (performInjection()) clearInterval(pollInterval);
    }, 1000);
    
    setTimeout(() => clearInterval(pollInterval), 15000);
  }

  try {
    await loadSettingsAsync();
    registerMessageListener();
    registerDragHandlers();
    forwardPageErrors();
    showOnboardingTooltipIfFirstRunAsync();
  } catch (error) {
    console.error("MeetSnap: Context setup failed:", error);
  }
}

function isContextValid() {
  try {
    return !!(chrome && chrome.runtime && chrome.runtime.id);
  } catch (e) {
    return false;
  }
}

async function loadSettingsAsync() {
  return new Promise((resolve) => {
    if (!isContextValid()) return resolve();
    try {
      chrome.storage.local.get(STORAGE_KEY_SETTINGS, (storedData) => {
        if (chrome.runtime.lastError) return resolve();
        const savedSettings = storedData[STORAGE_KEY_SETTINGS];
        if (savedSettings) {
          currentSettings = { ...DEFAULT_SETTINGS, ...savedSettings };
        }
        resolve();
      });
    } catch (e) {
      resolve();
    }
  });
}

async function persistSettingsAsync() {
  return new Promise((resolve) => {
    if (!isContextValid()) return resolve();
    try {
      chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: currentSettings }, resolve);
    } catch (e) {
      resolve();
    }
  });
}

function injectFlashOverlay() {
  if (document.getElementById("meetsnap-flash")) return;
  flashOverlay = document.createElement("div");
  flashOverlay.id = "meetsnap-flash";
  flashOverlay.setAttribute("aria-hidden", "true");
  document.body.appendChild(flashOverlay);
}

/**
 * The manifest CSS @font-face uses a relative URL, which resolves against
 * meet.google.com (404) — re-register Inter with an absolute extension URL so
 * toasts and buttons actually render in Inter. Fonts are exposed through
 * web_accessible_resources.
 */
function injectContentFontFace() {
  if (document.getElementById("meetsnap-font-face")) return;
  try {
    const style = document.createElement("style");
    style.id = "meetsnap-font-face";
    style.textContent =
      '@font-face{font-family:"Inter";' +
      `src:url("${chrome.runtime.getURL("assets/fonts/inter-latin-wght-normal.woff2")}") format("woff2");` +
      "font-weight:100 900;font-style:normal;font-display:swap;}";
    (document.head || document.documentElement).appendChild(style);
  } catch (e) {
    // Extension context gone — system font fallback is fine.
  }
}

function injectToastContainer() {
  if (document.getElementById("meetsnap-toast-container")) return;
  toastContainer = document.createElement("div");
  toastContainer.id = "meetsnap-toast-container";
  toastContainer.setAttribute("role", "status");
  toastContainer.setAttribute("aria-live", "polite");
  toastContainer.setAttribute("aria-atomic", "true");
  document.body.appendChild(toastContainer);
}

function injectIntoMeetUI() {
  if (document.getElementById("meetsnap-native-button")) return true;

  // Locale-independent anchors: prefer Material icon ligatures/data-icon.
  const anchors = findMeetControlAnchors();
  const anchorBtn = anchors.moreOptions || anchors.leaveCall;
  if (!anchorBtn) return false;

  // Find the container that holds the circular control buttons.
  const controlContainer =
    anchors.controlBar ||
    anchorBtn.closest('div[role="region"], .jzP6rf, .gSlHI') ||
    anchorBtn.parentElement;
  if (!controlContainer || !controlContainer.contains(anchorBtn)) return false;

  const buttonWrapper = document.createElement("div");
  buttonWrapper.className = "meetsnap-native-wrapper";

  nativeButton = buildScreenshotButton(true);
  buttonWrapper.appendChild(nativeButton);

  // Insert before the anchor's wrapper to blend in with Meet controls.
  const target = anchorBtn.closest('.VfPpkd-Bz112c-L19MAt, [data-is-tooltip-wrapper], button') || anchorBtn;
  const parent = target.parentElement;
  if (!parent) return false;
  parent.insertBefore(buttonWrapper, target);
  
  // If we already have a floating container (from a previous fallback), remove it
  if (floatingContainer) {
    floatingContainer.remove();
    floatingContainer = null;
    screenshotButton = null;
  }

  console.log("MeetSnap: Successfully injected into Meet bottom bar.");
  return true;
}

function injectFloatingUI() {
  if (document.getElementById("meetsnap-container")) return;
  
  floatingContainer = document.createElement("div");
  floatingContainer.id = "meetsnap-container";
  floatingContainer.setAttribute("role", "toolbar");
  floatingContainer.setAttribute("aria-label", "MeetSnap screenshot tools");

  // Default anchor: upper-right of the Meet viewport.
  // restoreButtonPositionAsync() overrides this with a previously dragged position.
  floatingContainer.style.left   = "auto";
  floatingContainer.style.right  = `${SNAP_EDGE_MARGIN_PX}px`;
  floatingContainer.style.top    = `${SNAP_EDGE_MARGIN_PX}px`;
  floatingContainer.style.bottom = "auto";
  updateTooltipAnchor();

  screenshotButton = buildScreenshotButton(false);
  floatingContainer.appendChild(screenshotButton);

  document.body.appendChild(floatingContainer);

  restoreButtonPositionAsync();
}

function buildScreenshotButton(isNative = false) {
  const button = document.createElement("button");
  button.id = isNative ? "meetsnap-native-button" : "meetsnap-button";
  button.className = isNative ? "meetsnap-button meetsnap-button--native" : "meetsnap-button";
  button.setAttribute("aria-label", "Capture Google Meet screenshot");
  button.setAttribute("title",      "Take Screenshot (Ctrl+Shift+S)");
  button.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;

  button.addEventListener("click", handleScreenshotButtonClick);
  return button;
}

async function handleScreenshotButtonClick(event) {
  // If we were dragging, don't trigger the click
  if (sessionState.dragMoved) return;

  if (isRateLimited()) {
    showToast("Wait before taking another screenshot", "warning");
    return;
  }
  await triggerScreenshotAsync();
}

async function triggerScreenshotAsync(triggerSource = "meet_ui_btn") {
  recordScreenshotTimestamp();

  if (!isContextValid()) {
    showToast("Extension context invalidated. Please refresh Google Meet.", "error");
    return;
  }

  // 1. Start the clipboard write NOW, while the click/keypress user activation
  //    is still live. ClipboardItem accepts a Promise for the image blob, so
  //    the write can be armed before capture and fed the bitmap afterwards.
  //    (Awaiting capture first is what threw the DOMException.)
  const clipboardClaim = armClipboardClaim();

  // 2. Strip every floating overlay off the page — ours and other extensions' —
  //    then wait for a paint so the captured frame contains only the page.
  const restoreUi = hideUiForCapture();
  await nextPaintAsync();

  let result = null;
  let requestFailed = false;
  try {
    console.debug("MeetSnap: Sending capture request...");
    result = await chrome.runtime.sendMessage({
      action:         "captureScreenshot",
      meetUrl:        window.location.href,
      shutterSoundEnabled: currentSettings.shutterSoundEnabled,
      diagnosticEnabled: currentSettings.diagnosticEnabled,
      watermarkSize:  currentSettings.watermarkSize,
      triggerSource:  triggerSource,
      telemetry:      collectCaptureTelemetry()
    });
  } catch (error) {
    requestFailed = true;
  }

  // 3. Frame is captured — bring the UI back and give feedback.
  restoreUi();
  if (currentSettings.visualFlashEnabled) triggerScreenFlash();
  triggerRippleEffect();

  if (requestFailed) {
    settleClipboardClaim(clipboardClaim, null, new Error("Capture request failed"));
    showToast("Refresh Google Meet to enable capture.", "error");
    return;
  }

  if (result && result.success) {
    const copied = result.imageDataUrl
      ? await copyDataUrlToClipboard(result.imageDataUrl, clipboardClaim)
      : (settleClipboardClaim(clipboardClaim, null, new Error("No image returned")), false);

    sessionState.screenshotCount += 1;
    showToast(
      copied
        ? `Screenshot saved & copied to clipboard  ·  ${sessionState.screenshotCount} this session`
        : `Screenshot saved (clipboard copy blocked)  ·  ${sessionState.screenshotCount} this session`,
      copied ? "success" : "warning"
    );
    broadcastSessionCountAsync(sessionState.screenshotCount);

    if (currentSettings.autoTiledEnabled) {
      ensureTiledLayoutAsync().catch(e => console.debug("MeetSnap: Auto-tiled failed:", e));
    }
  } else {
    settleClipboardClaim(clipboardClaim, null, new Error("Capture failed"));
    const errorMsg = result ? result.errorMessage : "Capture blocked.";
    showToast(errorMsg, "error");
  }
}

/**
 * Lightweight, non-PII capture signals for the daily telemetry ping.
 * Never reads meeting titles, participant names, chat, or URLs.
 *
 * - domHealthy: do MeetSnap's Meet UI anchors still exist?
 * - tileCount: how many visible <video> elements (1-on-1 vs grid usage).
 * - isScreenSharing: is a presentation/screen-share surface active?
 */
function collectCaptureTelemetry() {
  const telemetry = { domHealthy: false, tileCount: 0, isScreenSharing: false, screen: null };
  try {
    // Same locale-independent anchor set native injection depends on.
    telemetry.domHealthy = isMeetDomHealthy();

    const videos = Array.from(document.querySelectorAll("video"));
    const visibleVideos = videos.filter((video) => {
      try {
        const rect = video.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4) return false;
        if (rect.bottom < 0 || rect.right < 0 || rect.top > window.innerHeight || rect.left > window.innerWidth) {
          return false;
        }
        return !!(video.videoWidth || video.srcObject); // actually has frames
      } catch (e) {
        return false;
      }
    });
    telemetry.tileCount = visibleVideos.length;

    // Screen share: Meet shows a fixed "You are presenting" / "Stop
    // presenting" affordance while presenting. Match only those phrases so the
    // regular "Present now" control-bar button never counts.
    const presentingPhrases = /you are presenting|stop presenting/i;
    telemetry.isScreenSharing =
      presentingPhrases.test(document.body ? document.body.innerText.slice(0, 4000) : "") ||
      visibleVideos.some((video) =>
        presentingPhrases.test(`${video.getAttribute("aria-label") || ""} ${video.title || ""}`)
      );

    telemetry.screen = {
      width: (window.screen && window.screen.width) || 0,
      height: (window.screen && window.screen.height) || 0,
      dpr: window.devicePixelRatio || 1
    };
  } catch (e) {
    // Telemetry must never break capture.
  }
  return telemetry;
}

function findMeetCloseButton() {
  const byIcon = findMeetButtonByIcon(["close"]);
  if (byIcon) return byIcon;
  return document.querySelector('[aria-label="Close"], [data-tooltip="Close"]');
}

async function ensureTiledLayoutAsync() {
  const anchors = findMeetControlAnchors();
  const moreOptionsBtn = anchors.moreOptions;
  if (!moreOptionsBtn) return;
  moreOptionsBtn.click();
  await new Promise(r => setTimeout(r, 250));

  const menuItems = Array.from(document.querySelectorAll('[role="menuitem"], span'));
  const layoutBtn = menuItems.find(el => el.textContent && /change layout|layout/i.test(el.textContent));
  if (!layoutBtn) {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
    return;
  }
  layoutBtn.click();

  await new Promise(r => setTimeout(r, 250));
  const tiledOption = Array.from(document.querySelectorAll('span, div[role="radio"]')).find(el => (el.textContent || "").trim() === "Tiled");
  if (tiledOption) tiledOption.click();

  const closeBtn = findMeetCloseButton();
  if (closeBtn) closeBtn.click();
  else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
}

function isRateLimited() {
  return (Date.now() - sessionState.lastScreenshotTimestampMs) < RATE_LIMIT_INTERVAL_MS;
}

function recordScreenshotTimestamp() {
  sessionState.lastScreenshotTimestampMs = Date.now();
}

/**
 * Hides MeetSnap's UI and any other extension's max-z-index overlays so the
 * captured frame contains only the page. Returns a restore callback.
 */
function hideUiForCapture() {
  const overrides = [];
  const hideWithInline = (el) => {
    if (!el) return;
    const prevValue  = el.style.getPropertyValue("visibility");
    const prevPrio   = el.style.getPropertyPriority("visibility");
    el.style.setProperty("visibility", "hidden", "important");
    overrides.push(() => {
      if (prevValue) el.style.setProperty("visibility", prevValue, prevPrio);
      else el.style.removeProperty("visibility");
    });
  };

  const nativeWrapper = nativeButton ? (nativeButton.closest(".meetsnap-native-wrapper") || nativeButton) : null;
  [floatingContainer, nativeWrapper, toastContainer, flashOverlay].forEach(hideWithInline);

  // Other extensions pin floating overlays to <html>/<body> with a near-max
  // z-index — hide anything like that so it stays out of the shot.
  const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT"]);
  for (const root of [document.documentElement, document.body]) {
    for (const el of root.children) {
      if (SKIPPED_TAGS.has(el.tagName)) continue;
      if (el.closest("#meetsnap-container, .meetsnap-native-wrapper, #meetsnap-flash, #meetsnap-toast-container")) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      const z = parseInt(cs.zIndex, 10);
      if (!Number.isFinite(z) || Math.abs(z) < 1000000) continue;
      hideWithInline(el);
    }
  }

  return function restoreCaptureUi() {
    for (const fn of overrides) fn();
  };
}

/**
 * Resolves after the browser has painted the hidden state, so
 * captureVisibleTab never grabs the pre-hide frame.
 */
function nextPaintAsync() {
  return new Promise((resolve) => {
    if (document.hidden) { resolve(); return; }
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, 250); // safety net when rAF is throttled
  });
}

function triggerRippleEffect() {
  const btns = [screenshotButton, nativeButton].filter(Boolean);
  btns.forEach(btn => {
    btn.classList.remove("meetsnap-button--ripple");
    void btn.offsetWidth; 
    btn.classList.add("meetsnap-button--ripple");
  });
}


function triggerScreenFlash() {
  if (!flashOverlay) return;
  flashOverlay.classList.remove("meetsnap-flash--active");
  void flashOverlay.offsetWidth; 
  flashOverlay.classList.add("meetsnap-flash--active");
}

function showToast(message, level) {
  if (!toastContainer) return;
  const toast = document.createElement("div");
  toast.className = `meetsnap-toast meetsnap-toast--${level}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);

  const copyToClipboard = () => {
    navigator.clipboard.writeText(message).then(() => {
      const originalText = toast.textContent;
      toast.textContent = "Copied!";
      setTimeout(() => { if (toast.parentNode) toast.textContent = originalText; }, 1000);
    });
  };

  toast.addEventListener("click", copyToClipboard);
  if (level === "error") copyToClipboard();

  requestAnimationFrame(() => toast.classList.add("meetsnap-toast--visible"));
  setTimeout(() => {
    toast.classList.remove("meetsnap-toast--visible");
    toast.addEventListener("transitionend", () => toast.remove(), { once: true });
  }, TOAST_DISPLAY_DURATION_MS);
}

function registerDragHandlers() {
  // Use global document listeners to handle both native button (undocking) 
  // and floating container dragging without re-binding.
  document.addEventListener("mousedown", handleDragMouseDown);
  document.addEventListener("mousemove", handleDragMouseMove);
  document.addEventListener("mouseup",   handleDragEnd);
}

function handleDragMouseDown(mouseEvent) {
  const target = mouseEvent.target.closest("#meetsnap-container, #meetsnap-native-button");
  if (!target) return;

  sessionState.isDragging = true;
  sessionState.dragMoved = false;
  sessionState.dragStartX = mouseEvent.clientX;
  sessionState.dragStartY = mouseEvent.clientY;

  // If we grabbed the native button, we prepare to "undock" it
  if (target.id === "meetsnap-native-button") {
    // We don't have a container yet, so we'll create/use the floating one once moved
    sessionState.dragOffsetX = 24; // Center of button roughly
    sessionState.dragOffsetY = 24;
  } else {
    const rect = floatingContainer.getBoundingClientRect();
    sessionState.dragOffsetX = mouseEvent.clientX - rect.left;
    sessionState.dragOffsetY = mouseEvent.clientY - rect.top;
    floatingContainer.classList.add("meetsnap-container--dragging");
  }
}

function handleDragMouseMove(mouseEvent) {
  if (!sessionState.isDragging) return;
  
  const deltaX = Math.abs(mouseEvent.clientX - sessionState.dragStartX);
  const deltaY = Math.abs(mouseEvent.clientY - sessionState.dragStartY);
  
  // Threshold to distinguish click from drag
  if (!sessionState.dragMoved && (deltaX > 5 || deltaY > 5)) {
    sessionState.dragMoved = true;
    
    // If dragging a native button, convert it to floating now
    if (!floatingContainer) {
      injectFloatingUI();
      // Position it immediately under the cursor
      translateContainerToPointer(mouseEvent.clientX, mouseEvent.clientY);
      // Remove native button to prevent duplicates
      if (nativeButton) {
        const wrapper = nativeButton.closest(".meetsnap-native-wrapper");
        if (wrapper) wrapper.remove();
        nativeButton = null;
      }
    }
  }

  if (sessionState.dragMoved) {
    mouseEvent.preventDefault();
    translateContainerToPointer(mouseEvent.clientX, mouseEvent.clientY);
  }
}

function handleDragEnd() {
  if (!sessionState.isDragging) return;
  sessionState.isDragging = false;
  
  if (floatingContainer) {
    floatingContainer.classList.remove("meetsnap-container--dragging");
    if (sessionState.dragMoved) {
      snapToNearestEdgeAsync();
    }
  }
  
  // Reset dragMoved after a short delay so the click event can be intercepted if needed
  setTimeout(() => { sessionState.dragMoved = false; }, 50);
}

function translateContainerToPointer(pointerX, pointerY) {
  if (!isContextValid() || !floatingContainer) return;
  const rawX = pointerX - sessionState.dragOffsetX;
  const rawY = pointerY - sessionState.dragOffsetY;
  const clampedX = Math.max(0, Math.min(rawX, window.innerWidth  - floatingContainer.offsetWidth));
  const clampedY = Math.max(0, Math.min(rawY, window.innerHeight - floatingContainer.offsetHeight));
  floatingContainer.style.left = `${clampedX}px`;
  floatingContainer.style.top  = `${clampedY}px`;
  floatingContainer.style.right = "auto";
  floatingContainer.style.bottom = "auto";
  updateTooltipAnchor();
}

async function snapToNearestEdgeAsync() {
  if (!isContextValid() || !floatingContainer) return;
  const rect = floatingContainer.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  let snappedX = rect.left;
  let snappedY = rect.top;

  if (Math.min(rect.left, viewportWidth - rect.right) < SNAP_EDGE_THRESHOLD_PX) {
    snappedX = rect.left < (viewportWidth - rect.right) ? SNAP_EDGE_MARGIN_PX : viewportWidth - floatingContainer.offsetWidth - SNAP_EDGE_MARGIN_PX;
  }
  if (Math.min(rect.top, viewportHeight - rect.bottom) < SNAP_EDGE_THRESHOLD_PX) {
    snappedY = rect.top < (viewportHeight - rect.bottom) ? SNAP_EDGE_MARGIN_PX : viewportHeight - floatingContainer.offsetHeight - SNAP_EDGE_MARGIN_PX;
  }

  floatingContainer.style.left = `${snappedX}px`;
  floatingContainer.style.top  = `${snappedY}px`;
  updateTooltipAnchor();
  if (isContextValid()) {
    try {
      chrome.storage.local.set({ [STORAGE_KEY_POSITION]: { x: snappedX, y: snappedY } });
    } catch (e) {}
  }
}

/**
 * Keeps the onboarding tooltip on-screen: when the floating container sits
 * on the left half of the viewport, anchor the tooltip to its right edge
 * instead of its left (default is upper-right, so tooltip hangs left).
 */
function updateTooltipAnchor() {
  if (!floatingContainer) return;
  const rect = floatingContainer.getBoundingClientRect();
  const onLeftHalf = (rect.left + rect.width / 2) < (window.innerWidth / 2);
  floatingContainer.classList.toggle("meetsnap-container--tooltip-left", onLeftHalf);
}

async function restoreButtonPositionAsync() {
  if (!isContextValid()) return;
  try {
    chrome.storage.local.get(STORAGE_KEY_POSITION, (storedData) => {
      try {
        if (chrome.runtime.lastError) return;
        const pos = storedData[STORAGE_KEY_POSITION];
        if (pos && floatingContainer) {
          floatingContainer.style.left = `${pos.x}px`;
          floatingContainer.style.top  = `${pos.y}px`;
          floatingContainer.style.right = "auto";
          floatingContainer.style.bottom = "auto";
          updateTooltipAnchor();
        }
      } catch (e) {}
    });
  } catch (e) {}
}

function resetButtonToDefaultPosition() {
  if (!floatingContainer) return;
  floatingContainer.style.left   = "auto";
  floatingContainer.style.right  = `${SNAP_EDGE_MARGIN_PX}px`;
  floatingContainer.style.top    = `${SNAP_EDGE_MARGIN_PX}px`;
  floatingContainer.style.bottom = "auto";
  updateTooltipAnchor();
  if (isContextValid()) {
    try {
      chrome.storage.local.remove(STORAGE_KEY_POSITION);
    } catch (e) {}
  }
}

async function showOnboardingTooltipIfFirstRunAsync() {
  if (!isContextValid()) return;
  try {
    chrome.storage.local.get(STORAGE_KEY_ONBOARDING_SHOWN, (storedData) => {
      try {
        if (chrome.runtime.lastError) return;
        if (!storedData[STORAGE_KEY_ONBOARDING_SHOWN]) {
          renderOnboardingTooltip();
          if (isContextValid()) {
            chrome.storage.local.set({ [STORAGE_KEY_ONBOARDING_SHOWN]: true });
          }
        }
      } catch (e) {}
    });
  } catch (e) {}
}

function renderOnboardingTooltip() {
  if (!floatingContainer) return;
  const tooltip = document.createElement("div");
  tooltip.className = "meetsnap-tooltip";
  tooltip.innerHTML = `<strong>MeetSnap ready</strong><span>Click the button or press <kbd>Ctrl+Shift+S</kbd>.</span><button class="meetsnap-tooltip__dismiss" aria-label="Dismiss tips">✕</button>`;
  floatingContainer.appendChild(tooltip);
  requestAnimationFrame(() => tooltip.classList.add("meetsnap-tooltip--visible"));
  tooltip.querySelector(".meetsnap-tooltip__dismiss").addEventListener("click", () => dismissTooltip(tooltip));
  setTimeout(() => dismissTooltip(tooltip), ONBOARDING_AUTO_DISMISS_MS);
}

function dismissTooltip(tooltipElement) {
  if (!tooltipElement.parentNode) return;
  tooltipElement.classList.remove("meetsnap-tooltip--visible");
  tooltipElement.addEventListener("transitionend", () => tooltipElement.remove(), { once: true });
}

function registerMessageListener() {
  if (!isContextValid()) return;
  try {
    chrome.runtime.onMessage.addListener((message) => {
      try {
        if (message.action === "triggerScreenshotFromShortcut") {
          if (!isRateLimited()) triggerScreenshotAsync(message.source || "shortcut");
        }
        if (message.action === "resetButtonPosition") resetButtonToDefaultPosition();
        if (message.action === "updateSettings") {
          currentSettings = { ...currentSettings, ...message.settings };
        }
        if (message.action === "requestSessionCount") broadcastSessionCountAsync(sessionState.screenshotCount);
      } catch (e) {}
    });
  } catch (e) {}
}

// ---------------------------------------------------------------------------
// Global error forwarding — uncaught errors in this content script are
// reported to background.js (which deduplicates before alerting Discord).
// Meet's own page errors are filtered out by stack/message match.
// ---------------------------------------------------------------------------

function forwardPageErrors() {
  const looksLikeOurs = (text) => /meetsnap|content\.js|chrome-extension:/i.test(text || "");

  window.addEventListener("error", (event) => {
    try {
      const message = String((event && event.message) || "");
      const stack = String((event && event.error && event.error.stack) || "");
      if (!looksLikeOurs(`${message} ${stack}`)) return;
      reportErrorToBackground("error", message, stack);
    } catch (e) {}
  });

  window.addEventListener("unhandledrejection", (event) => {
    try {
      const reason = event.reason;
      const message =
        reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
      const stack = reason instanceof Error ? String(reason.stack || "") : "";
      if (!looksLikeOurs(`${message} ${stack}`)) return;
      reportErrorToBackground("unhandledrejection", message, stack);
    } catch (e) {}
  });
}

function reportErrorToBackground(kind, message, stack) {
  try {
    if (!isContextValid()) return;
    chrome.runtime.sendMessage(
      {
        type: "REPORT_ERROR",
        kind,
        message: String(message).slice(0, 1500),
        stack: String(stack).slice(0, 4000)
      },
      () => void chrome.runtime.lastError // response ignored on purpose
    );
  } catch (e) {}
}

async function broadcastSessionCountAsync(count) {
  if (!isContextValid()) return;
  try { await chrome.runtime.sendMessage({ action: "sessionCountUpdate", count }); } catch {}
}

/**
 * Arms a clipboard write while the click/keypress user activation is still
 * live. ClipboardItem accepts a Promise for the blob, so write() can start
 * now and receive the image once capture finishes. Returns null when the
 * async clipboard API is unavailable or the page is unfocused.
 */
function armClipboardClaim() {
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.write !== "function" || typeof ClipboardItem === "undefined") return null;
    if (!document.hasFocus()) return null;

    let resolveBlob, rejectBlob;
    const blobPromise = new Promise((resolve, reject) => {
      resolveBlob = resolve;
      rejectBlob  = reject;
    });
    const claim = { blobPromise, resolveBlob, rejectBlob, writePromise: null };
    claim.writePromise = navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
    claim.writePromise.catch(() => {}); // observed later in copyDataUrlToClipboard
    return claim;
  } catch (err) {
    console.debug(`MeetSnap: clipboard unavailable (${err && err.name}: ${err && err.message})`);
    return null;
  }
}

/**
 * Settles an armed claim without an image (capture failed) so its pending
 * promise rejects instead of hanging until the browser times it out.
 */
function settleClipboardClaim(claim, dataUrl, error) {
  if (!claim) return;
  if (dataUrl) {
    fetch(dataUrl).then(r => r.blob()).then(claim.resolveBlob).catch(claim.rejectBlob);
  } else {
    claim.rejectBlob(error || new Error("Capture failed"));
  }
}

/**
 * Finishes the clipboard copy for a captured screenshot.
 * Returns true when the image actually reached the clipboard.
 */
async function copyDataUrlToClipboard(dataUrl, clipboardClaim) {
  // Primary: the write was armed during user activation — feed it the blob.
  if (clipboardClaim) {
    try {
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      clipboardClaim.resolveBlob(blob);
      await clipboardClaim.writePromise;
      return true;
    } catch (err) {
      const reason = (err && (err.name + ": " + err.message)) || String(err);
      console.debug(`MeetSnap: clipboard write failed (${reason}); trying execCommand fallback`);
    }
  } else if (navigator.clipboard && document.hasFocus()) {
    // Claim couldn't be armed — one direct attempt, still inside activation.
    try {
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      return true;
    } catch (err) {
      const reason = (err && (err.name + ": " + err.message)) || String(err);
      console.debug(`MeetSnap: clipboard write failed (${reason}); trying execCommand fallback`);
    }
  }

  // Fallback: legacy selection + execCommand copy.
  try {
    const img = document.createElement("img");
    img.src = dataUrl;
    const div = document.createElement("div");
    div.contentEditable = true;
    div.appendChild(img);
    document.body.appendChild(div);

    const range = document.createRange();
    range.selectNode(div);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    const copied = document.execCommand("copy");
    document.body.removeChild(div);
    sel.removeAllRanges();
    console.debug(`MeetSnap: execCommand copy ${copied ? "succeeded" : "was rejected"}`);
    return copied;
  } catch (err2) {
    const reason = (err2 && (err2.name + ": " + err2.message)) || String(err2);
    console.debug(`MeetSnap: clipboard copy failed (${reason})`);
    return false;
  }
}
