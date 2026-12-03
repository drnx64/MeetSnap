// =============================================================================
// MeetSnap — Offscreen Script
// Handles synthetic audio playback to avoid CSP restrictions on Meet.
// Also provides deterministic font loading for any offscreen canvas work.
// =============================================================================

const OFFSCREEN_FONT_SPECS = Object.freeze([
  { family: "Anton SC", path: "assets/fonts/anton-sc-latin-400-normal.woff2", weight: "400", style: "normal" },
  { family: "Inter", path: "assets/fonts/inter-latin-wght-normal.woff2", weight: "100 900", style: "normal" }
]);

let fontsLoadedPromise = null;

/**
 * Loads Anton SC and Inter once per offscreen document lifetime. Resets the
 * cached promise on failure so subsequent calls retry.
 * @returns {Promise<void>}
 */
function ensureFontsLoaded() {
  if (fontsLoadedPromise) return fontsLoadedPromise;

  fontsLoadedPromise = (async () => {
    try {
      const faces = await Promise.all(OFFSCREEN_FONT_SPECS.map(async (spec) => {
        const url = chrome.runtime.getURL(spec.path);
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Font fetch failed (${response.status}) for ${spec.path}`);
        const buffer = await response.arrayBuffer();
        const face = new FontFace(spec.family, buffer, { weight: spec.weight, style: spec.style });
        await face.load();
        return face;
      }));

      for (const face of faces) {
        const alreadyAdded = Array.from(document.fonts.values()).some((f) => f.family === face.family && f.weight === face.weight && f.style === face.style);
        if (!alreadyAdded) document.fonts.add(face);
      }

      await document.fonts.ready;

      const antonOk = document.fonts.check('16px "Anton SC"');
      const interOk = document.fonts.check('16px "Inter"');
      if (!antonOk || !interOk) {
        throw new Error(`Offscreen font verification failed (Anton SC=${antonOk}, Inter=${interOk})`);
      }
    } catch (error) {
      fontsLoadedPromise = null;
      throw new Error(`[MeetSnap offscreen] ensureFontsLoaded failed: ${error && error.message ? error.message : error}`);
    }
  })();

  return fontsLoadedPromise;
}

// Warm fonts on document load; failure is logged and retried on demand.
ensureFontsLoaded().catch((error) => console.warn("[MeetSnap offscreen] Font warmup failed:", error));

chrome.runtime.onMessage.addListener((message) => {
  if (message.action === "playShutterSound") {
    playBeep();
  }
  if (message.action === "ensureFontsLoaded") {
    ensureFontsLoaded()
      .then(() => chrome.runtime.sendMessage({ action: "offscreenFontsReady", ok: true }).catch(() => {}))
      .catch((error) => {
        console.warn("[MeetSnap offscreen] ensureFontsLoaded message failed:", error);
        chrome.runtime.sendMessage({ action: "offscreenFontsReady", ok: false, error: String(error && error.message || error) }).catch(() => {});
      });
  }
});

/**
 * Plays a clean camera-like beep using Web Audio API.
 *
 * Offscreen documents get no user activation, so the AudioContext starts
 * suspended — without resume() the scheduled notes never sound and the
 * whole beep is silently dropped.
 */
function playBeep() {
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

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    setTimeout(() => { try { ctx.close(); } catch (e) {} }, 600);
  } catch (e) {
    console.warn("Audio failed", e);
  }
}
