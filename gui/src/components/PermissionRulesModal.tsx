import { useEffect, useState } from "react";
import {
  addBashAllowPattern,
  addBashDenyPattern,
  addFileAllowPattern,
  addFileDenyPattern,
  listBashAllowPatterns,
  listBashDenyPatterns,
  listFileAllowPatterns,
  listFileDenyPatterns,
  removeBashAllowPattern,
  removeBashDenyPattern,
  removeFileAllowPattern,
  removeFileDenyPattern,
} from "../bridge/commands";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { osText } from "../lib/platform";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";

/**
 * Permission rules: bash-binary and file-path glob allow/deny lists.
 * Deny is evaluated before allow everywhere in shibacode — a deny pattern
 * always wins over a matching allow — so the panel states that explicitly.
 */

type Kind = "bash" | "file";
type Sense = "allow" | "deny";

interface Section {
  kind: Kind;
  sense: Sense;
  title: string;
  blurb: string;
  placeholder: string;
  /** The example on Windows, where the paths differ. */
  placeholderWindows?: string;
}

const SECTIONS: Section[] = [
  {
    kind: "bash",
    sense: "deny",
    title: "Bash — deny",
    blurb: "Checked first. A command matching any of these is refused, whatever the allow list says.",
    placeholder: "rm, curl, git push",
  },
  {
    kind: "bash",
    sense: "allow",
    title: "Bash — allow",
    blurb: "Runs without an approval prompt. Globs match the program name, e.g. cargo or git*.",
    placeholder: "cargo, git*, npm run *",
  },
  {
    kind: "file",
    sense: "deny",
    title: "Files — deny",
    blurb: "Checked first. A path matching any of these is refused even inside the project.",
    placeholder: ".env, **/secrets/**",
  },
  {
    kind: "file",
    sense: "allow",
    title: "Files — allow",
    blurb: "Readable and writable without a prompt, including outside the project directory.",
    placeholder: "/tmp/**, ~/notes/**",
    placeholderWindows: "C:/Temp/**, ~/notes/**",
  },
];

function key(s: Section): string {
  return `${s.kind}_${s.sense}`;
}

// The 12 commands here were previously one dynamic template
// (`list_${kind}_${sense}_patterns`, ditto add/remove) — un-typeable, and
// invisible to any drift check that only sees a literal invoke() call.
// Each cell is now a real generated wrapper; the lookup table is the only
// remaining "dynamic" part, and it's exhaustive over the 4 static SECTIONS.
const OPS: Record<
  Kind,
  Record<
    Sense,
    {
      list: (cwd: string) => Promise<string[]>;
      add: (cwd: string, pattern: string) => Promise<void>;
      remove: (cwd: string, pattern: string) => Promise<void>;
    }
  >
> = {
  bash: {
    allow: { list: listBashAllowPatterns, add: addBashAllowPattern, remove: removeBashAllowPattern },
    deny: { list: listBashDenyPatterns, add: addBashDenyPattern, remove: removeBashDenyPattern },
  },
  file: {
    allow: { list: listFileAllowPatterns, add: addFileAllowPattern, remove: removeFileAllowPattern },
    deny: { list: listFileDenyPatterns, add: addFileDenyPattern, remove: removeFileDenyPattern },
  },
};

