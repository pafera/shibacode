import { fireEvent, render } from "@testing-library/react";
import { ReportTable } from "./ReportTable";
import type { ReportTable as ReportTableData } from "../../types";

const table: ReportTableData = {
  title: "Tool calls",
  columns: [
    { key: "tool", label: "Tool", numeric: false },
    { key: "calls", label: "Calls", numeric: true },
  ],
  rows: [
    [{ text: "read", num: 5 }, { text: "5", num: 5 }],
    [{ text: "bash", num: 20 }, { text: "20", num: 20 }],
    [{ text: "glob", num: 12 }, { text: "12", num: 12 }],
  ],
};

// The data cells are <span>s in row-major order; the first column's text per row.
function toolOrder(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("span"))
    .map((s) => s.textContent ?? "")
    .filter((t) => ["read", "bash", "glob"].includes(t));
}

describe("ReportTable", () => {
  it("defaults to descending by the first numeric column", () => {
    const { container } = render(<ReportTable table={table} />);
    expect(toolOrder(container)).toEqual(["bash", "glob", "read"]);
  });

  it("flips direction when the active numeric header is clicked", () => {
    const { container, getByText } = render(<ReportTable table={table} />);
    // The header text lives in the instant Tooltip's wrapper span; the click
    // bubbles to the header cell div that carries the sort onClick.
    fireEvent.click(getByText("Calls ▼", { exact: false, selector: "span" }));
    expect(toolOrder(container)).toEqual(["read", "glob", "bash"]);
  });

  it("sorts alphabetically when a text header is clicked", () => {
    const { container, getByText } = render(<ReportTable table={table} />);
    fireEvent.click(getByText("Tool", { exact: false, selector: "span" }));
    expect(toolOrder(container)).toEqual(["bash", "glob", "read"]);
  });
});
