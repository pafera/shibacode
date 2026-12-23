import { describe, it, expect, afterEach } from "vitest";
import { formatChord } from "./keyboard";

const ORIGINAL_PLATFORM = navigator.platform;

function stubPlatform(platform: string): void {
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true });
}

afterEach(() => {
  stubPlatform(ORIGINAL_PLATFORM);
});

describe("formatChord", () => {
  it("renders the macOS glyph", () => {
    stubPlatform("MacIntel");
    expect(formatChord("CmdOrCtrl+KeyW")).toBe("⌘W");
  });

  it("renders Ctrl+… on Windows and Linux", () => {
    stubPlatform("Win32");
    expect(formatChord("CmdOrCtrl+KeyW")).toBe("Ctrl+W");
    stubPlatform("Linux x86_64");
    expect(formatChord("CmdOrCtrl+ArrowUp")).toBe("Ctrl+Up");
  });
});
