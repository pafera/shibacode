import { render } from "@testing-library/react";
import { SystemMessage } from "./SystemMessage";
import type { ReportTable } from "../../types";

describe("SystemMessage", () => {
  it("renders the text", () => {
    const { getByText } = render(<SystemMessage text="committed: abc123" level="success" />);
    expect(getByText("committed: abc123")).toBeTruthy();
  });

  it("marks another session's lines with a border that wraps with them", () => {
    const { container, getByText } = render(<SystemMessage text={"task 1 from `a`:\n│ fix it\n│ now"} />);
    expect(container.querySelectorAll("[data-peer-text]")).toHaveLength(2);
    expect(getByText("fix it").style.borderLeft).toContain("2px solid");
    expect(getByText("task 1 from `a`:").hasAttribute("data-peer-text")).toBe(false);
  });

  it("renders an attached table's header and cells", () => {
    const tables: ReportTable[] = [
      {
        title: "Tool calls",
        columns: [
          { key: "tool", label: "Tool", numeric: false },
          { key: "calls", label: "Calls", numeric: true },
        ],
        rows: [[{ text: "bash" }, { text: "20", num: 20 }]],
      },
    ];
    const { getByText } = render(<SystemMessage text="" level="info" tables={tables} />);
    // Header text sits in the instant Tooltip's wrapper span.
    expect(getByText("Tool", { exact: false, selector: "span" })).toBeTruthy();
    expect(getByText("bash")).toBeTruthy();
    expect(getByText("20")).toBeTruthy();
  });
});
