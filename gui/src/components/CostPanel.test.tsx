import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor, screen, within } from "@testing-library/react";
import { CostPanel, __clearCostSummaryCache, buildChartData } from "./CostPanel";
import type { CostSummaryRow as WireCostSummaryRow, SessionCostGroup } from "../types";

beforeEach(() => {
  __clearCostSummaryCache();
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "cost_summary")
      return Promise.resolve({ rows: [], total_cost_cents: 0, sessions: [], collapse: null });
    if (cmd === "get_budget_settings")
      return Promise.resolve({ daily_tokens: null, daily_cents: null, monthly_cents: null });
    return Promise.resolve(undefined);
  });
});

/** Serve one `cost_summary` payload for every range the panel asks about. */
function serveCostSummary(payload: unknown) {
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "cost_summary") return Promise.resolve(payload);
    if (cmd === "get_budget_settings")
      return Promise.resolve({ daily_tokens: null, daily_cents: null, monthly_cents: null });
    return Promise.resolve(undefined);
  });
}

/** Serve a per-month payload: the Session range asks the backend for one
 *  month's sessions at a time, and the answer names that month's tree. */
function serveCostSummaryByMonth(payloadFor: (month: string) => unknown) {
  invokeMock.mockImplementation((cmd: string, args?: { month?: string }) => {
    if (cmd === "cost_summary") return Promise.resolve(payloadFor(args?.month ?? ""));
    if (cmd === "get_budget_settings")
      return Promise.resolve({ daily_tokens: null, daily_cents: null, monthly_cents: null });
    return Promise.resolve(undefined);
  });
}

describe("CostPanel", () => {
  it("shows the cached summary on reopen before the refetch resolves", async () => {
    const first = render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("cost_summary", expect.anything()));
    await waitFor(() => expect(screen.queryByText(/Loading/i)).not.toBeInTheDocument());
    first.unmount();
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "cost_summary" ? new Promise(() => {}) : Promise.resolve({})
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);
    expect(screen.queryByText(/Loading/i)).not.toBeInTheDocument();
  });

  it("renders as a labeled dialog", async () => {
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  });

  // The Session range must name *this* session: the backend scopes the
  // query's "which one am I" answer by the id, so a wrapper that drops the
  // argument cannot mark the current row or pin it to the top. It also names
  // the one month the toolbar is on, which is what scopes the query in SQL.
  it("asks for this session's rows in the Session range", async () => {
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("cost_summary", {
        range: "session",
        sessionId: "s1",
        month: monthKeyOf(0),
        refresh: false,
      })
    );
  });

  // The status-bar pills open the panel on the section they came from, so the
  // first fetch has to be that range's, not the default Session one.
  it("opens on the range it was asked for", async () => {
    render(
      <CostPanel
        serverUrl="x"
        model="m"
        cwd="/p"
        sessionId="s1"
        initialView="month"
        onClose={vi.fn()}
      />
    );
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("cost_summary", {
        range: "month",
        sessionId: "s1",
        month: "",
        refresh: false,
      })
    );
    // The header names the range the table is showing, so a pill that lands on
    // the wrong one is visible without reading a row.
    expect(await screen.findByText(/Range: All Months/)).toBeInTheDocument();
  });

  // RTL coverage behind the guard's substring-only floor.
  it("closes on Escape", async () => {
    const onClose = vi.fn();
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={onClose} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  // The Monthly range used to spend the chart box's whole height on recharts'
  // own wrapping legend, so a range with a few dozen models drew no visible
  // plot at all. The legend is a table beside the chart now, one row per model
  // the chart plots.
  it("names the plotted models in a legend table beside the chart", async () => {
    serveCostSummary({
      rows: [
        detail({ model: "a", cost_cents: 500 }),
        detail({ model: "b", cost_cents: 100 }),
      ],
      total_cost_cents: 600,
      sessions: [],
      collapse: null,
    });
    render(
      <CostPanel
        serverUrl="x"
        model="m"
        cwd="/p"
        sessionId="s1"
        initialView="month"
        onClose={vi.fn()}
      />
    );

    const legend = await screen.findByTestId("chart-legend");
    expect(within(legend).getByText("Model")).toBeInTheDocument();
    // Costliest first: the row names its model, the route it ran on, what it
    // cost and the tokens beside it.
    const rows = within(legend).getAllByTestId("chart-legend-row");
    expect(rows.map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ["a", "openrouter", "$5.00", "15"],
      ["b", "openrouter", "$1.00", "15"],
    ]);
  });
});

