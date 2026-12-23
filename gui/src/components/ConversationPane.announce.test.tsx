import { vi } from "vitest";

const listeners: Array<(e: { payload: Record<string, unknown> }) => void> = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string) => {
    if (cmd === "new_session") return Promise.resolve("A");
    if (cmd === "list_gui_commands" || cmd === "list_branches") return Promise.resolve([]);
    if (cmd === "get_provider_settings") return Promise.resolve({ server_url: "x", model: "m" });
    return Promise.resolve(null);
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_n: string, cb: (e: { payload: Record<string, unknown> }) => void) => {
    listeners.push(cb);
    return Promise.resolve(() => {});
  },
}));

import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";

test("a finished turn is announced to screen readers", async () => {
  (Element.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = vi.fn();
  render(<ConversationPane tab={{ id: "t", kind: "conversation", title: "A", cwd: "/repo" }} />);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(screen.getByRole("button", { name: "cancel" })).toBeInTheDocument());
  await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
  act(() => listeners.forEach((l) => l({ payload: { session_id: "A", kind: "turn_done" } })));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("turn finished"));
});
