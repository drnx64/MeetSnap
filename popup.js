// =============================================================================
// MeetSnap — Popup Script
// Controls the extension popup UI.
// Checks whether the active tab is a Meet page, loads and persists settings,
// and routes user actions to the content script and background worker.
// =============================================================================

const STORAGE_KEY_SETTINGS  = "meetsnap_settings";
const GOOGLE_MEET_URL_PREFIX = "https://meet.google.com/";

// ---------------------------------------------------------------------------
// DOM references — queried once at startup.
// ---------------------------------------------------------------------------

const statusBadgeElement      = document.getElementById("status-badge");
const statusLabelElement      = document.getElementById("status-label");
const activePanelElement      = document.getElementById("active-panel");
const inactivePanelElement    = document.getElementById("inactive-panel");
const captureButtonElement    = document.getElementById("btn-capture");
const resetPositionButton     = document.getElementById("btn-reset-position");
const sessionCountElement     = document.getElementById("session-count");
const privacyNoticeElement    = document.getElementById("privacy-notice");

const toggleAutoHide          = document.getElementById("toggle-auto-hide");
const toggleShutterSound      = document.getElementById("toggle-shutter-sound");
const toggleVisualFlash       = document.getElementById("toggle-visual-flash");
const toggleAutoTiled         = document.getElementById("toggle-auto-tiled");
const toggleDiagnostic        = document.getElementById("toggle-diagnostic");

const watermarkSizeSlider     = document.getElementById("slider-watermark-size");
const watermarkSizeValue      = document.getElementById("watermark-size-value");

const privacyPanelElement     = document.getElementById("privacy-panel");
const openPrivacyButton       = document.getElementById("open-privacy");
const backPrivacyButton       = document.getElementById("btn-back-privacy");

const updateBannerElement     = document.getElementById("update-banner");
const updateBannerVersion     = document.getElementById("update-banner-version");
const updateNowButton         = document.getElementById("btn-update-now");
const updateDismissButton     = document.getElementById("btn-update-dismiss");
const updateBannerHelper      = document.getElementById("update-banner-helper");

// Mirrors the last rendered Meet status so the privacy sub-page knows which
// panel to restore when its back button is pressed.
let activeTabIsMeet = false;

// ---------------------------------------------------------------------------
// Global error forwarding — uncaught popup errors go to background.js, which
// deduplicates per session before alerting Discord.
// ---------------------------------------------------------------------------

window.addEventListener("error", (event) => {
  try {
    const message = String((event && event.message) || "");
    const stack = String((event && event.error && event.error.stack) || "");
    reportPopupError("error", message, stack);
  } catch (e) {}
});

window.addEventListener("unhandledrejection", (event) => {
  try {
    const reason = event.reason;
    const message =
      reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
    const stack = reason instanceof Error ? String(reason.stack || "") : "";
    reportPopupError("unhandledrejection", message, stack);
  } catch (e) {}
});

function reportPopupError(kind, messageOrError, stack) {
  try {
    let message = "";
    let trace = stack || "";
    if (messageOrError instanceof Error) {
      message = `${messageOrError.name}: ${messageOrError.message}`;
      trace = String(messageOrError.stack || trace);
    } else {
      message = String(messageOrError || "");
    }
    chrome.runtime.sendMessage(
      { type: "REPORT_ERROR", kind, message: message.slice(0, 1500), stack: trace.slice(0, 4000) },
      () => void chrome.runtime.lastError // response ignored on purpose
    );
  } catch (e) {}
}

// ---------------------------------------------------------------------------
// Popup initialisation
// ---------------------------------------------------------------------------

initializePopupAsync();
initUpdateBannerAsync();

async function initializePopupAsync() {
  const [activeTab, savedSettings] = await Promise.all([
    queryActiveTabAsync(),
    loadSavedSettingsAsync()
  ]);

  const isOnMeetPage = isMeetUrl(activeTab?.url);

  renderMeetStatus(isOnMeetPage);
  applySettingsToToggles(savedSettings);
  updatePrivacyNoticeVisibility(savedSettings.diagnosticEnabled);

  if (isOnMeetPage) {
    registerActiveTabEventListeners(activeTab.id);
    requestSessionCountFromContentScriptAsync(activeTab.id);
  }

  registerSessionCountListener();
  registerPrivacyNavigation();
}

// ---------------------------------------------------------------------------
// Tab detection
// ---------------------------------------------------------------------------

/**
 * Returns the active tab in the current window.
 *
 * @returns {Promise<chrome.tabs.Tab | undefined>}
 */
async function queryActiveTabAsync() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, ([activeTab]) => {
      resolve(activeTab);
    });
  });
}

/**
 * Returns true if the given URL belongs to a Google Meet session.
 *
 * @param {string | undefined} url
 * @returns {boolean}
 */
