import { render, screen, fireEvent } from "@testing-library/react";
import ActiveSessionRow from "./ActiveSessionRow";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function defaultProps(overrides?: Partial<Parameters<typeof ActiveSessionRow>[0]>) {
  return {
    tabId: "conv-test",
    projectName: "shibacode",
    topic: "Fix login bug",
    cwd: "/Users/alice/projects/shibacode-old",
    isActive: false,
    isHovered: false,
    onHover: vi.fn(),
    onLeave: vi.fn(),
    onActivate: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
}

describe("ActiveSessionRow", () => {
  it("renders the topic, with the project kept in the aria-label", () => {
    render(<ActiveSessionRow {...defaultProps()} />);
    expect(screen.getByText("Fix login bug")).toBeVisible();
    // The visible project subtitle is gone — the sidebar groups rows under one
    // header per project — so the label is where it has to survive.
    expect(
      screen.getByRole("button", { name: "Activate: Fix login bug — shibacode" }),
    ).toBeVisible();
  });

  it("renders status dot", () => {
    const { container } = render(<ActiveSessionRow {...defaultProps()} />);
    expect(container.textContent).toContain("●");
  });

  it("shows close button on hover, hides on leave", () => {
    // When isHovered is true → aria-hidden="false"
    const { container: hoveredContainer } = render(
      <ActiveSessionRow {...defaultProps({ isHovered: true })} />
    );
    const closeBtnHovered = hoveredContainer.querySelector(
      'span[aria-label="Close session"]'
    );
    expect(closeBtnHovered).toHaveAttribute("aria-hidden", "false");

    // When isHovered is false → aria-hidden="true"
    const { container: notHoveredContainer } = render(
      <ActiveSessionRow {...defaultProps({ isHovered: false })} />
    );
    const closeBtnNotHovered = notHoveredContainer.querySelector(
      'span[aria-label="Close session"]'
    );
    expect(closeBtnNotHovered).toHaveAttribute("aria-hidden", "true");
  });

  it("clicking container calls onActivate", () => {
    const onActivate = vi.fn();
    const { container } = render(
      <ActiveSessionRow {...defaultProps({ onActivate })} />
    );
    fireEvent.click(container.firstElementChild!);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("clicking close button calls onClose without triggering onActivate", () => {
    const onClose = vi.fn();
    const onActivate = vi.fn();
    render(
      <ActiveSessionRow
        {...defaultProps({ isHovered: true, onClose, onActivate })}
      />
    );
    const closeBtn = screen.getByRole("button", { name: "Close session" });
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("aria-current when isActive", () => {
    // When isActive is true → container has aria-current="true"
    const { container: activeContainer } = render(
      <ActiveSessionRow {...defaultProps({ isActive: true })} />
    );
    expect(activeContainer.firstElementChild).toHaveAttribute(
      "aria-current",
      "true"
    );

    // When isActive is false → no aria-current attribute
    const { container: inactiveContainer } = render(
      <ActiveSessionRow {...defaultProps({ isActive: false })} />
    );
    expect(inactiveContainer.firstElementChild).not.toHaveAttribute(
      "aria-current"
    );
  });
});
