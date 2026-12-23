import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { BackgroundJobsPanel, BackgroundJobsView } from "./BackgroundJobsPanel";
import type { BackgroundJobDto } from "../types";

const job = (id: number, over: Partial<BackgroundJobDto> = {}): BackgroundJobDto =>
  ({ id, command: `cmd ${id}`, status: "running", exitCode: null, elapsedMs: 5000, tail: "", ...over });

test("hidden when nothing is running", () => {
  const { container } = render(<BackgroundJobsView jobs={[job(1, { status: "finished", exitCode: 0 })]} />);
  expect(container.firstChild).toBeNull();
});

test("collapsed: header and one row per running job", () => {
  render(<BackgroundJobsView jobs={[job(1), job(2), job(3, { status: "finished", exitCode: 0 })]} />);
  expect(screen.getByRole("button", { expanded: false })).toHaveTextContent("2 background jobs running");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
});

test("running rows preview the last three output lines until opened", () => {
  render(<BackgroundJobsView jobs={[job(1, { tail: "l1\nl2\nl3\nl4\n" })]} />);
  expect(screen.getByLabelText("Recent output of job 1")).toHaveTextContent("l2l3l4");
  expect(screen.queryByText("l1")).toBeNull();
});

test("long commands are shown whole, not clipped", () => {
  const cmd = "cargo nextest run " + "x".repeat(300);
  render(<BackgroundJobsView jobs={[job(1, { command: cmd })]} />);
  expect(screen.getByText(cmd)).toBeInTheDocument();
});

test("expanded lists finished jobs; row click shows tail", () => {
  render(<BackgroundJobsView jobs={[job(1, { tail: "hello out" }), job(2, { status: "finished", exitCode: 3 })]} />);
  fireEvent.click(screen.getByRole("button", { name: /background job/ }));
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("exit 3")).toBeInTheDocument();
  expect(screen.queryByLabelText("Output of job 1")).toBeNull();
  fireEvent.click(screen.getByText("cmd 1"));
  expect(screen.getByLabelText("Output of job 1")).toHaveTextContent("hello out");
});

test("polls list_background_jobs for the session; empty id does not poll", async () => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue([job(7)]);
  const { unmount } = render(<BackgroundJobsPanel sessionId="s1" />);
  expect(await screen.findByText("cmd 7")).toBeInTheDocument();
  expect(invokeMock).toHaveBeenCalledWith("list_background_jobs", { sessionId: "s1" });
  unmount();
  invokeMock.mockClear();
  render(<BackgroundJobsPanel sessionId="" />);
  await waitFor(() => expect(invokeMock).not.toHaveBeenCalled());
});
