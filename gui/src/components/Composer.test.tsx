import { vi } from "vitest";
import { render, fireEvent, waitFor, act, screen } from "@testing-library/react";
import { Composer } from "./Composer";
import { useDockStore } from "../stores/dock";
import { defaultDockPrefs } from "../lib/dock";

// Mock tauri invoke for prompts tests. Returns empty list by default so
// existing tests that don't touch prompts aren't affected.
const invokeMock = vi.fn().mockResolvedValue([]);
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

// Captures the composer's drag-drop handler so tests can fire synthetic
// Tauri `DragDropEvent`s without a real webview.
let dragDropHandler: ((event: { payload: any }) => void) | null = null;
const dragDropUnlisten = vi.fn();
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: (handler: (event: { payload: any }) => void) => {
      dragDropHandler = handler;
      return Promise.resolve(dragDropUnlisten);
    },
  }),
}));

const mockOpenSettings = vi.fn();
vi.mock("../stores/ui", () => ({
  useUiStore: {
    getState: () => ({
      openSettings: mockOpenSettings,
    }),
  },
}));

// A synthetic clipboard payload carrying a single PNG file, shaped like the
// `DataTransfer` the paste handler reads (`items[].type` + `getAsFile()`).
function imageClipboard() {
  const file = new File([new Uint8Array([1, 2, 3])], "x.png", { type: "image/png" });
  return { items: [{ type: "image/png", getAsFile: () => file }] };
}

