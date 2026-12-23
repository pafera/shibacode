import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import { ToolsModal } from "./ToolsModal";

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "get_disabled_tools") return Promise.resolve(["bash"]);
    if (cmd === "get_max_tool_calls_per_turn") return Promise.resolve(null);
    if (cmd === "save_disabled_tools") return Promise.resolve({ text: "ok", level: "success" });
    if (cmd === "save_max_tool_calls_per_turn")
      return Promise.resolve({ text: "ok", level: "success" });
    return Promise.resolve(undefined);
  });
});

describe("ToolsModal", () => {
  it("sends the disabled list under the camelCase key Tauri expects", async () => {
    const { findByLabelText, findByText } = render(
      <ToolsModal cwd="/p" sessionId="s1" onClose={() => {}} />,
    );
    fireEvent.click(await findByLabelText("Enable bash"));
    fireEvent.click(await findByText("Apply"));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "save_disabled_tools",
        expect.objectContaining({ cwd: "/p", sessionId: "s1", disabledTools: [] }),
      ),
    );
    const [, args] = invokeMock.mock.calls.find(([c]) => c === "save_disabled_tools")!;
    expect(args).not.toHaveProperty("disabled_tools");
  });

  it("passes an empty session id through rather than skipping the save", async () => {
    // The GUI opens sessions lazily; the backend still persists and says so.
    const { findByLabelText, findByText } = render(
      <ToolsModal cwd="/p" sessionId={null} onClose={() => {}} />,
    );
    fireEvent.click(await findByLabelText("Enable bash"));
    fireEvent.click(await findByText("Apply"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "save_disabled_tools",
        expect.objectContaining({ sessionId: "" }),
      ),
    );
  });

  it("disabling a tool adds it to the list", async () => {
    const { findByLabelText, findByText } = render(
      <ToolsModal cwd="/p" sessionId="s1" onClose={() => {}} />,
    );
    fireEvent.click(await findByLabelText("Disable grep"));
    fireEvent.click(await findByText("Apply"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "save_disabled_tools",
        expect.objectContaining({ disabledTools: ["bash", "grep"] }),
      ),
    );
  });

  it("reports an error when the save fails", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_disabled_tools") return Promise.resolve(["bash"]);
      if (cmd === "get_max_tool_calls_per_turn") return Promise.resolve(null);
      return Promise.reject("boom");
    });
    const onOutcome = vi.fn();
    const { findByLabelText, findByText } = render(
      <ToolsModal cwd="/p" sessionId="s1" onOutcome={onOutcome} onClose={() => {}} />,
    );
    fireEvent.click(await findByLabelText("Enable bash"));
    fireEvent.click(await findByText("Apply"));
    await waitFor(() =>
      expect(onOutcome).toHaveBeenCalledWith(
        expect.objectContaining({ level: "error" }),
      ),
    );
  });

  it("surfaces the backend outcome on success", async () => {
    const onOutcome = vi.fn();
    const { findByLabelText, findByText } = render(
      <ToolsModal cwd="/p" sessionId="s1" onOutcome={onOutcome} onClose={() => {}} />,
    );
    fireEvent.click(await findByLabelText("Enable bash"));
    fireEvent.click(await findByText("Apply"));
    await waitFor(() =>
      expect(onOutcome).toHaveBeenCalledWith({ text: "ok", level: "success" }),
    );
  });
});
