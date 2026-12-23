import { vi } from "vitest";

let stall: Promise<void> | null = null;
const calls: [string, Record<string, unknown>][] = [];
const listeners: Array<(e: { payload: Record<string, unknown> }) => void> = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: Record<string, unknown>) => {
    calls.push([cmd, args]);
    if (cmd === "new_session") return (stall ?? Promise.resolve()).then(() => "A");
    if (cmd === "list_gui_commands" || cmd === "list_branches") return Promise.resolve([]);
    if (cmd === "get_provider_settings") return Promise.resolve({ server_url: "x", model: "m" });
    if (cmd === "toggle_agent_mode") return Promise.resolve(true);
    if (stall && cmd.startsWith("set_")) return stall.then(() => null);
    return Promise.resolve(null);
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_n: string, cb: (e: { payload: Record<string, unknown> }) => void) => {
    listeners.push(cb);
    return Promise.resolve(() => {});
  },
}));

import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";

const pick = (label: RegExp) => {
  fireEvent.click(screen.getByLabelText("select mode"));
  fireEvent.click(screen.getByText(label));
};
const setters = () => calls.filter(([c]) => /^(set_(plan|auto_approve|agent)|toggle_agent)_mode$/.test(c)).map(([c, a]) => [c, a.enabled]);

// Mid-turn a mode change is queued, so the agent (and any toggle) still sees the old value.
test("Agent then Normal mid-turn ends with agent mode set off, not toggled on", async () => {
  (Element.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = vi.fn();
  render(<ConversationPane tab={{ id: "t", kind: "conversation", title: "A", cwd: "/repo" }} />);
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(calls.some(([c]) => c === "send_message")).toBe(true));
  await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
  pick(/Agent \(/);
  await waitFor(() => expect(setters()).toContainEqual(["set_agent_mode", true]));
  calls.length = 0;
  pick(/Normal \(/);
  await waitFor(() => expect(setters()).toEqual([
    ["set_auto_approve_mode", false], ["set_agent_mode", false], ["set_plan_mode", false],
  ]));
  // The confirmation of a plan setter that changed nothing is not transcript news.
  act(() => listeners.forEach((l) => l({ payload: { session_id: "A", kind: "plan_mode_changed", enabled: false } })));
  expect(screen.queryByText(/plan mode off/)).toBeNull();
});

test("a pick made while another is still being applied has the last word", async () => {
  render(<ConversationPane tab={{ id: "t2", kind: "conversation", title: "A", cwd: "/repo" }} />);
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(calls.some(([c]) => c === "send_message")).toBe(true));
  await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
  calls.length = 0;
  let release = () => {};
  stall = new Promise<void>((r) => { release = r; });
  pick(/Agent \(/);
  await waitFor(() => expect(setters().length).toBe(1));
  pick(/Normal \(/);
  stall = null;
  await act(async () => { release(); for (let i = 0; i < 20; i++) await Promise.resolve(); });
  await waitFor(() => expect(setters().slice(1)).toEqual([
    ["set_auto_approve_mode", false], ["set_agent_mode", false], ["set_plan_mode", false],
  ]));
});

test("two picks in a new chat open one session and the last one wins", async () => {
  render(<ConversationPane tab={{ id: "t3", kind: "conversation", title: "A", cwd: "/repo" }} />);
  await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
  calls.length = 0;
  let release = () => {};
  stall = new Promise<void>((r) => { release = r; });
  pick(/Agent \(/);
  await waitFor(() => expect(calls.some(([c]) => c === "new_session")).toBe(true));
  pick(/Normal \(/);
  stall = null;
  await act(async () => { release(); for (let i = 0; i < 30; i++) await Promise.resolve(); });
  await waitFor(() => expect(setters().slice(-3)).toEqual([
    ["set_auto_approve_mode", false], ["set_agent_mode", false], ["set_plan_mode", false],
  ]));
  expect(calls.filter(([c]) => c === "new_session")).toHaveLength(1);
});
