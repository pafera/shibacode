import { render, screen, fireEvent } from "@testing-library/react";
import { SubagentView } from "./SubagentView";
import { newSubagentRow } from "../lib/subagentPanel";

const row = (over = {}) => ({ ...newSubagentRow(3, "flash", "find the bug", Date.now()), ...over });

test("shows the task, prose, tool call and result of one subagent", () => {
  render(
    <SubagentView
      row={row({ promptTokens: 1200, completionTokens: 340, elapsedMs: 9000, status: "done" })}
      items={[
        { kind: "message", text: "Looking at **src/a.ts**.", reasoning: "let me read" },
        { kind: "tool_call", name: "grep", arguments: '{"pattern":"bug"}' },
        { kind: "tool_result", name: "grep", ok: true, output: "src/a.ts:1: bug" },
        { kind: "error", message: "permission denied" },
      ]}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("find the bug")).toBeInTheDocument();
  expect(screen.getByText("src/a.ts:1: bug")).toBeInTheDocument();
  expect(screen.getByText("permission denied")).toBeInTheDocument();
  // Header names the worker and its status line.
  expect(screen.getByText("subagent #3", { exact: false })).toBeInTheDocument();
  expect(screen.getByText(/1\.2k in/)).toBeInTheDocument();
  expect(screen.getByText("grep")).toBeInTheDocument();
});

test("back button closes the view", () => {
  const onClose = vi.fn();
  render(<SubagentView row={row({ status: "done" })} items={[]} onClose={onClose} />);
  fireEvent.click(screen.getByLabelText("Back to conversation"));
  expect(onClose).toHaveBeenCalled();
});

test("empty transcript says it is waiting", () => {
  render(<SubagentView row={row()} items={[]} onClose={() => {}} />);
  expect(screen.getByText(/waiting for subagent output/)).toBeInTheDocument();
});
