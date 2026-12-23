import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

// Faithful multi-handler model of Tauri events: every listen() registers a
// separate handler; a leaked/duplicate registration stays live and re-dispatches
// each emitted event.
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

const NEW_TAB: Tab = { id: "chat-1", kind: "conversation", title: "New chat", cwd: "/repo" };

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
      case "new_session":
        return Promise.resolve("S");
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

test("a plain prompt in a new chat tab streams each event once", async () => {
  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: "make it pop" } });
  fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });

  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("send_message", expect.objectContaining({ sessionId: "S" })));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Backend streams a thinking chunk, a token chunk, a tool call, then ends.
  emit({ session_id: "S", kind: "thinking", text: "The plan" });
  emit({ session_id: "S", kind: "token", text: "Hello" });
  emit({ session_id: "S", kind: "tool_call", id: "t1", name: "find_relevant", arguments: "{}" });
  emit({ session_id: "S", kind: "turn_done" });

  expect(listeners.length).toBe(1);
  // The user's prompt, the streamed reply, and the tool call must each appear once.
  expect(screen.getAllByText((t) => t.includes("make it pop")).length).toBe(1);
  expect(screen.getAllByText((t) => t.includes("Hello")).length).toBe(1);
  expect(screen.getAllByText((t) => t.includes("find_relevant")).length).toBe(1);
});
