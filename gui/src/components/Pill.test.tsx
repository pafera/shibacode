import { render, screen, fireEvent } from "@testing-library/react";
import { Pill } from "./Pill";
import { readableTextColor } from "../theme/uiTheme";

test("renders children text", () => {
  render(<Pill bg="#f38ba8">hello</Pill>);
  expect(screen.getByText("hello")).toBeVisible();
});

test("applies bg as default background and readableTextColor(bg) as default color", () => {
  const bg = "#f38ba8";
  const expectedColor = readableTextColor(bg);
  render(<Pill bg={bg}>test</Pill>);
  const pill = screen.getByText("test");
  expect(pill).toHaveStyle({ background: bg, color: expectedColor });
});

test("on pointerEnter uses theme hover vars and on pointerLeave reverts", () => {
  const bg = "#f38ba8";
  const expectedColor = readableTextColor(bg);
  render(<Pill bg={bg}>hover me</Pill>);
  const pill = screen.getByText("hover me");

  // Default state.
  expect(pill).toHaveStyle({ background: bg, color: expectedColor });

  // Hover: use theme custom properties.
  fireEvent.pointerEnter(pill);
  expect(pill).toHaveStyle({ background: "var(--ui-hover-bg)", color: "var(--ui-hover-text)" });

  // Leave: revert.
  fireEvent.pointerLeave(pill);
  expect(pill).toHaveStyle({ background: bg, color: expectedColor });
});

test("when onClick is provided the pill has role button and pointer cursor", () => {
  const fn = vi.fn();
  render(<Pill bg="#a6e3a1" onClick={fn}>clickable</Pill>);
  const pill = screen.getByText("clickable");
  expect(pill).toHaveAttribute("role", "button");
  expect(pill).toHaveStyle({ cursor: "pointer" });
});

test("click triggers onClick handler", () => {
  const fn = vi.fn();
  render(<Pill bg="#a6e3a1" onClick={fn}>click me</Pill>);
  fireEvent.click(screen.getByText("click me"));
  expect(fn).toHaveBeenCalledTimes(1);
});

test("without onClick the pill has no role and default cursor", () => {
  render(<Pill bg="#a6e3a1">static</Pill>);
  const pill = screen.getByText("static");
  expect(pill).not.toHaveAttribute("role");
});

// WebKitGTK can resolve a font with zero ascent/descent, which zeroes an inline
// box's content area and leaves the background covering only the padding. A
// flex container takes its height from the line box instead, so the pill's box
// must not depend on the font's metrics.
test("is an inline-flex box so the background wraps the text on any font", () => {
  render(<Pill bg="#f38ba8">boxed</Pill>);
  expect(screen.getByText("boxed")).toHaveStyle({
    display: "inline-flex",
    alignItems: "center",
    lineHeight: "14px",
  });
});

// The sidebar's pills are click targets, so they render one size up.
test("size md is taller and roomier than the default", () => {
  render(<Pill bg="#f38ba8" size="md">bigger</Pill>);
  expect(screen.getByText("bigger")).toHaveStyle({
    padding: "4px 8px",
    fontSize: "11px",
    lineHeight: "16px",
    borderRadius: "5px",
  });
});
