import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

let listeners: Array<(e: { payload: Record<string, unknown> }) => void> = [];
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_name: string, cb: (e: { payload: Record<string, unknown> }) => void) =>
    Promise.resolve().then(() => {
      listeners.push(cb);
      return () => {
        listeners = listeners.filter((l) => l !== cb);
      };
    }),
}));

import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";
import type { Tab } from "../types";

const TAB: Tab = { id: "chat-1", kind: "conversation", title: "New chat", cwd: "/repo" };

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  listeners = [];
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands":
        return Promise.resolve([]);
      case "get_shiba_design":
        return Promise.resolve("c");
      case "get_provider_settings":
        return Promise.resolve({ server_url: "https://api.deepseek.com/v1", model: "deepseek-v4-flash" });
      case "deepseek_peak_status":
        return Promise.resolve({ is_deepseek: true, peak: true, approaching: false, minutes_until_peak: null, utc_hour: 7, utc_minute: 420 });
      default:
        return Promise.resolve(null);
    }
  });
});

describe("main-chat DeepSeek peak-hour banner", () => {
  it("shows a bright red banner when the active provider is DeepSeek at peak", async () => {
    render(
      <StrictMode>
        <ConversationPane tab={TAB} />
      </StrictMode>,
    );
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("deepseek_peak_status", expect.objectContaining({ serverUrl: "https://api.deepseek.com/v1" }))
    );
    expect(await screen.findByText(/DeepSeek peak-hour pricing is active/)).toBeTruthy();
    expect(screen.getByText(/7:00 UTC/)).toBeTruthy();
  });

  it("shows the banner when DeepSeek is within 30 minutes before peak", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      switch (cmd) {
        case "list_gui_commands":
          return Promise.resolve([]);
        case "get_shiba_design":
          return Promise.resolve("c");
        case "get_provider_settings":
          return Promise.resolve({ server_url: "https://api.deepseek.com/v1", model: "deepseek-v4-flash" });
        case "deepseek_peak_status":
          return Promise.resolve({ is_deepseek: true, peak: false, approaching: true, minutes_until_peak: 12, utc_hour: 5, utc_minute: 348 });
        default:
          return Promise.resolve(null);
      }
    });
    render(
      <StrictMode>
        <ConversationPane tab={TAB} />
      </StrictMode>,
    );
    expect(await screen.findByText(/DeepSeek peak-hour pricing starts in 12 min/)).toBeTruthy();
  });

  it("hides the banner for DeepSeek off-peak", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      switch (cmd) {
        case "list_gui_commands":
          return Promise.resolve([]);
        case "get_shiba_design":
          return Promise.resolve("c");
        case "get_provider_settings":
          return Promise.resolve({ server_url: "https://api.deepseek.com/v1", model: "deepseek-v4-flash" });
        case "deepseek_peak_status":
          return Promise.resolve({ is_deepseek: true, peak: false, approaching: false, minutes_until_peak: null, utc_hour: 12, utc_minute: 720 });
        default:
          return Promise.resolve(null);
      }
    });
    render(
      <StrictMode>
        <ConversationPane tab={TAB} />
      </StrictMode>,
    );
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("deepseek_peak_status", expect.objectContaining({ serverUrl: "https://api.deepseek.com/v1" }))
    );
    expect(screen.queryByText(/DeepSeek peak-hour pricing/)).toBeNull();
  });

  it("hides the banner for a non-DeepSeek provider even at peak", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      switch (cmd) {
        case "list_gui_commands":
          return Promise.resolve([]);
        case "get_shiba_design":
          return Promise.resolve("c");
        case "get_provider_settings":
          return Promise.resolve({ server_url: "https://openrouter.ai/api/v1", model: "m" });
        case "deepseek_peak_status":
          return Promise.resolve({ is_deepseek: false, peak: false, approaching: false, minutes_until_peak: null, utc_hour: 7, utc_minute: 420 });
        default:
          return Promise.resolve(null);
      }
    });
    render(
      <StrictMode>
        <ConversationPane tab={TAB} />
      </StrictMode>,
    );
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("deepseek_peak_status", expect.objectContaining({ serverUrl: "https://openrouter.ai/api/v1" }))
    );
    expect(screen.queryByText(/DeepSeek peak-hour pricing/)).toBeNull();
  });
});