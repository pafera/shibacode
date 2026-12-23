import { useRef } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MenuPopover, POPUP_Z_INDEX } from "./MenuPopover";

/** Stub rects: an anchor at (left, top)-(right, bottom) and a menu of size (w, h). */
function stubRects(anchor: DOMRect, menu: { w: number; h: number }) {
  return vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    const isMenu = this.getAttribute("role") === "menu";
    const r = isMenu
      ? { left: 0, top: 0, right: menu.w, bottom: menu.h, width: menu.w, height: menu.h }
      : anchor;
    return { ...r, x: r.left, y: r.top, toJSON: () => ({}) } as DOMRect;
  });
}

function rect(left: number, top: number, right: number, bottom: number): DOMRect {
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function Harness({ align = "end" as const }) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button ref={ref} type="button">
        trigger
      </button>
      <MenuPopover anchor={ref} align={align} placement="top" role="menu">
        <div>item</div>
      </MenuPopover>
    </div>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MenuPopover", () => {
  it("renders through a portal above the app root with a high z-index", () => {
    render(<Harness />);
    const menu = screen.getByRole("menu");
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.position).toBe("fixed");
    expect(Number(menu.style.zIndex)).toBe(POPUP_Z_INDEX);
    expect(POPUP_Z_INDEX).toBeGreaterThan(1000);
  });

  it("places the menu above the anchor, right-aligned when there is room", () => {
    stubRects(rect(300, 400, 380, 430), { w: 200, h: 100 });
    render(<Harness />);
    const menu = screen.getByRole("menu");
    // right edges align (380), top is anchor top - gap(4) - menu height(100)
    expect(menu).toHaveStyle({ left: "180px", top: "296px", visibility: "visible" });
  });

  it("clamps inside the viewport and flips below the anchor when there is no room above", () => {
    stubRects(rect(0, 10, 80, 40), { w: 200, h: 100 });
    render(<Harness />);
    const menu = screen.getByRole("menu");
    // Right-aligned would be -120; clamped to 4. Top would be -94; flipped below to 44.
    expect(menu).toHaveStyle({ left: "4px", top: "44px" });
  });

  it("keeps the mode menu marker on the portal so its outside-click closer matches", () => {
    function Marked() {
      const ref = useRef<HTMLButtonElement>(null);
      return (
        <div>
          <button ref={ref} type="button">trigger</button>
          <MenuPopover anchor={ref} role="menu" dataModeMenu dataSandboxMenu>
            <span>item</span>
          </MenuPopover>
        </div>
      );
    }
    render(<Marked />);
    const menu = screen.getByRole("menu");
    expect(menu.closest("[data-mode-menu]")).toBe(menu);
    expect(menu.closest("[data-sandbox-menu]")).toBe(menu);
  });
});
