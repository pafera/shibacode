import { useState, useEffect, useCallback, forwardRef, useImperativeHandle } from "react";
import { getDisabledTools, saveDisabledTools } from "../bridge/commands";
import { fmtInvokeError } from "../lib/invokeError";
import type { CommandOutcome } from "../types";

/// Same descriptions as the TUI's tools picker.
/// Keep in sync with `Registry::builtin_tool_names()`.
const BUILTIN_TOOLS: [string, string][] = [
  ["bash", "Run a shell command"],
  ["check", "Run the project typecheck"],
  ["document_symbols", "Get the symbol tree for a file"],
  ["edit_file", "Replace text in an existing file"],
  ["find_relevant", "Find project files relevant to a query"],
  ["glob", "List files matching a glob pattern"],
  ["grep", "Regex-search files"],
  ["read_binary_file", "Read a binary file as hex dump"],
  ["read_text_file", "Read a UTF-8 text file by line"],
  ["rename", "Atomic multi-file rename via LSP"],
  ["resolve_note", "Remove a fixed bug/caution from BUGS.md"],
  ["save_note", "Save a bug/caution or a decision for future sessions"],
  ["search_notes", "Search saved notes in BUGS.md/DECISIONS.md"],
  ["symbols", "Semantic symbol lookup via LSP"],
  ["test", "Run the project test suite"],
  ["update_docs", "Append a docs/ entry and link it from an index file"],
  ["web_fetch", "Fetch a URL and return its page text"],
  ["web_search", "Search the web"],
  ["write_file", "Create or overwrite a file"],
];

const ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "4px 0",
};

const NAME_STYLE: React.CSSProperties = {
  fontSize: 11,
  fontFamily: "var(--ui-mono)",
  color: "var(--ui-text-secondary)",
  minWidth: 140,
};

const DESC_STYLE: React.CSSProperties = {
  fontSize: 10,
  color: "var(--ui-text-muted)",
  flex: 1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

interface Props {
  cwd: string;
  /// Empty/null before the first message — the GUI opens sessions lazily. The
  /// backend persists either way and says which happened.
  sessionId: string | null;
  onOutcome?: (o: CommandOutcome) => void;
}

/// Imperative handle: the modal owns Apply, this component owns draft state, so Apply calls `apply()`.
export interface ToolsSettingsHandle {
  apply: () => void;
}

const ToolsSettings = forwardRef<ToolsSettingsHandle, Props>(function ToolsSettings(
  { cwd, sessionId, onOutcome },
  ref,
) {
  const [disabledSet, setDisabledSet] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!cwd) return;
    setDisabledSet(null);
    getDisabledTools(cwd).then((list) => {
      setDisabledSet(new Set(list));
    });
  }, [cwd]);

  const toggle = useCallback(
    (name: string, currentlyDisabled: boolean) => {
      if (!disabledSet) return;
      const next = new Set(disabledSet);
      if (currentlyDisabled) {
        next.delete(name);
      } else {
        next.add(name);
      }
      setDisabledSet(next);
    },
    [disabledSet],
  );

  const apply = useCallback(() => {
    if (!cwd || !disabledSet) return;
    const list = [...disabledSet].sort();
    // `disabledTools`, not `disabled_tools`: Tauri camelCases command params
    // unless the command opts into `rename_all`; snake_case silently fails to deserialize.
    saveDisabledTools(cwd, sessionId ?? "", list)
      .then((o) => onOutcome?.(o))
      .catch((e) => {
        onOutcome?.({ text: `couldn't save tool settings: ${fmtInvokeError(e)}`, level: "error" });
      });
  }, [cwd, disabledSet, sessionId, onOutcome]);

  useImperativeHandle(ref, () => ({ apply }), [apply]);

  if (!cwd) {
    return (
      <div style={{ fontSize: 10, color: "var(--ui-text-muted)", padding: "4px 0" }}>
        Open a project to configure per-project tool settings.
      </div>
    );
  }

  if (disabledSet === null) {
    return <div style={{ fontSize: 10, color: "var(--ui-text-muted)" }}>Loading…</div>;
  }

  return (
    <div>
      {BUILTIN_TOOLS.map(([name, description]) => {
        const disabled = disabledSet.has(name);
        return (
          <div key={name} style={ROW_STYLE}>
            <input
              type="checkbox"
              checked={!disabled}
              onChange={() => toggle(name, disabled)}
              style={{ cursor: "pointer", accentColor: "var(--ui-accent-primary)" }}
              aria-label={`${disabled ? "Enable" : "Disable"} ${name}`}
            />
            <span style={NAME_STYLE}>{name}</span>
            <span style={DESC_STYLE}>{description}</span>
          </div>
        );
      })}
    </div>
  );
});

export default ToolsSettings;
