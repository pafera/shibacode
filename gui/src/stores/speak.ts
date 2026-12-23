import { create } from "zustand";
import { getSpeakEnabled, saveSpeakEnabled } from "../bridge/commands";

interface SpeakState {
  speakEnabled: boolean;
  loaded: boolean;
  load: (cwd: string) => Promise<void>;
  setSpeakEnabled: (cwd: string, enabled: boolean) => Promise<void>;
}

export const useSpeakStore = create<SpeakState>((set) => ({
  speakEnabled: false,
  loaded: false,
  load: async (cwd: string) => {
    try {
      const enabled = await getSpeakEnabled(cwd);
      set({ speakEnabled: enabled, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  setSpeakEnabled: async (cwd: string, enabled: boolean) => {
    try {
      await saveSpeakEnabled(cwd, enabled);
      set({ speakEnabled: enabled });
    } catch (e) {
      console.error("Failed to save speak enabled:", e);
    }
  },
}));
