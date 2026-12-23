import { render } from "@testing-library/react";
import { SystemMessage } from "./SystemMessage";
import type { ReportTable } from "../../types";

describe("SystemMessage", () => {
  it("renders the text", () => {
    const { getByText } = render(<SystemMessage text="committed: abc123" level="success" />);
    expect(getByText("committed: abc123")).toBeTruthy();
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
