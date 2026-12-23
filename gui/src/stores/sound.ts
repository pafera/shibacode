import { getSoundSettings } from "../bridge/commands";
import { create } from "zustand";
import type { SoundId } from "../lib/sound";

// Sound preferences, mirroring the TUI's sound_enabled/sound_volume
// (`/sound`), kept in localStorage instead of
// config.toml since the GUI is a webview. Default ON/80, diverging from the
// TUI's default-OFF: the GUI is a deliberate desktop app, so cues work out of
// the box; header toggle / `/sound off` mutes and persists the choice.
const LS_ENABLED = "shibacode.sound.enabled";
const LS_VOLUME = "shibacode.sound.volume";

function loadEnabled(): boolean {
  try {
    const v = localStorage.getItem(LS_ENABLED);
    return v === null ? true : v === "1";
  } catch {
    return true;
  }
}

function loadVolume(): number {
  try {
    const v = localStorage.getItem(LS_VOLUME);
    if (v === null) return 80;
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 80;
  } catch {
    return 80;
  }
}

export interface SoundState {
  enabled: boolean;
  volume: number; // 0..=100, applied as volume/100 to each audio element
  setEnabled(b: boolean): void;
  toggle(): void;
  setVolume(v: number): void;
  setEnabledFromVolume(v: number): void;
  customPaths: Record<SoundId, string | null>; // null = use the bundled MP3
  setCustomPath(id: SoundId, path: string | null): void;
  loadCustomPaths(cwd: string): Promise<void>;
  // Why the webview cannot play cues (Linux without a GStreamer audio sink —
  // see `webview_audio_problem`), set the first time a cue is skipped for it;
  // App shows it once as a dismissable notice. null = no known problem.
  audioProblem: string | null;
  setAudioProblem(problem: string | null): void;
}

export const useSoundStore = create<SoundState>((set, get) => ({
  enabled: loadEnabled(),
  volume: loadVolume(),
  customPaths: {} as Record<SoundId, string | null>,
  audioProblem: null,
  setAudioProblem: (problem) => set({ audioProblem: problem }),
  setEnabled: (b) => {
    try {
      localStorage.setItem(LS_ENABLED, b ? "1" : "0");
    } catch {
      /* private mode / disabled storage — keep the in-memory value */
    }
    set({ enabled: b });
  },
  toggle: () => get().setEnabled(!get().enabled),
  setVolume: (v) => {
    const clamped = Math.min(100, Math.max(0, Math.round(v)));
    try {
      localStorage.setItem(LS_VOLUME, String(clamped));
    } catch {
      /* ignore */
    }
    set({ volume: clamped });
  },
  setEnabledFromVolume: (v) => {
    const enabled = v > 0;
    const clamped = Math.min(100, Math.max(0, Math.round(v)));
    try {
      localStorage.setItem(LS_ENABLED, enabled ? "1" : "0");
      localStorage.setItem(LS_VOLUME, String(clamped));
    } catch {
      /* ignore */
    }
    set({ enabled, volume: clamped });
  },

  loadCustomPaths: async (cwd) => {
    try {
      const paths = await getSoundSettings(cwd);
      const map: Record<string, string | null> = {};
      const allIds: SoundId[] = [
        "submit",
        "engage",
        "start_transmission",
        "end_transmission",
        "error",
        "input_failed",
        "llm_failed",
      ];
      for (const id of allIds) {
        map[id] = paths[id] ?? null;
      }
      set({ customPaths: map as Record<SoundId, string | null> });
    } catch {
      /* ignore */
    }
  },

  setCustomPath: (id, path) => {
    set((s) => ({ customPaths: { ...s.customPaths, [id]: path } }));
  },
}));
