import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SandboxMenu, buttonTooltip } from "./SandboxMenu";
import { DEFAULT_SANDBOX_PERMISSIONS, type SandboxPermissions } from "../types";

const ORIGINAL_PLATFORM = navigator.platform;

/** Pretend the page runs on `platform` ("Win32", "MacIntel", …). */
function stubPlatform(platform: string): void {
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true });
}

afterEach(() => {
  stubPlatform(ORIGINAL_PLATFORM);
});

function setup(
  overrides: Partial<SandboxPermissions> = {},
  enabled = true,
  effective = true,
  promptAvailable = true,
) {
  const onSetEnabled = vi.fn();
  const onSetPermissions = vi.fn();
  const permissions: SandboxPermissions = { ...DEFAULT_SANDBOX_PERMISSIONS, ...overrides };
  const view = render(
    <SandboxMenu
      enabled={enabled}
      effective={effective}
      permissions={permissions}
      promptAvailable={promptAvailable}
      onSetEnabled={onSetEnabled}
      onSetPermissions={onSetPermissions}
    />,
  );
  return { onSetEnabled, onSetPermissions, permissions, view };
}

const open = () => fireEvent.click(screen.getByLabelText("sandbox permissions"));
const button = () => screen.getByLabelText("sandbox permissions");
const openFine = () => fireEvent.click(screen.getByText("Fine-tune individual permissions"));
const preset = (name: RegExp) => screen.getByRole("menuitemradio", { name });
const netOption = (name: RegExp) => screen.getByRole("menuitemradio", { name });

