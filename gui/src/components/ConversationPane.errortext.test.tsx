import { vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string) => {
    // The host's own shape for a CommandError rejection.
    if (cmd === "new_session") return Promise.reject({ Internal: "session is open in another shibacode process" });
    if (cmd === "list_gui_commands" || cmd === "list_branches") return Promise.resolve([]);
    if (cmd === "get_provider_settings") return Promise.resolve({ server_url: "x", model: "m" });
    return Promise.resolve(null);
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

import { render, screen, fireEvent } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";

test("a tagged rejection shows its message, not [object Object]", async () => {
  (Element.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = vi.fn();
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(<ConversationPane tab={{ id: "t", kind: "conversation", title: "A", cwd: "/repo" }} />);
  const ta = screen.getByPlaceholderText(/Send a message/i);
  fireEvent.change(ta, { target: { value: "go" } });
  fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
  expect(await screen.findByText(/open in another shibacode process/)).toBeInTheDocument();
  expect(screen.queryByText(/object Object/)).toBeNull();
});
