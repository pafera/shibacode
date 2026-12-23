import { vi } from "vitest";

// ---- Tauri IPC mocks ----
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

// Capture EVERY agent_event listener the pane registers (the real Tauri allows
// many; a leaked one stays live and re-dispatches each event).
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

const GOAL_PROMPT = "First decide whether the goal below is clear enough. Goal: add an Edit option";

beforeEach(() => {
  // jsdom has no layout; the pane auto-scrolls on every render.
  (Element.prototype as any).scrollIntoView = vi.fn();
  // jsdom has no speechSynthesis; the pane calls .cancel() in an effect.
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
  listeners = [];
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands":
        return Promise.resolve([{ name: "/goal <text>", description: "", read_only: false }]);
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
      case "run_command":
        return Promise.resolve({ text: "goal started", level: "info" });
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

test("a /goal run in a new chat tab renders the prompt and tool call once", async () => {
  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  // Let mount effects (and the listener subscription) settle.
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const textarea = screen.getByPlaceholderText(/Send a message/i) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: `/goal ${"add an Edit option"}` } });
  // Shift+Enter is the submit binding.
  fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });

  // new_session + run_command resolve, then bindSession retargets sidRef to "S".
  await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("run_command", expect.objectContaining({ sessionId: "S" })));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Backend drives the opening turn: UserEcho (the clarify prompt), then the
  // agent streams a tool call + subagent, then the turn ends.
  emit({ session_id: "S", kind: "user_echo", text: GOAL_PROMPT });
  emit({ session_id: "S", kind: "tool_call", id: "t1", name: "spawn_subagent", arguments: "{}" });
  emit({ session_id: "S", kind: "subagent_started", subagent_id: 0, model: "deepseek" });
  emit({ session_id: "S", kind: "turn_done" });

  expect(listeners.length).toBe(1);
  expect(screen.getAllByText((t) => t.includes("clear enough")).length).toBe(1);
  expect(screen.getAllByText((t) => t.includes("spawn_subagent")).length).toBe(1);
});

test("renders the subagent model button and opens the subagent ProviderPanel on click", async () => {
  // Override the mock to also handle get_subagent_settings.
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands":
        return Promise.resolve([{ name: "/goal <text>", description: "", read_only: false }]);
      case "get_shiba_design":
        return Promise.resolve("c");
      case "get_provider_settings":
        return Promise.resolve({ server_url: "x", model: "m" });
      case "get_subagent_settings":
        return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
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
      case "run_command":
        return Promise.resolve({ text: "goal started", level: "info" });
      case "list_providers":
        return Promise.resolve([]);
      case "list_models":
        return Promise.resolve([]);
      default:
        return Promise.resolve(null);
    }
  });

  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Find the subagent button by its aria-label (the tooltip content).
  const btn = screen.getByLabelText("Subagent model");
  expect(btn).toBeTruthy();

  // Click it — the ProviderPanel with scope="subagent" should appear.
  fireEvent.click(btn);
  expect(await screen.findByText(/using normal chat model/i)).toBeTruthy();
});

test("renders the secondary fallback model button and opens the secondary fallback ProviderPanel on click", async () => {
  // Override the mock to also handle get_secondary_fallback_settings.
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands":
        return Promise.resolve([{ name: "/goal <text>", description: "", read_only: false }]);
      case "get_shiba_design":
        return Promise.resolve("c");
      case "get_provider_settings":
        return Promise.resolve({ server_url: "x", model: "m" });
      case "get_secondary_fallback_settings":
        return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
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
      case "run_command":
        return Promise.resolve({ text: "goal started", level: "info" });
      case "list_providers":
        return Promise.resolve([]);
      case "list_models":
        return Promise.resolve([]);
      default:
        return Promise.resolve(null);
    }
  });

  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  // Find the secondary fallback button by its aria-label (the tooltip content).
  const btn = screen.getByLabelText("Secondary fallback model");
  expect(btn).toBeTruthy();

  // Click it — the ProviderPanel with scope="secondary_fallback" should appear.
  fireEvent.click(btn);
  expect(await screen.findByText(/Secondary fallback:/i)).toBeTruthy();
});
