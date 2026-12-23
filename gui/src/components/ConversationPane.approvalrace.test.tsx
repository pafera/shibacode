import { vi } from "vitest";

// ---- Tauri IPC mocks ----
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

// Capture the "agent_event" listener so the test can fire a
// tool_approval_requested event directly, like the real backend would.
let agentEventCb: ((e: { payload: Record<string, unknown> }) => void) | null = null;
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, cb: any) => {
    if (name === "agent_event") agentEventCb = cb;
    return Promise.resolve(() => {});
  },
}));

import { StrictMode } from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./conversation/ConversationPane";
import type { Tab } from "../types";

const NEW_TAB: Tab = { id: "chat-1", kind: "conversation", title: "New chat", cwd: "/repo" };

let approveShouldFail = false;
let staleIds: string[] = [];

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
  agentEventCb = null;
  approveShouldFail = false;
  staleIds = [];
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string, args?: unknown) => {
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
      case "send_message":
        return Promise.resolve(null);
      case "approve_tool": {
        const rid = (args as { requestId?: string | null } | undefined)?.requestId ?? null;
        if (rid != null && staleIds.includes(rid)) {
          return Promise.reject(new Error("that approval request is no longer pending — decision not delivered"));
        }
      }
      // falls through
        // Simulate approve_tool failing: session already shut down / channel
        // full — the backend's documented "wedge hazard".
        return approveShouldFail
          ? Promise.reject(new Error("agent approval queue is full or the session has shut down — decision not delivered"))
          : Promise.resolve(null);
      default:
        return Promise.resolve(null);
    }
  });
});

function approvalEvent(request_id: string, extra: Record<string, unknown>) {
  return {
    payload: {
      session_id: "S",
      kind: "tool_approval_requested",
      request_id,
      tool_name: "bash",
      arguments: '{"command":"ls"}',
      reason: "needs approval",
      subagent_id: null,
      cacheable: false,
      directory_cacheable: false,
      file_cacheable: false,
      parent_dir_cacheable: false,
      binary_candidate: null,
      glob_candidate: null,
      meta: { destructive: false, editable_field: null, prose_field: null, hidden_fields: [], hunk_selectable: false },
      ...extra,
    },
  };
}

async function openPane() {
  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: "hi" } });
  fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(agentEventCb).not.toBeNull());
}

function approveCalls() {
  return invokeMock.mock.calls.filter((c) => c[0] === "approve_tool").map((c) => c[1] as Record<string, unknown>);
}

// SF1: a subagent's prompt B, then the parent's prompt A in the same dialog
// slot. The answer names the request it answers (A), never B.
test("a prompt replacing another answers with its own request id", async () => {
  await openPane();
  act(() => { agentEventCb!(approvalEvent("appr-1-1", { subagent_id: 4 })); });
  await waitFor(() => expect(screen.getByText("Approve")).toHaveFocus());
  act(() => { agentEventCb!(approvalEvent("appr-1-2", { arguments: '{"command":"pwd"}' })); });
  await waitFor(() => expect(screen.getByText("Approve")).toHaveFocus());
  await act(async () => {
    fireEvent.click(screen.getByText("Deny"));
    await Promise.resolve();
    await Promise.resolve();
  });
  const calls = approveCalls();
  expect(calls.length).toBe(1);
  expect(calls[0].requestId).toBe("appr-1-2");
  expect(calls[0].decision).toBe("deny");
});

test("an answer the host refuses as stale closes that dialog instead of showing an error", async () => {
  const consoleErr = vi.spyOn(console, "error").mockImplementation(() => {});
  await openPane();
  staleIds = ["appr-9-1"];
  act(() => { agentEventCb!(approvalEvent("appr-9-1", {})); });
  await act(async () => {
    fireEvent.click(await screen.findByText("Approve"));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(approveCalls()[0].requestId).toBe("appr-9-1");
  expect(screen.queryByText("Approve")).toBeNull();
  expect(screen.queryByText(/decision not delivered/i)).toBeNull();
  consoleErr.mockRestore();
});

test("a finished subagent's prompt is dropped", async () => {
  await openPane();
  act(() => { agentEventCb!(approvalEvent("appr-2-1", { subagent_id: 5 })); });
  expect(await screen.findByText("Approve")).toBeTruthy();
  act(() => {
    agentEventCb!({
      payload: {
        session_id: "S", kind: "subagent_done", subagent_id: 5, prompt_tokens: 0,
        completion_tokens: 0, tool_call_count: 0, elapsed_ms: 1,
      },
    });
  });
  await waitFor(() => expect(screen.queryByText("Approve")).toBeNull());
});
