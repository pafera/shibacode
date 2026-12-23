import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

let listeners: Array<(e: { payload: Record<string, unknown> }) => void> = [];
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_name: string, cb: (e: { payload: Record<string, unknown> }) => void) =>
    Promise.resolve().then(() => {
      listeners.push(cb);
      return () => {
        listeners = listeners.filter((l) => l !== cb);
      };
    }),
}));

import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";
import type { Tab } from "../types";

const TAB: Tab = { id: "chat-speak", kind: "conversation", title: "New chat", cwd: "/repo" };
const speak = vi.fn();

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  speak.mockReset();
  (globalThis as any).SpeechSynthesisUtterance = function (this: any, t: string) { this.text = t; };
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak }, writable: true });
  listeners = [];
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands": return Promise.resolve([]);
      case "get_shiba_design": return Promise.resolve("c");
      case "get_speak_enabled": return Promise.resolve(true);
      case "get_provider_settings":
        return Promise.resolve({ server_url: "x", model: "m", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
      case "new_session": return Promise.resolve("S");
      case "list_branches": return Promise.resolve([]);
      default: return Promise.resolve(null);
    }
  });
});

function emit(payload: Record<string, unknown>) {
  act(() => { listeners.forEach((l) => l({ payload })); });
}

// The read-aloud effect depends on `live.finalized`, so after one
// voice turn every later transcript change (next prompt's echo, each tool call)
// re-runs it with voiceTurnEndedTick still > 0 and speaks the old reply again.
test("a voice reply is read aloud once, not again on every later transcript change", async () => {
  render(<ConversationPane tab={TAB} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: "hello" } });
  fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("send_message", expect.objectContaining({ sessionId: "S" })));
  emit({ session_id: "S", kind: "turn_done" });

  // A voice-submitted turn that answers briefly.
  emit({ session_id: "S", kind: "voice_submitted", text: "what time is it" });
  emit({ session_id: "S", kind: "token", text: "It is noon." });
  emit({ session_id: "S", kind: "turn_done" });
  await act(async () => { await Promise.resolve(); });
  expect(speak).toHaveBeenCalledTimes(1);

  // Next, a typed turn: its echo and tool calls must not re-read the old reply.
  emit({ session_id: "S", kind: "user_echo", text: "now run the tests" });
  emit({ session_id: "S", kind: "tool_call", id: "t1", name: "test", arguments: "{}" });
  emit({ session_id: "S", kind: "tool_call", id: "t2", name: "check", arguments: "{}" });
  await act(async () => { await Promise.resolve(); });
  expect(speak).toHaveBeenCalledTimes(1);
});
