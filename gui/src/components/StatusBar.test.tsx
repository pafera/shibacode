import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { fireEvent, render, waitFor } from "@testing-library/react";
import { StatusBar } from "./StatusBar";
import { emptyLive, type LiveStateWithActions } from "../hooks/useAgentStream";
import { DEFAULT_SANDBOX_PERMISSIONS, type StatusSnapshot } from "../types";

const SNAPSHOT: StatusSnapshot = {
  context_length: 8000,
  accumulated_cost: null,
  openrouter_remaining: null,
  session_cost: null,
  monthly_prompt_tokens: 0,
  monthly_completion_tokens: 0,
  monthly_request_count: 0,
  monthly_cost: null,
  lsp_summary: "(none)",
  model_capability: "frontier",
  agent_mode: false,
};

function live(overrides: Partial<LiveStateWithActions> = {}): LiveStateWithActions {
  return {
    ...emptyLive(),
    clearApproval: () => {},
    clearTranscript: () => {},
    bindSession: () => {},
    restore: () => {},
    restoreModes: () => {},
    echoUser: () => {},
    markSendFailed: () => {},
    refreshTurnHistory: () => {},
    setPlanMode: () => {},
    setAutoApproveMode: () => {},
    setSandboxMode: () => {},
    setSandboxPermissions: () => {},
    ...overrides,
  };
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "status_snapshot") return Promise.resolve(SNAPSHOT);
    if (cmd === "list_branches") return Promise.resolve([]);
    return Promise.resolve(undefined);
  });
});

