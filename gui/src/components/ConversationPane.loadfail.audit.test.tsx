import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

import { render, screen, act } from "@testing-library/react";
import { ConversationPane } from "./conversation/ConversationPane";
import type { Tab } from "../types";

const TAB: Tab = { id: "conv-x", kind: "conversation", title: "old chat", cwd: "/repo", sessionPath: "/data/sessions/x.json" };

beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  Object.defineProperty(window, "speechSynthesis", { value: { cancel: vi.fn(), speak: vi.fn() }, writable: true });
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "list_gui_commands": return Promise.resolve([]);
      case "get_shiba_design": return Promise.resolve("c");
      case "list_branches": return Promise.resolve([]);
      case "load_session": return Promise.reject(new Error("session file is corrupt: expected value at line 1 column 1"));
      default: return Promise.resolve(null);
    }
  });
});

test("audit: a failed load_session is shown, not rendered as an empty conversation", async () => {
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<ConversationPane tab={TAB} />);
  await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
  expect(err).toHaveBeenCalledWith("load_session failed:", expect.any(Error));
  expect(screen.queryByText(/corrupt|failed to load|could not load/i)).not.toBeNull();
});
