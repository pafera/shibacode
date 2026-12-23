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
// Count markdown parses: every AssistantMessage render runs one.
let mdRenders = 0;
vi.mock("react-markdown", () => ({
  default: ({ children }: { children: string }) => { mdRenders++; return <div>{children}</div>; },
}));

import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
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

const emit = (p: Record<string, unknown>) => agentEventCb!({ payload: { session_id: "S", ...p } });

async function startTurn() {
  render(<ConversationPane tab={NEW_TAB} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: "hi" } });
  fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(agentEventCb).not.toBeNull());
}

// These two mount the whole pane and commit it 100 times; they assert render
// counts, not speed, so give them headroom past the 5s default on a loaded host.
const RENDER_AUDIT_TIMEOUT_MS = 30_000;

test("audit: live tool_progress lines do not re-parse every finalized assistant message", async () => {
  await startTurn();
  // 20 finalized assistant messages, each followed by a tool call.
  act(() => {
    for (let i = 0; i < 20; i++) {
      emit({ kind: "token", text: `message ${i} with **markdown**` });
      emit({ kind: "tool_call", id: `c${i}`, name: "bash", arguments: "{\"command\":\"ls\"}" });
      emit({ kind: "tool_result", id: `c${i}`, name: "bash", ok: true, output: "ok" });
    }
    emit({ kind: "tool_call", id: "live", name: "bash", arguments: "{\"command\":\"cargo build\"}" });
  });
  mdRenders = 0;
  // 100 output lines from the running command, one event each (one React commit each).
  for (let i = 0; i < 100; i++) act(() => emit({ kind: "tool_progress", id: "live", line: `Compiling crate${i}` }));
  console.log(`markdown renders for 100 tool_progress lines over 20 finalized messages: ${mdRenders}`);
  // None of the 20 messages changed; a memoized list should parse 0 of them.
  expect(mdRenders).toBe(0);
}, RENDER_AUDIT_TIMEOUT_MS);

test("audit: subagent tokens do not re-parse every finalized assistant message", async () => {
  await startTurn();
  act(() => {
    for (let i = 0; i < 20; i++) {
      emit({ kind: "token", text: `message ${i}` });
      emit({ kind: "tool_call", id: `c${i}`, name: "read_text_file", arguments: "{}" });
      emit({ kind: "tool_result", id: `c${i}`, name: "read_text_file", ok: true, output: "ok" });
    }
    emit({ kind: "subagent_started", subagent_id: 1, model: "m" });
  });
  mdRenders = 0;
  for (let i = 0; i < 100; i++) act(() => emit({ kind: "subagent_token", subagent_id: 1, text: "x", token_estimate: 1 }));
  console.log(`markdown renders for 100 subagent_token events over 20 finalized messages: ${mdRenders}`);
  expect(mdRenders).toBe(0);
}, RENDER_AUDIT_TIMEOUT_MS);

test("audit: cancelling a turn closes its approval modal (as the TUI does)", async () => {
  await startTurn();
  act(() => emit({
    kind: "tool_approval_requested", tool_name: "bash", arguments: "{\"command\":\"rm -rf build\"}", reason: "needs approval",
    subagent_id: null, cacheable: true, directory_cacheable: true, file_cacheable: false, parent_dir_cacheable: false,
    binary_candidate: null, glob_candidate: null,
    meta: { destructive: true, editable_field: null, prose_field: null, hidden_fields: [] },
  }));
  expect(await screen.findByText("Approve")).toBeTruthy();
  act(() => emit({ kind: "turn_cancelled", message: "turn cancelled" }));
  expect(screen.queryByText("Approve")).toBeNull();
});
