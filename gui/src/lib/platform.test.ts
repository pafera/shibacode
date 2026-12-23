import { describe, it, expect, vi, afterEach } from "vitest";
import { hostOS, sandboxBackendText } from "./platform";

/** Force the platform string the detector reads: Chrome's UA-CH field, else navigator.platform. */
function stubPlatform(platform: string): void {
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("hostOS", () => {
  it("detects macOS", () => {
    stubPlatform("MacIntel");
    expect(hostOS()).toBe("mac");
  });

  it("detects Windows", () => {
    stubPlatform("Win32");
    expect(hostOS()).toBe("windows");
  });

  it("falls back to linux for anything else", () => {
    stubPlatform("Linux x86_64");
    expect(hostOS()).toBe("linux");
  });

  it("prefers userAgentData.platform when the browser sets it", () => {
    stubPlatform("Linux x86_64");
    Object.defineProperty(navigator, "userAgentData", {
      value: { platform: "Windows" },
      configurable: true,
    });
    try {
      expect(hostOS()).toBe("windows");
    } finally {
      delete (navigator as any).userAgentData;
    }
  });
});

describe("sandboxBackendText", () => {
  it("names the Unix backends off Windows", () => {
    stubPlatform("MacIntel");
    expect(sandboxBackendText()).toBe("this host has no sandbox-exec (macOS) or bwrap (Linux)");
  });

  it("says Windows has no backend", () => {
    stubPlatform("Win32");
    expect(sandboxBackendText()).toContain("Windows has none yet");
  });
});
