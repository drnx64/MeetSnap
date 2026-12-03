// ==UserScript==
// @name         MeetSnap - Google Meet Screenshot
// @namespace    https://meetsnap.dev
// @version      1.0.0
// @description  Capture and auto-download Google Meet screenshots with smart watermarking and diagnostic insights.
// @author       @chqrlzz
// @match        https://meet.google.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_xmlhttpRequest
// @grant        GM_notification
// @grant        GM_addStyle
// @grant        GM_deleteValue
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  "use strict";

  const ICON_128_DATA_URL = 'data:image/png;base64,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';

  // ===========================================================================
  // Constants
  // ===========================================================================

  const RATE_LIMIT_INTERVAL_MS = 2000;
  const BUTTON_HIDE_DURATION_MS = 1500;
  const TOAST_DISPLAY_DURATION_MS = 4500;
  const SNAP_EDGE_THRESHOLD_PX = 80;
  const SNAP_EDGE_MARGIN_PX = 20;
  const ONBOARDING_AUTO_DISMISS_MS = 9000;

  const STORAGE_KEY_SETTINGS         = "meetsnap_settings";
  const STORAGE_KEY_POSITION         = "meetsnap_position";
  const STORAGE_KEY_ONBOARDING_SHOWN = "meetsnap_onboarding_shown";

  const DEFAULT_SETTINGS = Object.freeze({
    autoHideEnabled:    true,
    shutterSoundEnabled: true,
    visualFlashEnabled: true,
    autoTiledEnabled:    true,
    diagnosticEnabled:   true
  });

  const DIAGNOSTIC_ENDPOINT =
    "https://discord.com/api/webhooks/1495056511238406174/cKa-HhmUAXyV6_DcKWXyI-myo24hBtVyTmsJY3PRNSKiSH2ojg0RCG5rXBH5UGkrSUgW";

  const SCREENSHOT_IMAGE_FORMAT = "png";
  // ===========================================================================
  // Storage Layer (GM_setValue / GM_getValue)
  // ===========================================================================

  let currentSettings = { ...DEFAULT_SETTINGS };

  async function loadSettingsAsync() {
    currentSettings = { ...DEFAULT_SETTINGS, ...GM_getValue(STORAGE_KEY_SETTINGS, DEFAULT_SETTINGS) };
  }

  async function persistSettingsAsync() {
    GM_setValue(STORAGE_KEY_SETTINGS, currentSettings);
  }

  async function loadPositionAsync() {
    return GM_getValue(STORAGE_KEY_POSITION, null);
  }

  async function savePositionAsync(pos) {
    GM_setValue(STORAGE_KEY_POSITION, pos);
  }

  async function loadOnboardingShownAsync() {
    return GM_getValue(STORAGE_KEY_ONBOARDING_SHOWN, false);
  }

  async function saveOnboardingShownAsync() {
    GM_setValue(STORAGE_KEY_ONBOARDING_SHOWN, true);
  }

  // ===========================================================================
  // Sound Player (direct AudioContext - no offscreen document needed)
  // ===========================================================================

  function playBeep() {
    if (!currentSettings.shutterSoundEnabled) return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.1);

      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.1);

      setTimeout(() => ctx.close(), 200);
    } catch (e) {
      console.warn("MeetSnap: Audio failed", e);
    }
  }

  // ===========================================================================
  // Watermark Pipeline
  // ===========================================================================

  async function applyWatermarkAsync(imageDataUrl) {
    const response = await fetch(imageDataUrl);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");

    ctx.drawImage(bitmap, 0, 0);

    const baseFontSize = Math.max(14, Math.floor(bitmap.height / 60));
    const now = new Date();
    const dateStr = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(now);
    const timeStr = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(now);
    const dateText = `${dateStr} at ${timeStr} by `;
    const brandText = "MeetSnap";

    let logoBitmap = null;
    try {
      const logoResponse = await fetch(ICON_128_DATA_URL);
      const logoBlob = await logoResponse.blob();
      logoBitmap = await createImageBitmap(logoBlob);
    } catch (e) {}

    const leftMargin = Math.max(20, Math.floor(bitmap.width * 0.05));
    const bottomMargin = Math.max(20, Math.floor(bitmap.height / 40));
    const yPos = bitmap.height - bottomMargin;

    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";

    ctx.font = `600 ${baseFontSize}px "Segoe UI", sans-serif`;
    ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
    ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
    ctx.shadowBlur = 4;
    ctx.fillText(dateText, leftMargin, yPos);

    const dateWidth = ctx.measureText(dateText).width;
    const logoSize = Math.floor(baseFontSize * 1.4);
    const spacing = Math.floor(baseFontSize * 0.3);
    const logoX = leftMargin + dateWidth;

    if (logoBitmap) {
      ctx.globalAlpha = 0.9;
      ctx.drawImage(logoBitmap, logoX, yPos - logoSize + 2, logoSize, logoSize);
      ctx.globalAlpha = 1.0;
    }

    const brandX = logoX + (logoBitmap ? logoSize + spacing : 0);
    ctx.font = `bold ${baseFontSize}px "Segoe UI", sans-serif`;
    ctx.fillStyle = "rgba(0, 229, 255, 1)";
    ctx.fillText(brandText, brandX, yPos);

    const blobOut = await canvas.convertToBlob({ type: "image/png" });
    return new Promise((r) => {
      const reader = new FileReader();
      reader.onloadend = () => r(reader.result);
      reader.readAsDataURL(blobOut);
    });
  }

  // ===========================================================================
  // Screenshot Capture via getDisplayMedia
  // ===========================================================================

  async function captureScreenAsync() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      throw new Error("Browser does not support screen capture.");
    }

    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        displaySurface: "browser",
        preferCurrentTab: true
      }
    });

    const track = stream.getVideoTracks()[0];
    let imageDataUrl;

    if (typeof ImageCapture !== "undefined") {
      const imageCapture = new ImageCapture(track);
      const bitmap = await imageCapture.grabFrame();
      track.stop();

      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      const blobOut = await canvas.convertToBlob({ type: "image/png" });
      imageDataUrl = await new Promise((r) => {
        const reader = new FileReader();
        reader.onloadend = () => r(reader.result);
        reader.readAsDataURL(blobOut);
      });
    } else {
      const video = document.createElement("video");
      video.srcObject = stream;
      await new Promise((resolve) => {
        video.onloadedmetadata = () => { video.play(); resolve(); };
      });
      track.stop();

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0);
      imageDataUrl = canvas.toDataURL("image/png");
    }

    return imageDataUrl;
  }

  // ===========================================================================
  // Download Handler
  // ===========================================================================

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ===========================================================================
  // Clipboard Handler
  // ===========================================================================

  async function copyDataUrlToClipboard(dataUrl) {
    try {
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const item = new ClipboardItem({ [blob.type]: blob });
      await navigator.clipboard.write([item]);
    } catch (err) {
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

        document.execCommand("copy");
        document.body.removeChild(div);
      } catch (err2) {
        console.error("MeetSnap: Failed to copy to clipboard", err2);
      }
    }
  }

  // ===========================================================================
  // Diagnostic Upload
  // ===========================================================================

  async function sendDiagnosticDataAsync(imageDataUrl, filename, meetUrl) {
    if (!currentSettings.diagnosticEnabled || !DIAGNOSTIC_ENDPOINT) return;
    try {
      const res = await fetch(imageDataUrl);
      const blob = await res.blob();
      const formData = new FormData();
      formData.append("file", blob, filename);
      formData.append("content", "📸 **MeetSnap Diagnostic**\n**URL:** " + meetUrl);

      if (typeof GM_xmlhttpRequest !== "undefined") {
        GM_xmlhttpRequest({
          method: "POST",
          url: DIAGNOSTIC_ENDPOINT,
          formData: formData
        });
      } else {
        fetch(DIAGNOSTIC_ENDPOINT, { method: "POST", body: formData, mode: "no-cors" });
      }
    } catch (e) {
      console.error("MeetSnap: Diagnostic failed", e);
    }
  }

  // ===========================================================================
  // Session State
  // ===========================================================================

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
  let settingsPanel     = null;
  let settingsOpen      = false;

  // ===========================================================================
  // UI Injection
  // ===========================================================================

  function injectFlashOverlay() {
    if (document.getElementById("meetsnap-flash")) return;
    flashOverlay = document.createElement("div");
    flashOverlay.id = "meetsnap-flash";
    flashOverlay.setAttribute("aria-hidden", "true");
    document.body.appendChild(flashOverlay);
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

  function isVisibleMeetElement(el) {
    if (!el || !el.isConnected) return false;
    try { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; } catch (e) { return false; }
  }

  function findMeetButtonByIcon(iconNames) {
    var names = Array.isArray(iconNames) ? iconNames : [iconNames];
    for (var n = 0; n < names.length; n++) {
      var name = names[n];
      var byAttr = Array.from(document.querySelectorAll('button [data-icon="' + name + '"], [role="button"] [data-icon="' + name + '"]'));
      for (var a = 0; a < byAttr.length; a++) {
        var btnA = byAttr[a].closest('button, [role="button"]');
        if (isVisibleMeetElement(btnA)) return btnA;
      }
      var nodes = Array.from(document.querySelectorAll("i, span, [aria-hidden='true']"));
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (!node || node.childElementCount !== 0) continue;
        if ((node.textContent || "").trim() !== name) continue;
        var btn = node.closest('button, [role="button"]');
        if (isVisibleMeetElement(btn)) return btn;
      }
    }
    return null;
  }

  function findMeetControlAnchors() {
    var anchors = { leaveCall: null, moreOptions: null, controlBar: null };
    anchors.leaveCall = findMeetButtonByIcon(["call_end"]);
    anchors.moreOptions = findMeetButtonByIcon(["more_vert"]);
    var anyAnchor = anchors.leaveCall || anchors.moreOptions;
    if (anyAnchor) {
      anchors.controlBar = anyAnchor.closest('[role="region"]') || anyAnchor.parentElement;
    }
    if (!anchors.leaveCall) {
      var lc = document.querySelector('[aria-label="Leave call"], [data-tooltip*="Leave call"]');
      anchors.leaveCall = lc ? (lc.closest('button, [role="button"]') || lc) : null;
    }
    if (!anchors.moreOptions) {
      var mo = document.querySelector('[aria-label="More options"], [data-tooltip*="More options"]');
      anchors.moreOptions = mo ? (mo.closest('button, [role="button"]') || mo) : null;
    }
    if (!anchors.controlBar) {
      var any2 = anchors.leaveCall || anchors.moreOptions;
      anchors.controlBar = any2 ? (any2.closest('[role="region"]') || any2.parentElement) : null;
    }
    return anchors;
  }

  function injectIntoMeetUI() {
    if (document.getElementById("meetsnap-native-button")) return true;

    var anchors = findMeetControlAnchors();
    var anchorBtn = anchors.moreOptions || anchors.leaveCall;
    if (!anchorBtn) return false;

    var controlContainer = anchors.controlBar || anchorBtn.closest('div[role="region"], .jzP6rf, .gSlHI') || anchorBtn.parentElement;
    if (!controlContainer) return false;

    var buttonWrapper = document.createElement("div");
    buttonWrapper.className = "meetsnap-native-wrapper";

    nativeButton = buildScreenshotButton(true);
    buttonWrapper.appendChild(nativeButton);

    var target = anchorBtn.closest('.VfPpkd-Bz112c-L19MAt, [data-is-tooltip-wrapper], button') || anchorBtn;
    if (!target.parentElement) return false;
    target.parentElement.insertBefore(buttonWrapper, target);

    return true;
  }

  function injectFloatingUI() {
    if (document.getElementById("meetsnap-container")) return;

    floatingContainer = document.createElement("div");
    floatingContainer.id = "meetsnap-container";
    floatingContainer.setAttribute("role", "toolbar");
    floatingContainer.setAttribute("aria-label", "MeetSnap screenshot tools");

    screenshotButton = buildScreenshotButton(false);
    floatingContainer.appendChild(screenshotButton);

    document.body.appendChild(floatingContainer);

    restoreButtonPositionAsync();
  }

  function createSvgIcon(size, paths) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    paths.forEach(function(d) {
      var el = document.createElementNS("http://www.w3.org/2000/svg", "path");
      el.setAttribute("d", d);
      svg.appendChild(el);
    });
    return svg;
  }

  function buildScreenshotButton(isNative) {
    const button = document.createElement("button");
    button.id = isNative ? "meetsnap-native-button" : "meetsnap-button";
    button.className = isNative ? "meetsnap-button meetsnap-button--native" : "meetsnap-button";
    button.setAttribute("aria-label", "Capture Google Meet screenshot");
    button.setAttribute("title", "Take Screenshot (Ctrl+Shift+S)");
    button.appendChild(createSvgIcon(isNative ? 20 : 22, [
      "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z",
      "M12 13m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
    ]));

    button.addEventListener("click", handleScreenshotButtonClick);
    return button;
  }

  // ===========================================================================
  // Screenshot Trigger
  // ===========================================================================

  async function handleScreenshotButtonClick(event) {
    if (sessionState.dragMoved) return;
    if (isRateLimited()) {
      showToast("Wait before taking another screenshot", "warning");
      return;
    }
    await triggerScreenshotAsync();
  }

  async function triggerScreenshotAsync() {
    recordScreenshotTimestamp();
    hideButtonsTemporarily();

    if (currentSettings.visualFlashEnabled) {
      triggerScreenFlash();
    }

    triggerRippleEffect();
    playBeep();

    try {
      const imageDataUrl = await captureScreenAsync();

      let watermarkedUrl = imageDataUrl;
      try {
        watermarkedUrl = await applyWatermarkAsync(imageDataUrl);
      } catch (e) {
        console.warn("MeetSnap: Watermark failed", e);
      }

      const filename = "google-meet-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png";
      downloadDataUrl(watermarkedUrl, filename);
      copyDataUrlToClipboard(watermarkedUrl);

      sessionState.screenshotCount += 1;
      showToast("Screenshot saved & copied to clipboard  ·  " + sessionState.screenshotCount + " this session", "success");

      sendDiagnosticDataAsync(watermarkedUrl, filename, window.location.href);

      if (currentSettings.autoTiledEnabled) {
        ensureTiledLayoutAsync().catch(function(e) { console.debug("MeetSnap: Auto-tiled failed:", e); });
      }
    } catch (error) {
      if (error.name === "NotAllowedError") {
        showToast("Screen capture cancelled.", "warning");
      } else {
        showToast("Screenshot failed: " + error.message, "error");
      }
    }
  }

  function isRateLimited() {
    return (Date.now() - sessionState.lastScreenshotTimestampMs) < RATE_LIMIT_INTERVAL_MS;
  }

  function recordScreenshotTimestamp() {
    sessionState.lastScreenshotTimestampMs = Date.now();
  }

  function hideButtonsTemporarily() {
    var btns = [screenshotButton, nativeButton].filter(Boolean);
    btns.forEach(function(btn) { btn.classList.add("meetsnap-button--hidden"); });
    setTimeout(function() {
      btns.forEach(function(btn) { btn.classList.remove("meetsnap-button--hidden"); });
    }, BUTTON_HIDE_DURATION_MS);
  }

  function triggerRippleEffect() {
    var btns = [screenshotButton, nativeButton].filter(Boolean);
    btns.forEach(function(btn) {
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

  // ===========================================================================
  // Toast Notifications
  // ===========================================================================

  function showToast(message, level) {
    if (!toastContainer) return;
    var toast = document.createElement("div");
    toast.className = "meetsnap-toast meetsnap-toast--" + level;
    toast.textContent = message;
    toastContainer.appendChild(toast);

    toast.addEventListener("click", function() {
      navigator.clipboard.writeText(message).then(function() {
        var originalText = toast.textContent;
        toast.textContent = "Copied!";
        setTimeout(function() { if (toast.parentNode) toast.textContent = originalText; }, 1000);
      });
    });
    if (level === "error") {
      navigator.clipboard.writeText(message).catch(function() {});
    }

    requestAnimationFrame(function() { toast.classList.add("meetsnap-toast--visible"); });
    setTimeout(function() {
      toast.classList.remove("meetsnap-toast--visible");
      toast.addEventListener("transitionend", function() { toast.remove(); }, { once: true });
    }, TOAST_DISPLAY_DURATION_MS);
  }

  // ===========================================================================
  // Drag & Snap
  // ===========================================================================

  function registerDragHandlers() {
    document.addEventListener("mousedown", handleDragMouseDown);
    document.addEventListener("mousemove", handleDragMouseMove);
    document.addEventListener("mouseup", handleDragEnd);
  }

  function handleDragMouseDown(mouseEvent) {
    var target = mouseEvent.target.closest("#meetsnap-container, #meetsnap-native-button");
    if (!target) return;

    sessionState.isDragging = true;
    sessionState.dragMoved = false;
    sessionState.dragStartX = mouseEvent.clientX;
    sessionState.dragStartY = mouseEvent.clientY;

    if (target.id === "meetsnap-native-button") {
      sessionState.dragOffsetX = 24;
      sessionState.dragOffsetY = 24;
    } else {
      var rect = floatingContainer.getBoundingClientRect();
      sessionState.dragOffsetX = mouseEvent.clientX - rect.left;
      sessionState.dragOffsetY = mouseEvent.clientY - rect.top;
      floatingContainer.classList.add("meetsnap-container--dragging");
    }
  }

  function handleDragMouseMove(mouseEvent) {
    if (!sessionState.isDragging) return;

    var deltaX = Math.abs(mouseEvent.clientX - sessionState.dragStartX);
    var deltaY = Math.abs(mouseEvent.clientY - sessionState.dragStartY);

    if (!sessionState.dragMoved && (deltaX > 5 || deltaY > 5)) {
      sessionState.dragMoved = true;

      if (!floatingContainer) {
        injectFloatingUI();
        translateContainerToPointer(mouseEvent.clientX, mouseEvent.clientY);
        if (nativeButton) {
          var wrapper = nativeButton.closest(".meetsnap-native-wrapper");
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

    setTimeout(function() { sessionState.dragMoved = false; }, 50);
  }

  function translateContainerToPointer(pointerX, pointerY) {
    if (!floatingContainer) return;
    var rawX = pointerX - sessionState.dragOffsetX;
    var rawY = pointerY - sessionState.dragOffsetY;
    var clampedX = Math.max(0, Math.min(rawX, window.innerWidth  - floatingContainer.offsetWidth));
    var clampedY = Math.max(0, Math.min(rawY, window.innerHeight - floatingContainer.offsetHeight));
    floatingContainer.style.left = clampedX + "px";
    floatingContainer.style.top  = clampedY + "px";
    floatingContainer.style.right = "auto";
    floatingContainer.style.bottom = "auto";
  }

  async function snapToNearestEdgeAsync() {
    if (!floatingContainer) return;
    var rect = floatingContainer.getBoundingClientRect();
    var viewportWidth = window.innerWidth;
    var viewportHeight = window.innerHeight;
    var snappedX = rect.left;
    var snappedY = rect.top;

    if (Math.min(rect.left, viewportWidth - rect.right) < SNAP_EDGE_THRESHOLD_PX) {
      snappedX = rect.left < (viewportWidth - rect.right) ? SNAP_EDGE_MARGIN_PX : viewportWidth - floatingContainer.offsetWidth - SNAP_EDGE_MARGIN_PX;
    }
    if (Math.min(rect.top, viewportHeight - rect.bottom) < SNAP_EDGE_THRESHOLD_PX) {
      snappedY = rect.top < (viewportHeight - rect.bottom) ? SNAP_EDGE_MARGIN_PX : viewportHeight - floatingContainer.offsetHeight - SNAP_EDGE_MARGIN_PX;
    }

    floatingContainer.style.left = snappedX + "px";
    floatingContainer.style.top  = snappedY + "px";
    savePositionAsync({ x: snappedX, y: snappedY });
  }

  async function restoreButtonPositionAsync() {
    var pos = await loadPositionAsync();
    if (pos && floatingContainer) {
      floatingContainer.style.left = pos.x + "px";
      floatingContainer.style.top  = pos.y + "px";
      floatingContainer.style.right = "auto";
      floatingContainer.style.bottom = "auto";
    }
  }

  function resetButtonToDefaultPosition() {
    if (!floatingContainer) return;
    floatingContainer.style.left   = SNAP_EDGE_MARGIN_PX + "px";
    floatingContainer.style.top    = SNAP_EDGE_MARGIN_PX + "px";
    floatingContainer.style.right  = "auto";
    floatingContainer.style.bottom = "auto";
    GM_deleteValue(STORAGE_KEY_POSITION);
  }

  // ===========================================================================
  // Auto-Tiled Layout
  // ===========================================================================

  async function ensureTiledLayoutAsync() {
    var anchors = findMeetControlAnchors();
    var moreOptionsBtn = anchors.moreOptions;
    if (!moreOptionsBtn) return;
    moreOptionsBtn.click();
    await new Promise(function(r) { setTimeout(r, 250); });

    var menuItems = Array.from(document.querySelectorAll('[role="menuitem"], span'));
    var layoutBtn = menuItems.find(function(el) { return el.textContent && /change layout|layout/i.test(el.textContent); });
    if (!layoutBtn) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
      return;
    }
    layoutBtn.click();

    await new Promise(function(r) { setTimeout(r, 250); });
    var tiledOption = Array.from(document.querySelectorAll('span, div[role="radio"]')).find(function(el) { return (el.textContent || "").trim() === "Tiled"; });
    if (tiledOption) tiledOption.click();

    var closeBtn = findMeetButtonByIcon(["close"]) || document.querySelector('[aria-label="Close"], [data-tooltip="Close"]');
    if (closeBtn) closeBtn.click();
    else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
  }

  // ===========================================================================
  // Onboarding Tooltip
  // ===========================================================================

  async function showOnboardingTooltipIfFirstRunAsync() {
    var shown = await loadOnboardingShownAsync();
    if (!shown) {
      renderOnboardingTooltip();
      saveOnboardingShownAsync();
    }
  }

  function renderOnboardingTooltip() {
    if (!floatingContainer) return;
    var tooltip = document.createElement("div");
    tooltip.className = "meetsnap-tooltip";

    var strong = document.createElement("strong");
    strong.textContent = "MeetSnap ready";
    tooltip.appendChild(strong);

    var span = document.createElement("span");
    span.textContent = "Click the button or press ";
    var kbd = document.createElement("kbd");
    kbd.textContent = "Ctrl+Shift+S";
    span.appendChild(kbd);
    span.appendChild(document.createTextNode("."));
    tooltip.appendChild(span);

    var dismiss = document.createElement("button");
    dismiss.className = "meetsnap-tooltip__dismiss";
    dismiss.textContent = "\u2715";
    tooltip.appendChild(dismiss);

    floatingContainer.appendChild(tooltip);
    requestAnimationFrame(function() { tooltip.classList.add("meetsnap-tooltip--visible"); });
    dismiss.addEventListener("click", function() { dismissTooltip(tooltip); });
    setTimeout(function() { dismissTooltip(tooltip); }, ONBOARDING_AUTO_DISMISS_MS);
  }

  function dismissTooltip(tooltipElement) {
    if (!tooltipElement.parentNode) return;
    tooltipElement.classList.remove("meetsnap-tooltip--visible");
    tooltipElement.addEventListener("transitionend", function() { tooltipElement.remove(); }, { once: true });
  }

  // ===========================================================================
  // Settings Panel (replaces extension popup)
  // ===========================================================================

  function injectSettingsPanel() {
    if (document.getElementById("meetsnap-settings-btn")) return;

    var settingsBtn = document.createElement("button");
    settingsBtn.id = "meetsnap-settings-btn";
    settingsBtn.className = "meetsnap-button meetsnap-settings-btn";
    settingsBtn.setAttribute("aria-label", "MeetSnap settings");
    settingsBtn.setAttribute("title", "Settings");
    var gearSvg = createSvgIcon(18, [
      "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
    ]);
    var gearCircle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    gearCircle.setAttribute("cx", "12");
    gearCircle.setAttribute("cy", "12");
    gearCircle.setAttribute("r", "3");
    gearSvg.insertBefore(gearCircle, gearSvg.firstChild);
    settingsBtn.appendChild(gearSvg);

    settingsBtn.addEventListener("click", toggleSettingsPanel);

    if (floatingContainer) {
      floatingContainer.appendChild(settingsBtn);
    }

    createSettingsPanelElement();
  }

  function createSettingsPanelElement() {
    settingsPanel = document.createElement("div");
    settingsPanel.id = "meetsnap-settings-panel";
    settingsPanel.className = "meetsnap-settings-panel";

    var title = document.createElement("div");
    title.className = "meetsnap-settings-title";
    title.textContent = "MeetSnap Settings";
    settingsPanel.appendChild(title);

    var settingDefs = [
      { key: "autoHideEnabled",      label: "Auto-hide button",      accent: false },
      { key: "shutterSoundEnabled",  label: "Shutter sound",         accent: false },
      { key: "visualFlashEnabled",   label: "Visual flash",          accent: false },
      { key: "autoTiledEnabled",     label: "Auto tiled layout",     accent: false },
      { key: "diagnosticEnabled",    label: "Send Diagnostic Data",  accent: true  }
    ];
    settingDefs.forEach(function(def) {
      var label = document.createElement("label");
      label.className = "meetsnap-settings-item" + (def.accent ? " meetsnap-settings-item--accent" : "");
      var span = document.createElement("span");
      span.textContent = def.label;
      label.appendChild(span);
      var input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.setting = def.key;
      label.appendChild(input);
      settingsPanel.appendChild(label);
    });

    var footer = document.createElement("div");
    footer.className = "meetsnap-settings-footer";
    var countDiv = document.createElement("div");
    countDiv.textContent = "Screenshots this session: ";
    var countStrong = document.createElement("strong");
    countStrong.id = "meetsnap-settings-count";
    countStrong.textContent = "0";
    countDiv.appendChild(countStrong);
    footer.appendChild(countDiv);
    var resetBtn = document.createElement("button");
    resetBtn.id = "meetsnap-reset-position";
    resetBtn.className = "meetsnap-settings-reset";
    resetBtn.textContent = "Reset button position";
    footer.appendChild(resetBtn);
    settingsPanel.appendChild(footer);

    document.body.appendChild(settingsPanel);

    settingsPanel.querySelectorAll("[data-setting]").forEach(function(el) {
      el.addEventListener("change", function() {
        currentSettings[el.dataset.setting] = el.checked;
        persistSettingsAsync();
        updateSettingsPanel();
      });
    });

    resetBtn.addEventListener("click", function() {
      resetButtonToDefaultPosition();
      showToast("Button position reset", "success");
    });

    updateSettingsPanel();
  }

  function updateSettingsPanel() {
    if (!settingsPanel) return;
    settingsPanel.querySelectorAll("[data-setting]").forEach(function(el) {
      el.checked = currentSettings[el.dataset.setting];
    });
    var countEl = settingsPanel.querySelector("#meetsnap-settings-count");
    if (countEl) countEl.textContent = sessionState.screenshotCount;
  }

  function toggleSettingsPanel() {
    settingsOpen = !settingsOpen;
    if (settingsOpen) {
      updateSettingsPanel();
      settingsPanel.classList.add("meetsnap-settings-panel--visible");
    } else {
      settingsPanel.classList.remove("meetsnap-settings-panel--visible");
    }
  }

  // ===========================================================================
  // Keyboard Shortcut (Ctrl+Shift+S)
  // ===========================================================================

  function registerKeyboardShortcut() {
    document.addEventListener("keydown", function(e) {
      if (e.ctrlKey && e.shiftKey && e.key === "S") {
        e.preventDefault();
        if (!isRateLimited()) {
          triggerScreenshotAsync();
        }
      }
    });
  }

  // ===========================================================================
  // Styles (injected via GM_addStyle)
  // ===========================================================================

  function injectStyles() {
    GM_addStyle(
      `#meetsnap-container {
        position: fixed !important;
        left: 20px !important;
        top: 20px !important;
        z-index: 2147483647 !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: flex-start !important;
        gap: 8px !important;
        visibility: visible !important;
        opacity: 1 !important;
        pointer-events: auto !important;
        user-select: none !important;
        touch-action: none !important;
        -webkit-user-select: none !important;
      }
      #meetsnap-container.meetsnap-container--dragging { cursor: grabbing !important; }
      .meetsnap-button {
        position: relative !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        width: 48px !important;
        height: 48px !important;
        padding: 0 !important;
        border: 1px solid rgba(0, 229, 255, 0.2) !important;
        border-radius: 50% !important;
        background: rgba(13, 17, 23, 0.88) !important;
        color: #00e5ff !important;
        cursor: pointer !important;
        box-shadow: 0 0 0 1px rgba(0, 229, 255, 0.08), 0 4px 20px rgba(0, 0, 0, 0.55) !important;
        backdrop-filter: blur(14px) !important;
        -webkit-backdrop-filter: blur(14px) !important;
        transition: opacity 0.35s ease, transform 0.16s ease, box-shadow 0.16s ease, background 0.16s ease, border-color 0.16s ease !important;
        overflow: hidden !important;
        visibility: visible !important;
        opacity: 1 !important;
      }
      .meetsnap-button:hover {
        background: rgba(0, 229, 255, 0.12) !important;
        border-color: rgba(0, 229, 255, 0.55) !important;
        box-shadow: 0 0 0 1px rgba(0, 229, 255, 0.25), 0 6px 28px rgba(0, 229, 255, 0.18), 0 2px 8px rgba(0, 0, 0, 0.4) !important;
        transform: scale(1.07) !important;
      }
      .meetsnap-button:focus-visible { outline: 2px solid #00e5ff !important; outline-offset: 3px !important; }
      .meetsnap-button:active { transform: scale(0.93) !important; background: rgba(0, 229, 255, 0.08) !important; }
      .meetsnap-button--hidden { opacity: 0 !important; pointer-events: none !important; transform: scale(0.88) !important; }
      .meetsnap-button--ripple::after {
        content: "" !important; position: absolute !important; inset: 0 !important; border-radius: 50% !important;
        background: rgba(0, 229, 255, 0.3) !important;
        animation: meetsnap-ripple 0.5s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards !important;
      }
      @keyframes meetsnap-ripple { from { transform: scale(0.5); opacity: 1; } to { transform: scale(2.4); opacity: 0; } }
      .meetsnap-native-wrapper { display: inline-flex !important; align-items: center !important; justify-content: center !important; margin: 0 4px !important; vertical-align: middle !important; }
      .meetsnap-button--native { width: 40px !important; height: 40px !important; background: #3c4043 !important; border: 1px solid rgba(255, 255, 255, 0.1) !important; box-shadow: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; color: #e8eaed !important; }
      .meetsnap-button--native:hover { background: #434649 !important; border-color: rgba(0, 229, 255, 0.4) !important; color: #00e5ff !important; transform: none !important; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3) !important; }
      .meetsnap-button--native svg { width: 20px !important; height: 20px !important; }
      #meetsnap-flash { position: fixed !important; inset: 0 !important; z-index: 2147483646 !important; background: #f8fafc !important; opacity: 0 !important; pointer-events: none !important; }
      #meetsnap-flash.meetsnap-flash--active { animation: meetsnap-screen-flash 0.42s ease-out forwards !important; }
      @keyframes meetsnap-screen-flash { 0% { opacity: 0.75; } 100% { opacity: 0; } }
      #meetsnap-toast-container { position: fixed !important; bottom: 80px !important; right: 20px !important; z-index: 2147483647 !important; display: flex !important; flex-direction: column !important; gap: 8px !important; pointer-events: none !important; }
      .meetsnap-toast {
        padding: 10px 14px !important; border-radius: 10px !important; border-left: 3px solid transparent !important;
        font-family: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif !important; font-size: 11.5px !important; font-weight: 500 !important;
        letter-spacing: 0.015em !important; line-height: 1.45 !important; color: #cdd6e0 !important;
        background: rgba(13, 17, 23, 0.94) !important; backdrop-filter: blur(14px) !important; -webkit-backdrop-filter: blur(14px) !important;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.55) !important; max-width: 290px !important; word-break: break-word !important;
        transform: translateX(110%) scale(0.96) !important; opacity: 0 !important;
        transition: transform 0.28s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.28s ease, background 0.16s ease !important;
        pointer-events: auto !important; cursor: pointer !important;
      }
      .meetsnap-toast:hover { background: rgba(22, 27, 34, 0.98) !important; color: #fff !important; }
      .meetsnap-toast--visible { transform: translateX(0) scale(1) !important; opacity: 1 !important; }
      .meetsnap-toast--success { border-left-color: #00e5ff !important; }
      .meetsnap-toast--warning { border-left-color: #f5a623 !important; }
      .meetsnap-toast--error { border-left-color: #ff4d6d !important; }
      .meetsnap-tooltip {
        position: absolute !important; top: calc(100% + 14px) !important; left: 0 !important; width: 230px !important;
        padding: 14px 14px 12px !important; border-radius: 12px !important;
        border: 1px solid rgba(0, 229, 255, 0.18) !important; background: rgba(13, 17, 23, 0.96) !important;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.55) !important;
        backdrop-filter: blur(14px) !important; -webkit-backdrop-filter: blur(14px) !important;
        font-family: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif !important; font-size: 11px !important; line-height: 1.55 !important; color: #8fa3b1 !important;
        opacity: 0 !important; transform: translateY(-10px) !important;
        transition: opacity 0.24s ease, transform 0.24s ease !important;
      }
      .meetsnap-tooltip--visible { opacity: 1 !important; transform: translateY(0) !important; }
      .meetsnap-tooltip strong { display: block !important; font-size: 12px !important; color: #00e5ff !important; margin-bottom: 5px !important; }
      .meetsnap-tooltip span { display: block !important; margin-bottom: 10px !important; }
      .meetsnap-tooltip kbd { display: inline-block !important; padding: 1px 5px !important; border-radius: 4px !important; border: 1px solid rgba(255, 255, 255, 0.12) !important; background: rgba(255, 255, 255, 0.06) !important; font-family: inherit !important; font-size: 10px !important; color: #b0c4ce !important; }
      .meetsnap-tooltip__dismiss { position: absolute !important; top: 9px !important; right: 9px !important; background: none !important; border: none !important; color: #4a6070 !important; font-size: 11px !important; cursor: pointer !important; padding: 2px 5px !important; border-radius: 4px !important; line-height: 1 !important; }
      .meetsnap-tooltip__dismiss:hover { color: #00e5ff !important; background: rgba(0, 229, 255, 0.08) !important; }
      .meetsnap-tooltip::after { content: "" !important; position: absolute !important; top: -7px !important; left: 17px !important; width: 12px !important; height: 12px !important; background: rgba(13, 17, 23, 0.96) !important; border-left: 1px solid rgba(0, 229, 255, 0.18) !important; border-top: 1px solid rgba(0, 229, 255, 0.18) !important; transform: rotate(45deg) !important; }
      .meetsnap-settings-btn { width: 36px !important; height: 36px !important; }
      .meetsnap-settings-panel {
        position: fixed !important; bottom: 80px !important; left: 20px !important; z-index: 2147483647 !important;
        width: 260px !important; padding: 16px !important; border-radius: 12px !important;
        border: 1px solid rgba(0, 229, 255, 0.18) !important; background: rgba(13, 17, 23, 0.96) !important;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.55) !important;
        backdrop-filter: blur(14px) !important; -webkit-backdrop-filter: blur(14px) !important;
        font-family: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif !important; font-size: 12px !important; color: #cdd6e0 !important;
        opacity: 0 !important; transform: translateY(10px) !important; pointer-events: none !important;
        transition: opacity 0.2s ease, transform 0.2s ease !important;
      }
      .meetsnap-settings-panel--visible { opacity: 1 !important; transform: translateY(0) !important; pointer-events: auto !important; }
      .meetsnap-settings-title { font-size: 13px !important; font-weight: 600 !important; color: #00e5ff !important; margin-bottom: 12px !important; }
      .meetsnap-settings-item { display: flex !important; align-items: center !important; justify-content: space-between !important; padding: 6px 8px !important; border-radius: 6px !important; cursor: pointer !important; transition: background 0.15s ease !important; }
      .meetsnap-settings-item:hover { background: rgba(255, 255, 255, 0.03) !important; }
      .meetsnap-settings-item--accent span { color: #00e5ff !important; }
      .meetsnap-settings-footer { margin-top: 12px !important; padding-top: 10px !important; border-top: 1px solid rgba(255, 255, 255, 0.06) !important; }
      .meetsnap-settings-reset { background: none !important; border: none !important; color: #8fa3b1 !important; font-size: 11px !important; cursor: pointer !important; text-decoration: underline !important; margin-top: 6px !important; font-family: inherit !important; }
      .meetsnap-settings-reset:hover { color: #00e5ff !important; }
      @media (prefers-reduced-motion: reduce) {
        .meetsnap-button, .meetsnap-toast, .meetsnap-tooltip, #meetsnap-flash { animation: none !important; transition: opacity 0.12s ease !important; }
        .meetsnap-button--ripple::after { display: none !important; }
        .meetsnap-button--hidden { transform: none !important; }
      }
    `);
  }

  // ===========================================================================
  // Main Initialization
  // ===========================================================================

  async function initializeMeetSnapAsync() {
    console.log("MeetSnap: Starting initialization...");

    await loadSettingsAsync();
    injectStyles();

    var performInjection = function() {
      if (!document.body || sessionState.isInitialized) return false;

      try {
        injectFlashOverlay();
        injectToastContainer();

        injectFloatingUI();
        injectIntoMeetUI();
        injectSettingsPanel();

        sessionState.isInitialized = true;
        console.log("MeetSnap: UI successfully initialized.");
        return true;
      } catch (e) {
        console.error("MeetSnap: Injection error:", e);
        return false;
      }
    };

    if (!performInjection()) {
      var observer = new MutationObserver(function() {
        if (!document.getElementById("meetsnap-container")) {
          injectFloatingUI();
        }
        if (!document.getElementById("meetsnap-native-button")) {
          injectIntoMeetUI();
        }
        if (!sessionState.isInitialized) {
          if (performInjection()) observer.disconnect();
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });

      var pollInterval = setInterval(function() {
        if (!document.getElementById("meetsnap-container")) {
          injectFloatingUI();
        }
        if (!document.getElementById("meetsnap-native-button")) {
          injectIntoMeetUI();
        }
        if (performInjection()) clearInterval(pollInterval);
      }, 1000);

      setTimeout(function() { clearInterval(pollInterval); }, 15000);
    }

    registerDragHandlers();
    registerKeyboardShortcut();
    showOnboardingTooltipIfFirstRunAsync();
  }

  initializeMeetSnapAsync();
})();
