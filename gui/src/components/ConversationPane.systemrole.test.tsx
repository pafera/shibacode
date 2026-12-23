import { vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string) => {
    const m = (role: string, text: string) => ({ role, text, reasoning: null, tool_calls: [], tool_call_id: null, images: [] });
    if (cmd === "load_session") return Promise.resolve([m("system", "You are shibacode"), m("user", "hello there")]);
    if (cmd === "list_gui_commands" || cmd === "list_branches") return Promise.resolve([]);
    if (cmd === "get_provider_settings") return Promise.resolve({ server_url: "x", model: "m" });
    return Promise.resolve(null);
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

import { render, screen } from "@testing-library/react";
import { ConversationPane } from "./ConversationPane";

test("a reopened session does not show the system prompt", async () => {
  (Element.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = vi.fn();
  render(<ConversationPane tab={{ id: "t", kind: "conversation", title: "A", cwd: "/repo", sessionPath: "/s/A.json" }} />);
  expect(await screen.findByText("hello there")).toBeInTheDocument();
  expect(screen.queryByText(/You are shibacode/)).toBeNull();
});
