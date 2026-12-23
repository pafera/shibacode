import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, act } from "@testing-library/react";
import { DockFrame, DockSlot } from "./DockFrame";
import { DockDropZones, DockMenuButton } from "./DockControls";
import { useDockStore } from "../stores/dock";
import { DOCK_PANEL_META, defaultDockPrefs } from "../lib/dock";

/** jsdom has no layout: give elements a real rect so the frame has a size. */
function stubRect(w = 1000, h = 800) {
  const proto = HTMLElement.prototype as unknown as { getBoundingClientRect: () => DOMRect };
  proto.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: w,
      bottom: h,
      width: w,
      height: h,
      toJSON: () => ({}),
    }) as DOMRect;
}

function renderFrame(hidden = {}) {
  return render(
    <DockFrame hosted={["prompt", "tasks"]} hidden={hidden} testId="f">
      <DockSlot id="prompt">
        <div data-testid="prompt-body">prompt</div>
      </DockSlot>
      <DockSlot id="tasks">
        <div data-testid="tasks-body">tasks</div>
      </DockSlot>
      <div data-testid="center">output</div>
    </DockFrame>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
  stubRect();
});

describe("DockFrame", () => {
  it("keeps the centre content between the docked panels", () => {
    renderFrame();
    expect(screen.getByTestId("center")).toBeInTheDocument();
    expect(screen.getByTestId("prompt-body")).toBeInTheDocument();
    expect(screen.getByTestId("tasks-body")).toBeInTheDocument();
  });

  it("marks a bottom-docked panel and a left-docked one by edge", () => {
    useDockStore.getState().setEdge("tasks", "left");
    const { container } = renderFrame();
    expect(container.querySelector('[data-dock-panel="prompt"]')).toHaveAttribute("data-dock-edge", "bottom");
    expect(container.querySelector('[data-dock-panel="tasks"]')).toHaveAttribute("data-dock-edge", "left");
  });

  it("hides a panel excluded by `hidden` but keeps it mounted", () => {
    renderFrame({ tasks: true });
    expect(screen.getByTestId("tasks-body")).toBeInTheDocument();
    expect(document.querySelector('[data-dock-panel="tasks"]')).toHaveStyle({ display: "none" });
    expect(screen.getByTestId("prompt-body")).toBeInTheDocument();
  });

  it("a divider drag resizes the panel it belongs to", () => {
    renderFrame();
    const handle = screen.getByLabelText("Resize prompt panel");
    fireEvent.mouseDown(handle, { clientY: 700 });
    // Dragging up grows a bottom panel; jsdom reports no layout, so the drag
    // starts from the panel's baseline height.
    fireEvent.mouseMove(window, { clientY: 600 });
    fireEvent.mouseUp(window);
    expect(useDockStore.getState().panels.prompt.sizePx).toBe(
      DOCK_PANEL_META.prompt.baselineHeightPx + 100,
    );
  });

  it("arrow keys resize and double-click resets to the natural size", () => {
    renderFrame();
    const handle = screen.getByLabelText("Resize prompt panel");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(useDockStore.getState().panels.prompt.sizePx).toBe(
      DOCK_PANEL_META.prompt.baselineHeightPx + 16,
    );
    fireEvent.click(handle); // a click on the handle must not toggle anything
    fireEvent.doubleClick(handle);
    expect(useDockStore.getState().panels.prompt.sizePx).toBeNull();
  });

  it("a left-edge drag grows the shared strip toward the centre", () => {
    useDockStore.getState().setEdge("tasks", "left");
    renderFrame();
    const handle = screen.getByLabelText("Resize tasks panel");
    fireEvent.mouseDown(handle, { clientX: 380 });
    fireEvent.mouseMove(window, { clientX: 480 });
    fireEvent.mouseUp(window);
    // The default width is 380; dragging 100px right widens it to 480.
    expect(useDockStore.getState().panels.tasks.sizePx).toBe(480);
  });

  it("a right-edge drag grows the strip when dragged left", () => {
    useDockStore.getState().setEdge("prompt", "right");
    renderFrame();
    const handle = screen.getByLabelText("Resize prompt panel");
    fireEvent.mouseDown(handle, { clientX: 500 });
    fireEvent.mouseMove(window, { clientX: 400 });
    fireEvent.mouseUp(window);
    expect(useDockStore.getState().panels.prompt.sizePx).toBe(480);
  });
});

describe("DockDropZones", () => {
  it("shows the four edge targets while dragging, the one under the pointer active", () => {
    render(<DockDropZones />);
    expect(screen.queryByTestId("dock-drop-zones")).toBeNull();
    act(() => {
      useDockStore.getState().beginDrag("tasks");
      useDockStore.getState().dragTo(4, 300);
    });
    expect(screen.getByTestId("dock-drop-zones")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-dock-zone]")).toHaveLength(4);
    expect(document.querySelector('[data-dock-zone="left"]')).toHaveAttribute("data-active", "true");
    expect(document.querySelector('[data-dock-zone="right"]')).not.toHaveAttribute("data-active");
    act(() => {
      useDockStore.getState().endDrag(false);
    });
    expect(screen.queryByTestId("dock-drop-zones")).toBeNull();
  });
});

describe("DockMenuButton", () => {
  it("opens a menu with all four edges and moves the panel to the chosen one", () => {
    render(<DockMenuButton id="tasks" />);
    const button = screen.getByLabelText("Move tasks panel");
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Left",
      "Top",
      "Right",
      "Bottomcurrent",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Top" }));
    expect(useDockStore.getState().panels.tasks.edge).toBe("top");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("marks the current edge and closes on Escape", () => {
    useDockStore.getState().setEdge("tasks", "left");
    render(<DockMenuButton id="tasks" />);
    fireEvent.click(screen.getByLabelText("Move tasks panel"));
    expect(screen.getByRole("menuitem", { name: /Left/ })).toHaveTextContent("Leftcurrent");
    expect(screen.getByRole("menuitem", { name: /Top/ })).not.toHaveTextContent("current");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(useDockStore.getState().panels.tasks.edge).toBe("left");
  });
});
