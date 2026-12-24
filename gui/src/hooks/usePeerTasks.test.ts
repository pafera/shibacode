import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { isTurnActive, startPeerTask } = vi.hoisted(() => ({ isTurnActive: vi.fn(), startPeerTask: vi.fn() }));
vi.mock("../bridge/commands", () => ({ isTurnActive, startPeerTask }));

import { usePeerTasks } from "./usePeerTasks";

type Props = { idle: boolean; active?: boolean; ended?: number; offer: { task: number } | null; gone: { task: number } | null };

function mount(first: Props) {
  const setBusy = vi.fn();
  const lastSend = { current: 0 };
  const hook = renderHook(
    (p: Props) => usePeerTasks("s", p.idle, p.active ?? false, p.ended ?? 0, p.offer, p.gone, lastSend, setBusy),
    { initialProps: first },
  );
  return { ...hook, setBusy, lastSend };
}

describe("usePeerTasks", () => {
  beforeEach(() => {
    startPeerTask.mockReset();
    startPeerTask.mockResolvedValue(true);
    isTurnActive.mockReset();
    isTurnActive.mockResolvedValue(false);
  });

  it("waits until the session is idle, then starts the task once", async () => {
    const offer = { task: 7 };
    const { rerender, setBusy } = mount({ idle: false, offer, gone: null });
    expect(startPeerTask).not.toHaveBeenCalled();
    await act(async () => rerender({ idle: true, offer, gone: null }));
    expect(startPeerTask).toHaveBeenCalledWith("s", 7);
    expect(setBusy.mock.calls).toEqual([[true]]);
    await act(async () => rerender({ idle: false, offer, gone: null }));
    await act(async () => rerender({ idle: true, offer, gone: null }));
    expect(startPeerTask).toHaveBeenCalledTimes(1);
  });

  it("is free again when the host refuses, and takes the next offer", async () => {
    startPeerTask.mockResolvedValueOnce(false);
    const { rerender, setBusy } = mount({ idle: true, offer: null, gone: null });
    await act(async () => rerender({ idle: true, offer: { task: 7 }, gone: null }));
    expect(setBusy.mock.calls).toEqual([[true], [false]]);
    await act(async () => rerender({ idle: true, offer: { task: 7 }, gone: null }));
    expect(startPeerTask).toHaveBeenCalledTimes(2);
  });

  it("stays busy when the host refuses because a turn runs", async () => {
    startPeerTask.mockResolvedValueOnce(false);
    isTurnActive.mockResolvedValueOnce(true);
    const { rerender, setBusy } = mount({ idle: true, offer: null, gone: null });
    await act(async () => rerender({ idle: true, offer: { task: 7 }, gone: null }));
    expect(setBusy.mock.calls).toEqual([[true], [true]]);
  });

  it("is free again when the task it started is gone, and only then", async () => {
    const offer = { task: 7 };
    const { rerender, setBusy } = mount({ idle: true, offer, gone: null });
    await act(async () => rerender({ idle: false, offer, gone: { task: 6 } }));
    expect(setBusy.mock.calls).toEqual([[true]]);
    await act(async () => rerender({ idle: false, offer, gone: { task: 7 } }));
    expect(setBusy.mock.calls).toEqual([[true], [false]]);
  });

  it("ignores a second answer once the turn runs", async () => {
    const offer = { task: 7 };
    const { rerender, setBusy } = mount({ idle: true, offer, gone: null });
    await act(async () => rerender({ idle: false, active: true, offer, gone: null }));
    await act(async () => rerender({ idle: false, offer, gone: { task: 7 } }));
    expect(setBusy.mock.calls).toEqual([[true]]);
  });

  it("counts as a local send, so that the busy check leaves it alone", () => {
    const { lastSend } = mount({ idle: true, offer: { task: 7 }, gone: null });
    expect(Date.now() - lastSend.current).toBeLessThan(1000);
  });

  it("does not let a late refusal or a gone task free a prompt the user sent since", async () => {
    let refuse = (_: boolean) => {};
    startPeerTask.mockReturnValueOnce(new Promise((r) => { refuse = r; }));
    const offer = { task: 7 };
    const { rerender, setBusy, lastSend } = mount({ idle: true, offer, gone: null });
    lastSend.current += 1;
    await act(async () => refuse(false));
    await act(async () => rerender({ idle: false, offer, gone: { task: 7 } }));
    expect(setBusy.mock.calls).toEqual([[true]]);
  });

  it("forgets the start when a turn ends, as after Stop", async () => {
    const offer = { task: 7 };
    const { rerender, setBusy, lastSend } = mount({ idle: true, offer, gone: null });
    lastSend.current = 0;
    await act(async () => rerender({ idle: false, ended: 1, offer, gone: null }));
    await act(async () => rerender({ idle: false, ended: 1, offer, gone: { task: 7 } }));
    expect(setBusy.mock.calls).toEqual([[true]]);
  });

  it("is free again when the task is gone after Stop", async () => {
    const offer = { task: 7 };
    const { rerender, setBusy, lastSend } = mount({ idle: true, offer, gone: null });
    lastSend.current = 0;
    await act(async () => rerender({ idle: false, offer, gone: { task: 7 } }));
    expect(setBusy.mock.calls).toEqual([[true], [false]]);
  });
});
