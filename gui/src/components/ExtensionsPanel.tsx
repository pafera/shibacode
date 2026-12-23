import { useCallback, useEffect, useState } from "react";
import {
  clearMemoryProposals,
  dismissMemoryProposal,
  listMemoryProposals,
  listNotes,
  listPacks,
  listSkills,
  removePack,
  updatePack,
} from "../bridge/commands";
import type { MemoryProposalDto, NoteDto, PackDto, SkillDto } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

/**
 * The GUI's surface over what this install has accumulated — durable
 * memory notes, installed packs, and the skills they contribute. `gui/src` had
 * zero references to any of the three before this.
 *
 * What each tab may do is decided by what core already supports, not by what
 * would be convenient here:
 *
 * - Memory proposals are dismissable — `/memory` does exactly this.
 * - Notes are read-only. `save_note`/`resolve_note` are the single writer for
 *   `BUGS.md`/`DECISIONS.md`; a second one in the GUI is the front-end
 *   divergence this project keeps re-hitting.
 * - Packs can be updated and removed. Installing is not offered here: it clones
 *   an arbitrary git URL, which is what `/install <url>` exists to walk through.
 * - Skills are read-only; core has no notion of a disabled skill.
 */
type Tab = "memory" | "notes" | "packs" | "skills";

const TABS: { key: Tab; label: string }[] = [
  { key: "memory", label: "Memory" },
  { key: "notes", label: "Notes" },
  { key: "packs", label: "Packs" },
  { key: "skills", label: "Skills" },
];

function asArray<T>(v: T[] | null | undefined): T[] {
  return Array.isArray(v) ? v : [];
}

function when(at: number | null): string {
  if (!at) return "";
  return new Date(at * 1000).toLocaleString();
}

/** Collapsible body block. Long note/skill bodies are the whole reason the
 *  panel exists, but all of them expanded at once is a wall. */
function Expandable({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          background: "none",
          border: "none",
          color: "var(--ui-accent-primary)",
          font: "inherit",
          fontSize: 10,
          padding: 0,
          cursor: "pointer",
        }}
      >
        {open ? "▾ hide" : "▸ show"} {label}
      </button>
      {open && (
        <pre
          style={{
            margin: "4px 0 0",
            padding: 8,
            background: "var(--chrome-bg-deep)",
            border: "1px solid var(--chrome-border)",
            borderRadius: 4,
            fontSize: 11,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            maxHeight: 260,
            overflowY: "auto",
          }}
        >
          {children}
        </pre>
      )}
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        border: "1px solid var(--chrome-border)",
        borderRadius: 6,
        background: "var(--chrome-bg-deep)",
        padding: "8px 10px",
        marginBottom: 8,
      }}
    >
      {children}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, color: "var(--ui-text-dim)", padding: "10px 2px", lineHeight: 1.6 }}>
      {children}
    </div>
  );
}

