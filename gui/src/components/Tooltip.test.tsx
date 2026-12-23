import { act } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Tooltip } from "./Tooltip";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function advanceTimers(ms: number) {
  act(() => { vi.advanceTimersByTime(ms); });
}

test("renders children without tooltip visible initially", () => {
  render(
    <Tooltip content="tooltip text">
      <span>child</span>
    </Tooltip>
  );
  expect(screen.getByText("child")).toBeInTheDocument();
  expect(screen.queryByText("tooltip text")).not.toBeInTheDocument();
});

test("shows tooltip on hover after the default delay", () => {
  render(
    <Tooltip content="detailed info">
      <span>hover me</span>
    </Tooltip>
  );
  const child = screen.getByText("hover me");

  fireEvent.pointerEnter(child);
  expect(screen.queryByText("detailed info")).not.toBeInTheDocument();

  advanceTimers(300);
  expect(screen.getByText("detailed info")).toBeInTheDocument();
});

test("hides tooltip on mouse leave", () => {
  render(
    <Tooltip content="dismiss me">
      <span>target</span>
    </Tooltip>
  );
  const child = screen.getByText("target");

  fireEvent.pointerEnter(child);
  advanceTimers(300);
  expect(screen.getByText("dismiss me")).toBeInTheDocument();

  fireEvent.pointerLeave(child);
  expect(screen.queryByText("dismiss me")).not.toBeInTheDocument();
});

test("hides tooltip on immediate mouse leave during delay", () => {
  render(
    <Tooltip content="quick exit">
      <span>target</span>
    </Tooltip>
  );
  const child = screen.getByText("target");

  fireEvent.pointerEnter(child);
  fireEvent.pointerLeave(child);
  advanceTimers(300);
  expect(screen.queryByText("quick exit")).not.toBeInTheDocument();
});

test("does not show tooltip for falsy content", () => {
  render(
    <Tooltip content="">
      <span>empty</span>
    </Tooltip>
  );
  const child = screen.getByText("empty");
  fireEvent.pointerEnter(child);
  advanceTimers(300);
  expect(screen.getByText("empty")).toBeInTheDocument();
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});

test("renders ReactNode content", () => {
  render(
    <Tooltip content={<span data-testid="rich">rich <strong>content</strong></span>}>
      <span>child</span>
    </Tooltip>
  );
  fireEvent.pointerEnter(screen.getByText("child"));
  advanceTimers(300);
  expect(screen.getByTestId("rich")).toBeInTheDocument();
  expect(screen.getByText("content")).toBeInTheDocument();
});

test("stopPropagation on tooltip content does not trigger parent onClick", () => {
  const onClick = vi.fn();
  render(
    <Tooltip content={<span data-testid="tip">tip</span>}>
      <span data-testid="trigger" onClick={onClick}>child</span>
    </Tooltip>
  );
  fireEvent.pointerEnter(screen.getByTestId("trigger"));
  advanceTimers(300);
  expect(screen.getByTestId("tip")).toBeInTheDocument();

  fireEvent.click(screen.getByTestId("tip"));
  expect(onClick).not.toHaveBeenCalled();
});

test("click on the child still triggers onClick", () => {
  const onClick = vi.fn();
  render(
    <Tooltip content="info">
      <span data-testid="trigger" onClick={onClick}>child</span>
    </Tooltip>
  );
  fireEvent.click(screen.getByTestId("trigger"));
  expect(onClick).toHaveBeenCalledTimes(1);
});

test("a top tooltip near the window's top edge slides down instead of flipping below", () => {
  // jsdom reports zero-sized rects; stand in a 24px-tall popover on a trigger
  // 10px from the top, where a 6px gap above would put it off-screen.
  const spy = vi
    .spyOn(Element.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: Element) {
      const tip = this.getAttribute("role") === "tooltip";
      return {
        top: tip ? 0 : 10,
        bottom: tip ? 24 : 36,
        left: 0,
        right: tip ? 80 : 26,
        width: tip ? 80 : 26,
        height: tip ? 24 : 26,
        x: 0,
        y: tip ? 0 : 10,
        toJSON: () => ({}),
      } as DOMRect;
    });

  render(
    <Tooltip content="near the edge">
      <span>trigger</span>
    </Tooltip>
  );
  fireEvent.pointerEnter(screen.getByText("trigger"));
  advanceTimers(300);

  const tip = screen.getByRole("tooltip");
  // Still translated up by its own height, so top === 28 leaves 4px of margin
  // above it — not the 36px a flip below the trigger would have used.
  expect(tip).toHaveStyle({ top: "28px" });
  expect(tip).toHaveStyle({ transform: "translateX(-50%) translateY(-100%)" });

  spy.mockRestore();
});

test("the popover never takes the pointer, so it cannot flicker itself away", () => {
  render(
    <Tooltip content="info">
      <span data-testid="trigger">child</span>
    </Tooltip>
  );
  fireEvent.pointerEnter(screen.getByTestId("trigger"));
  advanceTimers(300);
  expect(screen.getByRole("tooltip")).toHaveStyle({ pointerEvents: "none" });
});
