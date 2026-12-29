import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor, screen, within } from "@testing-library/react";
import { PeerButton } from "./PeerButton";
import type { PeerState } from "../types";

const HIDDEN: PeerState = {
  name: null, visible: false, listening: false, pairing: false, coordinator: null, reconnecting: null, auto: false, sessions: [], tasks: [], sent: [],
};
const session = (name: string) => ({ name, host: "box", branch: "main", head: "abc", origin: "", note: "", claims: [], link: 0, features: [], busy: false, away: false });

let state: PeerState;
let connect: () => Promise<string>;
let send: () => Promise<void>;

beforeEach(() => {
  state = HIDDEN;
  connect = () => Promise.resolve("connected");
  send = () => Promise.resolve();
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "get_peer_state": return Promise.resolve(state);
      case "list_visible_peers": return Promise.resolve([{ name: "lead", cwd: "/repo" }, { name: "me", cwd: "/mine" }, { name: "repo cleanup", cwd: "/r" }]);
      case "listen_peer": return Promise.resolve(["/connect 192.168.1.20:me AAAA-BBBB"]);
      case "connect_peer": return connect();
      case "send_peer_task": return send();
      default: return Promise.resolve(null);
    }
  });
});

const calls = (cmd: string) => invokeMock.mock.calls.filter((c) => c[0] === cmd).map((c) => c[1]);

async function open(sessionId: string | null = "s1", ensure = vi.fn(async () => sessionId)) {
  render(<PeerButton sessionId={sessionId} onEnsureSession={ensure} cellStyle={{}} buttonStyle={{}} />);
  if (sessionId) await waitFor(() => expect(calls("get_peer_state").length).toBeGreaterThan(0));
  fireEvent.click(screen.getByLabelText("other sessions"));
  await screen.findByRole("dialog");
  return ensure;
}

