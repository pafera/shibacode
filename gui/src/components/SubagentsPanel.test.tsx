import { render, screen, fireEvent } from "@testing-library/react";
import { SubagentsPanel, formatSummaryLine, formatStatusLine } from "./SubagentsPanel";
import { newSubagentRow, pushSample } from "../lib/subagentPanel";
import { useDockStore } from "../stores/dock";
import { defaultDockPrefs } from "../lib/dock";

const row = (id: number, over = {}) => ({ ...newSubagentRow(id, "flash", `task ${id}`, Date.now()), ...over });

const header = () =>
  (screen.getByText(/in out|subagents?/).closest('[role="button"]') as HTMLElement);

beforeEach(() => {
  localStorage.clear();
  useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
});

test("hidden when nothing is running", () => {
  const { container } = render(<SubagentsPanel rows={{ 1: row(1, { status: "done", elapsedMs: 1000 }) }} outputs={{}} />);
  expect(container.firstChild).toBeNull();
});

test("collapsed by default: one summary line, no cards", () => {
  render(<SubagentsPanel rows={{ 1: row(1, { promptTokens: 1500 }), 2: row(2) }} outputs={{}} />);
  expect(header()).toHaveTextContent("2 subagents");
  expect(header()).toHaveTextContent("1.5k in");
  expect(screen.queryByRole("list")).toBeNull();
});

test("header click expands into one card per subagent with task and action", () => {
  render(<SubagentsPanel rows={{ 1: row(1, { action: "grep(pattern=x)" }), 2: row(2) }} outputs={{ 2: { text: "hello\nworld", thinking: "", tokenCount: null } }} />);
  fireEvent.click(header());
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("task 1")).toBeInTheDocument();
  expect(screen.getByText("grep(pattern=x)")).toBeInTheDocument();
});

test("clicking a card opens its transcript; the viewing card is marked pressed", () => {
  const onSelect = vi.fn();
  const { rerender } = render(
    <SubagentsPanel rows={{ 1: row(1), 2: row(2) }} outputs={{}} onSelect={onSelect} />,
  );
  fireEvent.click(header());
  fireEvent.click(screen.getByLabelText("Open subagent 2 transcript"));
  expect(onSelect).toHaveBeenCalledWith(2);
  rerender(<SubagentsPanel rows={{ 1: row(1), 2: row(2) }} outputs={{}} viewingId={2} onSelect={onSelect} />);
  expect(screen.getByLabelText("Open subagent 2 transcript")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("Open subagent 1 transcript")).toHaveAttribute("aria-pressed", "false");
});

test("the header carries the dock menu button that moves the panel to an edge", () => {
  render(<SubagentsPanel rows={{ 1: row(1) }} outputs={{}} />);
  fireEvent.click(screen.getByLabelText("Move subagents panel"));
  expect(screen.getByRole("menu")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("menuitem", { name: "Left" }));
  expect(useDockStore.getState().panels.subagents.edge).toBe("left");
  expect(header()).toBeInTheDocument();
});

test("a bottom-docked panel lays cards out in a grid with a capped height", () => {
  render(<SubagentsPanel rows={{ 1: row(1), 2: row(2) }} outputs={{}} />);
  fireEvent.click(header());
  const list = screen.getByRole("list");
  expect(list.style.gridTemplateColumns).toBe("repeat(2, minmax(0, 1fr))");
  expect(list.style.maxHeight).not.toBe("");
});

test("a side-docked panel reorients to one card per row and fills its height", () => {
  useDockStore.getState().setEdge("subagents", "right");
  render(<SubagentsPanel rows={{ 1: row(1), 2: row(2) }} outputs={{}} />);
  fireEvent.click(header());
  const list = screen.getByRole("list");
  expect(list.style.gridTemplateColumns).toBe("minmax(0, 1fr)");
  // No short-row cap on a side strip: the dock divider gives the panel height.
  expect(list.style.maxHeight).toBe("");
});

test("formatSummaryLine: running count only when some finished; rsn/s only with reasoning", () => {
  const base = { total: 3, running: 2, longestMs: 102_000, promptTokens: 48_200, completionTokens: 6_100, outPerSec: 124, rsnPerSec: 310, anyReasoning: true, costMillicents: 16_000 };
  expect(formatSummaryLine(base)).toBe("3 subagents · 2 running · 1:42 · 48.2k in · 6.1k out · 124 out/s · 310 rsn/s · $0.16");
  expect(formatSummaryLine({ ...base, running: 3, anyReasoning: false })).toBe("3 subagents · 1:42 · 48.2k in · 6.1k out · 124 out/s · $0.16");
  expect(formatSummaryLine({ ...base, costMillicents: null })).toBe("3 subagents · 2 running · 1:42 · 48.2k in · 6.1k out · 124 out/s · 310 rsn/s");
});

test("formatStatusLine renders the card's live status line with cost", () => {
  const now = 500_000;
  const r = {
    ...newSubagentRow(1, "flash", "t", now - 141_000),
    promptTokens: 1_268_000,
    completionTokens: 48_800,
    reasoningTokens: 100,
    costMillicents: 16_000,
  };
  const live = {
    ...r,
    rsnSamples: pushSample([], 528 * 5, now - 2000),
  };
  expect(formatStatusLine(live, 0, 528, now)).toBe("2:21 · 1268k in · 48.8k out · 0 out/s · 528 rsn/s · $0.16");
  // No price on the route: the cost segment is dropped rather than shown as $0.00.
  expect(formatStatusLine({ ...live, costMillicents: null }, 0, 528, now)).toBe("2:21 · 1268k in · 48.8k out · 0 out/s · 528 rsn/s");
  // Finished: no live rates, elapsed frozen.
  expect(formatStatusLine({ ...live, status: "done", elapsedMs: 141_000 }, 0, 0, now)).toBe("2:21 · 1268k in · 48.8k out · $0.16");
});
