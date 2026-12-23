import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { AssistantMessage } from "./AssistantMessage";
import { MermaidBlock } from "./MermaidBlock";

const m = (text: string) => ({ role: "assistant", text, reasoning: null,
  tool_calls: [], tool_call_id: null, images: [] }) as any;

test("a fenced mermaid block shows source and a render affordance, not a live diagram", () => {
  const { container } = render(<AssistantMessage msg={m("```mermaid\ngraph TD; A-->B;\n```")} />);
  expect(container.textContent).toContain("graph TD; A-->B;");
  expect(screen.getByRole("button", { name: /render diagram/i })).toBeTruthy();
  // Nothing is dynamically imported or parsed until the user clicks.
  expect(container.querySelector(".mermaid-diagram")).toBeNull();
});

test("a non-mermaid fenced block is untouched", () => {
  const { container } = render(<AssistantMessage msg={m("```js\nconst x = 1;\n```")} />);
  expect(container.textContent).toContain("const x = 1;");
  expect(screen.queryByRole("button", { name: /render diagram/i })).toBeNull();
});

test("clicking render swaps in mermaid's sanitized SVG output", async () => {
  vi.doMock("mermaid", () => ({
    default: {
      initialize: vi.fn(),
      render: vi.fn().mockResolvedValue({ svg: "<svg data-testid='fake-diagram'></svg>" }),
    },
  }));
  const { container } = render(<MermaidBlock source="graph TD; A-->B;" />);
  fireEvent.click(screen.getByRole("button", { name: /render diagram/i }));
  await waitFor(() => expect(container.querySelector(".mermaid-diagram")).not.toBeNull());
  expect(container.querySelector("[data-testid='fake-diagram']")).not.toBeNull();
  vi.doUnmock("mermaid");
});

test("a render failure shows an inline error, not a crash", async () => {
  vi.doMock("mermaid", () => ({
    default: {
      initialize: vi.fn(),
      render: vi.fn().mockRejectedValue(new Error("bad syntax")),
    },
  }));
  render(<MermaidBlock source="not a diagram" />);
  fireEvent.click(screen.getByRole("button", { name: /render diagram/i }));
  await waitFor(() => expect(screen.getByText(/diagram render failed/i)).toBeTruthy());
  expect(screen.getByText(/bad syntax/i)).toBeTruthy();
  vi.doUnmock("mermaid");
});
