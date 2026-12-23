import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }));
let listeners: Array<(e: { payload: Record<string, unknown> }) => void> = [];
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_name: string, cb: (e: { payload: Record<string, unknown> }) => void) => {
    listeners.push(cb);
    return Promise.resolve(() => { listeners = listeners.filter((l) => l !== cb); });
  },
}));

import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";
import type { Tab } from "../types";

const TAB: Tab = { id: "conv-A", kind: "conversation", title: "A", cwd: "/repo", sessionPath: "/sessions/A.json" };
const APPROVAL = {
  session_id: "A", kind: "tool_approval_requested", request_id: "appr-1", tool_name: "bash",
  arguments: "{\"command\":\"rm x\"}", reason: "why", cacheable: false, directory_cacheable: false,
  file_cacheable: false, parent_dir_cacheable: false, binary_candidate: null, glob_candidate: null,
  subagent_id: null,
  meta: { destructive: true, editable_field: "command", prose_field: null, hidden_fields: [], hunk_selectable: false },
};
const ATTACHED = {
  id: "A", path: "/sessions/A.json", turn_active: true, plan_mode: false,
  auto_approve_mode: false, agent_mode: false, approval: null as unknown,
};
let attached: unknown = null;
// Overrides the mount-time attach (the one by path).
let byPath: (() => Promise<unknown>) | null = null;
let transcript: unknown[] = [];
let failing = "";

const said = (text: string) => ({ role: "assistant", text, reasoning: null, tool_calls: [], tool_call_id: null, images: [] });
const calls = (cmd: string) => invokeMock.mock.calls.filter((c) => c[0] === cmd);
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
const emit = (payload: Record<string, unknown>) => act(() => { listeners.forEach((l) => l({ payload: { session_id: "A", ...payload } })); });

beforeEach(() => {
  (Element.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = vi.fn();
  listeners = [];
  attached = null;
  byPath = null;
  failing = "";
  transcript = [];
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string, args?: { path?: string | null }) => {
    if (cmd === failing) return Promise.reject({ NotFound: "no active session" });
    switch (cmd) {
      case "list_gui_commands": case "list_branches": return Promise.resolve([]);
      case "get_shiba_design": return Promise.resolve("c");
      case "get_provider_settings": return Promise.resolve({ server_url: "x", model: "m" });
      case "load_session": return Promise.resolve(transcript);
      case "attach_session": return args?.path && byPath ? byPath() : Promise.resolve(attached);
      case "open_session": case "new_session": return Promise.resolve("A");
      default: return Promise.resolve(null);
    }
  });
});

test("a reloaded page shows the prompt of a session that is still waiting on it", async () => {
  attached = { ...ATTACHED, approval: APPROVAL };
  render(<ConversationPane tab={TAB} />);
  await settle();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(calls("open_session")).toHaveLength(0);
});

test("after a reconnect mid-turn the transcript is re-read when the turn ends", async () => {
  render(<ConversationPane tab={TAB} />);
  await settle();
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(calls("send_message")).toHaveLength(1));
  emit({ kind: "token", text: "one t" });
  attached = ATTACHED;
  transcript = [said("one two three")];
  act(() => { window.dispatchEvent(new Event("shibacode:reconnected")); });
  await settle();
  emit({ kind: "token", text: "hree" });
  emit({ kind: "turn_done" });
  await settle();
  expect(screen.getByText("one two three")).toBeInTheDocument();
  expect(screen.queryByText("one three")).toBeNull();
});

test("a turn that ended while the socket was down releases busy and shows its reply", async () => {
  render(<ConversationPane tab={TAB} />);
  await settle();
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(calls("send_message")).toHaveLength(1));
  emit({ kind: "token", text: "one t" });
  attached = { ...ATTACHED, turn_active: false };
  transcript = [said("one two three")];
  act(() => { window.dispatchEvent(new Event("shibacode:reconnected")); });
  await settle();
  expect(screen.getByText("one two three")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "cancel" })).toBeNull();
});

const AGENT_ON = { ...ATTACHED, turn_active: false, agent_mode: true };
const pick = (label: RegExp) => {
  fireEvent.click(screen.getByLabelText("select mode"));
  fireEvent.click(screen.getByText(label));
};
const SETTERS = ["set_plan_mode", "set_auto_approve_mode", "set_agent_mode", "toggle_agent_mode"];
const setterCalls = () =>
  invokeMock.mock.calls.filter((c) => SETTERS.includes(c[0])).map((c) => [c[0], c[1].enabled]);
const PLAN = [["set_plan_mode", true], ["set_auto_approve_mode", false], ["set_agent_mode", false]];
const NEW: Tab = { id: "n", kind: "conversation", title: "New chat", cwd: "/repo" };

// Whatever the pills believe, a stricter pick must turn agent mode (every gate approved) off.
test.each([
  ["attached session", TAB, null],
  ["attach still in flight", TAB, () => new Promise((r) => setTimeout(() => r(AGENT_ON), 50))],
  ["attach failed, open_session found the agent", TAB, () => Promise.reject(new Error("io"))],
  ["new session", NEW, null],
])("a stricter mode turns agent mode off: %s", async (_when, tab, first) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  attached = AGENT_ON;
  byPath = first as typeof byPath;
  render(<ConversationPane tab={tab} />);
  if (!first) await settle();
  pick(/Plan \(read-only\)/);
  await waitFor(() => expect(setterCalls()).toEqual(PLAN));
});

test("an already bound session with a stale mirror is set absolutely too", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(<ConversationPane tab={NEW} />);
  await settle();
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(calls("send_message")).toHaveLength(1));
  await settle();
  // attach_session said nothing (null), so the pill still reads Normal.
  expect(screen.getByLabelText("select mode")).toHaveTextContent("Normal");
  emit({ kind: "turn_done" });
  pick(/Normal \(prompt per tool\)/);
  await waitFor(() => expect(setterCalls()).toEqual([
    ["set_auto_approve_mode", false], ["set_agent_mode", false], ["set_plan_mode", false],
  ]));
});

test("binding a session shows the mode it is really in", async () => {
  attached = AGENT_ON;
  render(<ConversationPane tab={NEW} />);
  await settle();
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(screen.getByLabelText("select mode")).toHaveTextContent("Agent"));
});

test("a failed setter reports the error and shows the real modes", async () => {
  attached = AGENT_ON;
  failing = "set_agent_mode";
  render(<ConversationPane tab={TAB} />);
  await settle();
  pick(/Plan \(read-only\)/);
  expect(await screen.findByText(/could not switch mode: no active session/)).toBeInTheDocument();
  expect(screen.getByLabelText("select mode")).toHaveTextContent("Agent");
});

test("a plan setter that changed nothing leaves no transcript line", async () => {
  attached = AGENT_ON;
  render(<ConversationPane tab={TAB} />);
  await settle();
  emit({ kind: "plan_mode_changed", enabled: false });
  expect(screen.queryByText(/plan mode off/)).toBeNull();
  emit({ kind: "plan_mode_changed", enabled: true });
  expect(screen.getByText(/plan mode on/)).toBeInTheDocument();
});