describe("Composer slash autocomplete", () => {
  it("shows the dropdown when input starts with '/' and filters by prefix", () => {
    const { getByPlaceholderText, getByText, queryByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} commands={[
        { name: "/compact", description: "summarize the conversation", read_only: false },
        { name: "/git", description: "show git status", read_only: true },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "/co" } });
    expect(getByText("/compact")).toBeTruthy();
    expect(queryByText("/git")).toBeNull();
  });

  it("renders a gui:false command with the TUI-only hint, still clickable (UX-1)", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, getByText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={[
        { name: "/doctor", description: "environment diagnostics", read_only: true, gui: false },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "/doc" } });
    expect(getByText("/doctor")).toBeTruthy();
    expect(getByText("TUI only")).toBeTruthy();
    // Hidden yet executable was the bug (UX-1) — clicking still runs it.
    fireEvent.click(getByText("/doctor"));
    expect(onSend).toHaveBeenCalledWith("/doctor");
  });

  it("does not show the dropdown for normal text", () => {
    const { getByPlaceholderText, queryByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} commands={[
        { name: "/compact", description: "summarize the conversation", read_only: false },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "hello" } });
    expect(queryByText("/compact")).toBeNull();
  });

  it("runs an argless command immediately on click", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, getByText, queryByText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={[
        { name: "/compact", description: "summarize the conversation", read_only: false },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/com" } });
    // No argument hint → clicking executes the command, clears the input, and
    // dismisses the menu (no second Enter needed).
    fireEvent.click(getByText("/compact"));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("/compact");
    expect(ta.value).toBe("");
    expect(queryByText("/compact")).toBeNull();
  });

  it("inserts (does not run) a command that takes an argument", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, getByText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={[
        { name: "/commit <message>", description: "stage all and commit", read_only: false },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/com" } });
    fireEvent.click(getByText("/commit <message>"));
    // The arg hint is dropped; the bare token is staged with a trailing space so
    // the user can type the argument. Nothing is sent yet.
    expect(onSend).not.toHaveBeenCalled();
    expect(ta.value).toBe("/commit ");
  });

  it("sends an argless mutating command on click while busy, for the queue to hold", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, getByText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={true} commands={[
        { name: "/compact", description: "summarize the conversation", read_only: false },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/com" } });
    fireEvent.click(getByText("/compact"));
    // Previously this pasted "/compact " into the box and left the user to
    // remember to send it once the turn ended. It now goes out immediately;
    // `useConversationState.handleSend` is the one place that decides whether
    // it runs now or waits in the queue, so the Composer must not second-guess
    // it — two gates disagreeing is how the click became a silent no-op.
    expect(onSend).toHaveBeenCalledWith("/compact");
    expect(ta.value).toBe("");
  });

  it("runs an argless read-only command on click even while busy", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, getByText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={true} commands={[
        { name: "/git", description: "show git status", read_only: true },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "/gi" } });
    fireEvent.click(getByText("/git"));
    expect(onSend).toHaveBeenCalledWith("/git");
  });

  it("while busy, submits everything and labels the button Queue", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, getByLabelText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={true} commands={[
        { name: "/git", description: "show git status", read_only: true },
        { name: "/compact", description: "summarize the conversation", read_only: false },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");

    // A read-only report still goes out to run immediately, and the button
    // says so rather than promising a queue.
    fireEvent.change(ta, { target: { value: "/git" } });
    expect(getByLabelText("send message")).toBeTruthy();
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    expect(onSend).toHaveBeenCalledWith("/git");

    // A mutating command is no longer refused: it is submitted, and the state
    // hook queues it. The button label is the user-visible promise.
    onSend.mockClear();
    fireEvent.change(ta, { target: { value: "/compact" } });
    expect(getByLabelText("queue message")).toBeTruthy();
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    expect(onSend).toHaveBeenCalledWith("/compact");

    // Same for an ordinary message — the case the queue exists for.
    onSend.mockClear();
    fireEvent.change(ta, { target: { value: "hello there" } });
    expect(getByLabelText("queue message")).toBeTruthy();
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    expect(onSend).toHaveBeenCalledWith("hello there");
  });

  it("keeps Cancel reachable while a queue-able draft is in the box", () => {
    // The send and cancel actions used to share one button (`busy ? Cancel :
    // Send`), so typing a follow-up mid-turn would have replaced the only way
    // to stop the turn it is a follow-up to.
    const onCancel = vi.fn();
    const { getByPlaceholderText, getByLabelText } = render(
      <Composer onSend={vi.fn()} onCancel={onCancel} busy={true} commands={[]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "a follow-up" } });
    expect(getByLabelText("queue message")).toBeTruthy();
    fireEvent.click(getByLabelText("cancel"));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("Composer slash keyboard completion", () => {
  const cmds = [
    { name: "/compact", description: "summarize the conversation", read_only: false },
    { name: "/context <n>", description: "set context length", read_only: false },
    { name: "/commit <message>", description: "stage all and commit", read_only: false },
  ];

  it("accepts the highlighted (top) match on Tab", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={cmds} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/co" } });
    // Top match is /compact (argless) → Tab runs it immediately.
    fireEvent.keyDown(ta, { key: "Tab" });
    expect(onSend).toHaveBeenCalledWith("/compact");
    expect(ta.value).toBe("");
  });

  it("accepts the highlighted match on Enter while the menu is open", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={cmds} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/co" } });
    fireEvent.keyDown(ta, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("/compact");
  });

  it("ArrowDown moves the highlight before accepting", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={cmds} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/co" } });
    // /compact, /context, /commit → move to /context (takes an arg) and accept.
    fireEvent.keyDown(ta, { key: "ArrowDown" });
    fireEvent.keyDown(ta, { key: "Tab" });
    // A command with an arg hint is staged (bare token + space), not sent.
    expect(onSend).not.toHaveBeenCalled();
    expect(ta.value).toBe("/context ");
  });

  it("wraps the highlight with ArrowUp from the top", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={cmds} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/co" } });
    // From the top (index 0), ArrowUp wraps to the last match (/commit).
    fireEvent.keyDown(ta, { key: "ArrowUp" });
    fireEvent.keyDown(ta, { key: "Tab" });
    expect(ta.value).toBe("/commit ");
  });
});

describe("Composer Enter binding", () => {
  it("submits on Shift+Enter but not on a bare Enter", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "hello" } });

    // A bare Enter inserts a newline (native textarea behavior), not a submit.
    fireEvent.keyDown(ta, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();

    // Shift+Enter is the submit binding.
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    expect(onSend).toHaveBeenCalledWith("hello");
  });
});

describe("Composer image paste", () => {
  it("pastes an image, previews it, and sends text + image", async () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, findByAltText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "look" } });
    fireEvent.paste(ta, { clipboardData: imageClipboard() });

    const preview = (await findByAltText("attachment preview")) as HTMLImageElement;
    expect(preview.src.startsWith("data:image/png;base64,")).toBe(true);

    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    await waitFor(() => expect(onSend).toHaveBeenCalled());
    const [text, image] = onSend.mock.calls[0];
    expect(text).toBe("look");
    expect(String(image).startsWith("data:image/png;base64,")).toBe(true);
  });

  it("allows an image-only send (empty text)", async () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, findByAltText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.paste(ta, { clipboardData: imageClipboard() });
    await findByAltText("attachment preview");

    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    await waitFor(() => expect(onSend).toHaveBeenCalled());
    expect(onSend.mock.calls[0][0]).toBe("");
    expect(String(onSend.mock.calls[0][1]).startsWith("data:image/png;base64,")).toBe(true);
  });

  it("keeps the image attached when a slash command is submitted", async () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, findByAltText, queryByAltText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} commands={[
        { name: "/git", description: "show git status", read_only: true },
      ]} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.paste(ta, { clipboardData: imageClipboard() });
    await findByAltText("attachment preview");

    fireEvent.change(ta, { target: { value: "/git" } });
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    // The slash command is sent without the image (single arg), and the
    // attachment is preserved for the next real message.
    expect(onSend).toHaveBeenCalledWith("/git");
    expect(queryByAltText("attachment preview")).not.toBeNull();
  });

  it("clears the attached image when ✕ is clicked", async () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, findByAltText, findByLabelText, queryByAltText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.paste(ta, { clipboardData: imageClipboard() });
    await findByAltText("attachment preview");

    fireEvent.click(await findByLabelText("Remove image"));
    await waitFor(() => expect(queryByAltText("attachment preview")).toBeNull());
  });
});

