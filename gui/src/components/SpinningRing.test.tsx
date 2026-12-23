import { render, screen } from "@testing-library/react";
import { SpinningRing } from "./SpinningRing";

describe("SpinningRing", () => {
  it("renders with the correct aria-label", () => {
    render(<SpinningRing deg={0} />);
    expect(screen.getByRole("img")).toHaveAttribute("aria-label", "Thinking…");
  });

  it("renders exactly 5 sweeping segments inside the track", () => {
    const { container } = render(<SpinningRing deg={0} />);
    // The sweeping segments are the only spans with position: absolute
    const segments = container.querySelectorAll('span[style*="position: absolute"]');
    expect(segments).toHaveLength(5);
  });

  it("passes the color prop as the background of sweeping segments", () => {
    const testColor = "#ff6600";
    const { container } = render(<SpinningRing deg={0} color={testColor} />);
    const segments = container.querySelectorAll('span[style*="position: absolute"]');
    expect(segments.length).toBeGreaterThan(0);
    segments.forEach((seg) => {
      expect(seg).toHaveStyle(`background: ${testColor}`);
    });
  });
});
