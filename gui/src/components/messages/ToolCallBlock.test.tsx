import { render, screen, fireEvent } from "@testing-library/react";
import { ToolCallBlock } from "./ToolCallBlock";

test("short tool args show as key-value table", () => {
  render(<ToolCallBlock call={{ id: "t1", name: "bash", arguments: '{"cmd":"ls"}' }} />);
  // The key is visible as a table header and the quoted value as cell content.
  expect(screen.getByText("cmd")).toBeVisible();
  expect(screen.getByText("ls")).toBeVisible();
});

test("long tool args expand to full on click", () => {
  // Three keys — all show in preview since only 1 row would be hidden otherwise.
  const args = JSON.stringify({ a: "1", b: "2", c: "SENTINEL" });
  render(<ToolCallBlock call={{ id: "t1", name: "bash", arguments: args }} />);
  // Keys a, b, and c all visible in preview (no "…N more" when N≤1).
  expect(screen.getByText("a")).toBeVisible();
  expect(screen.getByText("b")).toBeVisible();
  expect(screen.getByText("c")).toBeVisible();
  expect(screen.queryByText(/…1 more/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("bash"));
  expect(screen.getByText("c")).toBeVisible();
  expect(screen.getByText(/SENTINEL/)).toBeVisible();
});

test("nested object args render formatted JSON in value cell", () => {
  const args = JSON.stringify({ path: "f.ts", edits: [{ old: "x", new: "y" }] });
  render(<ToolCallBlock call={{ id: "t1", name: "bash", arguments: args }} />);
  expect(screen.getByText("path")).toBeVisible();
  // The nested array appears as formatted JSON inside the value cell.
  expect(screen.getByText(/old.*x.*new.*y/)).toBeVisible();
});

describe("live progress auto-scroll", () => {
  const originals = {
    scrollTop: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTop"),
    scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight"),
    clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
  };
  const scrollTops = new WeakMap<Element, number>();

  beforeEach(() => {
    // jsdom has no layout: scrollHeight/clientHeight read 0 and scrollTop is
    // inert. Fake an overflowing box so the pin is observable.
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 1000 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 100 });
    Object.defineProperty(HTMLElement.prototype, "scrollTop", {
      configurable: true,
      get(this: Element) {
        return scrollTops.get(this) ?? 0;
      },
      set(this: Element, v: number) {
        scrollTops.set(this, v);
      },
    });
  });

  afterEach(() => {
    for (const [key, desc] of Object.entries(originals)) {
      if (desc) Object.defineProperty(HTMLElement.prototype, key, desc);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
    }
  });

  test("follows the tail of a capped progress box, yields to a user scroll-up", () => {
    const call = { id: "t1", name: "test", arguments: '{"target":"workspace"}' };
    const { rerender } = render(<ToolCallBlock call={call} progress={"line 1\n"} />);
    const pre = screen.getByText(/line 1/).closest("pre") as HTMLPreElement;
    expect(pre.scrollTop).toBe(1000);

    // New output keeps the newest line visible (the box stops growing at 240px,
    // so the conversation's ResizeObserver can no longer do this for us).
    rerender(<ToolCallBlock call={call} progress={"line 1\nline 2\n"} />);
    expect(pre.scrollTop).toBe(1000);

    // A user who scrolls up inside the box keeps their place.
    pre.scrollTop = 0;
    fireEvent.scroll(pre);
    rerender(<ToolCallBlock call={call} progress={"line 1\nline 2\nline 3\n"} />);
    expect(pre.scrollTop).toBe(0);

    // Scrolling back to the bottom re-engages following.
    pre.scrollTop = 900;
    fireEvent.scroll(pre);
    rerender(<ToolCallBlock call={call} progress={"line 1\nline 2\nline 3\nline 4\n"} />);
    expect(pre.scrollTop).toBe(1000);
  });
});

test("edit_file call renders a diff table instead of raw JSON", () => {
  const args = JSON.stringify({ path: "f.ts", old_string: "x", new_string: "y" });
  render(<ToolCallBlock call={{ id: "t1", name: "edit_file", arguments: args }} />);
  expect(screen.getByText("BEFORE")).toBeVisible();
  expect(screen.getByText("f.ts")).toBeVisible();
  expect(screen.getByText("x")).toBeVisible();
  expect(screen.getByText("y")).toBeVisible();
});
