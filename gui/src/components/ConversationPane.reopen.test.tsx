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

// A resumed conversation: same sessionPath, opened twice (close then reopen).
const TAB: Tab = { id: "conv-A", kind: "conversation", title: "A", cwd: "/repo", sessionPath: "/sessions/A.json" };

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  listeners = [];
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
      case "list_branches":
        return Promise.resolve([]);
      case "status_snapshot":
        return Promise.resolve({
          context_length: 8000, accumulated_cost: null, openrouter_remaining: null,
          session_cost: null, monthly_prompt_tokens: 0, monthly_completion_tokens: 0,
          monthly_request_count: 0, monthly_cost: null, lsp_summary: "(none)",
          model_capability: "frontier", agent_mode: false,
        });
      case "open_session":
        return Promise.resolve("A");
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

test("closing and reopening a session does not leave a leaked listener", async () => {
  // First open.
  const first = render(
    <StrictMode>
      <ConversationPane tab={TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const ta1 = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(ta1, { target: { value: "first" } });
  fireEvent.keyDown(ta1, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("send_message", expect.objectContaining({ sessionId: "A" })));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Close the tab (unmount the pane).
  first.unmount();
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Reopen the same session in a fresh pane.
  render(
    <StrictMode>
      <ConversationPane tab={TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const ta2 = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(ta2, { target: { value: "second" } });
  fireEvent.keyDown(ta2, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("send_message", expect.objectContaining({ sessionId: "A" })));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // The first pane's listener must have been cleaned up on unmount.
  expect(listeners.length).toBe(1);

  emit({ session_id: "A", kind: "token", text: "Hello" });
  emit({ session_id: "A", kind: "turn_done" });
  expect(screen.getAllByText((t) => t.includes("Hello")).length).toBe(1);
});
