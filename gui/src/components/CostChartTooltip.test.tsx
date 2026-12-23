import { render, screen } from "@testing-library/react";
import type { TooltipPayload } from "recharts";
import { CostChartTooltip, type SeriesCosts, type SeriesTokens } from "./CostChartTooltip";

type Entry = {
  name: string;
  value: number;
  color: string;
  dataKey: string;
  payload: { costs: SeriesCosts; tokens?: SeriesTokens };
};

const payload = (entries: Entry[]) => entries as unknown as TooltipPayload;

// `value` is the plotted series (cost in cents); the tokens ride on the row,
// keyed by the series' dataKey — exactly what recharts hands the tooltip.
const entry = (name: string, cents: number, tokens: number, label: string): Entry => ({
  name,
  value: cents,
  color: "#111111",
  dataKey: name,
  payload: { costs: { [name]: { cents, label } }, tokens: { [name]: tokens } },
});

const barWidths = (testId: string) =>
  screen.getAllByTestId(testId).map((bar) => (bar as HTMLElement).style.width);

describe("CostChartTooltip", () => {
  it("tables each model's tokens and cost, costliest first, with a bar per metric", () => {
    render(
      <CostChartTooltip
        active
        label="2026-09-01"
        payload={payload([
          entry("cheap|m", 100, 4000, "$1.00"),
          entry("pricey|m", 4000, 1000, "$40.00"),
        ])}
      />
    );
    expect(screen.getByText("2026-09-01")).toBeInTheDocument();
    expect(screen.getByText("Tokens")).toBeInTheDocument();
    expect(screen.getByText("Cost")).toBeInTheDocument();
    expect(screen.getByText("4,000")).toBeInTheDocument();
    expect(screen.getByText("1,000")).toBeInTheDocument();
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    expect(screen.getByText("$1.00")).toBeInTheDocument();

    // Ordered by cost: the model that moved the most tokens is last.
    const rows = screen.getAllByRole("row").map((r) => r.textContent ?? "");
    expect(rows[0]).toBe("ModelTokensCost");
    expect(rows[1]).toContain("pricey|m");
    expect(rows[2]).toContain("cheap|m");

    // Each bar is relative to the largest value of its own metric.
    expect(barWidths("cost-tooltip-cost-bar")).toEqual(["100%", "2.5%"]);
    expect(barWidths("cost-tooltip-token-bar")).toEqual(["25%", "100%"]);
  });

  it("shows the backend's label, not $0.00, where a route is not billed in dollars", () => {
    render(
      <CostChartTooltip
        active
        label="All-Time"
        payload={payload([entry("github|gpt", 0, 500, "1.2M tokens")])}
      />
    );
    expect(screen.getByText("1.2M tokens")).toBeInTheDocument();
    expect(barWidths("cost-tooltip-cost-bar")).toEqual(["0%"]);
    expect(barWidths("cost-tooltip-token-bar")).toEqual(["100%"]);
  });

  it("shows a dash for tokens when the row carries none", () => {
    render(
      <CostChartTooltip
        active
        label="2026-09-01"
        payload={payload([
          {
            name: "a|m",
            value: 5,
            color: "#111111",
            dataKey: "a|m",
            payload: { costs: { "a|m": { cents: 5, label: "$0.05" } } },
          },
        ])}
      />
    );
    expect(screen.getByText("$0.05")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(barWidths("cost-tooltip-token-bar")).toEqual(["0%"]);
  });

  it("caps its own size so a long model list cannot run off the window", () => {
    render(
      <CostChartTooltip
        active
        label="2026-09-01"
        payload={payload([entry("a|m", 1, 1, "$0.01")])}
      />
    );
    const box = screen.getByTestId("cost-tooltip");
    expect(box.style.maxHeight).toBe("min(calc(100vh / var(--ui-scale, 1) * 0.5), 320px)");
    expect(box.style.maxWidth).toBe("min(560px, calc(100vw / var(--ui-scale, 1) * 0.9))");
    // Opaque: the text sits on a filled panel, not on the chart behind it.
    expect(box.style.background).toContain("var(--chrome-bg-deep");
  });

  it("renders nothing when inactive, empty, or holding no numeric value", () => {
    const { container, rerender } = render(<CostChartTooltip active payload={payload([])} />);
    expect(container).toBeEmptyDOMElement();

    rerender(
      <CostChartTooltip
        active={false}
        label="2026-09-01"
        payload={payload([entry("a|m", 1, 7, "$0.01")])}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