describe("Composer drag-and-drop", () => {
  beforeEach(() => {
    dragDropHandler = null;
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "read_dropped_image" ? Promise.resolve("data:image/png;base64,zz") : Promise.resolve([])
    );
  });

  it("shows the drop-zone highlight on enter and clears it on leave", async () => {
    const { queryByTestId } = render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    await waitFor(() => expect(dragDropHandler).not.toBeNull());

    expect(queryByTestId("drop-zone-highlight")).toBeNull();
    act(() => dragDropHandler!({ payload: { type: "enter", paths: ["/tmp/a.png"], position: { x: 0, y: 0 } } }));
    await waitFor(() => expect(queryByTestId("drop-zone-highlight")).not.toBeNull());
    act(() => dragDropHandler!({ payload: { type: "leave" } }));
    await waitFor(() => expect(queryByTestId("drop-zone-highlight")).toBeNull());
  });

  it("keeps the highlight and inserts nothing on an 'over' event", async () => {
    // The helper sends `over` every ~30 ms while a file is held over the
    // window; it is not a drop and must not reach handleDrop.
    const { queryByTestId, getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />,
    );
    await waitFor(() => expect(dragDropHandler).not.toBeNull());

    act(() => dragDropHandler!({ payload: { type: "over", position: { x: 1, y: 2 } } }));
    expect(queryByTestId("drop-zone-highlight")).not.toBeNull();
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    expect(ta.value).toBe("");
  });

  it("attaches a dropped image via read_dropped_image", async () => {
    const { findByAltText } = render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    await waitFor(() => expect(dragDropHandler).not.toBeNull());

    act(() => dragDropHandler!({ payload: { type: "drop", paths: ["/tmp/pic.png"] } }));
    const preview = (await findByAltText("attachment preview")) as HTMLImageElement;
    expect(preview.src.startsWith("data:image/png;base64,")).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("read_dropped_image", { path: "/tmp/pic.png" });
  });

  it("inserts a path reference for a dropped non-image file", async () => {
    const { getByPlaceholderText } = render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    await waitFor(() => expect(dragDropHandler).not.toBeNull());

    act(() => dragDropHandler!({ payload: { type: "drop", paths: ["/tmp/notes.md"] } }));
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    // Quoted: a Windows profile path often has a space in it (C:\Users\Jane Doe).
    await waitFor(() => expect(ta.value).toBe(' "/tmp/notes.md" '));
  });

  it("attaches the first image and inserts the rest as path references on a mixed multi-drop", async () => {
    const { findByAltText, getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    await waitFor(() => expect(dragDropHandler).not.toBeNull());

    act(() => dragDropHandler!({
      payload: { type: "drop", paths: ["/tmp/one.png", "/tmp/two.jpg", "/tmp/readme.txt"] },
    }));
    await findByAltText("attachment preview");
    expect(invokeMock).toHaveBeenCalledWith("read_dropped_image", { path: "/tmp/one.png" });
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    await waitFor(() => expect(ta.value).toBe('"/tmp/two.jpg"\n"/tmp/readme.txt"\n'));
  });
});

