import "@testing-library/jest-dom/vitest";

// jsdom doesn't implement HTMLMediaElement.play(); it logs a noisy "Not
// implemented" to the virtual console whenever an audio cue fires during a hook
// test. Stub it to a no-op resolved promise so the sound feedback (lib/sound.ts)
// stays silent and side-effect-free under test.
if (typeof window !== "undefined" && window.HTMLMediaElement) {
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.HTMLMediaElement.prototype.pause = () => {};
}

// jsdom doesn't implement ResizeObserver, which ConversationPane uses to drive
// auto-scroll. Provide an inert stub so components that construct one mount
// cleanly under test (the callback never fires in jsdom — there's no layout).
if (typeof globalThis !== "undefined" && !("ResizeObserver" in globalThis)) {
  (globalThis as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
