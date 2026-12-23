import { useEffect, useState } from "react";
import { listBackgroundJobs } from "../bridge/commands";
import type { BackgroundJobDto } from "../types";
import { pollInterval, POLL_IDLE_MS } from "../lib/backgroundJobs";

/** Poll the session's background jobs; 1s while any run, else 5s. Stops on unmount. */
export function useBackgroundJobs(sessionId: string | null | undefined): BackgroundJobDto[] {
  const [jobs, setJobs] = useState<BackgroundJobDto[]>([]);
  useEffect(() => {
    setJobs([]);
    if (!sessionId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      let next = POLL_IDLE_MS;
      try {
        const r = (await listBackgroundJobs(sessionId)) ?? [];
        if (!alive) return;
        setJobs(r);
        next = pollInterval(r);
      } catch {
        if (!alive) return;
      }
      timer = setTimeout(tick, next);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [sessionId]);
  return jobs;
}
