import { useRef, useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { FindBar } from "./FindBar";
import { ToolResultBlock } from "./messages/ToolResultBlock";
import { ThinkingBlock } from "./messages/ThinkingBlock";
import { ToolArgsTable } from "./messages/ToolArgsTable";
import { FindContext } from "../lib/findContext";
import { setNativeHost } from "../host/webview";
import { hostOS } from "../lib/platform";
import { useUiStore } from "../stores/ui";

const msg = {
  role: "tool" as const, text: "one\ntwo\nburied Needle", reasoning: null,
  tool_calls: [], tool_call_id: null, images: [],
};
const unpin = vi.fn();

function Harness() {
  const [query, setQuery] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <textarea aria-label="composer" />
      <div ref={scrollRef}>
        <div ref={contentRef}>
          <FindContext.Provider value={query}>
            <p>a nee<strong>dle</strong> here</p>
            <ThinkingBlock text="thought needle" />
            <ToolResultBlock msg={msg} />
            <ToolArgsTable argsJson={'{"a":"1","b":"2","c":"3","d":"deep needle"}'} open={false} />
          </FindContext.Provider>
        </div>
      </div>
      <FindBar tabId="t" query={query} onQuery={setQuery} scrollRef={scrollRef} contentRef={contentRef} unpin={unpin} />
    </>
  );
}

const chord = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, {
    code: "KeyF", key: "f", metaKey: hostOS() === "mac", ctrlKey: hostOS() !== "mac",
  });
const type = (value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "find in transcript" }), { target: { value } });
const enter = (shiftKey = false) =>
  fireEvent.keyDown(screen.getByRole("textbox", { name: "find in transcript" }), { key: "Enter", shiftKey });

beforeEach(() => {
  unpin.mockClear();
  setNativeHost(true);
  useUiStore.setState({ activeTabId: "t" });
});
afterEach(() => setNativeHost(false));

test("opens on the chord and Escape closes, returning focus", () => {
  render(<Harness />);
  const composer = screen.getByRole("textbox", { name: "composer" });
  composer.focus();
  expect(chord()).toBe(false);
  const input = screen.getByRole("textbox", { name: "find in transcript" });
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("search")).toBeNull();
  expect(composer).toHaveFocus();
});

test("counts matches, including collapsed blocks, and wraps both ways", async () => {
  render(<Harness />);
  chord();
  type("NEEDLE");
  await waitFor(() => expect(screen.getByText("1 of 4")).toBeInTheDocument());
  expect(screen.getByText(/buried Needle/)).toBeInTheDocument();
  expect(screen.getByText("deep needle")).toBeInTheDocument();
  expect(unpin).toHaveBeenCalled();
  enter(true);
  expect(screen.getByText("4 of 4")).toBeInTheDocument();
  enter();
  expect(screen.getByText("1 of 4")).toBeInTheDocument();
  enter();
  expect(screen.getByText("2 of 4")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "close find" }));
  expect(screen.queryByText(/buried Needle/)).toBeNull();
});

test("shows 0 of 0 when nothing matches", () => {
  render(<Harness />);
  chord();
  type("absent");
  enter();
  expect(screen.getByText("0 of 0")).toBeInTheDocument();
});

test("leaves the chord alone in a browser and on an inactive tab", () => {
  render(<Harness />);
  setNativeHost(false);
  expect(chord()).toBe(true);
  setNativeHost(true);
  useUiStore.setState({ activeTabId: "other" });
  expect(chord()).toBe(true);
  expect(screen.queryByRole("search")).toBeNull();
});