export function PermissionRulesModal({ cwd, onClose }: { cwd: string; onClose: () => void }) {
  const containerRef = useFocusTrap(true);

  const [lists, setLists] = useState<Record<string, string[]>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function fetchAll() {
    setLoading(true);
    setError(null);
    Promise.all(
      SECTIONS.map((s) => OPS[s.kind][s.sense].list(cwd).then((v) => [key(s), v] as const)),
    )
      .then((pairs) => setLists(Object.fromEntries(pairs)))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchAll();
    // `cwd` is the identity of the rule set: the file lists are per-project.
  }, [cwd]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  async function add(s: Section) {
    const pattern = (drafts[key(s)] ?? "").trim();
    if (!pattern) return;
    try {
      await OPS[s.kind][s.sense].add(cwd, pattern);
      setDrafts((d) => ({ ...d, [key(s)]: "" }));
      fetchAll();
    } catch (e) {
      setError(String(e));
    }
  }

  async function remove(s: Section, pattern: string) {
    try {
      await OPS[s.kind][s.sense].remove(cwd, pattern);
      fetchAll();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 60,
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-label="Permission rules"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...dialogPanel("85%", "95%"),
          background: "var(--chrome-bg-surface, #1e1e1e)",
          border: "1px solid var(--ui-control-surface)",
          borderRadius: 6,
          padding: 16,
          width: "min(720px, 95%)",
        }}
      >
        <div style={{ flexShrink: 0, display: "flex", alignItems: "baseline", gap: 8, marginBottom: 4 }}>
          <div style={{ fontSize: 13, fontWeight: "bold", color: "var(--ui-accent-selected)" }}>
            Permission rules
          </div>
          <div style={{ fontSize: 11, color: "var(--ui-text-muted)" }}>
            deny is checked before allow — a deny always wins
          </div>
        </div>

        {error && (
          <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8 }}>
            {error}
          </div>
        )}

        <div style={{ ...dialogBody() }}>
        {loading ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>Loading…</div>
        ) : (
          SECTIONS.map((s) => {
            const items = lists[key(s)] ?? [];
            return (
              <div key={key(s)} style={{ marginTop: 16 }}>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: "bold",
                    color:
                      s.sense === "deny"
                        ? "var(--ui-status-error)"
                        : "var(--ui-accent-selected)",
                  }}
                >
                  {s.title}
                </div>
                <div style={{ fontSize: 11, color: "var(--ui-text-muted)", margin: "2px 0 6px" }}>
                  {s.blurb}
                </div>

                {items.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--ui-text-muted)", padding: "4px 0" }}>
                    No rules
                  </div>
                ) : (
                  <div style={{ maxHeight: 160, overflowY: "auto" }}>
                    {items.map((p) => (
                      <div
                        key={p}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          padding: "5px 8px",
                          borderBottom: "1px solid var(--ui-control-surface)",
                          fontSize: 12,
                        }}
                      >
                        <span
                          style={{
                            wordBreak: "break-all",
                            fontFamily: "var(--ui-mono)",
                          }}
                        >
                          {p}
                        </span>
                        <DialogButton
                          onClick={() => remove(s, p)}
                          title={`Remove ${p}`}
                          ariaLabel={`Remove ${p}`}
                          bg="var(--ui-danger-bg)"
                          style={{ padding: "2px 8px", whiteSpace: "nowrap" }}
                        >
                          ❌ Remove
                        </DialogButton>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <input
                    value={drafts[key(s)] ?? ""}
                    onChange={(e) =>
                      setDrafts((d) => ({ ...d, [key(s)]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        add(s);
                      }
                      // Escape must close the dialog, not just blur the input.
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        onClose();
                      }
                    }}
                    placeholder={osText(s.placeholderWindows ?? s.placeholder, s.placeholder)}
                    aria-label={`Add ${s.title} pattern`}
                    style={{
                      flex: 1,
                      background: "var(--ui-control-surface)",
                      color: "var(--ui-text-primary)",
                      border: "1px solid var(--ui-control-surface)",
                      borderRadius: 4,
                      padding: "4px 8px",
                      fontSize: 12,
                      fontFamily: "var(--ui-mono)",
                    }}
                  />
                  <DialogButton
                    onClick={() => add(s)}
                    bg="var(--ui-control-surface)"
                    style={{ padding: "2px 10px" }}
                  >
                    + Add
                  </DialogButton>
                </div>
              </div>
            );
          })
        )}
        </div>

        <div style={{ flexShrink: 0, display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
          <DialogButton onClick={onClose} data-autofocus bg="var(--ui-control-surface)">
            Close
          </DialogButton>
        </div>
      </div>
    </div>
  );
}
