import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { useHangWatch } from "./useHangWatch";

describe("useHangWatch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invoke.mockReset();
    invoke.mockImplementation((cmd: string) =>
      cmd === "take_hang_report" ? Promise.resolve(null) : Promise.resolve(),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const beats = () => invoke.mock.calls.filter(([c]) => c === "hang_heartbeat").length;

  // The wiring the backend cannot check: the backend watchdog reports a hang
  // precisely when these stop arriving, so a hook that mounts without starting
  // its interval turns every GUI session into a false stall report.
  it("beats immediately on mount and then on an interval", async () => {
    renderHook(() => useHangWatch());
    expect(beats()).toBe(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(beats()).toBe(2);

    await vi.advanceTimersByTimeAsync(15000);
    expect(beats()).toBe(5);
  });

  // Beats have to be well inside the backend's 45s stall threshold, or a single
  // dropped tick reads as a hang.
  it("beats several times within the backend stall threshold", async () => {
    renderHook(() => useHangWatch());
    await vi.advanceTimersByTimeAsync(45000);
    expect(beats()).toBeGreaterThanOrEqual(9);
  });

  it("stops beating once unmounted", async () => {
    const { unmount } = renderHook(() => useHangWatch());
    await vi.advanceTimersByTimeAsync(5000);
    const before = beats();

    unmount();
    await vi.advanceTimersByTimeAsync(30000);

    expect(beats()).toBe(before);
  });

  it("surfaces the previous run's report", async () => {
    invoke.mockImplementation((cmd: string) =>
      cmd === "take_hang_report"
        ? Promise.resolve("The previous run stopped responding for at least 61s")
        : Promise.resolve(),
    );

    const { result } = renderHook(() => useHangWatch());
    // Flush the mount effect's promise inside `act`, so the resulting state
    // update is applied. `waitFor` would poll on real timers, which are faked
    // here, so it would simply time out.
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(result.current).toContain("stopped responding");
  });

  it("reports nothing when the previous run was clean", async () => {
    const { result } = renderHook(() => useHangWatch());
    await vi.advanceTimersByTimeAsync(0);
    expect(result.current).toBeNull();
  });

  // A failing beat must not become a second failure mode. The backend already
  // records the stall; a rejected invoke that escaped would surface as an
  // unhandled rejection on every interval.
  it("survives a rejected heartbeat without throwing", async () => {
    invoke.mockImplementation((cmd: string) =>
      cmd === "hang_heartbeat"
        ? Promise.reject(new Error("main thread is wedged"))
        : Promise.resolve(null),
    );

    renderHook(() => useHangWatch());
    await vi.advanceTimersByTimeAsync(15000);

    expect(beats()).toBeGreaterThanOrEqual(4);
  });

  it("survives take_hang_report failing", async () => {
    invoke.mockImplementation((cmd: string) =>
      cmd === "take_hang_report"
        ? Promise.reject(new Error("no managed state"))
        : Promise.resolve(),
    );

    const { result } = renderHook(() => useHangWatch());
    await vi.advanceTimersByTimeAsync(5000);

    expect(result.current).toBeNull();
    expect(beats()).toBeGreaterThanOrEqual(2);
  });
});