describe("Composer voice controls", () => {
  it("starts voice from the mic button when idle", () => {
    const onVoiceStart = vi.fn();
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onVoiceStart={onVoiceStart} />
    );
    fireEvent.click(getByLabelText("start voice"));
    expect(onVoiceStart).toHaveBeenCalled();
  });

  it("disables the mic while a turn is busy", () => {
    const onVoiceStart = vi.fn();
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={true} onVoiceStart={onVoiceStart} />
    );
    fireEvent.click(getByLabelText("start voice"));
    expect(onVoiceStart).not.toHaveBeenCalled();
  });

  it("while recording, shows the interim caption and submit/cancel controls", () => {
    const onVoiceStop = vi.fn();
    const onVoiceCancel = vi.fn();
    const { getByLabelText, getByText } = render(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        recording={true}
        interim="hello wor"
        onVoiceStop={onVoiceStop}
        onVoiceCancel={onVoiceCancel}
      />
    );
    expect(getByText("hello wor")).toBeTruthy();
    fireEvent.click(getByLabelText("submit voice"));
    expect(onVoiceStop).toHaveBeenCalled();
    fireEvent.click(getByLabelText("cancel voice"));
    expect(onVoiceCancel).toHaveBeenCalled();
  });

  it("injects transcribed text into the buffer on a new tick", () => {
    const onSend = vi.fn();
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} injectedText={{ text: "", tick: 0 }} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    rerender(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} injectedText={{ text: "draft this", tick: 1 }} />
    );
    expect(ta.value).toBe("draft this");
    // And it sends as a normal message.
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });
    expect(onSend).toHaveBeenCalledWith("draft this");
  });
});

describe("Composer hands-free", () => {
  it("toggles hands-free from the 👂 button when idle", () => {
    const onHandsFreeToggle = vi.fn();
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onHandsFreeToggle={onHandsFreeToggle} />
    );
    fireEvent.click(getByLabelText("toggle hands-free"));
    expect(onHandsFreeToggle).toHaveBeenCalled();
  });

  it("can stop hands-free mid-turn (toggle is not busy-gated)", () => {
    const onHandsFreeToggle = vi.fn();
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={true} handsFree={true} onHandsFreeToggle={onHandsFreeToggle} />
    );
    fireEvent.click(getByLabelText("toggle hands-free"));
    expect(onHandsFreeToggle).toHaveBeenCalled();
  });

  it("disables the push-to-talk mic while hands-free is active", () => {
    const onVoiceStart = vi.fn();
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} handsFree={true} onVoiceStart={onVoiceStart} />
    );
    fireEvent.click(getByLabelText("start voice"));
    expect(onVoiceStart).not.toHaveBeenCalled();
  });

  it("shows the listening indicator while hands-free is active", () => {
    const { getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} handsFree={true} />
    );
    expect(getByText("listening — say “hey shiba …”")).toBeTruthy();
  });
});

describe("Composer file insertion", () => {
  it("inserts a single path with spaces on each side", () => {
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} pendingFilePaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        pendingFilePaths={{ paths: ["/foo/bar"], tick: 1 }}
      />
    );
    expect(ta.value).toBe(' "/foo/bar" ');
  });

  it("quotes a selected path that contains a space", () => {
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} pendingFilePaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        pendingFilePaths={{ paths: ["/foo/bar baz"], tick: 1 }}
      />
    );
    expect(ta.value).toBe(' "/foo/bar baz" ');
  });

  it("inserts a single path after existing text with a space", () => {
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} pendingFilePaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "hello" } });
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        pendingFilePaths={{ paths: ["/foo/bar"], tick: 1 }}
      />
    );
    expect(ta.value).toBe('hello "/foo/bar" ');
  });

  it("inserts multiple paths with newlines (existing behavior)", () => {
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} pendingFilePaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        pendingFilePaths={{ paths: ["/foo/bar", "/baz/qux"], tick: 1 }}
      />
    );
    expect(ta.value).toBe('"/foo/bar"\n"/baz/qux"\n');
  });

  it("inserts multiple paths after existing text with newline separators", () => {
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} pendingFilePaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "hello" } });
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        pendingFilePaths={{ paths: ["/foo/bar", "/baz/qux"], tick: 1 }}
      />
    );
    expect(ta.value).toBe('hello\n\n"/foo/bar"\n"/baz/qux"\n');
  });

  it("strips trailing whitespace from existing text before appending a single path", () => {
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} pendingFilePaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "hello   " } });
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        pendingFilePaths={{ paths: ["/foo/bar"], tick: 1 }}
      />
    );
    expect(ta.value).toBe('hello "/foo/bar" ');
  });
});

