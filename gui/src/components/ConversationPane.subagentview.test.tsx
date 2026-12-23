import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));
let agentEventCb: ((e: { payload: Record<string, unknown> }) => void) | null = null;
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, cb: any) => {
    if (name === "agent_event") agentEventCb = cb;
    return Promise.resolve(() => {});
  },
}));

import { render, screen, fireEvent, act, waitFor, within } from "@testing-library/react";
import { ConversationPane } from "./conversation/ConversationPane";
import type { Tab } from "../types";

const NEW_TAB: Tab = { id: "chat-1", kind: "conversation", title: "New chat", cwd: "/repo" };

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
  agentEventCb = null;
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands": return Promise.resolve([]);
      case "get_shiba_design": return Promise.resolve("c");
      case "get_provider_settings":
        return Promise.resolve({ server_url: "x", model: "m", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
      case "status_snapshot":
        return Promise.resolve({
          context_length: 8000, accumulated_cost: null, openrouter_remaining: null,
          session_cost: null, monthly_prompt_tokens: 0, monthly_completion_tokens: 0,
          monthly_request_count: 0, monthly_cost: null, lsp_summary: "(none)",
          model_capability: "frontier", agent_mode: false,
        });
      case "list_branches": return Promise.resolve([]);
      case "new_session": return Promise.resolve("S");
      case "send_message": return Promise.resolve(null);
      default: return Promise.resolve(null);
    }
  });
});

const emit = (p: Record<string, unknown>) => act(() => agentEventCb!({ payload: { session_id: "S", ...p } }));

test("clicking a subagent box shows its transcript in the conversation area, and back restores the main one", async () => {
  render(<ConversationPane tab={NEW_TAB} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: "main question" } });
  fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(agentEventCb).not.toBeNull());

  emit({ kind: "user_echo", text: "main question" });
  emit({ kind: "token", text: "MAIN-ANSWER" });
  emit({ kind: "tool_call", id: "t1", name: "spawn_subagent", arguments: '{"prompt":"worker task"}' });
  emit({ kind: "subagent_started", subagent_id: 1, model: "flash" });
  emit({ kind: "subagent_token", subagent_id: 1, text: "WORKER-PROSE", token_estimate: 3 });
  emit({ kind: "subagent_tool_call", subagent_id: 1, name: "grep", arguments: '{"pattern":"needle"}' });
  emit({ kind: "subagent_tool_result", subagent_id: 1, name: "grep", ok: true, output: "a.ts:1: needle" });

  // The main transcript is showing; expand the subagents panel and click its box.
  expect(screen.getByText(/MAIN-ANSWER/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/⋮ .*subagent/));
  fireEvent.click(screen.getByLabelText("Open subagent 1 transcript"));

  // The full window now shows that worker's own transcript, not the main one.
  const view = screen.getByRole("region", { name: "Subagent 1 transcript" });
  expect(view).toBeInTheDocument();
  expect(within(view).getByText("worker task")).toBeInTheDocument();
  expect(within(view).getByText(/WORKER-PROSE/)).toBeInTheDocument();
  expect(within(view).getByText("a.ts:1: needle")).toBeInTheDocument();
  expect(screen.queryByText(/MAIN-ANSWER/)).not.toBeInTheDocument();

  // Back restores the main transcript.
  fireEvent.click(screen.getByLabelText("Back to conversation"));
  expect(screen.getByText(/MAIN-ANSWER/)).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Subagent 1 transcript" })).not.toBeInTheDocument();
});
