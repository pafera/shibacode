import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Terminal } from "@xterm/xterm";

const { writeText } = vi.hoisted(() => ({ writeText: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText }));

import { installCopyOnSelect, installDocumentCopyOnSelect } from "./copyOnSelect";

/** xterm's debounce window; must match the module constant. */
const DEBOUNCE_MS = 120;

/**
 * A fake `Terminal` exposing just the selection surface `installCopyOnSelect`
 * touches: the `onSelectionChange` event (disposable-subscriber shaped, like
 * xterm's `IEvent`) and a scriptable `getSelection()`.
 */
function makeTerminal(selection: () => string): {
  terminal: Terminal;
  fireSelectionChange: () => void;
} {
  const listeners: Array<() => void> = [];
  const terminal = {
    getSelection: selection,
    onSelectionChange: (fn: () => void) => {
      listeners.push(fn);
      return {
        dispose: () => {
          const i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        },
      };
    },
  } as unknown as Terminal;
  return { terminal, fireSelectionChange: () => listeners.forEach((fn) => fn()) };
}

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("installCopyOnSelect", () => {
  it("copies the selection once the debounce elapses after a selection change", async () => {
    const { terminal, fireSelectionChange } = makeTerminal(() => "git status");
    installCopyOnSelect(terminal, { enabled: () => true });

    fireSelectionChange();
    expect(writeText).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("git status");
  });

  it("collapses the per-cell selection-change burst into one write", async () => {
    // xterm fires onSelectionChange per changed cell during a drag, so a
    // trailing debounce must coalesce the burst into a single clipboard write.
    const { terminal, fireSelectionChange } = makeTerminal(() => "a long selection");
    installCopyOnSelect(terminal, { enabled: () => true });

    fireSelectionChange();
    vi.advanceTimersByTime(60);
    fireSelectionChange();
    vi.advanceTimersByTime(60);
    fireSelectionChange();

    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it("does not copy when the setting is off", async () => {
    const { terminal, fireSelectionChange } = makeTerminal(() => "selected");
    installCopyOnSelect(terminal, { enabled: () => false });

    fireSelectionChange();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("does not copy an empty selection (e.g. a click that cleared it)", async () => {
    const { terminal, fireSelectionChange } = makeTerminal(() => "");
    installCopyOnSelect(terminal, { enabled: () => true });

    fireSelectionChange();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("re-reads the selection at write time, not at event time", async () => {
    // The final onSelectionChange fires before the selection is settled; the
    // write must read the current selection, or the last drag cell is copied.
    let selection = "intermediate";
    const { terminal, fireSelectionChange } = makeTerminal(() => selection);
    installCopyOnSelect(terminal, { enabled: () => true });

    fireSelectionChange();
    selection = "final";
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).toHaveBeenCalledWith("final");
  });

  it("disposing cancels a pending write", async () => {
    const { terminal, fireSelectionChange } = makeTerminal(() => "git status");
    const dispose = installCopyOnSelect(terminal, { enabled: () => true });

    fireSelectionChange();
    dispose();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe("installDocumentCopyOnSelect", () => {
  /**
   * Stubs `document.getSelection` — jsdom's own Selection is partial and does
   * not emit `selectionchange`, so the event is dispatched by hand.
   */
  function selectIn(el: Node | null, text: string): void {
    vi.spyOn(document, "getSelection").mockReturnValue({
      isCollapsed: text === "",
      anchorNode: el,
      focusNode: el,
      toString: () => text,
    } as unknown as Selection);
  }

  function fire(): void {
    document.dispatchEvent(new Event("selectionchange"));
  }

  // `document` is shared across tests in this file, so an undisposed listener
  // would answer the next test's `fire()` too.
  const disposers: Array<() => void> = [];
  function install(enabled: () => boolean): () => void {
    const dispose = installDocumentCopyOnSelect(document, { enabled });
    disposers.push(dispose);
    return dispose;
  }

  afterEach(() => {
    disposers.splice(0).forEach((d) => d());
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("copies a settled selection after the debounce", async () => {
    const p = document.createElement("p");
    document.body.append(p);
    install(() => true);

    selectIn(p, "compaction dropped 12 messages");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).toHaveBeenCalledWith("compaction dropped 12 messages");
  });

  it("collapses a drag burst into one write", async () => {
    const p = document.createElement("p");
    document.body.append(p);
    install(() => true);

    selectIn(p, "par");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    selectIn(p, "partial");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("partial");
  });

  it("ignores selections inside a text field", async () => {
    // Selecting composer text to overwrite it must not clobber the clipboard
    // the user is about to paste from.
    const input = document.createElement("textarea");
    document.body.append(input);
    install(() => true);

    selectIn(input, "draft prompt");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("ignores selections inside a terminal pane", async () => {
    // xterm's own handler owns those; copying here too would double-write.
    const term = document.createElement("div");
    term.className = "xterm";
    const row = document.createElement("span");
    term.append(row);
    document.body.append(term);
    install(() => true);

    selectIn(row, "cargo build");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("does not rewrite the clipboard for an unchanged selection", async () => {
    const p = document.createElement("p");
    document.body.append(p);
    install(() => true);

    selectIn(p, "same");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the setting is off, or after disposal", async () => {
    const p = document.createElement("p");
    document.body.append(p);
    let on = false;
    const dispose = install(() => on);

    selectIn(p, "off");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).not.toHaveBeenCalled();

    on = true;
    dispose();
    selectIn(p, "disposed");
    fire();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(writeText).not.toHaveBeenCalled();
  });
});
