import { vi } from "vitest";

const writeText = vi.fn<(t: string) => Promise<void>>(() => Promise.resolve());
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: (t: string) => writeText(t) }));

import { render, screen, fireEvent } from "@testing-library/react";
import { AssistantMessage } from "./AssistantMessage";

const msg = (text: string) => ({
  role: "assistant" as const, text, reasoning: null, tool_calls: [], tool_call_id: null, images: [],
});

test("copy reply writes the raw message text", () => {
  render(<AssistantMessage msg={msg("**hi** there")} />);
  fireEvent.click(screen.getByRole("button", { name: "copy reply" }));
  expect(writeText).toHaveBeenCalledWith("**hi** there");
});

test("no copy button while streaming or when empty", () => {
  render(<><AssistantMessage streaming msg={msg("partial")} /><AssistantMessage msg={msg("")} /></>);
  expect(screen.queryByRole("button", { name: "copy reply" })).toBeNull();
});
