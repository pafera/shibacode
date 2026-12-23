import { render, screen } from "@testing-library/react";
import { EditDiffTable, parseEditArgs } from "./EditDiffTable";

test("single-edit form renders the path and the changed lines", () => {
  const args = JSON.stringify({ path: "src/foo.ts", old_string: "let x = 1", new_string: "let x = 2" });
  render(<EditDiffTable arguments={args} />);
  expect(screen.getByText("src/foo.ts")).toBeVisible();
  expect(screen.getByText("BEFORE")).toBeVisible();
  expect(screen.getByText("AFTER")).toBeVisible();
  expect(screen.getByText("let x = 1")).toBeVisible();
  expect(screen.getByText("let x = 2")).toBeVisible();
  expect(screen.getAllByText("1").length).toBe(2);
});

test("multi-edit form renders each edit with a divider", () => {
  const args = JSON.stringify({
    path: "src/bar.ts",
    edits: [
      { old_string: "a", new_string: "b" },
      { old_string: "c", new_string: "d" },
    ],
  });
  render(<EditDiffTable arguments={args} />);
  expect(screen.getByText("edit 1/2")).toBeVisible();
  expect(screen.getByText("edit 2/2")).toBeVisible();
  expect(screen.getByText("a")).toBeVisible();
  expect(screen.getByText("d")).toBeVisible();
});

test("accepts the old/new aliases", () => {
  const parsed = parseEditArgs(JSON.stringify({ path: "p", old: "x", new: "y" }));
  expect(parsed).toEqual({ path: "p", edits: [{ old: "x", new: "y" }] });
});

test("renders nothing for malformed JSON", () => {
  const { container } = render(<EditDiffTable arguments={"not json"} />);
  expect(container).toBeEmptyDOMElement();
});

test("returns null for a non-edit object (missing path)", () => {
  expect(parseEditArgs(JSON.stringify({ old_string: "x", new_string: "y" }))).toBeNull();
});
