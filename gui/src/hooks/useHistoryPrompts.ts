import { useState, useEffect, useCallback } from "react";
import type { UserPromptEntry } from "../types";
import { getPrompts, subscribe } from "./promptHistoryStore";

export function useHistoryPrompts(cwd: string | undefined) {
  const [allPrompts, setAllPrompts] = useState<UserPromptEntry[]>([]);

  // Stay in step with the Composer's cycle: both read the same cached list,
  // so a just-submitted prompt is searchable without a second backend walk.
  useEffect(() => {
    if (!cwd) return;
    return subscribe(cwd, setAllPrompts);
  }, [cwd]);

  const fetchPrompts = useCallback(async () => {
    if (!cwd) return;
    try {
      setAllPrompts(await getPrompts(cwd));
    } catch (err) {
      console.error("list_user_prompts failed:", err);
    }
  }, [cwd]);

  const filterPrompts = useCallback(
    (query: string): UserPromptEntry[] => {
      if (!query.trim()) return allPrompts;
      const lower = query.toLowerCase();
      return allPrompts.filter((p) => p.text.toLowerCase().includes(lower));
    },
    [allPrompts],
  );

  return { allPrompts, fetchPrompts, filterPrompts };
}
