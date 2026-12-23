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

import { StrictMode } from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";
import type { Tab } from "../types";

// Tab A: a resumed session whose pane stays mounted (display:none) after /new.
// Tab B: the fresh chat opened by /new.
const TAB_A: Tab = { id: "conv-A", kind: "conversation", title: "A", cwd: "/repo", sessionPath: "/sessions/A.json" };
const TAB_B: Tab = { id: "chat-1", kind: "conversation", title: "New chat", cwd: "/repo" };

let newSessionCounter = 0;
beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  listeners = [];
  newSessionCounter = 0;
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands":
        return Promise.resolve([]);
      case "get_shiba_design":
        return Promise.resolve("c");
      case "get_provider_settings":
        return Promise.resolve({ server_url: "x", model: "m" });
      case "load_session":
        return Promise.resolve([]);
      case "open_session":
        return Promise.resolve("A");
      case "list_branches":
        return Promise.resolve([]);
      case "status_snapshot":
        return Promise.resolve({
          context_length: 8000, accumulated_cost: null, openrouter_remaining: null,
          session_cost: null, monthly_prompt_tokens: 0, monthly_completion_tokens: 0,
          monthly_request_count: 0, monthly_cost: null, lsp_summary: "(none)",
          model_capability: "frontier", agent_mode: false,
        });
      case "new_session":
        return Promise.resolve(`S${++newSessionCounter}`);
      default:
        return Promise.resolve(null);
    }
  });
});

function emit(payload: Record<string, unknown>) {
  act(() => {
    listeners.forEach((l) => l({ payload }));
  });
}

test("with tab A still mounted, a prompt in the new tab streams once", async () => {
  // Both panes mounted at once, mirroring App's keep-mounted tab strategy.
  render(
    <StrictMode>
      <div style={{ display: "none" }}><ConversationPane tab={TAB_A} /></div>
      <div><ConversationPane tab={TAB_B} /></div>
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Drive tab A to open its backend session first (so its listener targets "A").
  // The "New chat" tab's composer is the second one rendered.
  const textareas = screen.getAllByPlaceholderText(/Send a message/i) as HTMLTextAreaElement[];
  // tab A composer = index 0, tab B composer = index 1
  fireEvent.change(textareas[0], { target: { value: "hi A" } });
  fireEvent.keyDown(textareas[0], { key: "Enter", shiftKey: true });
  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("send_message", expect.objectContaining({ sessionId: "A" })));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  fireEvent.change(textareas[1], { target: { value: "make it pop" } });
  fireEvent.keyDown(textareas[1], { key: "Enter", shiftKey: true });
  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("send_message", expect.objectContaining({ sessionId: "S1" })));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  emit({ session_id: "S1", kind: "token", text: "Hello" });
  emit({ session_id: "S1", kind: "tool_call", id: "t1", name: "find_relevant", arguments: "{}" });
  emit({ session_id: "S1", kind: "turn_done" });

  expect(listeners.length).toBe(2); // one per mounted pane
  expect(screen.getAllByText((t) => t.includes("Hello")).length).toBe(1);
  expect(screen.getAllByText((t) => t.includes("find_relevant")).length).toBe(1);
});
