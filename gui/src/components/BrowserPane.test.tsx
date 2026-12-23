import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, act, fireEvent, cleanup } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
/** Handlers the component registered, so a test can fire the backend's events. */
const listeners = new Map<string, (e: { payload: unknown }) => void>();
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => {
    listeners.set(name, cb);
    return () => listeners.delete(name);
  }),
}));

import { BrowserPane, isCovered, normalizePermissions, useBrowserPaneEvents } from "./BrowserPane";
import { useUiStore } from "../stores/ui";
import { useDockStore } from "../stores/dock";
import { defaultDockPrefs } from "../lib/dock";

/** Stand in for a laid-out element; jsdom gives every element a zero rect. */
function stubRect(el: HTMLElement, rect: Partial<DOMRect>) {
  const full = { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, ...rect };
  el.getBoundingClientRect = () => full as DOMRect;
}

/** jsdom implements no hit-testing, so the tests supply their own. */
function stubHitTest(fn: () => Element | null) {
  (document as unknown as { elementFromPoint: unknown }).elementFromPoint = fn;
}

beforeEach(() => {
  listeners.clear();
  invoke.mockReset();
  invoke.mockResolvedValue(null);
  // jsdom has neither; the component observes and polls unconditionally.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  useUiStore.setState({ browserTabs: { "tab-1": true }, tabs: [], activeTabId: null });
  useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  // Deliberately NOT `restoreAllMocks`: testing-library's auto-cleanup
  // unmounts *after* this hook, and a reset `invoke` would make the pane's
  // teardown throw instead of testing anything.
  delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
});

describe("isCovered", () => {
  it("reports a well with nothing over it as visible", () => {
    const el = document.createElement("div");
    stubRect(el, { x: 100, y: 0, width: 400, height: 600, left: 100, top: 0 });
    // Every sample point hits the element itself.
    stubHitTest(() => el);
    expect(isCovered(el)).toBe(false);
  });

  /**
   * The whole reason this function exists: a native child webview composites
   * above the DOM regardless of z-index, so a modal opening over the pane
   * would otherwise be drawn *behind* a live web page.
   */
  it("reports a well with a modal over it as covered", () => {
    const el = document.createElement("div");
    const modal = document.createElement("div");
    stubRect(el, { x: 100, y: 0, width: 400, height: 600, left: 100, top: 0 });
    stubHitTest(() => modal);
    expect(isCovered(el)).toBe(true);
  });

  it("counts a partial overlay, not just a full one", () => {
    const el = document.createElement("div");
    const toast = document.createElement("div");
    stubRect(el, { x: 100, y: 0, width: 400, height: 600, left: 100, top: 0 });
    // Centre is clear; one corner is not. A toast in the corner still hides
    // part of the page, and a half-covered pane is worse than a hidden one.
    let call = 0;
    stubHitTest(() => (call++ === 0 ? el : toast));
    expect(isCovered(el)).toBe(true);
  });

  it("treats a collapsed or offscreen well as covered", () => {
    const el = document.createElement("div");
    stubRect(el, { width: 0, height: 0 });
    expect(isCovered(el)).toBe(true);

    stubRect(el, { x: 0, y: 0, width: 400, height: 600, left: 0, top: 0 });
    stubHitTest(() => null);
    expect(isCovered(el)).toBe(true);
  });

  it("does not count the well's own children as an overlay", () => {
    const el = document.createElement("div");
    const child = document.createElement("span");
    el.appendChild(child);
    stubRect(el, { x: 0, y: 0, width: 400, height: 600, left: 0, top: 0 });
    stubHitTest(() => child);
    expect(isCovered(el)).toBe(false);
  });
});

