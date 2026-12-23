import { render } from "@testing-library/react";
import { frameIndexFor, swayDegFor, ShibaHead } from "./ShibaHead";

describe("ShibaHead frame selection", () => {
  it("always returns a valid sprite index (0–3)", () => {
    for (let tick = 0; tick < 60; tick++) {
      for (const thinking of [false, true]) {
        const i = frameIndexFor(tick, thinking);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThanOrEqual(3);
      }
    }
  });

  it("idle tongue animates between retracted and lolling", () => {
    expect(frameIndexFor(0, false)).not.toEqual(frameIndexFor(18, false));
  });

  it("idle and thinking diverge within one phase", () => {
    let diverged = false;
    for (let tick = 0; tick < 6; tick++) {
      if (
        frameIndexFor(tick, false) !== frameIndexFor(tick, true) ||
        swayDegFor(tick, false) !== swayDegFor(tick, true)
      ) {
        diverged = true;
        break;
      }
    }
    expect(diverged).toBe(true);
  });
});

describe("ShibaHead sway", () => {
  it("stays upright while idle", () => {
    for (let tick = 0; tick < 30; tick++) {
      expect(swayDegFor(tick, false)).toBe(0);
    }
  });

  it("rocks left and right while thinking", () => {
    const angles = Array.from({ length: 30 }, (_, t) => swayDegFor(t, true));
    expect(angles.some((a) => a < 0)).toBe(true);
    expect(angles.some((a) => a > 0)).toBe(true);
  });
});

describe("ShibaHead component", () => {
  it("renders the head element", () => {
    const { getByTestId } = render(<ShibaHead />);
    expect(getByTestId("shiba-head")).toBeInTheDocument();
  });

  it("renders the four tongue sprites", () => {
    const { container } = render(<ShibaHead />);
    expect(container.querySelectorAll("img")).toHaveLength(4);
  });

  it("selects a different sprite set per coat", () => {
    const orange = render(<ShibaHead design="orange" />);
    const black = render(<ShibaHead design="black" />);
    const srcs = (r: ReturnType<typeof render>) =>
      Array.from(r.container.querySelectorAll("img")).map((i) => i.getAttribute("src"));
    const orangeSrcs = srcs(orange);
    const blackSrcs = srcs(black);
    expect(blackSrcs).toHaveLength(4);
    expect(blackSrcs.every((s, i) => s !== orangeSrcs[i])).toBe(true);
  });
});
