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

let approveShouldFail = true;

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
  agentEventCb = null;
  approveShouldFail = true;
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
      case "send_message":
        return Promise.resolve(null);
      case "approve_tool":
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

async function openApprovalModal() {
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

  act(() => {
    agentEventCb!({
      payload: {
        session_id: "S",
        kind: "tool_approval_requested",
        tool_name: "bash",
        arguments: '{"cmd":"rm -rf /"}',
        reason: "needs approval",
        subagent_id: null,
        cacheable: true,
        directory_cacheable: true,
        file_cacheable: false,
        parent_dir_cacheable: false,
        binary_candidate: null,
        glob_candidate: null,
        meta: { destructive: true, editable_field: null, prose_field: null, hidden_fields: [] },
      },
    });
  });
}

// approveTool(...).catch(console.error) then unconditional
// live.clearApproval() used to wedge the turn silently. Fixed: modal stays
// open and shows the error; success still closes it.
test("a rejected approve_tool decision keeps the modal open and shows the error", async () => {
  const consoleErr = vi.spyOn(console, "error").mockImplementation(() => {});
  await openApprovalModal();

  const approveBtn = await screen.findByText("Approve");
  await act(async () => {
    fireEvent.click(approveBtn);
    await Promise.resolve();
    await Promise.resolve();
  });

  // The modal is still up...
  expect(screen.getByText("Approve")).toBeTruthy();
  // ...and the rejection is shown to the user, not just console.error'd.
  expect(consoleErr).toHaveBeenCalledWith("approve_tool failed:", expect.any(Error));
  expect(screen.getByText(/decision not delivered/i)).toBeTruthy();

  consoleErr.mockRestore();
});

test("retrying a failed approval succeeds and closes the modal, clearing the error", async () => {
  await openApprovalModal();

  const approveBtn = await screen.findByText("Approve");
  await act(async () => {
    fireEvent.click(approveBtn);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(screen.getByText(/decision not delivered/i)).toBeTruthy();

  approveShouldFail = false;
  await act(async () => {
    fireEvent.click(screen.getByText("Approve"));
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(screen.queryByText("Approve")).toBeNull();
  expect(screen.queryByText(/decision not delivered/i)).toBeNull();
});