describe("PeerButton and PeerDialog", () => {
  it("makes the session visible under the typed name", async () => {
    await open();
    expect(screen.getByText("Make visible")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("session name"), { target: { value: " me " } });
    fireEvent.click(screen.getByText("Make visible"));
    await waitFor(() => expect(calls("show_peer")).toEqual([{ sessionId: "s1", name: "me" }]));
  });

  it("opens a session only when the user acts", async () => {
    const ensure = await open(null, vi.fn(async () => "new"));
    expect(ensure).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByLabelText("connect to lead"));
    await waitFor(() => expect(calls("connect_peer")).toEqual([{ sessionId: "new", target: "lead", auto: false }]));
  });

  it("quotes a name with spaces", async () => {
    await open();
    fireEvent.click(await screen.findByLabelText("connect to repo cleanup"));
    await waitFor(() => expect(calls("connect_peer")).toEqual([{ sessionId: "s1", target: '"repo cleanup"', auto: false }]));
  });

  it("lists the other visible sessions, not this one", async () => {
    state = { ...HIDDEN, name: "me", visible: true };
    await open();
    await screen.findByLabelText("connect to lead");
    expect(screen.queryByLabelText("connect to me")).toBeNull();
  });

  it("runs tasks without asking only when the box is ticked", async () => {
    await open();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText("address and code"), { target: { value: "192.168.1.20:lead AAAA" } });
    fireEvent.click(screen.getByText("Connect", { selector: "button:not([aria-label])" }));
    await waitFor(() =>
      expect(calls("connect_peer")).toEqual([{ sessionId: "s1", target: "192.168.1.20:lead AAAA", auto: true }]));
  });

  it("shows why a connection failed and keeps the typed address", async () => {
    connect = () => Promise.reject("wrong pairing code or session name");
    await open();
    const box = screen.getByLabelText("address and code");
    fireEvent.change(box, { target: { value: "10.0.0.2:lead X" } });
    fireEvent.click(screen.getByText("Connect", { selector: "button:not([aria-label])" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("wrong pairing code");
    expect(box).toHaveValue("10.0.0.2:lead X");
  });

  it("shows the codes for other computers", async () => {
    state = { ...HIDDEN, name: "me", visible: true, listening: true, pairing: true };
    await open();
    fireEvent.change(screen.getByLabelText("number of computers"), { target: { value: "2" } });
    fireEvent.click(await screen.findByText("New codes"));
    expect(await screen.findByLabelText("pairing codes")).toHaveTextContent("192.168.1.20:me AAAA-BBBB");
    expect(calls("listen_peer")).toEqual([{ sessionId: "s1", count: 2 }]);
  });

  it("counts waiting tasks on the button and sends the answer", async () => {
    state = {
      ...HIDDEN, name: "me", coordinator: "lead", sessions: [session("me"), session("lead")],
      tasks: [{ n: 4, from: "lead", text: "rename foo", running: false }, { n: 5, from: "lead", text: "old", running: true }],
    };
    await open();
    expect(screen.getByLabelText("other sessions")).toHaveTextContent("(1)");
    const tasks = within(screen.getByLabelText("Tasks"));
    expect(tasks.getByText("rename foo")).toBeInTheDocument();
    expect(tasks.getAllByText("Run it here")).toHaveLength(1);
    fireEvent.click(tasks.getByText("Refuse"));
    await waitFor(() => expect(calls("answer_peer_task")).toEqual([{ sessionId: "s1", task: 4, accept: false }]));
    fireEvent.click(tasks.getByText("Give up"));
    await waitFor(() => expect(calls("answer_peer_task")).toContainEqual({ sessionId: "s1", task: 5, accept: false }));
    fireEvent.click(tasks.getByText("Run it here"));
    await waitFor(() => expect(calls("answer_peer_task")).toContainEqual({ sessionId: "s1", task: 4, accept: true }));
  });

  it("a member can always disconnect, whatever list its coordinator sends", async () => {
    state = { ...HIDDEN, name: "me", coordinator: "lead", auto: true, sessions: [session("me")] };
    await open();
    fireEvent.click(await screen.findByLabelText("disconnect"));
    await waitFor(() => expect(calls("disconnect_peer")).toEqual([{ sessionId: "s1", name: "lead" }]));
  });

  it("a coordinator can disconnect one member", async () => {
    state = { ...HIDDEN, name: "me", visible: true, sessions: [session("me"), session("a"), session("b")] };
    await open();
    fireEvent.click(await screen.findByLabelText("disconnect b"));
    await waitFor(() => expect(calls("disconnect_peer")).toEqual([{ sessionId: "s1", name: "b" }]));
    expect(screen.queryByLabelText("Visible sessions")).toBeNull();
  });

  it("shows a dropped link and stops its reconnecting", async () => {
    state = { ...HIDDEN, name: "me", visible: true, reconnecting: "lead" };
    await open();
    expect(await screen.findByText("Reconnecting to lead…")).toBeInTheDocument();
    expect(screen.queryByText("Open to the local network")).toBeNull();
    fireEvent.click(screen.getByText("Stop"));
    await waitFor(() => expect(calls("disconnect_peer")).toEqual([{ sessionId: "s1", name: "lead" }]));
  });

  it("shows whether another session is busy or idle", async () => {
    state = {
      ...HIDDEN, name: "me", visible: true,
      sessions: [session("me"), { ...session("a"), busy: true }, session("b")],
    };
    await open();
    expect(await screen.findByText("a · busy")).toBeInTheDocument();
    expect(screen.getByText("b · idle")).toBeInTheDocument();
  });

  it("gives a connected session a task and keeps the text when the send fails", async () => {
    state = { ...HIDDEN, name: "me", coordinator: "lead", sessions: [session("me"), session("lead")] };
    send = () => Promise.reject("no session `lead` is connected");
    await open();
    fireEvent.click(await screen.findByLabelText("give a task to lead"));
    const box = screen.getByLabelText("task for lead");
    fireEvent.change(box, { target: { value: "rename foo" } });
    fireEvent.click(screen.getByLabelText("send task to lead"));
    expect(await screen.findByRole("alert")).toHaveTextContent("no session");
    expect(calls("send_peer_task")).toEqual([{ sessionId: "s1", to: "lead", text: "rename foo" }]);
    expect(box).toHaveValue("rename foo");
    send = () => Promise.resolve();
    fireEvent.click(screen.getByLabelText("send task to lead"));
    await waitFor(() => expect(calls("send_peer_task")).toHaveLength(2));
    // A sent task closes the text area, and the next one starts empty.
    await waitFor(() => expect(screen.queryByLabelText("task for lead")).toBeNull());
    fireEvent.click(screen.getByLabelText("give a task to lead"));
    expect(screen.getByLabelText("task for lead")).toHaveValue("");
  });

  it("sets the note on Enter or blur, only once for the same text", async () => {
    state = { ...HIDDEN, name: "me", visible: true, sessions: [{ ...session("me"), note: "old" }] };
    await open();
    const note = screen.getByLabelText("note");
    expect(note).toHaveValue("old");
    fireEvent.change(note, { target: { value: " checking the parser " } });
    fireEvent.blur(note);
    await waitFor(() => expect(calls("set_peer_note")).toEqual([{ sessionId: "s1", note: "checking the parser" }]));
    fireEvent.blur(note);
    await waitFor(() => expect(calls("set_peer_note")).toHaveLength(1));
    fireEvent.change(note, { target: { value: "second" } });
    fireEvent.keyDown(note, { key: "Enter" });
    await waitFor(() => expect(calls("set_peer_note")).toHaveLength(2));
  });

  it("shows sent tasks newest first with their state, literal text and a Cancel while open", async () => {
    state = {
      ...HIDDEN, name: "me", coordinator: "lead", sessions: [session("me"), session("lead")],
      sent: [
        { n: 3, to: "lead", text: "old job", state: "done", result: "<b>bold</b>", open: false },
        { n: 4, to: "lead", text: "new job", state: "received", result: "", open: true },
      ],
    };
    await open();
    const s = within(screen.getByLabelText("Sent tasks"));
    const cards = s.getAllByRole("listitem");
    expect(cards[0]).toHaveTextContent("new job");
    expect(cards[0]).toHaveTextContent("waits for its user");
    expect(cards[1]).toHaveTextContent("old job");
    expect(cards[1]).toHaveTextContent("done");
    expect(s.getByText("<b>bold</b>")).toBeInTheDocument();
    expect(cards[1].querySelector("b")).toBeNull();
    expect(s.getAllByText("Cancel")).toHaveLength(1);
    fireEvent.click(s.getByLabelText("cancel task 4"));
    await waitFor(() => expect(calls("cancel_peer_task")).toEqual([{ sessionId: "s1", task: 4 }]));
  });

  it("drops used codes but says why it is still open", async () => {
    state = { ...HIDDEN, name: "me", visible: true, listening: true, pairing: true };
    await open();
    fireEvent.click(screen.getByText("New codes"));
    await screen.findByLabelText("pairing codes");
    state = { ...state, pairing: false };
    await waitFor(() => expect(screen.queryByLabelText("pairing codes")).toBeNull(), { timeout: 8000 });
    expect(screen.getByText(/computers that joined can come back/)).toBeInTheDocument();
  }, 10000);
});
