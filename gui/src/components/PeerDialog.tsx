import { useEffect, useRef, useState } from "react";
import {
  answerPeerTask,
  cancelPeerTask,
  connectPeer,
  disconnectPeer,
  hidePeer,
  listenPeer,
  listVisiblePeers,
  sendPeerTask,
  setPeerNote,
  showPeer,
  unlistenPeer,
} from "../bridge/commands";
import type { PeerNearby, PeerState } from "../types";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { fmtInvokeError } from "../lib/invokeError";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";

const NEARBY_MS = 5000;
const PLAIN = "var(--ui-control-surface)";
const MAIN = "var(--ui-accent-selected)";

/** A sent task's state in plain words. */
function sentWords(state: string): string {
  switch (state) {
    case "sent": return "on its way";
    case "received": return "waits for its user";
    case "accepted": return "running";
    case "done": return "done";
    case "failed": return "failed";
    case "rejected": return "refused by its user";
    case "cancelled": return "cancelled";
    case "lost": return "lost the connection";
    case "ended": return "its turn ended without a report";
    case "stopped": return "failed";
    default: return state;
  }
}

/** Make this session visible, see and connect to others, answer their tasks. */
export function PeerDialog({ sessionId, state, onEnsureSession, onRefresh, onClose }: {
  sessionId: string | null;
  state: PeerState | null;
  onEnsureSession: () => Promise<string | null>;
  onRefresh: (sessionId: string | null) => Promise<void>;
  onClose: () => void;
}) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [name, setName] = useState<string | null>(null);
  const [nearby, setNearby] = useState<PeerNearby[]>([]);
  const [remote, setRemote] = useState("");
  const [auto, setAuto] = useState(false);
  const [computers, setComputers] = useState(1);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  // One draft per session: switching the open box must not carry A's text to B.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // The session's own note, as last read from the server and as last sent. Undefined until the
  // server names this session in `sessions`.
  const serverNote = state?.sessions?.[0]?.note;
  const knownNote = useRef(serverNote);
  const sentNote = useRef(serverNote);
  const noteRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState(serverNote ?? "");

  useEffect(() => {
    if (serverNote === undefined || serverNote === knownNote.current) return;
    knownNote.current = serverNote;
    sentNote.current = serverNote;
    // Never take the caret away from what the user is typing.
    if (document.activeElement !== noteRef.current) setNote(serverNote);
  }, [serverNote]);

  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      listVisiblePeers()
        .then((p) => { if (!cancelled) setNearby(p ?? []); })
        .catch((e) => { if (!cancelled) setMessage({ text: fmtInvokeError(e), error: true }); });
    };
    poll();
    const id = setInterval(poll, NEARBY_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  // Every action needs a live session; one is opened only when the user acts.
  // `false`: it failed, and the message says why.
  async function act(run: (id: string) => Promise<string | void>): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const id = sessionId ?? (await onEnsureSession());
      if (!id) {
        setMessage({ text: "the session is still opening — try again in a moment", error: true });
        return false;
      }
      try {
        const text = await run(id);
        if (text) setMessage({ text, error: false });
        return true;
      } finally {
        await onRefresh(id);
        setNearby((await listVisiblePeers()) ?? []);
      }
    } catch (e) {
      setMessage({ text: fmtInvokeError(e), error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendTask(to: string) {
    const text = drafts[to]?.trim() ?? "";
    if (!text) return;
    if (await act((id) => sendPeerTask(id, to, text))) {
      setDrafts((d) => ({ ...d, [to]: "" }));
      setSendingTo(null);
    }
  }

  function pushNote() {
    const want = note.trim();
    if (want === sentNote.current) return;
    void act(async (id) => {
      await setPeerNote(id, want);
      sentNote.current = want;
    });
  }

  const shownName = name ?? state?.name ?? "";
  const visible = !!state?.visible;
  const sessions = state?.sessions ?? [];
  const tasks = state?.tasks ?? [];
  // Newest first.
  const sent = [...(state?.sent ?? [])].sort((a, b) => b.n - a.n);
  const member = !!state?.coordinator;
  const lost = state?.reconnecting;
  const linked = sessions.length > 1 || member || !!lost;
  const others = nearby.filter((p) => p.name !== state?.name);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Other sessions"
      onMouseDown={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 20,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          ...dialogPanel("85%", "95%"),
          width: 640,
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          fontSize: 12,
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ ...row, flexShrink: 0, justifyContent: "space-between", marginBottom: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Other sessions</span>
          <DialogButton onClick={onClose} bg={PLAIN} ariaLabel="close" style={{ padding: "4px 10px" }}>✕</DialogButton>
        </div>

        <div style={dialogBody()}>
          {tasks.length > 0 && (
            <section aria-label="Tasks" style={section}>
              <div style={heading}>Tasks from other sessions</div>
              {tasks.map((t) => (
                <div key={t.n} style={{ ...card, display: "block" }}>
                  <div style={dim}>from {t.from}{t.running ? " — accepted, not reported yet" : ""}</div>
                  <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "4px 0" }}>{t.text}</div>
                  {t.running ? (
                    <DialogButton bg={PLAIN} disabled={busy} onClick={() => act((id) => answerPeerTask(id, t.n, false))}>
                      Give up
                    </DialogButton>
                  ) : (
                    <div style={row}>
                      <DialogButton bg={MAIN} disabled={busy} onClick={() => act((id) => answerPeerTask(id, t.n, true))}>
                        Run it here
                      </DialogButton>
                      <DialogButton bg={PLAIN} disabled={busy} onClick={() => act((id) => answerPeerTask(id, t.n, false))}>
                        Refuse
                      </DialogButton>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}

          <section aria-label="This session" style={section}>
            <div style={heading}>This session</div>
            <div style={row}>
              <input
                aria-label="session name"
                placeholder="name, for example repo-cleanup"
                value={shownName}
                disabled={visible}
                onChange={(e) => setName(e.target.value)}
                style={input}
              />
              {visible ? (
                <DialogButton bg={PLAIN} disabled={busy} onClick={() => act(async (id) => { await hidePeer(id); setCodes([]); })}>
                  Hide
                </DialogButton>
              ) : (
                <DialogButton
                  bg={MAIN}
                  disabled={busy || !shownName.trim()}
                  onClick={() => act(async (id) => { await showPeer(id, shownName.trim()); setName(null); })}
                >
                  Make visible
                </DialogButton>
              )}
            </div>
            <div style={dim}>
              {visible
                ? "Your other sessions on this computer can connect to it."
                : "Not visible: no other session can connect to it."}
            </div>
            <div style={{ ...row, marginTop: 8 }}>
              <span>Note:</span>
              <input
                ref={noteRef}
                aria-label="note"
                placeholder="one line for the other sessions"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onBlur={pushNote}
                onKeyDown={(e) => { if (e.key === "Enter") pushNote(); }}
                style={input}
              />
            </div>
            {visible && !member && !lost && (
              <>
                <div style={{ ...row, marginTop: 8 }}>
                  <span>Other computers that may join:</span>
                  <input
                    aria-label="number of computers"
                    type="number"
                    min={1}
                    max={16}
                    value={computers}
                    onChange={(e) => setComputers(Math.min(16, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))}
                    style={{ ...input, flex: "0 0 60px" }}
                  />
                  <DialogButton bg={PLAIN} disabled={busy} onClick={() => act(async (id) => setCodes(await listenPeer(id, computers)))}>
                    {state?.listening ? "New codes" : "Open to the local network"}
                  </DialogButton>
                  {state?.listening && (
                    <DialogButton bg={PLAIN} disabled={busy} onClick={() => act(async (id) => { await unlistenPeer(id); setCodes([]); })}>
                      Close
                    </DialogButton>
                  )}
                </div>
                {state?.listening && !state.pairing && (
                  <div style={dim}>Open only so that computers that joined can come back.</div>
                )}
                {state?.pairing && codes.length > 0 && (
                  <>
                    <pre aria-label="pairing codes" style={pre}>{codes.join("\n")}</pre>
                    <div style={dim}>Paste one line into this dialog on each other computer. A line works once, for 10 minutes.</div>
                  </>
                )}
              </>
            )}
          </section>

          {sent.length > 0 && (
            <section aria-label="Sent tasks" style={section}>
              <div style={heading}>Sent tasks</div>
              <div role="list">
                {sent.map((t) => (
                  <div key={t.n} role="listitem" style={{ ...card, display: "block" }}>
                    <div style={row}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div>to {t.to} · {sentWords(t.state)}</div>
                        <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "4px 0" }}>{t.text}</div>
                      </div>
                      {t.open && (
                        <DialogButton
                          bg={PLAIN}
                          disabled={busy}
                          ariaLabel={`cancel task ${t.n}`}
                          onClick={() => act((id) => cancelPeerTask(id, t.n))}
                        >
                          Cancel
                        </DialogButton>
                      )}
                    </div>
                    {t.result && <pre style={{ ...pre, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{t.result}</pre>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {linked && (
            <section aria-label="Connected sessions" style={section}>
              <div style={{ ...row, justifyContent: "space-between" }}>
                <span style={heading}>
                  {lost ? `Reconnecting to ${lost}…` : member ? `Connected to ${state?.coordinator}` : "Connected to this session"}
                </span>
                {/* From our own state: the list below is what the coordinator sends. */}
                {lost && (
                  <DialogButton bg={PLAIN} disabled={busy} onClick={() => act((id) => disconnectPeer(id, lost))}>
                    Stop
                  </DialogButton>
                )}
                {member && (
                  <DialogButton bg={PLAIN} disabled={busy} ariaLabel="disconnect" onClick={() => act((id) => disconnectPeer(id, state?.coordinator ?? ""))}>
                    Disconnect
                  </DialogButton>
                )}
              </div>
              {sessions.slice(1).map((s) => (
                <div key={s.name} style={card}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{s.name}{s.name === state?.coordinator ? " (coordinator)" : ""} · {s.busy ? "busy" : "idle"}</div>
                    <div style={dim}>{[s.host, s.branch, s.head].filter(Boolean).join(" · ")}</div>
                    {s.note && <div style={dim}>{s.note}</div>}
                    {s.claims.length > 0 && <div style={dim}>editing {s.claims.join(", ")}</div>}
                  </div>
                  {!member && (
                    <DialogButton bg={PLAIN} disabled={busy} ariaLabel={`disconnect ${s.name}`} onClick={() => act((id) => disconnectPeer(id, s.name))}>
                      Disconnect
                    </DialogButton>
                  )}
                  <DialogButton
                    bg={MAIN}
                    disabled={busy}
                    ariaLabel={`give a task to ${s.name}`}
                    onClick={() => { setSendingTo(sendingTo === s.name ? null : s.name); setMessage(null); }}
                  >
                    Give a task
                  </DialogButton>
                  {sendingTo === s.name && (
                    <div style={{ flexBasis: "100%" }}>
                      <textarea
                        aria-label={`task for ${s.name}`}
                        placeholder="what should that session do?"
                        value={drafts[s.name] ?? ""}
                        rows={3}
                        onChange={(e) => setDrafts((d) => ({ ...d, [s.name]: e.target.value }))}
                        style={{ ...input, width: "100%", marginBottom: 6, resize: "vertical" }}
                      />
                      <DialogButton
                        bg={MAIN}
                        disabled={busy || !(drafts[s.name] ?? "").trim()}
                        ariaLabel={`send task to ${s.name}`}
                        onClick={() => sendTask(s.name)}
                      >
                        Send
                      </DialogButton>
                    </div>
                  )}
                </div>
              ))}
              {member && (
                <div style={dim}>
                  {state?.auto ? "Its own tasks run here without asking." : "Its tasks wait in this dialog for your answer."}
                </div>
              )}
            </section>
          )}

          {!linked && (
            <section aria-label="Visible sessions" style={section}>
              <div style={heading}>Visible sessions on this computer</div>
              {others.length === 0 && <div style={dim}>None. Make a session visible in its own window, then connect from here.</div>}
              {others.map((p) => (
                <div key={p.name} style={card}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{p.name}</div>
                    <div style={{ ...dim, overflowWrap: "anywhere" }}>{p.cwd}</div>
                  </div>
                  <DialogButton bg={MAIN} disabled={busy} ariaLabel={`connect to ${p.name}`} onClick={() => act(async (id) => { await connectPeer(id, p.name.includes(" ") ? `"${p.name}"` : p.name, auto); })}>
                    Connect
                  </DialogButton>
                </div>
              ))}
              <div style={{ ...heading, marginTop: 12 }}>On another computer</div>
              <div style={row}>
                <input
                  aria-label="address and code"
                  placeholder="192.168.1.20:repo-cleanup 7K2M-QX4D-0RTB-91WZ"
                  value={remote}
                  onChange={(e) => setRemote(e.target.value)}
                  style={input}
                />
                <DialogButton
                  bg={MAIN}
                  disabled={busy || !remote.trim()}
                  onClick={() => act(async (id) => { await connectPeer(id, remote.trim(), auto); setRemote(""); })}
                >
                  Connect
                </DialogButton>
              </div>
              <label style={{ ...row, marginTop: 8 }}>
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
                Run that session's own tasks here without asking
              </label>
              {auto && (
                <div style={{ color: "var(--ui-status-warning)" }}>
                  In agent mode this lets that session run commands on this computer. Use it only between your own sessions.
                </div>
              )}
            </section>
          )}
        </div>

        {message && (
          <div
            role={message.error ? "alert" : "status"}
            style={{ flexShrink: 0, marginTop: 8, color: message.error ? "var(--ui-status-error)" : "var(--ui-text-secondary)" }}
          >
            {message.text}
          </div>
        )}
      </div>
    </div>
  );
}

const row: React.CSSProperties = { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" };
const section: React.CSSProperties = { marginBottom: 16 };
const heading: React.CSSProperties = { fontWeight: 600, marginBottom: 6 };
const dim: React.CSSProperties = { color: "var(--ui-text-dim)", fontSize: 11 };
const card: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  padding: "6px 8px",
  marginBottom: 6,
  border: "1px solid var(--chrome-border)",
  borderRadius: 6,
};
const pre: React.CSSProperties = {
  margin: "8px 0 4px",
  padding: 8,
  background: "var(--chrome-bg-deep)",
  borderRadius: 6,
  overflowX: "auto",
  userSelect: "text",
};
const input: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  background: "var(--chrome-bg-deep)",
  color: "var(--ui-text-primary)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 6,
  padding: "6px 8px",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  outline: "none",
};
