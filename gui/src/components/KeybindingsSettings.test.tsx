import { vi, afterEach } from "vitest";
import { render, fireEvent, screen, within } from "@testing-library/react";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import KeybindingsSettings from "./KeybindingsSettings";
import { useSettingsStore } from "../stores/settings";

/** jsdom's platform, restored after a test that stubs it. */
const ORIGINAL_PLATFORM = navigator.platform;

/** Pretend the page runs on `platform` ("Win32", "MacIntel", …). */
function stubPlatform(platform: string): void {
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true });
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation(() => Promise.resolve(undefined));
  useSettingsStore.setState({ guiKeybindings: {} });
});

afterEach(() => {
  stubPlatform(ORIGINAL_PLATFORM);
});

/// The row a label belongs to, so a marker is asserted where it is rendered.
function row(label: string): HTMLElement {
  const cell = screen.getByText(label);
  const tr = cell.closest("tr");
  if (!tr) throw new Error(`no row for ${label}`);
  return tr;
}

describe("KeybindingsSettings", () => {
  it("says whether the chord shown is the built-in default or the user's", () => {
    useSettingsStore.setState({ guiKeybindings: { gui_close_tab: "CmdOrCtrl+KeyE" } });
    render(<KeybindingsSettings />);

    expect(within(row("New Chat")).getByText(/\(default\)/)).toBeTruthy();
    expect(within(row("Close Tab")).getByText(/\(yours\)/)).toBeTruthy();
    // A row with no chord at all has nothing to attribute.
    expect(within(row("Open Settings")).queryByText(/\((default|yours)\)/)).toBeNull();
  });

  it("resets one row to its default without touching the others", () => {
    useSettingsStore.setState({
      guiKeybindings: { gui_close_tab: "CmdOrCtrl+KeyE", gui_new_chat: "CmdOrCtrl+KeyJ" },
    });
    render(<KeybindingsSettings />);

    fireEvent.click(within(row("Close Tab")).getByRole("button", { name: /Reset Close Tab/ }));

    expect(useSettingsStore.getState().guiKeybindings.gui_close_tab).toBeUndefined();
    expect(useSettingsStore.getState().guiKeybindings.gui_new_chat).toBe("CmdOrCtrl+KeyJ");
    expect(within(row("Close Tab")).getByText(/\(default\)/)).toBeTruthy();
  });

  it("offers no reset on a row the user has not set", () => {
    render(<KeybindingsSettings />);
    expect(within(row("New Chat")).queryByRole("button", { name: /Reset New Chat/ })).toBeNull();
  });

  it("labels chords Ctrl+… off macOS and names Alt+F4 for Quit", () => {
    stubPlatform("Win32");
    render(<KeybindingsSettings />);

    // Ctrl, not ⌘.
    expect(within(row("Close Tab")).getByText(/Ctrl\+W/)).toBeTruthy();
    // Windows has no Ctrl+Q (the terminal pane needs the key): the row names
    // Alt+F4 instead, and cannot be rebound.
    const quit = row("Quit");
    expect(within(quit).getByText("Alt+F4")).toBeTruthy();
    expect(within(quit).queryByText(/default/)).toBeNull();
    fireEvent.click(quit);
    expect(within(quit).queryByText("Press a key...")).toBeNull();
  });

  it("warns that the browser owns Ctrl+W/N/T when no native window is hosting", () => {
    stubPlatform("Win32");
    render(<KeybindingsSettings />);
    expect(screen.getByText(/taken by the browser/)).toBeTruthy();
    expect(screen.getByText(/shibacode --gui/)).toBeTruthy();
  });
});
