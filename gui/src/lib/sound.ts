import { readSoundFile, webviewAudioProblem } from "../bridge/commands";
import type { WireEvent } from "../types";
import { useSoundStore } from "../stores/sound";
import submitUrl from "../assets/sounds/submit.mp3";
import engageUrl from "../assets/sounds/engage.mp3";
import startTxUrl from "../assets/sounds/start.transmission.mp3";
import endTxUrl from "../assets/sounds/end.transmission.mp3";
import errorUrl from "../assets/sounds/error.mp3";
import inputFailedUrl from "../assets/sounds/input.failed.mp3";
import llmFailedUrl from "../assets/sounds/llm.failed.mp3";

// GUI audio cues, the same set as the TUI's. Vite
// bundles the mp3s as hashed assets; the webview plays them, no native
// rodio/cpal dependency.
export type SoundId =
  | "submit"
  | "engage"
  | "start_transmission"
  | "end_transmission"
  | "error"
  | "input_failed"
  | "llm_failed";

const URLS: Record<SoundId, string> = {
  submit: submitUrl,
  engage: engageUrl,
  start_transmission: startTxUrl,
  end_transmission: endTxUrl,
  error: errorUrl,
  input_failed: inputFailedUrl,
  llm_failed: llmFailedUrl,
};

// One reusable <audio> element per cue (replay just rewinds to 0; distinct
// cues use distinct elements so engage+start_transmission layer cleanly).
// Cached alongside its custom path so a changed path recreates the element.
const elements: Partial<Record<SoundId, HTMLAudioElement>> = {};
const elementPaths: Partial<Record<SoundId, string | null>> = {};

// Asked once per run: on Linux, WebKitGTK SIGABRTs its whole web process when
// it plays audio with no GStreamer `autoaudiosink` installed, and nothing in
// JS can catch that — the window just goes white. A failed ask falls back to
// playing, which is what every platform without the problem gets anyway.
let audioProblem: Promise<string | null> | null = null;
export function checkWebviewAudio(): Promise<string | null> {
  audioProblem ??= webviewAudioProblem()
    .then((p) => p ?? null)
    .catch(() => null);
  return audioProblem;
}

// Test seam: forget the cached answer and the cached elements.
export function resetSoundForTests(): void {
  audioProblem = null;
  for (const id of Object.keys(elements) as SoundId[]) {
    delete elements[id];
    delete elementPaths[id];
  }
}

// Play one cue, gated by the user's sound preference. Best-effort and silent
// on failure (missing device, no autoplay gesture yet).
export async function playSound(id: SoundId): Promise<void> {
  const { enabled, volume, customPaths } = useSoundStore.getState();
  if (!enabled || volume <= 0) return;
  const problem = await checkWebviewAudio();
  if (problem) {
    useSoundStore.getState().setAudioProblem(problem);
    return;
  }
  try {
    const customPath = customPaths[id] ?? null;
    let el = elements[id];
    if (el && elementPaths[id] !== customPath) {
      delete elements[id];
      delete elementPaths[id];
      el = undefined;
    }
    if (!el) {
      if (customPath) {
        const dataUrl = await readSoundFile(customPath);
        el = new Audio(dataUrl);
      } else {
        el = new Audio(URLS[id]);
      }
      elements[id] = el;
      elementPaths[id] = customPath;
    }
    el.volume = volume / 100;
    el.currentTime = 0;
    void el.play()?.catch(() => {});
  } catch {
    /* audio unavailable — best-effort */
  }
}

export type TurnPhase = "idle" | "engaged" | "transmitting" | "done";

// At most one cue per event —
// first tool call -> engage, first token -> start_transmission, turn_done ->
// end_transmission, errors override with llm_failed/input_failed. Adaptation:
// the GUI has no external Idle reset on submit, so `done` also acts as a
// turn-start state (first token/tool after a finished turn opens the next).
// Keep in sync with the TUI's cue logic.
export function decideSound(prev: TurnPhase, ev: WireEvent): [TurnPhase, SoundId | null] {
  switch (ev.kind) {
    case "error":
    case "turn_panicked":
      return ["done", "llm_failed"];
    case "api_key_required":
      return ["done", "input_failed"];
    case "turn_done":
      // Suppress if an error already advanced us to `done` (no double chime).
      return prev === "done" ? ["done", null] : ["done", "end_transmission"];
    case "tool_call":
      return prev === "idle" || prev === "done" ? ["engaged", "engage"] : [prev, null];
    case "token":
      return prev === "transmitting" ? [prev, null] : ["transmitting", "start_transmission"];
    default:
      return [prev, null];
  }
}
