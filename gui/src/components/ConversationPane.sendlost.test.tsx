import { vi } from "vitest";

// ---- Tauri IPC mocks ----
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

import { StrictMode } from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./conversation/ConversationPane";
import type { Tab } from "../types";

const NEW_TAB: Tab = { id: "chat-1", kind: "conversation", title: "New chat", cwd: "/repo" };

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands":
        return Promise.resolve([]);
      case "get_shiba_design":
        return Promise.resolve("c");
      case "get_provider_settings":
        return Promise.resolve({ server_url: "x", model: "m", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
      case "status_snapshot":
        return Promise.resolve({
          context_length: 8000, accumulated_cost: null, openrouter_remaining: null,
          session_cost: null, monthly_prompt_tokens: 0, monthly_completion_tokens: 0,
          monthly_request_count: 0, monthly_cost: null, lsp_summary: "(none)",
          model_capability: "frontier", agent_mode: false,
        });
      case "list_branches":
        return Promise.resolve([]);
      case "new_session":
        return Promise.resolve("S");
      case "list_user_prompts":
        return Promise.resolve([]);
      case "save_user_prompt_delta":
        return Promise.resolve(null);
      case "send_message":
        // Backend send_message rejects (queue full / session shut down).
        return Promise.reject(new Error("agent input queue is full or the session has shut down — message not delivered"));
      default:
        return Promise.resolve(null);
    }
  });
});

// send_message rejected while the draft was already cleared and
// echoed. Fixed: the echoed message is flagged unsent and an error is shown,
// instead of only console.error.
test("a rejected send shows the error and marks the echoed message unsent", async () => {
  const consoleErr = vi.spyOn(console, "error").mockImplementation(() => {});

  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: "hello, this will fail to send" } });
  await act(async () => {
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  });

  await waitFor(() => expect(consoleErr).toHaveBeenCalledWith("send_message failed:", expect.any(Error)));

  // Composer is cleared...
  expect(textarea.value).toBe("");
  // ...but the failure is now surfaced, not silent.
  expect(screen.getByText(/send failed/i)).toBeTruthy();
  // ...and the echoed transcript message is marked unsent.
  expect(screen.getByText(/not sent — retry/i)).toBeTruthy();

  // Still recoverable via prompt history.
  fireEvent.keyDown(textarea, { key: "ArrowUp" });
  expect(textarea.value).toBe("hello, this will fail to send");

  consoleErr.mockRestore();
});
