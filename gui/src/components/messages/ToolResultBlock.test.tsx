import { render, screen, fireEvent } from "@testing-library/react";
import type { ViewMessage } from "../../types";
import { ToolResultBlock } from "./ToolResultBlock";

function toolMsg(text: string): ViewMessage {
  return { role: "tool", text, reasoning: null, tool_calls: [], tool_call_id: "t1", images: [] };
}

test("short result shows inline with no toggle", () => {
  render(<ToolResultBlock msg={toolMsg("one line")} />);
  expect(screen.getByText("one line")).toBeVisible();
  expect(screen.queryByText("show more")).not.toBeInTheDocument();
});

test("long result previews two lines and expands on click", () => {
  render(<ToolResultBlock msg={toolMsg("l1\nl2\nl3\nl4")} />);
  // Preview shows the first two lines; the rest is hidden until expanded.
  expect(screen.getByText(/l1/)).toBeVisible();
  expect(screen.queryByText(/l4/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("show more"));
  expect(screen.getByText(/l4/)).toBeVisible();
  // Toggle flips back.
  fireEvent.click(screen.getByText("show less"));
  expect(screen.queryByText(/l4/)).not.toBeInTheDocument();
});

test("error result is labelled and styled as an error", () => {
  render(<ToolResultBlock msg={toolMsg("Error: boom")} />);
  expect(screen.getByText(/tool result/)).toHaveTextContent("(error)");
  expect(screen.getByText("Error: boom")).toBeVisible();
});

test("show more button is pill-shaped and responds to hover", () => {
  render(<ToolResultBlock msg={toolMsg("l1\nl2\nl3")} />);
  const btn = screen.getByText("show more");
  expect(btn).toBeVisible();
  // Pill shape via large border-radius.
  expect(btn).toHaveStyle({ borderRadius: "999px", padding: "2px 8px" });
  // Default state: control-surface background, chrome-border, accent text.
  expect(btn).toHaveStyle({
    background: "var(--ui-control-surface)",
    border: "1px solid var(--chrome-border)",
    color: "var(--ui-accent-primary)",
  });
  // On hover: hover-bg background, hover-text color, hover-bg border.
  fireEvent.mouseEnter(btn);
  expect(btn).toHaveStyle({
    background: "var(--ui-hover-bg)",
    border: "1px solid var(--ui-hover-bg)",
    color: "var(--ui-hover-text)",
  });
  fireEvent.mouseLeave(btn);
  expect(btn).toHaveStyle({
    background: "var(--ui-control-surface)",
    border: "1px solid var(--chrome-border)",
    color: "var(--ui-accent-primary)",
  });
});
