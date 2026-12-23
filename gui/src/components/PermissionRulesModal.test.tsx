import { vi, afterEach } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import { PermissionRulesModal } from "./PermissionRulesModal";

const ORIGINAL_PLATFORM = navigator.platform;

/** Pretend the page runs on `platform` ("Win32", "MacIntel", …). */
function stubPlatform(platform: string): void {
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true });
}

afterEach(() => {
  stubPlatform(ORIGINAL_PLATFORM);
});

const LISTS: Record<string, string[]> = {
  list_bash_allow_patterns: ["cargo", "git*"],
  list_bash_deny_patterns: ["rm"],
  list_file_allow_patterns: ["/tmp/**"],
  list_file_deny_patterns: [".env"],
};

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd in LISTS) return Promise.resolve(LISTS[cmd]);
    return Promise.resolve(undefined);
  });
});

const noop = () => {};

describe("PermissionRulesModal", () => {
  it("reads all four rule lists on open", async () => {
    const { findByText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    expect(await findByText("cargo")).toBeTruthy();
    for (const cmd of Object.keys(LISTS)) {
      expect(invokeMock).toHaveBeenCalledWith(cmd, { cwd: "/proj" });
    }
  });

  it("renders every rule from every list", async () => {
    const { findByText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    for (const p of Object.values(LISTS).flat()) {
      expect(await findByText(p)).toBeTruthy();
    }
  });

  it("states that deny wins over allow", async () => {
    const { findByText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    expect(await findByText(/deny is checked before allow/i)).toBeTruthy();
  });

  it("adds a pattern through the matching add_ command and refreshes", async () => {
    const { findByLabelText, findAllByText } = render(
      <PermissionRulesModal cwd="/proj" onClose={noop} />,
    );
    const input = await findByLabelText("Add Bash — allow pattern");
    fireEvent.change(input, { target: { value: "npm run *" } });
    const addButtons = await findAllByText("+ Add");
    // Section order is deny, allow, deny, allow — the allow input is index 1.
    fireEvent.click(addButtons[1]);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("add_bash_allow_pattern", {
        cwd: "/proj",
        pattern: "npm run *",
      }),
    );
    // Refreshed, so the list command ran a second time.
    const listCalls = invokeMock.mock.calls.filter((c) => c[0] === "list_bash_allow_patterns");
    expect(listCalls.length).toBeGreaterThan(1);
  });

  it("submits on Enter as well as the button", async () => {
    const { findByLabelText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    const input = await findByLabelText("Add Files — deny pattern");
    fireEvent.change(input, { target: { value: "**/id_rsa" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("add_file_deny_pattern", {
        cwd: "/proj",
        pattern: "**/id_rsa",
      }),
    );
  });

  it("ignores an empty or whitespace-only pattern", async () => {
    const { findByLabelText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    const input = await findByLabelText("Add Bash — deny pattern");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(invokeMock).toHaveBeenCalled());
    expect(invokeMock).not.toHaveBeenCalledWith("add_bash_deny_pattern", expect.anything());
  });

  it("removes a pattern through the matching remove_ command", async () => {
    const { findByLabelText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    fireEvent.click(await findByLabelText("Remove rm"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("remove_bash_deny_pattern", {
        cwd: "/proj",
        pattern: "rm",
      }),
    );
  });

  it("surfaces a backend failure instead of silently doing nothing", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd in LISTS) return Promise.resolve(LISTS[cmd]);
      return Promise.reject(new Error("pattern rejected"));
    });
    const { findByLabelText, findByText } = render(
      <PermissionRulesModal cwd="/proj" onClose={noop} />,
    );
    const input = await findByLabelText("Add Bash — allow pattern");
    fireEvent.change(input, { target: { value: "bad[" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await findByText(/pattern rejected/)).toBeTruthy();
  });

  it("paints an opaque panel over a dimming backdrop", async () => {
    const { findByRole } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    const dialog = await findByRole("dialog");
    // Both must name a variable applyAppearanceTheme actually defines
    // (gui/src/theme/uiTheme.ts): `var(--x)` with no fallback resolves to
    // nothing, which is how this modal once shipped fully transparent.
    expect(dialog).toHaveStyle({ background: "var(--chrome-bg-surface, #1e1e1e)" });
    expect(dialog.parentElement).toHaveStyle({ background: "rgba(0,0,0,0.6)" });
  });

  it("closes on Escape", async () => {
    const onClose = vi.fn();
    render(<PermissionRulesModal cwd="/proj" onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("shows a Windows path example on Windows", async () => {
    stubPlatform("Win32");
    const { findByLabelText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    const input = (await findByLabelText("Add Files — allow pattern")) as HTMLInputElement;
    expect(input.placeholder).toBe("C:/Temp/**, ~/notes/**");
  });

  it("keeps the Unix path example elsewhere", async () => {
    stubPlatform("MacIntel");
    const { findByLabelText } = render(<PermissionRulesModal cwd="/proj" onClose={noop} />);
    const input = (await findByLabelText("Add Files — allow pattern")) as HTMLInputElement;
    expect(input.placeholder).toBe("/tmp/**, ~/notes/**");
  });
});