describe("Composer send/cancel button", () => {
  it("shows Send when idle and calls onSend on click", () => {
    const onSend = vi.fn();
    const { getByText, getByLabelText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} />
    );
    // Button shows "➤ Send" when idle
    expect(getByText("➤ Send")).toBeTruthy();
    expect(getByLabelText("send message")).toBeTruthy();
    // Disabled when no text
    fireEvent.click(getByLabelText("send message"));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("shows Cancel when busy and calls onCancel on click", () => {
    const onCancel = vi.fn();
    const { getByText, getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={onCancel} busy={true} />
    );
    // Button shows "❌ Cancel" when busy
    expect(getByText("❌ Cancel")).toBeTruthy();
    expect(getByLabelText("cancel")).toBeTruthy();
    // Always enabled when busy
    fireEvent.click(getByLabelText("cancel"));
    expect(onCancel).toHaveBeenCalled();
  });

  it("transitions from Send to Cancel when busy toggles", () => {
    const { getByLabelText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    expect(getByLabelText("send message")).toBeTruthy();

    rerender(<Composer onSend={() => {}} onCancel={() => {}} busy={true} />);
    expect(getByLabelText("cancel")).toBeTruthy();

    rerender(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    expect(getByLabelText("send message")).toBeTruthy();
  });

  it("has a single-column layout (no gridColumn: 1 / -1)", () => {
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    const btn = getByLabelText("send message");
    expect(btn.style.gridColumn).not.toBe("1 / -1");
  });
});

describe("Composer prompts button", () => {
  it("renders the Prompts button", () => {
    const { getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    expect(getByText("Prompts")).toBeTruthy();
  });

  it("opens the modal on click", async () => {
    const { getByLabelText, findAllByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    fireEvent.click(getByLabelText("prompts"));
    // Modal header appears alongside the button text
    const headers = await findAllByText("Prompts");
    expect(headers.length).toBeGreaterThanOrEqual(2);
  });

  it("fills textarea when a prompt is clicked", async () => {
    invokeMock.mockResolvedValue([
      { title: "Test Prompt", text: "hello world" },
    ]);
    const { getByLabelText, getByPlaceholderText, findByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.click(getByLabelText("prompts"));
    // Wait for the async invoke to resolve and render the prompt
    const promptEl = await findByText("Test Prompt");
    // Click the prompt title to trigger onFill
    fireEvent.click(promptEl);
    await waitFor(() => expect(ta.value).toBe("hello world"));
  });
});

describe("Composer history navigation buttons", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue([]);
  });

  it("up button navigates to previous prompt", async () => {
    invokeMock.mockResolvedValue([
      { text: "prev1" },
      { text: "prev2" },
    ]);
    const { getByLabelText, getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} cwd="/test" />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;

    // Wait for the async invoke to resolve and populate prompt history
    await waitFor(() => {
      fireEvent.click(getByLabelText("previous prompt"));
      expect(ta.value).toBe("prev1");
    });

    fireEvent.click(getByLabelText("previous prompt"));
    expect(ta.value).toBe("prev2");

    // No older prompt — stay at prev2
    fireEvent.click(getByLabelText("previous prompt"));
    expect(ta.value).toBe("prev2");
  });

  it("down button navigates forward", async () => {
    invokeMock.mockResolvedValue([
      { text: "prev1" },
      { text: "prev2" },
    ]);
    const { getByLabelText, getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} cwd="/test" />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;

    // Wait for the async invoke to resolve and populate prompt history
    await waitFor(() => {
      fireEvent.click(getByLabelText("previous prompt"));
      expect(ta.value).toBe("prev1");
    });
    fireEvent.click(getByLabelText("previous prompt"));
    expect(ta.value).toBe("prev2");

    // Now go forward
    fireEvent.click(getByLabelText("next prompt"));
    expect(ta.value).toBe("prev1");

    fireEvent.click(getByLabelText("next prompt"));
    expect(ta.value).toBe("");
  });

  it("Search button calls onOpenHistory", () => {
    const onOpenHistory = vi.fn();
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onOpenHistory={onOpenHistory} />
    );
    fireEvent.click(getByLabelText("search prompts"));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it("boundary — empty history does not crash", async () => {
    invokeMock.mockResolvedValue([]);
    const { getByLabelText, getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} cwd="/test" />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;

    // Wait for the async invoke to resolve (empty history)
    await waitFor(() => {
      fireEvent.click(getByLabelText("previous prompt"));
      expect(ta.value).toBe("");
    });
    fireEvent.click(getByLabelText("next prompt"));
    expect(ta.value).toBe("");
  });
});

describe("Composer settings button", () => {
  it("renders the Settings button", () => {
    const { getByText, getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    expect(getByText("⚙ Settings")).toBeTruthy();
    expect(getByLabelText("settings")).toBeTruthy();
  });

  it("calls openSettings on click", () => {
    mockOpenSettings.mockClear();
    const { getByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    fireEvent.click(getByLabelText("settings"));
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });
});

describe("Composer prompt persistence on submit", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue([]);
  });

  it("calls save_user_prompt_delta on submit", async () => {
    invokeMock.mockResolvedValue(undefined);
    const onSend = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} cwd="/test" />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "hello" } });
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "save_user_prompt_delta",
        { cwd: "/test", text: "hello" }
      );
    });
  });

  it("save_user_prompt_delta error does not break submit", async () => {
    invokeMock.mockRejectedValue(new Error("db error"));
    const onSend = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={onSend} onCancel={() => {}} busy={false} cwd="/test" />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)");
    fireEvent.change(ta, { target: { value: "hello" } });
    fireEvent.keyDown(ta, { key: "Enter", shiftKey: true });

    // Submit should still succeed even if the delta save fails
    await waitFor(() => expect(onSend).toHaveBeenCalledWith("hello"));
  });
});