const detail = (over: Partial<WireCostSummaryRow>): WireCostSummaryRow => ({
  year_month: "2026-09-01",
  server_url: "openrouter",
  model: "m",
  prompt_tokens: 10,
  completion_tokens: 5,
  cached_prompt_tokens: 0,
  cost_cents: 250,
  cost_label: "$2.50",
  session_paths: [],
  ...over,
});

const NOW = new Date();
const CUR_YM = `${NOW.getFullYear()}-${String(NOW.getMonth() + 1).padStart(2, "0")}`;
const CUR_STARTED_AT = `${CUR_YM}-01T14:03:00Z`;

const monthLabelOf = (offset: number): string =>
  new Date(NOW.getFullYear(), NOW.getMonth() - offset, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

/** `YYYY-MM` for the month `offset` months before the current one. */
const monthKeyOf = (offset: number): string => {
  const d = new Date(NOW.getFullYear(), NOW.getMonth() - offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const prevMonthUnix = (day = 15): number => {
  const d = new Date(NOW.getFullYear(), NOW.getMonth() - 1, day, 12, 0, 0);
  return Math.floor(d.getTime() / 1000);
};

/** One session of the tree, with two subagents that share a provider+model
 *  pair — which is exactly what a per-subagent row has to keep apart. */
function sessionGroup(over: Partial<SessionCostGroup> = {}): SessionCostGroup {
  return {
    session_id: "s1",
    session_path: "",
    project: "shibacode",
    cwd: "/Users/x/shibacode",
    started_at: CUR_STARTED_AT,
    // 0 on purpose: the label then comes from `started_at`, so the assertion
    // below does not depend on the test machine's timezone.
    started_unix: 0,
    is_current: true,
    initial_prompt: "Add a field called subagent_session_id",
    // Deliberately not one of `rows` below: the row's Provider and Model cells
    // name the session's *first turn*, and a fixture that reused the aggregate
    // could not tell the two apart.
    first_turn_server_url: "first.example",
    first_turn_model: "deepseek-chat",
    rows: [detail({ year_month: null, server_url: "own.example", model: "deepseek-chat" })],
    subagents: [
      {
        subagent_id: 0,
        server_url: "sub.example",
        model: "deepseek-chat",
        prompt_tokens: 100,
        completion_tokens: 20,
        cached_prompt_tokens: 50,
        cost_cents: 12,
        cost_label: "$0.12",
      },
      {
        subagent_id: 1,
        server_url: "sub.example",
        model: "deepseek-chat",
        prompt_tokens: 40,
        completion_tokens: 5,
        cached_prompt_tokens: 0,
        cost_cents: 3,
        cost_label: "$0.03",
      },
    ],
    total_cost_cents: 265,
    prompt_tokens: 150,
    completion_tokens: 30,
    cached_prompt_tokens: 50,
    ...over,
  };
}

const summary = (sessions: SessionCostGroup[], hasOlder?: boolean) => ({
  rows: [],
  total_cost_cents: sessions.reduce((n, g) => n + g.total_cost_cents, 0),
  sessions,
  collapse: null,
  ...(hasOlder === undefined ? {} : { has_older: hasOlder }),
});

// The Session range is a tree: one session per row, its own rows and its
// subagents underneath. Nothing is spent until the reader expands it, so a
// long history stays readable and a subagent's spend is never folded into the
// session's own line without being visible.
describe("CostPanel session tree", () => {
  it("lists sessions from every project, each labelled with its own", async () => {
    serveCostSummary(
      summary([
        sessionGroup(),
        sessionGroup({
          session_id: "s2",
          is_current: false,
          project: "other-project",
          cwd: "/Users/x/other-project",
          initial_prompt: "An older session",
          rows: [],
          subagents: [],
        }),
      ])
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    expect(await screen.findByText("shibacode")).toBeInTheDocument();
    expect(screen.getByText("other-project")).toBeInTheDocument();
    expect(screen.getByLabelText("expand s2")).toBeInTheDocument();
  });

  it("shows each session's start time and keeps its rows behind the expander", async () => {
    serveCostSummary(summary([sessionGroup()]));
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    expect(await screen.findByText(`${CUR_YM.slice(5)}-01 14:03`)).toBeInTheDocument();
    expect(screen.getByText("Start")).toBeInTheDocument();
    expect(screen.getByText(/Add a field called subagent_session_id/)).toBeInTheDocument();
    // Collapsed: neither the session's own row nor its subagents are drawn.
    expect(screen.queryByText("own.example")).not.toBeInTheDocument();
    expect(screen.queryByText("sub.example")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("expand s1"));

    expect(screen.getByText("own.example")).toBeInTheDocument();
    expect(screen.getByText(/Subagents \(2\)/)).toBeInTheDocument();
    // Two subagents on one provider+model pair are two rows, each with its
    // own tokens and cost.
    expect(screen.getAllByText("sub.example")).toHaveLength(2);
    expect(screen.getByText("$0.12")).toBeInTheDocument();
    expect(screen.getByText("$0.03")).toBeInTheDocument();
    expect(screen.getByText("100")).toBeInTheDocument();
    expect(screen.getByText("40")).toBeInTheDocument();
  });

  // The project used to sit in the Provider cell beside the prompt, so the two
  // fought over one track's width and the tag lost. It is its own column now,
  // left of Provider. jsdom lays nothing out, so this pins what is assertable
  // there: a separate cell, ahead of the prompt's, and one cell per column on
  // every row — which is what keeps the columns lined up.
  it("gives the project its own column to the left of the provider", async () => {
    serveCostSummary(summary([sessionGroup()]));
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    const header = (await screen.findByText("Project")).parentElement!;
    const project = screen.getByText("shibacode");
    const label = screen.getByText(/Add a field called subagent_session_id/);

    expect(label.parentElement?.contains(project)).toBe(false);
    expect(
      project.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    const row = label.parentElement!.parentElement!;
    expect(row.children).toHaveLength(header.children.length);

    expect(project).toHaveStyle({ whiteSpace: "nowrap", textOverflow: "ellipsis" });
    expect(label).toHaveStyle({ minWidth: 0, whiteSpace: "nowrap", textOverflow: "ellipsis" });
  });

  // The prompt is the session's identity, not a provider, so it has a column of
  // its own. The two cells beside it name the route the session's *first turn*
  // ran on — the one route a session can be said to have opened on, since its
  // own rows run to many.
  it("gives the prompt its own column and names the first turn's route beside it", async () => {
    serveCostSummary(summary([sessionGroup()]));
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    const header = (await screen.findByText("Project")).parentElement!;
    const heads = [...header.children].map((c) => c.textContent);
    expect(heads.slice(1, 6)).toEqual(["Start", "Project", "Prompt", "Provider", "Model"]);

    const label = screen.getByText(/Add a field called subagent_session_id/);
    const row = label.parentElement!.parentElement!;
    const promptCell = label.parentElement!;

    // The prompt cell sits one column in from the checkbox, under the Prompt header.
    expect(row.children[3]).toBe(promptCell);
    expect(row.children[4].textContent).toBe("first.example");
    expect(row.children[5].textContent).toBe("deepseek-chat");
    // Both cells say which route they are naming; a bare provider under the
    // Provider header would read as the session's only one.
    expect(row.children[4]).toHaveAttribute("title", "First turn: first.example");
    // ...and it is the first turn's route, not the aggregate of its own rows.
    expect(row.children[4].textContent).not.toBe("own.example");
  });

  // The session the panel is open in is listed before it has recorded a round
  // trip, and it has no first turn to name: both cells stay empty rather than
  // borrowing one from somewhere else.
  it("leaves provider and model empty for a session with no rows yet", async () => {
    serveCostSummary(
      summary([
        sessionGroup({
          session_id: "s-new",
          first_turn_server_url: "",
          first_turn_model: "",
          rows: [],
          subagents: [],
        }),
      ])
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s-new" onClose={vi.fn()} />);

    const row = (await screen.findByText(/Add a field called subagent_session_id/)).parentElement!
      .parentElement!;
    expect(row.children[4].textContent).toBe("");
    expect(row.children[5].textContent).toBe("");
  });

  // Cost is the number the reader comes for, so it sits immediately right of the
  // model that incurred it rather than past the token counts. The header array
  // and the grid track strings are that one order written twice, which is what
  // this catches drifting apart.
  it("puts the cost column immediately right of the model column", async () => {
    serveCostSummary(summary([sessionGroup()]));
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    const header = (await screen.findByText("Project")).parentElement!;
    const heads = [...header.children].map((c) => c.textContent);
    const model = heads.indexOf("Model");
    expect(model).toBeGreaterThan(-1);
    expect(heads[model + 1]).toBe("Cost");

    // The session row's own cost cell is under that header, not at the end.
    const row = screen.getByText(/Add a field called subagent_session_id/).parentElement!
      .parentElement!;
    expect(row.children).toHaveLength(heads.length);
    expect(row.children[model + 1].textContent).toMatch(/\$/);
  });

  // A session whose file is gone arrives with no path and no prompt (the
  // backend only sets either from the file): its prompt area says so,
  // instead of showing the bare id as if nothing were missing. A session
  // still on disk with no recorded prompt keeps the old fallbacks, as does
  // the current one before its file is first written.
  it("says 'No longer on disk' in the prompt area for a session gone from disk", async () => {
    serveCostSummary(
      summary([
        sessionGroup({
          session_id: "gone",
          session_path: "",
          is_current: false,
          initial_prompt: null,
          rows: [],
          subagents: [],
        }),
        sessionGroup({
          session_id: "ondisk",
          session_path: "/sessions/ondisk.json",
          is_current: false,
          initial_prompt: null,
          rows: [],
          subagents: [],
        }),
        sessionGroup({
          session_id: "fresh",
          session_path: "",
          is_current: true,
          initial_prompt: null,
          rows: [],
          subagents: [],
        }),
      ]),
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="fresh" onClose={vi.fn()} />);

    const goneLabel = await screen.findByText("No longer on disk");
    expect(goneLabel).toHaveAttribute("title", "No longer on disk");
    // Still on disk but never recorded a prompt: the id, not the gone label.
    expect(screen.getByText("ondisk")).toBeInTheDocument();
    expect(screen.getByText("fresh")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("expand gone"));
    const detail = screen.getByText("Initial prompt:").parentElement!;
    expect(detail.textContent).toContain("No longer on disk");
    expect(detail.textContent).not.toContain("(not recorded)");

    fireEvent.click(screen.getByLabelText("expand ondisk"));
    const ondiskDetail = screen.getAllByText("Initial prompt:")[1].parentElement!;
    expect(ondiskDetail.textContent).toContain("(not recorded)");
  });

  it("expands one session without expanding another", async () => {
    serveCostSummary(
      summary([
        sessionGroup(),
        sessionGroup({
          session_id: "s2",
          is_current: false,
          initial_prompt: "An older session",
          rows: [detail({ year_month: null, server_url: "other.example", model: "m2" })],
          subagents: [],
        }),
      ])
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    fireEvent.click(await screen.findByLabelText("expand s1"));

    expect(screen.getByText("own.example")).toBeInTheDocument();
    expect(screen.queryByText("other.example")).not.toBeInTheDocument();
    expect(screen.getByLabelText("expand s2")).toBeInTheDocument();
  });

  // The Session range fetches one month at a time: the backend scopes the
  // query in SQL, so the panel only ever holds the month the toolbar is on.
  it("shows only the current month's sessions and pages back with the bottom toolbar", async () => {
    const current = summary([sessionGroup()], true);
    const previous = summary(
      [
        sessionGroup({
          session_id: "old",
          is_current: false,
          initial_prompt: "Last month's session",
          started_at: "",
          started_unix: prevMonthUnix(),
          rows: [],
          subagents: [],
        }),
      ],
      false,
    );
    serveCostSummaryByMonth((month) =>
      month === monthKeyOf(1) ? previous : current,
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    expect(await screen.findByText("Add a field called subagent_session_id")).toBeInTheDocument();
    expect(screen.queryByText("Last month's session")).not.toBeInTheDocument();

    const toolbar = screen.getByTestId("session-month-toolbar");
    expect(within(toolbar).getByText(monthLabelOf(0))).toBeInTheDocument();
    expect(within(toolbar).getByLabelText("Next month")).toBeDisabled();
    const prev = within(toolbar).getByLabelText("Previous month");
    expect(prev).toBeEnabled();

    fireEvent.click(prev);
    expect(await screen.findByText("Last month's session")).toBeInTheDocument();
    expect(screen.queryByText("Add a field called subagent_session_id")).not.toBeInTheDocument();
    expect(within(toolbar).getByText(monthLabelOf(1))).toBeInTheDocument();
    expect(within(toolbar).getByLabelText("Previous month")).toBeDisabled();
    expect(within(toolbar).getByLabelText("Next month")).toBeEnabled();

    // Paging back asks the backend for that month, not for another slice of
    // one big answer.
    expect(invokeMock).toHaveBeenCalledWith("cost_summary", {
      range: "session",
      sessionId: "s1",
      month: monthKeyOf(1),
      refresh: false,
    });

    fireEvent.click(within(toolbar).getByLabelText("Next month"));
    expect(await screen.findByText("Add a field called subagent_session_id")).toBeInTheDocument();
    expect(screen.queryByText("Last month's session")).not.toBeInTheDocument();
  });

  it("shows the viewed month's total in the header", async () => {
    serveCostSummaryByMonth((month) =>
      month === monthKeyOf(1)
        ? summary([sessionGroup({ session_id: "old", total_cost_cents: 100, started_unix: prevMonthUnix(), rows: [], subagents: [] })], false)
        : summary([sessionGroup({ total_cost_cents: 265 })], true),
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    expect(await screen.findByText("$2.65", { selector: "strong" })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Previous month"));
    expect(await screen.findByText("$1.00", { selector: "strong" })).toBeInTheDocument();
  });

  it("says the month is empty and still offers paging when the current month has no sessions", async () => {
    serveCostSummaryByMonth((month) =>
      month === monthKeyOf(1)
        ? summary(
          [
            sessionGroup({
              session_id: "old",
              is_current: false,
              initial_prompt: "Last month's session",
              started_at: "",
              started_unix: prevMonthUnix(),
              rows: [],
              subagents: [],
            }),
          ],
          false,
        )
        : summary([], true),
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    expect(await screen.findByText(`No sessions in ${monthLabelOf(0)}.`)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Previous month"));
    expect(await screen.findByText("Last month's session")).toBeInTheDocument();
  });

  // A refetch over rows already on screen keeps them where they are and only
  // says so quietly, instead of blanking the table to "Loading…".
  it("keeps the cached table visible and marks the refetch as refreshing", async () => {
    serveCostSummary(summary([sessionGroup()], false));
    const first = render(
      <CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />,
    );
    expect(await screen.findByText("Add a field called subagent_session_id")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/refreshing/)).not.toBeInTheDocument());
    first.unmount();

    // Reopen with the refetch never answering: the cached table stays and the
    // header says a newer answer is on its way.
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "cost_summary" ? new Promise(() => {}) : Promise.resolve({})
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);
    expect(screen.getByText("Add a field called subagent_session_id")).toBeInTheDocument();
    expect(screen.queryByText(/Loading/)).not.toBeInTheDocument();
    expect(screen.getByTestId("cost-refreshing")).toBeInTheDocument();
  });

  it("hides the month toolbar outside the Session tab", async () => {
    serveCostSummary({
      rows: [],
      total_cost_cents: 0,
      sessions: [],
      collapse: null,
    });
    render(
      <CostPanel
        serverUrl="x"
        model="m"
        cwd="/p"
        sessionId="s1"
        initialView="month"
        onClose={vi.fn()}
      />,
    );
    expect(await screen.findByText(/Range: All Months/)).toBeInTheDocument();
    expect(screen.queryByTestId("session-month-toolbar")).not.toBeInTheDocument();
  });
});

// Each chart row carries both metrics under the key the tooltip reads them by,
// so a payload entry and its numbers cannot drift apart.
describe("buildChartData", () => {
  it("plots each series' cost under that series' dataKey, with its tokens beside it", () => {
    const data = buildChartData([detail({})], "daily");
    if (data?.type !== "line") throw new Error("expected a line chart");
    expect(data.keys).toEqual(["openrouter|m"]);
    expect(data.data[0]["openrouter|m"]).toBe(250);
    expect(data.data[0].costs).toEqual({
      "openrouter|m": { cents: 250, label: "$2.50" },
    });
    expect(data.data[0].tokens).toEqual({ "openrouter|m": 15 });
  });

  it("gives the all-time bar chart one cost per model, under the bar's dataKey", () => {
    const data = buildChartData(
      [detail({ model: "other", cost_cents: 0, cost_label: "1.2M tokens" })],
      "all-time"
    );
    if (data?.type !== "bar") throw new Error("expected a bar chart");
    expect(data.data[0].cost).toBe(0);
    expect(data.data[0].costs).toEqual({ cost: { cents: 0, label: "1.2M tokens" } });
    expect(data.data[0].tokens).toEqual({ cost: 15 });
  });

  it("returns nothing for a range that draws no chart", () => {
    expect(buildChartData([detail({})], "session")).toBeNull();
    expect(buildChartData([], "daily")).toBeNull();
  });

  // Nine rows fit beside the chart. A dozen models used to mean a dozen
  // wrapping legend labels, which is what left the plot nowhere to draw.
  it("plots only the nine costliest models and counts the rest", () => {
    const rows = Array.from({ length: 12 }, (_, i) =>
      detail({ model: `m${i}`, cost_cents: i + 1, prompt_tokens: i + 1, completion_tokens: 0 })
    );
    const data = buildChartData(rows, "month");
    if (data?.type !== "line") throw new Error("expected a line chart");

    expect(data.keys).toEqual([
      "openrouter|m11", "openrouter|m10", "openrouter|m9", "openrouter|m8",
      "openrouter|m7", "openrouter|m6", "openrouter|m5", "openrouter|m4",
      "openrouter|m3",
    ]);
    expect(data.hidden).toBe(3);
    // The legend describes the lines the chart draws, and nothing else: a row
    // for a model with no line, or a line with no row, would be a reader's
    // only clue that the two disagree.
    expect(data.legend.map((l) => l.model)).toEqual([
      "m11", "m10", "m9", "m8", "m7", "m6", "m5", "m4", "m3",
    ]);
    expect(data.data[0]["openrouter|m0"]).toBeUndefined();
    expect(Object.keys(data.data[0].costs as object)).toEqual(data.keys);
    expect(Object.keys(data.data[0].tokens as object)).toEqual(data.keys);
  });

  // A route nobody prices has no dollars to rank by, but its line is still
  // plotted — so tokens decide, and the legend row shows no dollar figure
  // rather than a "$0.00" that would read as free.
  it("ranks by tokens when no route has a dollar cost", () => {
    const data = buildChartData(
      [
        detail({ model: "small", cost_cents: 0, prompt_tokens: 1, completion_tokens: 0 }),
        detail({ model: "big", cost_cents: 0, prompt_tokens: 900, completion_tokens: 0 }),
      ],
      "month"
    );
    if (data?.type !== "line") throw new Error("expected a line chart");
    expect(data.legend.map((l) => l.model)).toEqual(["big", "small"]);
    expect(data.legend[0].cents).toBe(0);
    expect(data.hidden).toBe(0);
  });

  it("splits each legend row into its provider, its model and its totals", () => {
    const data = buildChartData([detail({})], "daily");
    if (data?.type !== "line") throw new Error("expected a line chart");
    expect(data.legend).toEqual([
      { key: "openrouter|m", provider: "openrouter", model: "m", tokens: 15, cents: 250 },
    ]);
  });
});

// Cost/100M is the `/costs` dialog's column: what a row's blended work costs
// per 100M tokens, so two routes with different prompt/completion/cache mixes
// compare on one number. It replaced Cache Miss %, whose share the Cache Hit %
// cell beside it already states.
describe("CostPanel Cost/100M column", () => {
  /** The panel in a range that draws a flat table rather than the session tree. */
  const flat = () =>
    render(
      <CostPanel
        serverUrl="x"
        model="m"
        cwd="/p"
        sessionId="s1"
        initialView="daily"
        onClose={vi.fn()}
      />
    );

  const serveRows = (rows: WireCostSummaryRow[]) =>
    serveCostSummary({
      rows,
      total_cost_cents: rows.reduce((n, r) => n + r.cost_cents, 0),
      sessions: [],
      collapse: null,
    });

  /** The table's own container. The chart legend beside it names models and
   *  prints their costs too, so a query for either has to be scoped here or it
   *  matches the legend as well. */
  async function tableScope(): Promise<HTMLElement> {
    const cell = await screen.findByText("Cost/100M");
    return cell.parentElement!.parentElement! as HTMLElement;
  }

  it("names the last column Cost/100M and no longer Cache Miss %", async () => {
    serveRows([detail({})]);
    flat();

    const header = (await screen.findByText("Cost/100M")).parentElement!;
    const heads = [...header.children].map((c) => c.textContent);
    expect(heads).toContain("Cache Hit %");
    expect(heads).not.toContain("Cache Miss %");
    expect(heads[heads.length - 1]).toBe("Cost/100M");
  });

  // $1.00 over 1M tokens is $100 per 100M — the same arithmetic the TUI's
  // `per_100m` asserts, so the two dialogs quote one number.
  it("shows what the row's blended tokens cost per 100M", async () => {
    serveRows([
      detail({ prompt_tokens: 1_000_000, completion_tokens: 0, cost_cents: 100, cost_label: "$1.00" }),
    ]);
    flat();

    const table = await tableScope();
    expect(within(table).getByText("$100.00")).toBeInTheDocument();
    // The cost cell is still its own figure, not the per-100M one.
    expect(within(table).getByText("$1.00")).toBeInTheDocument();
  });

  // A row with nothing to divide by gets a dash: no tokens to scale the cost
  // over, or no dollars to scale — an unpriced route's label names the units it
  // bills in, and a `$0.00` there would read as free.
  it("shows a dash when the row has no tokens or no dollars", async () => {
    serveRows([
      detail({ model: "no-tokens", prompt_tokens: 0, completion_tokens: 0 }),
      detail({ model: "unpriced", cost_cents: 0, cost_label: "1.2M tokens" }),
    ]);
    flat();

    // The rows arrive with the cost_summary response, not with the header.
    const table = await tableScope();
    const perCell = (model: string) => {
      const row = within(table).getByText(model).parentElement!;
      return [...row.children][[...row.children].length - 1].textContent;
    };
    expect(perCell("no-tokens")).toBe("—");
    expect(perCell("unpriced")).toBe("—");
  });

  // A session's price is what the whole session cost over the tokens the whole
  // session moved — its own rows and its subagents' — not one child's route.
  it("prices a session head off its total and each child off its own row", async () => {
    serveCostSummary(
      summary([
        sessionGroup({
          total_cost_cents: 300,
          prompt_tokens: 1_000_000,
          completion_tokens: 0,
          rows: [],
        }),
      ])
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    const label = await screen.findByText(/Add a field called subagent_session_id/);
    const head = label.parentElement!.parentElement!;
    expect([...head.children][[...head.children].length - 1].textContent).toBe("$300.00");

    fireEvent.click(screen.getByLabelText("expand s1"));

    // Subagent 0: $0.12 over 120 tokens. Subagent 1: $0.03 over 45 tokens.
    expect(screen.getByText("$100000.00")).toBeInTheDocument();
    expect(screen.getByText("$66666.67")).toBeInTheDocument();
  });
});

// Checking a row selects the session files behind it; shift-click extends
// that to every row between the two clicks.
describe("CostPanel session selection for deletion", () => {
  const serveForDelete = (payload: unknown) => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cost_summary") return Promise.resolve(payload);
      if (cmd === "delete_sessions") return Promise.resolve([]);
      if (cmd === "get_budget_settings")
        return Promise.resolve({ daily_tokens: null, daily_cents: null, monthly_cents: null });
      if (cmd === "list_projects") return Promise.resolve([]);
      if (cmd === "list_sessions_paginated")
        return Promise.resolve({ sessions: [], total_count: 0 });
      return Promise.resolve(undefined);
    });
  };

  it("shift-click selects the session range and deletes exactly those files", async () => {
    serveForDelete(
      summary([
        sessionGroup({
          session_id: "s1",
          session_path: "/sessions/s1.json",
          is_current: true,
          initial_prompt: "Current session",
        }),
        sessionGroup({
          session_id: "s2",
          session_path: "/sessions/s2.json",
          is_current: false,
          initial_prompt: "Second session",
          total_cost_cents: 260,
        }),
        sessionGroup({
          session_id: "s3",
          session_path: "/sessions/s3.json",
          is_current: false,
          initial_prompt: "Third session",
        }),
        sessionGroup({
          session_id: "s4",
          session_path: "/sessions/s4.json",
          is_current: false,
          initial_prompt: "Fourth session",
        }),
      ]),
    );
    render(<CostPanel serverUrl="x" model="m" cwd="/p" sessionId="s1" onClose={vi.fn()} />);

    // The open session is locked by its own tab, so it cannot be picked — and
    // the box says why instead of looking like a dead click.
    const currentBox = await screen.findByLabelText("Select session s1");
    expect(currentBox).toBeDisabled();
    expect(currentBox.closest("label")?.title).toMatch(/open/);

    // Clicking elsewhere on a selectable row (its cost cell, not the ~14px
    // box) selects it too — the box cell is too small to aim at alone.
    fireEvent.click(screen.getByText("$2.60"));
    expect(await screen.findByText("1 selected")).toBeInTheDocument();
    fireEvent.click(screen.getByText("$2.60"));
    expect(screen.queryByText("1 selected")).toBeNull();

    fireEvent.click(screen.getByLabelText("Select session s2"));
    expect(await screen.findByText("1 selected")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Select session s4"), { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    expect(screen.getByLabelText("Select session s2")).toBeChecked();
    expect(screen.getByLabelText("Select session s3")).toBeChecked();
    expect(screen.getByLabelText("Select session s4")).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete 3 sessions?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("delete_sessions", {
        paths: ["/sessions/s2.json", "/sessions/s3.json", "/sessions/s4.json"],
      }),
    );
  });

  it("a period total selects every session with spend in that period, shift-click extends", async () => {
    const total = (
      year_month: string,
      session_paths: string[],
    ): WireCostSummaryRow =>
      detail({ year_month, server_url: "", model: "", session_paths });
    serveForDelete({
      rows: [
        detail({ year_month: "2026-09", model: "sep" }),
        total("2026-09", ["/sessions/a.json", "/sessions/b.json"]),
        detail({ year_month: "2026-08", model: "aug" }),
        total("2026-08", ["/sessions/c.json"]),
      ],
      total_cost_cents: 1000,
      sessions: [],
      collapse: null,
    });
    render(
      <CostPanel
        serverUrl="x"
        model="m"
        cwd="/p"
        sessionId="s1"
        initialView="month"
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByLabelText("Select sessions for 2026-09"));
    expect(await screen.findByText("2 selected")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Select sessions for 2026-08"), { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("delete_sessions", {
        paths: ["/sessions/a.json", "/sessions/b.json", "/sessions/c.json"],
      }),
    );
  });
});
