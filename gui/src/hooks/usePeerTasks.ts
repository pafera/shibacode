import { useEffect, useRef, type MutableRefObject } from "react";

import { isTurnActive, startPeerTask } from "../bridge/commands";

/**
 * Start another session's accepted task when this one is idle, so that whatever the user
 * queued here runs first. The host repeats an offer that was not taken.
 */
export function usePeerTasks(
  sessionId: string | null,
  idle: boolean,
  turnActive: boolean,
  turnEnded: number,
  offer: { task: number } | null,
  gone: { task: number } | null,
  // When something was last sent from here; 0 after Stop.
  lastSend: MutableRefObject<number>,
  setBusy: (busy: boolean) => void,
) {
  const seen = useRef<{ task: number } | null>(null);
  // The start whose turn this page waits for. Only while it holds may an answer to it change `busy`.
  const asked = useRef<{ task: number; at: number } | null>(null);
  const holds = (a: { at: number } | null) =>
    a !== null && a === asked.current && (lastSend.current === a.at || lastSend.current === 0);

  // Before the start below, which may be in the same pass.
  useEffect(() => { asked.current = null; }, [sessionId, turnEnded]);
  useEffect(() => { if (turnActive) asked.current = null; }, [turnActive]);

  useEffect(() => {
    if (!sessionId || !idle || !offer || seen.current === offer) return;
    seen.current = offer;
    const ask = { task: offer.task, at: Date.now() };
    asked.current = ask;
    lastSend.current = ask.at;
    setBusy(true);
    const release = (busy: boolean) => {
      if (!holds(ask)) return;
      asked.current = null;
      setBusy(busy);
    };
    startPeerTask(sessionId, offer.task).then(async (started) => {
      // Refused perhaps because a turn runs that this page has not noticed.
      if (!started) release(await isTurnActive(sessionId));
    }).catch((err) => {
      console.error("start_peer_task failed:", err);
      release(false);
    });
    // `holds` reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, idle, offer, lastSend, setBusy]);

  useEffect(() => {
    if (!gone || asked.current?.task !== gone.task || !holds(asked.current)) return;
    asked.current = null;
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone, setBusy]);
}
