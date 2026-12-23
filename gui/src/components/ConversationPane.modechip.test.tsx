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

let calls: Array<[string, Record<string, unknown> | undefined]> = [];

// `sandbox` is what `sandbox_state` reports for the freshly opened session —
// the project-config seed the chip cannot know before the agent exists.
function mockIpc(sandbox: { enabled: boolean; available: boolean }) {
  invokeMock.mockReset();
  calls = [];
  invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
    calls.push([cmd, args]);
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
      case "sandbox_state":
        return Promise.resolve(sandbox);
      case "attach_session":
        return Promise.resolve({ id: "S", path: "/s/S.json", turn_active: false, plan_mode: false, auto_approve_mode: false, agent_mode: false, approval: null });
      // Anything else is irrelevant here; `null` (not `true`) so no boolean-
      // gated panel decides it should open over the composer.
      default:
        return Promise.resolve(null);
    }
  });
}

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
});

async function mountFreshChat() {
  render(
    <StrictMode>
      <ConversationPane tab={NEW_TAB} />
    </StrictMode>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

function callsTo(cmd: string) {
  return calls.filter(([c]) => c === cmd).map(([, a]) => a);
}

// The reported bug: on a chat that has sent no message the mode menu and the
// sandbox menu were dead. Both handlers began `if (!sessionId) return`, and a
// session is not opened until the first interaction — so a click did nothing
// at all, with no error and no visual change.
test("the mode menu opens a session on a fresh chat instead of doing nothing", async () => {
  mockIpc({ enabled: false, available: true });
  await mountFreshChat();

  fireEvent.click(screen.getByLabelText("select mode"));
  fireEvent.click(screen.getByText(/Plan \(read-only\)/));

  await waitFor(() => expect(callsTo("set_plan_mode").length).toBe(1));
  expect(invokeMock).toHaveBeenCalledWith("new_session", { cwd: "/repo" });
  expect(callsTo("set_plan_mode")[0]).toEqual({ sessionId: "S", enabled: true });
});

test("the sandbox menu opens a session on a fresh chat instead of doing nothing", async () => {
  mockIpc({ enabled: false, available: true });
  await mountFreshChat();

  // The chip is a menu now, so the master row carries the toggle — and it
  // sends the value it shows rather than inverting a mirror.
  fireEvent.click(screen.getByLabelText(/sandbox permissions/i));
  fireEvent.click(screen.getByText("Sandbox off"));

  await waitFor(() => expect(callsTo("set_sandbox_mode").length).toBe(1));
  expect(invokeMock).toHaveBeenCalledWith("new_session", { cwd: "/repo" });
  expect(callsTo("set_sandbox_mode")[0]).toEqual({ sessionId: "S", enabled: true });
});

// A project with `sandbox = true` opens already confined. The old chip
// inverted its un-seeded "off" and could therefore *disable* the sandbox while
// looking like it enabled one. The row now sends the value it shows, so that
// is structurally impossible — and the host's real answer is painted from the
// same round-trip, so the menu is not a frame behind.
test("a session that opens already confined is displayed as on, never silently disabled", async () => {
  mockIpc({ enabled: true, available: true });
  await mountFreshChat();

  fireEvent.click(screen.getByLabelText(/sandbox permissions/i));
  fireEvent.click(screen.getByText("Sandbox off"));

  await waitFor(() => expect(callsTo("set_sandbox_mode").length).toBe(1));
  expect(callsTo("set_sandbox_mode")[0]).toEqual({ sessionId: "S", enabled: true });
  // Role-scoped: the open menu carries the same aria-label as its trigger, so
  // a bare label query matches two elements.
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /sandbox permissions/i }).textContent,
    ).toContain("🛡 Sandbox"),
  );
});

// The status bar's mode pills are a second trigger for the composer's menu, not
// a second menu — and the pill has to work with the composer folded, since the
// menu is anchored inside the row the fold hides.
test("the status bar's mode pill raises the composer's mode menu, unfolding it", async () => {
  mockIpc({ enabled: false, available: true });
  await mountFreshChat();

  // Plan mode on, through the composer's own selector: a pill only exists while
  // its mode is in force.
  fireEvent.click(screen.getByLabelText("select mode"));
  fireEvent.click(screen.getByText(/Plan \(read-only\)/));
  await waitFor(() => expect(callsTo("set_plan_mode").length).toBe(1));

  // Fold the composer: the menu lives in the row this hides.
  const header = screen.getByLabelText("prompt area");
  fireEvent.click(header);
  expect(header.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(screen.getByText("PLAN MODE (read-only)"));

  expect(screen.getByLabelText("prompt area").getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("📋 Plan (read-only)")).toBeTruthy();
});
