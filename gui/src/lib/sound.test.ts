import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { playSound, resetSoundForTests } from "./sound";
import { useSoundStore } from "../stores/sound";

describe("playSound", () => {
  const play = vi.fn(() => Promise.resolve());

  beforeEach(() => {
    resetSoundForTests();
    invoke.mockReset();
    play.mockClear();
    vi.stubGlobal(
      "Audio",
      vi.fn(function (this: Record<string, unknown>) {
        this.play = play;
      }),
    );
    useSoundStore.setState({ enabled: true, volume: 80, audioProblem: null, customPaths: {} as never });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The crash this gate exists for: WebKitGTK without a GStreamer audio sink
  // aborts its web process on `play()`, uncatchably, leaving a white window.
  it("never touches <audio> when the host reports an audio problem", async () => {
    invoke.mockImplementation((cmd: string) =>
      cmd === "webview_audio_problem" ? Promise.resolve("no autoaudiosink") : Promise.resolve(),
    );
    await playSound("submit");
    await playSound("engage");
    expect(globalThis.Audio).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
    expect(useSoundStore.getState().audioProblem).toBe("no autoaudiosink");
    // Asked once per run, not once per cue.
    expect(invoke.mock.calls.filter(([c]) => c === "webview_audio_problem")).toHaveLength(1);
  });

  it("plays when the host reports no problem", async () => {
    invoke.mockImplementation(() => Promise.resolve(null));
    await playSound("submit");
    expect(play).toHaveBeenCalledTimes(1);
    expect(useSoundStore.getState().audioProblem).toBeNull();
  });

  // A failed probe must not silence a platform that has no problem at all.
  it("plays when the probe itself fails", async () => {
    invoke.mockImplementation((cmd: string) =>
      cmd === "webview_audio_problem" ? Promise.reject(new Error("ipc down")) : Promise.resolve(),
    );
    await playSound("submit");
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("does not probe while sound is off", async () => {
    useSoundStore.setState({ enabled: false });
    await playSound("submit");
    expect(invoke).not.toHaveBeenCalled();
  });
});