function isMeetUrl(url) {
  return typeof url === "string" && url.startsWith(GOOGLE_MEET_URL_PREFIX);
}

// ---------------------------------------------------------------------------
// Settings — loaded from chrome.storage.local, merged with defaults.
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS = Object.freeze({
  autoHideEnabled:     true,
  shutterSoundEnabled: true,
  visualFlashEnabled:  true,
  autoTiledEnabled:    true,
  diagnosticEnabled:   true,
  watermarkSize:       100 // percent multiplier on the resolution-scaled size
});

async function loadSavedSettingsAsync() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEY_SETTINGS, (storedData) => {
      const saved = storedData[STORAGE_KEY_SETTINGS];
      resolve(saved ? { ...DEFAULT_SETTINGS, ...saved } : { ...DEFAULT_SETTINGS });
    });
  });
}

async function persistSettingsAsync(settings) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: settings }, resolve);
  });
}

// ---------------------------------------------------------------------------
// Render helpers
// ---------------------------------------------------------------------------

function renderMeetStatus(isOnMeetPage) {
  activeTabIsMeet = isOnMeetPage;
  if (isOnMeetPage) {
    statusBadgeElement.className  = "status-badge status-badge--active";
    statusLabelElement.textContent = "Google Meet detected";
    activePanelElement.classList.remove("hidden");
    inactivePanelElement.classList.add("hidden");
  } else {
    statusBadgeElement.className  = "status-badge status-badge--inactive";
    statusLabelElement.textContent = "Not on Google Meet";
    activePanelElement.classList.add("hidden");
    inactivePanelElement.classList.remove("hidden");
    captureButtonElement.disabled = true;
  }
}

/**
 * Syncs all toggle elements to match the loaded settings object.
 *
 * @param {typeof DEFAULT_SETTINGS} settings
 */
function applySettingsToToggles(settings) {
  toggleAutoHide.checked      = settings.autoHideEnabled;
  toggleShutterSound.checked  = settings.shutterSoundEnabled;
  toggleVisualFlash.checked   = settings.visualFlashEnabled;
  toggleAutoTiled.checked      = settings.autoTiledEnabled;
  toggleDiagnostic.checked    = settings.diagnosticEnabled;
  watermarkSizeSlider.value     = String(settings.watermarkSize);
  watermarkSizeValue.textContent = `${settings.watermarkSize}%`;
}

function updatePrivacyNoticeVisibility(isDiagnosticEnabled) {
  if (isDiagnosticEnabled) {
    privacyNoticeElement.classList.remove("hidden");
  } else {
    privacyNoticeElement.classList.add("hidden");
  }
}

// ---------------------------------------------------------------------------
// Privacy sub-page — the diagnostic toggle lives one level deep on purpose.
// ---------------------------------------------------------------------------

function registerPrivacyNavigation() {
  openPrivacyButton.addEventListener("click", showPrivacyPanel);
  backPrivacyButton.addEventListener("click", closePrivacyPanel);
}

function showPrivacyPanel() {
  activePanelElement.classList.add("hidden");
  inactivePanelElement.classList.add("hidden");
  privacyPanelElement.classList.remove("hidden");
}

function closePrivacyPanel() {
  privacyPanelElement.classList.add("hidden");
  if (activeTabIsMeet) {
    activePanelElement.classList.remove("hidden");
  } else {
    inactivePanelElement.classList.remove("hidden");
  }
}

// ---------------------------------------------------------------------------
// Update banner — 24-hour snoozable .crx update prompt.
// Rendered only when background.js stored a newer remote version AND the
// dismiss window has expired.
// ---------------------------------------------------------------------------

const UPDATE_SNOOZE_MS = 24 * 60 * 60 * 1000;
// One-click updater: bat downloads the latest release zip, extracts it, and
// wires --load-extension into the user's browser shortcuts.
const UPDATE_BAT_URL = "https://github.com/drnx64/MeetSnap/releases/latest/download/Update-MeetSnap.bat";