describe("Composer mode selector", () => {
  it("renders the Mode button with ✋ Normal label when neither mode is active", () => {
    const { getByLabelText, getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    expect(getByLabelText("select mode")).toBeTruthy();
    expect(getByText("✋ Normal")).toBeTruthy();
  });

  it("shows 📋 Plan label when planMode is true", () => {
    const { getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} planMode={true} />
    );
    expect(getByText("📋 Plan")).toBeTruthy();
  });

  it("shows 🚨 Agent label when agentMode is true", () => {
    const { getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} agentMode={true} />
    );
    expect(getByText("🚨 Agent")).toBeTruthy();
  });

  it("shows 🔒 Auto-approve label when autoApproveMode is true", () => {
    const { getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} autoApproveMode={true} />
    );
    expect(getByText("🔒 Auto-approve")).toBeTruthy();
  });

  it("shows ✋ Normal label when no mode is active", () => {
    const { getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    expect(getByText("✋ Normal")).toBeTruthy();
  });

  it("opens the popover on click and shows all four mode options", () => {
    const { getByLabelText, getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    fireEvent.click(getByLabelText("select mode"));
    expect(getByText("📋 Plan (read-only)")).toBeTruthy();
    expect(getByText("✋ Normal (prompt per tool)")).toBeTruthy();
    expect(getByText("🔒 Auto-approve (trusted dirs)")).toBeTruthy();
    expect(getByText("🚨 Agent (full auto-approve)")).toBeTruthy();
  });

  it("calls onSelectMode with 'plan' when Plan is clicked", () => {
    const onSelectMode = vi.fn();
    const { getByLabelText, getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onSelectMode={onSelectMode} />
    );
    fireEvent.click(getByLabelText("select mode"));
    fireEvent.click(getByText("📋 Plan (read-only)"));
    expect(onSelectMode).toHaveBeenCalledWith("plan");
  });

  it("calls onSelectMode with 'auto_approve' when Auto-approve is clicked", () => {
    const onSelectMode = vi.fn();
    const { getByLabelText, getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onSelectMode={onSelectMode} />
    );
    fireEvent.click(getByLabelText("select mode"));
    fireEvent.click(getByText("🔒 Auto-approve (trusted dirs)"));
    expect(onSelectMode).toHaveBeenCalledWith("auto_approve");
  });

  it("calls onSelectMode with 'normal' when Normal is clicked", () => {
    const onSelectMode = vi.fn();
    const { getByLabelText, getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onSelectMode={onSelectMode} />
    );
    fireEvent.click(getByLabelText("select mode"));
    fireEvent.click(getByText("✋ Normal (prompt per tool)"));
    expect(onSelectMode).toHaveBeenCalledWith("normal");
  });

  it("calls onSelectMode with 'agent' when Agent is clicked", () => {
    const onSelectMode = vi.fn();
    const { getByLabelText, getByText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onSelectMode={onSelectMode} />
    );
    fireEvent.click(getByLabelText("select mode"));
    fireEvent.click(getByText("🚨 Agent (full auto-approve)"));
    expect(onSelectMode).toHaveBeenCalledWith("agent");
  });

  // The status bar's mode pills raise this menu through the pane, so when the
  // pane supplies the open state the composer follows it — and unfolds, because
  // the menu is anchored inside the row the fold hides.
  it("unfolds and opens the menu when the pane raises it", () => {
    const setShowModeMenu = vi.fn();
    const props = { onSend: () => {}, onCancel: () => {}, busy: false, setShowModeMenu };
    const header = (c: HTMLElement) =>
      c.querySelector('[aria-label="prompt area"]') as HTMLElement;
    const { container, getByText, rerender } = render(
      <Composer {...props} showModeMenu={false} />
    );

    fireEvent.click(header(container));
    expect(header(container).getAttribute("aria-expanded")).toBe("false");

    rerender(<Composer {...props} showModeMenu={true} />);

    expect(header(container).getAttribute("aria-expanded")).toBe("true");
    expect(getByText("📋 Plan (read-only)")).toBeTruthy();
  });
});

