import { describe, it, expect, vi, beforeEach } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

import { getPrompts, appendPrompt, subscribe, invalidate } from "./promptHistoryStore";

const entry = (text: string) => ({
  text,
  session_id: "s",
  session_path: "/p/s.json",
  session_preview: null,
  updated_unix: 1,
});

describe("promptHistoryStore", () => {
  beforeEach(() => {
    invalidate();
    invoke.mockReset();
  });

  // The finding: two hooks each invoked list_user_prompts for the same cwd,
  // and the backend walks every session file in the project to answer it.
  it("fetches once for a cwd no matter how many consumers ask", async () => {
    invoke.mockResolvedValue([entry("a")]);
    const [x, y] = await Promise.all([getPrompts("/p"), getPrompts("/p")]);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(x).toEqual(y);
    // And a later consumer is served from cache, not a third walk.
    expect(await getPrompts("/p")).toEqual([entry("a")]);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("keeps a separate list per project", async () => {
    invoke.mockResolvedValueOnce([entry("a")]).mockResolvedValueOnce([entry("b")]);
    expect(await getPrompts("/p")).toEqual([entry("a")]);
    expect(await getPrompts("/q")).toEqual([entry("b")]);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("coerces a non-array payload instead of throwing in the consumer", async () => {
    invoke.mockResolvedValue(null);
    expect(await getPrompts("/p")).toEqual([]);
  });

  // A submitted prompt has to reach both the Composer's cycle and the search
  // modal without either refetching the whole project.
  it("notifies every subscriber when a prompt is appended", async () => {
    invoke.mockResolvedValue([entry("old")]);
    await getPrompts("/p");
    const seen: string[][] = [];
    const stop = subscribe("/p", (e) => seen.push(e.map((x) => x.text)));
    appendPrompt("/p", entry("new"));
    expect(seen).toEqual([["new", "old"]]);
    stop();
    appendPrompt("/p", entry("newer"));
    expect(seen).toHaveLength(1);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("does not cache a failed fetch", async () => {
    invoke.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([entry("a")]);
    await expect(getPrompts("/p")).rejects.toThrow("boom");
    expect(await getPrompts("/p")).toEqual([entry("a")]);
  });
});

it("keeps no pairing code", async () => {
  const { withoutCode } = await import("./promptHistoryStore");
  expect(withoutCode("/connect 10.0.0.2:lead ABCD-EFGH-JKMN-PQRS --auto")).toBe("/connect 10.0.0.2:lead --auto");
  expect(withoutCode("/connect ABCD-EFGH-JKMN-PQRS")).toBe("/connect");
  expect(withoutCode("/connect lead")).toBe("/connect lead");
  expect(withoutCode('/connect "repo cleanup"')).toBe('/connect "repo cleanup"');
  expect(withoutCode('/connect 10.0.0.2:"repo cleanup" ABCD-EFGH-JKMN-PQRS')).toBe('/connect 10.0.0.2:"repo cleanup"');
  expect(withoutCode('/connect "10.0.0.2:lead ABCD-EFGH-JKMN-PQRS"')).toBe('/connect "10.0.0.2:lead');
  expect(withoutCode('/connect 10.0.0.2:"repo ABCD-EFGH-JKMN-PQRS')).toBe('/connect 10.0.0.2:"repo');
  expect(withoutCode("say  /connect x")).toBe("say  /connect x");
});
