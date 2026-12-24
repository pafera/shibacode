import { useState, useEffect, useCallback, useRef } from "react";
import { saveUserPromptDelta } from "../bridge/commands";
import { appendPrompt, getPrompts, subscribe, withoutCode } from "./promptHistoryStore";

// Cycle through all user prompts in the project via ArrowUp/Down in the
// Composer. navigateUp saves the draft on first call, returns the next older
// prompt or null at the oldest. navigateDown returns the next newer prompt,
// restoring the draft past the newest, or null at the draft position. reset
// returns to the draft position (call after submit).
export function usePromptHistoryCycle(cwd: string | undefined) {
  const [prompts, setPrompts] = useState<string[]>([]);
  const [index, setIndex] = useState(-1); // -1 = draft position
  const draftRef = useRef("");

  // Fetch all user prompts when cwd changes. Shared with the history search
  // modal via the store — the backend walk behind this costs ~1s on a large
  // project, and both hooks used to pay for it separately.
  useEffect(() => {
    if (!cwd) return;
    const unsubscribe = subscribe(cwd, (entries) => setPrompts(entries.map((e) => e.text)));
    getPrompts(cwd)
      .then((entries) => setPrompts(entries.map((e) => e.text)))
      .catch((err) => console.error("list_user_prompts failed:", err));
    // Reset navigation state on cwd change.
    setIndex(-1);
    draftRef.current = "";
    return unsubscribe;
  }, [cwd]);

  const navigateUp = useCallback(
    (currentText: string): string | null => {
      if (index === -1) {
        draftRef.current = currentText;
      }
      if (index < prompts.length - 1) {
        const newIndex = index + 1;
        setIndex(newIndex);
        return prompts[newIndex];
      }
      return null;
    },
    [index, prompts],
  );

  const navigateDown = useCallback((): string | null => {
    if (index > -1) {
      const newIndex = index - 1;
      setIndex(newIndex);
      if (newIndex === -1) {
        return draftRef.current;
      }
      return prompts[newIndex];
    }
    return null;
  }, [index, prompts]);

  const reset = useCallback(() => {
    setIndex(-1);
    draftRef.current = "";
  }, []);

  // Persist via Tauri and prepend to local history (optimistic: prepends even
  // if the backend write fails).
  const submitPrompt = useCallback(
    async (typed: string) => {
      if (!cwd) return;
      const text = withoutCode(typed);
      try {
        await saveUserPromptDelta(cwd, text);
      } catch (err) {
        console.error("save_user_prompt_delta failed:", err);
      }
      // Into the shared store, so the history modal sees it too.
      appendPrompt(cwd, {
        text,
        session_id: "",
        session_path: "",
        session_preview: null,
        updated_unix: Math.floor(Date.now() / 1000),
      });
      setPrompts((prev) => (prev[0] === text ? prev : [text, ...prev]));
      setIndex(-1);
      draftRef.current = "";
    },
    [cwd],
  );

  return { navigateUp, navigateDown, reset, submitPrompt };
}
