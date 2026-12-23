import { fireEvent, render, screen } from "@testing-library/react";
import { TasksPanel } from "./TasksPanel";
import type { PlanState } from "../hooks/useAgentStream";
import { useDockStore } from "../stores/dock";
import { defaultDockPrefs } from "../lib/dock";

const PLANS: PlanState[] = [
  {
    plan_id: "p1",
    tasks: [
      { task_id: "t1", description: "first task", status: "done", note: null },
      { task_id: "t2", description: "second task", status: "in_progress", note: "waiting" },
    ],
  },
];

beforeEach(() => {
  localStorage.clear();
  useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
});

test("collapsed by default: header only, no task list", () => {
  render(<TasksPanel plans={PLANS} />);
  expect(screen.getByText(/1\/2 tasks/)).toBeInTheDocument();
  expect(screen.queryByText("first task")).toBeNull();
});

test("clicking the header expands the task list", () => {
  render(<TasksPanel plans={PLANS} />);
  fireEvent.click(screen.getByText(/1\/2 tasks/));
  expect(screen.getByText("first task")).toBeInTheDocument();
  expect(screen.queryByLabelText("Resize tasks panel")).toBeNull();
});

test("the header carries the dock menu button that moves the panel to an edge", () => {
  render(<TasksPanel plans={PLANS} />);
  fireEvent.click(screen.getByLabelText("Move tasks panel"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Right" }));
  expect(useDockStore.getState().panels.tasks.edge).toBe("right");
  // The menu click must not collapse the panel.
  expect(screen.getByText(/1\/2 tasks/)).toBeInTheDocument();
});

test("a bottom-docked task list is height-capped so it cannot push the composer away", () => {
  render(<TasksPanel plans={PLANS} />);
  fireEvent.click(screen.getByText(/1\/2 tasks/));
  expect(screen.getByTestId("tasks-list").style.maxHeight).not.toBe("");
});

test("a side-docked task list drops the short-row cap and fills the strip", () => {
  useDockStore.getState().setEdge("tasks", "left");
  render(<TasksPanel plans={PLANS} />);
  fireEvent.click(screen.getByText(/1\/2 tasks/));
  expect(screen.getByTestId("tasks-list").style.maxHeight).toBe("");
});
