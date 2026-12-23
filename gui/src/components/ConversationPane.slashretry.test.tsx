import { vi } from "vitest";

// ---- Tauri IPC mocks ----
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

vi.mock("@tauri-apps/api/event", () => ({
  listen: () => Promise.resolve(() => {}),
}));

import { StrictMode } from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";
import type { Tab } from "../types";

const NEW_TAB: Tab = { id: "chat-1", kind: "conversation", title: "New chat", cwd: "/repo" };

const NOT_APPLIED = {
  text: "not applied — no live agent received the change; any persisted value takes effect on the next session",
  level: "error",
  needs_session: true,
};

// Calls to `run_command`, in order, as `[sessionId, line]`.
let runCommandCalls: Array<[string, string]> = [];

// Base IPC mock; `runCommand` decides what the palette answers for a given
// session id, which is the whole subject of these tests.
function mockIpc(runCommand: (sessionId: string) => unknown) {
  invokeMock.mockReset();
  runCommandCalls = [];
  invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
    switch (cmd) {
      case "list_gui_commands":
        return Promise.resolve([{ name: "/context", description: "", read_only: false }]);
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
      case "run_command": {
        const sessionId = args?.sessionId as string;
        runCommandCalls.push([sessionId, args?.line as string]);
        return Promise.resolve(runCommand(sessionId));
      }
      default:
        return Promise.resolve(null);
    }
  });
}

beforeEach(() => {
  // jsdom has no layout; the pane auto-scrolls on every render.
  (Element.prototype as any).scrollIntoView = vi.fn();
  // jsdom has no speechSynthesis; the pane calls .cancel() in an effect.
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
});

async function submit(line: string) {
  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: line } });
  // Shift+Enter is the submit binding.
  fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
}

// The reported bug: `/context 1M` in a chat that has not sent a message yet ran
// against an empty session id, so the backend persisted the value but could
// reach no agent and answered "not applied". The frontend used to pre-open a
// session only for a hardcoded `/compact`, `/agent`, `/rewind`; now it acts on
// the backend's `needs_session` flag, which covers every such command.
test("a command that reaches no agent opens a session and runs once more", async () => {
  mockIpc((sessionId) =>
    sessionId === "S"
      ? { text: "context: 1048576 tokens", level: "success" }
      : NOT_APPLIED,
  );

  await submit("/context 1M");

  await waitFor(() => expect(runCommandCalls.length).toBe(2));
  expect(runCommandCalls[0]).toEqual(["", "/context 1M"]);
  expect(runCommandCalls[1]).toEqual(["S", "/context 1M"]);
  expect(invokeMock).toHaveBeenCalledWith("new_session", { cwd: "/repo" });

  // Only the retry's outcome is shown — surfacing the first "not applied" too
  // would tell the user their command failed when it had just succeeded.
  expect(await screen.findByText(/context: 1048576 tokens/)).toBeTruthy();
  expect(screen.queryByText(/not applied/)).toBeNull();
});

// The retry is unconditional on the flag now that the backend clears it for a
// live-but-busy agent, so the "at most once" bound is the only thing standing
// between a backend that keeps answering `needs_session` and a retry loop.
test("the retry happens at most once, then the error is surfaced", async () => {
  mockIpc(() => NOT_APPLIED);

  await submit("/context 1M");

  await waitFor(() => expect(screen.queryByText(/not applied/)).toBeTruthy());
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(runCommandCalls.length).toBe(2);
});
