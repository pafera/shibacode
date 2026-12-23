import { useEffect, useRef, useState } from "react";
import { cancelVoice, newSession, openSession, startVoice, submitVoice } from "../bridge/commands";
import { useUiStore } from "../stores/ui";
import type { Tab } from "../types";
import type { LiveStateWithActions } from "../hooks/useAgentStream";

export interface UseVoiceRecordingParams {
  sessionId: string | null;
  setSessionId: (id: string | null) => void;
  sessionPath: string | undefined;
  cwd: string;
  tab: Tab;
  live: LiveStateWithActions;
  handleSend: (text: string) => void;
  // Shared ref guarding concurrent session-open across voice/send/hands-free/slash paths.
  openingRef: React.MutableRefObject<boolean>;
}

export function useVoiceRecording({
  sessionId,
  setSessionId,
  sessionPath,
  cwd,
  tab,
  live,
  handleSend,
  openingRef,
}: UseVoiceRecordingParams) {
  const [recording, setRecording] = useState(false);

  async function handleVoiceStart() {
    setRecording(true);
    try {
      let id = sessionId;
      if (!id) {
        if (openingRef.current) return;
        openingRef.current = true;
        id = sessionPath
          ? await openSession(sessionPath)
          : await newSession(cwd);
        live.bindSession(id);
        setSessionId(id);
        useUiStore.getState().setTabSessionId(tab.id, id);
      }
      await startVoice(id);
    } catch (err) {
      console.error("start_voice failed:", err);
      setRecording(false);
    }
  }

  function handleVoiceStop() {
    if (sessionId) submitVoice(sessionId).catch((e) => console.error("submit_voice failed:", e));
  }

  function handleVoiceCancel() {
    setRecording(false);
    if (sessionId) cancelVoice(sessionId).catch((e) => console.error("cancel_voice failed:", e));
  }

  // Finished transcription edge-triggers here: end recording UI; `submit`
  // sends as a message, `insert` routes via `injectedText` (one path per tick).
  useEffect(() => {
    if (live.voiceResultTick === 0) return;
    setRecording(false);
    if (live.voiceResult?.submit) {
      handleSend(live.voiceResult.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.voiceResultTick]);

  // The start answered with an offer or a refusal instead of a capture: nothing is recording.
  useEffect(() => {
    const phase = live.voiceDownload?.phase;
    if (phase === "offer" || phase === "unsupported") setRecording(false);
  }, [live.voiceDownload]);

  return {
    recording,
    handleVoiceStart,
    handleVoiceStop,
    handleVoiceCancel,
  };
}