describe("Composer @ mention file browser", () => {
  it("opens the file browser when @ is typed at word start in empty input", () => {
    const onShowFileBrowser = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onShowFileBrowser={onShowFileBrowser} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.keyDown(ta, { key: "@" });
    expect(onShowFileBrowser).toHaveBeenCalled();
  });

  it("opens the file browser when @ is typed after a space", () => {
    const onShowFileBrowser = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onShowFileBrowser={onShowFileBrowser} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "hello " } });
    fireEvent.keyDown(ta, { key: "@" });
    expect(onShowFileBrowser).toHaveBeenCalled();
  });

  it("does not open the file browser when @ is typed mid-word", () => {
    const onShowFileBrowser = vi.fn();
    const { getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onShowFileBrowser={onShowFileBrowser} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "hello" } });
    // Set cursor at end of "hello" — the @ would be mid-word.
    fireEvent.keyDown(ta, { key: "@" });
    expect(onShowFileBrowser).not.toHaveBeenCalled();
  });

  it("inserts a single relative path from pendingAtInsertPaths replacing the @", () => {
    const onShowFileBrowser = vi.fn();
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onShowFileBrowser={onShowFileBrowser} pendingAtInsertPaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    // Simulate: user typed "@" at word start → keyDown sets pendingAtReplaceRef
    fireEvent.keyDown(ta, { key: "@" });
    // The @ is typed naturally (value changes after keyDown)
    fireEvent.change(ta, { target: { value: "@" } });
    // Cursor is at 1 (after the @)
    expect(onShowFileBrowser).toHaveBeenCalled();
    // Now the file browser closes with a selected file
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        onShowFileBrowser={onShowFileBrowser}
        pendingAtInsertPaths={["src/foo.ts"]}
      />
    );
    expect(ta.value).toBe(' "src/foo.ts" ');
  });

  it("replaces @ with a relative path from pendingAtInsertPaths in context", () => {
    const onShowFileBrowser = vi.fn();
    const { getByPlaceholderText, rerender } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} onShowFileBrowser={onShowFileBrowser} pendingAtInsertPaths={null} />
    );
    const ta = getByPlaceholderText("Send a message… (Shift+Enter to send)") as HTMLTextAreaElement;
    // User types "check " then presses @
    fireEvent.change(ta, { target: { value: "check " } });
    fireEvent.keyDown(ta, { key: "@" });
    // The @ appears after "check "
    fireEvent.change(ta, { target: { value: "check @" } });
    // ref is at cursor 7 (after "check @")
    rerender(
      <Composer
        onSend={() => {}}
        onCancel={() => {}}
        busy={false}
        onShowFileBrowser={onShowFileBrowser}
        pendingAtInsertPaths={["src/foo.ts"]}
      />
    );
    // The "@" at index 6 is sliced out and replaced
    expect(ta.value).toBe('check  "src/foo.ts" ');
  });
});

