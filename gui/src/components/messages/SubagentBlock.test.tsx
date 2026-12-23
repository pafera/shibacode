import { render, act } from "@testing-library/react";
import { SubagentBlock } from "./SubagentBlock";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function ticks(running: boolean) {
  vi.useFakeTimers();
  const spy = vi.spyOn(globalThis, "setInterval");
  render(<SubagentBlock label="m" output={null} tps={null} startedAt={Date.now()} running={running} />);
  return spy.mock.calls.filter((c) => c[1] === 1000).length;
}

test("ticks elapsed time only while running", () => {
  expect(ticks(true)).toBe(1);
  vi.restoreAllMocks();
  expect(ticks(false)).toBe(0);
});

test("stopped block does not re-render on time passing", () => {
  vi.useFakeTimers();
  const { container } = render(<SubagentBlock label="m" output={null} tps={null} startedAt={Date.now()} running={false} />);
  const before = container.textContent;
  act(() => { vi.advanceTimersByTime(5000); });
  expect(container.textContent).toBe(before);
});