export function ExtensionsPanel({ cwd, onClose }: { cwd: string; onClose: () => void }) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [tab, setTab] = useState<Tab>("memory");
  const [proposals, setProposals] = useState<MemoryProposalDto[]>([]);
  const [notes, setNotes] = useState<NoteDto[]>([]);
  const [packs, setPacks] = useState<PackDto[]>([]);
  const [skills, setSkills] = useState<SkillDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [p, n, pk, sk] = await Promise.all([
      listMemoryProposals(cwd),
      listNotes(cwd),
      listPacks(),
      listSkills(),
    ]);
    setProposals(asArray(p));
    setNotes(asArray(n));
    setPacks(asArray(pk));
    setSkills(asArray(sk));
  }, [cwd]);

  useEffect(() => {
    let cancelled = false;
    refresh().catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, [refresh]);

  /** Run one mutation, then re-read: every list here is derived from disk, so
   *  a local splice would be a second source of truth for the same rows. */
  async function act(what: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const message = await what();
      if (message) setNote(message);
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={containerRef}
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
        role="dialog"
        aria-modal="true"
        aria-label="Extensions"
        style={{
          ...dialogPanel("85%", "95%"),
          width: "95%",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Memory, packs &amp; skills</span>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" style={{ padding: "4px 10px", fontWeight: 600 }}>✕</DialogButton>
        </div>

        <div style={{ flexShrink: 0, display: "flex", gap: 6, marginBottom: 10 }}>
          {TABS.map((t) => (
            <DialogButton
              key={t.key}
              onClick={() => setTab(t.key)}
              bg={tab === t.key ? "var(--ui-selected-row-bg)" : "var(--ui-control-surface)"}
              style={{ padding: "4px 10px", fontSize: 11 }}
            >
              {t.label}
              {t.key === "memory" && proposals.length > 0 ? ` (${proposals.length})` : ""}
              {t.key === "notes" && notes.length > 0 ? ` (${notes.length})` : ""}
              {t.key === "packs" && packs.length > 0 ? ` (${packs.length})` : ""}
              {t.key === "skills" && skills.length > 0 ? ` (${skills.length})` : ""}
            </DialogButton>
          ))}
        </div>

        {error && (
          <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap" }}>
            {error}
          </div>
        )}
        {note && (
          <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-status-favorite)", marginBottom: 8, whiteSpace: "pre-wrap" }}>
            {note}
          </div>
        )}

        <div style={{ ...dialogBody() }}>
          {tab === "memory" && (
            <>
              <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginBottom: 8, lineHeight: 1.6 }}>
                Candidates the runtime captured but never recorded — a proposal is
                not a note, and nothing here has been written into the repository.
                Accepting one is <code>/memory accept &lt;n&gt;</code>, which hands it
                back to the agent as a <code>save_note</code> instruction.
              </div>
              {proposals.length === 0 ? (
                <Empty>Nothing queued for this project.</Empty>
              ) : (
                <>
                  <div style={{ marginBottom: 8 }}>
                    <DialogButton
                      onClick={() => act(async () => { await clearMemoryProposals(cwd); return "cleared every queued proposal"; })}
                      bg="var(--ui-danger-bg)"
                      style={{ padding: "3px 10px", fontSize: 11 }}
                      disabled={busy}
                    >
                      Dismiss all
                    </DialogButton>
                  </div>
                  {proposals.map((p) => (
                    <Row key={p.index}>
                      <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                        <span style={{ color: "var(--ui-text-dim)", fontSize: 10, minWidth: 18 }}>{p.index}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 11, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                            {p.observation}
                          </div>
                          <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginTop: 3 }}>
                            source: {p.source}
                            {p.session_id ? ` · session ${p.session_id}` : ""}
                            {p.at ? ` · ${when(p.at)}` : ""}
                          </div>
                        </div>
                        <DialogButton
                          onClick={() => act(async () => {
                            const ok = await dismissMemoryProposal(cwd, p.index);
                            return ok ? "proposal dismissed" : "that proposal is already gone";
                          })}
                          bg="var(--ui-control-surface)"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          disabled={busy}
                        >
                          Dismiss
                        </DialogButton>
                      </div>
                    </Row>
                  ))}
                </>
              )}
            </>
          )}

          {tab === "notes" && (
            <>
              <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginBottom: 8, lineHeight: 1.6 }}>
                Read-only. <code>BUGS.md</code> and <code>DECISIONS.md</code> are
                tracked in git and written only by the <code>save_note</code> /{" "}
                <code>resolve_note</code> tools, which own the detail files, the
                index and the undo record — so removal is asking the agent to
                resolve the note, not a button here.
              </div>
              {notes.length === 0 ? (
                <Empty>
                  No <code>BUGS.md</code> or <code>DECISIONS.md</code> in this project yet.
                </Empty>
              ) : (
                notes.map((n, i) => (
                  <Row key={`${n.kind}-${n.title}-${i}`}>
                    <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                      <span
                        style={{
                          fontSize: 10,
                          color: n.kind === "bug" ? "var(--ui-status-error)" : "var(--ui-accent-primary)",
                          minWidth: 60,
                        }}
                      >
                        {n.kind}
                      </span>
                      <span style={{ flex: 1, fontSize: 11, wordBreak: "break-word" }}>{n.title}</span>
                      {n.detail_path && (
                        <span style={{ fontSize: 10, color: "var(--ui-text-dim)" }}>{n.detail_path}</span>
                      )}
                    </div>
                    {n.body ? (
                      <div style={{ marginTop: 4 }}>
                        <Expandable label="entry">{n.body}</Expandable>
                      </div>
                    ) : (
                      <div style={{ fontSize: 10, color: "var(--ui-status-waiting)", marginTop: 4 }}>
                        the index links to a file that is missing
                      </div>
                    )}
                  </Row>
                ))
              )}
            </>
          )}

          {tab === "packs" && (
            <>
              <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginBottom: 8, lineHeight: 1.6 }}>
                A pack is a git clone under the config directory whose{" "}
                <code>skills/</code>, <code>commands/</code> and <code>recipes/</code>{" "}
                are read in addition to your own. Install one with{" "}
                <code>/install &lt;git-url&gt;</code> — it is not offered here, because
                that command is where the URL is reviewed before anything is cloned.
              </div>
              {packs.length === 0 ? (
                <Empty>No packs installed.</Empty>
              ) : (
                packs.map((p) => (
                  <Row key={p.name}>
                    <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                      <span style={{ fontSize: 11, fontWeight: 600 }}>{p.name}</span>
                      <span style={{ flex: 1, fontSize: 10, color: "var(--ui-text-dim)" }}>{p.summary}</span>
                      <DialogButton
                        onClick={() => act(async () => (await updatePack(p.name)) || `${p.name} is up to date`)}
                        bg="var(--ui-control-surface)"
                        style={{ padding: "3px 8px", fontSize: 11 }}
                        disabled={busy}
                      >
                        Update
                      </DialogButton>
                      <DialogButton
                        onClick={() => act(() => removePack(p.name))}
                        bg="var(--ui-danger-bg)"
                        style={{ padding: "3px 8px", fontSize: 11 }}
                        disabled={busy}
                      >
                        Remove
                      </DialogButton>
                    </div>
                    <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginTop: 4, wordBreak: "break-all" }}>
                      {p.origin ?? "no remote"} · {p.dir}
                    </div>
                    {p.declares_hooks && (
                      <div style={{ fontSize: 10, color: "var(--ui-status-waiting)", marginTop: 4 }}>
                        ships a hooks.toml — never installed; merge it by hand after reading it.
                      </div>
                    )}
                    {(p.skills.length > 0 || p.commands.length > 0 || p.recipes.length > 0) && (
                      <div style={{ marginTop: 4 }}>
                        <Expandable label="contents">
                          {[
                            p.skills.length ? `skills: ${p.skills.join(", ")}` : null,
                            p.commands.length ? `commands: ${p.commands.join(", ")}` : null,
                            p.recipes.length ? `recipes: ${p.recipes.join(", ")}` : null,
                          ]
                            .filter(Boolean)
                            .join("\n")}
                        </Expandable>
                      </div>
                    )}
                  </Row>
                ))
              )}
            </>
          )}

          {tab === "skills" && (
            <>
              <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginBottom: 8, lineHeight: 1.6 }}>
                Read-only: these are exactly the skills the system prompt
                advertises and the <code>skill</code> tool can load, from the
                configured <code>skill_dirs</code> plus every installed pack. Core
                has no per-skill disable — a skill goes away with its directory or
                its pack.
              </div>
              {skills.length === 0 ? (
                <Empty>
                  No <code>SKILL.md</code> bundles found in the configured skill
                  directories or in any installed pack.
                </Empty>
              ) : (
                skills.map((s, i) => (
                  <Row key={`${s.name}-${i}`}>
                    <div style={{ fontSize: 11, fontWeight: 600 }}>{s.name}</div>
                    <div style={{ fontSize: 10, color: "var(--ui-text-dim)", margin: "3px 0" }}>
                      {s.description || "(no description in frontmatter)"}
                    </div>
                    {s.body && <Expandable label="SKILL.md">{s.body}</Expandable>}
                  </Row>
                ))
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
