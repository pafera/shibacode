import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import { McpPanel, parseArgs, parseEnv } from "./McpPanel";

const SERVERS = [
  { name: "filesystem", command: "npx", enabled: true, is_known: false },
  { name: "github", command: "uvx", enabled: false, is_known: false },
];

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "list_mcp_servers") return Promise.resolve(SERVERS);
    if (cmd === "set_mcp_enabled") return Promise.resolve({ text: "ok", level: "success" });
    if (cmd === "add_mcp_server") return Promise.resolve({ text: "added", level: "info" });
    if (cmd === "remove_mcp_server") return Promise.resolve({ text: "removed", level: "info" });
    if (cmd === "query_mcp_status") return Promise.resolve(undefined);
    return Promise.resolve(undefined);
  });
});

const noop = () => {};

describe("McpPanel", () => {
  it("lists configured servers from list_mcp_servers", async () => {
    const { findByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    expect(await findByText("filesystem")).toBeTruthy();
    expect(await findByText("github")).toBeTruthy();
  });

  it("toggles a server to the inverse of its current enabled state", async () => {
    const onToggled = vi.fn();
    const onClose = vi.fn();
    const { findByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={onToggled} onClose={onClose} />
    );
    // github is currently disabled → clicking enables it.
    fireEvent.click(await findByText("github"));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_mcp_enabled",
        expect.objectContaining({ sessionId: "s1", name: "github", enabled: true })
      )
    );
    await waitFor(() => expect(onToggled).toHaveBeenCalled());
    // Multi-toggle UX: the panel stays open after a toggle.
    expect(onClose).not.toHaveBeenCalled();
  });

  it("optimistically flips the toggled row's on/off label", async () => {
    const { findByText, getByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    fireEvent.click(await findByText("github"));
    // github (was off) flips to "● on" without a re-fetch (no live status known).
    await waitFor(() => expect(getByText("● on")).toBeTruthy());
  });

  it("does not toggle while a turn is busy", async () => {
    const { findByText } = render(
      <McpPanel sessionId="s1" busy={true} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    fireEvent.click(await findByText("github"));
    await new Promise((r) => setTimeout(r, 0));
    expect(invokeMock).not.toHaveBeenCalledWith("set_mcp_enabled", expect.anything());
  });

  it("toggles with an empty session id when no session is live", async () => {
    const { findByText } = render(
      <McpPanel sessionId={null} busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    fireEvent.click(await findByText("github"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_mcp_enabled",
        expect.objectContaining({ sessionId: "", name: "github", enabled: true })
      )
    );
  });

  it("shows a live connection dot when status is known", async () => {
    const { findByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{ filesystem: true }} onToggled={noop} onClose={noop} />
    );
    // filesystem appears in the live snapshot as connected.
    expect(await findByText("● connected")).toBeTruthy();
  });

  it("queries live status on mount when a session is live", async () => {
    render(<McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("query_mcp_status", { sessionId: "s1" })
    );
  });

  it("does not query live status when no session is live", async () => {
    render(<McpPanel sessionId={null} busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(invokeMock).not.toHaveBeenCalledWith("query_mcp_status", expect.anything());
  });

  it("removes a server after confirmation", async () => {
    const onToggled = vi.fn();
    const { findAllByLabelText, findByText, queryByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={onToggled} onClose={noop} />
    );
    // Click github's trash button (second server) to enter confirm mode.
    const trash = await findAllByLabelText("remove server");
    fireEvent.click(trash[1]);
    // Confirm.
    fireEvent.click(await findByText("remove?"));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "remove_mcp_server",
        expect.objectContaining({ sessionId: "s1", name: "github" })
      )
    );
    // Row is dropped locally.
    await waitFor(() => expect(queryByText("github")).toBeNull());
    expect(onToggled).toHaveBeenCalled();
  });

  it("shows known badge for known servers", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_mcp_servers")
        return Promise.resolve([
          { name: "postgres", command: "npx", enabled: true, is_known: true },
        ]);
      return Promise.resolve(undefined);
    });

    const { findByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    expect(await findByText("known")).toBeTruthy();
    expect(await findByText("postgres")).toBeTruthy();
  });

  it("known server has no remove button", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_mcp_servers")
        return Promise.resolve([
          { name: "postgres", command: "npx", enabled: true, is_known: true },
        ]);
      return Promise.resolve(undefined);
    });

    const { queryAllByLabelText, findByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    expect(await findByText("postgres")).toBeTruthy();
    expect(queryAllByLabelText("remove server")).toHaveLength(0);
  });

  it("user server still shows remove button", async () => {
    const { findAllByLabelText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    expect(await findAllByLabelText("remove server")).toHaveLength(2);
  });

  it("adds a server from the form with parsed args and env", async () => {
    const { getByLabelText, getByText } = render(
      <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={noop} />
    );
    fireEvent.change(getByLabelText("name"), { target: { value: "sqlite" } });
    fireEvent.change(getByLabelText("command"), { target: { value: "uvx" } });
    fireEvent.change(getByLabelText("args"), { target: { value: "mcp-sqlite\n--db\nfoo.db" } });
    fireEvent.change(getByLabelText("env"), { target: { value: "TOKEN=abc\nbad-line" } });
    fireEvent.click(getByText("add server"));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "add_mcp_server",
        {
          name: "sqlite",
          command: "uvx",
          args: ["mcp-sqlite", "--db", "foo.db"],
          env: { TOKEN: "abc" },
        }
      )
    );
    // Re-fetches the list after adding.
    await waitFor(() =>
      expect(invokeMock.mock.calls.filter((c) => c[0] === "list_mcp_servers").length).toBeGreaterThan(1)
    );
  });
});

describe("parse helpers", () => {
  it("parseArgs trims and drops blank lines", () => {
    expect(parseArgs("a\n  b  \n\n c\n")).toEqual(["a", "b", "c"]);
  });

  it("parseEnv splits on the first = and ignores lines without a key", () => {
    expect(parseEnv("A=1\nB = two = three\n=novalue\nnoequals\nC=")).toEqual({
      A: "1",
      B: "two = three",
      C: "",
    });
  });
});

// RTL coverage behind the guard's substring-only floor.
it("renders as a labeled dialog and closes on Escape", async () => {
  const onClose = vi.fn();
  const { findByText, getByRole } = render(
    <McpPanel sessionId="s1" busy={false} mcpStatus={{}} onToggled={noop} onClose={onClose} />
  );
  await findByText("filesystem");
  expect(getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