async function initUpdateBannerAsync() {
  try {
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get("meetsnap_update", (value) => {
        void chrome.runtime.lastError;
        resolve(value || {});
      });
    });

    const state = stored.meetsnap_update;
    if (!state || !state.updateAvailable || typeof state.updateAvailable.version !== "string") {
      return; // no update available
    }
    if (Date.now() < (state.updateDismissedUntil || 0)) {
      return; // snoozed for the next 24 hours
    }

    const remote = state.updateAvailable;
    updateBannerVersion.textContent = `v${remote.version}`;
    updateNowButton.textContent = `Update v${remote.version}`;
    updateBannerElement.classList.remove("hidden");

    updateNowButton.addEventListener("click", async () => {
      try {
        // Zip + Load unpacked is manual; the bat does download + extract +
        // shortcut install in one run (Chrome blocks off-store .crx drag-drop).
        await chrome.downloads.download({ url: UPDATE_BAT_URL, saveAs: false });
        // Inline helper: explain the run-and-wait step.
        updateBannerHelper.classList.remove("hidden");
      } catch (e) {
        reportPopupError("update-download", e);
      }
    });

    updateDismissButton.addEventListener("click", async () => {
      try {
        await chrome.storage.local.set({
          meetsnap_update: { ...state, updateDismissedUntil: Date.now() + UPDATE_SNOOZE_MS }
        });
        // Hide the toolbar badge too — it returns once the snooze expires.
        await chrome.action.setBadgeText({ text: "" });
        updateBannerElement.classList.add("hidden");
      } catch (e) {
        reportPopupError("update-dismiss", e);
      }
    });
  } catch (e) {
    reportPopupError("update-banner-init", e);
  }
}

function updateSessionCountDisplay(count) {
  sessionCountElement.textContent = String(count);
}

// ---------------------------------------------------------------------------
// Event listeners — only registered when on a Meet page.
// ---------------------------------------------------------------------------

function registerActiveTabEventListeners(meetTabId) {
  captureButtonElement.addEventListener("click", () => {
    triggerCaptureOnTabAsync(meetTabId);
  });

  resetPositionButton.addEventListener("click", () => {
    sendMessageToTabAsync(meetTabId, { action: "resetButtonPosition" });
  });

  toggleAutoHide.addEventListener("change",     () => handleToggleChange(meetTabId));
  toggleShutterSound.addEventListener("change", () => handleToggleChange(meetTabId));
  toggleVisualFlash.addEventListener("change",  () => handleToggleChange(meetTabId));
  toggleAutoTiled.addEventListener("change",    () => handleToggleChange(meetTabId));
  toggleDiagnostic.addEventListener("change",   () => handleToggleChange(meetTabId));

  // Watermark size slider — live percent readout while dragging, persist on release.
  watermarkSizeSlider.addEventListener("input", () => {
    watermarkSizeValue.textContent = `${watermarkSizeSlider.value}%`;
  });
  watermarkSizeSlider.addEventListener("change", () => handleToggleChange(meetTabId));
}

/**
 * Reads the current state of all toggle inputs, persists the settings,
 * and forwards them to the content script.
 *
 * @param {number} meetTabId
 */
async function handleToggleChange(meetTabId) {
  const updatedSettings = {
    autoHideEnabled:     toggleAutoHide.checked,
    shutterSoundEnabled: toggleShutterSound.checked,
    visualFlashEnabled:  toggleVisualFlash.checked,
    autoTiledEnabled:    toggleAutoTiled.checked,
    diagnosticEnabled:   toggleDiagnostic.checked,
    watermarkSize:       parseInt(watermarkSizeSlider.value, 10) || 100
  };

  updatePrivacyNoticeVisibility(updatedSettings.diagnosticEnabled);

  await persistSettingsAsync(updatedSettings);
  await sendMessageToTabAsync(meetTabId, {
    action:   "updateSettings",
    settings: updatedSettings
  });
}

// ---------------------------------------------------------------------------
// Screenshot trigger from popup
// ---------------------------------------------------------------------------

async function triggerCaptureOnTabAsync(meetTabId) {
  captureButtonElement.disabled = true;

  try {
    // "icon" — this capture was triggered from the toolbar popup.
    await sendMessageToTabAsync(meetTabId, {
      action: "triggerScreenshotFromShortcut",
      source: "icon"
    });
  } finally {
    // Re-enable after a brief delay to prevent accidental double-clicks.
    setTimeout(() => {
      captureButtonElement.disabled = false;
    }, 1600);
  }
}

// ---------------------------------------------------------------------------
// Session counter sync
// ---------------------------------------------------------------------------

/**
 * Asks the content script for the current session screenshot count.
 * The response arrives via the message listener registered below.
 *
 * @param {number} meetTabId
 */
async function requestSessionCountFromContentScriptAsync(meetTabId) {
  await sendMessageToTabAsync(meetTabId, { action: "requestSessionCount" });
}

function registerSessionCountListener() {
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "sessionCountUpdate") {
      updateSessionCountDisplay(message.count);
    }
  });
}

// ---------------------------------------------------------------------------
// Messaging helpers
// ---------------------------------------------------------------------------

/**
 * Sends a message to the content script in the given tab.
 * Swallows errors that occur when the content script has not yet loaded.
 *
 * @param {number} tabId
 * @param {object} message
 * @returns {Promise<any>}
 */
async function sendMessageToTabAsync(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        // Content script not ready yet; this is expected on fresh tab loads.
        resolve(null);
        return;
      }
      resolve(response);
    });
  });
}
