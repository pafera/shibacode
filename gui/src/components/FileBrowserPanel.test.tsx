import { vi, beforeAll } from "vitest";
import { render, fireEvent, waitFor, act } from "@testing-library/react";
import { FileBrowserPanel } from "./FileBrowserPanel";
import type { DirEntry } from "../types";

// Mock the Tauri invoke function.
const mockInvoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

function makeEntry(overrides: Partial<DirEntry> & { name: string }): DirEntry {
  return {
    path: `/test/${overrides.name}`,
    is_dir: false,
    is_file: true,
    size: 1024,
    ...overrides,
  };
}

describe("FileBrowserPanel", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  beforeEach(() => {
    mockInvoke.mockReset();
  });

  // The panel's only tabindex=0 element is the entry-list container. jsdom's
  // fireEvent.focus dispatches a non-bubbling focus event that React 18's
  // delegated onFocus (via focusin) never sees, so the panel's onFocus only
  // fires on a real .focus() call.
  function getListEl(container: HTMLElement): HTMLDivElement {
    const el = container.querySelector('div[tabindex="0"]');
    expect(el).toBeTruthy();
    return el as HTMLDivElement;
  }

  // The entry row is the closest role=option ancestor of the row's name span
  // (the name is wrapped in a Tooltip span, so parentElement is not the row).
  function rowEl(getByText: (text: string) => HTMLElement, name: string): HTMLElement {
    return getByText(name).closest('[role="option"]') as HTMLElement;
  }

  // Shared scaffold: set up mockInvoke (default mockResolvedValue(entries),
  // or an optional mockSetup for mockResolvedValueOnce chains), render the
  // panel, and wait for the initial list_directory call. Returns the render
  // utils plus the list element and a focusList() helper.
  async function setup(
    cwd: string,
    entries: DirEntry[],
    opts?: {
      mockSetup?: () => void;
      onSelect?: (paths: string[]) => void;
      onClose?: () => void;
    }
  ) {
    if (opts?.mockSetup) {
      opts.mockSetup();
    } else {
      mockInvoke.mockResolvedValue(entries);
    }
    const utils = render(
      <FileBrowserPanel
        cwd={cwd}
        onSelect={opts?.onSelect ?? (() => {})}
        onClose={opts?.onClose ?? (() => {})}
      />
    );
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalled();
    });
    const listEl = getListEl(utils.container);
    return {
      ...utils,
      listEl,
      focusList: () => {
        act(() => {
          listEl.focus();
        });
      },
    };
  }

  it("renders the directory listing with entries", async () => {
    const entries: DirEntry[] = [
      makeEntry({ name: "src", is_dir: true, size: 0 }),
      makeEntry({ name: "README.md", size: 512 }),
    ];
    const { getByText } = await setup("/test", entries);

    await waitFor(() => {
      expect(getByText("src")).toBeTruthy();
    });
    expect(getByText("README.md")).toBeTruthy();
  });

  it("toggles file selection when checkbox is clicked", async () => {
    const entries: DirEntry[] = [
      makeEntry({ name: "main.rs", path: "/test/main.rs", size: 2048 }),
    ];
    const { getByText, container } = await setup("/test", entries);

    await waitFor(() => {
      expect(getByText("main.rs")).toBeTruthy();
    });

    // Find the checkbox span (the ✓ indicator) inside the entry row.
    const checkbox = container.querySelector(
      'span[style*="width: 18px"][style*="height: 18px"]'
    ) as HTMLSpanElement;
    expect(checkbox).toBeTruthy();

    // Click to check.
    fireEvent.click(checkbox);
    // The button text should now show "Add selected (1)"
    expect(getByText(/Add selected \(1\)/)).toBeTruthy();

    // Click again to uncheck.
    fireEvent.click(checkbox);
    // Now the button should just say "Add selected" (no count)
    expect(getByText("Add selected")).toBeTruthy();
  });

  it("navigates into a directory on click", async () => {
    // First call returns entries with a subdirectory.
    const firstEntries: DirEntry[] = [
      makeEntry({ name: "lib", path: "/test/lib", is_dir: true, size: 0 }),
    ];
    // Second call returns entries inside that subdirectory.
    const secondEntries: DirEntry[] = [
      makeEntry({ name: "mod.rs", path: "/test/lib/mod.rs", size: 128 }),
    ];
    const { getByText } = await setup("/test", [], {
      mockSetup: () =>
        mockInvoke.mockResolvedValueOnce(firstEntries).mockResolvedValueOnce(secondEntries),
    });

    await waitFor(() => {
      expect(getByText("lib")).toBeTruthy();
    });

    // A SINGLE click on a directory row navigates into it (a click on a file
    // row toggles its checkbox instead) — see the row's `onClick` in
    // FileBrowserPanel.tsx. This assertion used to fire `dblClick`, which
    // jsdom dispatches as a `dblclick` event that React's `onClick` never
    // sees, so the test silently exercised nothing and failed on the
    // follow-up assertion instead.
    fireEvent.click(getByText("lib"));

    await waitFor(() => {
      expect(getByText("mod.rs")).toBeTruthy();
    });

    // invoke should have been called twice: once for "/test", once for "/test/lib".
    expect(mockInvoke).toHaveBeenCalledWith("list_directory", { path: "/test/lib" });
  });

  it("moves the highlight to a row on mouse click", async () => {
    const entries: DirEntry[] = ["a", "b"].map((n) =>
      makeEntry({ name: n, path: `/${n}` })
    );
    const { getByText, focusList } = await setup("/", entries);
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    focusList();
    // Focus lands the highlight on the first row.
    expect(rowEl(getByText, "a").style.background).toBe("var(--ui-hover-bg)");

    // Click the second entry's name span; the highlight moves to it.
    fireEvent.click(getByText("b"));
    expect(rowEl(getByText, "b").style.background).toBe("var(--ui-hover-bg)");
    expect(rowEl(getByText, "a").style.background).not.toBe("var(--ui-hover-bg)");
  });

  it('calls onSelect with checked paths on "Add selected"', async () => {
    const entries: DirEntry[] = [
      makeEntry({ name: "file.txt", path: "/test/file.txt", size: 256 }),
      makeEntry({ name: "other.txt", path: "/test/other.txt", size: 128 }),
    ];
    const onSelect = vi.fn();
    const { getByText, container } = await setup("/test", entries, { onSelect });

    await waitFor(() => {
      expect(getByText("file.txt")).toBeTruthy();
    });

    // Click both checkboxes.
    const checkboxes = container.querySelectorAll(
      'span[style*="width: 18px"][style*="height: 18px"]'
    );
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);

    // Click "Add selected (2)".
    fireEvent.click(getByText(/Add selected \(2\)/));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(["/test/file.txt", "/test/other.txt"]);
  });

  it('calls onClose on "Cancel"', async () => {
    const onClose = vi.fn();
    const { getByText } = await setup("/test", [], { onClose });

    await waitFor(() => {
      expect(getByText("Directory is empty")).toBeTruthy();
    });

    fireEvent.click(getByText("Cancel"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("makes the entry list focusable and highlights the first row on focus", async () => {
    const entries: DirEntry[] = [makeEntry({ name: "a", path: "/a" })];
    const { getByText, listEl, focusList } = await setup("/", entries);
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    expect(listEl.tabIndex).toBe(0);
    focusList();
    expect(rowEl(getByText, "a").style.background).toBe("var(--ui-hover-bg)");
    // ARIA: aria-activedescendant tracks the roving highlight (row 0 here)
    // and the entry rows mirror their checked state in aria-selected.
    expect(listEl.getAttribute("aria-activedescendant")).toBe("fbr-0");
    expect(rowEl(getByText, "a").getAttribute("aria-selected")).toBe("false");
  });

  it("moves the highlight with ArrowDown/ArrowUp and clamps at the ends", async () => {
    const entries: DirEntry[] = ["a", "b", "c"].map((n) =>
      makeEntry({ name: n, path: `/${n}` })
    );
    const { getByText, listEl, focusList } = await setup("/", entries);
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    focusList();
    expect(rowEl(getByText, "a").style.background).toBe("var(--ui-hover-bg)");

    fireEvent.keyDown(listEl, { key: "ArrowDown" });
    expect(rowEl(getByText, "b").style.background).toBe("var(--ui-hover-bg)");
    expect(rowEl(getByText, "a").style.background).not.toBe("var(--ui-hover-bg)");

    fireEvent.keyDown(listEl, { key: "ArrowDown" });
    expect(rowEl(getByText, "c").style.background).toBe("var(--ui-hover-bg)");

    // ArrowDown on the last row clamps (stays), no wrap.
    fireEvent.keyDown(listEl, { key: "ArrowDown" });
    expect(rowEl(getByText, "c").style.background).toBe("var(--ui-hover-bg)");
    expect(rowEl(getByText, "a").style.background).not.toBe("var(--ui-hover-bg)");

    fireEvent.keyDown(listEl, { key: "ArrowUp" });
    expect(rowEl(getByText, "b").style.background).toBe("var(--ui-hover-bg)");

    fireEvent.keyDown(listEl, { key: "ArrowUp" });
    expect(rowEl(getByText, "a").style.background).toBe("var(--ui-hover-bg)");

    // ArrowUp on the first row clamps (stays).
    fireEvent.keyDown(listEl, { key: "ArrowUp" });
    expect(rowEl(getByText, "a").style.background).toBe("var(--ui-hover-bg)");
  });

  it("navigates to the parent directory on ArrowLeft", async () => {
    const entries: DirEntry[] = [
      makeEntry({ name: "mod.rs", path: "/test/src/mod.rs" }),
    ];
    const { getByText, listEl, focusList } = await setup("/test/src", entries);
    await waitFor(() => {
      expect(getByText("mod.rs")).toBeTruthy();
    });
    expect(mockInvoke).toHaveBeenCalledWith("list_directory", { path: "/test/src" });
    focusList();
    fireEvent.keyDown(listEl, { key: "ArrowLeft" });
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenLastCalledWith("list_directory", { path: "/test" });
    });
  });

  it("enters the highlighted directory on ArrowRight", async () => {
    const entries: DirEntry[] = [
      makeEntry({ name: "lib", path: "/test/lib", is_dir: true, size: 0 }),
    ];
    const { getByText, listEl, focusList } = await setup("/test", entries);
    await waitFor(() => {
      expect(getByText("lib")).toBeTruthy();
    });
    // The ".." parent row always renders (even while loading or when the
    // search filter empties the list) and always owns index 0.
    expect(getByText("..")).toBeTruthy();
    expect(rowEl(getByText, "..").id).toBe("fbr-0");
    focusList();
    // Highlight starts on the ".." row; move it onto lib.
    fireEvent.keyDown(listEl, { key: "ArrowDown" });
    expect(rowEl(getByText, "lib").style.background).toBe("var(--ui-hover-bg)");
    fireEvent.keyDown(listEl, { key: "ArrowRight" });
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenLastCalledWith("list_directory", { path: "/test/lib" });
    });
  });

  it("toggles the highlighted entry with Space", async () => {
    const entries: DirEntry[] = [makeEntry({ name: "a", path: "/a" })];
    const { getByText, listEl, focusList } = await setup("/", entries);
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    focusList();
    fireEvent.keyDown(listEl, { key: " " });
    expect(getByText(/Add selected \(1\)/)).toBeTruthy();
    // The checked entry mirrors its state in aria-selected.
    expect(rowEl(getByText, "a").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(listEl, { key: " " });
    expect(getByText("Add selected")).toBeTruthy();
  });

  it("Shift+Space range-selects additively from the last Space anchor", async () => {
    const entries: DirEntry[] = ["a", "b", "c"].map((n) =>
      makeEntry({ name: n, path: `/${n}` })
    );

    const first = await setup("/", entries);
    await waitFor(() => {
      expect(first.getByText("a")).toBeTruthy();
    });
    first.focusList();

    // Space on a sets the anchor.
    fireEvent.keyDown(first.listEl, { key: " " });
    expect(first.getByText(/Add selected \(1\)/)).toBeTruthy();

    // Arrow down to c, Shift+Space selects the a..c range.
    fireEvent.keyDown(first.listEl, { key: "ArrowDown" });
    fireEvent.keyDown(first.listEl, { key: "ArrowDown" });
    fireEvent.keyDown(first.listEl, { key: " ", shiftKey: true });
    expect(first.getByText(/Add selected \(3\)/)).toBeTruthy();

    // Re-Shift+Space from b is additive (union of a..b with a..c, never
    // shrinks back to 2).
    fireEvent.keyDown(first.listEl, { key: "ArrowUp" });
    fireEvent.keyDown(first.listEl, { key: " ", shiftKey: true });
    expect(first.getByText(/Add selected \(3\)/)).toBeTruthy();
    first.unmount();

    // With no prior anchor, Shift+Space selects just the highlighted row.
    const second = await setup("/", entries);
    await waitFor(() => {
      expect(second.getByText("a")).toBeTruthy();
    });
    second.focusList();
    fireEvent.keyDown(second.listEl, { key: " ", shiftKey: true });
    expect(second.getByText(/Add selected \(1\)/)).toBeTruthy();
    second.unmount();
  });

  it("submits with Enter when an entry is checked", async () => {
    const entries: DirEntry[] = [makeEntry({ name: "a", path: "/a" })];
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { getByText, listEl, focusList } = await setup("/", entries, { onSelect, onClose });
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    focusList();
    fireEvent.keyDown(listEl, { key: " " });
    fireEvent.keyDown(listEl, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(["/a"]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does nothing on Enter when nothing is checked", async () => {
    const entries: DirEntry[] = [makeEntry({ name: "a", path: "/a" })];
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { getByText, listEl, focusList } = await setup("/", entries, { onSelect, onClose });
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    focusList();
    fireEvent.keyDown(listEl, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not submit on Enter when a button is focused", async () => {
    const entries: DirEntry[] = [makeEntry({ name: "a", path: "/a" })];
    const onSelect = vi.fn();
    const { getByText, listEl, focusList } = await setup("/", entries, { onSelect });
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    focusList();
    fireEvent.keyDown(listEl, { key: " " });
    const addBtn = getByText(/Add selected \(1\)/) as HTMLButtonElement;
    act(() => {
      addBtn.focus();
    });
    fireEvent.keyDown(addBtn, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("closes on Escape even when the filter input is focused", async () => {
    const entries: DirEntry[] = [makeEntry({ name: "a", path: "/a" })];
    const onClose = vi.fn();
    const { getByText, container } = await setup("/", entries, { onClose });
    await waitFor(() => {
      expect(getByText("a")).toBeTruthy();
    });
    const input = container.querySelector(
      'input[placeholder="Filter files…"]'
    ) as HTMLInputElement;
    expect(input).toBeTruthy();
    // The filter input holds focus from the mount effect.
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Enter on the '..' row navigates to the parent when nothing is checked", async () => {
    const entries: DirEntry[] = [makeEntry({ name: "a.rs", path: "/test/a.rs" })];
    const onClose = vi.fn();
    const { getByText, listEl, focusList } = await setup("/test", entries, { onClose });
    await waitFor(() => {
      expect(getByText("a.rs")).toBeTruthy();
    });
    focusList(); // highlight = 0 = the ".." row
    expect(rowEl(getByText, "..").style.background).toBe("var(--ui-hover-bg)");
    fireEvent.keyDown(listEl, { key: "Enter" });
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenLastCalledWith("list_directory", { path: "/" });
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("restores the highlight on the '..' row after navigating", async () => {
    const lib = makeEntry({ name: "lib", path: "/test/lib", is_dir: true, size: 0 });
    const modRs = makeEntry({ name: "mod.rs", path: "/test/lib/mod.rs", size: 128 });
    const { getByText, listEl, focusList } = await setup("/test", [], {
      mockSetup: () => mockInvoke.mockResolvedValueOnce([lib]).mockResolvedValueOnce([modRs]),
    });
    await waitFor(() => {
      expect(getByText("lib")).toBeTruthy();
    });
    focusList();
    fireEvent.keyDown(listEl, { key: "ArrowDown" }); // onto lib
    fireEvent.keyDown(listEl, { key: "ArrowRight" }); // navigate into /test/lib
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenLastCalledWith("list_directory", { path: "/test/lib" });
    });
    // navigateTo nulled the highlight; because the list kept focus, the
    // restore effect re-highlights row 0 — the new ".." row.
    expect(rowEl(getByText, "..").style.background).toBe("var(--ui-hover-bg)");
  });

  it("shows the drive as the root crumb and stops 'up' at C:/", async () => {
    // The host sends Windows paths slashed: C:/Users/ada.
    const entries: DirEntry[] = [makeEntry({ name: "notes.md", path: "C:/Users/ada/notes.md" })];
    const { getByText, container, listEl, focusList } = await setup("C:/Users/ada", entries);
    await waitFor(() => {
      expect(getByText("notes.md")).toBeTruthy();
    });
    // Root crumb is the drive, not a bare "/", and the segments follow it.
    expect(getByText("C:")).toBeTruthy();
    expect(getByText("Users")).toBeTruthy();
    expect(getByText("ada")).toBeTruthy();

    // ".." walks up one real level at a time: C:/Users/ada -> C:/Users.
    focusList();
    fireEvent.keyDown(listEl, { key: "Enter" });
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenLastCalledWith("list_directory", { path: "C:/Users" });
    });

    // And the crumb for the drive navigates to the drive root itself.
    fireEvent.click(getByText("C:"));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenLastCalledWith("list_directory", { path: "C:/" });
    });
    // At the drive root there is no ".." row: up stops at C:/.
    expect(container.textContent).not.toContain("..");
  });
});