describe("StatusBar", () => {
  it("renders provider, model, and the IN·OUT token pill from snapshot + live state", async () => {
    const { findByText, getByText } = render(
      <StatusBar
        live={live({
          lastUsage: { prompt: 1200, completion: 340, total: 1540, estimated: false },
          sessionPromptTokens: 1200,
          sessionCompletionTokens: 340,
          sessionTotalTokens: 1540,
          sessionRequestCount: 1,
        })}
        cwd="/p"
        sessionPath="/p/s.json"
        serverUrl="https://api.openrouter.ai/v1"
        model="claude-opus-4-8"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );

    // Provider label is derived from the URL; appears once the snapshot resolves.
    await findByText("api.openrouter.ai");
    expect(getByText("claude-opus-4-8")).toBeTruthy();
    // IN·OUT pill uses fmtTokens: 1200 → "1.2k", 340 → "340".
    expect(getByText("1.2k IN · 340 OUT")).toBeTruthy();
    // Session pill from cumulative totals.
    expect(getByText("S 1.5k")).toBeTruthy();
  });

  it("shows the connecting probe pill before the snapshot resolves", () => {
    invokeMock.mockImplementation(() => new Promise(() => {})); // never resolves
    const { getByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    expect(getByText(/connecting to localhost:8080/)).toBeTruthy();
  });

  it("renders the Missing Context Length pill when context length is null", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "status_snapshot") return Promise.resolve({ ...SNAPSHOT, context_length: null });
      if (cmd === "list_branches") return Promise.resolve([]);
      return Promise.resolve(undefined);
    });
    const { findByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    await waitFor(() => findByText("Missing Context Length"));
  });

  it("shows_goal_active_pill_when_goal_active", () => {
    const { getByText, queryByText } = render(
      <StatusBar
        live={live({ goalActive: true, lastUsage: { prompt: 100, completion: 50, total: 150, estimated: false } })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    expect(getByText("Goal Active")).toBeTruthy();
    expect(queryByText("Goal Paused")).toBeNull();
  });

  it("shows_goal_paused_pill_when_goal_paused", () => {
    const { getByText, queryByText } = render(
      <StatusBar
        live={live({ goalPaused: true, lastUsage: { prompt: 100, completion: 50, total: 150, estimated: false } })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    expect(getByText("Goal Paused")).toBeTruthy();
    expect(queryByText("Goal Active")).toBeNull();
  });

  it("shows_sandbox_pill_when_confinement_is_effective", () => {
    const { getByText } = render(
      <StatusBar
        live={live({ sandboxMode: true, sandboxAvailable: true, sandboxEffective: true })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    expect(getByText("SANDBOX")).toBeTruthy();
  });

  it("badges the pill with how many permissions are wider than the default", () => {
    const { getByText } = render(
      <StatusBar
        live={live({
          sandboxMode: true,
          sandboxAvailable: true,
          sandboxEffective: true,
          sandboxPermissions: {
            ...DEFAULT_SANDBOX_PERMISSIONS,
            network: "allow",
            credential_read: true,
          },
        })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    // Not "SANDBOX": the badge is the point — a widened session must not look
    // identical to a default one at a glance.
    expect(getByText("SANDBOX +2")).toBeTruthy();
  });

  // Load-bearing half: a regression rendering sandboxMode instead of sandboxEffective
  // passes the test above and fails only here.
  it("hides_sandbox_pill_when_mode_is_on_but_host_cannot_enforce_it", () => {
    const { queryByText } = render(
      <StatusBar
        live={live({ sandboxMode: true, sandboxAvailable: false, sandboxEffective: false })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    expect(queryByText("SANDBOX")).toBeNull();
  });

  it("does_not_show_goal_pill_when_no_goal", () => {
    const { queryByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );
    expect(queryByText("Goal Active")).toBeNull();
    expect(queryByText("Goal Paused")).toBeNull();
  });
});

// Every pill with a modal behind it is a button for it. The cost pills carry
// the CostPanel range their own number belongs to, so the session pill cannot
// land on the monthly view.
describe("StatusBar pill clicks", () => {
  const COST_SNAPSHOT: StatusSnapshot = {
    ...SNAPSHOT,
    session_cost: "$1.20",
    accumulated_cost: "$48.10",
    monthly_cost: "$7.00",
    monthly_prompt_tokens: 500,
    monthly_completion_tokens: 200,
    monthly_request_count: 3,
  };

  function serve(snapshot: StatusSnapshot = SNAPSHOT, branches: unknown[] = []) {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "status_snapshot") return Promise.resolve(snapshot);
      if (cmd === "list_branches") return Promise.resolve(branches);
      return Promise.resolve(undefined);
    });
  }

  it("opens the cost panel on the range each cost pill's number belongs to", async () => {
    const onCostClick = vi.fn();
    serve(COST_SNAPSHOT);
    const { findByText, getByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
        onCostClick={onCostClick}
      />
    );

    const session = await findByText("$1.20");
    expect(session).toHaveAttribute("role", "button");
    fireEvent.click(session);
    expect(onCostClick).toHaveBeenLastCalledWith("session");

    fireEvent.click(getByText("$48.10"));
    expect(onCostClick).toHaveBeenLastCalledWith("all-time");

    fireEvent.click(getByText("$7.00"));
    expect(onCostClick).toHaveBeenLastCalledWith("month");
    // "M 700" is the same section as the monthly cost pill: a reader who
    // clicks a monthly token count is asking about the month.
    fireEvent.click(getByText("M 700"));
    expect(onCostClick).toHaveBeenLastCalledWith("month");
    expect(onCostClick).toHaveBeenCalledTimes(4);
  });

  it("opens the turn history from the token pills", async () => {
    const onTurnsClick = vi.fn();
    serve();
    const { findByText, getByText } = render(
      <StatusBar
        live={live({
          lastUsage: { prompt: 1200, completion: 340, total: 1540, estimated: false },
          sessionPromptTokens: 1200,
          sessionCompletionTokens: 340,
          sessionTotalTokens: 1540,
          sessionRequestCount: 1,
        })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
        onTurnsClick={onTurnsClick}
      />
    );

    fireEvent.click(await findByText("1.2k IN · 340 OUT"));
    fireEvent.click(getByText("S 1.5k"));
    expect(onTurnsClick).toHaveBeenCalledTimes(2);
  });

  it("opens the branch tree and the LSP config from their pills", async () => {
    const onBranchesClick = vi.fn();
    const onLspClick = vi.fn();
    serve({ ...SNAPSHOT, lsp_summary: "2 servers (rust-analyzer)" }, [
      {
        branch_id: "b1",
        tip_id: "t1",
        message_count: 4,
        is_active: true,
        preview: "Add the pill clicks",
      },
    ]);
    const { findByText, getByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        // Without a session path the bar fetches no branches at all, so the
        // pill under test never renders.
        sessionPath="/p/s.json"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
        onBranchesClick={onBranchesClick}
        onLspClick={onLspClick}
      />
    );

    fireEvent.click(await findByText("Add the pill clicks"));
    expect(onBranchesClick).toHaveBeenCalled();
    fireEvent.click(getByText("LSP 2 servers (rust-analyzer)"));
    expect(onLspClick).toHaveBeenCalled();
  });

  // The load-bearing half of the pair above: a pill whose modal cannot open
  // must stay inert. An `onClick` that does nothing still paints a pointer
  // cursor and a button role, which reads as a click that is broken.
  it("leaves a cost pill inert when nothing can open it", async () => {
    serve(COST_SNAPSHOT);
    const { findByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );

    const pill = await findByText("$1.20");
    expect(pill).not.toHaveAttribute("role");
    expect(pill).not.toHaveAttribute("tabindex");
  });

  it("opens the mode selector from every mode pill", async () => {
    const onModeClick = vi.fn();
    serve();
    const { findByText, getByText } = render(
      <StatusBar
        live={live({ planMode: true, autoApproveMode: true })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={true}
        recording={false}
        reloadTick={0}
        onModeClick={onModeClick}
      />
    );

    // One menu, three triggers: each pill points at the composer's selector
    // rather than growing a mode list of its own.
    fireEvent.click(await findByText("AGENT MODE (no approvals)"));
    fireEvent.click(getByText("PLAN MODE (read-only)"));
    fireEvent.click(getByText("AUTO-APPROVE (cwd)"));
    expect(onModeClick).toHaveBeenCalledTimes(3);
  });

  // That menu closes on any mousedown outside `[data-mode-menu]`, so a pill
  // without the marker would shut it on mousedown and reopen it on click — the
  // second click could never toggle it away.
  it("marks each mode pill as the mode menu's own trigger", async () => {
    serve();
    const { findByText, getByText } = render(
      <StatusBar
        live={live({ planMode: true, autoApproveMode: true })}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={true}
        recording={false}
        reloadTick={0}
      />
    );

    expect(
      (await findByText("AGENT MODE (no approvals)")).closest("[data-mode-menu]")
    ).toBeTruthy();
    expect(getByText("PLAN MODE (read-only)").closest("[data-mode-menu]")).toBeTruthy();
    expect(getByText("AUTO-APPROVE (cwd)").closest("[data-mode-menu]")).toBeTruthy();
  });

  it("opens the compaction settings from the CTX bar", async () => {
    const onContextClick = vi.fn();
    serve();
    const { findByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
        onContextClick={onContextClick}
      />
    );

    // The bar is the whole target, not just its label: the row carries the
    // button role and the click.
    const label = await findByText("CTX");
    expect(label.parentElement).toHaveAttribute("role", "button");
    fireEvent.click(label);
    expect(onContextClick).toHaveBeenCalledTimes(1);
  });

  it("leaves the CTX bar inert when nothing can open it", async () => {
    serve();
    const { findByText } = render(
      <StatusBar
        live={live()}
        cwd="/p"
        serverUrl="http://localhost:8080"
        model="m0"
        agentMode={false}
        recording={false}
        reloadTick={0}
      />
    );

    const label = await findByText("CTX");
    expect(label.parentElement).not.toHaveAttribute("role");
    expect(label.parentElement).not.toHaveAttribute("tabindex");
  });
});