describe("BrowserPane", () => {
  it("pushes the well's rect to the backend on mount", async () => {
    render(<BrowserPane paneId="tab-1" />);
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        "browser_set_bounds",
        expect.objectContaining({ paneId: "tab-1", visible: expect.any(Boolean) }),
      );
    });
  });

  /**
   * The chrome is at the bottom on purpose. A row at the top of the pane ends
   * up under the native webview, which is composited over the whole DOM: the
   * address bar was there and the user could not see it. This fails if the
   * row is ever moved back above the page.
   */
  it("keeps the address bar below the page and the switches", () => {
    render(<BrowserPane paneId="tab-1" />);
    const input = screen.getByLabelText("Address");
    const switches = screen.getByRole("group", { name: "What the agent may do in this page" });
    // `FOLLOWING` on the input means the switches come first in document order.
    expect(
      switches.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const row = input.parentElement!;
    expect(row.parentElement!.lastElementChild).toBe(row);
  });

  /**
   * On a left/right edge the pane is a tall narrow strip: the address field
   * takes its own row and the pills wrap beneath it, instead of being
   * squeezed into one wide row that overflows. Top/bottom keep one row.
   */
  it("reorients the address row into stacked rows on a side edge", () => {
    // The browser defaults to the right edge; top/bottom keep one wide row.
    useDockStore.getState().setEdge("browser", "bottom");
    render(<BrowserPane paneId="tab-1" />);
    let input = screen.getByLabelText("Address");
    let row = input.parentElement!;
    expect(row).toHaveStyle({ flexDirection: "row", alignItems: "center" });
    expect(row.lastElementChild).toHaveStyle({ flexWrap: "nowrap" });
    cleanup();

    useDockStore.getState().setEdge("browser", "left");
    render(<BrowserPane paneId="tab-1" />);
    input = screen.getByLabelText("Address");
    row = input.parentElement!;
    expect(row).toHaveStyle({ flexDirection: "column", alignItems: "stretch" });
    expect(row.lastElementChild).toHaveStyle({ flexWrap: "wrap" });
    expect(input.style.width).toBe("100%");
  });

  /**
   * `browser.pane.webp`: the address field was sized by its own padding and
   * came out a thin strip with the URL's ascenders clipped, next to three
   * unstyled platform buttons. The row is one height now, and every control
   * in it is a pill — jsdom cannot measure that, but it can read the styles
   * that produce it.
   */
  it("draws the address field and every navigation control as one-height pills", () => {
    render(<BrowserPane paneId="tab-1" />);
    expect(screen.getByLabelText("Address")).toHaveStyle({
      height: "30px",
      borderRadius: "999px",
    });
    for (const label of ["Go", "Reload", "Close browser"]) {
      expect(screen.getByLabelText(label)).toHaveStyle({
        height: "30px",
        borderRadius: "999px",
      });
    }
  });

  /**
   * A banner drawn above the well is covered by the native webview the moment
   * a page loads — which is exactly when a navigation error has something to
   * say. It belongs below the page, with the rest of the reachable chrome.
   */
  it("shows a navigation error below the page, not over it", async () => {
    invoke.mockImplementation((cmd: string) =>
      cmd === "browser_open_url" ? Promise.reject("connection refused") : Promise.resolve(null),
    );
    render(<BrowserPane paneId="tab-1" />);
    const input = screen.getByLabelText("Address");
    fireEvent.change(input, { target: { value: "localhost:9999" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const alert = await screen.findByRole("alert");
    // No page loaded, so the well still holds its placeholder — which is how
    // this test finds the rectangle the native view would be composited over.
    const well = screen.getByText(/Enter a URL below/).parentElement!;
    expect(
      well.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("navigates on Enter in the address bar, upgrading a bare host", async () => {
    invoke.mockResolvedValue({ url: "http://localhost:5173/", title: "app" });
    render(<BrowserPane paneId="tab-1" />);
    const input = screen.getByLabelText("Address");
    fireEvent.change(input, { target: { value: "localhost:5173" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("browser_open_url", {
        paneId: "tab-1",
        url: "localhost:5173",
      });
    });
  });

  /**
   * A child webview outlives its React placeholder. Without this the page
   * would keep compositing over the conversation with nothing left to move
   * or hide it.
   */
  it("closes the native pane when it unmounts", async () => {
    const { unmount } = render(<BrowserPane paneId="tab-1" />);
    invoke.mockClear();
    await act(async () => {
      unmount();
    });
    expect(invoke).toHaveBeenCalledWith("browser_close_pane", { paneId: "tab-1" });
  });

  it("surfaces a navigation failure instead of leaving a blank pane", async () => {
    invoke.mockImplementation((cmd: string) =>
      cmd === "browser_open_url" ? Promise.reject("connection refused") : Promise.resolve(null),
    );
    render(<BrowserPane paneId="tab-1" />);
    const input = screen.getByLabelText("Address");
    fireEvent.change(input, { target: { value: "localhost:9999" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("connection refused");
    });
  });

  /**
   * The toolbar is the whole of what the agent may do to the page, so the one
   * switch that can hand out the page's cookies starts off.
   */
  it("starts with scripting off and the other three on", async () => {
    render(<BrowserPane paneId="tab-1" />);
    expect(await screen.findByRole("switch", { name: "Run JavaScript" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    for (const label of ["Navigate", "Read", "Screenshot"]) {
      expect(screen.getByRole("switch", { name: label })).toHaveAttribute("aria-checked", "true");
    }
  });

  /** Flipping a switch sends the whole set, not a delta — the backend stores
   *  what it is given, and a delta would need both sides to agree on a base. */
  it("sends the full permission set when a switch is flipped", async () => {
    render(<BrowserPane paneId="tab-1" />);
    const script = await screen.findByRole("switch", { name: "Run JavaScript" });
    invoke.mockClear();
    invoke.mockResolvedValue({ navigate: true, read: true, capture: true, script: true });
    fireEvent.click(script);
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("browser_set_permissions", {
        paneId: "tab-1",
        permissions: { navigate: true, read: true, capture: true, script: true },
      });
    });
    await waitFor(() => expect(script).toHaveAttribute("aria-checked", "true"));
  });

  /**
   * A scripting grant is pinned to the origin it was made for, and the PAGE
   * can leave that origin on its own. The switch stays lit (the user's
   * setting is intact) but must not claim a capability the backend has
   * already withdrawn.
   */
  it("shows a scripting grant as suspended once the page leaves its origin", async () => {
    render(<BrowserPane paneId="tab-1" />);
    await waitFor(() => expect(listeners.has("browser-permissions-changed")).toBe(true));
    await act(async () => {
      listeners.get("browser-permissions-changed")!({
        payload: {
          paneId: "tab-1",
          permissions: { navigate: true, read: true, capture: true, script: true },
          scriptInScope: false,
        },
      });
    });
    const script = screen.getByRole("switch", { name: "Run JavaScript" });
    expect(script).toHaveAttribute("aria-checked", "false");
    expect(script.getAttribute("title")).toMatch(/Suspended/);
  });

  /** Another pane's switches are not this pane's. */
  it("ignores a permission change belonging to another tab's pane", async () => {
    render(<BrowserPane paneId="tab-1" />);
    await waitFor(() => expect(listeners.has("browser-permissions-changed")).toBe(true));
    await act(async () => {
      listeners.get("browser-permissions-changed")!({
        payload: {
          paneId: "tab-2",
          permissions: { navigate: false, read: false, capture: false, script: true },
          scriptInScope: true,
        },
      });
    });
    expect(screen.getByRole("switch", { name: "Run JavaScript" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("switch", { name: "Navigate" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  /**
   * The switches render on every frame, so a payload missing a key would take
   * the pane down with it — page and all. Unknown fields fall back to the
   * default, which has scripting OFF: the safe direction to be wrong in.
   */
  it("falls back to safe defaults for a malformed permissions payload", () => {
    expect(normalizePermissions(undefined)).toEqual({
      permissions: { navigate: true, read: true, capture: true, script: false },
      scriptInScope: true,
    });
    // A truthy payload of the wrong shape — what a stale backend, or a mocked
    // bridge that answers every command alike, actually hands over.
    expect(normalizePermissions({ url: "http://x/", title: "T" })).toEqual({
      permissions: { navigate: true, read: true, capture: true, script: false },
      scriptInScope: true,
    });
    expect(
      normalizePermissions({ permissions: { script: true }, scriptInScope: false }),
    ).toEqual({
      permissions: { navigate: true, read: true, capture: true, script: true },
      scriptInScope: false,
    });
  });

  /**
   * The `browser` tool's resize is the one writer the pane cannot see coming:
   * the page ends up at a size the well is not, and without the badge nothing
   * on screen says so or offers a way back.
   */
  it("shows the model's viewport and restores the pane's size when the badge is clicked", async () => {
    render(<BrowserPane paneId="tab-1" />);
    await waitFor(() => expect(listeners.has("browser-viewport-changed")).toBe(true));
    await act(async () => {
      listeners.get("browser-viewport-changed")!({
        payload: { paneId: "tab-1", width: 375, height: 812, overridden: true },
      });
    });
    const badge = await screen.findByLabelText(/Viewport 375×812/);

    invoke.mockClear();
    fireEvent.click(badge);
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("browser_resize_viewport", {
        paneId: "tab-1",
        width: null,
        height: null,
      });
    });
    await waitFor(() => expect(screen.queryByLabelText(/Viewport /)).toBeNull());
  });

  /**
   * One pane is mounted per tab with the browser open, and every one of them
   * hears every pane's event. Acting on another pane's viewport would put a
   * badge (and a reset button that resizes someone else's page) on this one.
   */
  it("ignores a viewport change belonging to another tab's pane", async () => {
    render(<BrowserPane paneId="tab-1" />);
    await waitFor(() => expect(listeners.has("browser-viewport-changed")).toBe(true));
    await act(async () => {
      listeners.get("browser-viewport-changed")!({
        payload: { paneId: "tab-2", width: 375, height: 812, overridden: true },
      });
    });
    expect(screen.queryByLabelText(/Viewport /)).toBeNull();
  });

  /**
   * Sessions open lazily: the pane can be mounted for a whole conversation
   * before there is a session to bind it to. The bounds do not change when one
   * arrives, so without the id in the dedupe key the binding the `browser`
   * tool resolves through would never be published at all.
   */
  it("re-publishes its bounds when a lazily-opened session arrives", async () => {
    const { rerender } = render(<BrowserPane paneId="tab-1" />);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("browser_set_bounds", expect.anything()));
    invoke.mockClear();
    rerender(<BrowserPane paneId="tab-1" sessionId="sess-a" />);
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        "browser_set_bounds",
        expect.objectContaining({ paneId: "tab-1", sessionId: "sess-a" }),
      );
    });
  });

  /** `overridden: false` is the tool handing the size back — nothing to show. */
  it("shows no badge when the page is at the pane's own size", async () => {
    render(<BrowserPane paneId="tab-1" />);
    await waitFor(() => expect(listeners.has("browser-viewport-changed")).toBe(true));
    await act(async () => {
      listeners.get("browser-viewport-changed")!({
        payload: { paneId: "tab-1", width: 520, height: 900, overridden: false },
      });
    });
    expect(screen.queryByLabelText(/Viewport /)).toBeNull();
  });
});

/**
 * The `browser` tool asks for a pane by *session*, because that is all it
 * knows; only this side knows which tab is showing that session. Opening the
 * browser on the wrong tab would composite a page over an unrelated
 * conversation.
 */
describe("useBrowserPaneEvents", () => {
  function Harness() {
    useBrowserPaneEvents();
    return null;
  }

  it("opens the browser on the tab showing the session that asked", async () => {
    useUiStore.setState({
      browserTabs: {},
      tabs: [
        { id: "tab-1", kind: "conversation", title: "a", cwd: "/a", sessionId: "sess-a" },
        { id: "tab-2", kind: "conversation", title: "b", cwd: "/b", sessionId: "sess-b" },
      ],
      activeTabId: "tab-1",
    });
    render(<Harness />);
    await waitFor(() => expect(listeners.has("browser-open-requested")).toBe(true));
    await act(async () => {
      listeners.get("browser-open-requested")!({ payload: { sessionId: "sess-b" } });
    });
    expect(useUiStore.getState().browserTabs).toEqual({ "tab-2": true });
  });

  it("drops a request for a session no tab is showing", async () => {
    useUiStore.setState({
      browserTabs: {},
      tabs: [{ id: "tab-1", kind: "conversation", title: "a", cwd: "/a", sessionId: "sess-a" }],
      activeTabId: "tab-1",
    });
    render(<Harness />);
    await waitFor(() => expect(listeners.has("browser-open-requested")).toBe(true));
    await act(async () => {
      listeners.get("browser-open-requested")!({ payload: { sessionId: "gone" } });
    });
    expect(useUiStore.getState().browserTabs).toEqual({});
  });

  it("closes only the pane the backend tore down", async () => {
    useUiStore.setState({ browserTabs: { "tab-1": true, "tab-2": true } });
    render(<Harness />);
    await waitFor(() => expect(listeners.has("browser-closed")).toBe(true));
    await act(async () => {
      listeners.get("browser-closed")!({ payload: { paneId: "tab-1" } });
    });
    expect(useUiStore.getState().browserTabs).toEqual({ "tab-2": true });
  });
});

describe("per-tab browser state", () => {
  it("toggles one tab's pane without touching another's", () => {
    useUiStore.setState({ browserTabs: {} });
    useUiStore.getState().toggleBrowser("tab-1");
    useUiStore.getState().toggleBrowser("tab-2");
    useUiStore.getState().toggleBrowser("tab-1");
    expect(useUiStore.getState().browserTabs).toEqual({ "tab-2": true });
  });

  /** Tab ids are reused (`settings`, and a reopened conversation keys off its
   *  path), so a flag left behind would reopen a browser nobody asked for. */
  it("forgets a closed tab's pane", () => {
    useUiStore.setState({
      tabs: [{ id: "tab-1", kind: "conversation", title: "a", cwd: "/a" }],
      activeTabId: "tab-1",
      browserTabs: { "tab-1": true },
    });
    useUiStore.getState().closeTab("tab-1");
    expect(useUiStore.getState().browserTabs).toEqual({});
  });
});
