import { useEffect, useState } from "react";
import { hangHeartbeat, takeHangReport } from "../bridge/commands";

// Well under the core's 45s stall threshold, so ~9 beats/window and one
// dropped tick (GC pause, heavy render) is never mistaken for a hang.
const BEAT_MS = 5000;

// Drives the backend hang watchdog from the webview (not a backend timer) so a
// landed beat proves the whole webview->IPC->main-thread chain is scheduling;
// a runtime-internal heartbeat can't see its own runtime wedge.
// Returns the previous run's report (collected once, so a remount won't
// re-announce a hang already dismissed), or null.
export function useHangWatch(): string | null {
  const [report, setReport] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    takeHangReport()
      .then((summary) => {
        if (!cancelled && summary) setReport(summary);
      })
      .catch((err) => console.error("take_hang_report failed:", err));

    // A failed beat must stay silent rather than log once per interval — the
    // backend already records the stall, and a console flooded by the symptom
    // hides the cause.
    const beat = () => {
      hangHeartbeat().catch(() => {});
    };
    beat();
    const timer = window.setInterval(beat, BEAT_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return report;
}