describe("SandboxMenu", () => {
  it("opens the menu instead of toggling the mode", () => {
    const { onSetEnabled } = setup();
    open();
    // The button used to be the toggle; a click that still flipped the mode
    // would make the menu unreachable.
    expect(onSetEnabled).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("portals the popover above the app so a clipped ancestor cannot cut it off", () => {
    setup();
    open();
    const menu = screen.getByRole("menu");
    // Rendered in a portal (body outside the app root) with a high z-index,
    // so a docked panel's `overflow: hidden` cannot clip it and it always sits
    // over the output area.
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.position).toBe("fixed");
    expect(Number(menu.style.zIndex)).toBeGreaterThan(1000);
  });

  it("toggles the master row to the value it shows", () => {
    const { onSetEnabled } = setup({}, true);
    open();
    fireEvent.click(screen.getByText("Sandbox on"));
    expect(onSetEnabled).toHaveBeenCalledWith(false);
  });

  it("applies a whole policy from one preset, in one click", () => {
    const { onSetPermissions } = setup();
    open();
    fireEvent.click(preset(/Full trust/));
    // A preset is a complete `SandboxPermissions`, so it cannot half-apply.
    expect(onSetPermissions).toHaveBeenCalledWith({
      network: "allow",
      project_write: true,
      temp_write: true,
      cache_write: true,
      credential_read: true,
      git_metadata_write: true,
    });

    onSetPermissions.mockClear();
    fireEvent.click(preset(/Locked down/));
    expect(onSetPermissions).toHaveBeenCalledWith({
      network: "deny",
      project_write: false,
      temp_write: false,
      cache_write: false,
      credential_read: false,
      git_metadata_write: false,
    });
  });

  it("checks the preset that matches the current permissions", () => {
    setup();
    open();
    expect(preset(/Standard/).getAttribute("aria-checked")).toBe("true");
    expect(preset(/Locked down/).getAttribute("aria-checked")).toBe("false");
    expect(preset(/Full trust/).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText(/don't match a preset/)).toBeNull();
  });

  it("marks a hand-edited set as custom rather than leaving every card unselected", () => {
    setup({ credential_read: true });
    open();
    for (const name of [/Locked down/, /Standard/, /Full trust/]) {
      expect(preset(name).getAttribute("aria-checked")).toBe("false");
    }
    expect(screen.getByText(/don't match a preset/)).toBeTruthy();
  });

  it("keeps the drawer shut for a preset and opens it for a custom set", () => {
    // The base design answers "which policy?" and stops: a user who never
    // opens the drawer is never asked what a package cache is.
    setup();
    open();
    expect(screen.queryByText("Write temp files")).toBeNull();
    expect(screen.getByText("Fine-tune individual permissions")).toBeTruthy();
  });

  it("opens the drawer for a saved config that matches no preset", () => {
    setup({ git_metadata_write: true });
    open();
    // Three unselected cards are a dead end; the drawer says why they are.
    expect(screen.getByText("Change git config and hooks")).toBeTruthy();
  });

  it("flips exactly one permission per checkbox", () => {
    const { onSetPermissions } = setup();
    open();
    openFine();
    fireEvent.click(screen.getByText("Edit files in this project"));
    expect(onSetPermissions).toHaveBeenCalledWith({
      ...DEFAULT_SANDBOX_PERMISSIONS,
      project_write: false,
    });

    onSetPermissions.mockClear();
    fireEvent.click(screen.getByText("Read my keys and credentials"));
    expect(onSetPermissions).toHaveBeenCalledWith({
      ...DEFAULT_SANDBOX_PERMISSIONS,
      credential_read: true,
    });
  });

  it("sets the network permission from the three explained options", () => {
    const { onSetPermissions } = setup();
    open();
    openFine();
    fireEvent.click(netOption(/Always allow/));
    expect(onSetPermissions).toHaveBeenCalledWith({
      ...DEFAULT_SANDBOX_PERMISSIONS,
      network: "allow",
    });
    // Exactly one is checked at a time.
    expect(netOption(/Ask me first/).getAttribute("aria-checked")).toBe("true");
    expect(netOption(/Always allow/).getAttribute("aria-checked")).toBe("false");
  });

  it("closes on Escape and on an outside click", () => {
    setup();
    open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    open();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("badges the button with the permissions wider than the default", () => {
    setup({ network: "allow", credential_read: true, git_metadata_write: true });
    expect(button().textContent).toBe("🛡 Sandbox +3");

    const plain = setup({}, true, true);
    expect(plain.view.container.textContent).toContain("🛡 Sandbox");
  });

  it("stays editable while the sandbox is off, dimmed", () => {
    const { onSetPermissions } = setup({}, false, false);
    // Permissions outlive the flag, so a user may want to set them first.
    expect(button().textContent).toBe("🛡");
    open();
    openFine();
    fireEvent.click(screen.getByText("Write temp files"));
    expect(onSetPermissions).toHaveBeenCalledWith({
      ...DEFAULT_SANDBOX_PERMISSIONS,
      temp_write: false,
    });
  });

  it("paints an unenforceable 'on' differently from an enforced one", () => {
    const enforced = setup({}, true, true);
    const enforcedBg = button().style.background;
    enforced.view.unmount();

    setup({}, true, false);
    const unenforcedBg = button().style.background;
    // Amber vs green: the one state with no pill, so the button is the only
    // place a user can see that nothing is being confined.
    expect(unenforcedBg).not.toBe(enforcedBg);
    expect(unenforcedBg).not.toBe("");
  });

  it("says which network state actually grants egress when nothing can prompt", () => {
    // Agent mode bypasses approvals, so `Ask` can never raise its prompt and
    // resolves to a deny — leaving it and `Never` as the same policy. A user
    // toggling between two states that do nothing reads the control as broken.
    const bypassed = setup({}, true, true, false);
    open();
    openFine();
    expect(screen.getByText(/Ask behaves as Never/)).toBeTruthy();
    bypassed.view.unmount();

    setup();
    open();
    openFine();
    expect(screen.queryByText(/Ask behaves as Never/)).toBeNull();
  });

  it("summarizes the state in one line for the tooltip and the StatusBar", () => {
    const line = buttonTooltip(true, true, { ...DEFAULT_SANDBOX_PERMISSIONS, network: "deny" });
    expect(line).toContain("network: deny");
    expect(line).toContain("project ✓");
    expect(line).toContain("credentials ✗");
    expect(buttonTooltip(false, false, DEFAULT_SANDBOX_PERMISSIONS)).toContain("OFF");
    expect(buttonTooltip(true, false, DEFAULT_SANDBOX_PERMISSIONS)).toContain("NOT ENFORCED");
  });

  it("names the platform's credential paths in the hint", () => {
    stubPlatform("Win32");
    setup();
    open();
    openFine();
    expect(screen.getByText(/AppData\/Roaming\/GitHub CLI/)).toBeTruthy();
    stubPlatform("MacIntel");
  });

  it("says Windows has no sandbox backend when nothing is enforced", () => {
    stubPlatform("Win32");
    expect(buttonTooltip(true, false, DEFAULT_SANDBOX_PERMISSIONS)).toContain("Windows has none yet");
    setup({}, true, false);
    open();
    openFine();
    expect(screen.getByText(/Windows has none yet/)).toBeTruthy();
    stubPlatform("MacIntel");
  });
});