describe("Composer collapse", () => {
  const PLACEHOLDER = "Send a message… (Shift+Enter to send)";
  const header = (container: HTMLElement) =>
    container.querySelector('[aria-label="prompt area"]') as HTMLElement;

  beforeEach(() => {
    dragDropHandler = null;
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "read_dropped_image" ? Promise.resolve("data:image/png;base64,zz") : Promise.resolve([])
    );
  });

  it("starts expanded and folds the whole row — box, head and buttons — on click", () => {
    const { container, getByPlaceholderText, queryByPlaceholderText, queryByLabelText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    expect(header(container).getAttribute("aria-expanded")).toBe("true");
    expect(getByPlaceholderText(PLACEHOLDER)).toBeTruthy();
    expect(queryByLabelText("settings")).not.toBeNull();

    fireEvent.click(header(container));
    expect(queryByPlaceholderText(PLACEHOLDER)).toBeNull();
    expect(queryByLabelText("settings")).toBeNull();
    expect(queryByLabelText("send message")).toBeNull();
    expect(header(container).getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(header(container));
    expect(getByPlaceholderText(PLACEHOLDER)).toBeTruthy();
    expect(queryByLabelText("settings")).not.toBeNull();
  });

  it("stands in for the box while folded: draft's first line, else the placeholder", () => {
    const { container, getByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    fireEvent.click(header(container));
    expect(header(container).textContent).toContain("Send a message…");
    expect(header(container).textContent).toContain("▸");

    fireEvent.click(header(container));
    const ta = getByPlaceholderText(PLACEHOLDER) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "fix the parser bug\nand the lexer" } });
    fireEvent.click(header(container));
    expect(header(container).textContent).toContain("fix the parser bug");
    // First line only — the box is gone, so the rest is not on screen.
    expect(header(container).textContent).not.toContain("lexer");

    // Unfolding keeps what was typed.
    fireEvent.click(header(container));
    expect((getByPlaceholderText(PLACEHOLDER) as HTMLTextAreaElement).value).toBe(
      "fix the parser bug\nand the lexer"
    );
  });

  it("toggles from the keyboard with Enter and Space", () => {
    const { container, queryByPlaceholderText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    fireEvent.keyDown(header(container), { key: "Enter" });
    expect(queryByPlaceholderText(PLACEHOLDER)).toBeNull();
    fireEvent.keyDown(header(container), { key: " " });
    expect(queryByPlaceholderText(PLACEHOLDER)).toBeTruthy();
  });

  it("flags a folded attachment, and unfolds to receive a drop", async () => {
    const { container, queryByPlaceholderText, findByAltText } = render(
      <Composer onSend={() => {}} onCancel={() => {}} busy={false} />
    );
    await waitFor(() => expect(dragDropHandler).not.toBeNull());

    fireEvent.click(header(container));
    expect(queryByPlaceholderText(PLACEHOLDER)).toBeNull();

    act(() => dragDropHandler!({ payload: { type: "drop", paths: ["/tmp/pic.png"] } }));
    // A drop lands in the box, so a folded composer unfolds rather than
    // swallowing the file into a box nobody can see.
    expect(queryByPlaceholderText(PLACEHOLDER)).not.toBeNull();
    const preview = (await findByAltText("attachment preview")) as HTMLImageElement;
    expect(preview.src.startsWith("data:image/png;base64,")).toBe(true);

    fireEvent.click(header(container));
    expect(header(container).textContent).toContain("🖼");
  });
});

describe("Composer dock orientation", () => {
  it("keeps one wide row on the top/bottom edges: head, box and buttons side by side", () => {
    useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
    render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    const main = screen.getByTestId("composer-main");
    expect(main).toHaveStyle({ flexDirection: "row", alignItems: "flex-end" });
    expect(screen.getByTestId("shiba-head").parentElement).not.toHaveAttribute("data-testid", "shiba-row");
    expect(screen.getByTestId("composer-buttons")).toHaveStyle({ display: "grid" });
  });

  it("reorients into rows on a side edge: shiba fills the width, input and responsive grid stack", () => {
    useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
    useDockStore.getState().setEdge("prompt", "left");
    render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    const main = screen.getByTestId("composer-main");
    expect(main).toHaveStyle({ flexDirection: "column", alignItems: "stretch" });
    const row = screen.getByTestId("shiba-row");
    expect(row).toContainElement(screen.getByTestId("shiba-head"));
    expect(row).toHaveStyle({ width: "100%" });
    expect(screen.getByTestId("shiba-head")).toHaveStyle({ width: "100%" });
    expect(screen.getByTestId("composer-buttons")).toHaveStyle({
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(min(82px, 100%), 1fr))",
    });
  });

  it("hides the shiba row on a side edge when the coat is off", () => {
    useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
    useDockStore.getState().setEdge("prompt", "right");
    render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} shibaDesign="off" />);
    expect(screen.queryByTestId("shiba-row")).toBeNull();
    expect(screen.queryByTestId("shiba-head")).toBeNull();
  });

  it("follows the edge when the panel moves from bottom to side and back", () => {
    useDockStore.setState({ panels: defaultDockPrefs(), drag: null });
    const { rerender } = render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    expect(screen.getByTestId("composer-main")).toHaveStyle({ flexDirection: "row" });
    act(() => useDockStore.getState().setEdge("prompt", "top"));
    rerender(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    expect(screen.getByTestId("composer-main")).toHaveStyle({ flexDirection: "row" });
    act(() => useDockStore.getState().setEdge("prompt", "left"));
    rerender(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    expect(screen.getByTestId("composer-main")).toHaveStyle({ flexDirection: "column" });
    act(() => useDockStore.getState().setEdge("prompt", "bottom"));
    rerender(<Composer onSend={() => {}} onCancel={() => {}} busy={false} />);
    expect(screen.getByTestId("composer-main")).toHaveStyle({ flexDirection: "row" });
  });
});
